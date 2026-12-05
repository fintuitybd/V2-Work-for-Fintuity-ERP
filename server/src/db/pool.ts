import { readFileSync } from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import type { AppConfig } from '../config.ts';

export const RLS_APP_ROLE = 'fintuity_rls_app';

interface RolePrivilegeRow {
  rolsuper: boolean;
  rolbypassrls: boolean;
  has_rls_role: boolean;
}

const poolShouldSwitchRoleCache = new WeakMap<Pool, Promise<boolean>>();

async function resolveShouldSwitchRlsRole(client: PoolClient, pool?: Pool): Promise<boolean> {
  const detection = client
    .query<RolePrivilegeRow>(
      `SELECT rolsuper,
              rolbypassrls,
              EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1) AS has_rls_role
         FROM pg_roles
        WHERE rolname = current_user`,
      [RLS_APP_ROLE],
    )
    .then((result) => {
      const row = result.rows[0];
      if (!row) return false;
      const bypassCapable = Boolean(row.rolsuper || row.rolbypassrls);
      if (!bypassCapable) {
        return false;
      }
      if (!row.has_rls_role) {
        // Do not permanently cache false if migration 0039 has not run yet.
        if (pool && poolShouldSwitchRoleCache.get(pool) === detection) {
          poolShouldSwitchRoleCache.delete(pool);
        }
        return false;
      }
      return true;
    })
    .catch((error) => {
      if (pool && poolShouldSwitchRoleCache.get(pool) === detection) {
        poolShouldSwitchRoleCache.delete(pool);
      }
      throw error;
    });

  if (pool) {
    poolShouldSwitchRoleCache.set(pool, detection);
  }
  return detection;
}

/**
 * Drop superuser / BYPASSRLS privilege inside the current transaction so PostgreSQL enforces
 * FORCE ROW LEVEL SECURITY even when local/CI pools connect as postgres.
 */
export async function applyRlsRoleIfBypass(client: PoolClient, pool?: Pool): Promise<void> {
  const cached = pool ? poolShouldSwitchRoleCache.get(pool) : undefined;
  const shouldSwitch = cached ? await cached : await resolveShouldSwitchRlsRole(client, pool);
  if (shouldSwitch) {
    await client.query(`SET LOCAL ROLE ${RLS_APP_ROLE}`);
  }
}

export function createPool(config: AppConfig): Pool {
  return new Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    idleTimeoutMillis: config.dbIdleTimeoutMs,
    connectionTimeoutMillis: config.dbConnectionTimeoutMs,
    application_name: 'ledgervault-api',
    ...(config.dbSsl === 'require'
      ? {
          ssl: {
            rejectUnauthorized: true,
            ...(config.dbSslCaFile ? { ca: readFileSync(config.dbSslCaFile, 'utf8') } : {}),
          },
        }
      : {}),
  });
}
