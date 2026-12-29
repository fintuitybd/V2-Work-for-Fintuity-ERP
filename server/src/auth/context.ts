import type { FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import type { AppConfig } from '../config.ts';
import {
  runWithOrganisationAsyncContext,
  runWithTenantAsyncContext,
  withOrganisationContext,
  withTenantContext,
} from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { resolveCompanyAccess, resolveOrganisationMembership } from './access.ts';
import { writeAuditEvent } from './audit.ts';
import { safeRequestPath } from '../redact.ts';
import { hasDimensions, isPermission } from './permissions.ts';
import { createPilotExclusionError, resolvePilotRouteExclusion } from './pilotScope.ts';
import type { AuthRequestContext, AuthRouteConfig } from './routeConfig.ts';
import { isSandboxIdentity, loadSandboxIdentity } from './sandbox.ts';
import { resolveSession, verifyCsrf } from './session.ts';
import { readCookie, truncateUserAgent } from './tokens.ts';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function isMutating(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

function allowedOrigins(appOrigin: string): Set<string> {
  const origins = new Set<string>([appOrigin]);
  try {
    const parsed = new URL(appOrigin);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      for (const host of ['localhost', '127.0.0.1', '[::1]']) {
        const candidate = new URL(appOrigin);
        candidate.hostname = host;
        origins.add(candidate.origin);
      }
    }
  } catch {
    // appOrigin is validated at configuration load.
  }
  return origins;
}

function assertSameOrigin(request: FastifyRequest, origins: Set<string>): void {
  const origin = request.headers.origin;
  if (!origin) return;
  if (!origins.has(origin)) {
    throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'The request origin is not allowed.');
  }
}

async function auditDenied(
  database: Pick<Pool, 'query'>,
  request: FastifyRequest,
  auth: AuthRequestContext | undefined,
  reason: string,
): Promise<void> {
  const event = {
    organisationId: auth?.membership?.organisationId ?? auth?.company?.organisationId ?? null,
    companyId: auth?.company?.id ?? null,
    actorUserId: auth?.user.id ?? null,
    sessionId: auth?.session.id ?? null,
    action: 'auth.access.denied',
    entityType: 'route',
    entityId: `${request.method} ${safeRequestPath(request.url)}`,
    reason,
    ip: request.ip,
    userAgent: truncateUserAgent(request.headers['user-agent']),
    requestId: request.id,
  };
  try {
    const hasPoolConnect = typeof (database as Partial<Pool>).connect === 'function';
    if (auth?.company && hasPoolConnect) {
      await withTenantContext(
        database as Pool,
        { companyId: auth.company.id, organisationId: auth.company.organisationId },
        (client) => writeAuditEvent(client, event),
      );
      return;
    }
    if (auth?.membership && hasPoolConnect) {
      await withOrganisationContext(database as Pool, { organisationId: auth.membership.organisationId }, (client) =>
        writeAuditEvent(client, event),
      );
      return;
    }
    await writeAuditEvent(database, event);
  } catch (error) {
    request.log.error({ err: error }, 'failed to append access-denied audit event');
  }
}

export interface RouteWithAuthConfig {
  method: string | string[];
  url: string;
  config?: { auth?: AuthRouteConfig };
}

/** Fail startup when a route forgets to declare how it is authorized. */
export function validateAuthRouteOptions(route: RouteWithAuthConfig): void {
  const config = route.config?.auth;
  if (!config) {
    throw new Error(
      `Route ${route.method} ${route.url} must declare config.auth (public, optional, session, organisation or company).`,
    );
  }
  if (config.mode === 'organisation' || config.mode === 'company') {
    if (config.permission !== undefined && !isPermission(config.permission)) {
      throw new Error(`Route ${route.method} ${route.url} declares an unknown permission.`);
    }
    if (config.anyPermissions !== undefined) {
      for (const perm of config.anyPermissions) {
        if (!isPermission(perm)) {
          throw new Error(`Route ${route.method} ${route.url} declares an unknown permission.`);
        }
      }
    }
  }
}

