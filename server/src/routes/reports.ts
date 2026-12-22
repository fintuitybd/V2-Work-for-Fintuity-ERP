import type { FastifyPluginAsync } from 'fastify';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { writeAuditEvent } from '../auth/audit.ts';
import { getAuth } from '../auth/context.ts';
import { createPilotExclusionError, resolveReportKeyExclusion } from '../auth/pilotScope.ts';
import { truncateUserAgent } from '../auth/tokens.ts';
import { formatDatabaseDate } from '../company/dates.ts';
import { withReadOnlySnapshot } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { JOURNAL_SOURCE_MODULES, JOURNAL_STATUSES } from '../ledger/constants.ts';
import { verifyCompanyJournalHashChain } from '../ledger/ledgerService.ts';
import { getReportCatalog, reportReviewStatusFor } from '../reports/catalog.ts';
import { loadFiscalYear } from '../reports/common.ts';
import { REPORT_DEFINITIONS } from '../reports/definitions.ts';
import { exportReportCsv, generateNineTabAuditPack, type CsvExportProvenanceContext } from '../reports/export.ts';
import { getCorporateTaxSchedule, getItaSection30Audit } from '../reports/incomeTaxService.ts';
import {
  buildCsvScopeKey,
  getIssuedReportVersion,
  getNextIssuedVersionLineage,
  listIssuedReportVersions,
  recordIssuedReportVersion,
  reproduceIssuedReportArtifact,
} from '../reports/issuedEvidenceService.ts';
import {
  createMushak65Transfer,
  getApAgeingReport,
  getArAgeingReport,
  getMushak610Report,
  getMushak621Report,
  getMushak65Report,
  getMushak68Report,
  getPurchaseVatRegisterReport,
  getSalesVatRegisterReport,
  getStockValuationReport,
  getVatReturnDraft,
  getWithholdingRegisterReport,
} from '../reports/registers.ts';
import {
  getBalanceSheetReport,
  getCashFlowReport,
  getChangesInEquityReport,
  getGeneralLedgerReport,
  getJournalListingReport,
  getProfitAndLossReport,
  getTrialBalanceReport,
} from '../reports/statements.ts';
import { REPORT_TEMPLATES } from '../reports/templates.ts';
import type { JournalListingDto, ReportEnvelope, VatRegisterReportDto } from '../reports/types.ts';
import {
  exportSection177Excel,
  generateSection177Return,
  getSection177Return,
  getStatementDrillDown,
  redactSection177SalaryPii,
  submitSection177Return,
  verifySection177Return,
} from '../reports/withholdingService.ts';
import { parseInput } from '../validation.ts';

const companyParams = z.object({ companyId: z.string().uuid() });
const auditPackParams = z.object({ companyId: z.string().uuid(), fiscalYearId: z.string().uuid() });
const ledgerParams = z.object({ companyId: z.string().uuid(), accountId: z.string().uuid() });
const issuedVersionParams = z.object({ companyId: z.string().uuid(), versionId: z.string().uuid() });
const exportParams = z.object({
  companyId: z.string().uuid(),
  reportKey: z.enum(REPORT_DEFINITIONS),
});

const amendmentQuery = z.object({
  amendmentReason: z.string().trim().min(1).max(300).optional(),
});

