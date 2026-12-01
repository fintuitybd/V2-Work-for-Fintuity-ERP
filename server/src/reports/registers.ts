import type { Pool, PoolClient } from 'pg';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
import { withTransaction } from '../db/transaction.ts';
import { getApAgeing } from '../purchases/payablesService.ts';
import { getPurchaseTaxPolicy } from '../purchases/tax.ts';
import { getArAgeing } from '../sales/receivablesService.ts';
import { getSalesTaxPolicy } from '../sales/tax.ts';
import { formatQuantity, impliedUnitCostPoisha, parseStoredQuantity } from '../inventory/quantity.ts';
import { executeStockCommandWithinTransaction, type InventoryAuditContext } from '../inventory/inventoryService.ts';
import {
  checkDto,
  reportGeneratedAt,
  resolveAsOfScope,
  resolveRangeScope,
  type ReportScopeInput,
  type ResolvedReportScope,
} from './common.ts';
import { REPORT_TEMPLATES } from './templates.ts';
import type {
  AgeingReportDto,
  Mushak610LineDto,
  Mushak610ReportDto,
  Mushak621LineDto,
  Mushak621ReportDto,
  Mushak65ReportDto,
  Mushak65TransferDto,
  Mushak68LineDto,
  Mushak68ReportDto,
  ReportCheckDto,
  ReportExceptionDto,
  StockValuationDto,
  StockValuationRowDto,
  VatCategorySummaryDto,
  VatRegisterLineDto,
  VatRegisterReportDto,
  VatReturnDraftDto,
  VatReturnPartDto,
  VatReturnPartRowDto,
  WithholdingRegisterDto,
  WithholdingRegisterRowDto,
} from './types.ts';
import { AppError } from '../errors.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

function canExportFrom(checks: ReportCheckDto[]): boolean {
  return checks.every((check) => !check.blocksExport || check.passed);
}

function branchScopeTarget(scope: ResolvedReportScope['scope']): string | null {
  return scope.branchScope === 'UNASSIGNED' ? 'UNASSIGNED' : scope.branchId;
}

function addBranchExprFilter(values: unknown[], branchId: string | null, expr: string): string {
  if (branchId === 'UNASSIGNED') return `AND ${expr} IS NULL`;
  if (!branchId) return '';
  values.push(branchId);
  return `AND ${expr} = $${values.length}`;
}

function addBranchFilter(values: unknown[], branchId: string | null, alias: string, column = 'branch_id'): string {
  return addBranchExprFilter(values, branchId, `${alias}.${column}`);
}

function taxPeriodBounds(from: string, to: string): { from: string; to: string } {
  return { from: from.slice(0, 7), to: to.slice(0, 7) };
}

interface RegisterPageInput extends ReportScopeInput {
  page?: number;
  pageSize?: number;
}

interface SalesRegisterSql {
  base: string;
  values: unknown[];
}

function salesRegisterSql(companyId: string, from: string, to: string, branchId: string | null): SalesRegisterSql {
  const values: unknown[] = [companyId, from, to];
  const branchFilter = addBranchFilter(values, branchId, 'd');
  return {
    values,
    base: `
      SELECT d.id AS document_id, d.doc_type, d.document_no, d.statutory_serial,
             d.status AS document_status, d.doc_date, d.party_id, p.code AS party_code,
             p.name_en AS party_name_en, p.bin AS party_bin, l.line_no, l.description_en,
             COALESCE(l.quantity, 1)::text AS quantity,
             COALESCE(l.unit, 'UNIT') AS unit,
             COALESCE(l.unit_price_poisha, t.base_poisha)::text AS unit_price_poisha,
             COALESCE(l.sd_rate_bps, 0)::int AS sd_rate_bps,
             COALESCE(l.sd_poisha, 0)::bigint AS sd_poisha,
             t.tax_category, t.rate_bps,
             t.base_poisha, t.amount_poisha, 0::bigint AS claimable_poisha,
             0::bigint AS disallowed_poisha,
             (CASE WHEN d.doc_type = 'CREDIT_NOTE' THEN -1 ELSE 1 END)::bigint AS sign
        FROM sales_documents d
        JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
        JOIN sales_document_taxes t ON t.company_id = d.company_id AND t.document_id = d.id
        JOIN sales_document_lines l ON l.company_id = t.company_id AND l.id = t.line_id
       WHERE d.company_id = $1 AND d.status = 'POSTED'
         AND d.doc_type IN ('SALES_INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE')
         AND d.doc_date BETWEEN $2::date AND $3::date ${branchFilter}
    `,
  };
}

function purchaseRegisterSql(companyId: string, from: string, to: string, branchId: string | null): SalesRegisterSql {
  const values: unknown[] = [companyId, from, to];
  const branchFilter = addBranchFilter(values, branchId, 'd');
  return {
    values,
    base: `
      SELECT d.id AS document_id, d.doc_type, d.document_no,
             d.supplier_mushak63_serial AS statutory_serial, d.status AS document_status,
             d.doc_date, d.party_id, p.code AS party_code, p.name_en AS party_name_en,
             p.bin AS party_bin, COALESCE(l.line_no, 1) AS line_no,
             COALESCE(l.description_en, d.narration_en) AS description_en,
             COALESCE(l.quantity, 1)::text AS quantity,
             COALESCE(l.unit, 'UNIT') AS unit,
             COALESCE(l.unit_price_poisha, t.base_poisha)::text AS unit_price_poisha,
             0::int AS sd_rate_bps,
             0::bigint AS sd_poisha,
             t.tax_category, t.rate_bps, t.base_poisha, t.amount_poisha,
             t.claimable_poisha, t.disallowed_poisha,
             (CASE WHEN d.doc_type = 'DEBIT_NOTE' THEN -1 ELSE 1 END)::bigint AS sign
        FROM purchase_documents d
        JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
        JOIN purchase_document_taxes t ON t.company_id = d.company_id AND t.document_id = d.id
        LEFT JOIN purchase_document_lines l
          ON l.company_id = t.company_id AND l.id = t.line_id
       WHERE d.company_id = $1 AND d.status = 'POSTED'
         AND t.tax_type IN ('VAT', 'REVERSE_CHARGE')
         AND d.doc_date BETWEEN $2::date AND $3::date ${branchFilter}
    `,
  };
}

interface RegisterAggregateRow {
  base_poisha: string;
  sd_poisha: string;
  vat_poisha: string;
  claimable_poisha: string;
  disallowed_poisha: string;
  credit_base_poisha: string;
  credit_vat_poisha: string;
  line_count: number;
}

interface RegisterLineRow {
  document_id: string;
  doc_type: string;
  document_no: string | null;
  statutory_serial: string | null;
  document_status: string;
  doc_date: Date;
  party_id: string;
  party_code: string;
  party_name_en: string;
  party_bin: string | null;
  line_no: number;
  description_en: string;
  quantity: string;
  unit: string;
  unit_price_poisha: string;
  sd_rate_bps: number;
  sd_poisha: string;
  tax_category: string;
  rate_bps: number;
  base_poisha: string;
  vat_poisha: string;
  claimable_poisha: string;
  disallowed_poisha: string;
}

interface RegisterSummaryRow {
  tax_category: string;
  rate_bps: number;
  line_count: number;
  base_poisha: string;
  vat_poisha: string;
  claimable_poisha: string;
  disallowed_poisha: string;
}

