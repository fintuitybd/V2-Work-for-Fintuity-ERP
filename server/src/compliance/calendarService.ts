// Bangladesh Statutory Compliance Calendar Engine & Holiday-Aware Deadline Advancement.
//
// Governed by:
// - Ordinance No. 38 of 2026 Section 64 (15-day VAT Mushak 9.1 filing rule)
// - Income Tax Act 2023 Section 177 (Monthly TDS Withholding Statement)
// - Income Tax Act 2023 Section 154 (Quarterly Advance Income Tax - AIT)
// - Companies Act 1994 / RJSC Section 36 (Annual Return of Shareholders & Financials)
//
// Core Mathematical Invariant:
// 1 BDT = 100 poisha (bigint). Zero IEEE-754 floats.
// Bangladesh Weekend: Friday (day === 5) and Saturday (day === 6).

import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { lockPeriodThroughClosePolicy } from '../close/closeService.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
import { withTransaction } from '../db/transaction.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

async function runWithTransaction<T>(database: Queryable, fn: (client: Queryable) => Promise<T>): Promise<T> {
  if ('connect' in database && typeof (database as Pool).connect === 'function') {
    return withTransaction(database as Pool, (client) => fn(client));
  }
  return fn(database);
}

export type StatutoryBody = 'NBR_VAT' | 'NBR_TAX' | 'RJSC' | 'MOLE';
export type ComplianceCategory =
  'VAT_91' | 'VDS_DEPOSIT' | 'TDS_MONTHLY' | 'TDS_177' | 'AIT_Q' | 'ANNUAL_TAX' | 'RJSC_ANNUAL';
export type ComplianceStatus = 'PENDING' | 'PREPARED' | 'FILED' | 'OVERDUE';

export interface ComplianceLiabilityWindowDto {
  from: string;
  to: string;
  basis: 'PERIOD_NET' | 'QUARTER_NET' | 'FISCAL_YEAR_NET' | 'FILED_SNAPSHOT';
  accruedPoisha: string;
  depositedPoisha: string;
  netPoisha: string;
  accountCodes: string[];
  frozenAtFiling: boolean;
}

