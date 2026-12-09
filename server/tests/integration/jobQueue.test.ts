import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';
import { RLS_APP_ROLE } from '../../src/db/pool.ts';
import {
  runWithTenantAsyncContext,
  unwrapPool,
  withTenantContext,
  wrapPoolWithTenantContext,
} from '../../src/db/transaction.ts';
import { AppError } from '../../src/errors.ts';
import {
  EXPORT_JOB_DLQ,
  EXPORT_JOB_QUEUE,
  runExportJob,
  type ExportJobResult,
} from '../../src/jobs/handlers/exportJob.ts';
import {
  createJobQueue,
  enqueueTenantJob,
  extractSafeErrorMessage,
  getTenantJobStatus,
  type TenantJobRecord,
} from '../../src/jobs/queue.ts';
import { createJobWorker } from '../../src/jobs/worker.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import {
  authHeaders,
  login,
  seedCompanyMembership,
  seedMembership,
  seedUser,
  testConfig,
  type AppInstance,
} from '../helpers/identity.ts';
import { createTestDatabase, testDatabaseUrl, type TestDatabase } from '../helpers/testDatabase.ts';

const databaseAvailable = Boolean(testDatabaseUrl());

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function pollUntil(
  fn: () => Promise<TenantJobRecord | null>,
  predicate: (record: TenantJobRecord | null) => boolean,
  timeoutMs = 15_000,
  intervalMs = 50,
): Promise<TenantJobRecord> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (predicate(value)) {
      return value!;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for job condition. Last value: ${JSON.stringify(value)}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

describe.skipIf(!databaseAvailable)('Transactional pg-boss job queue, worker runner & tenant job status API', () => {
  let database: TestDatabase;
  let app: AppInstance;
  let fixture: BaselineFixture;
  const schema = 'pgboss';

  beforeAll(async () => {
    database = await createTestDatabase();
    await migrateUp({ pool: database.pool, nodeEnv: 'test' });
    const config = testConfig(database.url, {
      JOB_QUEUE_SCHEMA: schema,
      JOB_WORKER_ENABLED: 'false',
      JOB_POLL_INTERVAL_MS: '500',
      JOB_DEFAULT_RETRY_LIMIT: '2',
      JOB_DEFAULT_RETRY_DELAY_SECONDS: '1',
    });
    app = await buildApp({
      config,
      pool: database.pool,
      logger: createLogger(config),
      emailSender: new MemoryEmailSender(),
    });
    fixture = await seedBaselineFixture(database.pool, app, { suffix: 'job-queue' });
  }, 30_000);

  afterAll(async () => {
    if (app) await app.close();
    if (database) await database.cleanup();
  });

  it('discards enqueued job on transaction ROLLBACK and never executes it', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema, JOB_POLL_INTERVAL_MS: '500' });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue(EXPORT_JOB_QUEUE);

    let executed = false;
    const worker = createJobWorker({
      pool: database.pool,
      config,
      logger: createLogger(config),
      jobQueue,
      pollingIntervalSeconds: 0.5,
    });
    worker.registerHandler('test.rollback', async () => {
      executed = true;
      return { ok: true };
    });
    await jobQueue.ensureQueue('test.rollback');
    await worker.start();

    let capturedJobId: string | null = null;
    try {
      await expect(
        withTenantContext(
          database.pool,
          { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
          async (client) => {
            capturedJobId = await enqueueTenantJob(
              client,
              {
                queue: 'test.rollback',
                companyId: fixture.companies.alpha.id,
                organisationId: fixture.organisationId,
                payload: { reason: 'should-rollback' },
              },
              { boss: jobQueue.boss, schema },
            );
            expect(capturedJobId).toMatch(/^[0-9a-f-]{36}$/i);
            throw new Error('force rollback');
          },
        ),
      ).rejects.toThrow('force rollback');

      await new Promise((r) => setTimeout(r, 800));
      expect(executed).toBe(false);

      const response = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${capturedJobId}`,
        headers: authHeaders(fixture.users.alphaAccountant.cookies),
      });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'JOB_NOT_FOUND' });
    } finally {
      await worker.stop();
    }
  });

  it('observes QUEUED -> RUNNING -> COMPLETED transitions and generates Trial Balance CSV metadata', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema, JOB_POLL_INTERVAL_MS: '500' });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue('test.lifecycle');

    const startedBarrier = createDeferred<void>();
    const releaseBarrier = createDeferred<void>();

    const worker = createJobWorker({
      pool: database.pool,
      config,
      logger: createLogger(config),
      jobQueue,
      pollingIntervalSeconds: 0.5,
    });
    worker.registerHandler('test.lifecycle', async ({ payload }) => {
      startedBarrier.resolve();
      await releaseBarrier.promise;
      return { echoed: payload };
    });

    try {
      // 1. Enqueue on barrier queue while worker is stopped -> observe QUEUED via HTTP API.
      const barrierJobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          enqueueTenantJob(
            client,
            {
              queue: 'test.lifecycle',
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { step: 'lifecycle' },
            },
            { boss: jobQueue.boss, schema },
          ),
      );
      expect(barrierJobId).toBeTruthy();

      const queuedRes = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${barrierJobId}`,
        headers: authHeaders(fixture.users.alphaAccountant.cookies),
      });
      expect(queuedRes.statusCode).toBe(200);
      expect(queuedRes.json().job).toMatchObject({
        id: barrierJobId,
        queue: 'test.lifecycle',
        companyId: fixture.companies.alpha.id,
        organisationId: fixture.organisationId,
        status: 'QUEUED',
      });

      // 2. Start worker -> wait at deterministic barrier -> observe RUNNING via HTTP API.
      await worker.start();
      await startedBarrier.promise;

      const runningRes = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${barrierJobId}`,
        headers: authHeaders(fixture.users.alphaAccountant.cookies),
      });
      expect(runningRes.statusCode).toBe(200);
      expect(runningRes.json().job.status).toBe('RUNNING');

      // 3. Release barrier -> observe COMPLETED.
      releaseBarrier.resolve();
      const completedLifecycle = await pollUntil(
        async () => {
          const res = await app.inject({
            method: 'GET',
            url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${barrierJobId}`,
            headers: authHeaders(fixture.users.alphaAccountant.cookies),
          });
          return res.statusCode === 200 ? (res.json().job as TenantJobRecord) : null;
        },
        (job) => job?.status === 'COMPLETED',
      );
      expect(completedLifecycle.output).toEqual({ echoed: { step: 'lifecycle' } });

      // 4. Enqueue real report.export Trial Balance job inside withTenantContext and verify output.
      const exportJobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          enqueueTenantJob(
            client,
            {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: {
                reportKey: 'trial-balance',
                scope: { periodId: fixture.companies.alpha.periods.jan.id },
                requestedBy: fixture.users.alphaAccountant.id,
              },
            },
            { boss: jobQueue.boss, schema },
          ),
      );
      expect(exportJobId).toBeTruthy();

      const completedExport = await pollUntil(
        async () => {
          const res = await app.inject({
            method: 'GET',
            url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${exportJobId}`,
            headers: authHeaders(fixture.users.alphaAccountant.cookies),
          });
          return res.statusCode === 200 ? (res.json().job as TenantJobRecord) : null;
        },
        (job) => job?.status === 'COMPLETED',
      );

      const output = completedExport.output as ExportJobResult;
      expect(output.reportKey).toBe('trial-balance');
      expect(output.mimeType).toBe('text/csv; charset=utf-8');
      expect(output.filename).toMatch(/^trial-balance-.*\.csv$/);
      expect(output.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(output.byteSize).toBeGreaterThan(0);
      expect(output.rowCount).toBeGreaterThan(0);
      expect(output.generatedAt).toBeTruthy();
    } finally {
      releaseBarrier.resolve();
      await worker.stop();
    }
  });

  it('retries failed jobs and routes exhausted jobs to the dead-letter queue without leaking stack traces', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema, JOB_POLL_INTERVAL_MS: '500' });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();

    let attempts = 0;
    const worker = createJobWorker({
      pool: database.pool,
      config,
      logger: createLogger(config),
      jobQueue,
      pollingIntervalSeconds: 0.5,
    });
    worker.registerHandler(
      'test.dlq',
      async () => {
        attempts += 1;
        throw new Error('Transient downstream outage');
      },
      { retryLimit: 1, retryDelay: 1, retryBackoff: false, deadLetter: 'test.dlq.dlq' },
    );
    await worker.start();

    try {
      const jobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          enqueueTenantJob(
            client,
            {
              queue: 'test.dlq',
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { attemptTest: true },
              retryLimit: 1,
              retryDelay: 1,
              retryBackoff: false,
            },
            { boss: jobQueue.boss, schema },
          ),
      );
      expect(jobId).toBeTruthy();

      const failedJob = await pollUntil(
        async () => {
          const res = await app.inject({
            method: 'GET',
            url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${jobId}`,
            headers: authHeaders(fixture.users.alphaAccountant.cookies),
          });
          return res.statusCode === 200 ? (res.json().job as TenantJobRecord) : null;
        },
        (job) => job?.status === 'FAILED',
        15_000,
      );

      expect(attempts).toBe(2);
      expect(failedJob.deadLetterQueue).toBe('test.dlq.dlq');
      expect(failedJob.errorMessage).toContain('Transient downstream outage');
      expect(JSON.stringify(failedJob)).not.toContain('at ');
      expect(failedJob.output).toBeNull();

      // Confirm pg-boss inserted the dead-lettered job into test.dlq.dlq
      const rawPool = unwrapPool(database.pool);
      const dlqRes = await rawPool.query<{ id: string; source_id: string; name: string }>(
        `SELECT id, source_id, name FROM "${schema}".job WHERE name = $1 AND source_id = $2::uuid`,
        ['test.dlq.dlq', jobId],
      );
      expect(dlqRes.rows).toHaveLength(1);
    } finally {
      await worker.stop();
    }
  });

  it('deduplicates jobs with matching singletonKey', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue(EXPORT_JOB_QUEUE);

    try {
      const singletonKey = `dedup-${randomUUID()}`;
      const result = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) => {
          const first = await enqueueTenantJob(
            client,
            {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
              singletonKey,
            },
            { boss: jobQueue.boss, schema },
          );
          const duplicate = await enqueueTenantJob(
            client,
            {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
              singletonKey,
            },
            { boss: jobQueue.boss, schema },
          );
          return { first, duplicate };
        },
      );

      expect(result.first).toMatch(/^[0-9a-f-]{36}$/i);
      expect(result.duplicate).toBeNull();
      expect(EXPORT_JOB_DLQ).toBe('report.export.dlq');
    } finally {
      await jobQueue.stop();
    }

    // Also verify standalone enqueueTenantJob without an active/passed boss instance.
    const standaloneKey = `standalone-${randomUUID()}`;
    const standaloneIds = await withTenantContext(
      database.pool,
      { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
      async (client) => {
        const first = await enqueueTenantJob(client, {
          queue: EXPORT_JOB_QUEUE,
          companyId: fixture.companies.alpha.id,
          organisationId: fixture.organisationId,
          payload: { reportKey: 'trial-balance' },
          singletonKey: standaloneKey,
        });
        const duplicate = await enqueueTenantJob(client, {
          queue: EXPORT_JOB_QUEUE,
          companyId: fixture.companies.alpha.id,
          organisationId: fixture.organisationId,
          payload: { reportKey: 'trial-balance' },
          singletonKey: standaloneKey,
        });
        return { first, duplicate };
      },
    );
    expect(standaloneIds.first).toMatch(/^[0-9a-f-]{36}$/i);
    expect(standaloneIds.duplicate).toBeNull();
  });

  it('enforces tenant isolation and authentication on GET /api/v1/companies/:companyId/jobs/:jobId', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue(EXPORT_JOB_QUEUE);

    try {
      const alphaJobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          enqueueTenantJob(
            client,
            {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
            },
            { boss: jobQueue.boss, schema },
          ),
      );
      expect(alphaJobId).toBeTruthy();

      // Unauthenticated -> 401
      const unauthRes = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${alphaJobId}`,
      });
      expect(unauthRes.statusCode).toBe(401);

      // Company B polling Company A's jobId -> 404 JOB_NOT_FOUND
      const crossTenantRes = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.beta.id}/jobs/${alphaJobId}`,
        headers: authHeaders(fixture.users.betaAccountant.cookies),
      });
      expect(crossTenantRes.statusCode).toBe(404);
      expect(crossTenantRes.json()).toMatchObject({ code: 'JOB_NOT_FOUND' });

      // Direct status lookup with mismatched companyId -> null (fail closed)
      const directCrossTenant = await getTenantJobStatus(database.pool, {
        companyId: fixture.companies.beta.id,
        organisationId: fixture.organisationId,
        jobId: alphaJobId!,
        schema,
      });
      expect(directCrossTenant).toBeNull();
    } finally {
      await jobQueue.stop();
    }
  });

  it('enforces PostgreSQL FORCE RLS as fintuity_rls_app inside worker execution', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema, JOB_POLL_INTERVAL_MS: '500' });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();

    const worker = createJobWorker({
      pool: database.pool,
      config,
      logger: createLogger(config),
      jobQueue,
      pollingIntervalSeconds: 0.5,
    });
    worker.registerHandler('test.rls', async ({ companyId, organisationId, pool }) => {
      // Direct pool.query(...) without withTenantContext must still enforce fintuity_rls_app via ALS.
      const directRoleRes = await pool.query<{ current_user: string }>(`SELECT current_user`);
      const directBetaJournals = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM journals WHERE company_id = $1`,
        [fixture.companies.beta.id],
      );

      return withTenantContext(pool, { companyId, organisationId }, async (client) => {
        const roleRes = await client.query<{ current_user: string }>(`SELECT current_user`);
        const betaJournals = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM journals WHERE company_id = $1`,
          [fixture.companies.beta.id],
        );
        const alphaJournals = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM journals WHERE company_id = $1`,
          [fixture.companies.alpha.id],
        );
        return {
          directCurrentUser: directRoleRes.rows[0]?.current_user,
          directBetaJournalCount: directBetaJournals.rows[0]?.count ?? -1,
          currentUser: roleRes.rows[0]?.current_user,
          betaJournalCount: betaJournals.rows[0]?.count ?? -1,
          alphaJournalCount: alphaJournals.rows[0]?.count ?? -1,
        };
      });
    });
    await worker.start();

    try {
      const jobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          enqueueTenantJob(
            client,
            {
              queue: 'test.rls',
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: {},
            },
            { boss: jobQueue.boss, schema },
          ),
      );

      const completed = await pollUntil(
        async () => {
          const res = await app.inject({
            method: 'GET',
            url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${jobId}`,
            headers: authHeaders(fixture.users.alphaAccountant.cookies),
          });
          return res.statusCode === 200 ? (res.json().job as TenantJobRecord) : null;
        },
        (job) => job?.status === 'COMPLETED',
      );

      expect(completed.output).toEqual({
        directCurrentUser: RLS_APP_ROLE,
        directBetaJournalCount: 0,
        currentUser: RLS_APP_ROLE,
        betaJournalCount: 0,
        alphaJournalCount: fixture.companies.alpha.journals.length,
      });
    } finally {
      await worker.stop();
    }
  });

  it('allows identical singletonKey concurrently across different tenants while deduplicating within the same tenant', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue(EXPORT_JOB_QUEUE);

    try {
      const sharedKey = `cross-tenant-${randomUUID()}`;

      const [alphaResult, betaJobId] = await Promise.all([
        withTenantContext(
          database.pool,
          { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
          async (client) => {
            const first = await jobQueue.enqueueTenantJob(client, {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
              singletonKey: sharedKey,
            });
            const duplicate = await jobQueue.enqueueTenantJob(client, {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
              singletonKey: sharedKey,
            });
            return { first, duplicate };
          },
        ),
        withTenantContext(
          database.pool,
          { companyId: fixture.companies.beta.id, organisationId: fixture.organisationId },
          async (client) =>
            jobQueue.enqueueTenantJob(client, {
              queue: EXPORT_JOB_QUEUE,
              companyId: fixture.companies.beta.id,
              organisationId: fixture.organisationId,
              payload: { reportKey: 'trial-balance' },
              singletonKey: sharedKey,
            }),
        ),
      ]);

      expect(alphaResult.first).toMatch(/^[0-9a-f-]{36}$/i);
      expect(alphaResult.duplicate).toBeNull();
      expect(betaJobId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(betaJobId).not.toBe(alphaResult.first);
    } finally {
      await jobQueue.stop();
    }
  });

  it('returns 403 FORBIDDEN for an authenticated member lacking report or export permissions', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();
    await jobQueue.ensureQueue(EXPORT_JOB_QUEUE);

    try {
      const email = `payroll-op-${randomUUID().slice(0, 8)}@example.test`;
      const userId = await seedUser(database.pool, { email, name: 'Payroll Operator' });
      const membershipId = await seedMembership(database.pool, fixture.organisationId, userId, 'PAYROLL_OPERATOR');
      await seedCompanyMembership(database.pool, fixture.organisationId, fixture.companies.alpha.id, membershipId);
      const session = await login(app, email);

      const jobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) =>
          jobQueue.enqueueTenantJob(client, {
            queue: EXPORT_JOB_QUEUE,
            companyId: fixture.companies.alpha.id,
            organisationId: fixture.organisationId,
            payload: { reportKey: 'trial-balance' },
          }),
      );
      expect(jobId).toBeTruthy();

      const res = await app.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${jobId}`,
        headers: authHeaders(session.cookies),
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      await jobQueue.stop();
    }
  });

  it('redacts raw non-AppError messages in production while preserving AppError messages', async () => {
    expect(extractSafeErrorMessage({ message: 'SELECT * FROM sensitive_table failed' }, 'production')).toBe(
      'Job execution failed.',
    );
    expect(
      extractSafeErrorMessage(
        { message: 'Invalid export date range.', code: 'INVALID_EXPORT_JOB_PAYLOAD', safeForClient: true },
        'production',
      ),
    ).toBe('Invalid export date range.');
    expect(extractSafeErrorMessage({ message: 'Diagnostic detail' }, 'test')).toBe('Diagnostic detail');

    const prodConfig = testConfig(database.url, {
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://app.example.test',
      JOB_QUEUE_SCHEMA: schema,
      JOB_WORKER_ENABLED: 'false',
      JOB_POLL_INTERVAL_MS: '500',
    });
    const prodApp = await buildApp({
      config: prodConfig,
      pool: database.pool,
      logger: createLogger(prodConfig),
      emailSender: new MemoryEmailSender(),
    });

    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(prodConfig) });
    await jobQueue.start();

    const worker = createJobWorker({
      pool: database.pool,
      config: prodConfig,
      logger: createLogger(prodConfig),
      jobQueue,
      pollingIntervalSeconds: 0.5,
    });
    worker.registerHandler(
      'test.prod-redaction',
      async ({ payload }) => {
        const mode = (payload as { mode?: string }).mode;
        if (mode === 'app-error') {
          throw new AppError(400, 'SAFE_CLIENT_ERROR', 'Export period has not been closed yet.');
        }
        throw new Error('PG driver failure: relation "secret_gl_lines" does not exist at /srv/app/db.ts:42');
      },
      { retryLimit: 0 },
    );
    await worker.start();

    try {
      const [rawErrJobId, appErrJobId] = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) => {
          const rawId = await jobQueue.enqueueTenantJob(client, {
            queue: 'test.prod-redaction',
            companyId: fixture.companies.alpha.id,
            organisationId: fixture.organisationId,
            payload: { mode: 'raw-error' },
            retryLimit: 0,
          });
          const appId = await jobQueue.enqueueTenantJob(client, {
            queue: 'test.prod-redaction',
            companyId: fixture.companies.alpha.id,
            organisationId: fixture.organisationId,
            payload: { mode: 'app-error' },
            retryLimit: 0,
          });
          return [rawId, appId];
        },
      );

      const rawFailed = await pollUntil(
        () =>
          getTenantJobStatus(database.pool, {
            companyId: fixture.companies.alpha.id,
            organisationId: fixture.organisationId,
            jobId: rawErrJobId!,
            schema,
            nodeEnv: 'production',
          }),
        (job) => job?.status === 'FAILED',
      );
      expect(rawFailed.errorMessage).toBe('Job execution failed.');

      const prodLogin = await login(prodApp, fixture.users.alphaAccountant.email);
      const httpRawRes = await prodApp.inject({
        method: 'GET',
        url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${rawErrJobId}`,
        headers: authHeaders(prodLogin.cookies),
      });
      expect(httpRawRes.statusCode).toBe(200);
      expect(httpRawRes.json().job.errorMessage).toBe('Job execution failed.');
      expect(JSON.stringify(httpRawRes.json())).not.toContain('secret_gl_lines');

      const appFailed = await pollUntil(
        async () => {
          const res = await prodApp.inject({
            method: 'GET',
            url: `/api/v1/companies/${fixture.companies.alpha.id}/jobs/${appErrJobId}`,
            headers: authHeaders(prodLogin.cookies),
          });
          return res.statusCode === 200 ? (res.json().job as TenantJobRecord) : null;
        },
        (job) => job?.status === 'FAILED',
      );
      expect(appFailed.errorMessage).toBe('Export period has not been closed yet.');
    } finally {
      await worker.stop();
      await prodApp.close();
    }
  });

  it('enforces least-privilege pgboss grants, fails closed on missing schema/grants, auto-creates queues, and validates ISO dates', async () => {
    const config = testConfig(database.url, { JOB_QUEUE_SCHEMA: schema });
    const jobQueue = createJobQueue(database.pool, { schema, logger: createLogger(config) });
    await jobQueue.start();

    try {
      // Auto-ensures a queue that has not been created yet when enqueueing via jobQueue.
      const autoQueue = `test.auto.${randomUUID().slice(0, 8)}`;
      const autoJobId = await withTenantContext(
        database.pool,
        { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
        async (client) => {
          const id = await jobQueue.enqueueTenantJob(client, {
            queue: autoQueue,
            companyId: fixture.companies.alpha.id,
            organisationId: fixture.organisationId,
            payload: { ok: true },
          });

          // Least-privilege: fintuity_rls_app cannot DELETE or UPDATE pgboss.job.
          await expect(client.query(`DELETE FROM "${schema}".job WHERE id = $1::uuid`, [id])).rejects.toMatchObject({
            code: '42501',
          });
          return id;
        },
      );
      expect(autoJobId).toBeTruthy();

      // Missing schema (42P01) -> null
      await expect(
        getTenantJobStatus(database.pool, {
          companyId: fixture.companies.alpha.id,
          organisationId: fixture.organisationId,
          jobId: randomUUID(),
          schema: 'nonexistent_job_schema',
        }),
      ).resolves.toBeNull();

      // Existing schema without grants to fintuity_rls_app (42501) -> null (real PostgreSQL error)
      const rawPool = unwrapPool(database.pool);
      const lockedSchema = `locked_jobs_${randomUUID().slice(0, 8)}`;
      await rawPool.query(`CREATE SCHEMA "${lockedSchema}"`);
      await rawPool.query(`CREATE TABLE "${lockedSchema}".job (id uuid primary key, data jsonb)`);
      try {
        const unprivilegedStatus = await runWithTenantAsyncContext(
          { companyId: fixture.companies.alpha.id, organisationId: fixture.organisationId },
          () =>
            getTenantJobStatus(wrapPoolWithTenantContext(database.pool), {
              companyId: fixture.companies.alpha.id,
              organisationId: fixture.organisationId,
              jobId: randomUUID(),
              schema: lockedSchema,
            }),
        );
        expect(unprivilegedStatus).toBeNull();
      } finally {
        await rawPool.query(`DROP SCHEMA IF EXISTS "${lockedSchema}" CASCADE`);
      }

      // Invalid calendar date in exportJob payload is rejected by isValidIsoDate.
      await expect(
        runExportJob(database.pool, {
          companyId: fixture.companies.alpha.id,
          organisationId: fixture.organisationId,
          payload: {
            reportKey: 'trial-balance',
            scope: { from: '2026-02-31', to: '2026-03-01' },
          },
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_EXPORT_JOB_PAYLOAD',
      });
    } finally {
      await jobQueue.stop();
    }
  });
});
