import type { Pool, PoolClient } from 'pg';
import type { AppConfig } from '../config.ts';
import { AppError } from '../errors.ts';
import { listAccessibleCompanies, loadMemberships, loadUserById } from './access.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export function isSandboxIdentity(email: string): boolean {
  return email.toLowerCase().endsWith('@sandbox.invalid');
}

export function enabledSandbox(config: AppConfig) {
  return config.nodeEnv === 'production' || process.env.NODE_ENV?.trim().toLowerCase() === 'production'
    ? undefined
    : config.sandbox;
}

export async function loadSandboxIdentity(database: Queryable, config: AppConfig) {
  const sandbox = enabledSandbox(config);
  if (!sandbox) throw new AppError(403, 'SANDBOX_LOGIN_DISABLED', 'Sandbox login is disabled in this environment.');

  // A passwordless account in a dedicated organisation is required, even if a
  // real company's ID was accidentally configured alongside a valid grant.
  const isolated = await database.query(
    `SELECT 1 FROM users WHERE id = $1 AND password_hash IS NULL
       AND NOT EXISTS (SELECT 1 FROM companies WHERE organisation_id = $2 AND id <> $3)
       AND NOT EXISTS (SELECT 1 FROM memberships WHERE organisation_id = $2 AND user_id <> $1 AND status = 'ACTIVE')`,
    [sandbox.userId, sandbox.organisationId, sandbox.companyId],
  );
  const user = await loadUserById(database, sandbox.userId);
  const memberships = await loadMemberships(database, sandbox.userId);
  const companies = await listAccessibleCompanies(database, sandbox.userId);
  const [membership] = memberships;
  const [company] = companies;
  if (
    !isolated.rowCount ||
    !user ||
    user.status !== 'ACTIVE' ||
    !isSandboxIdentity(user.email) ||
    memberships.length !== 1 ||
    membership?.organisationId !== sandbox.organisationId ||
    membership.permissions.includes('MANAGE_USERS_AND_ORG') ||
    companies.length !== 1 ||
    company?.id !== sandbox.companyId ||
    company.organisationId !== sandbox.organisationId ||
    !company.explicitScope ||
    company.permissions.includes('MANAGE_USERS_AND_ORG')
  ) {
    throw new AppError(403, 'SANDBOX_SCOPE_INVALID', 'The isolated sandbox account is unavailable.');
  }
  return { user, memberships, companies, company };
}
