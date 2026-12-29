import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { resolveOrganisationMembership } from '../auth/access.ts';
import { getAuth, withRequestTenantContext } from '../auth/context.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { readRoles } from '../auth/customRoles.ts';
import { CUSTOM_PRESETS, PERMISSIONS, customPermissions, permissionsForRole } from '../auth/permissions.ts';

const ids = z
  .array(z.string().uuid().toLowerCase())
  .min(1)
  .max(500)
  .refine((items) => new Set(items).size === items.length)
  .nullish();
const definition = z
  .object({
    name: z.string().trim().min(1).max(80),
    preset: z.enum(CUSTOM_PRESETS),
    overrides: z
      .array(z.object({ permission: z.enum(PERMISSIONS), granted: z.boolean() }).strict())
      .max(PERMISSIONS.length)
      .default([]),
    allowedBranchIds: ids,
    allowedCostCenterIds: ids,
    maxApprovalAmountMinor: z
      .string()
      .max(19)
      .regex(/^(0|[1-9]\d*)$/)
      .refine((s) => s.length <= 19 && /^\d+$/.test(s) && BigInt(s) <= 9223372036854775807n)
      .nullish(),
  })
  .strict()
  .refine(({ preset, overrides }) => {
    const permissions = customPermissions(preset, overrides);
    return (
      new Set(overrides.map((o) => o.permission)).size === overrides.length &&
      !overrides.some((o) => o.permission === 'MANAGE_USERS_AND_ORG') &&
      (!permissions.includes('EXPORT_PAYROLL_BANK_FILES') || permissions.includes('VIEW_PAYROLL_PII'))
    );
  }, 'Use unique company permissions. Payroll bank exports require payroll PII access.');

const config = { auth: { mode: 'company', permission: 'MANAGE_USERS_AND_ORG' } } as const;
const root = '/companies/:companyId/roles';
async function actor(request: FastifyRequest, db: import('pg').Pool) {
  const auth = getAuth(request);
  const membership = await resolveOrganisationMembership(db, auth.user.id, auth.company!.organisationId);
  if (!membership?.permissions.includes('MANAGE_USERS_AND_ORG'))
    throw new AppError(403, 'FORBIDDEN', 'Organisation administrator access is required.');
  if (!auth.user.emailVerifiedAt)
    throw new AppError(403, 'EMAIL_VERIFICATION_REQUIRED', 'Verify your email before managing roles.');
  return {
    companyId: auth.company!.id,
    organisationId: auth.company!.organisationId,
    actorUserId: auth.user.id,
    sessionId: auth.session.id,
    requestId: request.id,
    ip: request.ip,
  };
}