export interface ComplianceCalendarEventDto {
  id: string;
  companyId: string;
  branchId: string | null;
  periodId: string | null;
  fiscalYearId: string;
  titleEn: string;
  titleBn: string;
  statutoryBody: StatutoryBody;
  category: ComplianceCategory;
  statutoryDeadline: string; // YYYY-MM-DD
  adjustedDeadline: string; // YYYY-MM-DD
  estimatedLiabilityPoisha: string;
  liabilityWindow?: ComplianceLiabilityWindowDto;
  status: ComplianceStatus;
  autoLockPeriodOnExpiry: boolean;
  filedAt: string | null;
  filingReference: string | null;
  challanId: string | null;
  assignedUserId: string | null;
  notes: string | null;
  isShifted: boolean;
  shiftDays: number;
  daysRemaining: number;
  shiftCallout: string | null; // e.g. "Statutory: 15 Nov (Fri) → Adjusted: 17 Nov (Sun)"
  periodLabel?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GazettedHolidayDto {
  id: string;
  companyId: string | null;
  holidayDate: string; // YYYY-MM-DD
  nameEn: string;
  nameBn: string;
  holidayType: string;
  isConfirmed: boolean;
}

export interface ComplianceSummaryDto {
  nextDeadline: ComplianceCalendarEventDto | null;
  totalWithheldPendingDepositPoisha: string;
  holidayShiftedCount: number;
  filedOnTimeRate: number; // 0 to 100
  counts: {
    total: number;
    pending: number;
    prepared: number;
    filed: number;
    overdue: number;
  };
}

export interface FilingPeriodLockOutcome {
  requested: boolean;
  locked: boolean;
  periodId: string | null;
  closeRunId?: string | null;
  reasonCode?: string | null;
  message?: string | null;
}

export interface FilingRecordInput {
  filingReference: string;
  notes?: string | null;
  lockPeriod?: boolean;
  closeRunId?: string | null;
  canApproveClose?: boolean;
  actorUserId?: string | null;
  organisationId?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

const WEEKDAY_NAMES_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * Parse an ISO date string (YYYY-MM-DD) into a UTC Date object.
 */
export function parseIsoDate(iso: string): Date {
  const parts = iso.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Format a Date object into YYYY-MM-DD in UTC.
 */
export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Check if a date falls on the Bangladesh statutory weekend:
 * Friday (UTC day 5) and Saturday (UTC day 6).
 */
export function isBangladeshWeekend(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 5 || day === 6;
}

/**
 * Advance statutory due date D_0:
 * While UTC_Day(D) in {5, 6} or D in GazettedHolidays:
 *   D <- D + 1 day
 */
export function advanceDeadline(
  statutoryDate: string,
  holidays: Set<string>,
): { adjustedDate: string; shiftDays: number; shiftCallout: string | null } {
  const current = parseIsoDate(statutoryDate);
  let shiftDays = 0;

  while (isBangladeshWeekend(current) || holidays.has(toIsoDate(current))) {
    current.setUTCDate(current.getUTCDate() + 1);
    shiftDays++;
  }

  const adjustedDate = toIsoDate(current);

  let shiftCallout: string | null = null;
  if (shiftDays > 0) {
    const origDate = parseIsoDate(statutoryDate);
    const origDay = origDate.getUTCDate();
    const origMonth = MONTH_NAMES_EN[origDate.getUTCMonth()];
    const origWk = WEEKDAY_NAMES_EN[origDate.getUTCDay()];

    const adjDay = current.getUTCDate();
    const adjMonth = MONTH_NAMES_EN[current.getUTCMonth()];
    const adjWk = WEEKDAY_NAMES_EN[current.getUTCDay()];

    shiftCallout = `Statutory: ${origDay} ${origMonth} (${origWk}) → Adjusted: ${adjDay} ${adjMonth} (${adjWk})`;
  }

  return { adjustedDate, shiftDays, shiftCallout };
}

/**
 * Compute the day difference between today and a target date in UTC.
 */
export function daysFromToday(targetIso: string, todayIso?: string): number {
  const today = todayIso ? parseIsoDate(todayIso) : parseIsoDate(new Date().toISOString().slice(0, 10));
  const target = parseIsoDate(targetIso);
  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Load all active gazetted holidays for a company (company-specific + national).
 */
export async function getGazettedHolidays(database: Queryable, companyId?: string | null): Promise<Set<string>> {
  const result = await database.query<{ holiday_date: string }>(
    `SELECT holiday_date::text AS holiday_date
       FROM bd_gazetted_holidays
      WHERE (company_id IS NULL OR company_id = $1)
        AND is_confirmed = true
      ORDER BY holiday_date ASC`,
    [companyId ?? null],
  );

  const holidaySet = new Set<string>();
  for (const row of result.rows) {
    holidaySet.add(row.holiday_date.slice(0, 10));
  }
  return holidaySet;
}

/**
 * Compute live estimatedLiabilityPoisha for each obligation directly from the GL:
 * - VAT_91: 2120 (Output VAT) - 1140 (Input Rebate) + 2130 (Withholding VAT)
 * - TDS_MONTHLY: 2140 (Vendor TDS) + 2141 (Salary TDS)
 * - VDS_DEPOSIT: 2130 (Withholding VAT)
 * - AIT_Q: 1/4 of Corporate/Income Tax Provision liabilities (excluding VAT/TDS/Payroll/Accruals)
 */
export async function computeLiveLiabilities(
  database: Queryable,
  companyId: string,
): Promise<{
  vat91: bigint;
  tdsMonthly: bigint;
  vdsDeposit: bigint;
  aitQuarterly: bigint;
  totalWithheldPending: bigint;
}> {
  const result = await database.query<{
    code: string;
    total_debit: string;
    total_credit: string;
  }>(
    `SELECT a.code,
            COALESCE(SUM(l.debit_poisha), 0)::text AS total_debit,
            COALESCE(SUM(l.credit_poisha), 0)::text AS total_credit
       FROM accounts a
       JOIN journal_lines l ON l.company_id = a.company_id AND l.account_id = a.id
       JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
      WHERE a.company_id = $1
        AND j.status IN ('POSTED', 'REVERSED')
        AND (
          a.code IN ('1140', '2120', '2130', '2140', '2141')
          OR (
            a.account_type = 'LIABILITY'
            AND a.code NOT IN ('2120', '2130', '2140', '2141', '2150', '2160', '2170')
            AND (
              a.name_en ILIKE '%corporate tax%'
              OR a.name_en ILIKE '%income tax%'
              OR a.name_en ILIKE '%tax provision%'
            )
          )
        )
      GROUP BY a.code`,
    [companyId],
  );

  const balances = new Map<string, bigint>();
  let taxProvisionBalance = 0n;
  for (const row of result.rows) {
    const debit = BigInt(row.total_debit);
    const credit = BigInt(row.total_credit);
    if (row.code === '1140') {
      // Asset normal balance = Debit - Credit
      balances.set(row.code, debit - credit);
    } else {
      // Liability normal balance = Credit - Debit
      const bal = credit - debit;
      balances.set(row.code, bal);
      if (!['2120', '2130', '2140', '2141', '2150', '2160', '2170'].includes(row.code)) {
        taxProvisionBalance += bal;
      }
    }
  }

  const b1140 = balances.get('1140') ?? 0n;
  const b2120 = balances.get('2120') ?? 0n;
  const b2130 = balances.get('2130') ?? 0n;
  const b2140 = balances.get('2140') ?? 0n;
  const b2141 = balances.get('2141') ?? 0n;

  // VAT_91 = 2120 - 1140 + 2130
  const rawVat = b2120 - b1140 + b2130;
  const vat91 = rawVat > 0n ? rawVat : 0n;

  // TDS_MONTHLY = 2140 + 2141
  const rawTds = b2140 + b2141;
  const tdsMonthly = rawTds > 0n ? rawTds : 0n;

  // VDS_DEPOSIT = 2130
  const vdsDeposit = b2130 > 0n ? b2130 : 0n;

  // AIT_Q = 1/4 of Corporate/Income Tax Provision liabilities
  const aitQuarterly = taxProvisionBalance > 0n ? taxProvisionBalance / 4n : 0n;

  // Total Withheld Pending Deposit = VDS (2130) + Vendor TDS (2140) + Salary TDS (2141)
  const totalWithheldPending = (b2130 > 0n ? b2130 : 0n) + (b2140 > 0n ? b2140 : 0n) + (b2141 > 0n ? b2141 : 0n);

  return { vat91, tdsMonthly, vdsDeposit, aitQuarterly, totalWithheldPending };
}

interface CategoryLiabilityBreakdown {
  accrued: bigint;
  deposited: bigint;
  net: bigint;
  accountCodes: string[];
}

interface WindowLiabilitySummary {
  vat91: CategoryLiabilityBreakdown;
  vdsDeposit: CategoryLiabilityBreakdown;
  tdsMonthly: CategoryLiabilityBreakdown;
  tds177: CategoryLiabilityBreakdown;
  aitQuarterly: CategoryLiabilityBreakdown;
  none: CategoryLiabilityBreakdown;
}

interface PeriodWindowRow {
  id: string;
  fiscal_year_id: string;
  start_date: string;
  end_date: string;
}

function clampNonNeg(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function defaultAccountCodesForCategory(category: ComplianceCategory): string[] {
  switch (category) {
    case 'VAT_91':
      return ['2120', '1140', '2130'];
    case 'VDS_DEPOSIT':
      return ['2130'];
    case 'TDS_MONTHLY':
    case 'TDS_177':
      return ['2140', '2141'];
    case 'AIT_Q':
      return ['2180'];
    default:
      return [];
  }
}

async function computeWindowLiabilities(
  database: Queryable,
  companyId: string,
  window: { from: string; to: string },
): Promise<WindowLiabilitySummary> {
  const fromPeriod = window.from.slice(0, 7);
  const toPeriod = window.to.slice(0, 7);

  const [glResult, depResult] = await Promise.all([
    database.query<{
      code: string;
      total_debit: string;
      total_credit: string;
    }>(
      `SELECT a.code,
              COALESCE(SUM(l.debit_poisha), 0)::text AS total_debit,
              COALESCE(SUM(l.credit_poisha), 0)::text AS total_credit
         FROM accounts a
         JOIN journal_lines l ON l.company_id = a.company_id AND l.account_id = a.id
         JOIN journals j ON j.company_id = l.company_id AND j.id = l.journal_id
        WHERE a.company_id = $1
          AND j.status IN ('POSTED', 'REVERSED')
          AND j.posting_date BETWEEN $2::date AND $3::date
          AND NOT (
            j.source_module = 'TREASURY'
            AND EXISTS (
              SELECT 1
                FROM treasury_challans tc
                JOIN treasury_challan_items tci ON tci.company_id = tc.company_id AND tci.challan_id = tc.id
               WHERE tc.company_id = j.company_id
                 AND (tc.journal_id = j.id OR tc.reversal_journal_id = j.id)
            )
          )
          AND (
            a.code IN ('1140', '2120', '2130', '2140', '2141')
            OR (
              a.account_type = 'LIABILITY'
              AND a.code NOT IN ('2120', '2130', '2140', '2141', '2150', '2160', '2170')
              AND (
                a.name_en ILIKE '%corporate tax%'
                OR a.name_en ILIKE '%income tax%'
                OR a.name_en ILIKE '%tax provision%'
              )
            )
          )
        GROUP BY a.code`,
      [companyId, window.from, window.to],
    ),
    database.query<{
      tax_type: string;
      deposited_poisha: string;
    }>(
      `SELECT tci.tax_type,
              COALESCE(SUM(tci.amount_poisha), 0)::text AS deposited_poisha
         FROM treasury_challan_items tci
         JOIN treasury_challans tc ON tc.company_id = tci.company_id AND tc.id = tci.challan_id
         JOIN purchase_withholding_liabilities pwl ON pwl.company_id = tci.company_id AND pwl.id = tci.liability_id
        WHERE tci.company_id = $1
          AND tc.status = 'POSTED'
          AND pwl.tax_period BETWEEN $2 AND $3
        GROUP BY tci.tax_type`,
      [companyId, fromPeriod, toPeriod],
    ),
  ]);

  const balances = new Map<string, bigint>();
  let taxProvisionBalance = 0n;
  const taxProvisionCodes: string[] = [];
  for (const row of glResult.rows) {
    const debit = BigInt(row.total_debit);
    const credit = BigInt(row.total_credit);
    if (row.code === '1140') {
      balances.set(row.code, debit - credit);
    } else {
      const bal = credit - debit;
      balances.set(row.code, bal);
      if (!['2120', '2130', '2140', '2141', '2150', '2160', '2170'].includes(row.code)) {
        taxProvisionBalance += bal;
        taxProvisionCodes.push(row.code);
      }
    }
  }

  let depVds = 0n;
  let depTds = 0n;
  for (const row of depResult.rows) {
    if (row.tax_type === 'VDS') depVds = BigInt(row.deposited_poisha);
    if (row.tax_type === 'TDS') depTds = BigInt(row.deposited_poisha);
  }

  const b1140 = balances.get('1140') ?? 0n;
  const b2120 = balances.get('2120') ?? 0n;
  const b2130 = balances.get('2130') ?? 0n;
  const b2140 = balances.get('2140') ?? 0n;
  const b2141 = balances.get('2141') ?? 0n;

  const vatAccrued = clampNonNeg(b2120 - b1140 + b2130);
  const vdsAccrued = clampNonNeg(b2130);
  const tdsAccrued = clampNonNeg(b2140 + b2141);
  const aitAccrued = taxProvisionBalance > 0n ? taxProvisionBalance / 4n : 0n;

  return {
    vat91: {
      accrued: vatAccrued,
      deposited: depVds,
      net: clampNonNeg(vatAccrued - depVds),
      accountCodes: ['2120', '1140', '2130'],
    },
    vdsDeposit: {
      accrued: vdsAccrued,
      deposited: depVds,
      net: clampNonNeg(vdsAccrued - depVds),
      accountCodes: ['2130'],
    },
    tdsMonthly: {
      accrued: tdsAccrued,
      deposited: depTds,
      net: clampNonNeg(tdsAccrued - depTds),
      accountCodes: ['2140', '2141'],
    },
    tds177: {
      accrued: tdsAccrued,
      deposited: depTds,
      net: clampNonNeg(tdsAccrued - depTds),
      accountCodes: ['2140', '2141'],
    },
    aitQuarterly: {
      accrued: aitAccrued,
      deposited: 0n,
      net: aitAccrued,
      accountCodes: taxProvisionCodes.length > 0 ? taxProvisionCodes : ['2180'],
    },
    none: { accrued: 0n, deposited: 0n, net: 0n, accountCodes: [] },
  };
}

function breakdownForCategory(
  summary: WindowLiabilitySummary,
  category: ComplianceCategory,
): CategoryLiabilityBreakdown {
  switch (category) {
    case 'VAT_91':
      return summary.vat91;
    case 'VDS_DEPOSIT':
      return summary.vdsDeposit;
    case 'TDS_MONTHLY':
      return summary.tdsMonthly;
    case 'TDS_177':
      return summary.tds177;
    case 'AIT_Q':
      return summary.aitQuarterly;
    default:
      return summary.none;
  }
}

function resolveEventWindow(
  fyPeriods: readonly PeriodWindowRow[],
  fyStart: string,
  fyEnd: string,
  periodId: string | null,
  category: ComplianceCategory,
): { from: string; to: string; basis: 'PERIOD_NET' | 'QUARTER_NET' | 'FISCAL_YEAR_NET' } {
  if (!periodId || category === 'ANNUAL_TAX' || category === 'RJSC_ANNUAL') {
    return { from: fyStart.slice(0, 10), to: fyEnd.slice(0, 10), basis: 'FISCAL_YEAR_NET' };
  }
  const idx = fyPeriods.findIndex((p) => p.id === periodId);
  if (idx < 0) {
    return { from: fyStart.slice(0, 10), to: fyEnd.slice(0, 10), basis: 'FISCAL_YEAR_NET' };
  }
  const period = fyPeriods[idx]!;
  if (category === 'AIT_Q' || category === 'TDS_177') {
    const startPeriod = fyPeriods[Math.max(0, idx - 2)]!;
    return {
      from: startPeriod.start_date.slice(0, 10),
      to: period.end_date.slice(0, 10),
      basis: 'QUARTER_NET',
    };
  }
  return {
    from: period.start_date.slice(0, 10),
    to: period.end_date.slice(0, 10),
    basis: 'PERIOD_NET',
  };
}

/**
 * Generate or refresh compliance calendar events for a company's fiscal year.
 */
export async function generateComplianceEventsForFiscalYear(
  database: Queryable,
  companyId: string,
  fiscalYearId?: string | null,
): Promise<{ generatedCount: number; events: ComplianceCalendarEventDto[] }> {
  return runWithTransaction(database, async (client) => {
    // If fiscalYearId is omitted, pick the active or latest fiscal year
    let fyId = fiscalYearId;
    if (!fyId) {
      const fyResult = await client.query<{ id: string }>(
        `SELECT id FROM fiscal_years WHERE company_id = $1 ORDER BY start_date DESC LIMIT 1`,
        [companyId],
      );
      if (fyResult.rows.length === 0) {
        throw new AppError(404, 'FISCAL_YEAR_NOT_FOUND', 'No fiscal year found for company.');
      }
      fyId = fyResult.rows[0]!.id;
    }

    // Load periods
    const periodsResult = await client.query<{
      id: string;
      code: string;
      label: string;
      start_date: string;
      end_date: string;
    }>(
      `SELECT id, code, label, start_date::text AS start_date, end_date::text AS end_date
         FROM periods
        WHERE company_id = $1 AND fiscal_year_id = $2
        ORDER BY start_date ASC`,
      [companyId, fyId],
    );

    const holidays = await getGazettedHolidays(client, companyId);

    let generatedCount = 0;

    for (let idx = 0; idx < periodsResult.rows.length; idx++) {
      const period = periodsResult.rows[idx]!;
      const startIso = period.start_date.slice(0, 10);
      const endIso = period.end_date.slice(0, 10);
      const endDate = parseIsoDate(endIso);
      const periodLiabilities = await computeWindowLiabilities(client, companyId, { from: startIso, to: endIso });

      // Statutory Deadline for 15-day rule (Ordinance No. 38 of 2026 Section 64):
      // 15th day of the month immediately following the period end date.
      const nextMonthYear = endDate.getUTCMonth() === 11 ? endDate.getUTCFullYear() + 1 : endDate.getUTCFullYear();
      const nextMonth = (endDate.getUTCMonth() + 1) % 12;
      const statutoryDate15 = toIsoDate(new Date(Date.UTC(nextMonthYear, nextMonth, 15)));

      // 1. VAT_91 (Mushak 9.1 Return)
      const vatAdv = advanceDeadline(statutoryDate15, holidays);
      await client.query(
        `INSERT INTO compliance_calendar_events (
           company_id, fiscal_year_id, period_id, title_en, title_bn, statutory_body,
           category, statutory_deadline, adjusted_deadline, estimated_liability_poisha,
           status, auto_lock_period_on_expiry
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING', true)
         ON CONFLICT (company_id, period_id, category)
         DO UPDATE SET
           statutory_deadline = EXCLUDED.statutory_deadline,
           adjusted_deadline = EXCLUDED.adjusted_deadline,
           estimated_liability_poisha = EXCLUDED.estimated_liability_poisha,
           updated_at = now()
         WHERE compliance_calendar_events.status <> 'FILED'`,
        [
          companyId,
          fyId,
          period.id,
          `Mushak 9.1 VAT Return (${period.label})`,
          `মূসক ৯.১ ভ্যাট দাখিলপত্র (${period.label})`,
          'NBR_VAT',
          'VAT_91',
          statutoryDate15,
          vatAdv.adjustedDate,
          periodLiabilities.vat91.net.toString(),
        ],
      );
      generatedCount++;

      // 2. VDS_DEPOSIT (A-Challan Deposit)
      const vdsAdv = advanceDeadline(statutoryDate15, holidays);
      await client.query(
        `INSERT INTO compliance_calendar_events (
           company_id, fiscal_year_id, period_id, title_en, title_bn, statutory_body,
           category, statutory_deadline, adjusted_deadline, estimated_liability_poisha,
           status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING')
         ON CONFLICT (company_id, period_id, category)
         DO UPDATE SET
           statutory_deadline = EXCLUDED.statutory_deadline,
           adjusted_deadline = EXCLUDED.adjusted_deadline,
           estimated_liability_poisha = EXCLUDED.estimated_liability_poisha,
           updated_at = now()
         WHERE compliance_calendar_events.status <> 'FILED'`,
        [
          companyId,
          fyId,
          period.id,
          `VDS Treasury Deposit (${period.label})`,
          `উৎস কর্তনকৃত ভ্যাট ট্রেজারি জমা (${period.label})`,
          'NBR_VAT',
          'VDS_DEPOSIT',
          statutoryDate15,
          vdsAdv.adjustedDate,
          periodLiabilities.vdsDeposit.net.toString(),
        ],
      );
      generatedCount++;

      // 3. TDS_MONTHLY (ITA 2023 Withholding Tax Deposit)
      const tdsAdv = advanceDeadline(statutoryDate15, holidays);
      await client.query(
        `INSERT INTO compliance_calendar_events (
           company_id, fiscal_year_id, period_id, title_en, title_bn, statutory_body,
           category, statutory_deadline, adjusted_deadline, estimated_liability_poisha,
           status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING')
         ON CONFLICT (company_id, period_id, category)
         DO UPDATE SET
           statutory_deadline = EXCLUDED.statutory_deadline,
           adjusted_deadline = EXCLUDED.adjusted_deadline,
           estimated_liability_poisha = EXCLUDED.estimated_liability_poisha,
           updated_at = now()
         WHERE compliance_calendar_events.status <> 'FILED'`,
        [
          companyId,
          fyId,
          period.id,
          `Monthly TDS Withholding Statement & Deposit (${period.label})`,
          `মাসিক উৎসে কর বিবরণী ও জমা (${period.label})`,
          'NBR_TAX',
          'TDS_MONTHLY',
          statutoryDate15,
          tdsAdv.adjustedDate,
          periodLiabilities.tdsMonthly.net.toString(),
        ],
      );
      generatedCount++;

      // 4. Quarterly AIT (Section 154) - Every 3rd period
      if ((idx + 1) % 3 === 0) {
        const qNum = (idx + 1) / 3;
        const qStart = periodsResult.rows[Math.max(0, idx - 2)]!.start_date.slice(0, 10);
        const quarterLiabilities = await computeWindowLiabilities(client, companyId, { from: qStart, to: endIso });
        const aitAdv = advanceDeadline(statutoryDate15, holidays);
        await client.query(
          `INSERT INTO compliance_calendar_events (
             company_id, fiscal_year_id, period_id, title_en, title_bn, statutory_body,
             category, statutory_deadline, adjusted_deadline, estimated_liability_poisha,
             status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING')
           ON CONFLICT (company_id, period_id, category)
           DO UPDATE SET
             statutory_deadline = EXCLUDED.statutory_deadline,
             adjusted_deadline = EXCLUDED.adjusted_deadline,
             estimated_liability_poisha = EXCLUDED.estimated_liability_poisha,
             updated_at = now()
           WHERE compliance_calendar_events.status <> 'FILED'`,
          [
            companyId,
            fyId,
            period.id,
            `Advance Income Tax (AIT Section 154) - Q${qNum}`,
            `অগ্রিম আয়কর (এআইটি ধারা ১৫৪) - কিস্তি ${qNum}`,
            'NBR_TAX',
            'AIT_Q',
            statutoryDate15,
            aitAdv.adjustedDate,
            quarterLiabilities.aitQuarterly.net.toString(),
          ],
        );
        generatedCount++;

        // Section 177 Statement (Half-yearly / quarterly)
        const sec177Adv = advanceDeadline(statutoryDate15, holidays);
        await client.query(
          `INSERT INTO compliance_calendar_events (
             company_id, fiscal_year_id, period_id, title_en, title_bn, statutory_body,
             category, statutory_deadline, adjusted_deadline, estimated_liability_poisha,
             status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING')
           ON CONFLICT (company_id, period_id, category)
           DO UPDATE SET
             statutory_deadline = EXCLUDED.statutory_deadline,
             adjusted_deadline = EXCLUDED.adjusted_deadline,
             estimated_liability_poisha = EXCLUDED.estimated_liability_poisha,
             updated_at = now()
           WHERE compliance_calendar_events.status <> 'FILED'`,
          [
            companyId,
            fyId,
            period.id,
            `Section 177 Withholding Tax Return (${period.label})`,
            `ধারা ১৭৭ উৎসে কর রিটার্ন (${period.label})`,
            'NBR_TAX',
            'TDS_177',
            statutoryDate15,
            sec177Adv.adjustedDate,
            quarterLiabilities.tds177.net.toString(),
          ],
        );
        generatedCount++;
      }
    }

    const events = await listComplianceEvents(client, companyId, { fiscalYearId: fyId });
    return { generatedCount, events };
  });
}

/**
 * List compliance events for a company with optional filters.
 */
export async function listComplianceEvents(
  database: Queryable,
  companyId: string,
  filters?: {
    fiscalYearId?: string | null;
    periodId?: string | null;
    category?: ComplianceCategory | null;
    status?: ComplianceStatus | null;
    statutoryBody?: StatutoryBody | null;
    from?: string | null;
    to?: string | null;
  },
): Promise<ComplianceCalendarEventDto[]> {
  const conditions: string[] = ['e.company_id = $1'];
  const values: unknown[] = [companyId];

  if (filters?.fiscalYearId) {
    values.push(filters.fiscalYearId);
    conditions.push(`e.fiscal_year_id = $${values.length}`);
  }
  if (filters?.periodId) {
    values.push(filters.periodId);
    conditions.push(`e.period_id = $${values.length}`);
  }
  if (filters?.category) {
    values.push(filters.category);
    conditions.push(`e.category = $${values.length}`);
  }
  if (filters?.status) {
    values.push(filters.status);
    conditions.push(`e.status = $${values.length}`);
  }
  if (filters?.statutoryBody) {
    values.push(filters.statutoryBody);
    conditions.push(`e.statutory_body = $${values.length}`);
  }
  if (filters?.from) {
    values.push(filters.from);
    conditions.push(`e.adjusted_deadline >= $${values.length}::date`);
  }
  if (filters?.to) {
    values.push(filters.to);
    conditions.push(`e.adjusted_deadline <= $${values.length}::date`);
  }

  const result = await database.query<{
    id: string;
    company_id: string;
    branch_id: string | null;
    period_id: string | null;
    fiscal_year_id: string;
    title_en: string;
    title_bn: string;
    statutory_body: string;
    category: string;
    statutory_deadline: string;
    adjusted_deadline: string;
    estimated_liability_poisha: string;
    status: string;
    auto_lock_period_on_expiry: boolean;
    filed_at: Date | string | null;
    filing_reference: string | null;
    challan_id: string | null;
    assigned_user_id: string | null;
    notes: string | null;
    period_label: string | null;
    fy_start_date: string;
    fy_end_date: string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT e.id, e.company_id, e.branch_id, e.period_id, e.fiscal_year_id,
            e.title_en, e.title_bn, e.statutory_body, e.category,
            e.statutory_deadline::text AS statutory_deadline,
            e.adjusted_deadline::text AS adjusted_deadline,
            e.estimated_liability_poisha,
            e.status, e.auto_lock_period_on_expiry, e.filed_at, e.filing_reference,
            e.challan_id, e.assigned_user_id, e.notes, e.created_at, e.updated_at,
            p.label AS period_label,
            fy.start_date::text AS fy_start_date,
            fy.end_date::text AS fy_end_date
       FROM compliance_calendar_events e
       LEFT JOIN periods p ON p.company_id = e.company_id AND p.id = e.period_id
       JOIN fiscal_years fy ON fy.company_id = e.company_id AND fy.id = e.fiscal_year_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY e.adjusted_deadline ASC, e.title_en ASC`,
    values,
  );

  const fiscalYearIds = [...new Set(result.rows.map((r) => r.fiscal_year_id))];
  const periodsByFy = new Map<string, PeriodWindowRow[]>();
  if (fiscalYearIds.length > 0) {
    const fyPeriodsRes = await database.query<PeriodWindowRow>(
      `SELECT id, fiscal_year_id, start_date::text AS start_date, end_date::text AS end_date
         FROM periods
        WHERE company_id = $1 AND fiscal_year_id = ANY($2::uuid[])
        ORDER BY start_date ASC`,
      [companyId, fiscalYearIds],
    );
    for (const p of fyPeriodsRes.rows) {
      const list = periodsByFy.get(p.fiscal_year_id) ?? [];
      list.push(p);
      periodsByFy.set(p.fiscal_year_id, list);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const windowCache = new Map<string, WindowLiabilitySummary>();
  const dtos: ComplianceCalendarEventDto[] = [];

  for (const row of result.rows) {
    const statutoryIso = row.statutory_deadline.slice(0, 10);
    const adjustedIso = row.adjusted_deadline.slice(0, 10);

    const isShifted = statutoryIso !== adjustedIso;
    const origDate = parseIsoDate(statutoryIso);
    const adjDate = parseIsoDate(adjustedIso);
    const shiftDays = Math.round((adjDate.getTime() - origDate.getTime()) / (1000 * 60 * 60 * 24));

    let shiftCallout: string | null = null;
    if (isShifted) {
      const origDay = origDate.getUTCDate();
      const origMonth = MONTH_NAMES_EN[origDate.getUTCMonth()];
      const origWk = WEEKDAY_NAMES_EN[origDate.getUTCDay()];

      const adjDay = adjDate.getUTCDate();
      const adjMonth = MONTH_NAMES_EN[adjDate.getUTCMonth()];
      const adjWk = WEEKDAY_NAMES_EN[adjDate.getUTCDay()];

      shiftCallout = `Statutory: ${origDay} ${origMonth} (${origWk}) → Adjusted: ${adjDay} ${adjMonth} (${adjWk})`;
    }

    const daysRemaining = daysFromToday(adjustedIso, todayIso);

    // Dynamic overdue status: if still PENDING and adjusted deadline has passed
    let effectiveStatus = row.status as ComplianceStatus;
    if (effectiveStatus === 'PENDING' && daysRemaining < 0) {
      effectiveStatus = 'OVERDUE';
    }

    const category = row.category as ComplianceCategory;
    const fyPeriods = periodsByFy.get(row.fiscal_year_id) ?? [];
    const window = resolveEventWindow(fyPeriods, row.fy_start_date, row.fy_end_date, row.period_id, category);

    let liveLiability = BigInt(row.estimated_liability_poisha);
    let liabilityWindow: ComplianceLiabilityWindowDto;
    if (row.status === 'FILED') {
      liabilityWindow = {
        from: window.from,
        to: window.to,
        basis: 'FILED_SNAPSHOT',
        accruedPoisha: liveLiability.toString(),
        depositedPoisha: '0',
        netPoisha: liveLiability.toString(),
        accountCodes: defaultAccountCodesForCategory(category),
        frozenAtFiling: true,
      };
    } else {
      const cacheKey = `${window.from}|${window.to}`;
      let summary = windowCache.get(cacheKey);
      if (!summary) {
        summary = await computeWindowLiabilities(database, companyId, { from: window.from, to: window.to });
        windowCache.set(cacheKey, summary);
      }
      const breakdown = breakdownForCategory(summary, category);
      if (category !== 'ANNUAL_TAX' && category !== 'RJSC_ANNUAL') {
        liveLiability = breakdown.net;
      }
      liabilityWindow = {
        from: window.from,
        to: window.to,
        basis: window.basis,
        accruedPoisha: breakdown.accrued.toString(),
        depositedPoisha: breakdown.deposited.toString(),
        netPoisha: liveLiability.toString(),
        accountCodes: breakdown.accountCodes,
        frozenAtFiling: false,
      };
    }

    dtos.push({
      id: row.id,
      companyId: row.company_id,
      branchId: row.branch_id,
      periodId: row.period_id,
      fiscalYearId: row.fiscal_year_id,
      titleEn: row.title_en,
      titleBn: row.title_bn,
      statutoryBody: row.statutory_body as StatutoryBody,
      category,
      statutoryDeadline: statutoryIso,
      adjustedDeadline: adjustedIso,
      estimatedLiabilityPoisha: liveLiability.toString(),
      liabilityWindow,
      status: effectiveStatus,
      autoLockPeriodOnExpiry: row.auto_lock_period_on_expiry,
      filedAt: row.filed_at ? new Date(row.filed_at).toISOString() : null,
      filingReference: row.filing_reference,
      challanId: row.challan_id,
      assignedUserId: row.assigned_user_id,
      notes: row.notes,
      isShifted,
      shiftDays,
      daysRemaining,
      shiftCallout,
      periodLabel: row.period_label,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    });
  }

  return dtos;
}

/**
 * Get 4-card executive KPI summary for the compliance workspace.
 */
export async function getComplianceSummary(database: Queryable, companyId: string): Promise<ComplianceSummaryDto> {
  const events = await listComplianceEvents(database, companyId);
  const liabilities = await computeLiveLiabilities(database, companyId);

  let holidayShiftedCount = 0;
  let filedCount = 0;
  let filedOnTimeCount = 0;
  let pendingCount = 0;
  let preparedCount = 0;
  let overdueCount = 0;

  for (const event of events) {
    if (event.isShifted) holidayShiftedCount++;
    if (event.status === 'FILED') {
      filedCount++;
      if (event.filedAt) {
        const filedIso = event.filedAt.slice(0, 10);
        if (filedIso <= event.adjustedDeadline) {
          filedOnTimeCount++;
        }
      } else {
        filedOnTimeCount++;
      }
    } else if (event.status === 'PREPARED') {
      preparedCount++;
    } else if (event.status === 'OVERDUE') {
      overdueCount++;
    } else {
      pendingCount++;
    }
  }

  // Next statutory deadline is the closest upcoming event with PENDING or PREPARED status
  const upcoming = events
    .filter((e) => (e.status === 'PENDING' || e.status === 'PREPARED') && e.daysRemaining >= 0)
    .sort((a, b) => a.adjustedDeadline.localeCompare(b.adjustedDeadline));

  const nextDeadline = upcoming[0] ?? (events.find((e) => e.daysRemaining >= 0) || null);

  const filedOnTimeRate = filedCount > 0 ? Math.round((filedOnTimeCount / filedCount) * 1000) / 10 : 100.0;

  return {
    nextDeadline,
    totalWithheldPendingDepositPoisha: liabilities.totalWithheldPending.toString(),
    holidayShiftedCount,
    filedOnTimeRate,
    counts: {
      total: events.length,
      pending: pendingCount,
      prepared: preparedCount,
      filed: filedCount,
      overdue: overdueCount,
    },
  };
}

/**
 * Record NBR filing acknowledgement, reference number, and optionally request accounting period lock
 * through the canonical close approval policy. Filing acknowledgement always commits even when the
 * close workflow prerequisites are not yet met; the returned `periodLock` states whether lock succeeded.
 */
export async function recordFilingAndAck(
  database: Queryable,
  companyId: string,
  eventId: string,
  input: FilingRecordInput,
): Promise<{ event: ComplianceCalendarEventDto; periodLock: FilingPeriodLockOutcome }> {
  return runWithTransaction(database, async (client) => {
    const eventResult = await client.query<{
      id: string;
      company_id: string;
      fiscal_year_id: string;
      period_id: string | null;
      category: string;
      status: string;
      estimated_liability_poisha: string;
      fy_start_date: string;
      fy_end_date: string;
    }>(
      `SELECT e.id, e.company_id, e.fiscal_year_id, e.period_id, e.category, e.status,
              e.estimated_liability_poisha::text AS estimated_liability_poisha,
              fy.start_date::text AS fy_start_date,
              fy.end_date::text AS fy_end_date
         FROM compliance_calendar_events e
         JOIN fiscal_years fy ON fy.company_id = e.company_id AND fy.id = e.fiscal_year_id
        WHERE e.company_id = $1 AND e.id = $2
        FOR UPDATE OF e`,
      [companyId, eventId],
    );

    const event = eventResult.rows[0];
    if (!event) {
      throw new AppError(404, 'COMPLIANCE_EVENT_NOT_FOUND', 'Compliance calendar event not found.');
    }
    if (event.status === 'FILED') {
      throw new AppError(
        409,
        'COMPLIANCE_EVENT_ALREADY_FILED',
        'This compliance obligation has already been filed and cannot be overwritten.',
      );
    }

    const fyPeriodsRes = await client.query<PeriodWindowRow>(
      `SELECT id, fiscal_year_id, start_date::text AS start_date, end_date::text AS end_date
         FROM periods
        WHERE company_id = $1 AND fiscal_year_id = $2
        ORDER BY start_date ASC`,
      [companyId, event.fiscal_year_id],
    );
    const category = event.category as ComplianceCategory;
    const window = resolveEventWindow(
      fyPeriodsRes.rows,
      event.fy_start_date,
      event.fy_end_date,
      event.period_id,
      category,
    );
    const windowLiabilities = await computeWindowLiabilities(client, companyId, { from: window.from, to: window.to });
    const breakdown = breakdownForCategory(windowLiabilities, category);
    const frozenLiability =
      category === 'ANNUAL_TAX' || category === 'RJSC_ANNUAL'
        ? BigInt(event.estimated_liability_poisha || '0')
        : breakdown.net;

    const now = new Date();

    // Update compliance event to FILED and freeze the liability snapshot at filing time
    await client.query(
      `UPDATE compliance_calendar_events
          SET status = 'FILED',
              filed_at = $3,
              filing_reference = $4,
              notes = COALESCE($5, notes),
              estimated_liability_poisha = $6,
              updated_at = now()
        WHERE company_id = $1 AND id = $2 AND status <> 'FILED'`,
      [companyId, eventId, now, input.filingReference, input.notes ?? null, frozenLiability.toString()],
    );

    let periodLock: FilingPeriodLockOutcome = {
      requested: Boolean(input.lockPeriod),
      locked: false,
      periodId: event.period_id ?? null,
      closeRunId: null,
      reasonCode: null,
      message: null,
    };

    if (input.lockPeriod) {
      if (!event.period_id) {
        periodLock = {
          requested: true,
          locked: false,
          periodId: null,
          closeRunId: null,
          reasonCode: 'NO_LINKED_PERIOD',
          message: 'Filing recorded; no accounting period is linked to this compliance obligation.',
        };
      } else {
        const useSavepoint = 'connect' in database && typeof (database as Pool).connect === 'function';
        if (useSavepoint) {
          await client.query('SAVEPOINT compliance_period_lock');
        }
        try {
          const locked = await lockPeriodThroughClosePolicy(client as PoolClient, {
            organisationId: input.organisationId ?? null,
            companyId,
            periodId: event.period_id,
            ...(input.closeRunId ? { runId: input.closeRunId } : {}),
            actorUserId: input.actorUserId ?? '',
            sessionId: input.sessionId ?? null,
            ip: input.ip ?? null,
            userAgent: input.userAgent ?? null,
            requestId: input.requestId ?? null,
            reason: `Period locked via statutory filing ${input.filingReference}`,
            canApproveClose: input.canApproveClose ?? false,
            source: 'COMPLIANCE_FILING',
          });
          if (useSavepoint) {
            await client.query('RELEASE SAVEPOINT compliance_period_lock');
          }
          periodLock = {
            requested: true,
            locked: true,
            periodId: locked.periodId,
            closeRunId: locked.closeRunId,
            reasonCode: null,
            message: null,
          };
        } catch (error) {
          if (useSavepoint) {
            await client.query('ROLLBACK TO SAVEPOINT compliance_period_lock');
            await client.query('RELEASE SAVEPOINT compliance_period_lock');
          }
          if (error instanceof AppError) {
            periodLock = {
              requested: true,
              locked: false,
              periodId: event.period_id,
              closeRunId: null,
              reasonCode: error.code,
              message: error.message,
            };
          } else {
            throw error;
          }
        }
      }
    }

    // Record audit log
    await writeAuditEvent(client, {
      organisationId: input.organisationId ?? null,
      companyId,
      actorUserId: input.actorUserId ?? null,
      sessionId: input.sessionId ?? null,
      action: 'compliance.filed',
      entityType: 'compliance_calendar_event',
      entityId: eventId,
      before: { status: event.status },
      after: {
        status: 'FILED',
        filingReference: input.filingReference,
        estimatedLiabilityPoisha: frozenLiability.toString(),
        periodFrom: window.from,
        periodTo: window.to,
        basis: window.basis,
        accruedPoisha: breakdown.accrued.toString(),
        depositedPoisha: breakdown.deposited.toString(),
        netPoisha: frozenLiability.toString(),
        accountCodes: breakdown.accountCodes,
        lockPeriodRequested: periodLock.requested,
        periodLocked: periodLock.locked,
        periodLockReasonCode: periodLock.reasonCode ?? null,
        closeRunId: periodLock.closeRunId ?? null,
      },
      reason: input.notes ?? 'Statutory return filed with NBR acknowledgement reference.',
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      requestId: input.requestId ?? null,
    });

    const updatedEvents = await listComplianceEvents(client, companyId);
    const updated = updatedEvents.find((e) => e.id === eventId);
    if (!updated) {
      throw new AppError(500, 'EVENT_LOAD_FAILED', 'Failed to retrieve updated event.');
    }
    return { event: updated, periodLock };
  });
}

/**
 * List all gazetted holidays.
 */
export async function listGazettedHolidays(
  database: Queryable,
  companyId?: string | null,
): Promise<GazettedHolidayDto[]> {
  const result = await database.query<{
    id: string;
    company_id: string | null;
    holiday_date: string;
    name_en: string;
    name_bn: string;
    holiday_type: string;
    is_confirmed: boolean;
  }>(
    `SELECT id, company_id, holiday_date::text AS holiday_date, name_en, name_bn, holiday_type, is_confirmed
       FROM bd_gazetted_holidays
      WHERE company_id IS NULL OR company_id = $1
      ORDER BY holiday_date ASC`,
    [companyId ?? null],
  );

  return result.rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    holidayDate: row.holiday_date.slice(0, 10),
    nameEn: row.name_en,
    nameBn: row.name_bn,
    holidayType: row.holiday_type,
    isConfirmed: row.is_confirmed,
  }));
}

function csvCell(value: unknown, neutralizeFormula = true): string {
  const raw = value === null || value === undefined ? '' : String(value);
  let text = raw;
  if (neutralizeFormula) {
    const trimmed = raw.trimStart();
    if (/^[=+\-@\t\r]/.test(raw) || /^[=+\-@]/.test(trimmed)) {
      text = `'${raw}`;
    }
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function exportComplianceEventsCsv(events: readonly ComplianceCalendarEventDto[]): string {
  const header = [
    'period_label',
    'period_from',
    'period_to',
    'category',
    'statutory_body',
    'title_en',
    'statutory_deadline',
    'adjusted_deadline',
    'status',
    'basis',
    'accrued_poisha',
    'deposited_poisha',
    'estimated_liability_poisha',
    'estimated_liability_bdt',
    'filing_reference',
    'filed_at',
  ].join(',');

  const lines = [header];
  for (const evt of events) {
    const w = evt.liabilityWindow;
    const accrued = w?.accruedPoisha ?? evt.estimatedLiabilityPoisha;
    const deposited = w?.depositedPoisha ?? '0';
    const basis = w?.basis ?? (evt.status === 'FILED' ? 'FILED_SNAPSHOT' : 'PERIOD_NET');
    const row = [
      csvCell(evt.periodLabel ?? ''),
      csvCell(w?.from ?? '', false),
      csvCell(w?.to ?? '', false),
      csvCell(evt.category),
      csvCell(evt.statutoryBody),
      csvCell(evt.titleEn),
      csvCell(evt.statutoryDeadline, false),
      csvCell(evt.adjustedDeadline, false),
      csvCell(evt.status),
      csvCell(basis),
      csvCell(accrued, false),
      csvCell(deposited, false),
      csvCell(evt.estimatedLiabilityPoisha, false),
      csvCell(formatPoishaAsBdt(evt.estimatedLiabilityPoisha), false),
      csvCell(evt.filingReference ?? ''),
      csvCell(evt.filedAt ?? '', false),
    ];
    lines.push(row.join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
