import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.ts';
import { MemoryEmailSender } from '../../src/auth/email.ts';
import { RLS_APP_ROLE } from '../../src/db/pool.ts';
import { unwrapPool, withTenantContext } from '../../src/db/transaction.ts';
import { EXPORT_JOB_DLQ, EXPORT_JOB_QUEUE, type ExportJobResult } from '../../src/jobs/handlers/exportJob.ts';
import { createJobQueue, enqueueTenantJob, getTenantJobStatus, type TenantJobRecord } from '../../src/jobs/queue.ts';
import { createJobWorker } from '../../src/jobs/worker.ts';
import { createLogger } from '../../src/logger.ts';
import { migrateUp } from '../../src/migrations/runner.ts';
import { seedBaselineFixture, type BaselineFixture } from '../helpers/baselineFixture.ts';
import { authHeaders, testConfig, type AppInstance } from '../helpers/identity.ts';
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
        currentUser: RLS_APP_ROLE,
        betaJournalCount: 0,
        alphaJournalCount: fixture.companies.alpha.journals.length,
      });
    } finally {
      await worker.stop();
    }
  });
});
