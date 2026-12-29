import type { Pool, PoolClient } from 'pg';
import { applyTenantSessionSettings, withTenantContext, type TenantContext } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { CUSTOM_PRESETS, isPermission, type CustomRole, type RoleScopes } from './permissions.ts';

export async function readRoles(client: PoolClient, companyId: string, roleId?: string) {
  const { rows } = await client.query<CustomRole>(
    `
    SELECT r.id,r.name,r.preset,r.allowed_branch_ids AS "allowedBranchIds",
      r.allowed_cost_center_ids AS "allowedCostCenterIds",r.max_approval_amount_minor::text AS "maxApprovalAmountMinor",
      COALESCE(json_agg(json_build_object('permission',p.permission,'granted',p.granted)
        ORDER BY p.permission) FILTER (WHERE p.permission IS NOT NULL),'[]') AS overrides
    FROM roles r LEFT JOIN role_permissions p ON p.company_id=r.company_id AND p.role_id=r.id
    WHERE r.company_id=$1 AND ($2::uuid IS NULL OR r.id=$2)
    GROUP BY r.id ORDER BY r.name`,
    [companyId, roleId ?? null],
  );
  return rows;
}

// Membership discovery runs before selecting a tenant. For calls already in a transaction,
// roll back only the temporary tenant settings, including SET LOCAL ROLE, after the read.
export async function loadAssignedRole(database: Pick<Pool | PoolClient, 'query'>, ctx: TenantContext, id: string) {
  const load = async (client: PoolClient) => {
    const [role] = await readRoles(client, ctx.companyId, id);
    if (!role || !CUSTOM_PRESETS.includes(role.preset) || role.overrides.some((p) => !isPermission(p.permission))) {
      throw new AppError(403, 'INVALID_ROLE', 'The assigned role is unavailable.');
    }
    return role;
  };
  if (!('release' in database)) return withTenantContext(database as Pool, ctx, load);
  const client = database as PoolClient;
  await client.query('SAVEPOINT read_custom_role');
  try {
    await applyTenantSessionSettings(client, ctx);
    return await load(client);
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT read_custom_role');
    await client.query('RELEASE SAVEPOINT read_custom_role');
  }
}

export function assertDimensions(
  scope: RoleScopes | undefined,
  branchId: string | null | undefined,
  lines: readonly { costCenterId?: string | null }[] = [],
) {
  if (scope?.allowedBranchIds && (!branchId || !scope.allowedBranchIds.includes(branchId.toLowerCase()))) {
    throw new AppError(403, 'BRANCH_FORBIDDEN', 'This branch is outside your assigned scope.');
  }
  const centers = scope?.allowedCostCenterIds;
  if (
    centers &&
    (!lines.length || lines.some((line) => !line.costCenterId || !centers.includes(line.costCenterId.toLowerCase())))
  ) {
    throw new AppError(403, 'COST_CENTER_FORBIDDEN', 'Every line must use an assigned cost center.');
  }
}

export function assertApprovalAmount(scope: RoleScopes | undefined, amount: bigint) {
  if (scope?.maxApprovalAmountMinor != null && (amount < 0n || amount > BigInt(scope.maxApprovalAmountMinor))) {
    throw new AppError(403, 'APPROVAL_LIMIT_EXCEEDED', 'This amount exceeds your approval limit.');
  }
}
