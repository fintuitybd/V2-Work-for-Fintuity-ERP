import type { TenantContext } from '../db/transaction.ts';
import type { Permission, Role } from './permissions.ts';
import type { CompanyAccess, MembershipContext } from './types.ts';
import type { SessionRecord, SessionUserRow } from './session.ts';

export type AuthRouteConfig =
  | { mode: 'public' }
  | { mode: 'optional'; csrf?: boolean }
  | { mode: 'session'; csrf?: boolean }
  | {
      mode: 'organisation';
      organisationParam?: string;
      permission?: Permission;
      anyPermissions?: readonly Permission[];
      csrf?: boolean;
    }
  | {
      mode: 'company';
      companyParam?: string;
      /** Opt in only when the handler validates the corresponding resource. */
      scope?: 'reference' | 'journal' | 'branch' | 'documentApproval' | 'amountApproval';
      permission?: Permission;
      anyPermissions?: readonly Permission[];
      csrf?: boolean;
    };

export interface AuthRequestContext {
  user: SessionUserRow;
  session: SessionRecord & { csrfTokenHash: string };
  membership?: MembershipContext;
  company?: CompanyAccess;
  tenantContext?: TenantContext;
  role?: Role;
  permissions: readonly Permission[];
}

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: AuthRouteConfig;
  }

  interface FastifyRequest {
    auth?: AuthRequestContext;
  }
}