export function createAuthGuard(config: AppConfig, database: Pool) {
  const origins = allowedOrigins(config.appOrigin);
  const pilotProfile = config.pilotScopeProfile ?? 'full';

  return async function authGuard(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    // Fastify still runs hooks for the not-found handler. There is no route to authorize there;
    // the dedicated 404 handler returns a stable envelope without touching tenant data.
    if (!request.routeOptions?.url) return;
    const routeConfig = request.routeOptions.config.auth as AuthRouteConfig | undefined;
    if (!routeConfig) {
      throw new AppError(500, 'ROUTE_AUTH_CONFIG_MISSING', 'Route authorization is not configured.');
    }

    const params = request.params as Record<string, string | undefined>;
    const mutating = isMutating(request.method);
    // The IdP posts a signed response, correlated to a single-use browser-bound request.
    if (mutating && request.routeOptions.url !== '/api/v1/auth/sso/saml/callback') assertSameOrigin(request, origins);
    if (routeConfig.mode === 'public') {
      const publicExclusion = resolvePilotRouteExclusion(pilotProfile, request.routeOptions.url, params);
      if (publicExclusion) {
        await auditDenied(database, request, undefined, `pilot_scope_excluded:${publicExclusion.exclusionId}`);
        throw createPilotExclusionError(pilotProfile, publicExclusion);
      }
      return;
    }

    const token = readCookie(request.headers.cookie, config.sessionCookieName);
    if (!token) {
      if (routeConfig.mode === 'optional') return;
      throw new AppError(401, 'UNAUTHENTICATED', 'Sign in is required.');
    }

    let resolved;
    try {
      resolved = await resolveSession(database, token, config);
    } catch (error) {
      // Public invitation acceptance may carry a stale cookie from an earlier session. Treat it
      // as anonymous rather than blocking the invitation; the service still requires a password
      // or an explicit, valid signed-in account.
      if (routeConfig.mode === 'optional' && error instanceof AppError && error.statusCode === 401) {
        return;
      }
      throw error;
    }
    if (isSandboxIdentity(resolved.user.email) || resolved.user.id === config.sandbox?.userId) {
      const { user, company } = await loadSandboxIdentity(database, config);
      if (
        resolved.user.id !== user.id ||
        resolved.session.activeCompanyId !== company.id ||
        resolved.session.activeOrganisationId !== company.organisationId
      ) {
        throw new AppError(401, 'SESSION_EXPIRED', 'The isolated sandbox session has ended.');
      }
    }
    const auth: AuthRequestContext = {
      user: resolved.user,
      session: resolved.session,
      permissions: [],
    };
    request.auth = auth;

    if (mutating && routeConfig.csrf !== false) {
      try {
        verifyCsrf(request.headers.cookie, request.headers['x-csrf-token'], resolved.session, config);
      } catch (error) {
        await auditDenied(database, request, auth, 'csrf_failed');
        throw error;
      }
    }

    if (routeConfig.mode === 'session' || routeConfig.mode === 'optional') {
      const exclusion = resolvePilotRouteExclusion(pilotProfile, request.routeOptions.url, params);
      if (exclusion) {
        await auditDenied(database, request, auth, `pilot_scope_excluded:${exclusion.exclusionId}`);
        throw createPilotExclusionError(pilotProfile, exclusion);
      }
      return;
    }

    if (routeConfig.mode === 'organisation') {
      const organisationId = params[routeConfig.organisationParam ?? 'organisationId'];
      const membership = isUuid(organisationId)
        ? await resolveOrganisationMembership(database, resolved.user.id, organisationId)
        : null;
      if (!membership) {
        await auditDenied(database, request, auth, 'organisation_membership_missing');
        throw new AppError(404, 'ORGANISATION_NOT_FOUND', 'Organisation not found.');
      }
      auth.membership = membership;
      auth.role = membership.role;
      auth.permissions = membership.permissions;
      const orgExclusion = resolvePilotRouteExclusion(pilotProfile, request.routeOptions.url, params);
      if (orgExclusion) {
        await auditDenied(database, request, auth, `pilot_scope_excluded:${orgExclusion.exclusionId}`);
        throw createPilotExclusionError(pilotProfile, orgExclusion);
      }
      if (routeConfig.permission && !auth.permissions.includes(routeConfig.permission)) {
        await auditDenied(database, request, auth, `permission:${routeConfig.permission}`);
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
      }
      if (
        routeConfig.anyPermissions &&
        routeConfig.anyPermissions.length > 0 &&
        !routeConfig.anyPermissions.some((permission) => auth.permissions.includes(permission))
      ) {
        await auditDenied(database, request, auth, `permission:${routeConfig.anyPermissions.join('|')}`);
        throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
      }
      return;
    }

    const companyId = params[routeConfig.companyParam ?? 'companyId'];
    const company = isUuid(companyId) ? await resolveCompanyAccess(database, resolved.user.id, companyId) : null;
    if (!company) {
      await auditDenied(database, request, auth, 'company_membership_missing');
      throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
    }
    const scope = company.customRole;
    const handlesAmount =
      routeConfig.scope === 'journal' ||
      routeConfig.scope === 'documentApproval' ||
      routeConfig.scope === 'amountApproval';
    // An unpriced approval or an implicit high-value override must not bypass a cap.
    if (scope?.maxApprovalAmountMinor != null && !handlesAmount && routeConfig.scope !== 'reference') {
      company.permissions = company.permissions.filter((p) => p !== 'APPROVE_HIGH_VALUE');
    }
    auth.company = company;
    auth.tenantContext = {
      companyId: company.id,
      organisationId: company.organisationId,
    };
    auth.role = company.role;
    auth.permissions = company.permissions;
    if (
      hasDimensions(scope) &&
      routeConfig.scope !== 'reference' &&
      routeConfig.scope !== 'journal' &&
      !(!scope?.allowedCostCenterIds && (routeConfig.scope === 'branch' || routeConfig.scope === 'documentApproval'))
    ) {
      await auditDenied(database, request, auth, 'unsupported_dimensions');
      throw new AppError(
        403,
        'DIMENSION_SCOPE_REQUIRED',
        'This operation requires access beyond your assigned dimensions.',
      );
    }
    const companyExclusion = resolvePilotRouteExclusion(pilotProfile, request.routeOptions.url, params);
    if (companyExclusion) {
      await auditDenied(database, request, auth, `pilot_scope_excluded:${companyExclusion.exclusionId}`);
      throw createPilotExclusionError(pilotProfile, companyExclusion);
    }
    if (routeConfig.permission && !company.permissions.includes(routeConfig.permission)) {
      await auditDenied(database, request, auth, `permission:${routeConfig.permission}`);
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
    if (
      routeConfig.anyPermissions &&
      routeConfig.anyPermissions.length > 0 &&
      !routeConfig.anyPermissions.some((permission) => company.permissions.includes(permission))
    ) {
      await auditDenied(database, request, auth, `permission:${routeConfig.anyPermissions.join('|')}`);
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
    }
  };
}

export function getAuth(request: FastifyRequest): AuthRequestContext {
  if (!request.auth) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Sign in is required.');
  }
  return request.auth;
}

