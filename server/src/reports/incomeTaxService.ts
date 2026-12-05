import type { Pool, PoolClient } from 'pg';
import { formatPoishaAsBdt } from '../company/money.ts';
import { resolveRangeScope, type ReportScopeInput } from './common.ts';
import { getProfitAndLossReport } from './statements.ts';
import { AppError } from '../errors.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface CorporateTaxInput {
  accountingProfitBeforeTaxPoisha: bigint;
  grossReceiptsPoisha: bigint;
  cashPaymentsOver50kPoisha?: bigint;
  excessPerquisitesPoisha?: bigint;
  excessEntertainmentPoisha?: bigint;
  otherInadmissiblePoisha?: bigint;
  accountingDepreciationPoisha?: bigint;
  thirdScheduleTaxDepreciationPoisha?: bigint;
  accountingPpeCarryingPoisha?: bigint;
  taxBasePpePoisha?: bigint;
  aitPaidUnderSection154Poisha?: bigint;
  tdsDeductedByCustomersPoisha?: bigint;
  importAitPoisha?: bigint;
  minimumTaxSettledFloorPoisha?: bigint;
  corporateTaxRateBps?: number;
  minimumTurnoverTaxRateBps?: number;
}

export interface CorporateTaxBreakdown {
  corporateTaxRateBps: number;
  accountingProfitBeforeTaxPoisha: bigint;
  grossReceiptsPoisha: bigint;
  section55AddBacks: {
    cashPaymentsOver50kPoisha: bigint;
    excessPerquisitesPoisha: bigint;
    excessEntertainmentPoisha: bigint;
    otherInadmissiblePoisha: bigint;
    totalAddBacksPoisha: bigint;
  };
  depreciationTiming: {
    accountingDepreciationPoisha: bigint;
    thirdScheduleTaxDepreciationPoisha: bigint;
    netDepreciationAdjustmentPoisha: bigint;
    accountingPpeCarryingPoisha: bigint;
    taxBasePpePoisha: bigint;
    taxableTemporaryDifferencePoisha: bigint;
    deferredTaxLiabilityPoisha: bigint;
  };
  taxableIncomePoisha: bigint;
  regularCorporateTaxPoisha: bigint;
  section163MinimumTax: {
    turnoverTaxRateBps: number;
    turnoverTaxPoisha: bigint;
    aitSettledFloorPoisha: bigint;
    minimumTaxFloorPoisha: bigint;
    minimumTaxBinding: boolean;
    bindingBasis: 'REGULAR_TAX' | 'SECTION_163_AIT_FLOOR' | 'SECTION_163_TURNOVER_TAX';
  };
  applicableCorporateTaxPoisha: bigint;
  taxCredits: {
    aitPaidUnderSection154Poisha: bigint;
    tdsDeductedByCustomersPoisha: bigint;
    importAitPoisha: bigint;
    totalAitAndTdsCreditPoisha: bigint;
  };
  netTaxPayablePoisha: bigint;
}

export interface CorporateTaxScheduleDto {
  companyId: string;
  branchScope: 'ALL';
  scopeLabelEn: string;
  scopeLabelBn: string;
  from: string;
  to: string;
  corporateTaxRateBps: number;
  accountingProfitBeforeTaxPoisha: string;
  accountingProfitBeforeTaxBdt: string;
  grossReceiptsPoisha: string;
  grossReceiptsBdt: string;
  section55AddBacks: {
    cashPaymentsOver50kPoisha: string;
    excessPerquisitesPoisha: string;
    excessEntertainmentPoisha: string;
    otherInadmissiblePoisha: string;
    totalAddBacksPoisha: string;
    totalAddBacksBdt: string;
  };
  depreciationTiming: {
    accountingDepreciationPoisha: string;
    thirdScheduleTaxDepreciationPoisha: string;
    netDepreciationAdjustmentPoisha: string;
    accountingPpeCarryingPoisha: string;
    taxBasePpePoisha: string;
    taxableTemporaryDifferencePoisha: string;
    deferredTaxLiabilityPoisha: string;
    deferredTaxLiabilityBdt: string;
  };
  taxableIncomePoisha: string;
  taxableIncomeBdt: string;
  regularCorporateTaxPoisha: string;
  regularCorporateTaxBdt: string;
  section163MinimumTax: {
    turnoverTaxRateBps: number;
    turnoverTaxPoisha: string;
    turnoverTaxBdt: string;
    aitSettledFloorPoisha: string;
    aitSettledFloorBdt: string;
    minimumTaxFloorPoisha: string;
    minimumTaxFloorBdt: string;
    minimumTaxBinding: boolean;
    bindingBasis: 'REGULAR_TAX' | 'SECTION_163_AIT_FLOOR' | 'SECTION_163_TURNOVER_TAX';
  };
  applicableCorporateTaxPoisha: string;
  applicableCorporateTaxBdt: string;
  taxCredits: {
    aitPaidUnderSection154Poisha: string;
    tdsDeductedByCustomersPoisha: string;
    importAitPoisha: string;
    totalAitAndTdsCreditPoisha: string;
    totalAitAndTdsCreditBdt: string;
  };
  netTaxPayablePoisha: string;
  netTaxPayableBdt: string;
}