export const customRoleRoutes: FastifyPluginAsync = async (app) => {
  app.get(root, { config }, async (request) => {
    const { companyId } = await actor(request, app.db);
    return withRequestTenantContext(request, app.db, async (client) => {
      const roles = await readRoles(client, companyId);
      const assignments = await client.query(
        `SELECT m.user_id AS "userId",cm.custom_role_id AS "roleId"
 FROM company_memberships cm JOIN memberships m ON m.id=cm.membership_id
 WHERE cm.company_id=$1 AND cm.status='ACTIVE' AND m.status='ACTIVE' AND cm.custom_role_id IS NOT NULL`,
        [companyId],
      );
      const branches = await client.query(
        "SELECT id,code,name_en AS name FROM branches WHERE company_id=$1 AND status='ACTIVE' ORDER BY code",
        [companyId],
      );
      const costCenters = await client.query(
        'SELECT id,code,name_en AS name FROM cost_centers WHERE company_id=$1 AND is_active ORDER BY code',
        [companyId],
      );
      return {
        roles,
        assignments: assignments.rows,
        branches: branches.rows,
        costCenters: costCenters.rows,
        presets: CUSTOM_PRESETS.map((preset) => ({ preset, permissions: permissionsForRole(preset) })),
        permissions: PERMISSIONS.filter((p) => p !== 'MANAGE_USERS_AND_ORG'),
      };
    });
  });

  app.post(root, { config }, async (request, reply) => {
    const audit = await actor(request, app.db);
    const body = parseInput(definition, request.body);
    const role = await withRequestTenantContext(request, app.db, async (client) => {
      const { companyId } = audit;
      const { allowedBranchIds, allowedCostCenterIds } = body;
      if (
        allowedBranchIds &&
        (
          await client.query(
            "SELECT id FROM branches WHERE company_id=$1 AND status='ACTIVE' AND id=ANY($2::uuid[]) FOR SHARE",
            [companyId, allowedBranchIds],
          )
        ).rowCount !== allowedBranchIds.length
      )
        throw new AppError(400, 'INVALID_BRANCH_SCOPE', 'Select active branches from this company.');
      if (
        allowedCostCenterIds &&
        (
          await client.query(
            'SELECT id FROM cost_centers WHERE company_id=$1 AND is_active AND id=ANY($2::uuid[]) FOR SHARE',
            [companyId, allowedCostCenterIds],
          )
        ).rowCount !== allowedCostCenterIds.length
      )
        throw new AppError(400, 'INVALID_COST_CENTER_SCOPE', 'Select active cost centers from this company.');
      const inserted = await client.query(
        `INSERT INTO roles(company_id,name,preset,allowed_branch_ids,allowed_cost_center_ids,max_approval_amount_minor)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
        [companyId, body.name, body.preset, allowedBranchIds, allowedCostCenterIds, body.maxApprovalAmountMinor],
      );
      if (!inserted.rowCount) throw new AppError(409, 'ROLE_EXISTS', 'This role name is already in use.');
      const id = inserted.rows[0].id;
      await client.query(
        `INSERT INTO role_permissions(company_id,role_id,permission,granted)
 SELECT $1,$2,permission,granted FROM jsonb_to_recordset($3::jsonb) AS p(permission text,granted boolean)`,
        [companyId, id, JSON.stringify(body.overrides)],
      );
      await writeAuditEvent(client, {
        ...audit,
        action: 'company.role.created',
        entityType: 'role',
        entityId: id,
        after: body,
      });
      return (await readRoles(client, companyId, id))[0];
    });
    reply.code(201);
    return { role };
  });

  app.patch(root + '/members/:userId', { config }, async (request) => {
    const audit = await actor(request, app.db);
    const { userId } = parseInput(z.object({ userId: z.string().uuid().toLowerCase() }), request.params);
    const { roleId } = parseInput(z.object({ roleId: z.string().uuid().nullable() }).strict(), request.body);
    if (userId === audit.actorUserId) throw new AppError(403, 'FORBIDDEN', 'You cannot change your own role.');
    return withRequestTenantContext(request, app.db, async (client) => {
      const { companyId, organisationId } = audit;
      const { rows } = await client.query(
        `SELECT cm.id,cm.custom_role_id,m.role,cm.role_override
 FROM memberships m JOIN company_memberships cm ON cm.membership_id=m.id
 WHERE m.organisation_id=$1 AND m.user_id=$2 AND cm.company_id=$3 AND m.status='ACTIVE' AND cm.status='ACTIVE'
 FOR UPDATE OF m,cm`,
        [organisationId, userId, companyId],
      );
      const target = rows[0];
      if (!target) throw new AppError(404, 'GRANT_NOT_FOUND', 'An active company grant is required.');
      if ([target.role, target.role_override].some((r) => r === 'OWNER' || r === 'ADMIN'))
        throw new AppError(403, 'FORBIDDEN', 'Administrative memberships cannot be assigned custom roles.');
      if (roleId && !(await readRoles(client, companyId, roleId)).length)
        throw new AppError(404, 'ROLE_NOT_FOUND', 'Role not found.');
      if (target.custom_role_id !== roleId) {
        await client.query('UPDATE company_memberships SET custom_role_id=$1 WHERE id=$2 AND company_id=$3', [
          roleId,
          target.id,
          companyId,
        ]);
        await client.query(
          "UPDATE sessions SET revoked_at=now(), revoked_reason='ROLE_CHANGED',active_company_id=NULL,active_organisation_id=NULL WHERE user_id=$1 AND revoked_at IS NULL",
          [userId],
        );
        await writeAuditEvent(client, {
          ...audit,
          action: 'company.role.assigned',
          entityType: 'company_membership',
          entityId: target.id,
          before: { roleId: target.custom_role_id },
          after: { userId, roleId },
        });
      }
      return { userId, roleId };
    });
  });
};