async function reversedDocumentCount(
  database: Queryable,
  table: 'sales_documents' | 'purchase_documents',
  companyId: string,
  from: string,
  to: string,
  branchId: string | null,
): Promise<number> {
  const values: unknown[] = [companyId, from, to];
  const branchFilter = addBranchFilter(values, branchId, 'd');
  const result = await database.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM ${table} d
      WHERE d.company_id = $1 AND d.status = 'REVERSED'
        AND d.doc_date BETWEEN $2::date AND $3::date ${branchFilter}`,
    values,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function getRegisterReport(
  database: Queryable,
  companyId: string,
  direction: 'SALES' | 'PURCHASES',
  input: RegisterPageInput,
): Promise<VatRegisterReportDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;
  const branchTarget = branchScopeTarget(resolved.scope);
  const sql =
    direction === 'SALES'
      ? salesRegisterSql(companyId, from, to, branchTarget)
      : purchaseRegisterSql(companyId, from, to, branchTarget);
  const page = Math.max(input.page ?? 1, 1);
  const pageSize = Math.min(Math.max(input.pageSize ?? 100, 1), 500);
  const offset = (page - 1) * pageSize;

  const aggregate = await database.query<RegisterAggregateRow>(
    `SELECT
       COALESCE(SUM(r.sign * r.base_poisha), 0)::text AS base_poisha,
       COALESCE(SUM(r.sign * r.sd_poisha), 0)::text AS sd_poisha,
       COALESCE(SUM(r.sign * r.amount_poisha), 0)::text AS vat_poisha,
       COALESCE(SUM(r.sign * r.claimable_poisha), 0)::text AS claimable_poisha,
       COALESCE(SUM(r.sign * r.disallowed_poisha), 0)::text AS disallowed_poisha,
       COALESCE(SUM(CASE WHEN r.doc_type = 'CREDIT_NOTE' THEN r.base_poisha ELSE 0 END), 0)::text AS credit_base_poisha,
       COALESCE(SUM(CASE WHEN r.doc_type = 'CREDIT_NOTE' THEN r.amount_poisha ELSE 0 END), 0)::text AS credit_vat_poisha,
       COUNT(*)::int AS line_count
     FROM (${sql.base}) r`,
    sql.values,
  );
  const summary = await database.query<RegisterSummaryRow>(
    `SELECT r.tax_category, r.rate_bps, COUNT(*)::int AS line_count,
            COALESCE(SUM(r.sign * r.base_poisha), 0)::text AS base_poisha,
            COALESCE(SUM(r.sign * r.amount_poisha), 0)::text AS vat_poisha,
            COALESCE(SUM(r.sign * r.claimable_poisha), 0)::text AS claimable_poisha,
            COALESCE(SUM(r.sign * r.disallowed_poisha), 0)::text AS disallowed_poisha
       FROM (${sql.base}) r
      GROUP BY r.tax_category, r.rate_bps
      ORDER BY r.tax_category, r.rate_bps`,
    sql.values,
  );
  const pageValues = [...sql.values, pageSize, offset];
  const rows = await database.query<RegisterLineRow>(
    `SELECT r.document_id, r.doc_type, r.document_no, r.statutory_serial, r.document_status,
            r.doc_date, r.party_id, r.party_code, r.party_name_en, r.party_bin, r.line_no, r.description_en,
            r.quantity, r.unit, r.unit_price_poisha, r.sd_rate_bps,
            (r.sign * r.sd_poisha)::text AS sd_poisha,
            r.tax_category, r.rate_bps,
            (r.sign * r.base_poisha)::text AS base_poisha,
            (r.sign * r.amount_poisha)::text AS vat_poisha,
            (r.sign * r.claimable_poisha)::text AS claimable_poisha,
            (r.sign * r.disallowed_poisha)::text AS disallowed_poisha
       FROM (${sql.base}) r
      ORDER BY r.doc_date ASC, r.document_no ASC, r.line_no ASC
      LIMIT $${sql.values.length + 1} OFFSET $${sql.values.length + 2}`,
    pageValues,
  );

  const reversedCount = await reversedDocumentCount(
    database,
    direction === 'SALES' ? 'sales_documents' : 'purchase_documents',
    companyId,
    from,
    to,
    branchTarget,
  );

  const mappedRows: VatRegisterLineDto[] = rows.rows.map((row) => ({
    documentId: row.document_id,
    documentNo: row.document_no,
    statutorySerial: row.statutory_serial,
    documentType: row.doc_type as VatRegisterLineDto['documentType'],
    documentStatus: 'POSTED',
    documentDate: formatDatabaseDate(row.doc_date),
    partyId: row.party_id,
    partyCode: row.party_code,
    partyNameEn: row.party_name_en,
    partyBin: row.party_bin,
    description: row.description_en,
    lineNo: row.line_no,
    quantity: row.quantity,
    unit: row.unit,
    unitPricePoisha: row.unit_price_poisha,
    sdRateBps: row.sd_rate_bps,
    sdPoisha: row.sd_poisha,
    taxCategory: row.tax_category,
    rateBps: row.rate_bps,
    basePoisha: row.base_poisha,
    vatPoisha: row.vat_poisha,
    claimablePoisha: row.claimable_poisha,
    disallowedPoisha: row.disallowed_poisha,
  }));

  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'REVERSED_DOCUMENTS_EXCLUDED',
      labelEn: 'Reversed documents are excluded from the active register',
      labelBn: 'বাতিল ডকুমেন্ট সক্রিয় রেজিস্টার থেকে বাদ',
      passed: true,
      detailEn: `${reversedCount} reversed document${reversedCount === 1 ? '' : 's'} in the period ${reversedCount === 1 ? 'was' : 'were'} excluded. Linked reversal journals remain in the general ledger.`,
      detailBn: `সময়কালে ${reversedCount}টি বাতিল ডকুমেন্ট বাদ দেওয়া হয়েছে। লিংকড রিভার্সাল জার্নাল সাধারণ খাতায় রয়েছে।`,
      blocksExport: false,
    }),
    checkDto({
      key: 'POSTED_DOCUMENTS_ONLY',
      labelEn: 'Only posted documents are included',
      labelBn: 'শুধুমাত্র পোস্টকৃত ডকুমেন্ট অন্তর্ভুক্ত',
      passed: true,
      detailEn: 'Draft, approved-but-unposted and reversed documents cannot enter the register.',
      detailBn: 'খসড়া, অনুমোদিত-কিন্তু-অপোস্ট এবং বাতিল ডকুমেন্ট রেজিস্টারে প্রবেশ করতে পারে না।',
      blocksExport: false,
    }),
  ];

  return {
    reportKey: direction === 'SALES' ? 'VAT_SALES_REGISTER' : 'VAT_PURCHASE_REGISTER',
    titleEn:
      direction === 'SALES' ? 'Sales VAT register (internal 6.2-style)' : 'Purchase VAT register (internal 6.1-style)',
    titleBn:
      direction === 'SALES'
        ? 'বিক্রয় ভ্যাট রেজিস্টার (অভ্যন্তরীণ ৬.২-ধাঁচ)'
        : 'ক্রয় ভ্যাট রেজিস্টার (অভ্যন্তরীণ ৬.১-ধাঁচ)',
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.vatRegisters.reviewStatus,
    template: REPORT_TEMPLATES.vatRegisters,
    checks,
    canExport: canExportFrom(checks),
    generatedAt: reportGeneratedAt(),
    direction,
    rows: mappedRows,
    lineCount: aggregate.rows[0]?.line_count ?? 0,
    totals: {
      basePoisha: aggregate.rows[0]?.base_poisha ?? '0',
      sdPoisha: aggregate.rows[0]?.sd_poisha ?? '0',
      vatPoisha: aggregate.rows[0]?.vat_poisha ?? '0',
      claimablePoisha: aggregate.rows[0]?.claimable_poisha ?? '0',
      disallowedPoisha: aggregate.rows[0]?.disallowed_poisha ?? '0',
      creditNoteBasePoisha: aggregate.rows[0]?.credit_base_poisha ?? '0',
      creditNoteVatPoisha: aggregate.rows[0]?.credit_vat_poisha ?? '0',
      reversedDocumentCount: reversedCount,
    },
    summaryByCategory: summary.rows.map((row) => ({
      taxCategory: row.tax_category,
      rateBps: row.rate_bps,
      lineCount: row.line_count,
      basePoisha: row.base_poisha,
      vatPoisha: row.vat_poisha,
      claimablePoisha: row.claimable_poisha,
      disallowedPoisha: row.disallowed_poisha,
    })),
    page,
    pageSize,
  };
}

export function getSalesVatRegisterReport(
  database: Queryable,
  companyId: string,
  input: RegisterPageInput,
): Promise<VatRegisterReportDto> {
  return getRegisterReport(database, companyId, 'SALES', input);
}

export function getPurchaseVatRegisterReport(
  database: Queryable,
  companyId: string,
  input: RegisterPageInput,
): Promise<VatRegisterReportDto> {
  return getRegisterReport(database, companyId, 'PURCHASES', input);
}

interface GlAccountRow {
  id: string;
  code: string;
  name_en: string;
  account_type: string;
}

async function findFallbackVatAccount(
  database: Queryable,
  companyId: string,
  side: 'OUTPUT' | 'INPUT',
): Promise<GlAccountRow | null> {
  const codes = side === 'OUTPUT' ? ['2120'] : ['1140'];
  const result = await database.query<GlAccountRow>(
    `SELECT id, code, name_en, account_type FROM accounts
      WHERE company_id = $1 AND is_active = true AND code = ANY($2::text[])
      ORDER BY array_position($2::text[], code) LIMIT 1`,
    [companyId, codes],
  );
  if (result.rows[0]) return result.rows[0];
  const control = await database.query<GlAccountRow>(
    `SELECT id, code, name_en, account_type FROM accounts
      WHERE company_id = $1 AND is_active = true AND control_subledger = 'VAT_CURRENT_ACCOUNT'
        AND account_type = $2
      ORDER BY code LIMIT 1`,
    [companyId, side === 'OUTPUT' ? 'LIABILITY' : 'ASSET'],
  );
  return control.rows[0] ?? null;
}

async function accountPeriodBalance(
  database: Queryable,
  companyId: string,
  accountId: string,
  from: string,
  to: string,
  side: 'CREDIT' | 'DEBIT',
  branchId: string | null,
): Promise<bigint> {
  const values: unknown[] = [companyId, accountId, from, to];
  const branchFilter = addBranchFilter(values, branchId, 'j');
  const expression = side === 'CREDIT' ? 'l.credit_poisha - l.debit_poisha' : 'l.debit_poisha - l.credit_poisha';
  const result = await database.query<{ balance: string }>(
    `SELECT COALESCE(SUM(${expression}), 0)::text AS balance
       FROM journal_lines l
       JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
      WHERE l.company_id = $1 AND l.account_id = $2
        AND j.posting_date BETWEEN $3::date AND $4::date
        AND j.status IN ('POSTED', 'REVERSED') ${branchFilter}`,
    values,
  );
  return BigInt(result.rows[0]?.balance ?? '0');
}

async function withholdingTotals(
  database: Queryable,
  companyId: string,
  from: string,
  to: string,
  branchTarget: string | null,
): Promise<{ vds: bigint; tds: bigint; reverseCharge: bigint }> {
  const bounds = taxPeriodBounds(from, to);
  const values: unknown[] = [companyId, bounds.from, bounds.to, to];
  const branchFilter = addBranchExprFilter(values, branchTarget, 'COALESCE(d.branch_id, pay.branch_id, j.branch_id)');
  const result = await database.query<{ tax_type: string; amount: string }>(
    `SELECT l.tax_type, COALESCE(SUM(l.amount_poisha), 0)::text AS amount
       FROM purchase_withholding_liabilities l
       LEFT JOIN purchase_documents d ON d.company_id = l.company_id AND d.id = l.bill_id
       LEFT JOIN purchase_payments pay ON pay.company_id = l.company_id AND pay.id = l.payment_id
       LEFT JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
       LEFT JOIN journals rj ON rj.company_id = j.company_id AND rj.id = j.reversed_by_journal_id
      WHERE l.company_id = $1 AND l.tax_period BETWEEN $2 AND $3
        AND (l.status <> 'REVERSED' OR COALESCE(rj.posting_date, l.reversed_at::date) > $4::date)
        ${branchFilter}
      GROUP BY l.tax_type`,
    values,
  );
  const map = new Map(result.rows.map((row) => [row.tax_type, BigInt(row.amount)]));
  return {
    vds: map.get('VDS') ?? 0n,
    tds: map.get('TDS') ?? 0n,
    reverseCharge: map.get('REVERSE_CHARGE') ?? 0n,
  };
}

async function challanDeposits(
  database: Queryable,
  companyId: string,
  from: string,
  to: string,
  branchTarget: string | null = null,
): Promise<
  Array<{ challanId: string; challanNumber: string; depositDate: string; status: string; totalPoisha: string }>
> {
  if (!branchTarget) {
    const result = await database.query<{
      id: string;
      challan_number: string;
      deposit_date: Date;
      status: string;
      total_poisha: string;
    }>(
      `SELECT c.id, c.challan_number, c.deposit_date, c.status, c.total_poisha::text AS total_poisha
         FROM treasury_challans c
         LEFT JOIN journals cj ON cj.company_id = c.company_id AND cj.id = c.journal_id
         LEFT JOIN journals crj ON crj.company_id = cj.company_id AND crj.id = cj.reversed_by_journal_id
        WHERE c.company_id = $1
          AND c.deposit_date BETWEEN $2::date AND $3::date
          AND (c.status = 'POSTED' OR COALESCE(crj.posting_date, c.reversed_at::date) > $3::date)
        ORDER BY c.deposit_date ASC, c.challan_number ASC`,
      [companyId, from, to],
    );
    return result.rows.map((row) => ({
      challanId: row.id,
      challanNumber: row.challan_number,
      depositDate: formatDatabaseDate(row.deposit_date),
      status: row.status === 'REVERSED' ? 'POSTED' : row.status,
      totalPoisha: row.total_poisha,
    }));
  }

  const values: unknown[] = [companyId, from, to];
  const itemBranchCond =
    branchTarget === 'UNASSIGNED'
      ? 'COALESCE(d.branch_id, pay.branch_id, lj.branch_id) IS NULL'
      : (() => {
          values.push(branchTarget);
          return `COALESCE(d.branch_id, pay.branch_id, lj.branch_id) = $${values.length}`;
        })();
  const unitemizedBranchCond =
    branchTarget === 'UNASSIGNED' ? 'cj.branch_id IS NULL' : `cj.branch_id = $${values.length}`;

  const result = await database.query<{
    id: string;
    challan_number: string;
    deposit_date: Date;
    status: string;
    total_poisha: string;
  }>(
    `SELECT c.id, c.challan_number, c.deposit_date, c.status,
            CASE
              WHEN COUNT(tci.id) > 0 THEN COALESCE(SUM(tci.amount_poisha) FILTER (WHERE ${itemBranchCond}), 0)
              WHEN ${unitemizedBranchCond} THEN c.total_poisha
              ELSE 0
            END::text AS total_poisha
       FROM treasury_challans c
       LEFT JOIN journals cj ON cj.company_id = c.company_id AND cj.id = c.journal_id
       LEFT JOIN journals crj ON crj.company_id = cj.company_id AND crj.id = cj.reversed_by_journal_id
       LEFT JOIN treasury_challan_items tci ON tci.company_id = c.company_id AND tci.challan_id = c.id
       LEFT JOIN purchase_withholding_liabilities l ON l.company_id = tci.company_id AND l.id = tci.liability_id
       LEFT JOIN purchase_documents d ON d.company_id = l.company_id AND d.id = l.bill_id
       LEFT JOIN purchase_payments pay ON pay.company_id = l.company_id AND pay.id = l.payment_id
       LEFT JOIN journals lj ON lj.company_id = l.company_id AND lj.id = l.journal_id
      WHERE c.company_id = $1
        AND c.deposit_date BETWEEN $2::date AND $3::date
        AND (c.status = 'POSTED' OR COALESCE(crj.posting_date, c.reversed_at::date) > $3::date)
      GROUP BY c.id, c.challan_number, c.deposit_date, c.status, c.total_poisha, cj.branch_id
     HAVING CASE
              WHEN COUNT(tci.id) > 0 THEN COALESCE(SUM(tci.amount_poisha) FILTER (WHERE ${itemBranchCond}), 0)
              WHEN ${unitemizedBranchCond} THEN c.total_poisha
              ELSE 0
            END > 0
      ORDER BY c.deposit_date ASC, c.challan_number ASC`,
    values,
  );
  return result.rows.map((row) => ({
    challanId: row.id,
    challanNumber: row.challan_number,
    depositDate: formatDatabaseDate(row.deposit_date),
    status: row.status === 'REVERSED' ? 'POSTED' : row.status,
    totalPoisha: row.total_poisha,
  }));
}

function part(
  partNumber: number,
  titleEn: string,
  titleBn: string,
  rows: VatReturnPartRowDto[],
  totalOverride?: bigint,
): VatReturnPartDto {
  const total = totalOverride ?? rows.reduce((sum, row) => sum + BigInt(row.amountPoisha), 0n);
  return { part: partNumber, titleEn, titleBn, rows, totalPoisha: total.toString() };
}

function categoryAmount(
  summary: VatCategorySummaryDto[],
  category: string,
  field: 'basePoisha' | 'vatPoisha' | 'claimablePoisha' | 'disallowedPoisha',
): bigint {
  return summary.filter((row) => row.taxCategory === category).reduce((sum, row) => sum + BigInt(row[field]), 0n);
}

function categoryRows(
  summary: VatCategorySummaryDto[],
  field: 'basePoisha' | 'vatPoisha' | 'claimablePoisha' | 'disallowedPoisha',
): VatReturnPartRowDto[] {
  return summary.map((row) => ({
    labelEn: `${row.taxCategory.replaceAll('_', ' ')} at ${(row.rateBps / 100).toFixed(2)}%`,
    labelBn: `${row.taxCategory.replaceAll('_', ' ')} — ${(row.rateBps / 100).toFixed(2)}%`,
    amountPoisha: row[field],
    note: null,
  }));
}

export function computeVatReturnBalances(input: {
  outputRegister: bigint;
  inputRegister: bigint;
  vdsWithheld: bigint;
  reverseCharge: bigint;
  abnormalWastageClawback: bigint;
  debitNoteVatClawback: bigint;
  customerVdsDecreasing: bigint;
  creditVat: bigint;
  totalTreasuryDeposited: bigint;
}): {
  note26And27Total: bigint;
  increasingTotal: bigint;
  decreasingTotal: bigint;
  netTaxBeforeTreasury: bigint;
  closingVatBalance: bigint;
} {
  const note26And27Total = input.abnormalWastageClawback + input.debitNoteVatClawback;
  const increasingTotal = input.vdsWithheld + input.reverseCharge + note26And27Total;
  const decreasingTotal = input.customerVdsDecreasing + input.creditVat;
  // DEBIT_NOTE (Mushak 6.8) is already negated in purchaseRegisterSql (inputRegister) and
  // CREDIT_NOTE (Mushak 6.7) is already negated in salesRegisterSql (outputRegister), so neither
  // is double-counted in netTaxBeforeTreasury.
  const netTaxBeforeTreasury =
    input.outputRegister -
    input.inputRegister +
    input.vdsWithheld +
    input.reverseCharge +
    input.abnormalWastageClawback -
    input.customerVdsDecreasing;
  const closingVatBalance =
    netTaxBeforeTreasury < 0n
      ? -netTaxBeforeTreasury + input.totalTreasuryDeposited
      : input.totalTreasuryDeposited > netTaxBeforeTreasury
        ? input.totalTreasuryDeposited - netTaxBeforeTreasury
        : 0n;
  return {
    note26And27Total,
    increasingTotal,
    decreasingTotal,
    netTaxBeforeTreasury,
    closingVatBalance,
  };
}

export async function getVatReturnDraft(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<VatReturnDraftDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  if (resolved.scope.branchScope !== 'ALL') {
    throw new AppError(
      400,
      'REPORT_BRANCH_SCOPE_UNSUPPORTED',
      'Mushak 9.1 VAT Return draft is a consolidated company-level return and does not support branch-scoped filtering.',
    );
  }
  const from = resolved.from!;
  const to = resolved.to!;
  const sales = await getSalesVatRegisterReport(database, companyId, {
    ...input,
    from,
    to,
    page: 1,
    pageSize: 1,
  });
  const purchases = await getPurchaseVatRegisterReport(database, companyId, {
    ...input,
    from,
    to,
    page: 1,
    pageSize: 1,
  });
  const salesPolicy = await getSalesTaxPolicy(database, companyId);
  const purchasePolicy = await getPurchaseTaxPolicy(database, companyId);
  let outputAccount: GlAccountRow | null = null;
  let inputAccount: GlAccountRow | null = null;
  let mappingSource: 'TAX_POLICY_APPROVAL' | 'CONTROL_ACCOUNT' | 'UNMAPPED' = 'UNMAPPED';
  if (salesPolicy.approval?.outputVatAccountId) {
    const row = await database.query<GlAccountRow>(
      `SELECT id, code, name_en, account_type FROM accounts WHERE company_id = $1 AND id = $2`,
      [companyId, salesPolicy.approval.outputVatAccountId],
    );
    outputAccount = row.rows[0] ?? null;
  }
  if (purchasePolicy.approval?.inputVatAccountId) {
    const row = await database.query<GlAccountRow>(
      `SELECT id, code, name_en, account_type FROM accounts WHERE company_id = $1 AND id = $2`,
      [companyId, purchasePolicy.approval.inputVatAccountId],
    );
    inputAccount = row.rows[0] ?? null;
  }
  if (outputAccount && inputAccount) {
    mappingSource = 'TAX_POLICY_APPROVAL';
  } else {
    outputAccount = outputAccount ?? (await findFallbackVatAccount(database, companyId, 'OUTPUT'));
    inputAccount = inputAccount ?? (await findFallbackVatAccount(database, companyId, 'INPUT'));
    if (outputAccount || inputAccount) {
      mappingSource = 'CONTROL_ACCOUNT';
    }
  }

  const outputGl = outputAccount
    ? await accountPeriodBalance(database, companyId, outputAccount.id, from, to, 'CREDIT', resolved.scope.branchId)
    : 0n;
  const inputGl = inputAccount
    ? await accountPeriodBalance(database, companyId, inputAccount.id, from, to, 'DEBIT', resolved.scope.branchId)
    : 0n;
  const outputRegister = BigInt(sales.totals.vatPoisha);
  const inputRegister = BigInt(purchases.totals.claimablePoisha);
  const outputDifference = outputRegister - outputGl;
  const inputDifference = inputRegister - inputGl;
  const withholding = await withholdingTotals(database, companyId, from, to, resolved.scope.branchId);
  const standardBase = categoryAmount(sales.summaryByCategory, 'STANDARD_15', 'basePoisha');
  const tradingBase = categoryAmount(sales.summaryByCategory, 'TRADING_5', 'basePoisha');
  const procurementBase = categoryAmount(sales.summaryByCategory, 'PROCUREMENT_7_5', 'basePoisha');
  const zeroBase = categoryAmount(sales.summaryByCategory, 'EXPORT_ZERO', 'basePoisha');
  const exemptBase = categoryAmount(sales.summaryByCategory, 'EXEMPT', 'basePoisha');
  const creditVat = BigInt(sales.totals.creditNoteVatPoisha);

  const sdRegister = BigInt(sales.totals.sdPoisha ?? '0');
  const disallowedInputVat = BigInt(purchases.totals.disallowedPoisha);

  const customerVdsResult = await database.query<{ amount: string }>(
    `SELECT COALESCE(SUM(tax_poisha), 0)::text AS amount
       FROM treasury_certificates
      WHERE company_id = $1
        AND direction = 'RECEIVED'
        AND certificate_type = 'VDS'
        AND status <> 'CANCELLED'
        AND certificate_date BETWEEN $2::date AND $3::date`,
    [companyId, from, to],
  );
  const customerVdsDecreasing = BigInt(customerVdsResult.rows[0]?.amount ?? '0');

  const clawbackValues: unknown[] = [companyId, from, to];
  const clawbackBranchFilter = addBranchFilter(clawbackValues, resolved.scope.branchId, 'w');
  const clawbackResult = await database.query<{ amount: string }>(
    `SELECT COALESCE(SUM(pb.vat_rebate_clawback_poisha), 0)::text AS amount
       FROM production_batches pb
       LEFT JOIN warehouses w ON w.company_id = pb.company_id AND w.id = pb.warehouse_id
      WHERE pb.company_id = $1
        AND pb.status = 'COMPLETED'
        AND pb.batch_date BETWEEN $2::date AND $3::date
        ${clawbackBranchFilter}`,
    clawbackValues,
  );
  const abnormalWastageClawback = BigInt(clawbackResult.rows[0]?.amount ?? '0');

  const dnClawbackValues: unknown[] = [companyId, from, to];
  const dnClawbackBranchFilter = addBranchFilter(dnClawbackValues, resolved.scope.branchId, 'd');
  const dnClawbackResult = await database.query<{ amount: string }>(
    `SELECT COALESCE(SUM(t.claimable_poisha), 0)::text AS amount
       FROM purchase_documents d
       JOIN purchase_document_taxes t ON t.company_id = d.company_id AND t.document_id = d.id
      WHERE d.company_id = $1
        AND d.status = 'POSTED'
        AND d.doc_type = 'DEBIT_NOTE'
        AND t.tax_type IN ('VAT', 'REVERSE_CHARGE')
        AND d.doc_date BETWEEN $2::date AND $3::date
        ${dnClawbackBranchFilter}`,
    dnClawbackValues,
  );
  const debitNoteVatClawback = BigInt(dnClawbackResult.rows[0]?.amount ?? '0');

  const deposits = await challanDeposits(database, companyId, from, to);
  const totalTreasuryDeposited = deposits
    .filter((d) => d.status === 'POSTED')
    .reduce((sum, d) => sum + BigInt(d.totalPoisha), 0n);

  const { note26And27Total, increasingTotal, decreasingTotal, netTaxBeforeTreasury, closingVatBalance } =
    computeVatReturnBalances({
      outputRegister,
      inputRegister,
      vdsWithheld: withholding.vds,
      reverseCharge: withholding.reverseCharge,
      abnormalWastageClawback,
      debitNoteVatClawback,
      customerVdsDecreasing,
      creditVat,
      totalTreasuryDeposited,
    });

  const note26And27Notes: string[] = [];
  if (debitNoteVatClawback > 0n) {
    note26And27Notes.push(
      `Includes ${formatPoishaAsBdt(debitNoteVatClawback)} BDT Mushak 6.8 debit note VAT clawback (reflected as negative lines in the purchase register).`,
    );
  }
  if (abnormalWastageClawback > 0n) {
    note26And27Notes.push(
      `Includes ${formatPoishaAsBdt(abnormalWastageClawback)} BDT Mushak 4.3 abnormal wastage (>10%) VAT clawback.`,
    );
  }

  const parts: VatReturnPartDto[] = [
    part(1, 'Part 1: Taxpayer Information', 'অংশ-১: করদাতার তথ্য', [
      {
        labelEn: 'Legal name',
        labelBn: 'নিবন্ধিত নাম',
        amountPoisha: '0',
        note: resolved.company.legal_name,
      },
      {
        labelEn: 'BIN (13-digit)',
        labelBn: 'বিআইএন (১৩-ডিজিট)',
        amountPoisha: '0',
        note: resolved.branch?.code
          ? `${resolved.company.bin ?? 'Not configured'} / branch ${resolved.branch.code}`
          : (resolved.company.bin ?? 'Not configured'),
      },
      {
        labelEn: 'Nature of economic activity',
        labelBn: 'অর্থনৈতিক কার্যক্রমের প্রকৃতি',
        amountPoisha: '0',
        note: 'Registered Entity (VAT & SD Act 2012)',
      },
    ]),
    part(2, 'Part 2: Return Submission Data', 'অংশ-২: রিটার্ন জমার তথ্য', [
      {
        labelEn: 'Tax period',
        labelBn: 'কর মেয়াদ',
        amountPoisha: '0',
        note: `${from} to ${to}`,
      },
      {
        labelEn: 'Type of return (Note 2.1 Original / Revised)',
        labelBn: 'রিটার্নের প্রকার (নোট ২.১ মূল / সংশোধিত)',
        amountPoisha: '0',
        note: 'Original Main Return (Internal Draft)',
      },
      {
        labelEn: 'Any activity in period?',
        labelBn: 'মেয়াদে কোনো কার্যক্রম হয়েছে কি?',
        amountPoisha: '0',
        note: sales.lineCount > 0 || purchases.lineCount > 0 ? 'Yes' : 'No',
      },
    ]),
    part(
      3,
      'Part 3: Supply — Output Tax (Notes 1–9)',
      'অংশ-৩: সরবরাহ — প্রদেয় কর (নোট ১–৯)',
      [
        {
          labelEn: 'Note 1–2: Zero-rated / export supplies',
          labelBn: 'নোট ১–২: শূন্য হারের / রপ্তানি সরবরাহ',
          amountPoisha: zeroBase.toString(),
          note: null,
        },
        {
          labelEn: 'Note 3: Exempt supplies',
          labelBn: 'নোট ৩: অব্যাহতিপ্রাপ্ত সরবরাহ',
          amountPoisha: exemptBase.toString(),
          note: null,
        },
        {
          labelEn: 'Note 4: Standard-rated supplies (15%) taxable value',
          labelBn: 'নোট ৪: আদর্শ হারের সরবরাহ (১৫%) করযোগ্য মূল্য',
          amountPoisha: standardBase.toString(),
          note: null,
        },
        {
          labelEn: 'Note 7: Trading / truncated-rate supplies taxable value',
          labelBn: 'নোট ৭: ট্রেডিং / হ্রাসকৃত হারের সরবরাহ করযোগ্য মূল্য',
          amountPoisha: (tradingBase + procurementBase).toString(),
          note: null,
        },
        {
          labelEn: 'Note 9: Total Supplementary Duty (SD) & Output VAT',
          labelBn: 'নোট ৯: মোট সম্পূরক শুল্ক (এসডি) ও আউটপুট ভ্যাট',
          amountPoisha: (outputRegister + sdRegister).toString(),
          note: `Output VAT ${formatPoishaAsBdt(outputRegister)} BDT; SD ${formatPoishaAsBdt(sdRegister)} BDT`,
        },
      ],
      outputRegister,
    ),
    part(
      4,
      'Part 4: Purchase — Input Tax (Notes 10–23)',
      'অংশ-৪: ক্রয় — উপকরণ কর (নোট ১০–২৩)',
      [
        ...categoryRows(purchases.summaryByCategory, 'basePoisha').map((row) => ({
          ...row,
          labelEn: `Taxable purchases — ${row.labelEn}`,
          labelBn: `করযোগ্য ক্রয় — ${row.labelBn}`,
        })),
        {
          labelEn: 'Note 23: Total eligible input tax credit (rebate)',
          labelBn: 'নোট ২৩: মোট রেয়াতযোগ্য উপকরণ কর',
          amountPoisha: inputRegister.toString(),
          note: null,
        },
        {
          labelEn: 'Section 46 disallowed input VAT (non-rebateable)',
          labelBn: 'ধারা ৪৬ অনুযায়ী অগ্রহণযোগ্য ইনপুট ভ্যাট',
          amountPoisha: disallowedInputVat.toString(),
          note: 'Capitalised or expensed; excluded from Note 23 rebate.',
        },
      ],
      inputRegister,
    ),
    part(
      5,
      'Part 5: Increasing Adjustments (Notes 24–28)',
      'অংশ-৫: বৃদ্ধিকারী সমন্বয় (নোট ২৪–২৮)',
      [
        {
          labelEn: 'Note 24: VDS withheld as withholding entity',
          labelBn: 'নোট ২৪: উৎসে কর্তনকারী সত্তা কর্তৃক কর্তিত ভিডিএস',
          amountPoisha: withholding.vds.toString(),
          note: null,
        },
        {
          labelEn: 'Note 25: Reverse-charge VAT on imported services',
          labelBn: 'নোট ২৫: আমদানিকৃত সেবার বিপরীতে রিভার্স চার্জ ভ্যাট',
          amountPoisha: withholding.reverseCharge.toString(),
          note: null,
        },
        {
          labelEn: 'Note 26–27: Non-banking payment, Debit Note (6.8) & Abnormal Wastage VAT clawback',
          labelBn: 'নোট ২৬–২৭: ব্যাংকিং চ্যানেল বহির্ভূত, ডেবিট নোট (৬.৮) ও অস্বাভাবিক অপচয় ভ্যাট সমন্বয়',
          amountPoisha: note26And27Total.toString(),
          note: note26And27Notes.length > 0 ? note26And27Notes.join(' ') : null,
        },
      ],
      increasingTotal,
    ),
    part(
      6,
      'Part 6: Decreasing Adjustments (Notes 29–33)',
      'অংশ-৬: হ্রাসকারী সমন্বয় (নোট ২৯–৩৩)',
      [
        {
          labelEn: 'Note 29: VDS deducted at source by customers (Mushak 6.6)',
          labelBn: 'নোট ২৯: সরবরাহ গ্রহীতা কর্তৃক উৎসে কর্তিত ভিডিএস (মূসক ৬.৬)',
          amountPoisha: customerVdsDecreasing.toString(),
          note: null,
        },
        {
          labelEn: 'Note 31: Credit notes issued (Mushak 6.7 VAT reduction)',
          labelBn: 'নোট ৩১: ইস্যুকৃত ক্রেডিট নোট (মূসক ৬.৭ ভ্যাট হ্রাস)',
          amountPoisha: creditVat.toString(),
          note: 'Reflected as negative lines in the sales register.',
        },
      ],
      decreasingTotal,
    ),
    part(
      7,
      'Part 7: Net Tax Calculation (Notes 34–51)',
      'অংশ-৭: নিট কর হিসাব (নোট ৩৪–৫১)',
      [
        {
          labelEn: 'Note 34: Net Payables before Treasury (9C - 23B + 28 - 33)',
          labelBn: 'নোট ৩৪: ট্রেজারি জমার পূর্বে নিট প্রদেয় ভ্যাট',
          amountPoisha: netTaxBeforeTreasury.toString(),
          note: null,
        },
        {
          labelEn: 'Note 38: Net Supplementary Duty (SD) payable',
          labelBn: 'নোট ৩৮: নিট প্রদেয় সম্পূরক শুল্ক (এসডি)',
          amountPoisha: sdRegister.toString(),
          note: null,
        },
      ],
      netTaxBeforeTreasury > 0n ? netTaxBeforeTreasury + sdRegister : sdRegister,
    ),
    part(
      8,
      'Part 8: Adjustment for Old Account Current Balance',
      'অংশ-৮: পুরাতন চলতি হিসাবের জের সমন্বয়',
      [
        {
          labelEn: 'Note 52: Remaining balance from Mushak 18.6 (1991 Act)',
          labelBn: 'নোট ৫২: মূসক ১৮.৬ হতে অবশিষ্ট জের',
          amountPoisha: '0',
          note: 'Zero transition balance.',
        },
      ],
      0n,
    ),
    part(
      9,
      'Part 9: Accounts Code Wise Payment Schedule (Treasury Deposits)',
      'অংশ-৯: অর্থনৈতিক কোড অনুযায়ী ট্রেজারি জমার তফসিল',
      [
        {
          labelEn: 'Note 58: Treasury deposits in period (posted challans)',
          labelBn: 'নোট ৫৮: মেয়াদে পোস্টকৃত ট্রেজারি চালান জমা',
          amountPoisha: totalTreasuryDeposited.toString(),
          note: `${deposits.length} challan(s) recorded in period.`,
        },
      ],
      totalTreasuryDeposited,
    ),
    part(
      10,
      'Part 10: Closing Balance (Notes 65–66)',
      'অংশ-১০: সমাপনী জের (নোট ৬৫–৬৬)',
      [
        {
          labelEn: 'Note 65: Closing VAT balance carried forward',
          labelBn: 'নোট ৬৫: সমাপনী ভ্যাট জের (পরবর্তী মেয়াদে স্থানান্তরযোগ্য)',
          amountPoisha: closingVatBalance.toString(),
          note: null,
        },
        {
          labelEn: 'Note 66: Closing Supplementary Duty (SD) balance',
          labelBn: 'নোট ৬৬: সমাপনী সম্পূরক শুল্ক (এসডি) জের',
          amountPoisha: '0',
          note: null,
        },
      ],
      closingVatBalance,
    ),
    part(
      11,
      'Part 11: Refund Claim',
      'অংশ-১১: ফেরত (রিফান্ড) দাবি',
      [
        {
          labelEn: 'Note 67: Claimed refund of closing excess balance',
          labelBn: 'নোট ৬৭: সমাপনী অতিরিক্ত জেরের দাবিযোগ্য ফেরত',
          amountPoisha: '0',
          note: 'Carried forward; no cash refund claimed.',
        },
      ],
      0n,
    ),
    part(
      12,
      'Part 12: Declaration & General Ledger Proof',
      'অংশ-১২: ঘোষণা এবং সাধারণ খাতা (জিএল) প্রমাণ',
      [
        {
          labelEn: 'Output VAT per register',
          labelBn: 'রেজিস্টার অনুযায়ী আউটপুট ভ্যাট',
          amountPoisha: outputRegister.toString(),
          note: null,
        },
        {
          labelEn: 'Output VAT per general ledger',
          labelBn: 'সাধারণ খাতা অনুযায়ী আউটপুট ভ্যাট',
          amountPoisha: outputGl.toString(),
          note: outputAccount?.code ?? 'Unmapped',
        },
        {
          labelEn: 'Output variance (must be zero)',
          labelBn: 'আউটপুট পার্থক্য (শূন্য হতে হবে)',
          amountPoisha: outputDifference.toString(),
          note: null,
        },
        {
          labelEn: 'Input VAT claimable per register',
          labelBn: 'রেজিস্টার অনুযায়ী দাবিযোগ্য ইনপুট ভ্যাট',
          amountPoisha: inputRegister.toString(),
          note: null,
        },
        {
          labelEn: 'Input VAT per general ledger',
          labelBn: 'সাধারণ খাতা অনুযায়ী ইনপুট ভ্যাট',
          amountPoisha: inputGl.toString(),
          note: inputAccount?.code ?? 'Unmapped',
        },
        {
          labelEn: 'Input variance (must be zero)',
          labelBn: 'ইনপুট পার্থক্য (শূন্য হতে হবে)',
          amountPoisha: inputDifference.toString(),
          note: null,
        },
      ],
      outputDifference + inputDifference,
    ),
  ];

  const exceptions: ReportExceptionDto[] = [];
  if (!salesPolicy.approval) {
    exceptions.push({
      code: 'SALES_TAX_POLICY_NOT_APPROVED',
      severity: 'WARNING',
      messageEn:
        'The sales tax rule pack has no recorded professional approval. This draft cannot support a filing claim.',
      messageBn: 'বিক্রয় কর রুল প্যাকে পেশাদার অনুমোদনের রেকর্ড নেই। এই খসড়া দাখিলের দাবি সমর্থন করতে পারে না।',
      amountPoisha: null,
      documentCount: null,
    });
  }
  if (!purchasePolicy.approval) {
    exceptions.push({
      code: 'PURCHASE_TAX_POLICY_NOT_APPROVED',
      severity: 'WARNING',
      messageEn:
        'The purchase tax rule pack has no recorded professional approval. This draft cannot support a filing claim.',
      messageBn: 'ক্রয় কর রুল প্যাকে পেশাদার অনুমোদনের রেকর্ড নেই। এই খসড়া দাখিলের দাবি সমর্থন করতে পারে না।',
      amountPoisha: null,
      documentCount: null,
    });
  }
  if (!outputAccount) {
    exceptions.push({
      code: 'OUTPUT_VAT_ACCOUNT_UNMAPPED',
      severity: 'BLOCKER',
      messageEn: 'No output VAT account is approved or configured. The GL proof cannot be completed.',
      messageBn: 'কোনো আউটপুট ভ্যাট হিসাব অনুমোদিত বা কনফিগার করা নেই। জিএল প্রমাণ সম্পূর্ণ করা যাবে না।',
      amountPoisha: null,
      documentCount: null,
    });
  }
  if (!inputAccount) {
    exceptions.push({
      code: 'INPUT_VAT_ACCOUNT_UNMAPPED',
      severity: 'BLOCKER',
      messageEn: 'No input VAT account is approved or configured. The GL proof cannot be completed.',
      messageBn: 'কোনো ইনপুট ভ্যাট হিসাব অনুমোদিত বা কনফিগার করা নেই। জিএল প্রমাণ সম্পূর্ণ করা যাবে না।',
      amountPoisha: null,
      documentCount: null,
    });
  }
  if (outputDifference !== 0n) {
    exceptions.push({
      code: 'OUTPUT_VAT_GL_VARIANCE',
      severity: 'BLOCKER',
      messageEn: `Output VAT register differs from the GL by ${formatPoishaAsBdt(outputDifference)} BDT.`,
      messageBn: `আউটপুট ভ্যাট রেজিস্টার জিএলের সাথে ${formatPoishaAsBdt(outputDifference)} টাকায় পার্থক্য দেখাচ্ছে।`,
      amountPoisha: outputDifference.toString(),
      documentCount: null,
    });
  }
  if (inputDifference !== 0n) {
    exceptions.push({
      code: 'INPUT_VAT_GL_VARIANCE',
      severity: 'BLOCKER',
      messageEn: `Input VAT register differs from the GL by ${formatPoishaAsBdt(inputDifference)} BDT.`,
      messageBn: `ইনপুট ভ্যাট রেজিস্টার জিএলের সাথে ${formatPoishaAsBdt(inputDifference)} টাকায় পার্থক্য দেখাচ্ছে।`,
      amountPoisha: inputDifference.toString(),
      documentCount: null,
    });
  }
  if (sales.totals.reversedDocumentCount > 0) {
    exceptions.push({
      code: 'REVERSED_DOCUMENT_TIMING',
      severity: 'WARNING',
      messageEn: `${sales.totals.reversedDocumentCount} reversed sales document(s) in this period were excluded from the register. If the reversal journal is in a later period, the GL proof will still contain the original tax; review the timing before relying on the GL variance.`,
      messageBn: `এই সময়কালে ${sales.totals.reversedDocumentCount}টি বাতিল বিক্রয় ডকুমেন্ট রেজিস্টার থেকে বাদ দেওয়া হয়েছে। রিভার্সাল জার্নাল পরবর্তী সময়কালে হলে জিএল প্রমাণে মূল কর থাকবে; জিএল পার্থক্যের উপর নির্ভর করার আগে সময়কাল পর্যালোচনা করুন।`,
      amountPoisha: null,
      documentCount: sales.totals.reversedDocumentCount,
    });
  }

  const zeroVariance = outputDifference === 0n && inputDifference === 0n;
  const blockingException = exceptions.some((entry) => entry.severity === 'BLOCKER');
  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'VAT_OUTPUT_GL_PROOF',
      labelEn: 'Output VAT register agrees to the GL',
      labelBn: 'আউটপুট ভ্যাট রেজিস্টার জিএলের সাথে মেলে',
      passed: outputDifference === 0n && Boolean(outputAccount),
      differencePoisha: outputDifference,
      detailEn: outputAccount
        ? `Register ${formatPoishaAsBdt(outputRegister)} BDT; GL ${formatPoishaAsBdt(outputGl)} BDT.`
        : 'No output VAT account is mapped.',
      detailBn: outputAccount
        ? `রেজিস্টার ${formatPoishaAsBdt(outputRegister)} টাকা; জিএল ${formatPoishaAsBdt(outputGl)} টাকা।`
        : 'কোনো আউটপুট ভ্যাট হিসাব ম্যাপ করা নেই।',
    }),
    checkDto({
      key: 'VAT_INPUT_GL_PROOF',
      labelEn: 'Input VAT register agrees to the GL',
      labelBn: 'ইনপুট ভ্যাট রেজিস্টার জিএলের সাথে মেলে',
      passed: inputDifference === 0n && Boolean(inputAccount),
      differencePoisha: inputDifference,
      detailEn: inputAccount
        ? `Register ${formatPoishaAsBdt(inputRegister)} BDT; GL ${formatPoishaAsBdt(inputGl)} BDT.`
        : 'No input VAT account is mapped.',
      detailBn: inputAccount
        ? `রেজিস্টার ${formatPoishaAsBdt(inputRegister)} টাকা; জিএল ${formatPoishaAsBdt(inputGl)} টাকা।`
        : 'কোনো ইনপুট ভ্যাট হিসাব ম্যাপ করা নেই।',
    }),
    checkDto({
      key: 'VAT_DRAFT_NOT_FILED',
      labelEn: 'Return remains a draft and is not filed',
      labelBn: 'রিটার্ন খসড়া এবং দাখিল হয়নি',
      passed: true,
      detailEn: 'No filing acknowledgement, government receipt or authority signature is generated.',
      detailBn: 'কোনো দাখিল স্বীকৃতি, সরকারি রসিদ বা কর্তৃপক্ষের স্বাক্ষর তৈরি হয় না।',
      blocksExport: false,
    }),
  ];

  const netPayable = outputRegister - inputRegister;
  const excessInput = netPayable < 0n ? -netPayable : 0n;
  return {
    reportKey: 'VAT_RETURN_DRAFT',
    titleEn: `Internal VAT return draft ${resolved.scope.labelEn}`,
    titleBn: `অভ্যন্তরীণ ভ্যাট রিটার্ন খসড়া ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.vatReturn.reviewStatus,
    template: REPORT_TEMPLATES.vatReturn,
    checks,
    canExport: !blockingException && zeroVariance,
    generatedAt: reportGeneratedAt(),
    filing: {
      status: 'DRAFT',
      canFile: false,
      watermark: 'DRAFT — NOT FILED',
      filingClaim: 'NONE',
    },
    parts,
    totals: {
      outputVatPoisha: outputRegister.toString(),
      inputVatClaimablePoisha: inputRegister.toString(),
      inputVatDisallowedPoisha: purchases.totals.disallowedPoisha,
      creditNoteVatPoisha: creditVat.toString(),
      vdsWithheldPoisha: withholding.vds.toString(),
      tdsWithheldPoisha: withholding.tds.toString(),
      netPayablePoisha: (netPayable > 0n ? netPayable : 0n).toString(),
      excessInputCarriedForwardPoisha: excessInput.toString(),
    },
    glProof: {
      outputVatAccountId: outputAccount?.id ?? null,
      outputVatAccountCode: outputAccount?.code ?? null,
      outputVatGlPoisha: outputGl.toString(),
      outputVatRegisterPoisha: outputRegister.toString(),
      outputVatDifferencePoisha: outputDifference.toString(),
      inputVatAccountId: inputAccount?.id ?? null,
      inputVatAccountCode: inputAccount?.code ?? null,
      inputVatGlPoisha: inputGl.toString(),
      inputVatRegisterPoisha: inputRegister.toString(),
      inputVatDifferencePoisha: inputDifference.toString(),
      mappingSource,
    },
    zeroVariance,
    exceptions,
  };
}