export type CorporateTaxEntityProfile = 'NON_PUBLIC_COMPANY' | 'PUBLIC_LISTED' | 'OPC' | 'RMG_EXPORT' | 'BANK_NBFI';

const ENTITY_PROFILE_TAX_RATE_BPS: Record<CorporateTaxEntityProfile, number> = {
  NON_PUBLIC_COMPANY: 2750,
  PUBLIC_LISTED: 2250,
  OPC: 2250,
  RMG_EXPORT: 1200,
  BANK_NBFI: 3750,
};

export interface CorporateTaxScheduleInput extends ReportScopeInput {
  entityProfile?: CorporateTaxEntityProfile;
  corporateTaxRateBps?: number;
  minimumTurnoverTaxRateBps?: number;
  cashPaymentsOver50kPoisha?: string;
  excessPerquisitesPoisha?: string;
  excessEntertainmentPoisha?: string;
  otherInadmissiblePoisha?: string;
  minimumTaxSettledFloorPoisha?: string;
}

export interface ItaSection30AuditDto {
  companyId: string;
  branchScope: 'ALL';
  scopeLabelEn: string;
  scopeLabelBn: string;
  from: string;
  to: string;
  cashOver50kPoisha: string;
  unverifiedPsrExpensePoisha: string;
  unverifiedVdsExpensePoisha: string;
  bookDepreciationPoisha: string;
  taxDepreciation3rdSchedulePoisha: string;
  aitSettledPoisha: string;
  violations: {
    cashBillCount: number;
    cashPaymentCount: number;
    pettyCashVoucherCount: number;
    unverifiedPsrBillCount: number;
    unverifiedVdsBillCount: number;
  };
}

function mulBpsRoundHalfUp(amountPoisha: bigint, bps: number): bigint {
  if (amountPoisha <= 0n || bps <= 0) return 0n;
  return (amountPoisha * BigInt(bps) + 5000n) / 10000n;
}

function clampNonNegative(value: bigint | undefined): bigint {
  if (value === undefined || value <= 0n) return 0n;
  return value;
}

/**
 * Prorates annual 3rd Schedule tax depreciation across the exact UTC day span of [fromIso, toIso]
 * when no fixed_asset_depreciation_runs have been posted for the period. Full 12-month fiscal
 * years (365 or 366 days when spanning Feb 29) return the exact annual scheduled amount.
 */
export function prorateScheduledTaxDepreciationPoisha(
  annualTaxDepPoisha: bigint,
  fromIso: string,
  toIso: string,
): bigint {
  if (annualTaxDepPoisha <= 0n) return 0n;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0n;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  if (toUtc < fromUtc) return 0n;
  const periodDays = BigInt(Math.round((toUtc - fromUtc) / 86_400_000) + 1);
  const nextYearUtc = Date.UTC(fy + 1, fm - 1, fd);
  const yearDays = BigInt(Math.round((nextYearUtc - fromUtc) / 86_400_000));
  if (yearDays <= 0n) return 0n;
  if (periodDays === yearDays) return annualTaxDepPoisha;
  return (annualTaxDepPoisha * periodDays + yearDays / 2n) / yearDays;
}

/**
 * Pure ITA 2023 Corporate Income Tax & IAS 12 Deferred Tax calculation engine:
 * - Section 55/56 inadmissible deductions (cash payments > BDT 50,000, excess perquisites, entertainment)
 * - 3rd Schedule Tax Depreciation vs. IAS 16 Accounting Depreciation
 * - Section 163 Minimum Tax Floor: MAX(Regular Corporate Tax, AIT/TDS settled floor, 0.60% Gross Receipts Turnover Tax)
 */
