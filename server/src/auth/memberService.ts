import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { withTransaction } from '../db/transaction.ts';
import { listAccessibleCompanies } from './access.ts';
import { writeAuditEvent } from './audit.ts';
import type { AuthContext } from './loginService.ts';
import { canAssignRole, effectiveRole, isRole, type Role } from './permissions.ts';
import type { MembershipContext } from './types.ts';

export interface UpdateMembershipInput {
  actor: MembershipContext;
  actorUserId: string;
  targetUserId: string;
  role?: Role;
  status?: 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
}

export interface UpsertCompanyGrantInput {
  actor: MembershipContext;
  actorUserId: string;
  targetUserId: string;
  companyId: string;
  roleOverride?: Role | null;
  requireExistingActive?: boolean;
}

export interface RevokeCompanyGrantInput {
  actor: MembershipContext;
  actorUserId: string;
  targetUserId: string;
  companyId: string;
}

export async function updateMembership(pool: Pool, input: UpdateMembershipInput, context: AuthContext): Promise<void> {
  if (input.targetUserId === input.actorUserId) {
    throw new AppError(403, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role or membership.');
  }

  await withTransaction(pool, async (client) => {
    // Lock every membership in the organisation. This serialises the last-owner check across
    // concurrent demotions/removals.
    const memberships = await client.query<{
      id: string;
      user_id: string;
      role: string;
      status: string;
    }>(
      `SELECT id, user_id, role, status
         FROM memberships
        WHERE organisation_id = $1
        FOR UPDATE`,
      [input.actor.organisationId],
    );
    const target = memberships.rows.find((row) => row.user_id === input.targetUserId);
    if (!target || !isRole(target.role)) {
      throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }

    const nextRole = input.role ?? target.role;
    const nextStatus = input.status ?? target.status;
    if (!isRole(nextRole)) {
      throw new AppError(400, 'INVALID_ROLE', 'Invalid role.');
    }
    if (nextRole === 'OWNER' && input.actor.role !== 'OWNER') {
      throw new AppError(403, 'FORBIDDEN', 'Only an owner can grant the owner role.');
    }

    const activeOwners = memberships.rows.filter((row) => row.role === 'OWNER' && row.status === 'ACTIVE');
    const removesActiveOwner =
      target.role === 'OWNER' && target.status === 'ACTIVE' && (nextRole !== 'OWNER' || nextStatus !== 'ACTIVE');
    if (removesActiveOwner && activeOwners.length <= 1) {
      throw new AppError(409, 'LAST_OWNER_PROTECTED', 'The last owner cannot be demoted or removed.');
    }
    if (target.role === 'OWNER' && input.actor.role !== 'OWNER') {
      throw new AppError(403, 'FORBIDDEN', 'Only an owner can modify or remove an owner.');
    }

    if (nextRole === target.role && nextStatus === target.status) {
      return;
    }

    const activeScopes = await client.query<{ company_id: string }>(
      `SELECT company_id
         FROM company_memberships
        WHERE organisation_id = $1 AND membership_id = $2 AND status = 'ACTIVE'
        FOR UPDATE`,
      [input.actor.organisationId, target.id],
    );
    const activeScopeCompanyIds = activeScopes.rows.map((row) => row.company_id);

    await client.query(
      `UPDATE memberships
          SET role = $2, status = $3
        WHERE id = $1`,
      [target.id, nextRole, nextStatus],
    );
    if (nextRole !== target.role && (nextRole === 'OWNER' || nextRole === 'ADMIN')) {
      await client.query(
        'UPDATE company_memberships SET custom_role_id=NULL WHERE membership_id=$1 AND organisation_id=$2 AND custom_role_id IS NOT NULL',
        [target.id, input.actor.organisationId],
      );
    }
    let companyMembershipsRevoked = 0;
    if (nextStatus === 'REMOVED') {
      const revokedCompanies = await client.query(
        `UPDATE company_memberships
            SET status = 'REVOKED',
                revoked_at = COALESCE(revoked_at, now()),
                revoked_by = $3
          WHERE organisation_id = $1 AND membership_id = $2 AND status <> 'REVOKED'`,
        [input.actor.organisationId, target.id, input.actorUserId],
      );
      companyMembershipsRevoked = revokedCompanies.rowCount ?? 0;
    }
    const revoked = await client.query(
      `UPDATE sessions
          SET revoked_at = now(),
              revoked_reason = 'ROLE_CHANGED',
              active_organisation_id = NULL,
              active_company_id = NULL
        WHERE user_id = $1
          AND revoked_at IS NULL
          AND (active_organisation_id = $2 OR active_organisation_id IS NULL)`,
      [input.targetUserId, input.actor.organisationId],
    );
    await writeAuditEvent(client, {
      organisationId: input.actor.organisationId,
      scopeCompanyIds: activeScopeCompanyIds,
      actorUserId: input.actorUserId,
      sessionId: context.sessionId ?? null,
      action: 'membership.updated',
      entityType: 'membership',
      entityId: target.id,
      before: { role: target.role, status: target.status },
      after: {
        role: nextRole,
        status: nextStatus,
        sessionsRevoked: revoked.rowCount ?? 0,
        companyMembershipsRevoked,
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });
  });
}

/**
 * Materializes explicit ACTIVE grants for active sibling companies when an implicit OWNER/ADMIN
 * (zero rows in company_memberships) first receives an explicit company grant or revocation.
 */
async function materializeSiblingImplicitGrants(
  client: PoolClient,
  organisationId: string,
  membershipId: string,
  excludedCompanyId: string,
  actorUserId: string,
): Promise<string[]> {
  const orgCompanies = await client.query<{ id: string }>(
    `SELECT id
       FROM companies
      WHERE organisation_id = $1 AND status = 'ACTIVE' AND id <> $2`,
    [organisationId, excludedCompanyId],
  );
  for (const sibling of orgCompanies.rows) {
    await client.query(
      `INSERT INTO company_memberships (organisation_id, company_id, membership_id, status, granted_by)
       VALUES ($1, $2, $3, 'ACTIVE', $4)
       ON CONFLICT (membership_id, company_id) DO NOTHING`,
      [organisationId, sibling.id, membershipId, actorUserId],
    );
  }
  return orgCompanies.rows.map((row) => row.id);
}

/**
 * Atomically grants or updates a per-company membership scope and optional role override.
 * Preserves sibling company grants (materializing implicit OWNER/ADMIN siblings before scoping).
 */
export async function upsertCompanyGrant(
  pool: Pool,
  input: UpsertCompanyGrantInput,
  context: AuthContext,
): Promise<{ companyId: string; roleOverride: Role | null; effectiveRole: Role; status: 'ACTIVE' }> {
  if (input.targetUserId === input.actorUserId) {
    throw new AppError(403, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role or company scope.');
  }

  return withTransaction(pool, async (client) => {
    const memberRes = await client.query<{ id: string; role: string; status: string }>(
      `SELECT id, role, status
         FROM memberships
        WHERE organisation_id = $1 AND user_id = $2
        FOR UPDATE`,
      [input.actor.organisationId, input.targetUserId],
    );
    const target = memberRes.rows[0];
    if (!target || target.status === 'REMOVED' || !isRole(target.role)) {
      throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    if (target.role === 'OWNER' && input.actor.role !== 'OWNER') {
      throw new AppError(403, 'FORBIDDEN', 'Only an owner can modify or grant company access for an owner.');
    }
    if (input.roleOverride !== undefined && input.roleOverride !== null) {
      if (!isRole(input.roleOverride)) {
        throw new AppError(400, 'INVALID_ROLE', 'Invalid role override.');
      }
      if (!canAssignRole(input.actor.role, input.roleOverride)) {
        throw new AppError(403, 'FORBIDDEN', 'You cannot assign that company role.');
      }
    }

    const companyRes = await client.query<{ id: string }>(
      `SELECT id
         FROM companies
        WHERE organisation_id = $1 AND id = $2 AND status = 'ACTIVE'`,
      [input.actor.organisationId, input.companyId],
    );
    if (!companyRes.rows[0]) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }

    const existingScopes = await client.query<{
      id: string;
      company_id: string;
      role_override: string | null;
      status: string;
    }>(
      `SELECT id, company_id, role_override, status
         FROM company_memberships
        WHERE organisation_id = $1 AND membership_id = $2
        FOR UPDATE`,
      [input.actor.organisationId, target.id],
    );
    const existing = existingScopes.rows.find((row) => row.company_id === input.companyId);

    if (input.requireExistingActive && (!existing || existing.status !== 'ACTIVE')) {
      throw new AppError(404, 'COMPANY_GRANT_NOT_FOUND', 'Active company grant not found for this member.');
    }

    let materializedSiblingIds: string[] = [];
    if (existingScopes.rows.length === 0 && (target.role === 'OWNER' || target.role === 'ADMIN')) {
      materializedSiblingIds = await materializeSiblingImplicitGrants(
        client,
        input.actor.organisationId,
        target.id,
        input.companyId,
        input.actorUserId,
      );
    }

    const nextRoleOverride: Role | null =
      input.roleOverride !== undefined
        ? input.roleOverride
        : existing && isRole(existing.role_override)
          ? existing.role_override
          : null;

    const upserted = await client.query<{ id: string }>(
      `INSERT INTO company_memberships (
         organisation_id, company_id, membership_id, role_override, status, granted_by, revoked_at, revoked_by
       ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, NULL, NULL)
       ON CONFLICT (membership_id, company_id)
       DO UPDATE SET
         role_override = EXCLUDED.role_override,
         custom_role_id = CASE WHEN company_memberships.status='ACTIVE' AND $6::boolean
                               THEN company_memberships.custom_role_id END,
         status = 'ACTIVE',
         granted_by = EXCLUDED.granted_by,
         revoked_at = NULL,
         revoked_by = NULL,
         updated_at = now()
       RETURNING id`,
      [
        input.actor.organisationId,
        input.companyId,
        target.id,
        nextRoleOverride,
        input.actorUserId,
        input.roleOverride === undefined,
      ],
    );
    const grantId = upserted.rows[0]!.id;
    const computedEffectiveRole = effectiveRole(target.role, nextRoleOverride);

    await writeAuditEvent(client, {
      organisationId: input.actor.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: context.sessionId ?? null,
      action: existing?.status === 'ACTIVE' ? 'company_membership.updated' : 'company_membership.granted',
      entityType: 'company_membership',
      entityId: grantId,
      before: existing ? { status: existing.status, roleOverride: existing.role_override } : null,
      after: {
        targetUserId: input.targetUserId,
        membershipId: target.id,
        companyId: input.companyId,
        status: 'ACTIVE',
        roleOverride: nextRoleOverride,
        effectiveRole: computedEffectiveRole,
        ...(materializedSiblingIds.length > 0 ? { materializedSiblingCompanyIds: materializedSiblingIds } : {}),
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });

    return {
      companyId: input.companyId,
      roleOverride: nextRoleOverride,
      effectiveRole: computedEffectiveRole,
      status: 'ACTIVE',
    };
  });
}

/**
 * Atomically revokes a single per-company grant by marking status = 'REVOKED'.
 * Preserves all other active grants for the user and keeps explicitScope = true even when
 * revoking the FINAL grant (preventing OWNER/ADMIN fallback into NOT EXISTS implicit access).
 */
export async function revokeCompanyGrant(
  pool: Pool,
  input: RevokeCompanyGrantInput,
  context: AuthContext,
): Promise<{ companyId: string; remainingActiveGrants: number; sessionsRevoked: number }> {
  if (input.targetUserId === input.actorUserId) {
    throw new AppError(403, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot revoke your own company access.');
  }

  return withTransaction(pool, async (client) => {
    const memberRes = await client.query<{ id: string; role: string; status: string }>(
      `SELECT id, role, status
         FROM memberships
        WHERE organisation_id = $1 AND user_id = $2
        FOR UPDATE`,
      [input.actor.organisationId, input.targetUserId],
    );
    const target = memberRes.rows[0];
    if (!target || target.status === 'REMOVED' || !isRole(target.role)) {
      throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }
    if (target.role === 'OWNER' && input.actor.role !== 'OWNER') {
      throw new AppError(403, 'FORBIDDEN', 'Only an owner can revoke company access for an owner.');
    }

    const companyRes = await client.query<{ id: string }>(
      `SELECT id
         FROM companies
        WHERE organisation_id = $1 AND id = $2`,
      [input.actor.organisationId, input.companyId],
    );
    if (!companyRes.rows[0]) {
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }

    const existingScopes = await client.query<{
      id: string;
      company_id: string;
      status: string;
      role_override: string | null;
    }>(
      `SELECT id, company_id, status, role_override
         FROM company_memberships
        WHERE organisation_id = $1 AND membership_id = $2
        FOR UPDATE`,
      [input.actor.organisationId, target.id],
    );

    let revokedGrantId: string;
    let prevStatus: string;
    let prevRoleOverride: string | null = null;

    if (existingScopes.rows.length === 0 && (target.role === 'OWNER' || target.role === 'ADMIN')) {
      // Materialize explicit ACTIVE grants for sibling companies before recording REVOKED on this
      // company, so revoking one client from an implicit admin never strips unrelated clients and
      // never leaves zero rows in company_memberships.
      await materializeSiblingImplicitGrants(
        client,
        input.actor.organisationId,
        target.id,
        input.companyId,
        input.actorUserId,
      );
      const insertedRevoked = await client.query<{ id: string }>(
        `INSERT INTO company_memberships (
           organisation_id, company_id, membership_id, status, revoked_at, revoked_by
         ) VALUES ($1, $2, $3, 'REVOKED', now(), $4)
         RETURNING id`,
        [input.actor.organisationId, input.companyId, target.id, input.actorUserId],
      );
      revokedGrantId = insertedRevoked.rows[0]!.id;
      prevStatus = 'IMPLICIT_ACTIVE';
    } else {
      const targetScope = existingScopes.rows.find((row) => row.company_id === input.companyId);
      if (!targetScope || targetScope.status === 'REVOKED') {
        throw new AppError(404, 'COMPANY_GRANT_NOT_FOUND', 'Active company grant not found for this member.');
      }
      revokedGrantId = targetScope.id;
      prevStatus = targetScope.status;
      prevRoleOverride = targetScope.role_override;

      await client.query(
        `UPDATE company_memberships
            SET status = 'REVOKED',
                revoked_at = now(),
                revoked_by = $2,
                updated_at = now()
          WHERE id = $1`,
        [revokedGrantId, input.actorUserId],
      );
    }

    const remainingRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM company_memberships cm
         JOIN companies c ON c.id = cm.company_id
        WHERE cm.organisation_id = $1
          AND cm.membership_id = $2
          AND cm.status = 'ACTIVE'
          AND c.status = 'ACTIVE'`,
      [input.actor.organisationId, target.id],
    );
    const remainingActiveGrants = Number(remainingRes.rows[0]?.count ?? '0');

    let sessionsRevoked = 0;
    if (remainingActiveGrants === 0) {
      const accessibleElsewhere = await listAccessibleCompanies(client, input.targetUserId);
      if (accessibleElsewhere.length === 0) {
        const revokedSessions = await client.query(
          `UPDATE sessions
              SET revoked_at = now(),
                  revoked_reason = 'COMPANY_ACCESS_REVOKED',
                  active_organisation_id = NULL,
                  active_company_id = NULL
            WHERE user_id = $1
              AND revoked_at IS NULL`,
          [input.targetUserId],
        );
        sessionsRevoked = revokedSessions.rowCount ?? 0;
      } else {
        const revokedOrgSessions = await client.query(
          `UPDATE sessions
              SET revoked_at = now(),
                  revoked_reason = 'COMPANY_ACCESS_REVOKED',
                  active_organisation_id = NULL,
                  active_company_id = NULL
            WHERE user_id = $1
              AND revoked_at IS NULL
              AND (active_organisation_id = $2 OR active_company_id = $3)`,
          [input.targetUserId, input.actor.organisationId, input.companyId],
        );
        sessionsRevoked = revokedOrgSessions.rowCount ?? 0;
      }
    }

    // Clear activeCompanyId on remaining live sessions pointing at the revoked company while
    // preserving active sessions on sibling/other firms (keeping the pair CHECK constraint valid).
    await client.query(
      `UPDATE sessions
          SET active_organisation_id = NULL,
              active_company_id = NULL
        WHERE user_id = $1
          AND revoked_at IS NULL
          AND active_company_id = $2`,
      [input.targetUserId, input.companyId],
    );

    await writeAuditEvent(client, {
      organisationId: input.actor.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: context.sessionId ?? null,
      action: 'company_membership.revoked',
      entityType: 'company_membership',
      entityId: revokedGrantId,
      before: { status: prevStatus, roleOverride: prevRoleOverride },
      after: {
        targetUserId: input.targetUserId,
        membershipId: target.id,
        companyId: input.companyId,
        status: 'REVOKED',
        explicitScope: true,
        remainingActiveGrants,
        sessionsRevoked,
      },
      ip: context.ip ?? null,
      userAgent: context.userAgent ?? null,
      requestId: context.requestId ?? null,
    });

    return { companyId: input.companyId, remainingActiveGrants, sessionsRevoked };
  });
}