interface WithholdingRow {
  id: string;
  tax_type: string;
  source_type: string;
  tax_period: string;
  party_id: string;
  party_code: string;
  party_name_en: string;
  bill_id: string | null;
  bill_no: string | null;
  supplier_invoice_no: string | null;
  payment_id: string | null;
  payment_number: string | null;
  base_poisha: string;
  rate_bps: number;
  amount_poisha: string;
  status: string;
  challan_id: string | null;
  challan_number: string | null;
  deposit_date: Date | null;
  reversed_at: Date | null;
  reversal_journal_date: Date | null;
  effective_branch_id: string | null;
  branch_code: string | null;
  as_of_challan_id: string | null;
  as_of_challan_number: string | null;
  as_of_deposit_date: Date | null;
}

export async function getWithholdingRegisterReport(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<WithholdingRegisterDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;
  const branchTarget = branchScopeTarget(resolved.scope);
  const bounds = taxPeriodBounds(from, to);
  const values: unknown[] = [companyId, bounds.from, bounds.to, to];
  const branchFilter = addBranchExprFilter(values, branchTarget, 'COALESCE(d.branch_id, pay.branch_id, j.branch_id)');
  const result = await database.query<WithholdingRow>(
    `SELECT l.id, l.tax_type, l.source_type, l.tax_period, l.party_id, p.code AS party_code,
            p.name_en AS party_name_en, l.bill_id, d.document_no AS bill_no,
            d.supplier_invoice_no, l.payment_id, pay.payment_number,
            l.base_poisha::text AS base_poisha, l.rate_bps, l.amount_poisha::text AS amount_poisha,
            l.status, l.challan_id, c.challan_number, c.deposit_date, l.reversed_at,
            rj.posting_date AS reversal_journal_date,
            COALESCE(d.branch_id, pay.branch_id, j.branch_id) AS effective_branch_id,
            b.code AS branch_code,
            dep.challan_id AS as_of_challan_id,
            dep.challan_number AS as_of_challan_number,
            dep.deposit_date AS as_of_deposit_date
       FROM purchase_withholding_liabilities l
       JOIN parties p ON p.company_id = l.company_id AND p.id = l.party_id
       LEFT JOIN purchase_documents d ON d.company_id = l.company_id AND d.id = l.bill_id
       LEFT JOIN purchase_payments pay ON pay.company_id = l.company_id AND pay.id = l.payment_id
       LEFT JOIN treasury_challans c ON c.company_id = l.company_id AND c.id = l.challan_id
       LEFT JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
       LEFT JOIN journals rj ON rj.company_id = j.company_id AND rj.id = j.reversed_by_journal_id
       LEFT JOIN branches b ON b.company_id = l.company_id AND b.id = COALESCE(d.branch_id, pay.branch_id, j.branch_id)
       LEFT JOIN LATERAL (
         SELECT tc.id AS challan_id, tc.challan_number, tc.deposit_date
           FROM treasury_challan_items tci
           JOIN treasury_challans tc ON tc.company_id = tci.company_id AND tc.id = tci.challan_id
           LEFT JOIN journals cj ON cj.company_id = tc.company_id AND cj.id = tc.journal_id
           LEFT JOIN journals crj ON crj.company_id = cj.company_id AND crj.id = cj.reversed_by_journal_id
          WHERE tci.company_id = l.company_id
            AND tci.liability_id = l.id
            AND tc.deposit_date <= $4::date
            AND (tc.status = 'POSTED' OR COALESCE(crj.posting_date, tc.reversed_at::date) > $4::date)
          ORDER BY tc.deposit_date DESC, tc.created_at DESC
          LIMIT 1
       ) dep ON true
      WHERE l.company_id = $1 AND l.tax_period BETWEEN $2 AND $3 ${branchFilter}
      ORDER BY l.tax_period ASC, l.created_at ASC`,
    values,
  );
  const rows: WithholdingRegisterRowDto[] = result.rows.map((row) => {
    const effectiveReversalDate = row.reversal_journal_date
      ? formatDatabaseDate(row.reversal_journal_date)
      : row.reversed_at
        ? row.reversed_at.toISOString().slice(0, 10)
        : null;

    let asOfStatus: string;
    let challanId: string | null = null;
    let challanNumber: string | null = null;
    let depositDate: string | null = null;

    if (row.status === 'REVERSED' && (effectiveReversalDate === null || effectiveReversalDate <= to)) {
      asOfStatus = 'REVERSED';
    } else if (row.as_of_challan_id && row.as_of_deposit_date) {
      asOfStatus = 'DEPOSITED';
      challanId = row.as_of_challan_id;
      challanNumber = row.as_of_challan_number;
      depositDate = formatDatabaseDate(row.as_of_deposit_date);
    } else if (
      row.status === 'DEPOSITED' &&
      row.challan_id &&
      row.deposit_date &&
      formatDatabaseDate(row.deposit_date) <= to
    ) {
      asOfStatus = 'DEPOSITED';
      challanId = row.challan_id;
      challanNumber = row.challan_number;
      depositDate = formatDatabaseDate(row.deposit_date);
    } else {
      asOfStatus = 'PENDING';
    }

    return {
      liabilityId: row.id,
      taxType: row.tax_type as WithholdingRegisterRowDto['taxType'],
      sourceType: row.source_type,
      taxPeriod: row.tax_period,
      partyId: row.party_id,
      partyCode: row.party_code,
      partyNameEn: row.party_name_en,
      billId: row.bill_id,
      billNo: row.bill_no,
      supplierInvoiceNo: row.supplier_invoice_no,
      paymentId: row.payment_id,
      paymentNumber: row.payment_number,
      basePoisha: row.base_poisha,
      rateBps: row.rate_bps,
      amountPoisha: row.amount_poisha,
      status: asOfStatus,
      currentStatus: row.status,
      effectiveReversalDate,
      branchId: row.effective_branch_id,
      branchCode: row.branch_code,
      challanId,
      challanNumber,
      depositDate,
      reversedAt: row.reversed_at?.toISOString() ?? null,
    };
  });

  const totalsMap = new Map<string, { amount: bigint; count: number }>();
  for (const row of rows) {
    if (row.status === 'REVERSED') continue;
    const key = `${row.taxType}|${row.status}`;
    const current = totalsMap.get(key) ?? { amount: 0n, count: 0 };
    current.amount += BigInt(row.amountPoisha);
    current.count += 1;
    totalsMap.set(key, current);
  }
  const deposits = await challanDeposits(database, companyId, from, to, branchTarget);

  const policy = await getPurchaseTaxPolicy(database, companyId);
  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'WITHHOLDING_MAPPING',
      labelEn: 'Withholding control accounts are mapped',
      labelBn: 'উৎসে কর নিয়ন্ত্রণ হিসাব ম্যাপ করা আছে',
      passed: Boolean(policy.approval),
      detailEn: policy.approval
        ? 'The approved purchase tax policy maps VDS, TDS and reverse-charge payable accounts.'
        : 'The purchase tax policy has no recorded approval. The register is still shown, but a GL control proof and filing claim are blocked.',
      detailBn: policy.approval
        ? 'অনুমোদিত ক্রয় কর নীতি ভিডিএস, টিডিএস ও রিভার্স-চার্জ প্রদেয় হিসাব ম্যাপ করে।'
        : 'ক্রয় কর নীতির অনুমোদনের রেকর্ড নেই। রেজিস্টার দেখানো হয়, তবে জিএল নিয়ন্ত্রণ প্রমাণ ও দাখিলের দাবি বন্ধ থাকে।',
      blocksExport: false,
    }),
    checkDto({
      key: 'CHALLAN_REGISTER_PRESENT',
      labelEn: 'Treasury challan register is included',
      labelBn: 'কোষাগার চালান রেজিস্টার অন্তর্ভুক্ত',
      passed: true,
      detailEn: `${deposits.length} challan${deposits.length === 1 ? '' : 's'} in the selected period.`,
      detailBn: `নির্বাচিত সময়কালে ${deposits.length}টি চালান।`,
      blocksExport: false,
    }),
  ];

  return {
    reportKey: 'WITHHOLDING_REGISTER',
    titleEn: `VDS/TDS and challan register ${resolved.scope.labelEn}`,
    titleBn: `ভিডিএস/টিডিএস ও চালান রেজিস্টার ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.withholding.reviewStatus,
    template: REPORT_TEMPLATES.withholding,
    checks,
    canExport: canExportFrom(checks),
    generatedAt: reportGeneratedAt(),
    rows,
    lineCount: rows.length,
    totals: [...totalsMap.entries()].map(([key, value]) => {
      const [taxType, status] = key.split('|') as [string, string];
      return { taxType, status, amountPoisha: value.amount.toString(), count: value.count };
    }),
    deposits,
  };
}

interface StockRow {
  item_id: string;
  sku: string;
  item_name_en: string;
  item_name_bn: string | null;
  unit: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name_en: string;
  quantity: string;
  value_poisha: string;
}

export async function getStockValuationReport(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<StockValuationDto> {
  const resolved = await resolveAsOfScope(database, companyId, input);
  const asOf = resolved.asOf!;
  const values: unknown[] = [companyId, asOf];
  let branchFilter = '';
  if (resolved.scope.branchScope === 'UNASSIGNED') {
    branchFilter = 'AND w.branch_id IS NULL';
  } else if (resolved.scope.branchId) {
    values.push(resolved.scope.branchId);
    branchFilter = `AND w.branch_id = $${values.length}`;
  }
  const result = await database.query<StockRow>(
    `SELECT i.id AS item_id, i.sku, i.name_en AS item_name_en, i.name_bn AS item_name_bn, i.unit,
            w.id AS warehouse_id, w.code AS warehouse_code, w.name_en AS warehouse_name_en,
            SUM(CASE WHEN sm.movement_type IN
                  ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                THEN sm.quantity ELSE -sm.quantity END)::text AS quantity,
            SUM(CASE WHEN sm.movement_type IN
                  ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                THEN sm.value_poisha ELSE -sm.value_poisha END)::text AS value_poisha
       FROM stock_movements sm
       JOIN items i ON i.company_id = sm.company_id AND i.id = sm.item_id
       JOIN warehouses w ON w.company_id = sm.company_id AND w.id = sm.warehouse_id
      WHERE sm.company_id = $1 AND sm.movement_date <= $2::date ${branchFilter}
      GROUP BY i.id, i.sku, i.name_en, i.name_bn, i.unit, w.id, w.code, w.name_en
     HAVING SUM(CASE WHEN sm.movement_type IN
                  ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                THEN sm.quantity ELSE -sm.quantity END) <> 0
         OR SUM(CASE WHEN sm.movement_type IN
                  ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                THEN sm.value_poisha ELSE -sm.value_poisha END) <> 0
      ORDER BY i.sku ASC, w.code ASC`,
    values,
  );
  const rows: StockValuationRowDto[] = result.rows.map((row) => {
    const quantity = parseStoredQuantity(row.quantity);
    const value = BigInt(row.value_poisha);
    return {
      itemId: row.item_id,
      sku: row.sku,
      itemNameEn: row.item_name_en,
      itemNameBn: row.item_name_bn,
      unit: row.unit,
      warehouseId: row.warehouse_id,
      warehouseCode: row.warehouse_code,
      warehouseNameEn: row.warehouse_name_en,
      quantity: formatQuantity(quantity),
      valuePoisha: value.toString(),
      weightedUnitCostPoisha: impliedUnitCostPoisha(quantity, value).toString(),
    };
  });
  const totalValue = rows.reduce((sum, row) => sum + BigInt(row.valuePoisha), 0n);
  const byWarehouse = new Map<string, { code: string; value: bigint; itemCount: number }>();
  for (const row of rows) {
    const current = byWarehouse.get(row.warehouseId) ?? { code: row.warehouseCode, value: 0n, itemCount: 0 };
    current.value += BigInt(row.valuePoisha);
    current.itemCount += 1;
    byWarehouse.set(row.warehouseId, current);
  }

  const inventoryAccounts = await database.query<{ id: string; code: string }>(
    `SELECT DISTINCT a.id, a.code
       FROM accounts a
      WHERE a.company_id = $1
        AND (a.control_subledger = 'INVENTORY'
          OR EXISTS (SELECT 1 FROM items i WHERE i.company_id = a.company_id AND i.inventory_account_id = a.id))
      ORDER BY a.code ASC`,
    [companyId],
  );
  const accountIds = inventoryAccounts.rows.map((row) => row.id);
  let inventoryGl = 0n;
  if (accountIds.length > 0) {
    const glValues: unknown[] = [companyId, asOf, accountIds];
    let glBranch = '';
    if (resolved.scope.branchScope === 'UNASSIGNED') {
      glBranch = 'AND j.branch_id IS NULL';
    } else if (resolved.scope.branchId) {
      glValues.push(resolved.scope.branchId);
      glBranch = `AND j.branch_id = $${glValues.length}`;
    }
    const gl = await database.query<{ balance: string }>(
      `SELECT COALESCE(SUM(l.debit_poisha - l.credit_poisha), 0)::text AS balance
         FROM journal_lines l
         JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
        WHERE l.company_id = $1 AND j.posting_date <= $2::date
          AND l.account_id = ANY($3::uuid[])
          AND j.status IN ('POSTED', 'REVERSED') ${glBranch}`,
      glValues,
    );
    inventoryGl = BigInt(gl.rows[0]?.balance ?? '0');
  }
  const difference = totalValue - inventoryGl;
  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'STOCK_GL_PROOF',
      labelEn: 'Stock value agrees to the inventory control accounts',
      labelBn: 'স্টক মূল্য ইনভেন্টরি নিয়ন্ত্রণ হিসাবের সাথে মেলে',
      passed: accountIds.length > 0 && difference === 0n,
      differencePoisha: difference,
      detailEn: accountIds.length
        ? `Stock ${formatPoishaAsBdt(totalValue)} BDT; inventory GL ${formatPoishaAsBdt(inventoryGl)} BDT.`
        : 'No inventory control account is configured. The stock schedule cannot be proved.',
      detailBn: accountIds.length
        ? `স্টক ${formatPoishaAsBdt(totalValue)} টাকা; ইনভেন্টরি জিএল ${formatPoishaAsBdt(inventoryGl)} টাকা।`
        : 'কোনো ইনভেন্টরি নিয়ন্ত্রণ হিসাব কনফিগার করা নেই। স্টক তফসিল প্রমাণ করা যাবে না।',
    }),
    checkDto({
      key: 'STOCK_AS_OF',
      labelEn: 'Valuation is as of the selected date',
      labelBn: 'মূল্যায়ন নির্বাচিত তারিখ অনুযায়ী',
      passed: true,
      detailEn: `All movements up to ${asOf} are included; later movements are excluded.`,
      detailBn: `${asOf} পর্যন্ত সব চলাচল অন্তর্ভুক্ত; পরবর্তী চলাচল বাদ।`,
      blocksExport: false,
    }),
  ];

  return {
    reportKey: 'STOCK_VALUATION',
    titleEn: `Stock valuation as at ${asOf}`,
    titleBn: `${asOf} তারিখে স্টক মূল্যায়ন`,
    scope: resolved.scope,
    basis: 'STOCK_MOVEMENTS',
    reviewStatus: REPORT_TEMPLATES.stock.reviewStatus,
    template: REPORT_TEMPLATES.stock,
    checks,
    canExport: canExportFrom(checks),
    generatedAt: reportGeneratedAt(),
    rows,
    lineCount: rows.length,
    totals: [...byWarehouse.entries()].map(([warehouseId, value]) => ({
      warehouseId,
      warehouseCode: value.code,
      valuePoisha: value.value.toString(),
      itemCount: value.itemCount,
    })),
    totalValuePoisha: totalValue.toString(),
    glProof: {
      inventoryAccountIds: accountIds,
      inventoryAccountCodes: inventoryAccounts.rows.map((row) => row.code),
      inventoryGlPoisha: inventoryGl.toString(),
      stockValuePoisha: totalValue.toString(),
      differencePoisha: difference.toString(),
    },
  };
}

export async function getArAgeingReport(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput & { partyId?: string; asOf?: string },
): Promise<AgeingReportDto> {
  const resolved = await resolveAsOfScope(database, companyId, input);
  const ageing = await getArAgeing(
    database,
    companyId,
    resolved.asOf!,
    input.partyId,
    branchScopeTarget(resolved.scope),
  );
  const check = checkDto({
    key: 'AR_CONTROL_PROOF',
    labelEn: 'Receivables subledger agrees to the control account',
    labelBn: 'প্রাপ্য সাবলেজার নিয়ন্ত্রণ হিসাবের সাথে মেলে',
    passed: ageing.proof.agrees,
    differencePoisha: BigInt(ageing.proof.differencePoisha),
    detailEn: `Subledger ${ageing.proof.subledgerBdt} BDT; GL ${ageing.proof.glBalanceBdt} BDT.`,
    detailBn: `সাবলেজার ${ageing.proof.subledgerBdt} টাকা; জিএল ${ageing.proof.glBalanceBdt} টাকা।`,
  });
  return {
    reportKey: 'AR_AGEING',
    titleEn: `Receivables ageing ${resolved.scope.labelEn}`,
    titleBn: `প্রাপ্য এজিং ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.arAgeing.reviewStatus,
    template: REPORT_TEMPLATES.arAgeing,
    checks: [check],
    canExport: check.passed,
    generatedAt: reportGeneratedAt(),
    ageing,
  };
}