export function computeCorporateTaxBreakdown(input: CorporateTaxInput): CorporateTaxBreakdown {
  const corporateTaxRateBps = Math.max(0, input.corporateTaxRateBps ?? 2750); // 27.50% non-public company standard rate
  const turnoverTaxRateBps = Math.max(0, input.minimumTurnoverTaxRateBps ?? 60); // 0.60% under ITA 2023 s.163

  const cashPaymentsOver50kPoisha = input.cashPaymentsOver50kPoisha ?? 0n;
  const excessPerquisitesPoisha = input.excessPerquisitesPoisha ?? 0n;
  const excessEntertainmentPoisha = input.excessEntertainmentPoisha ?? 0n;
  const otherInadmissiblePoisha = input.otherInadmissiblePoisha ?? 0n;
  const totalAddBacksPoisha =
    cashPaymentsOver50kPoisha + excessPerquisitesPoisha + excessEntertainmentPoisha + otherInadmissiblePoisha;

  const accountingDepreciationPoisha = input.accountingDepreciationPoisha ?? 0n;
  const thirdScheduleTaxDepreciationPoisha = input.thirdScheduleTaxDepreciationPoisha ?? 0n;
  const netDepreciationAdjustmentPoisha = accountingDepreciationPoisha - thirdScheduleTaxDepreciationPoisha;

  const accountingPpeCarryingPoisha = input.accountingPpeCarryingPoisha ?? 0n;
  const taxBasePpePoisha = input.taxBasePpePoisha ?? 0n;
  const taxableTemporaryDifferencePoisha = accountingPpeCarryingPoisha - taxBasePpePoisha;
  const deferredTaxLiabilityPoisha =
    taxableTemporaryDifferencePoisha >= 0n
      ? mulBpsRoundHalfUp(taxableTemporaryDifferencePoisha, corporateTaxRateBps)
      : -mulBpsRoundHalfUp(-taxableTemporaryDifferencePoisha, corporateTaxRateBps);

  const taxableIncomePoisha =
    input.accountingProfitBeforeTaxPoisha + totalAddBacksPoisha + netDepreciationAdjustmentPoisha;

  const regularCorporateTaxPoisha =
    taxableIncomePoisha > 0n ? mulBpsRoundHalfUp(taxableIncomePoisha, corporateTaxRateBps) : 0n;

  const grossReceiptsPoisha = input.grossReceiptsPoisha > 0n ? input.grossReceiptsPoisha : 0n;
  // ITA 2023 s.163(5): 0.60% gross-receipts minimum turnover tax applies only at/above BDT 3 Crore (3,000,000,000 poisha).
  const turnoverTaxPoisha =
    grossReceiptsPoisha >= 3_000_000_000n ? mulBpsRoundHalfUp(grossReceiptsPoisha, turnoverTaxRateBps) : 0n;

  const aitPaidUnderSection154Poisha = clampNonNegative(input.aitPaidUnderSection154Poisha);
  const tdsDeductedByCustomersPoisha = clampNonNegative(input.tdsDeductedByCustomersPoisha);
  const importAitPoisha = clampNonNegative(input.importAitPoisha);
  const totalAitAndTdsCreditPoisha = aitPaidUnderSection154Poisha + tdsDeductedByCustomersPoisha + importAitPoisha;

  // ITA 2023 s.163(2): Customer TDS & import AIT constitute non-refundable minimum tax unless explicitly overridden.
  const aitSettledFloorPoisha =
    input.minimumTaxSettledFloorPoisha !== undefined
      ? clampNonNegative(input.minimumTaxSettledFloorPoisha)
      : tdsDeductedByCustomersPoisha + importAitPoisha;

  const minimumTaxFloorPoisha = aitSettledFloorPoisha >= turnoverTaxPoisha ? aitSettledFloorPoisha : turnoverTaxPoisha;

  let applicableCorporateTaxPoisha = regularCorporateTaxPoisha;
  let bindingBasis: 'REGULAR_TAX' | 'SECTION_163_AIT_FLOOR' | 'SECTION_163_TURNOVER_TAX' = 'REGULAR_TAX';

  if (minimumTaxFloorPoisha > regularCorporateTaxPoisha) {
    applicableCorporateTaxPoisha = minimumTaxFloorPoisha;
    bindingBasis = aitSettledFloorPoisha >= turnoverTaxPoisha ? 'SECTION_163_AIT_FLOOR' : 'SECTION_163_TURNOVER_TAX';
  }

  const netTaxPayablePoisha = applicableCorporateTaxPoisha - totalAitAndTdsCreditPoisha;

  return {
    corporateTaxRateBps,
    accountingProfitBeforeTaxPoisha: input.accountingProfitBeforeTaxPoisha,
    grossReceiptsPoisha,
    section55AddBacks: {
      cashPaymentsOver50kPoisha,
      excessPerquisitesPoisha,
      excessEntertainmentPoisha,
      otherInadmissiblePoisha,
      totalAddBacksPoisha,
    },
    depreciationTiming: {
      accountingDepreciationPoisha,
      thirdScheduleTaxDepreciationPoisha,
      netDepreciationAdjustmentPoisha,
      accountingPpeCarryingPoisha,
      taxBasePpePoisha,
      taxableTemporaryDifferencePoisha,
      deferredTaxLiabilityPoisha,
    },
    taxableIncomePoisha,
    regularCorporateTaxPoisha,
    section163MinimumTax: {
      turnoverTaxRateBps,
      turnoverTaxPoisha,
      aitSettledFloorPoisha,
      minimumTaxFloorPoisha,
      minimumTaxBinding: bindingBasis !== 'REGULAR_TAX',
      bindingBasis,
    },
    applicableCorporateTaxPoisha,
    taxCredits: {
      aitPaidUnderSection154Poisha,
      tdsDeductedByCustomersPoisha,
      importAitPoisha,
      totalAitAndTdsCreditPoisha,
    },
    netTaxPayablePoisha,
  };
}

