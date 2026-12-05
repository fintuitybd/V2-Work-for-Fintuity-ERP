import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withReadOnlySnapshot, withTransaction } from '../db/transaction.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha } from '../company/money.ts';
import {
  MAX_JOURNAL_LINES,
  postSystemJournalWithinTransaction,
  reverseJournalWithinTransaction,
  type LedgerAuditContext,
} from './ledgerService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export type FixedAssetCategory =
  'BUILDING' | 'PLANT_MACHINERY' | 'OFFICE_EQUIPMENT' | 'FURNITURE' | 'VEHICLES' | 'COMPUTERS';

export type DepreciationMethod = 'STRAIGHT_LINE' | 'REDUCING_BALANCE' | 'WRITTEN_DOWN_VALUE';
export type FixedAssetStatus = 'ACTIVE' | 'FULLY_DEPRECIATED' | 'DISPOSED' | 'WRITTEN_OFF';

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
  fullyDepreciatedAssetCount: number;
  disposedAssetCount: number;
  writtenOffAssetCount: number;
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

// General classes in Third Schedule Part 1, paragraph 4. Use an explicit override for
// special classes such as factory buildings, vehicles plying for hire, and historical dates.
// Official text: https://nbr.gov.bd/uploads/acts/Income_tax_act_2023.pdf
const fixedAssetTaxRatePolicy = {
  effectiveFrom: '2023-06-22',
  source: 'Income Tax Act, 2023, Third Schedule, Part 1, paragraph 4',
  ratesBps: {
    BUILDING: 500,
    PLANT_MACHINERY: 1000,
    OFFICE_EQUIPMENT: 1000,
    FURNITURE: 1000,
    VEHICLES: 1000,
    COMPUTERS: 2500,
  } satisfies Record<FixedAssetCategory, number>,
};

interface DepreciationAccounts {
  asset_account_id: string;
  accumulated_depr_account_id: string;
  depr_expense_account_id: string;
}

interface AssetGlAccount {
  id: string;
  code: string;
  name_en: string;
  account_type: string;
  sub_category: string;
  control_subledger: string;
}

async function loadAssetGlAccounts(database: Queryable, companyId: string, mappings: DepreciationAccounts[]) {
  const ids = [
    ...new Set(
      mappings.flatMap((asset) => [
        asset.asset_account_id,
        asset.accumulated_depr_account_id,
        asset.depr_expense_account_id,
      ]),
    ),
  ];
  if (!ids.length) return new Map<string, AssetGlAccount>();
  const { rows } = await database.query<AssetGlAccount>(
    `SELECT id, code, name_en, account_type, sub_category, control_subledger
       FROM accounts WHERE company_id = $1 AND id = ANY($2::uuid[]) AND is_active`,
    [companyId, ids],
  );
  return new Map(rows.map((account) => [account.id, account]));
}

function validateAssetGlAccounts(
  accounts: Map<string, AssetGlAccount>,
  mapping: DepreciationAccounts,
  assetCode: string,
) {
  const cost = accounts.get(mapping.asset_account_id);
  const contra = accounts.get(mapping.accumulated_depr_account_id);
  const expense = accounts.get(mapping.depr_expense_account_id);
  const isFixedAsset = (account: AssetGlAccount | undefined) =>
    account?.account_type === 'ASSET' &&
    account.sub_category === 'NON_CURRENT_ASSET' &&
    ['NONE', 'FIXED_ASSETS'].includes(account.control_subledger);

  if (!cost || !isFixedAsset(cost)) {
    throw new AppError(
      400,
      'INVALID_FIXED_ASSET_COST_ACCOUNT',
      `Asset ${assetCode} needs an active non-current asset cost account.`,
    );
  }
  if (!contra || !isFixedAsset(contra) || contra.id === cost.id) {
    throw new AppError(
      400,
      'INVALID_FIXED_ASSET_CONTRA_ACCOUNT',
      `Asset ${assetCode} needs a separate active non-current asset account for accumulated depreciation.`,
    );
  }
  if (!expense || expense.account_type !== 'EXPENSE' || expense.control_subledger !== 'NONE') {
    throw new AppError(
      400,
      'INVALID_FIXED_ASSET_EXPENSE_ACCOUNT',
      `Asset ${assetCode} needs an active depreciation expense account.`,
    );
  }
  return { contra, expense };
}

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
): Promise<{ assets: FixedAssetDto[]; summary: FixedAssetSummaryDto; taxRatePolicy: typeof fixedAssetTaxRatePolicy }> {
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
  let fullyDepreciatedCount = 0;
  let disposedCount = 0;
  let writtenOffCount = 0;

  for (const asset of assets) {
    if (asset.status === 'ACTIVE' || asset.status === 'FULLY_DEPRECIATED') {
      if (asset.status === 'ACTIVE') {
        activeCount += 1;
      } else {
        fullyDepreciatedCount += 1;
      }
      grossCost += BigInt(asset.originalCostPoisha);
      accumDepr += BigInt(asset.accumulatedDepreciationPoisha);
      carrying += BigInt(asset.carryingAmountPoisha);
      taxWdv += BigInt(asset.taxWdvPoisha);
    } else if (asset.status === 'DISPOSED') {
      disposedCount += 1;
    } else if (asset.status === 'WRITTEN_OFF') {
      writtenOffCount += 1;
    }
  }

  const tempDiff = carrying - taxWdv;
  return {
    assets,
    taxRatePolicy: fixedAssetTaxRatePolicy,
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
      fullyDepreciatedAssetCount: fullyDepreciatedCount,
      disposedAssetCount: disposedCount,
      writtenOffAssetCount: writtenOffCount,
    },
  };
}

async function lockFixedAssetCompany(client: Queryable, companyId: string) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`fixed-assets:${companyId}`]);
}

async function assertAssetDate(client: Queryable, companyId: string, date: string, allowAfterSameDayRun = false) {
  const period = await client.query<{ status: string }>(
    'SELECT status FROM periods WHERE company_id = $1 AND $2::date BETWEEN start_date AND end_date FOR UPDATE',
    [companyId, date],
  );
  if (period.rows.some((row) => row.status !== 'OPEN')) {
    throw new AppError(409, 'PERIOD_NOT_OPEN', 'The effective period is closed or locked.');
  }
  const run = await client.query(
    `SELECT 1 FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND reversed_at IS NULL
      AND posting_date ${allowAfterSameDayRun ? '>' : '>='} $2::date LIMIT 1`,
    [companyId, date],
  );
  if (run.rows.length) {
    throw new AppError(409, 'FIXED_ASSET_CHRONOLOGY', 'Choose an effective date after the last depreciation run.');
  }
}

