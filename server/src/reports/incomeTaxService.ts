import type { Pool, PoolClient } from 'pg';
import { formatPoishaAsBdt } from '../company/money.ts';
import { resolveRangeScope, type ReportScopeInput } from './common.ts';
import { getProfitAndLossReport } from './statements.ts';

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

function mulBpsRoundHalfUp(amountPoisha: bigint, bps: number): bigint {
  if (amountPoisha <= 0n || bps <= 0) return 0n;
  return (amountPoisha * BigInt(bps) + 5000n) / 10000n;
}

/**
 * Pure ITA 2023 Corporate Income Tax & IAS 12 Deferred Tax calculation engine:
 * - Section 55/56 inadmissible deductions (cash payments > BDT 50,000, excess perquisites, entertainment)
 * - 3rd Schedule Tax Depreciation vs. IAS 16 Accounting Depreciation
 * - Section 163 Minimum Tax Floor: MAX(Regular Corporate Tax, AIT/TDS settled floor, 0.60% Gross Receipts Turnover Tax)
 */
export function computeCorporateTaxBreakdown(input: CorporateTaxInput): CorporateTaxBreakdown {
  const corporateTaxRateBps = input.corporateTaxRateBps ?? 2750; // 27.50% non-public company standard rate
  const turnoverTaxRateBps = input.minimumTurnoverTaxRateBps ?? 60; // 0.60% under ITA 2023 s.163

  const cashPaymentsOver50kPoisha = input.cashPaymentsOver50kPoisha ?? 0n;
  const excessPerquisitesPoisha = input.excessPerquisitesPoisha ?? 0n;
  const excessEntertainmentPoisha = input.excessEntertainmentPoisha ?? 0n;
  const otherInadmissiblePoisha = input.otherInadmissiblePoisha ?? 0n;
  const totalAddBacksPoisha =
    cashPaymentsOver50kPoisha +
    excessPerquisitesPoisha +
    excessEntertainmentPoisha +
    otherInadmissiblePoisha;

  const accountingDepreciationPoisha = input.accountingDepreciationPoisha ?? 0n;
  const thirdScheduleTaxDepreciationPoisha = input.thirdScheduleTaxDepreciationPoisha ?? 0n;
  const netDepreciationAdjustmentPoisha =
    accountingDepreciationPoisha - thirdScheduleTaxDepreciationPoisha;

  const accountingPpeCarryingPoisha = input.accountingPpeCarryingPoisha ?? 0n;
  const taxBasePpePoisha = input.taxBasePpePoisha ?? 0n;
  const taxableTemporaryDifferencePoisha =
    accountingPpeCarryingPoisha - taxBasePpePoisha;
  const deferredTaxLiabilityPoisha =
    taxableTemporaryDifferencePoisha >= 0n
      ? mulBpsRoundHalfUp(taxableTemporaryDifferencePoisha, corporateTaxRateBps)
      : -mulBpsRoundHalfUp(-taxableTemporaryDifferencePoisha, corporateTaxRateBps);

  const taxableIncomePoisha =
    input.accountingProfitBeforeTaxPoisha +
    totalAddBacksPoisha +
    netDepreciationAdjustmentPoisha;

  const regularCorporateTaxPoisha =
    taxableIncomePoisha > 0n
      ? mulBpsRoundHalfUp(taxableIncomePoisha, corporateTaxRateBps)
      : 0n;

  const grossReceiptsPoisha = input.grossReceiptsPoisha > 0n ? input.grossReceiptsPoisha : 0n;
  const turnoverTaxPoisha = mulBpsRoundHalfUp(grossReceiptsPoisha, turnoverTaxRateBps);

  const aitPaidUnderSection154Poisha = input.aitPaidUnderSection154Poisha ?? 0n;
  const tdsDeductedByCustomersPoisha = input.tdsDeductedByCustomersPoisha ?? 0n;
  const importAitPoisha = input.importAitPoisha ?? 0n;
  const totalAitAndTdsCreditPoisha =
    aitPaidUnderSection154Poisha + tdsDeductedByCustomersPoisha + importAitPoisha;

  const aitSettledFloorPoisha =
    input.minimumTaxSettledFloorPoisha ??
    tdsDeductedByCustomersPoisha + importAitPoisha;

  const minimumTaxFloorPoisha =
    aitSettledFloorPoisha >= turnoverTaxPoisha ? aitSettledFloorPoisha : turnoverTaxPoisha;

  let applicableCorporateTaxPoisha = regularCorporateTaxPoisha;
  let bindingBasis: 'REGULAR_TAX' | 'SECTION_163_AIT_FLOOR' | 'SECTION_163_TURNOVER_TAX' =
    'REGULAR_TAX';

  if (minimumTaxFloorPoisha > regularCorporateTaxPoisha) {
    applicableCorporateTaxPoisha = minimumTaxFloorPoisha;
    bindingBasis =
      aitSettledFloorPoisha >= turnoverTaxPoisha
        ? 'SECTION_163_AIT_FLOOR'
        : 'SECTION_163_TURNOVER_TAX';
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

export async function getCorporateTaxSchedule(
  database: Queryable,
  companyId: string,
  input: ReportScopeInput,
): Promise<CorporateTaxScheduleDto> {
  const resolved = await resolveRangeScope(database, companyId, input);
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
  const grossReceiptsPoisha =
    revenuePoisha + investingIncomePoisha > 0n ? revenuePoisha + investingIncomePoisha : 0n;

  // Section 55(m): Cash payments exceeding BDT 50,000 (5,000,000 Poisha) for business expenses/purchases
  const cashOver50kRes = await database.query<{ amount: string }>(
    `SELECT COALESCE(SUM(d.cost_poisha), 0)::text AS amount
       FROM purchase_documents d
      WHERE d.company_id = $1
        AND d.status = 'POSTED'
        AND d.payment_method = 'CASH'
        AND d.doc_date BETWEEN $2::date AND $3::date
        AND d.gross_poisha > 5000000`,
    [companyId, from, to],
  );
  const cashPaymentsOver50kPoisha = BigInt(cashOver50kRes.rows[0]?.amount ?? '0');

  // Accounting depreciation vs 3rd Schedule Tax Depreciation
  const depRes = await database.query<{
    acct_dep: string;
    carrying_poisha: string;
    cost_poisha: string;
  }>(
    `SELECT
       COALESCE((
         SELECT SUM(dl.depreciation_poisha)
           FROM asset_depreciation_lines dl
           JOIN asset_depreciation_runs dr ON dr.company_id = dl.company_id AND dr.id = dl.run_id
          WHERE dl.company_id = $1
            AND dr.status = 'POSTED'
            AND dr.run_date BETWEEN $2::date AND $3::date
       ), 0)::text AS acct_dep,
       COALESCE((
         SELECT SUM(fa.acquisition_cost_poisha - fa.accumulated_depreciation_poisha)
           FROM fixed_assets fa
          WHERE fa.company_id = $1 AND fa.status = 'ACTIVE'
       ), 0)::text AS carrying_poisha,
       COALESCE((
         SELECT SUM(fa.acquisition_cost_poisha)
           FROM fixed_assets fa
          WHERE fa.company_id = $1 AND fa.status = 'ACTIVE'
       ), 0)::text AS cost_poisha`,
    [companyId, from, to],
  );
  const accountingDepreciationPoisha = BigInt(depRes.rows[0]?.acct_dep ?? '0');
  const accountingPpeCarryingPoisha = BigInt(depRes.rows[0]?.carrying_poisha ?? '0');
  const totalFixedAssetCostPoisha = BigInt(depRes.rows[0]?.cost_poisha ?? '0');
  // 3rd Schedule accelerated tax depreciation (20% standard machinery/IT allowance when assets exist)
  const thirdScheduleTaxDepreciationPoisha =
    totalFixedAssetCostPoisha > 0n
      ? (totalFixedAssetCostPoisha * 2000n) / 10000n
      : accountingDepreciationPoisha;
  const taxBasePpePoisha =
    accountingPpeCarryingPoisha >= thirdScheduleTaxDepreciationPoisha - accountingDepreciationPoisha &&
    thirdScheduleTaxDepreciationPoisha > accountingDepreciationPoisha
      ? accountingPpeCarryingPoisha - (thirdScheduleTaxDepreciationPoisha - accountingDepreciationPoisha)
      : accountingPpeCarryingPoisha;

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
          WHERE sr.company_id = $1 AND sr.status = 'POSTED'
            AND sr.receipt_date BETWEEN $2::date AND $3::date
       ), 0)::text AS customer_tds,
       COALESCE((
         SELECT SUM(ca.ait_deducted_poisha)
           FROM customer_advances ca
          WHERE ca.company_id = $1 AND ca.status <> 'REVERSED'
            AND ca.advance_date BETWEEN $2::date AND $3::date
       ), 0)::text AS advance_ait,
       COALESCE((
         SELECT SUM(pd.ait_import_poisha)
           FROM purchase_documents pd
          WHERE pd.company_id = $1 AND pd.status = 'POSTED'
            AND pd.doc_date BETWEEN $2::date AND $3::date
       ), 0)::text AS import_ait,
       COALESCE((
         SELECT SUM(jl.debit_poisha - jl.credit_poisha)
           FROM journal_lines jl
           JOIN journals j ON j.company_id = jl.company_id AND j.id = jl.journal_id
           JOIN accounts a ON a.company_id = jl.company_id AND a.id = jl.account_id
          WHERE jl.company_id = $1
            AND j.status = 'POSTED'
            AND j.posting_date BETWEEN $2::date AND $3::date
            AND a.code = '1150'
       ), 0)::text AS gl_ait_1150`,
    [companyId, from, to],
  );

  const tdsDeductedByCustomersPoisha =
    BigInt(creditsRes.rows[0]?.customer_tds ?? '0') +
    BigInt(creditsRes.rows[0]?.advance_ait ?? '0');
  const importAitPoisha = BigInt(creditsRes.rows[0]?.import_ait ?? '0');
  const glAit1150 = BigInt(creditsRes.rows[0]?.gl_ait_1150 ?? '0');
  const aitPaidUnderSection154Poisha =
    glAit1150 > tdsDeductedByCustomersPoisha + importAitPoisha
      ? glAit1150 - tdsDeductedByCustomersPoisha - importAitPoisha
      : 0n;

  const breakdown = computeCorporateTaxBreakdown({
    accountingProfitBeforeTaxPoisha,
    grossReceiptsPoisha,
    cashPaymentsOver50kPoisha,
    accountingDepreciationPoisha,
    thirdScheduleTaxDepreciationPoisha,
    accountingPpeCarryingPoisha,
    taxBasePpePoisha,
    aitPaidUnderSection154Poisha,
    tdsDeductedByCustomersPoisha,
    importAitPoisha,
  });

  return {
    companyId,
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
      accountingDepreciationPoisha:
        breakdown.depreciationTiming.accountingDepreciationPoisha.toString(),
      thirdScheduleTaxDepreciationPoisha:
        breakdown.depreciationTiming.thirdScheduleTaxDepreciationPoisha.toString(),
      netDepreciationAdjustmentPoisha:
        breakdown.depreciationTiming.netDepreciationAdjustmentPoisha.toString(),
      accountingPpeCarryingPoisha:
        breakdown.depreciationTiming.accountingPpeCarryingPoisha.toString(),
      taxBasePpePoisha: breakdown.depreciationTiming.taxBasePpePoisha.toString(),
      taxableTemporaryDifferencePoisha:
        breakdown.depreciationTiming.taxableTemporaryDifferencePoisha.toString(),
      deferredTaxLiabilityPoisha:
        breakdown.depreciationTiming.deferredTaxLiabilityPoisha.toString(),
      deferredTaxLiabilityBdt: formatPoishaAsBdt(
        breakdown.depreciationTiming.deferredTaxLiabilityPoisha,
      ),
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
      aitPaidUnderSection154Poisha:
        breakdown.taxCredits.aitPaidUnderSection154Poisha.toString(),
      tdsDeductedByCustomersPoisha:
        breakdown.taxCredits.tdsDeductedByCustomersPoisha.toString(),
      importAitPoisha: breakdown.taxCredits.importAitPoisha.toString(),
      totalAitAndTdsCreditPoisha:
        breakdown.taxCredits.totalAitAndTdsCreditPoisha.toString(),
      totalAitAndTdsCreditBdt: formatPoishaAsBdt(
        breakdown.taxCredits.totalAitAndTdsCreditPoisha,
      ),
    },
    netTaxPayablePoisha: breakdown.netTaxPayablePoisha.toString(),
    netTaxPayableBdt: formatPoishaAsBdt(breakdown.netTaxPayablePoisha),
  };
}
