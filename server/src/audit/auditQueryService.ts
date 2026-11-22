import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { escapeCsvCell } from '../company/csv.ts';
import { isValidIsoDate } from '../company/dates.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface AuditEventDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  sessionId: string | null;
  reason: string | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditQueryInput {
  from?: string | null;
  to?: string | null;
  action?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
  q?: string | null;
  limit?: number;
  offset?: number;
}

interface AuditRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  session_id: string | null;
  reason: string | null;
  ip: string | null;
  user_agent: string | null;
  request_id: string | null;
  before_json: Record<string, unknown> | null;
  after_json: Record<string, unknown> | null;
  created_at: Date;
}

const AUDIT_SELECT = `
  SELECT ae.id, ae.action, ae.entity_type, ae.entity_id, ae.actor_user_id,
         u.name AS actor_name, u.email AS actor_email, ae.session_id, ae.reason, ae.ip,
         ae.user_agent, ae.request_id, ae.before_json, ae.after_json, ae.created_at
    FROM audit_events ae
    LEFT JOIN users u ON u.id = ae.actor_user_id
`;

/**
 * Pre-Card-02 dynamic company scope retained only for shadow comparison against frozen audit scopes.
 */
export const LEGACY_COMPANY_SCOPE = `
  (
    ae.company_id = $1
    OR (
      ae.company_id IS NULL
      AND ae.organisation_id = (SELECT organisation_id FROM companies WHERE id = $1)
      AND (ae.entity_type <> 'company' OR ae.entity_id = $1::text)
      AND (ae.after_json->>'companyId' IS NULL OR ae.after_json->>'companyId' = $1::text)
      AND (ae.before_json->>'companyId' IS NULL OR ae.before_json->>'companyId' = $1::text)
      AND EXISTS (
        SELECT 1
          FROM company_memberships cm
          JOIN memberships m ON m.id = cm.membership_id
         WHERE cm.company_id = $1
           AND cm.status = 'ACTIVE'
           AND m.status = 'ACTIVE'
           AND m.organisation_id = ae.organisation_id
           AND m.user_id = ae.actor_user_id
      )
    )
  )
`;

/**
 * Immutable client scope: events appear under company $1 iff they directly belong to company $1
 * or were frozen with a matching COMPANY entry in audit_event_scopes at write time.
 * Ambiguous legacy rows with company_id IS NULL remain excluded from client queries/exports.
 */
export const COMPANY_SCOPE = `
  (
    ae.company_id = $1
    OR EXISTS (
      SELECT 1
        FROM audit_event_scopes aes
       WHERE aes.audit_event_id = ae.id
         AND aes.scope_kind = 'COMPANY'
         AND aes.company_id = $1
    )
  )
`;

const ORGANISATION_SCOPE = `(ae.organisation_id = $1 AND ae.company_id IS NULL)`;

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function buildFilter(input: AuditQueryInput): { where: string[]; values: unknown[] } {
  const values: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    where.push(sql.replace('?', `$${values.length + 1}`));
  };
  if (input.from) {
    if (!isValidIsoDate(input.from)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid "from" date; expected YYYY-MM-DD.');
    }
    add("ae.created_at >= (?::timestamp AT TIME ZONE 'Asia/Dhaka')", input.from);
  }
  if (input.to) {
    if (!isValidIsoDate(input.to)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid "to" date; expected YYYY-MM-DD.');
    }
    add("ae.created_at < ((?::date + interval '1 day')::timestamp AT TIME ZONE 'Asia/Dhaka')", input.to);
  }
  if (input.action) add('ae.action = ?', input.action);
  if (input.entityType) add('ae.entity_type = ?', input.entityType);
  if (input.entityId) add('ae.entity_id = ?', input.entityId);
  if (input.actorUserId) add('ae.actor_user_id = ?', input.actorUserId);
  if (input.q) {
    const escaped = escapeIlikePattern(input.q.trim());
    values.push(`%${escaped}%`);
    const placeholder = `$${values.length + 1}`;
    where.push(
      `(ae.action ILIKE ${placeholder} ESCAPE '\\' OR ae.entity_type ILIKE ${placeholder} ESCAPE '\\' OR COALESCE(ae.entity_id, '') ILIKE ${placeholder} ESCAPE '\\' OR COALESCE(ae.reason, '') ILIKE ${placeholder} ESCAPE '\\')`,
    );
  }
  return { where, values };
}

function sanitizeCompanyPayload(
  payload: Record<string, unknown> | null,
  companyId: string | null,
): Record<string, unknown> | null {
  if (!payload || !companyId) return payload;
  if (!Array.isArray(payload.companyIds)) return payload;
  return {
    ...payload,
    companyIds: payload.companyIds.filter((value) => value === companyId),
  };
}

function mapRow(row: AuditRow, scopedCompanyId: string | null): AuditEventDto {
  return {
    id: row.id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    actorUserId: row.actor_user_id,
    actorName: row.actor_name,
    actorEmail: row.actor_email,
    sessionId: row.session_id,
    reason: row.reason,
    ip: row.ip,
    userAgent: row.user_agent,
    requestId: row.request_id,
    before: sanitizeCompanyPayload(row.before_json, scopedCompanyId),
    after: sanitizeCompanyPayload(row.after_json, scopedCompanyId),
    createdAt: row.created_at.toISOString(),
  };
}

