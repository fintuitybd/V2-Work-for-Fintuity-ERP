import type { FastifyPluginAsync } from 'fastify';
import type { Logger } from 'pino';
import type { Pool, PoolClient } from 'pg';
import { PgBoss, type Db as PgBossDb, type Queue as PgBossQueue } from 'pg-boss';
import { z } from 'zod';
import { getAuth } from '../auth/context.ts';
import { RLS_APP_ROLE } from '../db/pool.ts';
import { unwrapPool } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';

export const DEFAULT_JOB_QUEUE_SCHEMA = 'pgboss';

const SCHEMA_IDENTIFIER_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TenantJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface TenantJobEnvelope<TPayload = Record<string, unknown>> {
  companyId: string;
  organisationId: string;
  payload: TPayload;
}

export interface EnqueueTenantJobInput<TPayload = Record<string, unknown>> {
  queue: string;
  companyId: string;
  organisationId: string;
  payload: TPayload;
  singletonKey?: string;
  retryLimit?: number;
  retryDelay?: number;
  retryBackoff?: boolean;
  priority?: number;
  startAfter?: number | string | Date;
}

export interface TenantJobRecord {
  id: string;
  queue: string;
  companyId: string;
  organisationId: string;
  status: TenantJobStatus;
  pgBossState: string;
  retryCount: number;
  retryLimit: number;
  deadLetterQueue: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  output: unknown | null;
  errorMessage: string | null;
}

export type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface BossDbAdapter extends PgBossDb {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: any[]; rowCount: number }>;
}

export interface CreateJobQueueOptions {
  schema?: string;
  retryLimit?: number;
  retryDelay?: number;
  supervise?: boolean;
  migrate?: boolean;
  logger?: Logger;
}

export interface EnqueueTenantJobOptions {
  boss?: PgBoss;
  schema?: string;
}

export interface GetTenantJobStatusParams {
  companyId: string;
  organisationId: string;
  jobId: string;
  schema?: string;
}

export interface TenantJobQueue {
  readonly schema: string;
  readonly boss: PgBoss;
  start(): Promise<void>;
  stop(): Promise<void>;
  ensureQueue(queue: string, opts?: Omit<PgBossQueue, 'name'>): Promise<void>;
  enqueueTenantJob<TPayload = Record<string, unknown>>(
    client: PoolClient,
    input: EnqueueTenantJobInput<TPayload>,
  ): Promise<string | null>;
  getTenantJob(
    poolOrClient: Pool | PoolClient,
    params: Omit<GetTenantJobStatusParams, 'schema'>,
  ): Promise<TenantJobRecord | null>;
}

const activeBossBySchema = new Map<string, PgBoss>();

function assertValidSchema(schema: string): string {
  if (typeof schema !== 'string' || !SCHEMA_IDENTIFIER_PATTERN.test(schema)) {
    throw new AppError(400, 'INVALID_JOB_QUEUE_SCHEMA', 'Invalid job queue schema name.');
  }
  return schema;
}

function assertValidUuid(value: string, fieldName: string): void {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new AppError(400, 'INVALID_JOB_INPUT', `Invalid ${fieldName}: expected a valid UUID.`);
  }
}

function assertValidQueueName(queue: string): void {
  if (typeof queue !== 'string' || queue.trim().length === 0) {
    throw new AppError(400, 'INVALID_JOB_QUEUE', 'Job queue name is required.');
  }
}

export function createBossDbAdapter(queryable: Queryable): BossDbAdapter {
  return {
    async executeSql(text: string, values?: unknown[]) {
      const result = await queryable.query(text, values);
      if (Array.isArray(result)) {
        const rows = result.flatMap((entry) => (Array.isArray(entry?.rows) ? entry.rows : []));
        const rowCount = result.reduce(
          (total, entry) => total + (entry?.rowCount ?? (Array.isArray(entry?.rows) ? entry.rows.length : 0)),
          0,
        );
        return { rows, rowCount };
      }
      const rows = Array.isArray(result?.rows) ? result.rows : [];
      return {
        rows,
        rowCount: result?.rowCount ?? rows.length,
      };
    },
  };
}