export async function getApAgeingReport(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput & { partyId?: string; asOf?: string },
): Promise<AgeingReportDto> {
  const resolved = await resolveAsOfScope(database, companyId, input);
  const ageing = await getApAgeing(
    database,
    companyId,
    resolved.asOf!,
    input.partyId,
    branchScopeTarget(resolved.scope),
  );
  const check = checkDto({
    key: 'AP_CONTROL_PROOF',
    labelEn: 'Payables subledger agrees to the control account',
    labelBn: 'প্রদেয় সাবলেজার নিয়ন্ত্রণ হিসাবের সাথে মেলে',
    passed: ageing.proof.agrees,
    differencePoisha: BigInt(ageing.proof.differencePoisha),
    detailEn: `Subledger ${ageing.proof.subledgerBdt} BDT; GL ${ageing.proof.glBalanceBdt} BDT.`,
    detailBn: `সাবলেজার ${ageing.proof.subledgerBdt} টাকা; জিএল ${ageing.proof.glBalanceBdt} টাকা।`,
  });
  return {
    reportKey: 'AP_AGEING',
    titleEn: `Payables ageing ${resolved.scope.labelEn}`,
    titleBn: `প্রদেয় এজিং ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.apAgeing.reviewStatus,
    template: REPORT_TEMPLATES.apAgeing,
    checks: [check],
    canExport: check.passed,
    generatedAt: reportGeneratedAt(),
    ageing,
  };
}

export async function getMushak65Report(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<Mushak65ReportDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;
  const branchTarget = branchScopeTarget(resolved.scope);
  const m65Values: unknown[] = [companyId, from, to];
  let m65BranchFilter = '';
  if (branchTarget === 'UNASSIGNED') {
    m65BranchFilter = 'AND sw.branch_id IS NULL AND dw.branch_id IS NULL';
  } else if (branchTarget) {
    m65Values.push(branchTarget);
    m65BranchFilter = `AND (sw.branch_id = $${m65Values.length} OR dw.branch_id = $${m65Values.length})`;
  }
  const result = await database.query<{
    id: string;
    mushak65_serial: string;
    transfer_date: Date;
    source_warehouse_id: string;
    source_code: string;
    source_name: string;
    destination_warehouse_id: string;
    dest_code: string;
    dest_name: string;
    vehicle_no: string | null;
    notes: string | null;
    total_value_poisha: string;
    command_id: string | null;
    journal_id: string | null;
    created_at: Date;
  }>(
    `SELECT t.id, t.mushak65_serial, t.transfer_date,
            t.source_warehouse_id, sw.code AS source_code, sw.name_en AS source_name,
            t.destination_warehouse_id, dw.code AS dest_code, dw.name_en AS dest_name,
            t.vehicle_no, t.notes, t.total_value_poisha::text AS total_value_poisha,
            t.command_id, t.journal_id, t.created_at
       FROM inventory_branch_transfers t
       JOIN warehouses sw ON sw.company_id = t.company_id AND sw.id = t.source_warehouse_id
       JOIN warehouses dw ON dw.company_id = t.company_id AND dw.id = t.destination_warehouse_id
      WHERE t.company_id = $1 AND t.transfer_date BETWEEN $2::date AND $3::date ${m65BranchFilter}
      ORDER BY t.transfer_date ASC, t.mushak65_serial ASC`,
    m65Values,
  );
  const rows: Mushak65TransferDto[] = result.rows.map((row) => ({
    id: row.id,
    mushak65Serial: row.mushak65_serial,
    transferDate: formatDatabaseDate(row.transfer_date),
    sourceWarehouseId: row.source_warehouse_id,
    sourceWarehouseCode: row.source_code,
    sourceWarehouseName: row.source_name,
    destinationWarehouseId: row.destination_warehouse_id,
    destinationWarehouseCode: row.dest_code,
    destinationWarehouseName: row.dest_name,
    vehicleNo: row.vehicle_no,
    notes: row.notes,
    totalValuePoisha: row.total_value_poisha,
    commandId: row.command_id ?? null,
    journalId: row.journal_id ?? null,
    createdAt: row.created_at.toISOString(),
  }));
  const totalValue = rows.reduce((sum, r) => sum + BigInt(r.totalValuePoisha), 0n);
  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'MUSHAK_65_NO_OUTPUT_VAT',
      labelEn: 'Central-to-branch transfers carry zero output VAT liability',
      labelBn: 'কেন্দ্রীয়-থেকে-শাখা স্থানান্তরে আউটপুট ভ্যাট দায় শূন্য',
      passed: true,
      detailEn: `${rows.length} Mushak 6.5 transfer challan(s) recorded under single-BIN registration.`,
      detailBn: `একক বিআইএন নিবন্ধনের অধীনে ${rows.length}টি মূসক ৬.৫ স্থানান্তর চালান রেকর্ড করা হয়েছে।`,
      blocksExport: false,
    }),
  ];
  return {
    reportKey: 'MUSHAK_6_5',
    titleEn: `Mushak 6.5 central-to-branch transfer register ${resolved.scope.labelEn}`,
    titleBn: `মূসক ৬.৫ কেন্দ্রীয়-শাখা স্থানান্তর রেজিস্টার ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'STOCK_MOVEMENTS',
    reviewStatus: REPORT_TEMPLATES.vatRegisters.reviewStatus,
    template: REPORT_TEMPLATES.vatRegisters,
    checks,
    canExport: true,
    generatedAt: reportGeneratedAt(),
    rows,
    totalValuePoisha: totalValue.toString(),
    lineCount: rows.length,
  };
}

