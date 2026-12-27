import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { parseInput } from '../validation.ts';
import { isSandboxIdentity } from '../auth/sandbox.ts';
import { getAuth } from '../auth/context.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import { isValidIsoDate } from '../company/dates.ts';
import {
  exportAuditEventsCsv,
  exportOrganisationAuditEventsCsv,
  listAuditEvents,
  listOrganisationAuditEvents,
} from '../audit/auditQueryService.ts';
import { generateScopedTenantExitBundle } from '../audit/tenantExitService.ts';

const companyParams = z.object({ companyId: z.string().uuid() });
const organisationParams = z.object({ organisationId: z.string().uuid() });

const isoDateQueryParam = z
  .string()
  .trim()
  .min(10)
  .max(10)
  .refine((val) => isValidIsoDate(val), {
    message: 'Must be a valid calendar date in YYYY-MM-DD format.',
  });

const auditQuerySchema = z.object({
  from: isoDateQueryParam.optional(),
  to: isoDateQueryParam.optional(),
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(100).optional(),
  entityId: z.string().trim().max(200).optional(),
  actorUserId: z.string().uuid().optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

function companyContext(request: Parameters<typeof getAuth>[0]) {
  const auth = getAuth(request);
  if (!auth.company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  return {
    auth,
    audit: {
      organisationId: auth.company.organisationId,
      companyId: auth.company.id,
      actorUserId: auth.user.id,
      sessionId: auth.session.id,
      ip: request.ip,
      userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
      requestId: request.id,
    },
  };
}

export const auditRoutes: FastifyPluginAsync = async (app) => {
  // Audit records and exit bundles can identify other visitors to a shared sandbox.
  app.addHook('preHandler', async (request) => {
    if (isSandboxIdentity(getAuth(request).user.email)) {
      throw new AppError(403, 'SANDBOX_AUDIT_UNAVAILABLE', 'Audit data is unavailable in the practice sandbox.');
    }
  });

  app.get(
    '/companies/:companyId/audit-events',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(auditQuerySchema, request.query);
      return listAuditEvents(app.db, companyId, {
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.action ? { action: query.action } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
        ...(query.entityId ? { entityId: query.entityId } : {}),
        ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.limit ? { limit: query.limit } : {}),
        ...(query.offset ? { offset: query.offset } : {}),
      });
    },
  );

  app.get(
    '/companies/:companyId/audit-events/export.csv',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const context = companyContext(request);
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(auditQuerySchema, request.query);
      const exported = await exportAuditEventsCsv(
        app.db,
        companyId,
        {
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          ...(query.action ? { action: query.action } : {}),
          ...(query.entityType ? { entityType: query.entityType } : {}),
          ...(query.entityId ? { entityId: query.entityId } : {}),
          ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
          ...(query.q ? { q: query.q } : {}),
        },
        context.audit,
      );
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${exported.filename}"`);
      return exported.csv;
    },
  );

  app.get(
    '/organisations/:organisationId/audit-events',
    { config: { auth: { mode: 'organisation', permission: 'MANAGE_USERS_AND_ORG' } } },
    async (request) => {
      const { organisationId } = parseInput(organisationParams, request.params);
      const query = parseInput(auditQuerySchema, request.query);
      return listOrganisationAuditEvents(app.db, organisationId, {
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        ...(query.action ? { action: query.action } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
        ...(query.entityId ? { entityId: query.entityId } : {}),
        ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.limit ? { limit: query.limit } : {}),
        ...(query.offset ? { offset: query.offset } : {}),
      });
    },
  );

  app.get(
    '/organisations/:organisationId/audit-events/export.csv',
    { config: { auth: { mode: 'organisation', permission: 'MANAGE_USERS_AND_ORG' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      const { organisationId } = parseInput(organisationParams, request.params);
      const query = parseInput(auditQuerySchema, request.query);
      const exported = await exportOrganisationAuditEventsCsv(
        app.db,
        organisationId,
        {
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          ...(query.action ? { action: query.action } : {}),
          ...(query.entityType ? { entityType: query.entityType } : {}),
          ...(query.entityId ? { entityId: query.entityId } : {}),
          ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
          ...(query.q ? { q: query.q } : {}),
        },
        {
          actorUserId: auth.user.id,
          sessionId: auth.session.id,
          ip: request.ip,
          userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
          requestId: request.id,
        },
      );
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${exported.filename}"`);
      return exported.csv;
    },
  );

  app.get(
    '/companies/:companyId/tenant-exit/export',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const context = companyContext(request);
      const { companyId } = parseInput(companyParams, request.params);
      const includeSensitivePayrollPii = context.auth.permissions.includes('VIEW_PAYROLL_PII');
      const result = await generateScopedTenantExitBundle(
        app.db,
        companyId,
        { includeSensitivePayrollPii },
        context.audit,
      );
      reply.header('content-type', 'application/json; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${result.filename}"`);
      reply.header('x-content-sha256', result.manifest.bundleSha256);
      return result.bundleJson;
    },
  );
};
