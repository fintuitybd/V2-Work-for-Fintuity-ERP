import type { Pool } from 'pg';
import type { AppConfig } from '../config.ts';
import { AppError } from '../errors.ts';
import { withTenantContext, withTransaction } from '../db/transaction.ts';
import { beginMfa, checkProof, invalidFactor, type Proof } from './mfaService.ts';
import { listAccessibleCompanies, loadMemberships, loadUserById } from './access.ts';
import { writeAuditEvent } from './audit.ts';
import { assertPasswordPolicy, hashPassword, verifyDummyPassword, verifyPassword } from './password.ts';
import { issueSession, revokeSession, type IssuedSession, type SessionUserRow } from './session.ts';
import { hashEmail, normaliseEmail } from './tokens.ts';
import type { MembershipContext, CompanyAccess } from './types.ts';

export interface AuthContext {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  sessionId?: string | null;
}

interface LoginUserRow {
  id: string;
  status: string;
  password_hash: string | null;
  failed_login_attempts: number;
  locked_until: Date | null;
}

export interface LoginResult {
  issued: IssuedSession;
  user: SessionUserRow;
  memberships: MembershipContext[];
  companies: CompanyAccess[];
  activeCompanyId: string | null;
}

const GENERIC_LOGIN_ERROR = 'Email or password is incorrect.';