async function listScopedAuditEvents(
  database: Queryable,
  scopePredicate: string,
  scopeId: string,
  scopedCompanyId: string | null,
  input: AuditQueryInput,
): Promise<{ entries: AuditEventDto[]; total: number; limit: number; offset: number }> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const offset = Math.max(input.offset ?? 0, 0);
  const filter = buildFilter(input);
  const scopeValues = [scopeId, ...filter.values];
  const where = [scopePredicate, ...filter.where];
  const count = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM audit_events ae WHERE ${where.join(' AND ')}`,
    scopeValues,
  );
  const values = [...scopeValues, limit, offset];
  const rows = await database.query<AuditRow>(
    `${AUDIT_SELECT}
      WHERE ${where.join(' AND ')}
      ORDER BY ae.created_at DESC, ae.id DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return {
    entries: rows.rows.map((row) => mapRow(row, scopedCompanyId)),
    total: Number(count.rows[0]?.total ?? 0),
    limit,
    offset,
  };
}

async function exportScopedAuditEventsCsv(
  database: Queryable,
  scopePredicate: string,
  scopeId: string,
  scopedCompanyId: string | null,
  input: AuditQueryInput,
  audit: {
    organisationId: string;
    companyId: string | null;
    actorUserId: string;
    sessionId: string;
    action: string;
    entityType: string;
    entityId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
  },
  filenamePrefix: string,
): Promise<{ csv: string; filename: string; rowCount: number }> {
  const filter = buildFilter(input);
  const scopeValues = [scopeId, ...filter.values];
  const where = [scopePredicate, ...filter.where];
  const count = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM audit_events ae WHERE ${where.join(' AND ')}`,
    scopeValues,
  );
  const total = Number(count.rows[0]?.total ?? 0);
  const maxRows = 20_000;
  if (total > maxRows) {
    throw new AppError(
      409,
      'AUDIT_EXPORT_TOO_LARGE',
      `This audit query has ${total.toLocaleString('en-US')} events. Narrow the date or action filter below ${maxRows.toLocaleString('en-US')} before exporting.`,
      { total, maxRows },
    );
  }
  const rows = await database.query<AuditRow>(
    `${AUDIT_SELECT}
      WHERE ${where.join(' AND ')}
      ORDER BY ae.created_at ASC, ae.id ASC
      LIMIT ${maxRows}`,
    scopeValues,
  );
  const header = [
    'created_at',
    'action',
    'entity_type',
    'entity_id',
    'actor_name',
    'actor_email',
    'actor_user_id',
    'session_id',
    'reason',
    'ip',
    'user_agent',
    'request_id',
    'before_json',
    'after_json',
  ];
  const lines = [header.join(',')];
  for (const row of rows.rows) {
    const before = sanitizeCompanyPayload(row.before_json, scopedCompanyId);
    const after = sanitizeCompanyPayload(row.after_json, scopedCompanyId);
    lines.push(
      [
        row.created_at.toISOString(),
        row.action,
        row.entity_type,
        row.entity_id,
        row.actor_name,
        row.actor_email,
        row.actor_user_id,
        row.session_id,
        row.reason,
        row.ip,
        row.user_agent,
        row.request_id,
        before ? JSON.stringify(before) : '',
        after ? JSON.stringify(after) : '',
      ]
        .map((value) => escapeCsvCell(value ?? ''))
        .join(','),
    );
  }
  await writeAuditEvent(database, {
    organisationId: audit.organisationId,
    companyId: audit.companyId,
    actorUserId: audit.actorUserId,
    sessionId: audit.sessionId,
    action: audit.action,
    entityType: audit.entityType,
    entityId: audit.entityId,
    after: {
      rowCount: rows.rows.length,
      filters: {
        from: input.from ?? null,
        to: input.to ?? null,
        action: input.action ?? null,
        entityType: input.entityType ?? null,
        actorUserId: input.actorUserId ?? null,
        q: input.q ?? null,
      },
    },
    reason: 'Audit log exported for review or external audit evidence.',
    ip: audit.ip,
    userAgent: audit.userAgent,
    requestId: audit.requestId,
  });
  const dhakaTodayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return {
    csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    filename: `${filenamePrefix}-${dhakaTodayIso}.csv`,
    rowCount: rows.rows.length,
  };
}

export async function listAuditEvents(
  database: Queryable,
  companyId: string,
  input: AuditQueryInput,
): Promise<{ entries: AuditEventDto[]; total: number; limit: number; offset: number }> {
  return listScopedAuditEvents(database, COMPANY_SCOPE, companyId, companyId, input);
}

export async function listOrganisationAuditEvents(
  database: Queryable,
  organisationId: string,
  input: AuditQueryInput,
): Promise<{ entries: AuditEventDto[]; total: number; limit: number; offset: number }> {
  return listScopedAuditEvents(database, ORGANISATION_SCOPE, organisationId, null, input);
}

export async function exportAuditEventsCsv(
  database: Queryable,
  companyId: string,
  input: AuditQueryInput,
  audit: {
    organisationId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
  },
): Promise<{ csv: string; filename: string; rowCount: number }> {
  return exportScopedAuditEventsCsv(
    database,
    COMPANY_SCOPE,
    companyId,
    companyId,
    input,
    {
      ...audit,
      companyId,
      action: 'audit.exported',
      entityType: 'audit_log',
      entityId: companyId,
    },
    `audit-log-${companyId}`,
  );
}

export async function exportOrganisationAuditEventsCsv(
  database: Queryable,
  organisationId: string,
  input: AuditQueryInput,
  audit: {
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
  },
): Promise<{ csv: string; filename: string; rowCount: number }> {
  return exportScopedAuditEventsCsv(
    database,
    ORGANISATION_SCOPE,
    organisationId,
    null,
    input,
    {
      ...audit,
      organisationId,
      companyId: null,
      action: 'audit.organisation_exported',
      entityType: 'organisation',
      entityId: organisationId,
    },
    `audit-log-org-${organisationId}`,
  );
}