/**
 * Grant schema, table, partition-table and sequence privileges on the pg-boss schema to
 * `fintuity_rls_app` so transactional `enqueueTenantJob(client, ...)` calls inside
 * `withTenantContext` (`SET LOCAL ROLE fintuity_rls_app`) never fail with permission denied.
 */
export async function grantJobQueueSchemaToRlsRole(pool: Pool, schema = DEFAULT_JOB_QUEUE_SCHEMA): Promise<void> {
  const validSchema = assertValidSchema(schema);
  const rawPool = unwrapPool(pool);

  const roleCheck = await rawPool.query<{ has_rls_role: boolean; has_schema: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS has_rls_role,
            EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $2) AS has_schema`,
    [RLS_APP_ROLE, validSchema],
  );
  const flags = roleCheck.rows[0];
  if (!flags?.has_rls_role || !flags?.has_schema) {
    return;
  }

  await rawPool.query(`GRANT USAGE ON SCHEMA "${validSchema}" TO ${RLS_APP_ROLE}`);
  await rawPool.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${validSchema}" TO ${RLS_APP_ROLE}`,
  );
  await rawPool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "${validSchema}" TO ${RLS_APP_ROLE}`);
  await rawPool.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA "${validSchema}" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${RLS_APP_ROLE}`,
  );
  await rawPool.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA "${validSchema}" GRANT USAGE, SELECT ON SEQUENCES TO ${RLS_APP_ROLE}`,
  );
}

async function ensureSingletonKeyIndex(pool: Pool, schema: string): Promise<void> {
  const validSchema = assertValidSchema(schema);
  const rawPool = unwrapPool(pool);
  await rawPool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS fintuity_job_singleton_active_idx
       ON "${validSchema}".job (name, singleton_key)
      WHERE singleton_key IS NOT NULL AND state IN ('created', 'retry', 'active')`,
  );
}

function mapPgBossState(state: string): TenantJobStatus {
  switch (state) {
    case 'created':
    case 'retry':
      return 'QUEUED';
    case 'active':
      return 'RUNNING';
    case 'completed':
      return 'COMPLETED';
    case 'failed':
    case 'cancelled':
    case 'expired':
    default:
      return 'FAILED';
  }
}

function stripSensitiveErrorFields(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveErrorFields(item, seen));
  }
  if (seen.has(value)) {
    return undefined;
  }
  seen.add(value);
  const sanitized: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'stack') continue;
    sanitized[key] = stripSensitiveErrorFields(entry, seen);
  }
  return sanitized;
}

function extractSafeErrorMessage(output: unknown): string | null {
  if (!output) return null;
  if (typeof output === 'string') {
    const firstLine = output.split(/\r?\n/, 1)[0]?.trim();
    return firstLine ? firstLine.slice(0, 500) : null;
  }
  if (typeof output !== 'object') return null;
  const record = output as Record<string, unknown>;
  const raw =
    typeof record.message === 'string' ? record.message : typeof record.error === 'string' ? record.error : null;
  if (!raw) return null;
  const firstLine = raw.split(/\r?\n/, 1)[0]?.trim();
  return firstLine ? firstLine.slice(0, 500) : null;
}

function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

interface RawJobRow {
  id: string;
  name: string;
  data: unknown;
  state: string;
  retry_count: number;
  retry_limit: number;
  dead_letter: string | null;
  created_on: Date | string;
  started_on: Date | string | null;
  completed_on: Date | string | null;
  output: unknown;
}

function isUndefinedTableError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '42P01';
}