function genericLoginError(): AppError {
  return new AppError(401, 'INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR);
}

async function findLoginUser(pool: Pool, email: string): Promise<LoginUserRow | null> {
  const result = await pool.query<LoginUserRow>(
    `SELECT id, status, password_hash, failed_login_attempts, locked_until
       FROM users
      WHERE lower(email) = $1
      LIMIT 1`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function loginWithPassword(
  pool: Pool,
  config: AppConfig,
  input: { email: string; password: string },
  context: AuthContext,
) {
  const email = normaliseEmail(input.email);
  const user = await findLoginUser(pool, email);
  const emailHash = hashEmail(email);

  if (!user || user.status !== 'ACTIVE' || !user.password_hash) {
    await verifyDummyPassword(input.password);
    await writeAuditEvent(pool, {
      action: 'auth.login.failed',
      entityType: 'user',
      entityId: user?.id ?? null,
      actorUserId: user?.id ?? null,
      after: {
        reason: !user ? 'unknown_email' : user.status !== 'ACTIVE' ? 'inactive_account' : 'password_unavailable',
        emailHash,
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
    throw genericLoginError();
  }

  if (user.locked_until && user.locked_until.getTime() > Date.now()) {
    await verifyDummyPassword(input.password);
    await writeAuditEvent(pool, {
      action: 'auth.login.failed',
      entityType: 'user',
      entityId: user.id,
      actorUserId: user.id,
      after: { reason: 'account_locked' },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
    throw genericLoginError();
  }

  const passwordMatches = await verifyPassword(user.password_hash, input.password);

  if (!passwordMatches) {
    await withTransaction(pool, async (client) => {
      const current = await client.query<{ failed_login_attempts: number }>(
        'SELECT failed_login_attempts FROM users WHERE id = $1 FOR UPDATE',
        [user.id],
      );
      const nextAttempts = (current.rows[0]?.failed_login_attempts ?? user.failed_login_attempts) + 1;
      const lockedUntil =
        nextAttempts >= config.loginMaxAttempts ? new Date(Date.now() + config.loginLockMinutes * 60_000) : null;
      await client.query(
        `UPDATE users
            SET failed_login_attempts = $2,
                locked_until = $3
          WHERE id = $1`,
        [user.id, nextAttempts, lockedUntil],
      );
      await writeAuditEvent(client, {
        action: 'auth.login.failed',
        entityType: 'user',
        entityId: user.id,
        actorUserId: user.id,
        after: { reason: 'wrong_password', failedAttempts: nextAttempts, locked: Boolean(lockedUntil) },
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
        requestId: context.requestId ?? null,
      });
    });
    throw genericLoginError();
  }

  return finishLogin(pool, config, user.id, context, { passwordHash: user.password_hash });
}

type LoginEvidence = { passwordHash: string } | { membershipId: string } | { proof: Proof };

export async function finishLogin(
  pool: Pool,
  config: AppConfig,
  userId: string,
  context: AuthContext,
  evidence: LoginEvidence,
) {
  const user = await loadUserById(pool, userId);
  if (!user || user.status !== 'ACTIVE') throw genericLoginError();
  const memberships = await loadMemberships(pool, user.id);
  const companies = await listAccessibleCompanies(pool, user.id);
  const activeCompany = companies[0] ?? null;

  const txRunner = <T>(fn: Parameters<typeof withTransaction<T>>[1]) =>
    activeCompany
      ? withTenantContext(pool, { companyId: activeCompany.id, organisationId: activeCompany.organisationId }, fn)
      : withTransaction(pool, fn);

  return txRunner(async (client) => {
    const locked = await client.query<{ password_hash: string | null }>(
      "SELECT password_hash FROM users WHERE id=$1 AND status='ACTIVE' AND (locked_until IS NULL OR locked_until<=now()) FOR UPDATE",
      [user.id],
    );
    if (!locked.rowCount || ('passwordHash' in evidence && evidence.passwordHash !== locked.rows[0]?.password_hash))
      throw genericLoginError();
    const verified = 'proof' in evidence ? await checkProof(client, config, user.id, evidence.proof) : undefined;
    const membershipId = 'membershipId' in evidence ? evidence.membershipId : verified?.membershipId;
    if (membershipId) {
      const active = await client.query(
        "SELECT m.id FROM memberships m JOIN organisations o ON o.id=m.organisation_id WHERE m.user_id=$1 AND m.id=$2 AND m.status='ACTIVE' AND o.status='ACTIVE' AND m.sso_subject IS NOT NULL",
        [user.id, membershipId],
      );
      if (!active.rowCount) throw invalidFactor();
    }
    if (!verified) {
      const pending = await beginMfa(client, config, user, 'login', null, membershipId);
      if (pending) return pending;
    }
    await client.query(
      `UPDATE users
          SET last_login_at = now(), failed_login_attempts = 0, locked_until = NULL
        WHERE id = $1`,
      [user.id],
    );
    const issued = await issueSession(
      client,
      {
        userId: user.id,
        mfaVerified: Boolean(verified),
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
        activeOrganisationId: activeCompany?.organisationId ?? null,
        activeCompanyId: activeCompany?.id ?? null,
      },
      config,
    );
    await writeAuditEvent(client, {
      organisationId: activeCompany?.organisationId ?? null,
      companyId: activeCompany?.id ?? null,
      actorUserId: user.id,
      sessionId: issued.session.id,
      action: 'auth.login.succeeded',
      entityType: 'session',
      entityId: issued.session.id,
      after: { emailVerified: Boolean(user.emailVerifiedAt) },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
    return {
      issued,
      user: { ...user, lastLoginAt: new Date() },
      memberships,
      companies,
      activeCompanyId: activeCompany?.id ?? null,
      recoveryCodes: verified?.recoveryCodes,
    };
  });
}

export async function logoutSession(
  pool: Pool,
  sessionId: string,
  user: SessionUserRow,
  context: AuthContext,
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await revokeSession(client, sessionId, 'LOGOUT');
    await writeAuditEvent(client, {
      actorUserId: user.id,
      sessionId,
      action: 'auth.logout',
      entityType: 'session',
      entityId: sessionId,
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
  });
}

export interface SetPasswordInput {
  userId: string;
  sessionId: string;
  currentPassword: string;
  newPassword: string;
}

export async function changePassword(
  pool: Pool,
  config: AppConfig,
  input: SetPasswordInput,
  context: AuthContext,
): Promise<{ issued: IssuedSession }> {
  return withTransaction(pool, async (client) => {
    const userResult = await client.query<{ password_hash: string | null; email: string; name: string }>(
      'SELECT password_hash, email, name FROM users WHERE id = $1 AND status = $2 FOR UPDATE',
      [input.userId, 'ACTIVE'],
    );
    const user = userResult.rows[0];
    if (!user?.password_hash) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Sign in is required.');
    }
    const matches = await verifyPassword(user.password_hash, input.currentPassword);
    if (!matches) {
      throw new AppError(400, 'CURRENT_PASSWORD_INCORRECT', 'The current password is incorrect.');
    }
    assertPasswordPolicy(input.newPassword, config, { email: user.email, name: user.name });
    const nextHash = await hashPassword(input.newPassword, config);

    const currentSession = await client.query<{
      mfa_verified: boolean;
      active_organisation_id: string | null;
      active_company_id: string | null;
    }>(
      `SELECT mfa_verified,active_organisation_id, active_company_id
         FROM sessions
        WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
        FOR UPDATE`,
      [input.sessionId, input.userId],
    );
    if (!currentSession.rows[0]) throw genericLoginError();
    const activeOrgId = currentSession.rows[0]?.active_organisation_id ?? null;
    const activeCompanyId = currentSession.rows[0]?.active_company_id ?? null;

    await client.query(
      `UPDATE users
          SET password_hash = $2, password_changed_at = now(),
              failed_login_attempts = 0, locked_until = NULL
        WHERE id = $1`,
      [input.userId, nextHash],
    );
    await client.query('DELETE FROM identity_challenges WHERE user_id=$1', [input.userId]);
    const revoked = await client.query(
      `UPDATE sessions
          SET revoked_at = now(), revoked_reason = 'PASSWORD_CHANGED'
        WHERE user_id = $1 AND revoked_at IS NULL AND id <> $2`,
      [input.userId, input.sessionId],
    );
    await revokeSession(client, input.sessionId, 'PASSWORD_CHANGED_ROTATED');
    const issued = await issueSession(
      client,
      {
        userId: input.userId,
        mfaVerified: currentSession.rows[0].mfa_verified,
        ip: context.ip ?? null,
        userAgent: context.userAgent ?? null,
        activeOrganisationId: activeOrgId,
        activeCompanyId,
      },
      config,
    );
    await client.query(
      `UPDATE password_reset_tokens SET used_at = now()
        WHERE user_id = $1 AND used_at IS NULL`,
      [input.userId],
    );
    await writeAuditEvent(client, {
      actorUserId: input.userId,
      sessionId: issued.session.id,
      action: 'auth.password.changed',
      entityType: 'user',
      entityId: input.userId,
      after: {
        otherSessionsRevoked: revoked.rowCount ?? 0,
        sessionRotated: true,
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
    return { issued };
  });
}