/**
 * Wrap company- and organisation-scoped Fastify route handlers so they run inside a strictly
 * lexical AsyncLocalStorage scope after authGuard populates request.auth.
 */
export function wrapCompanyRouteWithTenantContext(route: RouteOptions): void {
  const mode = route.config?.auth?.mode;
  if ((mode !== 'company' && mode !== 'organisation') || typeof route.handler !== 'function') {
    return;
  }
  const originalHandler = route.handler;
  route.handler = function wrappedTenantRouteHandler(this, request, reply) {
    const auth = request.auth;
    if (mode === 'company' && auth?.tenantContext) {
      return runWithTenantAsyncContext(auth.tenantContext, () => originalHandler.call(this, request, reply));
    }
    if (mode === 'organisation' && auth?.membership) {
      return runWithOrganisationAsyncContext({ organisationId: auth.membership.organisationId }, () =>
        originalHandler.call(this, request, reply),
      );
    }
    return originalHandler.call(this, request, reply);
  };
}

/**
 * Execute database work inside a PostgreSQL transaction scoped to the authenticated company
 * tenant of the current request. Fails closed if the request lacks company tenant context.
 */
export async function withRequestTenantContext<T>(
  request: FastifyRequest,
  database: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const auth = getAuth(request);
  const tenantContext =
    auth.tenantContext ??
    (auth.company ? { companyId: auth.company.id, organisationId: auth.company.organisationId } : undefined);
  if (!tenantContext) {
    throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  }
  return withTenantContext(database, tenantContext, fn);
}
