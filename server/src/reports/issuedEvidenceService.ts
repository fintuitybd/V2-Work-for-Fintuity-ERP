import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import {
  queryAuditPackPayrollDetailRows,
  renderNineTabAuditPackFromSnapshot,
  type AuditPackSnapshot,
} from './export.ts';
import {
  exportSection177Excel,
  getSection177Return,
  redactSection177SalaryPii,
  type Section177ExportProvenance,
  type WithholdingReturnDto,
} from './withholdingService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type IssuedReportKind = 'AUDIT_PACK' | 'CSV' | 'SECTION_177_RETURN';

export interface IssuedReportScopeMetadata {
  fiscalYearId: string | null;
  periodId: string | null;
  periodCode: string | null;
  from: string | null;
  to: string | null;
  asOf: string | null;
  branchId: string | null;
  branchScope: string | null;
}

export interface IssuedSourceJournalAnchor {
  journalId: string | null;
  journalNumber: string | null;
  postingDate: string | null;
  entryHash: string | null;
  hashVersion: number | null;
  digestCoverage: string | null;
}

export interface IssuedReportVersionSummaryDto {
  versionId: string;
  versionNumber: number;
  supersedesVersionId: string | null;
  amendmentReason: string | null;
  reportKind: IssuedReportKind;
  reportKey: string;
  scopeKey: string;
  format: 'XLSX' | 'CSV';
  scope: IssuedReportScopeMetadata;
  issuer: {
    userId: string;
    label: string;
  };
  templateVersion: string;
  ruleVersion: string;
  reviewStatus: string;
  sourceJournalAnchor: IssuedSourceJournalAnchor;
  snapshotAt: string;
  snapshotSha256: string;
  artifactSha256: string;
  issuedAt: string;
}

export type IssuedReportPayload =
  | { kind: 'AUDIT_PACK'; snapshot: AuditPackSnapshot }
  | { kind: 'CSV'; csvText: string; filename: string }
  | {
      kind: 'SECTION_177';
      returnId: string;
      redactedReturn: WithholdingReturnDto;
      provenance: Section177ExportProvenance;
    };

export interface IssuedReportAuditContext {
  organisationId: string;
  companyId: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
}

interface StoredIssuedReportAfterJson extends Omit<IssuedReportVersionSummaryDto, 'issuedAt'> {
  payload: IssuedReportPayload;
}

export function buildCsvScopeKey(
  reportKey: string,
  scope: {
    periodId: string | null;
    from: string | null;
    to: string | null;
    asOf: string | null;
    branchScope: string | null;
    branchId: string | null;
  },
  accountId?: string,
): string {
  return [
    reportKey,
    scope.periodId ?? '',
    scope.from ?? '',
    scope.to ?? '',
    scope.asOf ?? '',
    scope.branchScope ?? 'ALL',
    scope.branchId ?? '',
    accountId ?? '',
  ].join('|');
}

export async function getNextIssuedVersionLineage(
  database: Queryable,
  companyId: string,
  reportKind: IssuedReportKind,
  scopeKey: string,
): Promise<{ versionNumber: number; supersedesVersionId: string | null }> {
  const res = await database.query<{ count: number; latest_version_id: string | null }>(
    `SELECT COUNT(*)::int AS count,
            (
              SELECT entity_id
                FROM audit_events
               WHERE company_id = $1
                 AND entity_type = 'report_issued_version'
                 AND action = 'report.version_issued'
                 AND after_json->>'reportKind' = $2
                 AND after_json->>'scopeKey' = $3
               ORDER BY created_at DESC, id DESC
               LIMIT 1
            ) AS latest_version_id
       FROM audit_events
      WHERE company_id = $1
        AND entity_type = 'report_issued_version'
        AND action = 'report.version_issued'
        AND after_json->>'reportKind' = $2
        AND after_json->>'scopeKey' = $3`,
    [companyId, reportKind, scopeKey],
  );
  const row = res.rows[0];
  return {
    versionNumber: (row?.count ?? 0) + 1,
    supersedesVersionId: row?.latest_version_id ?? null,
  };
}