async function assertPriorDepreciation(client: Queryable, companyId: string, date: string) {
  const { rows } = await client.query<{ code: string }>(
    `SELECT p.code FROM periods p
      WHERE p.company_id = $1 AND p.end_date < $2::date
        AND NOT EXISTS (SELECT 1 FROM fixed_asset_depreciation_runs r WHERE r.company_id = p.company_id AND r.period_id = p.id AND r.reversed_at IS NULL)
        AND EXISTS (SELECT 1 FROM fixed_asset_balance_at(p.company_id, p.end_date) b WHERE b.gross_poisha > 0)
      ORDER BY p.end_date LIMIT 1`,
    [companyId, date],
  );
  if (rows[0]) {
    throw new AppError(
      409,
      'FIXED_ASSET_PRIOR_PERIOD_REQUIRED',
      `Record depreciation or no activity for ${rows[0].code} first.`,
    );
  }
}

async function recordAssetMovement(
  client: Queryable,
  asset: FixedAssetRow,
  movement: {
    type: 'REGISTRATION' | 'ACQUISITION' | 'OPENING' | 'DISPOSAL';
    date: string;
    actor: string;
    journalId?: string;
  },
) {
  const removed = movement.type === 'DISPOSAL';
  await client.query(
    `INSERT INTO fixed_asset_movements
       (company_id, asset_id, effective_date, movement_type, gross_poisha, accumulated_poisha, tax_wdv_poisha,
        months_depreciated, journal_id, actor_user_id, policy)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      asset.company_id,
      asset.id,
      movement.date,
      movement.type,
      removed ? '0' : asset.cost_poisha,
      removed ? '0' : asset.accumulated_depreciation_poisha,
      removed ? '0' : asset.tax_wdv_poisha,
      asset.months_depreciated,
      movement.journalId ?? null,
      movement.actor,
      {
        method: asset.depreciation_method,
        bookRateBps: asset.depreciation_rate_bps,
        taxRateBps: asset.tax_third_schedule_rate_bps,
        lifeMonths: asset.useful_life_months,
      },
    ],
  );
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
    importRow?: boolean;
    voucherJournalId?: string;
    opening?: { accumulatedBdt: string; taxWdvBdt: string; monthsDepreciated: number };
  },
): Promise<{ asset: FixedAssetDto; replayed?: true }> {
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
  const taxRateBps =
    input.taxWdvRateBps ??
    (input.acquisitionDate >= fixedAssetTaxRatePolicy.effectiveFrom
      ? fixedAssetTaxRatePolicy.ratesBps[input.assetCategory]
      : undefined);
  if (taxRateBps === undefined) {
    throw new AppError(
      400,
      'FIXED_ASSET_TAX_RATE_REQUIRED',
      'Specify the tax WDV rate for acquisitions before the available rate policy.',
    );
  }
  const assetCode = input.assetCode.trim();
  const nameEn = input.nameEn.trim();
  const nameBn = input.nameBn?.trim() || null;
  const opening = input.opening;
  const accumulated = opening ? parseBdtToPoisha(opening.accumulatedBdt) : 0n;
  const taxWdv = opening ? parseBdtToPoisha(opening.taxWdvBdt) : costPoisha;
  const months = opening?.monthsDepreciated ?? 0;
  if (
    accumulated === null ||
    accumulated > costPoisha - salvagePoisha ||
    taxWdv === null ||
    taxWdv > costPoisha ||
    months > input.usefulLifeMonths ||
    (opening && !input.voucherJournalId)
  ) {
    throw new AppError(
      400,
      'INVALID_FIXED_ASSET_OPENING',
      'Opening balances require a posted opening voucher and valid cost, depreciation, tax WDV and life.',
    );
  }
  const importFingerprint = input.importRow
    ? createHash('sha256')
        .update(
          JSON.stringify([
            1,
            assetCode,
            nameEn,
            nameBn,
            input.assetCategory,
            input.acquisitionDate,
            costPoisha.toString(),
            salvagePoisha.toString(),
            input.usefulLifeMonths,
            input.depreciationMethod,
            input.depreciationRateBps,
            input.taxWdvRateBps ?? null,
            input.branchId ?? null,
            input.assetAccountId,
            input.accumulatedDepreciationAccountId,
            input.depreciationExpenseAccountId,
            ...(input.voucherJournalId
              ? [input.voucherJournalId, accumulated.toString(), taxWdv.toString(), months, Boolean(opening)]
              : []),
          ]),
        )
        .digest('hex')
    : null;

  return withTransaction(pool, async (client) => {
    await lockFixedAssetCompany(client, input.companyId);
    const findImportedRow = async () => {
      const {
        rows: [existing],
      } = await client.query<FixedAssetRow & { import_fingerprint: string | null }>(
        `SELECT fa.*, ae.after_json->>'importFingerprint' AS import_fingerprint
           FROM fixed_assets fa
           LEFT JOIN audit_events ae
             ON ae.company_id = fa.company_id AND ae.entity_type = 'fixed_asset'
            AND ae.entity_id = fa.id::text AND ae.action = 'fixed_asset.created'
          WHERE fa.company_id = $1 AND fa.asset_code = $2`,
        [input.companyId, assetCode],
      );
      if (existing && existing.import_fingerprint !== importFingerprint) {
        throw new AppError(
          409,
          'FIXED_ASSET_IMPORT_ROW_CONFLICT',
          `Asset code ${assetCode} already has a different registration.`,
        );
      }
      return existing;
    };
    if (importFingerprint) {
      const existing = await findImportedRow();
      if (existing) return { asset: mapAssetRow(existing), replayed: true };
    }
    const mapping = {
      asset_account_id: input.assetAccountId,
      accumulated_depr_account_id: input.accumulatedDepreciationAccountId,
      depr_expense_account_id: input.depreciationExpenseAccountId,
    };
    validateAssetGlAccounts(await loadAssetGlAccounts(client, input.companyId, [mapping]), mapping, input.assetCode);
    let effectiveDate = input.acquisitionDate;
    if (input.voucherJournalId) {
      const {
        rows: [voucher],
      } = await client.query<{ posting_date: string; source_module: string; cost: string; contra: string }>(
        `SELECT j.posting_date::text, j.source_module,
                coalesce(sum(l.debit_poisha - l.credit_poisha) FILTER (WHERE l.account_id = $3), 0)::text AS cost,
                coalesce(sum(l.credit_poisha - l.debit_poisha) FILTER (WHERE l.account_id = $4), 0)::text AS contra
           FROM journals j JOIN journal_lines l ON l.company_id = j.company_id AND l.journal_id = j.id
          WHERE j.company_id = $1 AND j.id = $2 AND j.status = 'POSTED'
            AND j.branch_id IS NOT DISTINCT FROM $5::uuid AND j.reversal_of_journal_id IS NULL
          GROUP BY j.posting_date, j.source_module`,
        [
          input.companyId,
          input.voucherJournalId,
          input.assetAccountId,
          input.accumulatedDepreciationAccountId,
          input.branchId ?? null,
        ],
      );
      const {
        rows: [used],
      } = await client.query<{ cost: string; contra: string }>(
        `SELECT coalesce(sum(m.gross_poisha) FILTER (WHERE a.asset_account_id = $3), 0)::text AS cost,
                coalesce(sum(m.accumulated_poisha) FILTER (WHERE a.accumulated_depr_account_id = $4), 0)::text AS contra
           FROM fixed_asset_movements m JOIN fixed_assets a ON a.company_id = m.company_id AND a.id = m.asset_id
          WHERE m.company_id = $1 AND m.journal_id = $2 AND m.movement_type IN ('ACQUISITION','OPENING')`,
        [input.companyId, input.voucherJournalId, input.assetAccountId, input.accumulatedDepreciationAccountId],
      );
      if (
        !voucher ||
        (voucher.source_module === 'OPENING_BALANCE') !== Boolean(opening) ||
        (opening ? voucher.posting_date < input.acquisitionDate : voucher.posting_date !== input.acquisitionDate) ||
        BigInt(voucher.cost) - BigInt(used?.cost ?? '0') < costPoisha ||
        BigInt(voucher.contra) - BigInt(used?.contra ?? '0') < accumulated
      ) {
        throw new AppError(
          409,
          'FIXED_ASSET_VOUCHER_MISMATCH',
          'The posted voucher does not cover the unallocated gross cost and accumulated depreciation on the selected accounts and branch.',
        );
      }
      effectiveDate = voucher.posting_date;
    }
    await assertAssetDate(client, input.companyId, effectiveDate);
    const inserted = await client.query<FixedAssetRow>(
      `INSERT INTO fixed_assets (
         company_id, branch_id, asset_code, name_en, name_bn, category, acquisition_date,
         cost_poisha, salvage_value_poisha, useful_life_months, months_depreciated,
         depreciation_method, depreciation_rate_bps, tax_third_schedule_rate_bps,
         accumulated_depreciation_poisha, tax_wdv_poisha, status,
         asset_account_id, accumulated_depr_account_id, depr_expense_account_id, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$18,$11,$12,$13,$19,$20,$21,$14,$15,$16,$17)
       ${importFingerprint ? 'ON CONFLICT (company_id, asset_code) DO NOTHING' : ''}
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
        assetCode,
        nameEn,
        nameBn,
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
        months,
        accumulated.toString(),
        taxWdv.toString(),
        accumulated === costPoisha - salvagePoisha ? 'FULLY_DEPRECIATED' : 'ACTIVE',
      ],
    );
    const row = inserted.rows[0];
    if (!row && importFingerprint) {
      // ON CONFLICT waits for a competing insert. This new statement sees its committed audit event.
      const existing = await findImportedRow();
      if (existing) return { asset: mapAssetRow(existing), replayed: true };
    }
    if (!row) throw new AppError(500, 'FIXED_ASSET_CREATE_FAILED', 'Could not create fixed asset.');
    await recordAssetMovement(client, row, {
      type: opening ? 'OPENING' : input.voucherJournalId ? 'ACQUISITION' : 'REGISTRATION',
      date: effectiveDate,
      actor: input.actorUserId,
      ...(input.voucherJournalId ? { journalId: input.voucherJournalId } : {}),
    });

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'fixed_asset.created',
      entityType: 'fixed_asset',
      entityId: row.id,
      before: null,
      after: {
        assetCode: row.asset_code,
        costPoisha: costPoisha.toString(),
        taxRateBps,
        taxRateSource: input.taxWdvRateBps === undefined ? fixedAssetTaxRatePolicy.source : 'EXPLICIT_OVERRIDE',
        taxRateEffectiveFrom: input.taxWdvRateBps === undefined ? fixedAssetTaxRatePolicy.effectiveFrom : null,
        ...(importFingerprint ? { importFingerprint } : {}),
      },
      reason: 'Registered fixed asset in IAS 16 / Third Schedule register.',
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { asset: mapAssetRow(row) };
  });
}