async function loadTaxLiveFacts(database: Queryable, companyId: string, from: string, to: string) {
  // Section 55(m): Cash payments exceeding BDT 50,000 (5,000,000 Poisha) across:
  // 1) cash bank-account purchase payments, 2) unallocated cash-method bills, and 3) petty cash vouchers
  const cashOver50kRes = await database.query<{
    cash_payments_amount: string;
    cash_payments_count: number;
    cash_bills_amount: string;
    cash_bills_count: number;
    petty_cash_amount: string;
    petty_cash_count: number;
  }>(
    `SELECT
       COALESCE((
         SELECT SUM(pp.amount_poisha)
           FROM purchase_payments pp
           JOIN bank_accounts ba ON ba.company_id = pp.company_id AND ba.id = pp.bank_account_id
           LEFT JOIN journals rj ON rj.company_id = pp.company_id AND rj.id = pp.reversal_journal_id
          WHERE pp.company_id = $1
            AND (
              pp.status = 'POSTED'
              OR (pp.status = 'REVERSED' AND COALESCE(rj.posting_date, pp.reversed_at::date) > $3::date)
            )
            AND ba.kind = 'CASH'
            AND pp.payment_date BETWEEN $2::date AND $3::date
            AND pp.amount_poisha > 5000000
       ), 0)::text AS cash_payments_amount,
       COALESCE((
         SELECT COUNT(*)::int
           FROM purchase_payments pp
           JOIN bank_accounts ba ON ba.company_id = pp.company_id AND ba.id = pp.bank_account_id
           LEFT JOIN journals rj ON rj.company_id = pp.company_id AND rj.id = pp.reversal_journal_id
          WHERE pp.company_id = $1
            AND (
              pp.status = 'POSTED'
              OR (pp.status = 'REVERSED' AND COALESCE(rj.posting_date, pp.reversed_at::date) > $3::date)
            )
            AND ba.kind = 'CASH'
            AND pp.payment_date BETWEEN $2::date AND $3::date
            AND pp.amount_poisha > 5000000
       ), 0) AS cash_payments_count,
       COALESCE((
         SELECT SUM(d.cost_poisha)
           FROM purchase_documents d
           LEFT JOIN journals drj ON drj.company_id = d.company_id AND drj.id = d.reversal_journal_id
          WHERE d.company_id = $1
            AND (
              d.status = 'POSTED'
              OR (d.status = 'REVERSED' AND COALESCE(drj.posting_date, d.reversed_at::date) > $3::date)
            )
            AND d.payment_method = 'CASH'
            AND d.doc_date BETWEEN $2::date AND $3::date
            AND d.gross_poisha > 5000000
            AND NOT EXISTS (
              SELECT 1
                FROM purchase_payment_allocations ppa
                JOIN purchase_payments pp ON pp.company_id = ppa.company_id AND pp.id = ppa.payment_id
                LEFT JOIN journals rj ON rj.company_id = pp.company_id AND rj.id = pp.reversal_journal_id
               WHERE ppa.company_id = d.company_id
                 AND ppa.document_id = d.id
                 AND pp.payment_date <= $3::date
                 AND (
                   pp.status = 'POSTED'
                   OR (pp.status = 'REVERSED' AND COALESCE(rj.posting_date, pp.reversed_at::date) > $3::date)
                 )
            )
       ), 0)::text AS cash_bills_amount,
       COALESCE((
         SELECT COUNT(*)::int
           FROM purchase_documents d
           LEFT JOIN journals drj ON drj.company_id = d.company_id AND drj.id = d.reversal_journal_id
          WHERE d.company_id = $1
            AND (
              d.status = 'POSTED'
              OR (d.status = 'REVERSED' AND COALESCE(drj.posting_date, d.reversed_at::date) > $3::date)
            )
            AND d.payment_method = 'CASH'
            AND d.doc_date BETWEEN $2::date AND $3::date
            AND d.gross_poisha > 5000000
            AND NOT EXISTS (
              SELECT 1
                FROM purchase_payment_allocations ppa
                JOIN purchase_payments pp ON pp.company_id = ppa.company_id AND pp.id = ppa.payment_id
                LEFT JOIN journals rj ON rj.company_id = pp.company_id AND rj.id = pp.reversal_journal_id
               WHERE ppa.company_id = d.company_id
                 AND ppa.document_id = d.id
                 AND pp.payment_date <= $3::date
                 AND (
                   pp.status = 'POSTED'
                   OR (pp.status = 'REVERSED' AND COALESCE(rj.posting_date, pp.reversed_at::date) > $3::date)
                 )
            )
       ), 0) AS cash_bills_count,
       COALESCE((
         SELECT SUM(v.amount_poisha)
           FROM petty_cash_vouchers v
           JOIN journals j ON j.company_id = v.company_id AND j.id = v.journal_id
           LEFT JOIN journals rj ON rj.company_id = j.company_id AND rj.id = j.reversed_by_journal_id
          WHERE v.company_id = $1
            AND (
              (j.status = 'POSTED' AND j.reversed_by_journal_id IS NULL)
              OR (j.status = 'REVERSED' AND rj.posting_date > $3::date)
            )
            AND v.voucher_date BETWEEN $2::date AND $3::date
            AND v.amount_poisha > 5000000
       ), 0)::text AS petty_cash_amount,
       COALESCE((
         SELECT COUNT(*)::int
           FROM petty_cash_vouchers v
           JOIN journals j ON j.company_id = v.company_id AND j.id = v.journal_id
           LEFT JOIN journals rj ON rj.company_id = j.company_id AND rj.id = j.reversed_by_journal_id
          WHERE v.company_id = $1
            AND (
              (j.status = 'POSTED' AND j.reversed_by_journal_id IS NULL)
              OR (j.status = 'REVERSED' AND rj.posting_date > $3::date)
            )
            AND v.voucher_date BETWEEN $2::date AND $3::date
            AND v.amount_poisha > 5000000
       ), 0) AS petty_cash_count`,
    [companyId, from, to],
  );
  const cRow = cashOver50kRes.rows[0];
  const cashPaymentsOver50kPoisha =
    BigInt(cRow?.cash_payments_amount ?? '0') +
    BigInt(cRow?.cash_bills_amount ?? '0') +
    BigInt(cRow?.petty_cash_amount ?? '0');

  // Accounting depreciation vs 3rd Schedule Tax Depreciation from immutable fixed_asset_movements & dated balances
  const depRes = await database.query<{
    run_count: number;
    acct_dep: string;
    run_tax_dep: string;
    carrying_poisha: string;
    tax_wdv_poisha: string;
    scheduled_tax_dep: string;
    missing_history: number;
  }>(
    `WITH dated_balances AS (SELECT * FROM fixed_asset_balance_at($1, $3::date))
     SELECT
       COALESCE((
         SELECT COUNT(DISTINCT m.run_id)::int
           FROM fixed_asset_movements m
          WHERE m.company_id = $1
            AND m.movement_type = 'DEPRECIATION'
            AND m.effective_date BETWEEN $2::date AND $3::date
            AND m.run_id IS NOT NULL
            AND NOT EXISTS (
              SELECT 1
                FROM fixed_asset_movements rev
               WHERE rev.company_id = m.company_id
                 AND rev.run_id = m.run_id
                 AND rev.movement_type = 'DEPRECIATION_REVERSAL'
                 AND rev.effective_date <= $3::date
            )
       ), 0) AS run_count,
       COALESCE((
         SELECT SUM(m.book_depreciation_poisha)
           FROM fixed_asset_movements m
          WHERE m.company_id = $1
            AND m.movement_type IN ('DEPRECIATION', 'DEPRECIATION_REVERSAL')
            AND m.effective_date BETWEEN $2::date AND $3::date
       ), 0)::text AS acct_dep,
       COALESCE((
         SELECT SUM(m.tax_depreciation_poisha)
           FROM fixed_asset_movements m
          WHERE m.company_id = $1
            AND m.movement_type IN ('DEPRECIATION', 'DEPRECIATION_REVERSAL')
            AND m.effective_date BETWEEN $2::date AND $3::date
       ), 0)::text AS run_tax_dep,
       COALESCE((
         SELECT SUM(gross_poisha - accumulated_poisha) FROM dated_balances
       ), 0)::text AS carrying_poisha,
       COALESCE((
         SELECT SUM(tax_wdv_poisha) FROM dated_balances
       ), 0)::text AS tax_wdv_poisha,
       COALESCE((
         SELECT SUM(div(tax_wdv_poisha::numeric * (policy->>'taxRateBps')::int + 5000, 10000))
           FROM dated_balances
       ), 0)::text AS scheduled_tax_dep,
       (SELECT count(*)::int
          FROM fixed_assets a
         WHERE a.company_id = $1
           AND a.acquisition_date <= $3::date
           AND NOT EXISTS (SELECT 1 FROM dated_balances b WHERE b.asset_id = a.id)) AS missing_history`,
    [companyId, from, to],
  );
  if (depRes.rows[0]?.missing_history) {
    throw new AppError(
      409,
      'FIXED_ASSET_HISTORY_UNAVAILABLE',
      'Historical asset balances are unavailable before the recorded opening or cutover.',
    );
  }
  const accountingDepreciationPoisha = BigInt(depRes.rows[0]?.acct_dep ?? '0');
  const runTaxDep = BigInt(depRes.rows[0]?.run_tax_dep ?? '0');
  const runCount = depRes.rows[0]?.run_count ?? 0;
  const scheduledTaxDep = BigInt(depRes.rows[0]?.scheduled_tax_dep ?? '0');
  const thirdScheduleTaxDepreciationPoisha =
    runCount > 0 || runTaxDep > 0n ? runTaxDep : prorateScheduledTaxDepreciationPoisha(scheduledTaxDep, from, to);
  const accountingPpeCarryingPoisha = BigInt(depRes.rows[0]?.carrying_poisha ?? '0');
  const taxBasePpePoisha = BigInt(depRes.rows[0]?.tax_wdv_poisha ?? '0');

  // Customer TDS & AIT credits
  const creditsRes = await database.query<{
    customer_tds: string;
    advance_ait: string;
    import_ait: string;
    gl_ait_1150: string;
  }>(
    `SELECT
       COALESCE((
         SELECT SUM(sr.tds_deducted_poisha)
           FROM sales_receipts sr
           LEFT JOIN journals rj ON rj.company_id = sr.company_id AND rj.id = sr.reversal_journal_id
          WHERE sr.company_id = $1
            AND (
              sr.status = 'POSTED'
              OR (sr.status = 'REVERSED' AND COALESCE(rj.posting_date, sr.reversed_at::date) > $3::date)
            )
            AND sr.receipt_date BETWEEN $2::date AND $3::date
       ), 0)::text AS customer_tds,
       COALESCE((
         SELECT SUM(ca.ait_deducted_poisha)
           FROM customer_advances ca
           LEFT JOIN journals cj ON cj.company_id = ca.company_id AND cj.id = ca.journal_id
           LEFT JOIN journals rj ON rj.company_id = cj.company_id AND rj.id = cj.reversed_by_journal_id
          WHERE ca.company_id = $1
            AND (
              ca.status <> 'REVERSED'
              OR rj.posting_date > $3::date
            )
            AND ca.advance_date BETWEEN $2::date AND $3::date
       ), 0)::text AS advance_ait,
       COALESCE((
         SELECT SUM(pd.ait_import_poisha)
           FROM purchase_documents pd
           LEFT JOIN journals rj ON rj.company_id = pd.company_id AND rj.id = pd.reversal_journal_id
          WHERE pd.company_id = $1
            AND (
              pd.status = 'POSTED'
              OR (pd.status = 'REVERSED' AND COALESCE(rj.posting_date, pd.reversed_at::date) > $3::date)
            )
            AND pd.doc_date BETWEEN $2::date AND $3::date
       ), 0)::text AS import_ait,
       COALESCE((
         SELECT SUM(jl.debit_poisha)
           FROM journal_lines jl
           JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
           LEFT JOIN journals rj ON rj.company_id = j.company_id AND rj.id = j.reversed_by_journal_id
           JOIN accounts a ON a.company_id = jl.company_id AND a.id = jl.account_id
          WHERE jl.company_id = $1
            AND (
              j.status = 'POSTED'
              OR (j.status = 'REVERSED' AND rj.posting_date > $3::date)
            )
            AND j.reversal_of_journal_id IS NULL
            AND j.source_module <> 'OPENING_BALANCE'
            AND j.posting_date BETWEEN $2::date AND $3::date
            AND a.code = '1150'
       ), 0)::text AS gl_ait_1150`,
    [companyId, from, to],
  );

  const tdsDeductedByCustomersPoisha =
    BigInt(creditsRes.rows[0]?.customer_tds ?? '0') + BigInt(creditsRes.rows[0]?.advance_ait ?? '0');
  const importAitPoisha = BigInt(creditsRes.rows[0]?.import_ait ?? '0');
  const glAit1150 = BigInt(creditsRes.rows[0]?.gl_ait_1150 ?? '0');
  const aitPaidUnderSection154Poisha =
    glAit1150 > tdsDeductedByCustomersPoisha + importAitPoisha
      ? glAit1150 - tdsDeductedByCustomersPoisha - importAitPoisha
      : 0n;

  return {
    cashPaymentsOver50kPoisha,
    cashBillCount: cRow?.cash_bills_count ?? 0,
    cashPaymentCount: cRow?.cash_payments_count ?? 0,
    pettyCashVoucherCount: cRow?.petty_cash_count ?? 0,
    accountingDepreciationPoisha,
    thirdScheduleTaxDepreciationPoisha,
    accountingPpeCarryingPoisha,
    taxBasePpePoisha,
    aitPaidUnderSection154Poisha,
    tdsDeductedByCustomersPoisha,
    importAitPoisha,
  };
}