const issuedListQuery = z.object({
  reportKind: z.enum(['AUDIT_PACK', 'CSV', 'SECTION_177_RETURN']).optional(),
  fiscalYearId: z.string().uuid().optional(),
  periodCode: z.string().min(4).max(20).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const branchSchema = z.union([z.string().uuid(), z.literal('UNASSIGNED')]).optional();

const scopeQuery = z.object({
  periodId: z.string().uuid().optional(),
  from: z.string().min(10).max(10).optional(),
  to: z.string().min(10).max(10).optional(),
  asOf: z.string().min(10).max(10).optional(),
  comparativePeriodId: z.string().uuid().optional(),
  comparativeFrom: z.string().min(10).max(10).optional(),
  comparativeTo: z.string().min(10).max(10).optional(),
  comparativeAsOf: z.string().min(10).max(10).optional(),
  branchId: branchSchema,
  partyId: z.string().uuid().optional(),
  accountId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(500).optional(),
  status: z.enum(JOURNAL_STATUSES).optional(),
  sourceModule: z.enum(JOURNAL_SOURCE_MODULES).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).optional(),
});

const corporateTaxQuery = scopeQuery.extend({
  entityProfile: z.enum(['NON_PUBLIC_COMPANY', 'PUBLIC_LISTED', 'OPC', 'RMG_EXPORT', 'BANK_NBFI']).optional(),
  corporateTaxRateBps: z.coerce.number().int().min(0).max(10000).optional(),
  minimumTurnoverTaxRateBps: z.coerce.number().int().min(0).max(5000).optional(),
  cashPaymentsOver50kPoisha: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
  excessPerquisitesPoisha: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
  excessEntertainmentPoisha: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
  otherInadmissiblePoisha: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
  minimumTaxSettledFloorPoisha: z
    .string()
    .regex(/^[0-9]+$/)
    .optional(),
});

const section177SubmitSchema = z
  .object({
    submissionAckNumber: z.string().trim().min(1).max(120).optional().nullable(),
    challanReference: z.string().trim().min(1).max(120).optional().nullable(),
  })
  .optional()
  .default({});

function requireVerifiedEmail(auth: ReturnType<typeof getAuth>): void {
  if (!auth.user.emailVerifiedAt) {
    throw new AppError(
      403,
      'EMAIL_VERIFICATION_REQUIRED',
      'Verify your email address before submitting or modifying statutory filings.',
    );
  }
}

const exportAuditSchema = z.object({
  reportKey: z.enum(REPORT_DEFINITIONS),
  format: z.enum(['XLSX', 'PDF', 'PRINT']),
  periodId: z.string().uuid().optional().nullable(),
  from: z.string().min(10).max(10).optional().nullable(),
  to: z.string().min(10).max(10).optional().nullable(),
  asOf: z.string().min(10).max(10).optional().nullable(),
  comparativePeriodId: z.string().uuid().optional().nullable(),
  comparativeFrom: z.string().min(10).max(10).optional().nullable(),
  comparativeTo: z.string().min(10).max(10).optional().nullable(),
  comparativeAsOf: z.string().min(10).max(10).optional().nullable(),
  branchId: branchSchema.nullable(),
  accountId: z.string().uuid().optional().nullable(),
  rowCount: z.number().int().min(0).max(1_000_000).optional(),
});

const section177GenerateSchema = z.object({
  taxYear: z.string().min(4).max(10),
  taxPeriod: z.string().regex(/^[0-9]{4}-[0-9]{2}$/),
});

const section177GetQuery = z.object({
  period: z.string().optional(),
  returnId: z.string().uuid().optional(),
});

const section177ReturnParams = z.object({
  companyId: z.string().uuid(),
  returnId: z.string().uuid(),
});

const drillDownQuery = z.object({
  branchId: branchSchema,
  accountScope: z.enum(['profit', 'equity']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  noteRef: z.string().optional(),
  accountCode: z.string().optional(),
  accountId: z.string().uuid().optional(),
  from: z.string().min(10).max(10),
  to: z.string().min(10).max(10),
});

const mushak65CreateSchema = z.object({
  mushak65Serial: z.string().trim().min(1).max(120),
  transferDate: z.string().min(10).max(10),
  sourceWarehouseId: z.string().uuid(),
  destinationWarehouseId: z.string().uuid(),
  vehicleNo: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  totalValuePoisha: z.string().regex(/^[0-9]+$/),
  itemId: z.string().uuid().optional().nullable(),
  quantity: z.string().trim().min(1).max(40).optional().nullable(),
});

const exportScopeQuery = scopeQuery.extend({
  amendmentReason: z.string().trim().min(1).max(300).optional(),
});

type ScopeQuery = z.infer<typeof scopeQuery>;
type Queryable = Pick<Pool | PoolClient, 'query'>;

function formatIssuerLabel(auth: ReturnType<typeof getAuth>): string {
  const name = auth.user.name?.trim() || auth.user.email;
  const roleSuffix = auth.role ? ` (${auth.role})` : '';
  return `${name} <${auth.user.email}>${roleSuffix}`;
}

async function loadHeadJournalAnchor(database: Queryable, companyId: string) {
  const headRes = await database.query<{
    id: string;
    journal_number: string | null;
    posting_date: Date;
    entry_hash: string | null;
    hash_version: number | null;
  }>(
    `SELECT id, journal_number, posting_date, entry_hash, hash_version
       FROM journals
      WHERE company_id = $1 AND status IN ('POSTED', 'REVERSED')
      ORDER BY hash_seq DESC NULLS LAST, posted_at DESC NULLS LAST, id DESC
      LIMIT 1`,
    [companyId],
  );
  const row = headRes.rows[0];
  return row
    ? {
        journalId: row.id,
        journalNumber: row.journal_number,
        postingDate: formatDatabaseDate(row.posting_date),
        entryHash: row.entry_hash,
        hashVersion: row.hash_version,
      }
    : {
        journalId: null,
        journalNumber: null,
        postingDate: null,
        entryHash: null,
        hashVersion: null,
      };
}

function auditBase(request: Parameters<typeof getAuth>[0]) {
  const auth = getAuth(request);
  if (!auth.company) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  return {
    organisationId: auth.company.organisationId,
    companyId: auth.company.id,
    actorUserId: auth.user.id,
    sessionId: auth.session.id,
    ip: request.ip,
    userAgent: truncateUserAgent(request.headers['user-agent']) ?? null,
    requestId: request.id,
  };
}

function scopedInput(query: ScopeQuery) {
  return {
    ...(query.periodId ? { periodId: query.periodId } : {}),
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(query.asOf ? { asOf: query.asOf } : {}),
    ...(query.comparativePeriodId ? { comparativePeriodId: query.comparativePeriodId } : {}),
    ...(query.comparativeFrom ? { comparativeFrom: query.comparativeFrom } : {}),
    ...(query.comparativeTo ? { comparativeTo: query.comparativeTo } : {}),
    ...(query.comparativeAsOf ? { comparativeAsOf: query.comparativeAsOf } : {}),
    ...(query.branchId ? { branchId: query.branchId } : {}),
  };
}

async function runReport(
  db: Queryable,
  companyId: string,
  reportKey: (typeof REPORT_DEFINITIONS)[number],
  query: ScopeQuery,
  accountId?: string,
) {
  const input = scopedInput(query);
  switch (reportKey) {
    case 'TRIAL_BALANCE':
      return getTrialBalanceReport(db, companyId, input);
    case 'GENERAL_LEDGER':
      if (!accountId && !query.accountId) {
        throw new AppError(400, 'REPORT_ACCOUNT_REQUIRED', 'Choose an account for the general-ledger report.');
      }
      return getGeneralLedgerReport(db, companyId, accountId ?? query.accountId!, input);
    case 'PROFIT_AND_LOSS':
      return getProfitAndLossReport(db, companyId, input);
    case 'BALANCE_SHEET':
      return getBalanceSheetReport(db, companyId, input);
    case 'CASH_FLOW':
      return getCashFlowReport(db, companyId, input);
    case 'CHANGES_IN_EQUITY':
      return getChangesInEquityReport(db, companyId, input);
    case 'AR_AGEING':
      return getArAgeingReport(db, companyId, { ...input, ...(query.partyId ? { partyId: query.partyId } : {}) });
    case 'AP_AGEING':
      return getApAgeingReport(db, companyId, { ...input, ...(query.partyId ? { partyId: query.partyId } : {}) });
    case 'STOCK_VALUATION':
      return getStockValuationReport(db, companyId, input);
    case 'VAT_SALES_REGISTER':
      return getSalesVatRegisterReport(db, companyId, {
        ...input,
        ...(query.page ? { page: query.page } : {}),
        ...(query.pageSize ? { pageSize: query.pageSize } : {}),
      });
    case 'VAT_PURCHASE_REGISTER':
      return getPurchaseVatRegisterReport(db, companyId, {
        ...input,
        ...(query.page ? { page: query.page } : {}),
        ...(query.pageSize ? { pageSize: query.pageSize } : {}),
      });
    case 'VAT_RETURN_DRAFT':
      return getVatReturnDraft(db, companyId, input);
    case 'MUSHAK_6_5':
      return getMushak65Report(db, companyId, input);
    case 'MUSHAK_6_2_1':
      return getMushak621Report(db, companyId, input);
    case 'MUSHAK_6_8':
      return getMushak68Report(db, companyId, input);
    case 'MUSHAK_6_10':
      return getMushak610Report(db, companyId, input);
    case 'WITHHOLDING_REGISTER':
      return getWithholdingRegisterReport(db, companyId, input);
    case 'JOURNAL_LISTING':
      return getJournalListingReport(
        db,
        companyId,
        {
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.sourceModule ? { sourceModule: query.sourceModule } : {}),
          ...(query.q ? { q: query.q } : {}),
          ...(query.limit ? { limit: query.limit } : {}),
          ...(query.offset ? { offset: query.offset } : {}),
        },
        input,
      );
    default:
      throw new AppError(404, 'REPORT_NOT_FOUND', 'Report not found.');
  }
}

/**
 * Export is not limited to the screen's current page. Register and journal exports are assembled
 * from bounded 500/200-row pages inside one consistent snapshot so concurrent postings cannot
 * tear pagination across pages.
 */
async function runExportReport(
  db: Queryable,
  companyId: string,
  reportKey: (typeof REPORT_DEFINITIONS)[number],
  query: ScopeQuery,
  accountId?: string,
) {
  const first = await runReport(db, companyId, reportKey, query, accountId);
  if (reportKey === 'VAT_SALES_REGISTER' || reportKey === 'VAT_PURCHASE_REGISTER') {
    const combined = first as VatRegisterReportDto;
    const maxRows = 20_000;
    if (combined.lineCount > maxRows) {
      throw new AppError(
        409,
        'REPORT_EXPORT_TOO_LARGE',
        `This register has ${combined.lineCount.toLocaleString('en-US')} lines. Narrow the period or branch scope below ${maxRows.toLocaleString('en-US')} lines before exporting.`,
        { lineCount: combined.lineCount, maxRows },
      );
    }
    const pageSize = 500;
    combined.rows = [];
    let page = 1;
    for (;;) {
      const pageReport = (await runReport(
        db,
        companyId,
        reportKey,
        {
          ...query,
          page,
          pageSize,
        },
        accountId,
      )) as VatRegisterReportDto;
      combined.rows.push(...pageReport.rows);
      if (pageReport.rows.length < pageSize || combined.rows.length >= pageReport.lineCount) break;
      page += 1;
    }
    return combined;
  }
  if (reportKey === 'JOURNAL_LISTING') {
    const combined = first as JournalListingDto;
    const maxRows = 10_000;
    if (combined.total > maxRows) {
      throw new AppError(
        409,
        'REPORT_EXPORT_TOO_LARGE',
        `This listing has ${combined.total.toLocaleString('en-US')} journals. Narrow the period or branch scope below ${maxRows.toLocaleString('en-US')} before exporting.`,
        { total: combined.total, maxRows },
      );
    }
    const limit = 200;
    combined.entries = [];
    let offset = 0;
    for (;;) {
      const pageReport = (await runReport(
        db,
        companyId,
        reportKey,
        {
          ...query,
          limit,
          offset,
        },
        accountId,
      )) as JournalListingDto;
      combined.entries.push(...pageReport.entries);
      if (pageReport.entries.length < limit || combined.entries.length >= pageReport.total) break;
      offset += limit;
    }
    return combined;
  }
  return first;
}

function assertExportable(report: ReportEnvelope): void {
  if (!report.canExport) {
    const failed = report.checks.filter((check) => check.blocksExport && !check.passed);
    throw new AppError(
      409,
      'REPORT_EXPORT_BLOCKED',
      'This report has a failed control check. Resolve the difference before exporting.',
      {
        reportKey: report.reportKey,
        checks: failed.map((check) => ({
          key: check.key,
          differencePoisha: check.differencePoisha,
          detailEn: check.detailEn,
        })),
      },
    );
  }
}

export const reportRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    '/companies/:companyId/reports/catalog',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      return { catalog: await getReportCatalog(app.db, companyId, app.pilotScopeProfile) };
    },
  );

  app.get(
    '/companies/:companyId/reports/trial-balance',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'TRIAL_BALANCE', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/general-ledger/:accountId',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const params = parseInput(ledgerParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, params.companyId, 'GENERAL_LEDGER', query, params.accountId) };
    },
  );

  app.get(
    '/companies/:companyId/reports/profit-and-loss',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'PROFIT_AND_LOSS', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/balance-sheet',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'BALANCE_SHEET', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/cash-flow',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'CASH_FLOW', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/changes-in-equity',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'CHANGES_IN_EQUITY', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/ar-ageing',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'AR_AGEING', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/ap-ageing',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'AP_AGEING', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/stock-valuation',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'STOCK_VALUATION', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/vat-sales-register',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'VAT_SALES_REGISTER', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/vat-purchase-register',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'VAT_PURCHASE_REGISTER', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/vat-return',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'VAT_RETURN_DRAFT', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/withholding-register',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'WITHHOLDING_REGISTER', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/journal-listing',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await runReport(app.db, companyId, 'JOURNAL_LISTING', query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/export/:reportKey',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      const params = parseInput(exportParams, request.params);
      const query = parseInput(exportScopeQuery, request.query);
      const snap = await withReadOnlySnapshot(app.db, async (client) => {
        const snapTimeRes = await client.query<{ snapshot_at: Date }>('SELECT now() AS snapshot_at');
        const snapshotAt = (snapTimeRes.rows[0]?.snapshot_at ?? new Date()).toISOString();
        const report = await runExportReport(client, params.companyId, params.reportKey, query, query.accountId);
        assertExportable(report);
        const chainCheck = await verifyCompanyJournalHashChain(client, params.companyId);
        const headJournal = await loadHeadJournalAnchor(client, params.companyId);
        return { report, snapshotAt, chainCheck, headJournal };
      });
      const { report, snapshotAt, chainCheck, headJournal } = snap;
      const scopeKey = buildCsvScopeKey(params.reportKey, report.scope, query.accountId);
      const lineage = await getNextIssuedVersionLineage(app.db, params.companyId, 'CSV', scopeKey);
      const issuerLabel = formatIssuerLabel(auth);
      const headJournalLabel = headJournal.journalNumber
        ? `${headJournal.journalNumber} (${headJournal.entryHash ? headJournal.entryHash.slice(0, 12) : 'NO_HASH'})`
        : 'NONE';
      const exportContext: CsvExportProvenanceContext = {
        companyBin: report.scope.companyBin,
        branchScope: report.scope.branchScope,
        basis: report.basis,
        templateSource: report.template.source,
        templateLabel: report.template.labelEn,
        filingClaim: report.template.filingClaim,
        issuerLabel,
        snapshotAt,
        versionNumber: lineage.versionNumber,
        supersedesVersionId: lineage.supersedesVersionId,
        amendmentReason: query.amendmentReason ?? null,
        headJournalLabel,
        digestCoverage: chainCheck.digestCoverage ?? 'UNSPECIFIED',
      };
      const csv = exportReportCsv(params.reportKey, report, exportContext);
      const date = snapshotAt.slice(0, 10);
      const filename = `${params.reportKey.toLowerCase()}-${date}.csv`;
      const artifactSha256 = createHash('sha256').update(Buffer.from(csv, 'utf8')).digest('hex');
      const snapshotSha256 = createHash('sha256')
        .update(JSON.stringify({ report, snapshotAt, headJournal, versionNumber: lineage.versionNumber }))
        .digest('hex');

      const issued = await recordIssuedReportVersion(app.db, auditBase(request), {
        versionNumber: lineage.versionNumber,
        supersedesVersionId: lineage.supersedesVersionId,
        amendmentReason: query.amendmentReason ?? null,
        reportKind: 'CSV',
        reportKey: params.reportKey,
        scopeKey,
        format: 'CSV',
        scope: {
          fiscalYearId: null,
          periodId: report.scope.periodId,
          periodCode: report.scope.periodCode,
          from: report.scope.from,
          to: report.scope.to,
          asOf: report.scope.asOf,
          branchId: report.scope.branchId,
          branchScope: report.scope.branchScope,
        },
        issuerLabel,
        templateVersion: report.template.version,
        ruleVersion: report.template.version,
        reviewStatus: report.reviewStatus,
        sourceJournalAnchor: {
          ...headJournal,
          digestCoverage: chainCheck.digestCoverage ?? null,
        },
        snapshotAt,
        snapshotSha256,
        artifactSha256,
        payload: {
          kind: 'CSV',
          csvText: csv,
          filename,
        },
      });

      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'report.exported',
        entityType: 'report',
        entityId: params.reportKey,
        after: {
          format: 'CSV',
          reportKey: params.reportKey,
          templateVersion: report.template.version,
          reviewStatus: report.reviewStatus,
          periodId: report.scope.periodId,
          from: report.scope.from,
          to: report.scope.to,
          asOf: report.scope.asOf,
          branchId: report.scope.branchId,
          branchScope: report.scope.branchScope,
          checksPassed: report.checks.filter((check) => check.passed).length,
          checksFailed: report.checks.filter((check) => !check.passed).length,
          versionId: issued.versionId,
          versionNumber: issued.versionNumber,
          snapshotAt,
          snapshotSha256,
          artifactSha256,
        },
        reason: 'Authorised report export.',
      });

      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${filename}"`);
      reply.header('x-report-version-id', issued.versionId);
      reply.header('x-report-version-number', String(issued.versionNumber));
      reply.header('x-report-template-version', report.template.version);
      reply.header('x-report-snapshot-sha256', snapshotSha256);
      reply.header('x-report-artifact-sha256', artifactSha256);
      reply.header('x-report-snapshot-at', snapshotAt);
      return reply.send(csv);
    },
  );

  app.get(
    '/companies/:companyId/reports/audit-pack/:fiscalYearId',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const { companyId, fiscalYearId } = parseInput(auditPackParams, request.params);
      const query = parseInput(amendmentQuery, request.query);
      const fy = await loadFiscalYear(app.db, companyId, fiscalYearId);
      if (!fy) {
        throw new AppError(404, 'FISCAL_YEAR_NOT_FOUND', 'Fiscal year not found.');
      }
      const auth = getAuth(request);
      const issuerLabel = formatIssuerLabel(auth);
      const lineage = await getNextIssuedVersionLineage(app.db, companyId, 'AUDIT_PACK', fiscalYearId);
      const pack = await generateNineTabAuditPack(companyId, fiscalYearId, app.db, {
        includePayrollPii: auth.permissions.includes('VIEW_PAYROLL_PII'),
        validateExportable: true,
        issuerLabel,
        versionNumber: lineage.versionNumber,
        supersedesVersionId: lineage.supersedesVersionId,
        amendmentReason: query.amendmentReason ?? null,
      });

      const issued = await recordIssuedReportVersion(app.db, auditBase(request), {
        versionNumber: lineage.versionNumber,
        supersedesVersionId: lineage.supersedesVersionId,
        amendmentReason: query.amendmentReason ?? null,
        reportKind: 'AUDIT_PACK',
        reportKey: 'AUDIT_PACK',
        scopeKey: fiscalYearId,
        format: 'XLSX',
        scope: {
          fiscalYearId,
          periodId: null,
          periodCode: fy.label,
          from: pack.snapshot.fromDate,
          to: pack.snapshot.toDate,
          asOf: pack.snapshot.toDate,
          branchId: null,
          branchScope: 'ALL',
        },
        issuerLabel,
        templateVersion: pack.snapshot.templateVersion,
        ruleVersion: pack.snapshot.templateVersion,
        reviewStatus: pack.snapshot.reviewStatus,
        sourceJournalAnchor: {
          journalId: pack.snapshot.headJournal.id,
          journalNumber: pack.snapshot.headJournal.journalNumber,
          postingDate: pack.snapshot.headJournal.postingDate,
          entryHash: pack.snapshot.headJournal.entryHash,
          hashVersion: pack.snapshot.headJournal.hashVersion,
          digestCoverage: pack.snapshot.chainCheck?.digestCoverage ?? null,
        },
        snapshotAt: pack.snapshot.snapshotAt,
        snapshotSha256: pack.snapshotSha256,
        artifactSha256: pack.artifactSha256,
        payload: {
          kind: 'AUDIT_PACK',
          snapshot: pack.snapshot,
        },
      });

      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'report.audit_pack_exported',
        entityType: 'fiscal_year',
        entityId: fiscalYearId,
        after: {
          fiscalYearId,
          label: fy.label,
          from: pack.snapshot.fromDate,
          to: pack.snapshot.toDate,
          versionId: issued.versionId,
          versionNumber: issued.versionNumber,
          supersedesVersionId: issued.supersedesVersionId,
          amendmentReason: issued.amendmentReason,
          snapshotAt: pack.snapshot.snapshotAt,
          snapshotSha256: pack.snapshotSha256,
          artifactSha256: pack.artifactSha256,
          headJournalNumber: pack.snapshot.headJournal.journalNumber,
          headJournalHash: pack.snapshot.headJournal.entryHash,
          digestCoverage: pack.snapshot.chainCheck?.digestCoverage ?? null,
        },
        reason: 'Authorised 9-tab audit pack export.',
      });
      const safeFy = fiscalYearId.replace(/[^a-zA-Z0-9_-]/g, '');
      reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      reply.header('content-disposition', `attachment; filename="audit-pack-${safeFy}.xlsx"`);
      reply.header('x-report-version-id', issued.versionId);
      reply.header('x-report-version-number', String(issued.versionNumber));
      reply.header('x-report-template-version', pack.snapshot.templateVersion);
      reply.header('x-report-snapshot-sha256', pack.snapshotSha256);
      reply.header('x-report-artifact-sha256', pack.artifactSha256);
      reply.header('x-report-snapshot-at', pack.snapshot.snapshotAt);
      return reply.send(pack.buffer);
    },
  );

  app.post(
    '/companies/:companyId/reports/export-audit',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(exportAuditSchema, request.body);
      const exclusion = resolveReportKeyExclusion(app.pilotScopeProfile, body.reportKey);
      if (exclusion) {
        throw createPilotExclusionError(app.pilotScopeProfile, exclusion);
      }
      const query: ScopeQuery = {
        ...(body.periodId ? { periodId: body.periodId } : {}),
        ...(body.from ? { from: body.from } : {}),
        ...(body.to ? { to: body.to } : {}),
        ...(body.asOf ? { asOf: body.asOf } : {}),
        ...(body.comparativePeriodId ? { comparativePeriodId: body.comparativePeriodId } : {}),
        ...(body.comparativeFrom ? { comparativeFrom: body.comparativeFrom } : {}),
        ...(body.comparativeTo ? { comparativeTo: body.comparativeTo } : {}),
        ...(body.comparativeAsOf ? { comparativeAsOf: body.comparativeAsOf } : {}),
        ...(body.branchId ? { branchId: body.branchId } : {}),
        ...(body.accountId ? { accountId: body.accountId } : {}),
      };
      const report = await runReport(app.db, companyId, body.reportKey, query, body.accountId ?? undefined);
      assertExportable(report);
      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'report.exported',
        entityType: 'report',
        entityId: body.reportKey,
        after: {
          format: body.format,
          reportKey: body.reportKey,
          templateVersion: report.template.version,
          reviewStatus: report.reviewStatus,
          periodId: report.scope.periodId,
          from: report.scope.from,
          to: report.scope.to,
          asOf: report.scope.asOf,
          branchId: report.scope.branchId,
          branchScope: report.scope.branchScope,
          clientReportedRowCount: body.rowCount ?? null,
          checksPassed: report.checks.filter((check) => check.passed).length,
          checksFailed: report.checks.filter((check) => !check.passed).length,
        },
        reason: 'Authorised report export.',
      });
      return {
        audited: true,
        reportKey: body.reportKey,
        format: body.format,
        reviewStatus: reportReviewStatusFor(body.reportKey),
      };
    },
  );

  const projectSection177Return = (
    auth: ReturnType<typeof getAuth>,
    dto: Awaited<ReturnType<typeof getSection177Return>>,
  ) => (auth.permissions.includes('VIEW_PAYROLL_PII') ? dto : redactSection177SalaryPii(dto));

  app.post(
    '/companies/:companyId/reports/withholding/section177/generate',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(section177GenerateSchema, request.body);
      const result = await generateSection177Return(app.db, companyId, {
        taxYear: body.taxYear,
        taxPeriod: body.taxPeriod,
        actorUserId: auth.user.id,
      });
      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'withholding_return.generated',
        entityType: 'withholding_tax_return',
        entityId: result.id,
        after: {
          taxYear: result.taxYear,
          taxPeriod: result.taxPeriod,
          status: result.status,
          lineCount: result.lines.length,
        },
        reason: 'Generated monthly Section 177 withholding tax return.',
      });
      reply.status(201);
      return { return: projectSection177Return(auth, result) };
    },
  );

  app.get(
    '/companies/:companyId/reports/withholding/section177',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const auth = getAuth(request);
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(section177GetQuery, request.query);
      const identifier = query.returnId ?? query.period;
      if (!identifier) {
        throw new AppError(400, 'PARAM_REQUIRED', 'Provide either period or returnId to fetch Section 177 return.');
      }
      const dto = await getSection177Return(app.db, companyId, identifier);
      return { return: projectSection177Return(auth, dto) };
    },
  );

  app.post(
    '/companies/:companyId/reports/withholding/section177/:returnId/verify',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(section177ReturnParams, request.params);
      const verified = await verifySection177Return(app.db, params.companyId, params.returnId, auth.user.id);
      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'withholding_return.verified',
        entityType: 'withholding_tax_return',
        entityId: verified.id,
        after: {
          taxPeriod: verified.taxPeriod,
          status: verified.status,
        },
        reason: 'Checker verified Section 177 withholding tax return.',
      });
      return { return: projectSection177Return(auth, verified) };
    },
  );

  app.post(
    '/companies/:companyId/reports/withholding/section177/:returnId/submit',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const params = parseInput(section177ReturnParams, request.params);
      const body = parseInput(section177SubmitSchema, request.body ?? {});
      const ackNumber = body.submissionAckNumber ?? body.challanReference ?? null;
      const submitted = await submitSection177Return(
        app.db,
        params.companyId,
        params.returnId,
        auth.user.id,
        ackNumber,
      );
      const issuerLabel = formatIssuerLabel(auth);
      const lineage = await getNextIssuedVersionLineage(app.db, params.companyId, 'SECTION_177_RETURN', submitted.id);
      const snapshotAt = submitted.submittedAt ?? new Date().toISOString();
      const provenance = {
        issuerLabel,
        versionNumber: lineage.versionNumber,
        templateVersion: REPORT_TEMPLATES.section177.version,
        reviewStatus: REPORT_TEMPLATES.section177.reviewStatus,
        source: REPORT_TEMPLATES.section177.source,
        snapshotAt,
      };
      const redactedReturn = redactSection177SalaryPii(submitted);
      const redactedBuffer = await exportSection177Excel(redactedReturn, provenance);
      const artifactSha256 = createHash('sha256').update(redactedBuffer).digest('hex');
      const snapshotSha256 = createHash('sha256').update(JSON.stringify({ redactedReturn, provenance })).digest('hex');
      const [headJournal, chainCheck] = await Promise.all([
        loadHeadJournalAnchor(app.db, params.companyId),
        verifyCompanyJournalHashChain(app.db, params.companyId),
      ]);
      const issuedVersion = await recordIssuedReportVersion(app.db, auditBase(request), {
        versionNumber: lineage.versionNumber,
        supersedesVersionId: lineage.supersedesVersionId,
        amendmentReason: null,
        reportKind: 'SECTION_177_RETURN',
        reportKey: 'SECTION_177_RETURN',
        scopeKey: submitted.id,
        format: 'XLSX',
        scope: {
          fiscalYearId: null,
          periodId: null,
          periodCode: submitted.taxPeriod,
          from: `${submitted.taxPeriod}-01`,
          to: null,
          asOf: null,
          branchId: null,
          branchScope: 'ALL',
        },
        issuerLabel,
        templateVersion: REPORT_TEMPLATES.section177.version,
        ruleVersion: REPORT_TEMPLATES.section177.version,
        reviewStatus: REPORT_TEMPLATES.section177.reviewStatus,
        sourceJournalAnchor: {
          ...headJournal,
          digestCoverage: chainCheck.digestCoverage ?? null,
        },
        snapshotAt,
        snapshotSha256,
        artifactSha256,
        payload: {
          kind: 'SECTION_177',
          returnId: submitted.id,
          redactedReturn,
          provenance,
        },
      });
      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'withholding_return.submitted',
        entityType: 'withholding_tax_return',
        entityId: submitted.id,
        after: {
          taxPeriod: submitted.taxPeriod,
          status: submitted.status,
          submissionAckNumber: ackNumber,
          versionId: issuedVersion.versionId,
          versionNumber: issuedVersion.versionNumber,
          snapshotSha256,
          artifactSha256,
        },
        reason: 'Submitted Section 177 withholding tax return.',
      });
      return { return: projectSection177Return(auth, submitted), issuedVersion };
    },
  );

  app.get(
    '/companies/:companyId/reports/withholding/section177/:returnId/export',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      const params = parseInput(section177ReturnParams, request.params);
      const rawReturn = await getSection177Return(app.db, params.companyId, params.returnId);
      const returnData = projectSection177Return(auth, rawReturn);
      const buffer = await exportSection177Excel(returnData, {
        issuerLabel: formatIssuerLabel(auth),
        templateVersion: REPORT_TEMPLATES.section177.version,
        reviewStatus: REPORT_TEMPLATES.section177.reviewStatus,
        source: REPORT_TEMPLATES.section177.source,
        snapshotAt: returnData.updatedAt,
      });
      const artifactSha256 = createHash('sha256').update(buffer).digest('hex');
      reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        .header('Content-Disposition', `attachment; filename="Section177_${returnData.taxPeriod}.xlsx"`)
        .header('x-report-template-version', REPORT_TEMPLATES.section177.version)
        .header('x-report-artifact-sha256', artifactSha256)
        .send(buffer);
    },
  );

  app.get(
    '/companies/:companyId/reports/issued',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(issuedListQuery, request.query);
      return { versions: await listIssuedReportVersions(app.db, companyId, query) };
    },
  );

  app.get(
    '/companies/:companyId/reports/issued/:versionId',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId, versionId } = parseInput(issuedVersionParams, request.params);
      return getIssuedReportVersion(app.db, companyId, versionId);
    },
  );

  app.get(
    '/companies/:companyId/reports/issued/:versionId/download',
    { config: { auth: { mode: 'company', permission: 'EXPORT_DATA' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      const { companyId, versionId } = parseInput(issuedVersionParams, request.params);
      const reproduced = await reproduceIssuedReportArtifact(app.db, companyId, versionId, {
        includePayrollPii: auth.permissions.includes('VIEW_PAYROLL_PII'),
      });
      reply
        .header('content-type', reproduced.contentType)
        .header('content-disposition', `attachment; filename="${reproduced.filename}"`)
        .header('x-report-version-id', reproduced.version.versionId)
        .header('x-report-version-number', String(reproduced.version.versionNumber))
        .header('x-report-template-version', reproduced.version.templateVersion)
        .header('x-report-snapshot-sha256', reproduced.version.snapshotSha256)
        .header('x-report-artifact-sha256', reproduced.reproducedArtifactSha256)
        .header('x-report-original-artifact-sha256', reproduced.version.artifactSha256)
        .header('x-report-snapshot-at', reproduced.version.snapshotAt)
        .send(reproduced.buffer);
    },
  );

  app.get(
    '/companies/:companyId/reports/statements/drill-down',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(drillDownQuery, request.query);
      return {
        drillDown: await getStatementDrillDown(app.db, companyId, {
          noteRef: query.noteRef,
          accountCode: query.accountCode,
          accountId: query.accountId,
          accountScope: query.accountScope,
          limit: query.limit,
          offset: query.offset,
          branchId: query.branchId,
          fromDate: query.from,
          toDate: query.to,
        }),
      };
    },
  );

  app.get(
    '/companies/:companyId/reports/mushak-6-5',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await getMushak65Report(app.db, companyId, scopedInput(query)) };
    },
  );

  app.post(
    '/companies/:companyId/reports/mushak-6-5',
    { config: { auth: { mode: 'company', permission: 'POST_TO_GL' } } },
    async (request, reply) => {
      const auth = getAuth(request);
      requireVerifiedEmail(auth);
      const { companyId } = parseInput(companyParams, request.params);
      const body = parseInput(mushak65CreateSchema, request.body);
      const transfer = await createMushak65Transfer(app.db, companyId, auth.user.id, {
        ...body,
        audit: auditBase(request),
      });
      await writeAuditEvent(app.db, {
        ...auditBase(request),
        action: 'mushak_6_5.created',
        entityType: 'inventory_branch_transfer',
        entityId: transfer.id,
        after: {
          mushak65Serial: transfer.mushak65Serial,
          transferDate: transfer.transferDate,
          sourceWarehouseId: transfer.sourceWarehouseId,
          destinationWarehouseId: transfer.destinationWarehouseId,
          totalValuePoisha: transfer.totalValuePoisha,
        },
        reason: 'Created Mushak 6.5 central-to-branch stock transfer challan.',
      });
      reply.status(201);
      return { transfer };
    },
  );

  app.get(
    '/companies/:companyId/reports/mushak-6-2-1',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await getMushak621Report(app.db, companyId, scopedInput(query)) };
    },
  );

  app.get(
    '/companies/:companyId/reports/corporate-tax',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(corporateTaxQuery, request.query);
      return {
        schedule: await getCorporateTaxSchedule(app.db, companyId, {
          ...scopedInput(query),
          ...(query.entityProfile ? { entityProfile: query.entityProfile } : {}),
          ...(query.corporateTaxRateBps !== undefined ? { corporateTaxRateBps: query.corporateTaxRateBps } : {}),
          ...(query.minimumTurnoverTaxRateBps !== undefined
            ? { minimumTurnoverTaxRateBps: query.minimumTurnoverTaxRateBps }
            : {}),
          ...(query.cashPaymentsOver50kPoisha !== undefined
            ? { cashPaymentsOver50kPoisha: query.cashPaymentsOver50kPoisha }
            : {}),
          ...(query.excessPerquisitesPoisha !== undefined
            ? { excessPerquisitesPoisha: query.excessPerquisitesPoisha }
            : {}),
          ...(query.excessEntertainmentPoisha !== undefined
            ? { excessEntertainmentPoisha: query.excessEntertainmentPoisha }
            : {}),
          ...(query.otherInadmissiblePoisha !== undefined
            ? { otherInadmissiblePoisha: query.otherInadmissiblePoisha }
            : {}),
          ...(query.minimumTaxSettledFloorPoisha !== undefined
            ? { minimumTaxSettledFloorPoisha: query.minimumTaxSettledFloorPoisha }
            : {}),
        }),
      };
    },
  );

  app.get(
    '/companies/:companyId/reports/ita-section30-audit',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { audit: await getItaSection30Audit(app.db, companyId, scopedInput(query)) };
    },
  );

  app.get(
    '/companies/:companyId/reports/mushak-6-8',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await getMushak68Report(app.db, companyId, scopedInput(query)) };
    },
  );

  app.get(
    '/companies/:companyId/reports/mushak-6-10',
    { config: { auth: { mode: 'company', permission: 'VIEW_REPORTS' } } },
    async (request) => {
      const { companyId } = parseInput(companyParams, request.params);
      const query = parseInput(scopeQuery, request.query);
      return { report: await getMushak610Report(app.db, companyId, scopedInput(query)) };
    },
  );
};