export async function recordIssuedReportVersion(
  database: Queryable,
  audit: IssuedReportAuditContext,
  input: {
    versionNumber?: number;
    supersedesVersionId?: string | null;
    amendmentReason?: string | null;
    reportKind: IssuedReportKind;
    reportKey: string;
    scopeKey: string;
    format: 'XLSX' | 'CSV';
    scope: IssuedReportScopeMetadata;
    issuerLabel: string;
    templateVersion: string;
    ruleVersion: string;
    reviewStatus: string;
    sourceJournalAnchor: IssuedSourceJournalAnchor;
    snapshotAt: string;
    snapshotSha256: string;
    artifactSha256: string;
    payload: IssuedReportPayload;
  },
): Promise<IssuedReportVersionSummaryDto> {
  const lineage =
    input.versionNumber !== undefined
      ? { versionNumber: input.versionNumber, supersedesVersionId: input.supersedesVersionId ?? null }
      : await getNextIssuedVersionLineage(database, audit.companyId, input.reportKind, input.scopeKey);

  const versionId = randomUUID();
  const afterData: StoredIssuedReportAfterJson = {
    versionId,
    versionNumber: lineage.versionNumber,
    supersedesVersionId: lineage.supersedesVersionId,
    amendmentReason: input.amendmentReason ?? null,
    reportKind: input.reportKind,
    reportKey: input.reportKey,
    scopeKey: input.scopeKey,
    format: input.format,
    scope: input.scope,
    issuer: {
      userId: audit.actorUserId,
      label: input.issuerLabel,
    },
    templateVersion: input.templateVersion,
    ruleVersion: input.ruleVersion,
    reviewStatus: input.reviewStatus,
    sourceJournalAnchor: input.sourceJournalAnchor,
    snapshotAt: input.snapshotAt,
    snapshotSha256: input.snapshotSha256,
    artifactSha256: input.artifactSha256,
    payload: input.payload,
  };

  await writeAuditEvent(database, {
    ...audit,
    action: 'report.version_issued',
    entityType: 'report_issued_version',
    entityId: versionId,
    after: afterData as unknown as Record<string, unknown>,
    reason: input.amendmentReason
      ? `Issued ${input.reportKey} v${lineage.versionNumber}: ${input.amendmentReason}`
      : `Issued immutable ${input.reportKey} v${lineage.versionNumber}.`,
  });

  const { payload: _omit, ...summary } = afterData;
  return {
    ...summary,
    issuedAt: input.snapshotAt,
  };
}

function mapSummaryRow(after: StoredIssuedReportAfterJson, createdAt: Date): IssuedReportVersionSummaryDto {
  return {
    versionId: after.versionId,
    versionNumber: after.versionNumber,
    supersedesVersionId: after.supersedesVersionId ?? null,
    amendmentReason: after.amendmentReason ?? null,
    reportKind: after.reportKind,
    reportKey: after.reportKey,
    scopeKey: after.scopeKey,
    format: after.format,
    scope: after.scope,
    issuer: after.issuer,
    templateVersion: after.templateVersion,
    ruleVersion: after.ruleVersion,
    reviewStatus: after.reviewStatus,
    sourceJournalAnchor: after.sourceJournalAnchor,
    snapshotAt: after.snapshotAt,
    snapshotSha256: after.snapshotSha256,
    artifactSha256: after.artifactSha256,
    issuedAt: createdAt.toISOString(),
  };
}

export async function listIssuedReportVersions(
  database: Queryable,
  companyId: string,
  filters: {
    reportKind?: IssuedReportKind;
    fiscalYearId?: string;
    periodCode?: string;
    limit?: number;
  } = {},
): Promise<IssuedReportVersionSummaryDto[]> {
  const values: unknown[] = [companyId];
  const conditions: string[] = [
    `company_id = $1`,
    `entity_type = 'report_issued_version'`,
    `action = 'report.version_issued'`,
  ];
  if (filters.reportKind) {
    values.push(filters.reportKind);
    conditions.push(`after_json->>'reportKind' = $${values.length}`);
  }
  if (filters.fiscalYearId) {
    values.push(filters.fiscalYearId);
    conditions.push(`after_json->'scope'->>'fiscalYearId' = $${values.length}`);
  }
  if (filters.periodCode) {
    values.push(filters.periodCode);
    conditions.push(`after_json->'scope'->>'periodCode' = $${values.length}`);
  }
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  values.push(limit);

  const res = await database.query<{
    after_json: Omit<StoredIssuedReportAfterJson, 'payload'>;
    created_at: Date;
  }>(
    `SELECT (after_json - 'payload') AS after_json, created_at
       FROM audit_events
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC, id DESC
      LIMIT $${values.length}`,
    values,
  );
  return res.rows.map((r) => mapSummaryRow(r.after_json as StoredIssuedReportAfterJson, r.created_at));
}

