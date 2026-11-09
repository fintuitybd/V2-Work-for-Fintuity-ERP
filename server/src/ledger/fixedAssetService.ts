import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import { postSystemJournalWithinTransaction } from './ledgerService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type FixedAssetCategory =
  | 'BUILDING'
  | 'PLANT_MACHINERY'
  | 'OFFICE_EQUIPMENT'
  | 'FURNITURE'
  | 'VEHICLES'
  | 'COMPUTERS';

export type DepreciationMethod = 'STRAIGHT_LINE' | 'REDUCING_BALANCE';
export type FixedAssetStatus = 'ACTIVE' | 'DISPOSED' | 'WRITTEN_OFF';

export interface FixedAssetDto {
  id: string;
  companyId: string;
  branchId: string | null;
  assetCode: string;
  nameEn: string;
  nameBn: string | null;
  assetCategory: FixedAssetCategory;
  acquisitionDate: string;
  originalCostPoisha: string;
  originalCostBdt: string;
  salvageValuePoisha: string;
  salvageValueBdt: string;
  usefulLifeMonths: number;
  monthsDepreciated: number;
  depreciationMethod: DepreciationMethod;
  depreciationRateBps: number;
  taxWdvRateBps: number;
  taxWdvPoisha: string;
  taxWdvBdt: string;
  assetAccountId: string;
  accumulatedDepreciationAccountId: string;
  depreciationExpenseAccountId: string;
  status: FixedAssetStatus;
  accumulatedDepreciationPoisha: string;
  accumulatedDepreciationBdt: string;
  carryingAmountPoisha: string;
  carryingAmountBdt: string;
  disposedAt: string | null;
  disposalProceedsPoisha: string | null;
  disposalProceedsBdt: string | null;
  disposalJournalId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FixedAssetSummaryDto {
  grossCostPoisha: string;
  grossCostBdt: string;
  accumulatedDepreciationPoisha: string;
  accumulatedDepreciationBdt: string;
  carryingAmountPoisha: string;
  carryingAmountBdt: string;
  taxWdvPoisha: string;
  taxWdvBdt: string;
  temporaryDifferencePoisha: string;
  temporaryDifferenceBdt: string;
  activeAssetCount: number;
  disposedAssetCount: number;
}

interface FixedAssetRow {
  id: string;
  company_id: string;
  branch_id: string | null;
  asset_code: string;
  name_en: string;
  name_bn: string | null;
  category: FixedAssetCategory;
  acquisition_date: Date;
  cost_poisha: string;
  salvage_value_poisha: string;
  useful_life_months: number;
  months_depreciated: number;
  depreciation_method: DepreciationMethod;
  depreciation_rate_bps: number;
  tax_third_schedule_rate_bps: number;
  accumulated_depreciation_poisha: string;
  tax_wdv_poisha: string;
  status: FixedAssetStatus;
  asset_account_id: string;
  accumulated_depr_account_id: string;
  depr_expense_account_id: string;
  disposed_at: Date | null;
  disposal_proceeds_poisha: string | null;
  disposal_journal_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const DEFAULT_THIRD_SCHEDULE_BPS: Record<FixedAssetCategory, number> = {
  BUILDING: 500,
  PLANT_MACHINERY: 2000,
  OFFICE_EQUIPMENT: 1000,
  FURNITURE: 1000,
  VEHICLES: 2000,
  COMPUTERS: 3000,
};

function mapAssetRow(row: FixedAssetRow): FixedAssetDto {
  const cost = BigInt(row.cost_poisha);
  const salvage = BigInt(row.salvage_value_poisha);
  const accum = BigInt(row.accumulated_depreciation_poisha);
  const carrying = cost - accum;
  const taxWdv = BigInt(row.tax_wdv_poisha);
  const proceeds = row.disposal_proceeds_poisha !== null ? BigInt(row.disposal_proceeds_poisha) : null;

  return {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    assetCode: row.asset_code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    assetCategory: row.category,
    acquisitionDate: formatDatabaseDate(row.acquisition_date),
    originalCostPoisha: cost.toString(),
    originalCostBdt: formatPoishaAsBdt(cost),
    salvageValuePoisha: salvage.toString(),
    salvageValueBdt: formatPoishaAsBdt(salvage),
    usefulLifeMonths: row.useful_life_months,
    monthsDepreciated: row.months_depreciated,
    depreciationMethod: row.depreciation_method,
    depreciationRateBps: row.depreciation_rate_bps,
    taxWdvRateBps: row.tax_third_schedule_rate_bps,
    taxWdvPoisha: taxWdv.toString(),
    taxWdvBdt: formatPoishaAsBdt(taxWdv),
    assetAccountId: row.asset_account_id,
    accumulatedDepreciationAccountId: row.accumulated_depr_account_id,
    depreciationExpenseAccountId: row.depr_expense_account_id,
    status: row.status,
    accumulatedDepreciationPoisha: accum.toString(),
    accumulatedDepreciationBdt: formatPoishaAsBdt(accum),
    carryingAmountPoisha: carrying.toString(),
    carryingAmountBdt: formatPoishaAsBdt(carrying),
    disposedAt: row.disposed_at ? formatDatabaseDate(row.disposed_at) : null,
    disposalProceedsPoisha: proceeds !== null ? proceeds.toString() : null,
    disposalProceedsBdt: proceeds !== null ? formatPoishaAsBdt(proceeds) : null,
    disposalJournalId: row.disposal_journal_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function listFixedAssets(
  database: Queryable,
  companyId: string,
): Promise<{ assets: FixedAssetDto[]; summary: FixedAssetSummaryDto }> {
  let rows: FixedAssetRow[];
  try {
    const result = await database.query<FixedAssetRow>(
      `SELECT id, company_id, branch_id, asset_code, name_en, name_bn, category,
              acquisition_date, cost_poisha::text, salvage_value_poisha::text,
              useful_life_months, months_depreciated, depreciation_method,
              depreciation_rate_bps, tax_third_schedule_rate_bps,
              accumulated_depreciation_poisha::text, tax_wdv_poisha::text,
              status, asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
              disposed_at, disposal_proceeds_poisha::text, disposal_journal_id,
              created_at, updated_at
         FROM fixed_assets
        WHERE company_id = $1
        ORDER BY acquisition_date DESC, asset_code ASC`,
      [companyId],
    );
    rows = result.rows;
  } catch (error) {
    if ((error as { code?: string }).code !== '42P01') throw error;
    rows = [];
  }

  const assets = rows.map(mapAssetRow);
  let grossCost = 0n;
  let accumDepr = 0n;
  let carrying = 0n;
  let taxWdv = 0n;
  let activeCount = 0;
  let disposedCount = 0;

  for (const asset of assets) {
    if (asset.status === 'ACTIVE') {
      activeCount += 1;
      grossCost += BigInt(asset.originalCostPoisha);
      accumDepr += BigInt(asset.accumulatedDepreciationPoisha);
      carrying += BigInt(asset.carryingAmountPoisha);
      taxWdv += BigInt(asset.taxWdvPoisha);
    } else {
      disposedCount += 1;
    }
  }

  const tempDiff = carrying - taxWdv;
  return {
    assets,
    summary: {
      grossCostPoisha: grossCost.toString(),
      grossCostBdt: formatPoishaAsBdt(grossCost),
      accumulatedDepreciationPoisha: accumDepr.toString(),
      accumulatedDepreciationBdt: formatPoishaAsBdt(accumDepr),
      carryingAmountPoisha: carrying.toString(),
      carryingAmountBdt: formatPoishaAsBdt(carrying),
      taxWdvPoisha: taxWdv.toString(),
      taxWdvBdt: formatPoishaAsBdt(taxWdv),
      temporaryDifferencePoisha: tempDiff.toString(),
      temporaryDifferenceBdt: formatPoishaAsBdt(tempDiff),
      activeAssetCount: activeCount,
      disposedAssetCount: disposedCount,
    },
  };
}

export async function createFixedAsset(
  pool: Pool,
  input: {
    organisationId: string;
    companyId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    assetCode: string;
    nameEn: string;
    nameBn?: string | null;
    assetCategory: FixedAssetCategory;
    acquisitionDate: string;
    originalCostBdt: string;
    salvageValueBdt?: string;
    usefulLifeMonths: number;
    depreciationMethod: DepreciationMethod;
    depreciationRateBps: number;
    taxWdvRateBps?: number;
    branchId?: string | null;
    assetAccountId: string;
    accumulatedDepreciationAccountId: string;
    depreciationExpenseAccountId: string;
  },
): Promise<{ asset: FixedAssetDto }> {
  if (!isValidIsoDate(input.acquisitionDate)) {
    throw new AppError(400, 'INVALID_ACQUISITION_DATE', 'Acquisition date must be a valid YYYY-MM-DD date.');
  }
  const costPoisha = parseBdtToPoisha(input.originalCostBdt);
  const salvagePoisha = input.salvageValueBdt ? parseBdtToPoisha(input.salvageValueBdt) : 0n;
  if (costPoisha === null || costPoisha <= 0n) {
    throw new AppError(400, 'INVALID_ASSET_COST', 'Original cost must be greater than zero.');
  }
  if (salvagePoisha === null || salvagePoisha < 0n || salvagePoisha >= costPoisha) {
    throw new AppError(400, 'INVALID_SALVAGE_VALUE', 'Salvage value must be non-negative and less than original cost.');
  }
  const taxRateBps = input.taxWdvRateBps ?? DEFAULT_THIRD_SCHEDULE_BPS[input.assetCategory] ?? 1000;

  return withTransaction(pool, async (client) => {
    const inserted = await client.query<FixedAssetRow>(
      `INSERT INTO fixed_assets (
         company_id, branch_id, asset_code, name_en, name_bn, category, acquisition_date,
         cost_poisha, salvage_value_poisha, useful_life_months, months_depreciated,
         depreciation_method, depreciation_rate_bps, tax_third_schedule_rate_bps,
         accumulated_depreciation_poisha, tax_wdv_poisha, status,
         asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$13,0,$8,'ACTIVE',$14,$15,$16,$17)
       RETURNING id, company_id, branch_id, asset_code, name_en, name_bn, category,
                 acquisition_date, cost_poisha::text, salvage_value_poisha::text,
                 useful_life_months, months_depreciated, depreciation_method,
                 depreciation_rate_bps, tax_third_schedule_rate_bps,
                 accumulated_depreciation_poisha::text, tax_wdv_poisha::text,
                 status, asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
                 disposed_at, disposal_proceeds_poisha::text, disposal_journal_id,
                 created_at, updated_at`,
      [
        input.companyId,
        input.branchId ?? null,
        input.assetCode.trim(),
        input.nameEn.trim(),
        input.nameBn?.trim() || null,
        input.assetCategory,
        input.acquisitionDate,
        costPoisha.toString(),
        salvagePoisha.toString(),
        input.usefulLifeMonths,
        input.depreciationMethod,
        input.depreciationRateBps,
        taxRateBps,
        input.assetAccountId,
        input.accumulatedDepreciationAccountId,
        input.depreciationExpenseAccountId,
        input.actorUserId,
      ],
    );
    const row = inserted.rows[0];
    if (!row) throw new AppError(500, 'FIXED_ASSET_CREATE_FAILED', 'Could not create fixed asset.');

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'fixed_asset.created',
      entityType: 'fixed_asset',
      entityId: row.id,
      before: null,
      after: { assetCode: row.asset_code, costPoisha: costPoisha.toString() },
      reason: 'Registered fixed asset in IAS 16 / Third Schedule register.',
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { asset: mapAssetRow(row) };
  });
}

export async function runFixedAssetDepreciation(
  pool: Pool,
  input: {
    organisationId: string;
    companyId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    periodId: string;
    runDate?: string;
  },
) {
  return withTransaction(pool, async (client) => {
    const periodRes = await client.query<{ id: string; code: string; end_date: Date; status: string }>(
      `SELECT id, code, end_date, status FROM periods WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.periodId],
    );
    const period = periodRes.rows[0];
    if (!period) throw new AppError(404, 'PERIOD_NOT_FOUND', 'Accounting period not found.');
    if (period.status !== 'OPEN') {
      throw new AppError(409, 'PERIOD_NOT_OPEN', `Period ${period.code} is ${period.status}.`);
    }

    const existingRun = await client.query<{ id: string }>(
      `SELECT id FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND period_id = $2`,
      [input.companyId, input.periodId],
    );
    if (existingRun.rows[0]) {
      throw new AppError(409, 'DEPRECIATION_ALREADY_RUN', `Depreciation has already been posted for period ${period.code}.`);
    }

    const assetsRes = await client.query<FixedAssetRow>(
      `SELECT id, company_id, branch_id, asset_code, name_en, name_bn, category,
              acquisition_date, cost_poisha::text, salvage_value_poisha::text,
              useful_life_months, months_depreciated, depreciation_method,
              depreciation_rate_bps, tax_third_schedule_rate_bps,
              accumulated_depreciation_poisha::text, tax_wdv_poisha::text,
              status, asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
              disposed_at, disposal_proceeds_poisha::text, disposal_journal_id,
              created_at, updated_at
         FROM fixed_assets
        WHERE company_id = $1 AND status = 'ACTIVE'
        FOR UPDATE`,
      [input.companyId],
    );

    const postingDate = input.runDate && isValidIsoDate(input.runDate) ? input.runDate : formatDatabaseDate(period.end_date);
    let totalIfrsDepr = 0n;
    let totalTaxDepr = 0n;
    let processed = 0;
    const journalLines: Array<{
      accountId: string;
      debit: string;
      credit: string;
      memo: string;
    }> = [];

    for (const asset of assetsRes.rows) {
      const cost = BigInt(asset.cost_poisha);
      const salvage = BigInt(asset.salvage_value_poisha);
      const accum = BigInt(asset.accumulated_depreciation_poisha);
      const remaining = cost - salvage - accum;
      if (remaining <= 0n) continue;

      const rawMonthly =
        asset.depreciation_method === 'REDUCING_BALANCE'
          ? ((cost - accum) * BigInt(asset.depreciation_rate_bps)) / 120000n
          : (cost - salvage) / BigInt(asset.useful_life_months);
      const monthlyIfrs = rawMonthly > remaining ? remaining : rawMonthly > 0n ? rawMonthly : 1n;

      const taxWdv = BigInt(asset.tax_wdv_poisha);
      const monthlyTax = (taxWdv * BigInt(asset.tax_third_schedule_rate_bps)) / 120000n;
      const clampedTax = monthlyTax > taxWdv ? taxWdv : monthlyTax;

      await client.query(
        `UPDATE fixed_assets
            SET accumulated_depreciation_poisha = accumulated_depreciation_poisha + $3,
                tax_wdv_poisha = GREATEST(0, tax_wdv_poisha - $4),
                months_depreciated = months_depreciated + 1,
                updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, asset.id, monthlyIfrs.toString(), clampedTax.toString()],
      );

      journalLines.push(
        {
          accountId: asset.depr_expense_account_id,
          debit: formatPoishaAsBdt(monthlyIfrs),
          credit: '0',
          memo: `IAS 16 depreciation — ${asset.asset_code} (${asset.name_en})`,
        },
        {
          accountId: asset.accumulated_depr_account_id,
          debit: '0',
          credit: formatPoishaAsBdt(monthlyIfrs),
          memo: `Accumulated depreciation — ${asset.asset_code}`,
        },
      );

      totalIfrsDepr += monthlyIfrs;
      totalTaxDepr += clampedTax;
      processed += 1;
    }

    if (processed === 0 || totalIfrsDepr <= 0n) {
      throw new AppError(409, 'NO_DEPRECIABLE_ASSETS', 'No active assets with remaining depreciable balance were found.');
    }

    const postedJournal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: postingDate,
      sourceModule: 'FIXED_ASSETS',
      sourceDocId: null,
      sourceDocRef: `DEPR-${period.code}`,
      narration: `Monthly IAS 16 fixed asset depreciation run for period ${period.code}`,
      narrationBn: null,
      lines: journalLines,
    });

    const tempDiff = totalIfrsDepr - totalTaxDepr;
    const runInserted = await client.query<{ id: string }>(
      `INSERT INTO fixed_asset_depreciation_runs (
         company_id, period_id, posting_date, asset_count,
         total_ifrs_depr_poisha, total_tax_depr_poisha, temporary_difference_poisha,
         journal_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        input.companyId,
        input.periodId,
        postingDate,
        processed,
        totalIfrsDepr.toString(),
        totalTaxDepr.toString(),
        tempDiff.toString(),
        postedJournal.id,
        input.actorUserId,
      ],
    );

    const runId = runInserted.rows[0]?.id ?? postedJournal.id;
    return {
      run: {
        id: runId,
        companyId: input.companyId,
        periodId: input.periodId,
        runDate: postingDate,
        totalDepreciationPoisha: totalIfrsDepr.toString(),
        totalDepreciationBdt: formatPoishaAsBdt(totalIfrsDepr),
        journalId: postedJournal.id,
        status: 'POSTED' as const,
      },
      journalId: postedJournal.id,
      journalNumber: postedJournal.journalNumber,
      totalDepreciationPoisha: totalIfrsDepr.toString(),
      totalDepreciationBdt: formatPoishaAsBdt(totalIfrsDepr),
      assetsProcessed: processed,
    };
  });
}

export async function disposeFixedAsset(
  pool: Pool,
  input: {
    organisationId: string;
    companyId: string;
    assetId: string;
    actorUserId: string;
    sessionId: string;
    ip: string;
    userAgent: string | null;
    requestId: string;
    disposalDate: string;
    proceedsBdt: string;
    bankAccountId: string;
    gainAccountId?: string;
    lossAccountId?: string;
    notes?: string;
  },
) {
  if (!isValidIsoDate(input.disposalDate)) {
    throw new AppError(400, 'INVALID_DISPOSAL_DATE', 'Disposal date must be YYYY-MM-DD.');
  }
  const proceedsPoisha = parseBdtToPoisha(input.proceedsBdt);
  if (proceedsPoisha === null || proceedsPoisha < 0n) {
    throw new AppError(400, 'INVALID_DISPOSAL_PROCEEDS', 'Disposal proceeds must be a valid non-negative BDT amount.');
  }

  return withTransaction(pool, async (client) => {
    const assetRes = await client.query<FixedAssetRow>(
      `SELECT id, company_id, branch_id, asset_code, name_en, name_bn, category,
              acquisition_date, cost_poisha::text, salvage_value_poisha::text,
              useful_life_months, months_depreciated, depreciation_method,
              depreciation_rate_bps, tax_third_schedule_rate_bps,
              accumulated_depreciation_poisha::text, tax_wdv_poisha::text,
              status, asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
              disposed_at, disposal_proceeds_poisha::text, disposal_journal_id,
              created_at, updated_at
         FROM fixed_assets
        WHERE company_id = $1 AND id = $2
        FOR UPDATE`,
      [input.companyId, input.assetId],
    );
    const asset = assetRes.rows[0];
    if (!asset) throw new AppError(404, 'FIXED_ASSET_NOT_FOUND', 'Fixed asset not found.');
    if (asset.status !== 'ACTIVE') {
      throw new AppError(409, 'FIXED_ASSET_NOT_ACTIVE', 'Only an ACTIVE asset can be disposed.');
    }

    const cost = BigInt(asset.cost_poisha);
    const accum = BigInt(asset.accumulated_depreciation_poisha);
    const carrying = cost - accum;
    const netDiff = proceedsPoisha - carrying;
    const isGain = netDiff >= 0n;
    const taxWdv = BigInt(asset.tax_wdv_poisha);
    const balancingCharge = proceedsPoisha > taxWdv ? (proceedsPoisha > cost ? cost - taxWdv : proceedsPoisha - taxWdv) : 0n;
    const capitalGain = proceedsPoisha > cost ? proceedsPoisha - cost : 0n;

    const lines: Array<{ accountId: string; debit: string; credit: string; memo: string }> = [];
    if (proceedsPoisha > 0n) {
      lines.push({
        accountId: input.bankAccountId,
        debit: formatPoishaAsBdt(proceedsPoisha),
        credit: '0',
        memo: `Disposal proceeds — ${asset.asset_code}`,
      });
    }
    if (accum > 0n) {
      lines.push({
        accountId: asset.accumulated_depr_account_id,
        debit: formatPoishaAsBdt(accum),
        credit: '0',
        memo: `Derecognize accumulated depreciation — ${asset.asset_code}`,
      });
    }
    lines.push({
      accountId: asset.asset_account_id,
      debit: '0',
      credit: formatPoishaAsBdt(cost),
      memo: `Derecognize original asset cost — ${asset.asset_code}`,
    });

    if (netDiff > 0n) {
      lines.push({
        accountId: input.gainAccountId ?? asset.depr_expense_account_id,
        debit: '0',
        credit: formatPoishaAsBdt(netDiff),
        memo: `Gain on disposal — ${asset.asset_code}`,
      });
    } else if (netDiff < 0n) {
      lines.push({
        accountId: input.lossAccountId ?? asset.depr_expense_account_id,
        debit: formatPoishaAsBdt(-netDiff),
        credit: '0',
        memo: `Loss on disposal — ${asset.asset_code}`,
      });
    }

    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: input.disposalDate,
      sourceModule: 'FIXED_ASSETS',
      sourceDocId: asset.id,
      sourceDocRef: asset.asset_code,
      narration: input.notes?.trim() || `Disposal of fixed asset ${asset.asset_code} (${asset.name_en})`,
      narrationBn: null,
      lines,
    });

    const updated = await client.query<FixedAssetRow>(
      `UPDATE fixed_assets
          SET status = 'DISPOSED',
              disposed_at = $3,
              disposal_proceeds_poisha = $4,
              disposal_gain_loss_poisha = $5,
              disposal_journal_id = $6,
              updated_at = now()
        WHERE company_id = $1 AND id = $2
        RETURNING id, company_id, branch_id, asset_code, name_en, name_bn, category,
                  acquisition_date, cost_poisha::text, salvage_value_poisha::text,
                  useful_life_months, months_depreciated, depreciation_method,
                  depreciation_rate_bps, tax_third_schedule_rate_bps,
                  accumulated_depreciation_poisha::text, tax_wdv_poisha::text,
                  status, asset_account_id, accumulated_depr_account_id, depr_expense_account_id,
                  disposed_at, disposal_proceeds_poisha::text, disposal_journal_id,
                  created_at, updated_at`,
      [
        input.companyId,
        input.assetId,
        input.disposalDate,
        proceedsPoisha.toString(),
        netDiff.toString(),
        journal.id,
      ],
    );

    const updatedRow = updated.rows[0]!;
    return {
      asset: mapAssetRow(updatedRow),
      journalId: journal.id,
      journalNumber: journal.journalNumber,
      netDifferencePoisha: netDiff.toString(),
      netDifferenceBdt: formatPoishaAsBdt(netDiff < 0n ? -netDiff : netDiff),
      isGain,
      balancingChargePoisha: balancingCharge.toString(),
      balancingChargeBdt: formatPoishaAsBdt(balancingCharge),
      capitalGainPoisha: capitalGain.toString(),
      capitalGainBdt: formatPoishaAsBdt(capitalGain),
    };
  });
}