async function queryTenantJobStatus(
  queryable: Queryable,
  params: GetTenantJobStatusParams,
): Promise<TenantJobRecord | null> {
  const schema = assertValidSchema(params.schema ?? DEFAULT_JOB_QUEUE_SCHEMA);
  assertValidUuid(params.companyId, 'companyId');
  assertValidUuid(params.organisationId, 'organisationId');
  assertValidUuid(params.jobId, 'jobId');

  let result;
  try {
    result = await queryable.query<RawJobRow>(
      `SELECT id,
              name,
              data,
              state::text AS state,
              retry_count,
              retry_limit,
              dead_letter,
              created_on,
              started_on,
              completed_on,
              output
         FROM "${schema}".job
        WHERE id = $1::uuid
        LIMIT 1`,
      [params.jobId],
    );
  } catch (error) {
    if (isUndefinedTableError(error)) {
      return null;
    }
    throw error;
  }

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const data = row.data as Record<string, unknown> | null | undefined;
  if (
    !data ||
    typeof data !== 'object' ||
    data.companyId !== params.companyId ||
    data.organisationId !== params.organisationId
  ) {
    return null;
  }

  const status = mapPgBossState(row.state);
  const completedOutput = status === 'COMPLETED' ? stripSensitiveErrorFields(row.output ?? null) : null;
  const errorMessage = status === 'FAILED' ? (extractSafeErrorMessage(row.output) ?? 'Job execution failed.') : null;

  return {
    id: row.id,
    queue: row.name,
    companyId: params.companyId,
    organisationId: params.organisationId,
    status,
    pgBossState: row.state,
    retryCount: Number(row.retry_count ?? 0),
    retryLimit: Number(row.retry_limit ?? 0),
    deadLetterQueue: row.dead_letter ?? null,
    createdAt: toIsoStringOrNull(row.created_on) ?? new Date().toISOString(),
    startedAt: toIsoStringOrNull(row.started_on),
    completedAt: toIsoStringOrNull(row.completed_on),
    output: completedOutput,
    errorMessage,
  };
}

export async function getTenantJobStatus(
  pool: Pool,
  params: GetTenantJobStatusParams,
): Promise<TenantJobRecord | null> {
  return queryTenantJobStatus(unwrapPool(pool), params);
}

/**
 * Enqueue a tenant-scoped job on the caller's exact `PoolClient` transaction so a transaction
 * `ROLLBACK` discards the job and `COMMIT` publishes it atomically.
 */
export async function enqueueTenantJob<TPayload = Record<string, unknown>>(
  client: PoolClient,
  input: EnqueueTenantJobInput<TPayload>,
  options: EnqueueTenantJobOptions = {},
): Promise<string | null> {
  assertValidQueueName(input.queue);
  assertValidUuid(input.companyId, 'companyId');
  assertValidUuid(input.organisationId, 'organisationId');
  const schema = assertValidSchema(options.schema ?? DEFAULT_JOB_QUEUE_SCHEMA);

  const adapter = createBossDbAdapter(client);
  const boss =
    options.boss ??
    activeBossBySchema.get(schema) ??
    new PgBoss({
      db: adapter,
      schema,
      supervise: false,
      migrate: false,
      schedule: false,
      registerInstance: false,
    });

  const envelope: TenantJobEnvelope<TPayload> = {
    companyId: input.companyId,
    organisationId: input.organisationId,
    payload: input.payload,
  };

  return boss.send(input.queue, envelope, {
    db: adapter,
    ...(input.singletonKey !== undefined ? { singletonKey: input.singletonKey } : {}),
    ...(input.retryLimit !== undefined ? { retryLimit: input.retryLimit } : {}),
    ...(input.retryDelay !== undefined ? { retryDelay: input.retryDelay } : {}),
    ...(input.retryBackoff !== undefined ? { retryBackoff: input.retryBackoff } : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.startAfter !== undefined ? { startAfter: input.startAfter } : {}),
  });
}