async function prepareDepreciation(
  client: Queryable,
  input: { companyId: string; periodId: string; runDate?: string },
  lock: boolean,
) {
  const periodRes = await client.query<{
    id: string;
    code: string;
    start_date: Date;
    end_date: Date;
    status: string;
  }>(
    `SELECT id, code, start_date, end_date, status FROM periods WHERE company_id = $1 AND id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [input.companyId, input.periodId],
  );
  const period = periodRes.rows[0];
  if (!period) throw new AppError(404, 'PERIOD_NOT_FOUND', 'Accounting period not found.');
  if (period.status !== 'OPEN') {
    throw new AppError(409, 'PERIOD_NOT_OPEN', `Period ${period.code} is ${period.status}.`);
  }

  const periodStartIso = formatDatabaseDate(period.start_date);
  const periodEndIso = formatDatabaseDate(period.end_date);
  if (input.runDate !== undefined) {
    if (!isValidIsoDate(input.runDate)) {
      throw new AppError(400, 'INVALID_RUN_DATE', 'Depreciation run date must be a valid YYYY-MM-DD date.');
    }
    if (input.runDate < periodStartIso || input.runDate > periodEndIso) {
      throw new AppError(
        400,
        'RUN_DATE_OUTSIDE_PERIOD',
        `Depreciation run date ${input.runDate} must fall within period ${period.code} (${periodStartIso} to ${periodEndIso}).`,
      );
    }
  }
  const postingDate = input.runDate ?? periodEndIso;
  if (postingDate !== periodEndIso) {
    throw new AppError(400, 'FIXED_ASSET_PERIOD_END_REQUIRED', 'Post monthly depreciation at period end.');
  }
  await assertPriorDepreciation(client, input.companyId, periodStartIso);
  const laterMovement = await client.query(
    `SELECT 1 FROM fixed_asset_movements m WHERE m.company_id = $1 AND m.effective_date > $2::date
      AND (EXISTS (SELECT 1 FROM fixed_asset_depreciation_runs r WHERE r.company_id = m.company_id
                    AND r.id = m.run_id AND r.reversed_at IS NULL)
        OR EXISTS (SELECT 1 FROM fixed_assets a WHERE a.company_id = m.company_id
                    AND a.id = m.asset_id AND a.disposal_journal_id = m.journal_id AND m.movement_type = 'DISPOSAL'))
      LIMIT 1`,
    [input.companyId, postingDate],
  );
  if (laterMovement.rows.length) {
    throw new AppError(
      409,
      'FIXED_ASSET_CHRONOLOGY',
      'Later asset movements must be corrected before posting this run.',
    );
  }

  const existingRun = await client.query<{ id: string; reversed_at: Date | null }>(
    `SELECT id, reversed_at FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND period_id = $2
      ORDER BY reversed_at DESC NULLS FIRST LIMIT 1`,
    [input.companyId, input.periodId],
  );
  if (existingRun.rows[0] && !existingRun.rows[0].reversed_at) {
    throw new AppError(
      409,
      'DEPRECIATION_ALREADY_RUN',
      `Depreciation has already been posted for period ${period.code}.`,
    );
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
      WHERE company_id = $1
        AND status IN ('ACTIVE','FULLY_DEPRECIATED')
        AND acquisition_date <= $2::date
        AND EXISTS (SELECT 1 FROM fixed_asset_movements m
                    WHERE m.company_id = fixed_assets.company_id AND m.asset_id = fixed_assets.id
                      AND m.effective_date <= $2::date)
      ORDER BY id
      ${lock ? 'FOR UPDATE' : ''}`,
    [input.companyId, postingDate],
  );

  const accounts = await loadAssetGlAccounts(client, input.companyId, assetsRes.rows);
  let totalIfrsDepr = 0n;
  let totalTaxDepr = 0n;
  type JournalLine = { accountId: string; code: string; name: string; debit: string; credit: string; memo: string };
  type AccountPairBucket = {
    expense: AssetGlAccount;
    contra: AssetGlAccount;
    totalPoisha: bigint;
    assetIds: string[];
    firstAssetCode: string;
  };
  const branchBuckets = new Map<string | null, Map<string, AccountPairBucket>>();
  const list = assetsRes.rows.flatMap((asset) => {
    const cost = BigInt(asset.cost_poisha);
    const salvage = BigInt(asset.salvage_value_poisha);
    const currentCarrying = cost - BigInt(asset.accumulated_depreciation_poisha);
    const remaining = currentCarrying - salvage;
    const straightLine = asset.depreciation_method === 'STRAIGHT_LINE';
    const bookEligible =
      asset.status === 'ACTIVE' && remaining > 0n && (straightLine || asset.depreciation_rate_bps > 0);
    const finalStraightLineMonth =
      bookEligible && straightLine && asset.months_depreciated + 1 >= asset.useful_life_months;
    const monthly = straightLine
      ? (cost - salvage) / BigInt(asset.useful_life_months)
      : (currentCarrying * BigInt(asset.depreciation_rate_bps)) / 120000n;
    const bookDepr = !bookEligible ? 0n : finalStraightLineMonth || monthly > remaining ? remaining : monthly || 1n;
    const currentTaxWdv = BigInt(asset.tax_wdv_poisha);
    const taxDepr = (currentTaxWdv * BigInt(asset.tax_third_schedule_rate_bps)) / 120000n;
    if (bookDepr === 0n && taxDepr === 0n) return [];
    if (bookDepr > 0n) {
      const { expense, contra } = validateAssetGlAccounts(accounts, asset, asset.asset_code);
      const branch = asset.branch_id ?? null;
      let pairs = branchBuckets.get(branch);
      if (!pairs) {
        pairs = new Map<string, AccountPairBucket>();
        branchBuckets.set(branch, pairs);
      }
      const pairKey = `${expense.id}:${contra.id}`;
      const existingPair = pairs.get(pairKey);
      if (existingPair) {
        existingPair.totalPoisha += bookDepr;
        existingPair.assetIds.push(asset.id);
      } else {
        pairs.set(pairKey, {
          expense,
          contra,
          totalPoisha: bookDepr,
          assetIds: [asset.id],
          firstAssetCode: asset.asset_code,
        });
      }
    }
    totalIfrsDepr += bookDepr;
    totalTaxDepr += taxDepr;
    return [
      {
        id: asset.id,
        assetCode: asset.asset_code,
        name: asset.name_en,
        currentCarrying: currentCarrying.toString(),
        newCarrying: (currentCarrying - bookDepr).toString(),
        currentTaxWdv: currentTaxWdv.toString(),
        newTaxWdv: (currentTaxWdv - taxDepr).toString(),
        bookDepr: bookDepr.toString(),
        taxDepr: taxDepr.toString(),
        isFinalMonthAbsorbed: finalStraightLineMonth,
        nextStatus: asset.status === 'FULLY_DEPRECIATED' || remaining === bookDepr ? 'FULLY_DEPRECIATED' : 'ACTIVE',
      },
    ];
  });
  const compareStrings = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sortedBranches = [...branchBuckets.entries()].sort(([a], [b]) => {
    if (a === b) return 0;
    if (a === null) return -1;
    if (b === null) return 1;
    return compareStrings(a, b);
  });
  const maxPairsPerBatch = Math.max(1, Math.floor(MAX_JOURNAL_LINES / 2));
  const journalBatches = sortedBranches.flatMap(([branchId, pairsMap]) => {
    const sortedPairs = [...pairsMap.values()].sort(
      (a, b) =>
        compareStrings(a.expense.code, b.expense.code) ||
        compareStrings(a.contra.code, b.contra.code) ||
        compareStrings(a.expense.id, b.expense.id) ||
        compareStrings(a.contra.id, b.contra.id),
    );
    const batches: Array<{ branchId: string | null; lines: JournalLine[]; assetIds: string[] }> = [];
    for (let offset = 0; offset < sortedPairs.length; offset += maxPairsPerBatch) {
      const pairSlice = sortedPairs.slice(offset, offset + maxPairsPerBatch);
      const lines: JournalLine[] = [];
      const assetIds: string[] = [];
      for (const pair of pairSlice) {
        const assetCount = pair.assetIds.length;
        lines.push(
          {
            accountId: pair.expense.id,
            code: pair.expense.code,
            name: pair.expense.name_en,
            debit: formatPoishaAsBdt(pair.totalPoisha),
            credit: '0',
            memo:
              assetCount === 1
                ? `Depreciation - ${pair.firstAssetCode}`
                : `Depreciation - ${assetCount} assets (${pair.expense.code})`,
          },
          {
            accountId: pair.contra.id,
            code: pair.contra.code,
            name: pair.contra.name_en,
            debit: '0',
            credit: formatPoishaAsBdt(pair.totalPoisha),
            memo:
              assetCount === 1
                ? `Accumulated depreciation - ${pair.firstAssetCode}`
                : `Accumulated depreciation - ${assetCount} assets (${pair.contra.code})`,
          },
        );
        assetIds.push(...pair.assetIds);
      }
      batches.push({ branchId, lines, assetIds });
    }
    return batches;
  });
  const journalLines = journalBatches.flatMap((batch) => batch.lines);
  const preview = {
    periodId: input.periodId,
    postingDate,
    list,
    journalLines,
    totalDeprPoisha: totalIfrsDepr.toString(),
    totalTaxDeprPoisha: totalTaxDepr.toString(),
    temporaryDifferenceMovementPoisha: (totalTaxDepr - totalIfrsDepr).toString(),
  };
  const previewToken = createHash('sha256')
    .update(
      JSON.stringify([
        input.companyId,
        preview,
        journalBatches.map((b) => [b.branchId, b.assetIds]),
        existingRun.rows[0]?.id ?? null,
      ]),
    )
    .digest('hex');
  return { period, journalBatches, preview: { ...preview, journalBatchCount: journalBatches.length, previewToken } };
}