export async function getIssuedReportVersion(
  database: Queryable,
  companyId: string,
  versionId: string,
): Promise<{
  version: IssuedReportVersionSummaryDto;
  history: IssuedReportVersionSummaryDto[];
}> {
  const res = await database.query<{
    after_json: Omit<StoredIssuedReportAfterJson, 'payload'>;
    created_at: Date;
  }>(
    `SELECT (after_json - 'payload') AS after_json, created_at
       FROM audit_events
      WHERE company_id = $1
        AND entity_type = 'report_issued_version'
        AND action = 'report.version_issued'
        AND entity_id = $2
      ORDER BY created_at DESC
      LIMIT 1`,
    [companyId, versionId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, 'ISSUED_REPORT_NOT_FOUND', 'Issued report version not found.');
  }
  const version = mapSummaryRow(row.after_json as StoredIssuedReportAfterJson, row.created_at);

  const historyRes = await database.query<{
    after_json: Omit<StoredIssuedReportAfterJson, 'payload'>;
    created_at: Date;
  }>(
    `SELECT (after_json - 'payload') AS after_json, created_at
       FROM audit_events
      WHERE company_id = $1
        AND entity_type = 'report_issued_version'
        AND action = 'report.version_issued'
        AND after_json->>'reportKind' = $2
        AND after_json->>'scopeKey' = $3
      ORDER BY COALESCE((after_json->>'versionNumber')::int, 1) ASC, created_at ASC`,
    [companyId, version.reportKind, version.scopeKey],
  );
  const history = historyRes.rows.map((h) => mapSummaryRow(h.after_json as StoredIssuedReportAfterJson, h.created_at));
  return { version, history };
}

export async function reproduceIssuedReportArtifact(
  database: Queryable,
  companyId: string,
  versionId: string,
  options: { includePayrollPii: boolean },
): Promise<{
  version: IssuedReportVersionSummaryDto;
  buffer: Buffer;
  contentType: string;
  filename: string;
  reproducedArtifactSha256: string;
}> {
  const res = await database.query<{
    after_json: StoredIssuedReportAfterJson;
    created_at: Date;
  }>(
    `SELECT after_json, created_at
       FROM audit_events
      WHERE company_id = $1
        AND entity_type = 'report_issued_version'
        AND action = 'report.version_issued'
        AND entity_id = $2
      ORDER BY created_at DESC
      LIMIT 1`,
    [companyId, versionId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, 'ISSUED_REPORT_NOT_FOUND', 'Issued report version not found.');
  }
  const stored = row.after_json;
  const version = mapSummaryRow(stored, row.created_at);
  const payload = stored.payload;

  if (payload.kind === 'CSV') {
    const buffer = Buffer.from(payload.csvText, 'utf8');
    const reproducedArtifactSha256 = createHash('sha256').update(buffer).digest('hex');
    return {
      version,
      buffer,
      contentType: 'text/csv; charset=utf-8',
      filename: payload.filename,
      reproducedArtifactSha256,
    };
  }

  if (payload.kind === 'AUDIT_PACK') {
    const snapshot = payload.snapshot;
    const payrollDetailRows =
      options.includePayrollPii && snapshot.isDbBacked && snapshot.payrollRunIds.length > 0
        ? await queryAuditPackPayrollDetailRows(database, companyId, snapshot.payrollRunIds)
        : undefined;
    const { buffer, artifactSha256 } = await renderNineTabAuditPackFromSnapshot(snapshot, { payrollDetailRows });
    const safeFy = snapshot.fiscalYearId.replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      version,
      buffer,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      filename: `audit-pack-${safeFy}-v${version.versionNumber}.xlsx`,
      reproducedArtifactSha256: artifactSha256,
    };
  }

  let dto: WithholdingReturnDto;
  try {
    dto = await getSection177Return(database, companyId, payload.returnId);
  } catch {
    dto = payload.redactedReturn;
  }
  const projected = options.includePayrollPii ? dto : redactSection177SalaryPii(dto);
  const buffer = await exportSection177Excel(projected, payload.provenance);
  const reproducedArtifactSha256 = createHash('sha256').update(buffer).digest('hex');
  return {
    version,
    buffer,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: `Section177_${projected.taxPeriod}_v${version.versionNumber}.xlsx`,
    reproducedArtifactSha256,
  };
}