const COMPANY_SCOPE_LABEL_EN = 'Company-wide consolidated (all branches)';
const COMPANY_SCOPE_LABEL_BN = 'কোম্পানি-ব্যাপী একীভূত (সব শাখা)';

export async function getItaSection30Audit(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<ItaSection30AuditDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  if (resolved.scope.branchScope !== 'ALL') {
    throw new AppError(
      400,
      'REPORT_BRANCH_SCOPE_UNSUPPORTED',
      'ITA 2023 corporate income tax and Section 30 audit schedules are consolidated company-level computations and do not support branch-scoped filtering.',
    );
  }
  const from = resolved.from!;
  const to = resolved.to!;
  const [facts, complianceRes] = await Promise.all([
    loadTaxLiveFacts(database, companyId, from, to),
    database.query<{
      psr_amount: string;
      psr_count: number;
      vds_amount: string;
      vds_count: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN (
           COALESCE((ptd.input_json->>'supplierPsrMissing')::boolean, false) = true
           OR COALESCE((ptd.input_json->>'supplierPsrVerified')::boolean, p.psr_verified) = false
           OR d.supplier_tin_missing = true
         ) THEN d.cost_poisha ELSE 0 END), 0)::text AS psr_amount,
         COALESCE(COUNT(*) FILTER (WHERE (
           COALESCE((ptd.input_json->>'supplierPsrMissing')::boolean, false) = true
           OR COALESCE((ptd.input_json->>'supplierPsrVerified')::boolean, p.psr_verified) = false
           OR d.supplier_tin_missing = true
         )), 0)::int AS psr_count,
         COALESCE(SUM(CASE WHEN d.vat_disallowed_poisha > 0 THEN d.vat_disallowed_poisha ELSE 0 END), 0)::text AS vds_amount,
         COALESCE(COUNT(*) FILTER (WHERE d.vat_disallowed_poisha > 0), 0)::int AS vds_count
         FROM purchase_documents d
         JOIN parties p ON p.company_id = d.company_id AND p.id = d.party_id
         LEFT JOIN journals rj ON rj.company_id = d.company_id AND rj.id = d.reversal_journal_id
         LEFT JOIN LATERAL (
           SELECT input_json
             FROM purchase_tax_decisions ptd_inner
            WHERE ptd_inner.company_id = d.company_id
              AND ptd_inner.document_id = d.id
            ORDER BY ptd_inner.created_at DESC
            LIMIT 1
         ) ptd ON true
        WHERE d.company_id = $1
          AND (
            d.status = 'POSTED'
            OR (d.status = 'REVERSED' AND COALESCE(rj.posting_date, d.reversed_at::date) > $3::date)
          )
          AND d.doc_date BETWEEN $2::date AND $3::date`,
      [companyId, from, to],
    ),
  ]);
  const compRow = complianceRes.rows[0];
  const aitSettledPoisha =
    facts.tdsDeductedByCustomersPoisha + facts.importAitPoisha + facts.aitPaidUnderSection154Poisha;
  return {
    companyId,
    branchScope: 'ALL',
    scopeLabelEn: COMPANY_SCOPE_LABEL_EN,
    scopeLabelBn: COMPANY_SCOPE_LABEL_BN,
    from,
    to,
    cashOver50kPoisha: facts.cashPaymentsOver50kPoisha.toString(),
    unverifiedPsrExpensePoisha: compRow?.psr_amount ?? '0',
    unverifiedVdsExpensePoisha: compRow?.vds_amount ?? '0',
    bookDepreciationPoisha: facts.accountingDepreciationPoisha.toString(),
    taxDepreciation3rdSchedulePoisha: facts.thirdScheduleTaxDepreciationPoisha.toString(),
    aitSettledPoisha: aitSettledPoisha.toString(),
    violations: {
      cashBillCount: facts.cashBillCount,
      cashPaymentCount: facts.cashPaymentCount,
      pettyCashVoucherCount: facts.pettyCashVoucherCount,
      unverifiedPsrBillCount: compRow?.psr_count ?? 0,
      unverifiedVdsBillCount: compRow?.vds_count ?? 0,
    },
  };
}

export async function getCorporateTaxSchedule(
  database: Queryable,
  companyId: string,
  input: CorporateTaxScheduleInput,
): Promise<CorporateTaxScheduleDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
  if (resolved.scope.branchScope !== 'ALL') {
    throw new AppError(
      400,
      'REPORT_BRANCH_SCOPE_UNSUPPORTED',
      'ITA 2023 corporate income tax and Section 30 audit schedules are consolidated company-level computations and do not support branch-scoped filtering.',
    );
  }
  const from = resolved.from!;
  const to = resolved.to!;

  const pnl = await getProfitAndLossReport(database, companyId, {
    ...input,
    from,
    to,
  });

  const accountingProfitBeforeTaxPoisha = BigInt(pnl.totals.profitBeforeTaxPoisha ?? '0');
  const revenuePoisha = BigInt(pnl.totals.revenuePoisha ?? '0');
  const investingIncomePoisha = BigInt(pnl.totals.investingIncomePoisha ?? '0');
  const grossReceiptsPoisha = revenuePoisha + investingIncomePoisha > 0n ? revenuePoisha + investingIncomePoisha : 0n;

  const facts = await loadTaxLiveFacts(database, companyId, from, to);
  const corporateTaxRateBps =
    input.corporateTaxRateBps ?? (input.entityProfile ? ENTITY_PROFILE_TAX_RATE_BPS[input.entityProfile] : undefined);

  const breakdown = computeCorporateTaxBreakdown({
    accountingProfitBeforeTaxPoisha,
    grossReceiptsPoisha,
    cashPaymentsOver50kPoisha:
      input.cashPaymentsOver50kPoisha !== undefined
        ? BigInt(input.cashPaymentsOver50kPoisha)
        : facts.cashPaymentsOver50kPoisha,
    excessPerquisitesPoisha: input.excessPerquisitesPoisha !== undefined ? BigInt(input.excessPerquisitesPoisha) : 0n,
    excessEntertainmentPoisha:
      input.excessEntertainmentPoisha !== undefined ? BigInt(input.excessEntertainmentPoisha) : 0n,
    otherInadmissiblePoisha: input.otherInadmissiblePoisha !== undefined ? BigInt(input.otherInadmissiblePoisha) : 0n,
    accountingDepreciationPoisha: facts.accountingDepreciationPoisha,
    thirdScheduleTaxDepreciationPoisha: facts.thirdScheduleTaxDepreciationPoisha,
    accountingPpeCarryingPoisha: facts.accountingPpeCarryingPoisha,
    taxBasePpePoisha: facts.taxBasePpePoisha,
    aitPaidUnderSection154Poisha: facts.aitPaidUnderSection154Poisha,
    tdsDeductedByCustomersPoisha: facts.tdsDeductedByCustomersPoisha,
    importAitPoisha: facts.importAitPoisha,
    ...(input.minimumTaxSettledFloorPoisha !== undefined
      ? { minimumTaxSettledFloorPoisha: BigInt(input.minimumTaxSettledFloorPoisha) }
      : {}),
    ...(corporateTaxRateBps !== undefined ? { corporateTaxRateBps } : {}),
    ...(input.minimumTurnoverTaxRateBps !== undefined
      ? { minimumTurnoverTaxRateBps: input.minimumTurnoverTaxRateBps }
      : {}),
  });

  return {
    companyId,
    branchScope: 'ALL',
    scopeLabelEn: COMPANY_SCOPE_LABEL_EN,
    scopeLabelBn: COMPANY_SCOPE_LABEL_BN,
    from,
    to,
    corporateTaxRateBps: breakdown.corporateTaxRateBps,
    accountingProfitBeforeTaxPoisha: breakdown.accountingProfitBeforeTaxPoisha.toString(),
    accountingProfitBeforeTaxBdt: formatPoishaAsBdt(breakdown.accountingProfitBeforeTaxPoisha),
    grossReceiptsPoisha: breakdown.grossReceiptsPoisha.toString(),
    grossReceiptsBdt: formatPoishaAsBdt(breakdown.grossReceiptsPoisha),
    section55AddBacks: {
      cashPaymentsOver50kPoisha: breakdown.section55AddBacks.cashPaymentsOver50kPoisha.toString(),
      excessPerquisitesPoisha: breakdown.section55AddBacks.excessPerquisitesPoisha.toString(),
      excessEntertainmentPoisha: breakdown.section55AddBacks.excessEntertainmentPoisha.toString(),
      otherInadmissiblePoisha: breakdown.section55AddBacks.otherInadmissiblePoisha.toString(),
      totalAddBacksPoisha: breakdown.section55AddBacks.totalAddBacksPoisha.toString(),
      totalAddBacksBdt: formatPoishaAsBdt(breakdown.section55AddBacks.totalAddBacksPoisha),
    },
    depreciationTiming: {
      accountingDepreciationPoisha: breakdown.depreciationTiming.accountingDepreciationPoisha.toString(),
      thirdScheduleTaxDepreciationPoisha: breakdown.depreciationTiming.thirdScheduleTaxDepreciationPoisha.toString(),
      netDepreciationAdjustmentPoisha: breakdown.depreciationTiming.netDepreciationAdjustmentPoisha.toString(),
      accountingPpeCarryingPoisha: breakdown.depreciationTiming.accountingPpeCarryingPoisha.toString(),
      taxBasePpePoisha: breakdown.depreciationTiming.taxBasePpePoisha.toString(),
      taxableTemporaryDifferencePoisha: breakdown.depreciationTiming.taxableTemporaryDifferencePoisha.toString(),
      deferredTaxLiabilityPoisha: breakdown.depreciationTiming.deferredTaxLiabilityPoisha.toString(),
      deferredTaxLiabilityBdt: formatPoishaAsBdt(breakdown.depreciationTiming.deferredTaxLiabilityPoisha),
    },
    taxableIncomePoisha: breakdown.taxableIncomePoisha.toString(),
    taxableIncomeBdt: formatPoishaAsBdt(breakdown.taxableIncomePoisha),
    regularCorporateTaxPoisha: breakdown.regularCorporateTaxPoisha.toString(),
    regularCorporateTaxBdt: formatPoishaAsBdt(breakdown.regularCorporateTaxPoisha),
    section163MinimumTax: {
      turnoverTaxRateBps: breakdown.section163MinimumTax.turnoverTaxRateBps,
      turnoverTaxPoisha: breakdown.section163MinimumTax.turnoverTaxPoisha.toString(),
      turnoverTaxBdt: formatPoishaAsBdt(breakdown.section163MinimumTax.turnoverTaxPoisha),
      aitSettledFloorPoisha: breakdown.section163MinimumTax.aitSettledFloorPoisha.toString(),
      aitSettledFloorBdt: formatPoishaAsBdt(breakdown.section163MinimumTax.aitSettledFloorPoisha),
      minimumTaxFloorPoisha: breakdown.section163MinimumTax.minimumTaxFloorPoisha.toString(),
      minimumTaxFloorBdt: formatPoishaAsBdt(breakdown.section163MinimumTax.minimumTaxFloorPoisha),
      minimumTaxBinding: breakdown.section163MinimumTax.minimumTaxBinding,
      bindingBasis: breakdown.section163MinimumTax.bindingBasis,
    },
    applicableCorporateTaxPoisha: breakdown.applicableCorporateTaxPoisha.toString(),
    applicableCorporateTaxBdt: formatPoishaAsBdt(breakdown.applicableCorporateTaxPoisha),
    taxCredits: {
      aitPaidUnderSection154Poisha: breakdown.taxCredits.aitPaidUnderSection154Poisha.toString(),
      tdsDeductedByCustomersPoisha: breakdown.taxCredits.tdsDeductedByCustomersPoisha.toString(),
      importAitPoisha: breakdown.taxCredits.importAitPoisha.toString(),
      totalAitAndTdsCreditPoisha: breakdown.taxCredits.totalAitAndTdsCreditPoisha.toString(),
      totalAitAndTdsCreditBdt: formatPoishaAsBdt(breakdown.taxCredits.totalAitAndTdsCreditPoisha),
    },
    netTaxPayablePoisha: breakdown.netTaxPayablePoisha.toString(),
    netTaxPayableBdt: formatPoishaAsBdt(breakdown.netTaxPayablePoisha),
  };
}
