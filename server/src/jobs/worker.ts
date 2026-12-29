import { WEBHOOK_QUEUE, deliverWebhook } from '../platform/webhookService.ts';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Logger } from 'pino';
import type { Pool } from 'pg';
import type { Job as PgBossJob, Queue as PgBossQueue } from 'pg-boss';
import { z } from 'zod';
import { loadConfig, type AppConfig } from '../config.ts';
import { createPool } from '../db/pool.ts';
import { runWithTenantAsyncContext, unwrapPool, wrapPoolWithTenantContext } from '../db/transaction.ts';
import { loadDotEnv } from '../env.ts';
import { AppError } from '../errors.ts';
import { createLogger } from '../logger.ts';
import { EXPORT_JOB_QUEUE, runExportJob } from './handlers/exportJob.ts';
import { createJobQueue, type TenantJobEnvelope, type TenantJobQueue } from './queue.ts';

const tenantEnvelopeSchema = z.object({
  companyId: z.string().uuid(),
  organisationId: z.string().uuid(),
  payload: z.unknown(),
});

export interface TenantJobHandlerContext<TPayload = unknown> {
  job: PgBossJob<TenantJobEnvelope<TPayload>>;
  companyId: string;
  organisationId: string;
  payload: TPayload;
  pool: Pool;
}

export type TenantJobHandler<TPayload = unknown, TOutput = unknown> = (
  context: TenantJobHandlerContext<TPayload>,
) => Promise<TOutput>;

export interface CreateJobWorkerOptions {
  pool: Pool;
  config: AppConfig;
  logger: Logger;
  jobQueue?: TenantJobQueue;
  pollingIntervalSeconds?: number;
}

interface RegisteredHandler {
  handler: TenantJobHandler<any, any>;
  queueOptions?: Omit<PgBossQueue, 'name'>;
}

export interface JobWorker {
  readonly jobQueue: TenantJobQueue;
  registerHandler<TPayload = unknown, TOutput = unknown>(
    queue: string,
    handler: TenantJobHandler<TPayload, TOutput>,
    queueOptions?: Omit<PgBossQueue, 'name'>,
  ): void;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createJobWorker(options: CreateJobWorkerOptions): JobWorker {
  const rawPool = unwrapPool(options.pool);
  const tenantPool = wrapPoolWithTenantContext(rawPool);
  const { config, logger } = options;
  const pollingIntervalSeconds = options.pollingIntervalSeconds ?? Math.max(0.5, config.jobPollIntervalMs / 1000);

  const jobQueue =
    options.jobQueue ??
    createJobQueue(rawPool, {
      schema: config.jobQueueSchema,
      retryLimit: config.jobDefaultRetryLimit,
      retryDelay: config.jobDefaultRetryDelaySeconds,
      supervise: true,
      migrate: true,
      logger,
    });

  const handlers = new Map<string, RegisteredHandler>();
  let started = false;

  handlers.set(WEBHOOK_QUEUE, {
    handler: (context) => deliverWebhook(context, config),
    queueOptions: { retryLimit: 5, retryDelay: 10, retryBackoff: true, deadLetter: WEBHOOK_QUEUE + '.dlq' },
  });

  // Register built-in report export handler by default.
  handlers.set(EXPORT_JOB_QUEUE, {
    handler: async ({ companyId, organisationId, payload, pool }) =>
      runExportJob(pool, { companyId, organisationId, payload }),
  });

  return {
    jobQueue,

    registerHandler<TPayload = unknown, TOutput = unknown>(
      queue: string,
      handler: TenantJobHandler<TPayload, TOutput>,
      queueOptions?: Omit<PgBossQueue, 'name'>,
    ): void {
      if (started) {
        throw new Error('Cannot register job handlers after worker has started.');
      }
      handlers.set(queue, { handler, queueOptions });
    },

    async start(): Promise<void> {
      if (started) return;
      await jobQueue.start();

      for (const [queue, entry] of handlers.entries()) {
        await jobQueue.ensureQueue(queue, entry.queueOptions);
        await jobQueue.boss.work<TenantJobEnvelope<unknown>>(
          queue,
          { pollingIntervalSeconds, batchSize: 1 },
          async (jobs) => {
            const job = jobs[0];
            if (!job) return undefined;

            const parsedEnvelope = tenantEnvelopeSchema.safeParse(job.data);
            if (!parsedEnvelope.success) {
              logger.warn({ jobId: job.id, queue }, 'invalid tenant job envelope');
              throw new Error('Invalid tenant job envelope.');
            }

            const { companyId, organisationId, payload } = parsedEnvelope.data;
            logger.info({ jobId: job.id, queue, companyId, organisationId, retryCount: job.retryCount }, 'job started');

            try {
              const result = await runWithTenantAsyncContext({ companyId, organisationId }, () =>
                entry.handler({
                  job,
                  companyId,
                  organisationId,
                  payload,
                  pool: tenantPool,
                }),
              );
              logger.info(
                { jobId: job.id, queue, companyId, organisationId, retryCount: job.retryCount },
                'job completed',
              );
              return result;
            } catch (error) {
              const message = error instanceof Error ? error.message : 'Job handler failed';
              logger.error(
                {
                  jobId: job.id,
                  queue,
                  companyId,
                  organisationId,
                  retryCount: job.retryCount,
                  errorMessage: message,
                },
                'job failed',
              );
              if (error instanceof AppError) {
                if (error.statusCode < 500) {
                  const clientSafeError = Object.assign(
                    new AppError(error.statusCode, error.code, error.message, error.details),
                    { safeForClient: true as const },
                  );
                  throw clientSafeError;
                }
                throw error;
              }
              throw error;
            }
          },
        );
      }

      started = true;
    },

    async stop(): Promise<void> {
      if (!started) {
        await jobQueue.stop();
        return;
      }
      started = false;
      for (const queue of handlers.keys()) {
        await jobQueue.boss.offWork(queue, { wait: true }).catch(() => undefined);
      }
      await jobQueue.stop();
    },
  };
}

async function runStandaloneWorker(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const logger = createLogger(config);
  const pool = createPool(config);

  pool.on('error', (error) => {
    logger.error({ err: error }, 'idle database client error in job worker');
  });

  const worker = createJobWorker({ pool, config, logger });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down job worker');

    const forceExit = setTimeout(() => {
      logger.error('job worker shutdown timed out');
      process.exit(1);
    }, config.shutdownTimeoutMs);
    forceExit.unref();

    try {
      await worker.stop();
      await pool.end();
      clearTimeout(forceExit);
      logger.info('job worker shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'job worker shutdown failed');
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await worker.start();
    logger.info({ schema: config.jobQueueSchema }, 'job worker listening');
  } catch (error) {
    logger.error({ err: error }, 'failed to start job worker');
    await worker.stop().catch(() => undefined);
    await pool.end();
    process.exitCode = 1;
  }
}

const entryArg = process.argv[1];
const isDirectExecution = entryArg !== undefined && import.meta.url === pathToFileURL(path.resolve(entryArg)).href;

if (isDirectExecution) {
  void runStandaloneWorker();
}
