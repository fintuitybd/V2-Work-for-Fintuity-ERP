import type { Pool, PoolClient } from 'pg';

export interface AuditEventInput {
  organisationId?: string | null;
  companyId?: string | null;
  /** Optional explicit client audience when companyId is null (e.g., invitations across specific companies). */
  scopeCompanyIds?: readonly string[];
  actorUserId?: string | null;
  sessionId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

type Queryable = Pick<Pool | PoolClient, 'query'>;

/**
 * Append an identity/access event. Callers pass either the transaction client (so the audit row and
 * the mutation commit together) or the pool for a best-effort denial event. Secrets, passwords and
 * raw tokens must never be placed in before/after.
 */
export async function writeAuditEvent(database: Queryable, event: AuditEventInput): Promise<void> {
  const uniqueScopeCompanies =
    event.scopeCompanyIds && event.organisationId ? Array.from(new Set(event.scopeCompanyIds.filter(Boolean))) : [];

  if (uniqueScopeCompanies.length === 0) {
    await database.query(
      `INSERT INTO audit_events (
         organisation_id, company_id, actor_user_id, session_id, action, entity_type, entity_id,
         before_json, after_json, reason, ip, user_agent, request_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        event.organisationId ?? null,
        event.companyId ?? null,
        event.actorUserId ?? null,
        event.sessionId ?? null,
        event.action,
        event.entityType,
        event.entityId ?? null,
        event.before ?? null,
        event.after ?? null,
        event.reason ?? null,
        event.ip ?? null,
        event.userAgent ?? null,
        event.requestId ?? null,
      ],
    );
    return;
  }

  const inserted = await database.query<{ id: string }>(
    `INSERT INTO audit_events (
       organisation_id, company_id, actor_user_id, session_id, action, entity_type, entity_id,
       before_json, after_json, reason, ip, user_agent, request_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     RETURNING id`,
    [
      event.organisationId ?? null,
      event.companyId ?? null,
      event.actorUserId ?? null,
      event.sessionId ?? null,
      event.action,
      event.entityType,
      event.entityId ?? null,
      event.before ?? null,
      event.after ?? null,
      event.reason ?? null,
      event.ip ?? null,
      event.userAgent ?? null,
      event.requestId ?? null,
    ],
  );
  const auditEventId = inserted.rows[0]?.id;
  if (!auditEventId || !event.organisationId) return;

  for (const scopedCompanyId of uniqueScopeCompanies) {
    await database.query(
      `INSERT INTO audit_event_scopes (audit_event_id, organisation_id, company_id, scope_kind)
       VALUES ($1, $2, $3, 'COMPANY')
       ON CONFLICT (audit_event_id, company_id) WHERE company_id IS NOT NULL DO NOTHING`,
      [auditEventId, event.organisationId, scopedCompanyId],
    );
  }
}

/** Audit helper for denied requests. It must never make a denial succeed if audit storage fails. */
export async function writeDeniedAudit(
  database: Queryable,
  event: Omit<AuditEventInput, 'action'> & { action?: string },
): Promise<void> {
  await writeAuditEvent(database, { ...event, action: event.action ?? 'auth.access.denied' });
}