export async function previewFixedAssetDepreciation(
  pool: Pool,
  input: { companyId: string; periodId: string; runDate?: string },
) {
  return withReadOnlySnapshot(pool, async (client) => (await prepareDepreciation(client, input, false)).preview);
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
    idempotencyKey?: string;
    previewToken?: string;
  },
) {
  return withTransaction(pool, async (client) => {
    await lockFixedAssetCompany(client, input.companyId);
    const key =
      input.idempotencyKey?.trim() ||
      (input.previewToken ? 'FA-DEPR:' + input.previewToken : 'FA-DEPR:' + input.companyId + ':' + input.periodId);
    const {
      rows: [existing],
    } = await client.query<{
      id: string;
      period_id: string;
      posting_date: string;
      asset_count: number;
      request_key: string;
      preview_token: string;
      total_ifrs_depr_poisha: string;
      total_tax_depr_poisha: string;
      temporary_difference_poisha: string;
      journal_id: string | null;
      journal_number: string | null;
      reversed_at: Date | null;
    }>(
      'SELECT r.*, r.posting_date::text, j.journal_number FROM fixed_asset_depreciation_runs r ' +
        'LEFT JOIN journals j ON j.company_id = r.company_id AND j.id = r.journal_id ' +
        'WHERE r.company_id = $1 AND (r.request_key = $3 OR (r.period_id = $2 AND r.reversed_at IS NULL)) ' +
        'ORDER BY (r.request_key = $3) DESC NULLS LAST LIMIT 1',
      [input.companyId, input.periodId, key],
    );
    if (existing) {
      if (
        (existing.request_key !== key && (input.idempotencyKey || input.previewToken)) ||
        existing.period_id !== input.periodId ||
        (input.runDate && input.runDate !== existing.posting_date) ||
        (input.previewToken && input.previewToken !== existing.preview_token)
      ) {
        throw new AppError(
          409,
          'DEPRECIATION_ALREADY_RUN',
          'Depreciation already has a different committed run or request for this period.',
        );
      }
      const journalIds = await listAssetRunJournals(client, input.companyId, existing.id);
      return depreciationRunResult(
        input.companyId,
        input.periodId,
        existing.id,
        existing.posting_date,
        existing.asset_count,
        existing.total_ifrs_depr_poisha,
        existing.total_tax_depr_poisha,
        existing.temporary_difference_poisha,
        journalIds.length || !existing.journal_id ? journalIds : [existing.journal_id],
        existing.journal_number,
        true,
        Boolean(existing.reversed_at),
      );
    }

    const { period, preview, journalBatches } = await prepareDepreciation(client, input, true);
    if (input.previewToken && preview.previewToken !== input.previewToken) {
      throw new AppError(
        409,
        'DEPRECIATION_PREVIEW_CHANGED',
        'Depreciation has changed. Refresh the preview before posting.',
      );
    }
    if (!journalBatches.length && input.idempotencyKey) {
      const used = await client.query('SELECT 1 FROM journals WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1', [
        input.companyId,
        key,
      ]);
      if (used.rows.length)
        throw new AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'This key identifies a different journal posting.');
    }

    const journalIds: string[] = [];
    const journalByAsset = new Map<string, string>();
    let journalNumber: string | null = null;
    for (const [index, batch] of journalBatches.entries()) {
      const journal = await postSystemJournalWithinTransaction(client, {
        organisationId: input.organisationId,
        companyId: input.companyId,
        operation: 'FIXED_ASSET_DEPRECIATION',
        actorUserId: input.actorUserId,
        sessionId: input.sessionId,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
        date: preview.postingDate,
        sourceModule: 'FIXED_ASSETS',
        sourceDocId: null,
        sourceDocRef: 'DEPR-' + period.code + (index ? '-' + (index + 1) : ''),
        idempotencyKey: index
          ? 'FA-DEPR-BATCH:' +
            createHash('sha256')
              .update(JSON.stringify([key, index]))
              .digest('hex')
          : key,
        narration: 'Monthly fixed asset depreciation for ' + period.code + (index ? ', journal ' + (index + 1) : ''),
        narrationBn: null,
        branchId: batch.branchId,
        lines: batch.lines,
      });
      if (index === 0) journalNumber = journal.journalNumber;
      journalIds.push(journal.id);
      for (const id of batch.assetIds) journalByAsset.set(id, journal.id);
    }

    const processed = preview.list.length;
    const tempDiff = preview.temporaryDifferenceMovementPoisha;
    const {
      rows: [run],
    } = await client.query<{ id: string }>(
      'INSERT INTO fixed_asset_depreciation_runs ' +
        '(company_id, period_id, posting_date, asset_count, total_ifrs_depr_poisha, total_tax_depr_poisha, ' +
        'temporary_difference_poisha, journal_id, created_by, request_key, preview_token) ' +
        'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
      [
        input.companyId,
        input.periodId,
        preview.postingDate,
        processed,
        preview.totalDeprPoisha,
        preview.totalTaxDeprPoisha,
        tempDiff,
        journalIds[0] ?? null,
        input.actorUserId,
        key,
        preview.previewToken,
      ],
    );
    if (!run) throw new AppError(500, 'FIXED_ASSET_RUN_FAILED', 'The depreciation run could not be saved.');
    if (journalIds.length) {
      await client.query(
        'INSERT INTO fixed_asset_run_journals (company_id, run_id, journal_id, batch_number) ' +
          'SELECT $1, $2, j.id, j.ordinality FROM unnest($3::uuid[]) WITH ORDINALITY AS j(id, ordinality)',
        [input.companyId, run.id, journalIds],
      );
    }
    const DEPRECIATION_WRITE_CHUNK_SIZE = 500;
    for (let offset = 0; offset < preview.list.length; offset += DEPRECIATION_WRITE_CHUNK_SIZE) {
      const chunk = preview.list.slice(offset, offset + DEPRECIATION_WRITE_CHUNK_SIZE);
      const assetIds = chunk.map((asset) => asset.id);
      const bookDeprs = chunk.map((asset) => asset.bookDepr);
      const taxDeprs = chunk.map((asset) => asset.taxDepr);
      const nextStatuses = chunk.map((asset) => asset.nextStatus);
      const chunkJournalIds = chunk.map((asset) => journalByAsset.get(asset.id) ?? null);

      await client.query(
        `WITH batch AS (
           SELECT *
             FROM unnest($2::uuid[], $3::bigint[], $4::bigint[], $5::text[], $6::uuid[])
               AS t(asset_id, book_depr, tax_depr, next_status, journal_id)
         ),
         changed AS (
           UPDATE fixed_assets fa
              SET accumulated_depreciation_poisha = fa.accumulated_depreciation_poisha + b.book_depr,
                  tax_wdv_poisha = fa.tax_wdv_poisha - b.tax_depr,
                  months_depreciated = fa.months_depreciated + CASE WHEN b.book_depr > 0 THEN 1 ELSE 0 END,
                  status = b.next_status,
                  updated_at = now()
             FROM batch b
            WHERE fa.company_id = $1
              AND fa.id = b.asset_id
           RETURNING fa.company_id, fa.id, fa.cost_poisha, fa.accumulated_depreciation_poisha,
                     fa.tax_wdv_poisha, fa.months_depreciated, fa.depreciation_method,
                     fa.depreciation_rate_bps, fa.tax_third_schedule_rate_bps, fa.useful_life_months,
                     b.book_depr, b.tax_depr, b.journal_id
         )
         INSERT INTO fixed_asset_movements (
           company_id, asset_id, effective_date, movement_type, gross_poisha,
           accumulated_poisha, tax_wdv_poisha, months_depreciated, book_depreciation_poisha,
           tax_depreciation_poisha, journal_id, run_id, actor_user_id, policy
         )
         SELECT c.company_id, c.id, $7::date, 'DEPRECIATION', c.cost_poisha,
                c.accumulated_depreciation_poisha, c.tax_wdv_poisha, c.months_depreciated,
                c.book_depr, c.tax_depr, c.journal_id, $8::uuid, $9::uuid,
                jsonb_build_object(
                  'method', c.depreciation_method,
                  'bookRateBps', c.depreciation_rate_bps,
                  'taxRateBps', c.tax_third_schedule_rate_bps,
                  'lifeMonths', c.useful_life_months
                )
           FROM changed c`,
        [
          input.companyId,
          assetIds,
          bookDeprs,
          taxDeprs,
          nextStatuses,
          chunkJournalIds,
          preview.postingDate,
          run.id,
          input.actorUserId,
        ],
      );
    }
    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'fixed_asset.depreciation_run',
      entityType: 'fixed_asset_depreciation_run',
      entityId: run.id,
      before: null,
      after: {
        periodId: input.periodId,
        postingDate: preview.postingDate,
        assetsProcessed: processed,
        totalIfrsDeprPoisha: preview.totalDeprPoisha,
        totalTaxDeprPoisha: preview.totalTaxDeprPoisha,
        journalIds,
      },
      reason: processed
        ? 'Monthly depreciation for ' + period.code
        : 'Reviewed no depreciation activity for ' + period.code,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });
    return depreciationRunResult(
      input.companyId,
      input.periodId,
      run.id,
      preview.postingDate,
      processed,
      preview.totalDeprPoisha,
      preview.totalTaxDeprPoisha,
      tempDiff,
      journalIds,
      journalNumber,
      false,
    );
  });
}