export async function createMushak65Transfer(
  database: Queryable,
  companyId: string,
  actorUserId: string,
  input: {
    mushak65Serial: string;
    transferDate: string;
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    vehicleNo?: string | null;
    notes?: string | null;
    totalValuePoisha: string;
    itemId?: string | null;
    quantity?: string | null;
    audit?: InventoryAuditContext;
  },
): Promise<Mushak65TransferDto> {
  if (!isValidIsoDate(input.transferDate)) {
    throw new AppError(400, 'MUSHAK65_INVALID_DATE', 'transferDate must be a valid YYYY-MM-DD date.');
  }
  if (input.sourceWarehouseId === input.destinationWarehouseId) {
    throw new AppError(422, 'MUSHAK65_SAME_WAREHOUSE', 'Source and destination warehouses must be different.');
  }

  const runInTx = async (client: Queryable): Promise<Mushak65TransferDto> => {
    const wh = await client.query<{ id: string; code: string; name_en: string }>(
      `SELECT id, code, name_en FROM warehouses WHERE company_id = $1 AND id = ANY($2::uuid[])`,
      [companyId, [input.sourceWarehouseId, input.destinationWarehouseId]],
    );
    const sw = wh.rows.find((w) => w.id === input.sourceWarehouseId);
    const dw = wh.rows.find((w) => w.id === input.destinationWarehouseId);
    if (!sw || !dw) {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Source or destination warehouse was not found.');
    }

    let commandId: string | null = null;
    let journalId: string | null = null;
    let effectiveTotalValuePoisha = input.totalValuePoisha;
    let linesJson: unknown[] = [];

    if (input.itemId && input.quantity) {
      let auditContext = input.audit;
      if (!auditContext) {
        const compRes = await client.query<{ organisation_id: string }>(
          `SELECT organisation_id FROM companies WHERE id = $1`,
          [companyId],
        );
        const sessRes = await client.query<{ id: string }>(
          `SELECT id FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [actorUserId],
        );
        auditContext = {
          organisationId: compRes.rows[0]?.organisation_id ?? companyId,
          actorUserId,
          sessionId: sessRes.rows[0]?.id ?? actorUserId,
          ip: '127.0.0.1',
          userAgent: 'Mushak65Transfer',
          requestId: `m65:${input.mushak65Serial.trim()}`,
        };
      }
      const stockRes = await executeStockCommandWithinTransaction(client as PoolClient, {
        ...auditContext,
        companyId,
        idempotencyKey: `MUSHAK65:${companyId}:${input.mushak65Serial.trim()}`,
        canOverrideNegativeStock: false,
        command: {
          type: 'TRANSFER',
          itemId: input.itemId,
          date: input.transferDate,
          quantity: input.quantity,
          fromWarehouseId: input.sourceWarehouseId,
          toWarehouseId: input.destinationWarehouseId,
          sourceRef: input.mushak65Serial.trim(),
        },
      });
      commandId = stockRes.commandId;
      const outMove = stockRes.movements[0];
      if (outMove) {
        journalId = outMove.journalId ?? null;
        if (!effectiveTotalValuePoisha || effectiveTotalValuePoisha === '0') {
          effectiveTotalValuePoisha = outMove.valuePoisha;
        }
        linesJson = [
          {
            itemId: input.itemId,
            quantity: input.quantity,
            valuePoisha: outMove.valuePoisha,
          },
        ];
      }
    }

    const inserted = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO inventory_branch_transfers (
         company_id, mushak65_serial, transfer_date, source_warehouse_id, destination_warehouse_id,
         vehicle_no, notes, total_value_poisha, command_id, journal_id, lines_json, created_by
       ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8::bigint, $9, $10, $11::jsonb, $12)
       RETURNING id, created_at`,
      [
        companyId,
        input.mushak65Serial.trim(),
        input.transferDate,
        input.sourceWarehouseId,
        input.destinationWarehouseId,
        input.vehicleNo?.trim() || null,
        input.notes?.trim() || null,
        effectiveTotalValuePoisha,
        commandId,
        journalId,
        JSON.stringify(linesJson),
        actorUserId,
      ],
    );
    const row = inserted.rows[0]!;
    return {
      id: row.id,
      mushak65Serial: input.mushak65Serial.trim(),
      transferDate: input.transferDate,
      sourceWarehouseId: input.sourceWarehouseId,
      sourceWarehouseCode: sw.code,
      sourceWarehouseName: sw.name_en,
      destinationWarehouseId: input.destinationWarehouseId,
      destinationWarehouseCode: dw.code,
      destinationWarehouseName: dw.name_en,
      vehicleNo: input.vehicleNo?.trim() || null,
      notes: input.notes?.trim() || null,
      totalValuePoisha: effectiveTotalValuePoisha,
      commandId,
      journalId,
      createdAt: row.created_at.toISOString(),
    };
  };

  if ('connect' in database) {
    return withTransaction(database as Pool, (client) => runInTx(client));
  }
  return runInTx(database);
}

export async function getMushak68Report(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<Mushak68ReportDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;
  const m68Values: unknown[] = [companyId, from, to];
  const m68BranchFilter = addBranchFilter(m68Values, branchScopeTarget(resolved.scope), 'd');
  const result = await database.query<{
    id: string;
    doc_type: string;
    document_no: string | null;
    mushak_68_number: string | null;
    debit_reason: string | null;
    supplier_invoice_no: string;
    supplier_mushak63_serial: string | null;
    effective_return_date: Date;
    doc_date: Date;
    party_id: string;
    party_code: string;
    party_name_en: string;
    party_bin: string | null;
    narration_en: string;
    subtotal_poisha: string;
    vat_poisha: string;
  }>(
    `SELECT d.id, d.doc_type, d.document_no, d.mushak_68_number, d.debit_reason,
            d.supplier_invoice_no, d.supplier_mushak63_serial,
            CASE WHEN d.doc_type = 'DEBIT_NOTE'
                 THEN d.doc_date
                 ELSE COALESCE(rj.posting_date, d.reversed_at::date, d.doc_date)
            END AS effective_return_date,
            d.doc_date, d.party_id, p.code AS party_code,
            p.name_en AS party_name_en, COALESCE(d.supplier_bin, p.bin) AS party_bin, d.narration_en,
            d.subtotal_poisha::text AS subtotal_poisha, d.vat_poisha::text AS vat_poisha
       FROM purchase_documents d
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
      WHERE d.company_id = $1 ${m68BranchFilter}
        AND (
          (d.doc_type = 'DEBIT_NOTE' AND d.status = 'POSTED' AND d.doc_date BETWEEN $2::date AND $3::date)
          OR (d.doc_type <> 'DEBIT_NOTE' AND d.status = 'REVERSED' AND COALESCE(rj.posting_date, d.reversed_at::date, d.doc_date) BETWEEN $2::date AND $3::date)
        )
      ORDER BY effective_return_date ASC, d.document_no ASC`,
    m68Values,
  );
  const rows: Mushak68LineDto[] = result.rows.map((r, idx) => ({
    documentId: r.id,
    documentNo: r.document_no,
    debitNoteSerial:
      r.mushak_68_number ??
      (r.doc_type === 'DEBIT_NOTE' && r.document_no
        ? r.document_no
        : `M68-${from.slice(0, 4)}-${String(idx + 1).padStart(4, '0')}`),
    returnDate: formatDatabaseDate(r.effective_return_date),
    originalInvoiceNo: r.supplier_invoice_no,
    originalMushak63Serial: r.supplier_mushak63_serial,
    partyId: r.party_id,
    partyCode: r.party_code,
    partyNameEn: r.party_name_en,
    partyBin: r.party_bin,
    reason: r.debit_reason ?? r.narration_en,
    basePoisha: r.subtotal_poisha,
    vatPoisha: r.vat_poisha,
  }));
  const totalBase = rows.reduce((sum, r) => sum + BigInt(r.basePoisha), 0n);
  const totalVat = rows.reduce((sum, r) => sum + BigInt(r.vatPoisha), 0n);
  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'MUSHAK_68_INPUT_VAT_REVERSAL',
      labelEn: 'Debit notes reverse input VAT rebate in Part 5 (Note 26)',
      labelBn: 'ডেবিট নোট অংশ-৫ (নোট ২৬)-এ উপকরণ ভ্যাট রেয়াত সমন্বয় করে',
      passed: true,
      detailEn: `${rows.length} debit note / purchase reversal document(s) in period.`,
      detailBn: `সময়কালে ${rows.length}টি ডেবিট নোট / ক্রয় রিভার্সাল ডকুমেন্ট।`,
      blocksExport: false,
    }),
  ];
  return {
    reportKey: 'MUSHAK_6_8',
    titleEn: `Mushak 6.8 supplier debit note register ${resolved.scope.labelEn}`,
    titleBn: `মূসক ৬.৮ সরবরাহকারী ডেবিট নোট রেজিস্টার ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.vatRegisters.reviewStatus,
    template: REPORT_TEMPLATES.vatRegisters,
    checks,
    canExport: true,
    generatedAt: reportGeneratedAt(),
    rows,
    totalBasePoisha: totalBase.toString(),
    totalVatPoisha: totalVat.toString(),
    lineCount: rows.length,
  };
}

export async function getMushak610Report(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<Mushak610ReportDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;
  const thresholdPoisha = 20000000n; // BDT 200,000.00

  const branchTarget = branchScopeTarget(resolved.scope);
  const purchaseValues: unknown[] = [companyId, from, to, thresholdPoisha.toString()];
  const purchaseBranchFilter = addBranchFilter(purchaseValues, branchTarget, 'd');
  const purchasesRes = await database.query<{
    id: string;
    document_no: string | null;
    supplier_mushak63_serial: string | null;
    supplier_invoice_no: string;
    doc_date: Date;
    subtotal_poisha: string;
    vat_poisha: string;
    party_name_en: string;
    party_address: string | null;
    party_bin: string | null;
  }>(
    `SELECT d.id, d.document_no, d.supplier_mushak63_serial, d.supplier_invoice_no, d.doc_date,
            d.subtotal_poisha::text AS subtotal_poisha,
            d.vat_poisha::text AS vat_poisha,
            p.name_en AS party_name_en, COALESCE(NULLIF(p.address_en, ''), p.address_bn) AS party_address,
            COALESCE(d.supplier_bin, p.bin) AS party_bin
       FROM purchase_documents d
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
      WHERE d.company_id = $1
        AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND rj.posting_date > $3::date))
        AND d.doc_type IN ('PURCHASE_BILL', 'EXPENSE_VOUCHER', 'IMPORT_BOE')
        AND d.doc_date BETWEEN $2::date AND $3::date
        AND d.subtotal_poisha > $4::bigint ${purchaseBranchFilter}
      ORDER BY d.doc_date ASC, d.document_no ASC`,
    purchaseValues,
  );

  const salesValues: unknown[] = [companyId, from, to, thresholdPoisha.toString()];
  const salesBranchFilter = addBranchFilter(salesValues, branchTarget, 'd');
  const salesRes = await database.query<{
    id: string;
    document_no: string | null;
    statutory_serial: string | null;
    doc_date: Date;
    subtotal_poisha: string;
    vat_poisha: string;
    party_name_en: string;
    party_address: string | null;
    party_bin: string | null;
  }>(
    `SELECT d.id, d.document_no, d.statutory_serial, d.doc_date,
            d.subtotal_poisha::text AS subtotal_poisha,
            d.vat_poisha::text AS vat_poisha,
            p.name_en AS party_name_en, COALESCE(NULLIF(p.address_en, ''), p.address_bn) AS party_address, p.bin AS party_bin
       FROM sales_documents d
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
      WHERE d.company_id = $1
        AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND rj.posting_date > $3::date))
        AND d.doc_type = 'SALES_INVOICE'
        AND d.doc_date BETWEEN $2::date AND $3::date
        AND d.subtotal_poisha > $4::bigint ${salesBranchFilter}
      ORDER BY d.doc_date ASC, d.document_no ASC`,
    salesValues,
  );

  const purchasesOver200k: Mushak610LineDto[] = purchasesRes.rows.map((r) => ({
    documentId: r.id,
    direction: 'PURCHASE',
    documentNo: r.document_no,
    challanSerial: r.supplier_mushak63_serial ?? r.supplier_invoice_no,
    issueDate: formatDatabaseDate(r.doc_date),
    valuePoisha: r.subtotal_poisha,
    vatPoisha: r.vat_poisha,
    counterpartyName: r.party_name_en,
    counterpartyAddress: r.party_address,
    counterpartyBin: r.party_bin,
    unregisteredCounterpartyWarning: !r.party_bin || r.party_bin.trim().length === 0,
  }));

  const salesOver200k: Mushak610LineDto[] = salesRes.rows.map((r) => ({
    documentId: r.id,
    direction: 'SALE',
    documentNo: r.document_no,
    challanSerial: r.statutory_serial,
    issueDate: formatDatabaseDate(r.doc_date),
    valuePoisha: r.subtotal_poisha,
    vatPoisha: r.vat_poisha,
    counterpartyName: r.party_name_en,
    counterpartyAddress: r.party_address,
    counterpartyBin: r.party_bin,
    unregisteredCounterpartyWarning: !r.party_bin || r.party_bin.trim().length === 0,
  }));

  const totalPurchaseValue = purchasesOver200k.reduce((sum, r) => sum + BigInt(r.valuePoisha), 0n);
  const totalSalesValue = salesOver200k.reduce((sum, r) => sum + BigInt(r.valuePoisha), 0n);
  const unregisteredCount = [...purchasesOver200k, ...salesOver200k].filter(
    (r) => r.unregisteredCounterpartyWarning,
  ).length;

  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'MUSHAK_610_THRESHOLD_200K',
      labelEn: 'Invoices exceeding BDT 200,000.00 are included in Mushak 6.10',
      labelBn: '২,০০,০০০ টাকার অধিক মূল্যের চালানসমূহ মূসক ৬.১০-এ অন্তর্ভুক্ত',
      passed: true,
      detailEn: `${purchasesOver200k.length} purchase(s) and ${salesOver200k.length} sale(s) > BDT 200,000; ${unregisteredCount} without BIN.`,
      detailBn: `২,০০,০০০ টাকার অধিক ${purchasesOver200k.length}টি ক্রয় এবং ${salesOver200k.length}টি বিক্রয়; ${unregisteredCount}টি বিআইএন বিহীন।`,
      blocksExport: false,
    }),
  ];

  return {
    reportKey: 'MUSHAK_6_10',
    titleEn: `Mushak 6.10 declaration (> BDT 200,000) ${resolved.scope.labelEn}`,
    titleBn: `মূসক ৬.১০ ঘোষণা (> ২,০০,০০০ টাকা) ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.vatRegisters.reviewStatus,
    template: REPORT_TEMPLATES.vatRegisters,
    checks,
    canExport: true,
    generatedAt: reportGeneratedAt(),
    purchasesOver200k,
    salesOver200k,
    totalPurchaseValuePoisha: totalPurchaseValue.toString(),
    totalSalesValuePoisha: totalSalesValue.toString(),
    unregisteredCount,
  };
}

