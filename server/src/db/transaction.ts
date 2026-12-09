import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { applyRlsRoleIfBypass } from './pool.ts';

export interface TenantContext {
  companyId: string;
  organisationId: string;
}

export interface OrganisationContext {
  organisationId: string;
}

export interface ActiveScope {
  companyId: string | null;
  organisationId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAW_POOL = Symbol('fintuity.rawPool');

interface ProxiedPool extends Pool {
  [RAW_POOL]?: Pool;
}

const tenantContextStorage = new AsyncLocalStorage<ActiveScope | undefined>();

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

function normalizeOrganisationContext(ctx: OrganisationContext): OrganisationContext {
  if (!ctx || typeof ctx !== 'object') {
    throw new AppError(400, 'INVALID_TENANT_CONTEXT', 'Organisation context is required.');
  }
  assertValidUuid(ctx.organisationId, 'organisationId');
  return Object.freeze({
    organisationId: ctx.organisationId,
  });
}

/**
 * Unwrap a pool proxy created by wrapPoolWithTenantContext so WeakMap caches always key on the raw Pool.
 */
export function unwrapPool(pool: Pool): Pool {
  let current = pool as ProxiedPool;
  while (current && current[RAW_POOL]) {
    current = current[RAW_POOL] as ProxiedPool;
  }
  return current;
}

/**
 * Run a callback inside a strictly lexical AsyncLocalStorage company tenant scope.
 * Never uses enterWith() so context cannot leak across requests.
 */
export function runWithTenantAsyncContext<T>(ctx: TenantContext, fn: () => T): T {
  const normalized = normalizeTenantContext(ctx);
  return tenantContextStorage.run(normalized, fn);
}

/**
 * Run a callback inside a strictly lexical AsyncLocalStorage organisation scope (companyId = null).
 */
export function runWithOrganisationAsyncContext<T>(ctx: OrganisationContext, fn: () => T): T {
  const normalized = normalizeOrganisationContext(ctx);
  return tenantContextStorage.run(
    Object.freeze({
      companyId: null,
      organisationId: normalized.organisationId,
    }),
    fn,
  );
}

export function getActiveScope(): ActiveScope | undefined {
  return tenantContextStorage.getStore();
}

export function getActiveTenantContext(): TenantContext | undefined {
  const scope = tenantContextStorage.getStore();
  if (!scope || scope.companyId === null) {
    return undefined;
  }
  return {
    companyId: scope.companyId,
    organisationId: scope.organisationId,
  };
}

export async function applyTenantSessionSettings(client: PoolClient, ctx: TenantContext, pool?: Pool): Promise<void> {
  const normalized = normalizeTenantContext(ctx);
  await applyRlsRoleIfBypass(client, pool ? unwrapPool(pool) : undefined);
  await client.query(
    `SELECT set_config('app.current_company_id', $1, true), set_config('app.current_organisation_id', $2, true)`,
    [normalized.companyId, normalized.organisationId],
  );
}

async function applyOrganisationSessionSettings(
  client: PoolClient,
  ctx: OrganisationContext,
  pool?: Pool,
): Promise<void> {
  const normalized = normalizeOrganisationContext(ctx);
  await applyRlsRoleIfBypass(client, pool ? unwrapPool(pool) : undefined);
  await client.query(
    `SELECT set_config('app.current_company_id', '', true), set_config('app.current_organisation_id', $1, true)`,
    [normalized.organisationId],
  );
}

async function applyActiveScopeSessionSettings(client: PoolClient, scope: ActiveScope, pool?: Pool): Promise<void> {
  if (scope.companyId !== null) {
    await applyTenantSessionSettings(
      client,
      { companyId: scope.companyId, organisationId: scope.organisationId },
      pool,
    );
  } else {
    await applyOrganisationSessionSettings(client, { organisationId: scope.organisationId }, pool);
  }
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
  const rawPool = unwrapPool(pool);
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN');
    await applyTenantSessionSettings(client, normalized, rawPool);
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
 * Execute work inside a PostgreSQL transaction bound to an organisation scope (companyId unset)
 * with FORCE RLS enforced and lexical AsyncLocalStorage propagation.
 */
export async function withOrganisationContext<T>(
  pool: Pool,
  ctx: OrganisationContext,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const normalized = normalizeOrganisationContext(ctx);
  const rawPool = unwrapPool(pool);
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN');
    await applyOrganisationSessionSettings(client, normalized, rawPool);
    const result = await tenantContextStorage.run(
      Object.freeze({ companyId: null, organisationId: normalized.organisationId }),
      () => fn(client),
    );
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
  const rawPool = unwrapPool(pool);
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN');
    await applyRlsRoleIfBypass(client, rawPool);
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
 * Wrap a pg Pool so direct pool.query(...) calls executed inside an active company or
 * organisation AsyncLocalStorage scope transparently run inside a RLS-scoped transaction.
 */
export function wrapPoolWithTenantContext(pool: Pool): Pool {
  const rawPool = unwrapPool(pool);
  return new Proxy(rawPool, {
    get(target, prop) {
      if (prop === RAW_POOL) {
        return rawPool;
      }
      if (prop === 'query') {
        return (...args: unknown[]) => {
          const scope = getActiveScope();
          const lastArg = args.length > 0 ? args[args.length - 1] : undefined;
          if (!scope || typeof lastArg === 'function') {
            return (rawPool.query as (...a: unknown[]) => unknown)(...args);
          }
          if (scope.companyId !== null) {
            return withTenantContext(
              rawPool,
              { companyId: scope.companyId, organisationId: scope.organisationId },
              (client) => (client.query as (...a: unknown[]) => Promise<unknown>)(...args),
            );
          }
          return withOrganisationContext(rawPool, { organisationId: scope.organisationId }, (client) =>
            (client.query as (...a: unknown[]) => Promise<unknown>)(...args),
          );
        };
      }
      if (prop === 'connect') {
        return (...args: unknown[]) => {
          if (getActiveScope()) {
            const err = new AppError(
              500,
              'DIRECT_POOL_CONNECT_FORBIDDEN',
              'Direct pool.connect() is forbidden inside an active tenant context; use withTransaction, withTenantContext, or withReadOnlySnapshot.',
            );
            const cb = args.find((arg) => typeof arg === 'function') as ((error: Error) => void) | undefined;
            if (cb) {
              cb(err);
              return;
            }
            return Promise.reject(err);
          }
          return (rawPool.connect as (...a: unknown[]) => unknown)(...args);
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Run a unit of work in a single PostgreSQL transaction. Every identity mutation that writes more
 * than one row (session + audit, invitation + audit, password + session revocation) must use this
 * helper so a failure cannot leave a half-applied security state.
 * When an active AsyncLocalStorage scope is set, enforces RLS and sets tenant/org GUCs.
 */
export async function withTransaction<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const rawPool = unwrapPool(pool);
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN');
    const scope = getActiveScope();
    if (scope) {
      await applyActiveScopeSessionSettings(client, scope, rawPool);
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
 * When called with a Pool inside an active AsyncLocalStorage scope, enforces RLS and sets tenant/org GUCs.
 */
export async function withReadOnlySnapshot<T>(
  database: Pool | PoolClient,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (isPoolClient(database)) {
    return operation(database);
  }
  const rawPool = unwrapPool(database);
  const client = await rawPool.connect();
  try {
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const scope = getActiveScope();
    if (scope) {
      await applyActiveScopeSessionSettings(client, scope, rawPool);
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
