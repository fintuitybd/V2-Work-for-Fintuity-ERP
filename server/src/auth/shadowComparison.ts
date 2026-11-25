import type { Pool, PoolClient } from 'pg';
import { COMPANY_SCOPE, LEGACY_COMPANY_SCOPE } from '../audit/auditQueryService.ts';
import { permissionsForRole, ROLES, type Role } from './permissions.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface AuditShadowDelta {
  oldCount: number;
  newCount: number;
  suppressedLegacyOrCrossClientEventIds: string[];
  addedFromFrozenScopeEventIds: string[];
  retainedEventIds: string[];
}

export interface GrantShadowDelta {
  userId: string;
  role: Role;
  hasRevokedGrant: boolean;
  oldAccessibleCount: number;
  newAccessibleCount: number;
  escalationPrevented: boolean;
}

export interface AccessAndAuditShadowReport {
  auditDeltas: Record<string, AuditShadowDelta>;
  grantDeltas: GrantShadowDelta[];
}

export interface PayrollRoleShadowDelta {
  oldCanViewUnredactedPayroll: boolean;
  newCanViewPii: boolean;
  canViewPii: boolean;
  canManagePayroll: boolean;
  canExportBankFiles: boolean;
  canPostToGl: boolean;
  oldCanExportBankFiles: boolean;
  bankExportChangedFromAllowToDeny: boolean;
  redactedFields: readonly string[];
}

export const PAYROLL_REDACTED_FIELDS = [
  'nidNumber',
  'etin',
  'basicSalaryPoisha',
  'basicSalaryBdt',
  'hraPoisha',
  'hraBdt',
  'medicalPoisha',
  'medicalBdt',
  'conveyancePoisha',
  'conveyanceBdt',
  'bankName',
  'bankAccountNumber',
  'bankRoutingNumber',
  'mfsNumber',
  'basicPoisha',
  'basicBdt',
  'otAmountPoisha',
  'otAmountBdt',
  'festivalBonusPoisha',
  'festivalBonusBdt',
  'grossPayPoisha',
  'grossPayBdt',
  'pfEmployeePoisha',
  'pfEmployeeBdt',
  'pfEmployerPoisha',
  'pfEmployerBdt',
  'tdsPoisha',
  'tdsBdt',
  'netPayPoisha',
  'netPayBdt',
] as const;

/**
 * Runs a non-mutating comparison between pre-Card-02 dynamic/NOT EXISTS visibility semantics and
 * Card-02 frozen audit scopes / non-revoked grant semantics across an organisation's companies.
 */
export async function compareAccessAndAuditShadow(
  database: Queryable,
  input: { organisationId: string; companyIds: readonly string[] },
): Promise<AccessAndAuditShadowReport> {
  const auditDeltas: Record<string, AuditShadowDelta> = {};

  for (const companyId of input.companyIds) {
    const oldRows = await database.query<{ id: string }>(
      `SELECT ae.id
         FROM audit_events ae
        WHERE ${LEGACY_COMPANY_SCOPE}
        ORDER BY ae.created_at DESC, ae.id DESC`,
      [companyId],
    );
    const newRows = await database.query<{ id: string }>(
      `SELECT ae.id
         FROM audit_events ae
        WHERE ${COMPANY_SCOPE}
        ORDER BY ae.created_at DESC, ae.id DESC`,
      [companyId],
    );

    const oldIds = oldRows.rows.map((r) => r.id);
    const newIds = newRows.rows.map((r) => r.id);
    const oldSet = new Set(oldIds);
    const newSet = new Set(newIds);

    auditDeltas[companyId] = {
      oldCount: oldIds.length,
      newCount: newIds.length,
      suppressedLegacyOrCrossClientEventIds: oldIds.filter((id) => !newSet.has(id)),
      addedFromFrozenScopeEventIds: newIds.filter((id) => !oldSet.has(id)),
      retainedEventIds: newIds.filter((id) => oldSet.has(id)),
    };
  }

  const companyCountRes = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM companies WHERE organisation_id = $1 AND status = 'ACTIVE'`,
    [input.organisationId],
  );
  const orgCompanyCount = Number(companyCountRes.rows[0]?.total ?? 0);

  const memberGrants = await database.query<{
    user_id: string;
    role: Role;
    active_count: string;
    revoked_count: string;
    total_count: string;
  }>(
    `SELECT m.user_id,
            m.role,
            count(cm.id) FILTER (WHERE cm.status = 'ACTIVE')::text AS active_count,
            count(cm.id) FILTER (WHERE cm.status = 'REVOKED')::text AS revoked_count,
            count(cm.id)::text AS total_count
       FROM memberships m
       LEFT JOIN company_memberships cm ON cm.membership_id = m.id
      WHERE m.organisation_id = $1
        AND m.status = 'ACTIVE'
      GROUP BY m.id, m.user_id, m.role`,
    [input.organisationId],
  );

  const grantDeltas: GrantShadowDelta[] = memberGrants.rows.map((row) => {
    const activeCount = Number(row.active_count);
    const revokedCount = Number(row.revoked_count);
    const totalCount = Number(row.total_count);
    const isAdminOrOwner = row.role === 'OWNER' || row.role === 'ADMIN';

    // Old pre-Card-02 bug: deleting sole row (or checking activeCount === 0) fell back to full org access for ADMIN/OWNER.
    const oldAccessibleCount = isAdminOrOwner && activeCount === 0 ? orgCompanyCount : activeCount;
    const newAccessibleCount = isAdminOrOwner && totalCount === 0 ? orgCompanyCount : activeCount;

    return {
      userId: row.user_id,
      role: row.role,
      hasRevokedGrant: revokedCount > 0,
      oldAccessibleCount,
      newAccessibleCount,
      escalationPrevented: oldAccessibleCount > newAccessibleCount,
    };
  });

  return { auditDeltas, grantDeltas };
}

/**
 * Compares pre-Card-02 coarse payroll access (tied to VIEW_REPORTS / EXPORT_DATA) against Card-02
 * least-privilege payroll PII, management and bank-file export permissions across all roles.
 */
export function comparePayrollShadow(): { byRole: Record<Role, PayrollRoleShadowDelta> } {
  const entries = ROLES.map((role) => {
    const perms = new Set(permissionsForRole(role));
    const oldCanViewUnredactedPayroll = perms.has('VIEW_REPORTS');
    const oldCanExportBankFiles = perms.has('EXPORT_DATA');
    const newCanViewPii = perms.has('VIEW_PAYROLL_PII');
    const canManagePayroll = perms.has('MANAGE_PAYROLL');
    const canExportBankFiles = perms.has('EXPORT_PAYROLL_BANK_FILES');
    const canPostToGl = perms.has('POST_TO_GL');
    const isRedactedViewer = !newCanViewPii && perms.has('VIEW_REPORTS');

    const delta: PayrollRoleShadowDelta = {
      oldCanViewUnredactedPayroll,
      newCanViewPii,
      canViewPii: newCanViewPii,
      canManagePayroll,
      canExportBankFiles,
      canPostToGl,
      oldCanExportBankFiles,
      bankExportChangedFromAllowToDeny: oldCanExportBankFiles && !canExportBankFiles,
      redactedFields: isRedactedViewer ? PAYROLL_REDACTED_FIELDS : [],
    };
    return [role, delta] as const;
  });

  return {
    byRole: Object.fromEntries(entries) as Record<Role, PayrollRoleShadowDelta>,
  };
}