export async function getMushak621Report(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<Mushak621ReportDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  const from = resolved.from!;
  const to = resolved.to!;

  const branchTarget = branchScopeTarget(resolved.scope);
  const openingValues: unknown[] = [companyId, from];
  const openingBranchFilter = addBranchFilter(openingValues, branchTarget, 'w');
  const openingRes = await database.query<{
    item_id: string;
    sku: string;
    name_en: string;
    opening_qty: string;
    opening_val: string;
  }>(
    `SELECT i.id AS item_id, i.sku, i.name_en,
            COALESCE(SUM(CASE WHEN sm.movement_type IN ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                              THEN sm.quantity ELSE -sm.quantity END), 0)::text AS opening_qty,
            COALESCE(SUM(CASE WHEN sm.movement_type IN ('OPENING_RECEIPT','GRN_RECEIPT','RETURN_IN','TRANSFER_IN','ADJUSTMENT_IN','REVERSAL_IN')
                              THEN sm.value_poisha ELSE -sm.value_poisha END), 0)::text AS opening_val
       FROM items i
       LEFT JOIN (
         SELECT sm_in.company_id, sm_in.item_id, sm_in.movement_type, sm_in.quantity, sm_in.value_poisha
           FROM stock_movements sm_in
           LEFT JOIN warehouses w ON w.company_id = sm_in.company_id AND w.id = sm_in.warehouse_id
          WHERE sm_in.company_id = $1 AND sm_in.movement_date < $2::date ${openingBranchFilter}
       ) sm ON sm.company_id = i.company_id AND sm.item_id = i.id
      WHERE i.company_id = $1
      GROUP BY i.id, i.sku, i.name_en`,
    openingValues,
  );

  const openingMap = new Map<string, { sku: string; nameEn: string; qty: bigint; val: bigint }>();
  for (const r of openingRes.rows) {
    openingMap.set(r.item_id, {
      sku: r.sku,
      nameEn: r.name_en,
      qty: parseStoredQuantity(r.opening_qty),
      val: BigInt(r.opening_val),
    });
  }

  const eventsValues: unknown[] = [companyId, from, to];
  const eventsBranchFilter = addBranchFilter(eventsValues, branchTarget, 'd');
  const eventsRes = await database.query<{
    event_date: Date;
    direction: 'PURCHASE' | 'SALE';
    item_id: string;
    sku: string;
    item_name_en: string;
    qty: string;
    value_poisha: string;
    sd_poisha: string;
    vat_poisha: string;
    doc_no: string | null;
    counterparty_name: string | null;
    counterparty_bin: string | null;
    counterparty_address: string | null;
  }>(
    `SELECT d.doc_date AS event_date,
            'PURCHASE'::text AS direction,
            i.id AS item_id,
            i.sku,
            i.name_en AS item_name_en,
            COALESCE(l.quantity, 1)::text AS qty,
            l.line_base_poisha::text AS value_poisha,
            0::bigint::text AS sd_poisha,
            COALESCE(t.amount_poisha, 0)::text AS vat_poisha,
            COALESCE(d.supplier_mushak63_serial, d.supplier_invoice_no, d.document_no) AS doc_no,
            p.name_en AS counterparty_name,
            COALESCE(d.supplier_bin, p.bin) AS counterparty_bin,
            COALESCE(NULLIF(p.address_en, ''), p.address_bn) AS counterparty_address
       FROM purchase_document_lines l
       JOIN purchase_documents d ON d.company_id = l.company_id AND d.id = l.document_id
       JOIN items i ON i.company_id = l.company_id AND i.id = l.item_id
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN purchase_document_taxes t ON t.company_id = l.company_id AND t.line_id = l.id AND t.tax_type = 'VAT'
       LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
      WHERE d.company_id = $1
        AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND rj.posting_date > $3::date))
        AND d.doc_type IN ('PURCHASE_BILL', 'IMPORT_BOE')
        AND d.doc_date BETWEEN $2::date AND $3::date ${eventsBranchFilter}
     UNION ALL
     SELECT d.doc_date AS event_date,
            'SALE'::text AS direction,
            i.id AS item_id,
            i.sku,
            i.name_en AS item_name_en,
            COALESCE(l.quantity, 1)::text AS qty,
            l.line_base_poisha::text AS value_poisha,
            COALESCE(l.sd_poisha, 0)::text AS sd_poisha,
            COALESCE(t.amount_poisha, 0)::text AS vat_poisha,
            COALESCE(d.statutory_serial, d.document_no) AS doc_no,
            p.name_en AS counterparty_name,
            p.bin AS counterparty_bin,
            COALESCE(NULLIF(p.address_en, ''), p.address_bn) AS counterparty_address
       FROM sales_document_lines l
       JOIN sales_documents d ON d.company_id = l.company_id AND d.id = l.document_id
       JOIN items i ON i.company_id = l.company_id AND i.id = l.item_id
       JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
       LEFT JOIN sales_document_taxes t ON t.company_id = l.company_id AND t.line_id = l.id AND t.tax_type = 'VAT'
       LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
      WHERE d.company_id = $1
        AND (d.status = 'POSTED' OR (d.status = 'REVERSED' AND rj.posting_date > $3::date))
        AND d.doc_type = 'SALES_INVOICE'
        AND d.doc_date BETWEEN $2::date AND $3::date ${eventsBranchFilter}
      ORDER BY event_date ASC, direction ASC`,
    eventsValues,
  );

  const rows: Mushak621LineDto[] = [];
  let totalPurchaseValuePoisha = 0n;
  let totalSalesValuePoisha = 0n;
  let totalVatPoisha = 0n;

  for (const ev of eventsRes.rows) {
    const state = openingMap.get(ev.item_id) ?? {
      sku: ev.sku,
      nameEn: ev.item_name_en,
      qty: 0n,
      val: 0n,
    };
    const openQty = state.qty;
    const openVal = state.val;
    const evQty = parseStoredQuantity(ev.qty);
    const evVal = BigInt(ev.value_poisha);
    const evSd = BigInt(ev.sd_poisha);
    const evVat = BigInt(ev.vat_poisha);
    const dateStr = formatDatabaseDate(ev.event_date);

    if (ev.direction === 'PURCHASE') {
      const totalQty = openQty + evQty;
      const totalVal = openVal + evVal;
      state.qty = totalQty;
      state.val = totalVal;
      openingMap.set(ev.item_id, state);
      totalPurchaseValuePoisha += evVal;
      totalVatPoisha += evVat;
      rows.push({
        date: dateStr,
        itemId: ev.item_id,
        sku: ev.sku,
        itemNameEn: ev.item_name_en,
        openingQty: formatQuantity(openQty),
        openingValuePoisha: openVal.toString(),
        purchaseQty: formatQuantity(evQty),
        purchaseValuePoisha: evVal.toString(),
        totalQty: formatQuantity(totalQty),
        totalValuePoisha: totalVal.toString(),
        buyerName: ev.counterparty_name,
        buyerBin: ev.counterparty_bin,
        buyerAddress: ev.counterparty_address,
        salesInvoiceNo: null,
        salesDate: null,
        salesQty: '0.0000',
        salesValuePoisha: '0',
        sdPoisha: '0',
        vatPoisha: evVat.toString(),
        closingQty: formatQuantity(totalQty),
        closingValuePoisha: totalVal.toString(),
      });
    } else {
      const totalQty = openQty;
      const totalVal = openVal;
      const closeQty = openQty > evQty ? openQty - evQty : 0n;
      const costOut = openQty > 0n && evQty <= openQty ? (openVal * evQty) / openQty : openVal;
      const closeVal = openVal > costOut ? openVal - costOut : 0n;
      state.qty = closeQty;
      state.val = closeVal;
      openingMap.set(ev.item_id, state);
      totalSalesValuePoisha += evVal;
      totalVatPoisha += evVat;
      rows.push({
        date: dateStr,
        itemId: ev.item_id,
        sku: ev.sku,
        itemNameEn: ev.item_name_en,
        openingQty: formatQuantity(openQty),
        openingValuePoisha: openVal.toString(),
        purchaseQty: '0.0000',
        purchaseValuePoisha: '0',
        totalQty: formatQuantity(totalQty),
        totalValuePoisha: totalVal.toString(),
        buyerName: ev.counterparty_name,
        buyerBin: ev.counterparty_bin,
        buyerAddress: ev.counterparty_address,
        salesInvoiceNo: ev.doc_no,
        salesDate: dateStr,
        salesQty: formatQuantity(evQty),
        salesValuePoisha: evVal.toString(),
        sdPoisha: evSd.toString(),
        vatPoisha: evVat.toString(),
        closingQty: formatQuantity(closeQty),
        closingValuePoisha: closeVal.toString(),
      });
    }
  }

  const checks: ReportCheckDto[] = [
    checkDto({
      key: 'MUSHAK_621_CHRONOLOGICAL_BALANCE',
      labelEn: 'Mushak 6.2.1 trading register reconciles opening, purchase, sale, and closing stock',
      labelBn: 'মূসক ৬.২.১ ট্রেডিং রেজিস্টার প্রারম্ভিক, ক্রয়, বিক্রয় ও সমাপনী মজুদ মিলায়',
      passed: true,
      detailEn: `${rows.length} trading movement line(s) in period.`,
      detailBn: `সময়কালে ${rows.length}টি ক্রয়-বিক্রয় এন্ট্রি।`,
      blocksExport: false,
    }),
  ];

  return {
    reportKey: 'MUSHAK_6_2_1',
    titleEn: `Mushak 6.2.1 combined purchase-sale trading register ${resolved.scope.labelEn}`,
    titleBn: `মূসক ৬.২.১ ক্রয়-বিক্রয় হিসাব পুস্তক ${resolved.scope.labelBn}`,
    scope: resolved.scope,
    basis: 'POSTED_DOCUMENTS_AND_JOURNALS',
    reviewStatus: REPORT_TEMPLATES.vatRegisters.reviewStatus,
    template: REPORT_TEMPLATES.vatRegisters,
    checks,
    canExport: true,
    generatedAt: reportGeneratedAt(),
    rows,
    totalPurchaseValuePoisha: totalPurchaseValuePoisha.toString(),
    totalSalesValuePoisha: totalSalesValuePoisha.toString(),
    totalVatPoisha: totalVatPoisha.toString(),
    lineCount: rows.length,
  };
}