async function listAssetRunJournals(client: Queryable, companyId: string, runId: string) {
  const { rows } = await client.query<{ journal_id: string }>(
    'SELECT journal_id FROM fixed_asset_run_journals WHERE company_id = $1 AND run_id = $2 ORDER BY batch_number',
    [companyId, runId],
  );
  return rows.map((row) => row.journal_id);
}

function depreciationRunResult(
  companyId: string,
  periodId: string,
  id: string,
  runDate: string,
  assetsProcessed: number,
  totalDepreciationPoisha: string,
  totalTaxDeprPoisha: string,
  temporaryDifferenceMovementPoisha: string,
  journalIds: string[],
  journalNumber: string | null,
  replayed: boolean,
  reversed = false,
) {
  const totalDepreciationBdt = formatPoishaAsBdt(totalDepreciationPoisha);
  const journalId = journalIds[0] ?? null;
  return {
    run: {
      id,
      companyId,
      periodId,
      runDate,
      totalDepreciationPoisha,
      totalDepreciationBdt,
      journalId,
      status: reversed ? ('REVERSED' as const) : assetsProcessed ? ('POSTED' as const) : ('NO_ACTIVITY' as const),
    },
    journalId,
    journalNumber,
    journalIds,
    totalDepreciationPoisha,
    totalDepreciationBdt,
    assetsProcessed,
    totalTaxDeprPoisha,
    temporaryDifferenceMovementPoisha,
    replayed,
  };
}