export function createJobQueue(pool: Pool, options: CreateJobQueueOptions = {}): TenantJobQueue {
  const schema = assertValidSchema(options.schema ?? DEFAULT_JOB_QUEUE_SCHEMA);
  const rawPool = unwrapPool(pool);
  const defaultRetryLimit = options.retryLimit ?? 3;
  const defaultRetryDelay = options.retryDelay ?? 5;

  const boss = new PgBoss({
    schema,
    db: createBossDbAdapter(rawPool),
    supervise: options.supervise ?? false,
    migrate: options.migrate ?? true,
    schedule: false,
    registerInstance: false,
  });

  boss.on('error', (error) => {
    options.logger?.error({ err: error, schema }, 'pg-boss error');
  });

  let started = false;

  return {
    schema,
    boss,

    async start(): Promise<void> {
      if (started) return;
      await boss.start();
      await ensureSingletonKeyIndex(rawPool, schema);
      await grantJobQueueSchemaToRlsRole(rawPool, schema);
      activeBossBySchema.set(schema, boss);
      started = true;
    },

    async stop(): Promise<void> {
      if (activeBossBySchema.get(schema) === boss) {
        activeBossBySchema.delete(schema);
      }
      if (!started) return;
      started = false;
      await boss.stop({ close: false, graceful: true });
    },

    async ensureQueue(queue: string, opts?: Omit<PgBossQueue, 'name'>): Promise<void> {
      assertValidQueueName(queue);
      const dlqQueue = opts?.deadLetter ?? `${queue}.dlq`;
      const partition = opts?.partition ?? true;

      if (dlqQueue !== queue) {
        await boss.createQueue(dlqQueue, { partition });
      }

      await boss.createQueue(queue, {
        ...opts,
        deadLetter: dlqQueue,
        retryLimit: opts?.retryLimit ?? defaultRetryLimit,
        retryDelay: opts?.retryDelay ?? defaultRetryDelay,
        retryBackoff: opts?.retryBackoff ?? true,
        partition,
      });

      await grantJobQueueSchemaToRlsRole(rawPool, schema);
    },

    enqueueTenantJob<TPayload = Record<string, unknown>>(
      client: PoolClient,
      input: EnqueueTenantJobInput<TPayload>,
    ): Promise<string | null> {
      return enqueueTenantJob(client, input, { boss, schema });
    },

    getTenantJob(
      poolOrClient: Pool | PoolClient,
      params: Omit<GetTenantJobStatusParams, 'schema'>,
    ): Promise<TenantJobRecord | null> {
      const isPool = typeof (poolOrClient as Partial<Pool>).connect === 'function';
      const queryable = isPool ? unwrapPool(poolOrClient as Pool) : poolOrClient;
      return queryTenantJobStatus(queryable, { ...params, schema });
    },
  };
}

const jobParamsSchema = z.object({
  companyId: z.string().uuid(),
  jobId: z.string().uuid(),
});

export interface JobRoutesOptions {
  jobQueueSchema?: string;
}

export const jobRoutes: FastifyPluginAsync<JobRoutesOptions> = async (app, options) => {
  app.get(
    '/companies/:companyId/jobs/:jobId',
    {
      config: {
        auth: {
          mode: 'company',
          anyPermissions: ['VIEW_REPORTS', 'VIEW_LIMITED_REPORTS', 'EXPORT_DATA'],
        },
      },
    },
    async (request) => {
      const auth = getAuth(request);
      if (!auth.company) {
        throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
      }
      const { companyId, jobId } = parseInput(jobParamsSchema, request.params);
      const schema = options.jobQueueSchema ?? app.jobQueueSchema ?? DEFAULT_JOB_QUEUE_SCHEMA;
      const job = await getTenantJobStatus(app.db, {
        companyId,
        organisationId: auth.company.organisationId,
        jobId,
        schema,
      });
      if (!job) {
        throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found.');
      }
      return { job };
    },
  );
};
