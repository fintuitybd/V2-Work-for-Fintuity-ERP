import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { applyRlsRoleIfBypass } from './pool.ts';

export interface TenantContext {
  companyId: string;
  organisationId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const tenantContextStorage = new AsyncLocalStorage<TenantContext | undefined>();

function assertValidUuid(value: string, fieldName: string): void {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new AppError(400, 'INVALID_TENANT_CONTEXT', `Invalid tenant context: ${fieldName} must be a valid UUID.`);
  }
}

function normalizeTenantContext(ctx: TenantContext): TenantContext {
  if (!ctx || typeof ctx !== 'object') {
    throw new AppError(400, 'INVALID_TENANT_CONTEXT', 'Tenant context is required.');
  }
  assertValidUuid(ctx.companyId, 'companyId');
  assertValidUuid(ctx.organisationId, 'organisationId');
  return Object.freeze({
    companyId: ctx.companyId,
    organisationId: ctx.organisationId,
  });
}

/**
 * Run a callback inside a strictly lexical AsyncLocalStorage tenant scope.
 * Never uses enterWith() so context cannot leak across requests.
 */
export function runWithTenantAsyncContext<T>(ctx: TenantContext, fn: () => T): T {
  const normalized = normalizeTenantContext(ctx);
  return tenantContextStorage.run(normalized, fn);
}

export function getActiveTenantContext(): TenantContext | undefined {
  return tenantContextStorage.getStore();
}

async function applyTenantSessionSettings(client: PoolClient, ctx: TenantContext, pool?: Pool): Promise<void> {
  await applyRlsRoleIfBypass(client, pool);
  await client.query(
    `SELECT set_config('app.current_company_id', $1, true), set_config('app.current_organisation_id', $2, true)`,
    [ctx.companyId, ctx.organisationId],
  );
}

/**
 * Execute work inside a PostgreSQL transaction bound to a validated tenant context with FORCE RLS
 * enforced and lexical AsyncLocalStorage propagation.
 */
export async function withTenantContext<T>(
  pool: Pool,
  ctx: TenantContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const normalized = normalizeTenantContext(ctx);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await applyTenantSessionSettings(client, normalized, pool);
    const result = await tenantContextStorage.run(normalized, () => fn(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Execute work inside a transaction with RLS role enforced and tenant GUCs explicitly cleared
 * so tenant-scoped queries fail closed with zero rows / policy violations.
 */
export async function withEnforcedRls<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await applyRlsRoleIfBypass(client, pool);
    await client.query(
      `SELECT set_config('app.current_company_id', '', true), set_config('app.current_organisation_id', '', true)`,
    );
    const result = await tenantContextStorage.run(undefined, () => fn(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Run a unit of work in a single PostgreSQL transaction. Every identity mutation that writes more
 * than one row (session + audit, invitation + audit, password + session revocation) must use this
 * helper so a failure cannot leave a half-applied security state.
 * When an active AsyncLocalStorage tenant context is set, enforces RLS and sets tenant GUCs.
 */
export async function withTransaction<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tenantCtx = getActiveTenantContext();
    if (tenantCtx) {
      await applyTenantSessionSettings(client, tenantCtx, pool);
    }
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function isPoolClient(database: Pool | PoolClient): database is PoolClient {
  return typeof (database as PoolClient).release === 'function';
}

/**
 * Run multi-query read operations inside one PostgreSQL REPEATABLE READ READ ONLY snapshot
 * so concurrent postings cannot split report totals or workbook tabs across different cutoffs.
 * When called with a Pool inside an active tenant AsyncLocalStorage context, enforces RLS and sets tenant GUCs.
 */
export async function withReadOnlySnapshot<T>(
  database: Pool | PoolClient,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (isPoolClient(database)) {
    return operation(database);
  }
  const client = await database.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tenantCtx = getActiveTenantContext();
    if (tenantCtx) {
      await applyTenantSessionSettings(client, tenantCtx, database);
    }
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