export async function reverseFixedAssetEvent(
  pool: Pool,
  input: LedgerAuditContext & {
    companyId: string;
    eventId: string;
    kind: 'DEPRECIATION' | 'DISPOSAL';
    reason: string;
  },
) {
  return withTransaction(pool, async (client) => {
    await lockFixedAssetCompany(client, input.companyId);
    const depreciation = input.kind === 'DEPRECIATION';
    const {
      rows: [event],
    } = await client.query<{ date: string; count: number; journal_id: string | null }>(
      depreciation
        ? 'SELECT posting_date::text AS date, asset_count AS count, journal_id FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND id = $2 AND reversed_at IS NULL'
        : "SELECT disposed_at::text AS date, 1 AS count, disposal_journal_id AS journal_id FROM fixed_assets WHERE company_id = $1 AND id = $2 AND status = 'DISPOSED'",
      [input.companyId, input.eventId],
    );
    if (!event) throw new AppError(404, 'FIXED_ASSET_EVENT_NOT_FOUND', 'The active asset event was not found.');
    const periods = await client.query<{ status: string }>(
      `SELECT status FROM periods WHERE company_id = $1 AND end_date >= $2::date
        ORDER BY end_date FOR UPDATE`,
      [input.companyId, event.date],
    );
    if (periods.rows.some((period) => period.status !== 'OPEN')) {
      throw new AppError(
        409,
        'FIXED_ASSET_CORRECTION_PERIOD_LOCKED',
        'Reopen the source and subsequent signed periods before correcting this event.',
      );
    }
    const laterRun = await client.query(
      'SELECT 1 FROM fixed_asset_depreciation_runs WHERE company_id = $1 AND posting_date > $2::date AND reversed_at IS NULL LIMIT 1',
      [input.companyId, event.date],
    );
    if (laterRun.rows.length) {
      throw new AppError(409, 'FIXED_ASSET_CORRECTION_ORDER', 'Correct the latest depreciation period first.');
    }
    const source = await client.query<{
      id: string;
      asset_id: string;
      journal_id: string | null;
      previous: string | null;
    }>(
      `SELECT m.id::text, m.asset_id, m.journal_id, prev.id::text AS previous
         FROM fixed_asset_movements m
         LEFT JOIN LATERAL (
           SELECT pm.id FROM fixed_asset_movements pm
            WHERE pm.company_id = m.company_id AND pm.asset_id = m.asset_id
              AND (pm.effective_date, pm.id) < (m.effective_date, m.id)
            ORDER BY pm.effective_date DESC, pm.id DESC LIMIT 1
         ) prev ON true
        WHERE m.company_id = $1 AND m.movement_type = $3
          AND ${depreciation ? 'm.run_id = $2' : 'm.journal_id = $2'}
          AND NOT EXISTS (
            SELECT 1 FROM fixed_asset_movements nm
             WHERE nm.company_id = m.company_id AND nm.asset_id = m.asset_id
               AND (nm.effective_date, nm.id) > (m.effective_date, m.id)
          ) ORDER BY m.asset_id`,
      [input.companyId, depreciation ? input.eventId : event.journal_id, input.kind],
    );
    if (source.rows.length !== event.count || source.rows.some((row) => !row.previous)) {
      throw new AppError(
        409,
        'FIXED_ASSET_CORRECTION_ORDER',
        'Only the latest event with complete movement history can be reversed.',
      );
    }
    const reversalJournalIds = new Map<string, string>();
    const journalIds = depreciation
      ? await listAssetRunJournals(client, input.companyId, input.eventId)
      : event.journal_id
        ? [event.journal_id]
        : [];
    for (const journalId of journalIds) {
      const { reversal } = await reverseJournalWithinTransaction(client, {
        ...input,
        journalId,
        date: event.date,
        idempotencyKey: `FA-REVERSE:${journalId}`,
      });
      reversalJournalIds.set(journalId, reversal.id);
    }
    for (const row of source.rows) {
      await client.query(
        `WITH restored AS (
           UPDATE fixed_assets a SET accumulated_depreciation_poisha = p.accumulated_poisha,
                tax_wdv_poisha = p.tax_wdv_poisha, months_depreciated = p.months_depreciated,
                status = CASE WHEN a.cost_poisha - a.salvage_value_poisha = p.accumulated_poisha
                              THEN 'FULLY_DEPRECIATED' ELSE 'ACTIVE' END,
                disposed_at = NULL, disposal_proceeds_poisha = NULL, disposal_gain_loss_poisha = NULL,
                disposal_journal_id = NULL, updated_at = now()
             FROM fixed_asset_movements p
            WHERE a.company_id = $1 AND a.id = $2 AND p.company_id = a.company_id AND p.asset_id = a.id AND p.id = $3
            RETURNING a.id
         )
         INSERT INTO fixed_asset_movements
           (company_id, asset_id, effective_date, movement_type, gross_poisha, accumulated_poisha, tax_wdv_poisha,
            months_depreciated, book_depreciation_poisha, tax_depreciation_poisha, journal_id, run_id, actor_user_id, policy)
         SELECT $1, a.id, m.effective_date, $5, p.gross_poisha, p.accumulated_poisha, p.tax_wdv_poisha,
                p.months_depreciated, -m.book_depreciation_poisha, -m.tax_depreciation_poisha, $6, m.run_id, $7, m.policy
           FROM restored a JOIN fixed_asset_movements m ON m.company_id = $1 AND m.asset_id = a.id AND m.id = $4
           JOIN fixed_asset_movements p ON p.company_id = m.company_id AND p.asset_id = m.asset_id AND p.id = $3`,
        [
          input.companyId,
          row.asset_id,
          row.previous,
          row.id,
          `${input.kind}_REVERSAL`,
          row.journal_id ? (reversalJournalIds.get(row.journal_id) ?? null) : null,
          input.actorUserId,
        ],
      );
    }
    if (depreciation) {
      await client.query(
        'UPDATE fixed_asset_depreciation_runs SET reversed_at = now() WHERE company_id = $1 AND id = $2',
        [input.companyId, input.eventId],
      );
    }
    const reversalIds = [...reversalJournalIds.values()];
    await writeAuditEvent(client, {
      ...input,
      action: 'fixed_asset.event_reversed',
      entityType: depreciation ? 'fixed_asset_depreciation_run' : 'fixed_asset',
      entityId: input.eventId,
      after: { reversalIds, effectiveDate: event.date, kind: input.kind },
    });
    return { eventId: input.eventId, effectiveDate: event.date, reversalIds };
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
    idempotencyKey?: string;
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
    await lockFixedAssetCompany(client, input.companyId);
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
    if (asset.status !== 'ACTIVE' && asset.status !== 'FULLY_DEPRECIATED') {
      throw new AppError(409, 'FIXED_ASSET_NOT_ACTIVE', 'Only an ACTIVE or FULLY_DEPRECIATED asset can be disposed.');
    }
    if (input.disposalDate < formatDatabaseDate(asset.acquisition_date)) {
      throw new AppError(409, 'FIXED_ASSET_CHRONOLOGY', 'Disposal cannot precede acquisition.');
    }
    const later = await client.query(
      'SELECT 1 FROM fixed_asset_movements WHERE company_id = $1 AND asset_id = $2 AND effective_date > $3::date LIMIT 1',
      [input.companyId, input.assetId, input.disposalDate],
    );
    if (later.rows.length)
      throw new AppError(409, 'FIXED_ASSET_CHRONOLOGY', 'Disposal cannot precede an existing asset movement.');
    await assertAssetDate(client, input.companyId, input.disposalDate, true);
    await assertPriorDepreciation(client, input.companyId, input.disposalDate);

    validateAssetGlAccounts(await loadAssetGlAccounts(client, input.companyId, [asset]), asset, asset.asset_code);

    const bankAccRes = await client.query<{ gl_account_id: string }>(
      `SELECT bank.gl_account_id
         FROM bank_accounts bank
         JOIN accounts gl ON gl.company_id = bank.company_id AND gl.id = bank.gl_account_id
        WHERE bank.company_id = $1 AND bank.id = $2 AND bank.status = 'ACTIVE'
          AND gl.is_active AND gl.account_type = 'ASSET' AND gl.control_subledger = 'BANK_MFS'`,
      [input.companyId, input.bankAccountId],
    );
    const bankAcc = bankAccRes.rows[0];
    if (!bankAcc) {
      throw new AppError(
        400,
        'INVALID_BANK_ACCOUNT',
        'Select an active bank account with an active bank, cash or MFS GL mapping.',
      );
    }
    const settlementGlAccountId = bankAcc.gl_account_id;

    const cost = BigInt(asset.cost_poisha);
    const accum = BigInt(asset.accumulated_depreciation_poisha);
    const carrying = cost - accum;
    const netDiff = proceedsPoisha - carrying;
    const isGain = netDiff >= 0n;
    const taxWdv = BigInt(asset.tax_wdv_poisha);
    const balancingCharge =
      proceedsPoisha > taxWdv ? (proceedsPoisha > cost ? cost - taxWdv : proceedsPoisha - taxWdv) : 0n;
    const capitalGain = proceedsPoisha > cost ? proceedsPoisha - cost : 0n;

    const lines: Array<{ accountId: string; debit: string; credit: string; memo: string }> = [];
    if (proceedsPoisha > 0n) {
      lines.push({
        accountId: settlementGlAccountId,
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

    if (netDiff !== 0n) {
      const role = isGain ? 'GAIN' : 'LOSS';
      const accountId = isGain ? input.gainAccountId : input.lossAccountId;
      if (!accountId) {
        throw new AppError(
          400,
          `DISPOSAL_${role}_ACCOUNT_REQUIRED`,
          `Select a dedicated account for disposal ${isGain ? 'gains' : 'losses'}.`,
        );
      }
      const account = await client.query<{ id: string }>(
        `SELECT id FROM accounts
          WHERE company_id = $1 AND id = $2 AND is_active AND account_type = $3
            AND control_subledger = 'NONE' AND id <> $4`,
        [input.companyId, accountId, isGain ? 'REVENUE' : 'EXPENSE', asset.depr_expense_account_id],
      );
      if (!account.rows[0]) {
        throw new AppError(
          400,
          `INVALID_DISPOSAL_${role}_ACCOUNT`,
          isGain
            ? 'Select an active revenue account for disposal gains.'
            : 'Select an active expense account for disposal losses, separate from depreciation expense.',
        );
      }
      lines.push({
        accountId,
        debit: isGain ? '0' : formatPoishaAsBdt(-netDiff),
        credit: isGain ? formatPoishaAsBdt(netDiff) : '0',
        memo: `${isGain ? 'Gain' : 'Loss'} on disposal — ${asset.asset_code}`,
      });
    }

    const {
      rows: [lastCorrection],
    } = await client.query<{ id: string }>(
      `SELECT id::text FROM fixed_asset_movements
        WHERE company_id = $1 AND asset_id = $2 AND movement_type = 'DISPOSAL_REVERSAL' ORDER BY id DESC LIMIT 1`,
      [input.companyId, input.assetId],
    );
    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      operation: 'FIXED_ASSET_DISPOSE',
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      date: input.disposalDate,
      branchId: asset.branch_id ?? null,
      sourceModule: 'FIXED_ASSETS',
      sourceDocId: asset.id,
      sourceDocRef: asset.asset_code,
      idempotencyKey:
        input.idempotencyKey?.trim() || `FA-DISPOSE:${asset.id}${lastCorrection ? ':' + lastCorrection.id : ''}`,
      narration: input.notes?.trim() || `Disposal of fixed asset ${asset.asset_code} (${asset.name_en})`,
      narrationBn: null,
      lines,
    });
    if (journal.status === 'REVERSED') {
      throw new AppError(
        409,
        'FIXED_ASSET_REVERSED_DISPOSAL_REPLAY',
        'Use a new request key after reversing an earlier disposal.',
      );
    }

    const updated = await client.query<FixedAssetRow>(
      `UPDATE fixed_assets
          SET status = 'DISPOSED',
              tax_wdv_poisha = 0,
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
      [input.companyId, input.assetId, input.disposalDate, proceedsPoisha.toString(), netDiff.toString(), journal.id],
    );

    const updatedRow = updated.rows[0]!;
    await recordAssetMovement(client, updatedRow, {
      type: 'DISPOSAL',
      date: input.disposalDate,
      actor: input.actorUserId,
      journalId: journal.id,
    });
    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      action: 'fixed_asset.disposed',
      entityType: 'fixed_asset',
      entityId: asset.id,
      before: {
        status: asset.status,
        carryingAmountPoisha: carrying.toString(),
        taxWdvPoisha: taxWdv.toString(),
      },
      after: {
        status: 'DISPOSED',
        disposalDate: input.disposalDate,
        proceedsPoisha: proceedsPoisha.toString(),
        netDifferencePoisha: netDiff.toString(),
        taxWdvPoisha: '0',
        journalId: journal.id,
      },
      reason: input.notes?.trim() || `Disposal of fixed asset ${asset.asset_code} (${asset.name_en})`,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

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
