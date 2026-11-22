import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { withTransaction } from '../db/transaction.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
import { QUANTITY_SCALE } from '../master/constants.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';
import {
  divideRoundHalfUp,
  formatQuantity,
  impliedUnitCostPoisha,
  outboundValuePoisha,
  parsePositiveQuantity,
  parseStoredQuantity,
  receiptValuePoisha,
} from './quantity.ts';

export type Queryable = {
  query: Pool['query'];
};

async function getCompanyOrgId(client: Queryable, companyId: string): Promise<string> {
  const res = await client.query<{ organisation_id: string }>(`SELECT organisation_id FROM companies WHERE id = $1`, [
    companyId,
  ]);
  if (!res.rows[0]) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  return res.rows[0].organisation_id;
}

// -----------------------------------------------------------------------------
// Pure Statutory & Mathematical Formulas (Rule 21 & Section 46(3))
// -----------------------------------------------------------------------------

export const STANDARD_VAT_RATE_BPS = 1500; // 15.00%
export const ABNORMAL_WASTAGE_THRESHOLD_BPS = 1000; // 10.00%
export const MUSHAK_43_PRICE_DRIFT_THRESHOLD_BPS = 750; // 7.50% (Rule 21, VAT Rules 2016)
export const MUSHAK_9_1_NOTE_27_CITATION =
  'Mushak 9.1 Part 5 Note 27: Input VAT rebate clawback on abnormal wastage (>10%)';

/**
 * Computes absolute input cost drift in basis points between declared Mushak 4.3 cost/rate
 * and actual weighted-average stock cost. Under VAT Rules 2016 Rule 21, drift > 750 bps (7.5%)
 * triggers a mandatory revised Mushak 4.3 filing.
 */
export function calculatePriceDriftBps(declaredPoisha: bigint, actualPoisha: bigint): number {
  if (declaredPoisha <= 0n) return 0;
  const diff = actualPoisha >= declaredPoisha ? actualPoisha - declaredPoisha : declaredPoisha - actualPoisha;
  return Number(divideRoundHalfUp(diff * 10000n, declaredPoisha));
}

/**
 * Gross quantity scaled by 10,000n:
 * grossQuantityScaled = netQuantityScaled + floor((netQuantityScaled * BigInt(wastageBps)) / 10000n)
 */
export function calculateGrossQuantityScaled(netQuantityScaled: bigint, wastageBps: number): bigint {
  if (netQuantityScaled <= 0n) return 0n;
  if (wastageBps < 0) {
    throw new AppError(400, 'WASTAGE_BPS_INVALID', 'Wastage percentage basis points cannot be negative.');
  }
  const wastageScaled = (netQuantityScaled * BigInt(wastageBps)) / 10000n;
  return netQuantityScaled + wastageScaled;
}

/**
 * Raw material ingredient cost in minor units (poisha):
 * ingredientCostPoisha = floor((grossQuantityScaled * ratePerUnitPoisha) / 10000n)
 */
export function calculateIngredientCostPoisha(grossQuantityScaled: bigint, ratePerUnitPoisha: bigint): bigint {
  if (grossQuantityScaled <= 0n || ratePerUnitPoisha < 0n) return 0n;
  return (grossQuantityScaled * ratePerUnitPoisha) / 10000n;
}

/**
 * Normal wastage is allowable up to 10.00% (1,000 bps).
 * Any wastage exceeding 10.00% is statutory abnormal wastage under Rule 21 and Section 46(3).
 */
export function isAbnormalWastage(wastageBps: number): boolean {
  return wastageBps > ABNORMAL_WASTAGE_THRESHOLD_BPS;
}

/**
 * Input VAT rebate clawback on abnormal wastage (> 10.00%):
 * Any abnormal wastage during batch execution triggers an Input VAT rebate clawback in Mushak 9.1 Part 5 Note 27.
 */
export function calculateAbnormalWastageClawback(
  netQuantityScaled: bigint,
  wastageBps: number,
  ratePerUnitPoisha: bigint,
  rebatableInputVat: boolean = true,
): {
  isAbnormal: boolean;
  abnormalBps: number;
  abnormalQuantityScaled: bigint;
  abnormalCostPoisha: bigint;
  vatClawbackPoisha: bigint;
} {
  if (!isAbnormalWastage(wastageBps) || netQuantityScaled <= 0n || ratePerUnitPoisha <= 0n) {
    return {
      isAbnormal: false,
      abnormalBps: 0,
      abnormalQuantityScaled: 0n,
      abnormalCostPoisha: 0n,
      vatClawbackPoisha: 0n,
    };
  }

  const abnormalBps = wastageBps - ABNORMAL_WASTAGE_THRESHOLD_BPS;
  const abnormalQuantityScaled = (netQuantityScaled * BigInt(abnormalBps)) / 10000n;
  const abnormalCostPoisha = (abnormalQuantityScaled * ratePerUnitPoisha) / 10000n;
  const vatClawbackPoisha = rebatableInputVat ? (abnormalCostPoisha * BigInt(STANDARD_VAT_RATE_BPS)) / 10000n : 0n;

  return {
    isAbnormal: true,
    abnormalBps,
    abnormalQuantityScaled,
    abnormalCostPoisha,
    vatClawbackPoisha,
  };
}

// -----------------------------------------------------------------------------
// Types & DTOs
// -----------------------------------------------------------------------------

export interface Mushak43IngredientInput {
  rawItemId: string;
  netQuantity: string | number; // e.g. "1.2000"
  wastageBps: number; // e.g. 500 = 5.00%, 1200 = 12.00%
  unit: string;
  ratePerUnitPoisha: string | bigint | number;
  rebatableInputVat?: boolean;
}

export interface CreateMushak43Input {
  companyId: string;
  declarationNumber?: string | null;
  finishedItemId: string;
  outputQuantity: string | number; // e.g. "1.0000"
  outputUnit: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo?: string | null;
  nbrDivisionOffice?: string | null;
  directLaborCostPoisha?: string | bigint | number;
  manufacturingOverheadPoisha?: string | bigint | number;
  packagingCostPoisha?: string | bigint | number;
  targetProfitMarginBps?: number; // e.g. 1500 = 15.00%
  declaredRetailPricePoisha?: string | bigint | number | null;
  ingredients: Mushak43IngredientInput[];
  userId: string;
}

export interface Mushak43IngredientDto {
  id: string;
  declarationId: string;
  rawItemId: string;
  rawItemSku: string;
  rawItemName: string;
  rawItemHsCode: string | null;
  netQuantity: string;
  wastageBps: number;
  grossQuantity: string;
  unit: string;
  ratePerUnitPoisha: string;
  ratePerUnitBdt: string;
  totalCostPoisha: string;
  totalCostBdt: string;
  rebatableInputVat: boolean;
  isAbnormalWastage: boolean;
}

export interface Mushak43DeclarationDto {
  id: string;
  companyId: string;
  declarationNumber: string;
  finishedItemId: string;
  finishedItemSku: string;
  finishedItemName: string;
  finishedItemHsCode: string | null;
  outputQuantity: string;
  outputUnit: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: 'DRAFT' | 'SUBMITTED_TO_NBR' | 'APPROVED' | 'SUPERSEDED';
  nbrSubmissionDate: string | null;
  nbrDivisionOffice: string | null;
  totalRawMaterialCostPoisha: string;
  totalRawMaterialCostBdt: string;
  directLaborCostPoisha: string;
  directLaborCostBdt: string;
  manufacturingOverheadPoisha: string;
  manufacturingOverheadBdt: string;
  packagingCostPoisha: string;
  packagingCostBdt: string;
  totalCostOfProductionPoisha: string;
  totalCostOfProductionBdt: string;
  targetProfitMarginBps: number;
  declaredRetailPricePoisha: string;
  declaredRetailPriceBdt: string;
  hasAbnormalWastage: boolean;
  createdAt: string;
  updatedAt: string;
  ingredients: Mushak43IngredientDto[];
}

export interface ProductionBatchIngredientDto {
  id: string;
  lineNo: number;
  rawItemId: string;
  rawItemSku: string;
  rawItemName: string;
  unit: string;
  requiredNetQuantity: string;
  requiredGrossQuantity: string;
  declaredUnitRatePoisha: string;
  declaredUnitRateBdt: string;
  declaredCostPoisha: string;
  declaredCostBdt: string;
  actualUnitCostPoisha: string;
  actualUnitCostBdt: string;
  actualCostPoisha: string;
  actualCostBdt: string;
  costVariancePoisha: string;
  costVarianceBdt: string;
  priceDriftBps: number;
  priceDriftExceeded: boolean;
  hasAbnormalWastage: boolean;
  abnormalCostPoisha: string;
  vatClawbackPoisha: string;
  stockMovementId: string | null;
}

export interface ProductionBatchDto {
  id: string;
  companyId: string;
  batchNumber: string;
  declarationId: string;
  declarationNumber: string;
  finishedItemId: string;
  finishedItemSku: string;
  finishedItemName: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  batchDate: string;
  batchQuantity: string;
  status: 'DRAFT' | 'COMPLETED' | 'CANCELLED';
  declaredRawMaterialCostPoisha: string;
  declaredRawMaterialCostBdt: string;
  totalRawMaterialCostPoisha: string;
  totalRawMaterialCostBdt: string;
  directLaborCostPoisha: string;
  directLaborCostBdt: string;
  manufacturingOverheadPoisha: string;
  manufacturingOverheadBdt: string;
  packagingCostPoisha: string;
  packagingCostBdt: string;
  totalCostPoisha: string;
  totalCostBdt: string;
  unitCostPoisha: string;
  unitCostBdt: string;
  maxPriceDriftBps: number;
  overallPriceDriftBps: number;
  priceDriftExceeded: boolean;
  priceDriftThresholdBps: number;
  varianceSnapshotStatus: 'PERSISTED' | 'LEGACY_ESTIMATED';
  hasAbnormalWastage: boolean;
  abnormalWastageCostPoisha: string;
  abnormalWastageCostBdt: string;
  vatRebateClawbackPoisha: string;
  vatRebateClawbackBdt: string;
  clawbackNote: string | null;
  journalId: string | null;
  journalNumber?: string | null;
  executedBy: string | null;
  executedByName?: string | null;
  executedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  ingredientVariances: ProductionBatchIngredientDto[];
}

export interface ExecuteProductionBatchInput {
  companyId: string;
  declarationId: string;
  warehouseId: string;
  batchQuantity: string | number; // Quantity of finished goods to produce
  batchDate: string; // YYYY-MM-DD
  batchNumber?: string | null;
  notes?: string | null;
  allowNegativeStock?: boolean;
  canOverrideNegativeStock?: boolean;
  overrideReason?: string | null;
  idempotencyKey: string;
  userId: string;
  sessionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface ProductionBatchExecutionResult {
  batch: ProductionBatchDto;
  journalId: string;
  journalNumber: string;
  replayed: boolean;
  priceDriftExceeded: boolean;
  priceDriftBps: number;
}

// -----------------------------------------------------------------------------
// Database Balance Locking & Stock Helpers
// -----------------------------------------------------------------------------

interface BalanceState {
  quantity: bigint;
  valuePoisha: bigint;
}

function poishaToBdtString(poisha: bigint): string {
  const negative = poisha < 0n;
  const abs = negative ? -poisha : poisha;
  const taka = abs / 100n;
  const rem = abs % 100n;
  return `${negative ? '-' : ''}${taka.toString()}.${rem.toString().padStart(2, '0')}`;
}

async function lockBalance(
  client: PoolClient,
  companyId: string,
  itemId: string,
  warehouseId: string,
): Promise<BalanceState> {
  await client.query(
    `INSERT INTO stock_balances (company_id, item_id, warehouse_id, quantity, value_poisha)
     VALUES ($1,$2,$3,0,0) ON CONFLICT DO NOTHING`,
    [companyId, itemId, warehouseId],
  );
  const result = await client.query<{ quantity: string; value_poisha: string }>(
    `SELECT quantity::text AS quantity, value_poisha::text AS value_poisha
       FROM stock_balances
      WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
      FOR UPDATE`,
    [companyId, itemId, warehouseId],
  );
  const row = result.rows[0];
  if (!row) throw new AppError(500, 'STOCK_BALANCE_MISSING', 'The stock balance could not be locked.');
  return { quantity: parseStoredQuantity(row.quantity), valuePoisha: BigInt(row.value_poisha) };
}

async function updateBalance(
  client: PoolClient,
  companyId: string,
  itemId: string,
  warehouseId: string,
  state: BalanceState,
): Promise<void> {
  const result = await client.query(
    `UPDATE stock_balances
        SET quantity = $4::numeric,
            value_poisha = $5,
            updated_at = now()
      WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
    [companyId, itemId, warehouseId, formatQuantity(state.quantity), state.valuePoisha.toString()],
  );
  if (result.rowCount !== 1) {
    throw new AppError(500, 'STOCK_BALANCE_UPDATE_FAILED', 'The stock balance could not be updated.');
  }
}

function parseNonNegativePoisha(value: string | bigint | number | null | undefined, label: string): bigint {
  if (value === undefined || value === null || value === '') return 0n;
  if (typeof value === 'bigint') {
    if (value < 0n) throw new AppError(400, 'AMOUNT_INVALID', `${label} cannot be negative.`);
    return value;
  }
  const str = String(value).trim();
  if (!/^[0-9]+$/.test(str)) {
    throw new AppError(400, 'AMOUNT_INVALID', `${label} must be a non-negative integer poisha amount.`);
  }
  return BigInt(str);
}

async function assertOpenManufacturingPeriod(client: Queryable, companyId: string, date: string): Promise<void> {
  const result = await client.query<{ id: string; code: string; status: string }>(
    `SELECT id, code, status
       FROM periods
      WHERE company_id = $1 AND start_date <= $2::date AND end_date >= $2::date
      LIMIT 1
      FOR SHARE`,
    [companyId, date],
  );
  const period = result.rows[0];
  if (!period) {
    throw new AppError(
      400,
      'PERIOD_NOT_FOUND',
      `No accounting period is configured for ${date}. Generate the fiscal year before executing production.`,
    );
  }
  if (period.status !== 'OPEN') {
    throw new AppError(
      409,
      'PERIOD_NOT_OPEN',
      `The period ${period.code} is ${period.status}; production batches are accepted only in an OPEN period.`,
      { periodCode: period.code, status: period.status },
    );
  }
}

/**
 * Ensures canonical Bangladesh defaultCoa.ts manufacturing accounts exist for the company:
 * - 1132 Raw Materials & Accessories Inventory
 * - 1134 Work-in-Progress (WIP) Factory Floor
 * - 1130 Merchandise & Stock Inventory (Finished Goods fallback)
 * - 1140 Input VAT Current Account (Mushak 9.1)
 * - 5135 Manufacturing Labor & Overhead Absorbed
 * - 5215 Abnormal Wastage & Inventory Variance Expense
 */
export async function ensureManufacturingAccounts(
  client: PoolClient,
  companyId: string,
): Promise<{
  rawMaterialsAccount: string;
  wipAccount: string;
  finishedGoodsAccount: string;
  inputVatAccount: string;
  absorbedOverheadAccount: string;
  abnormalWastageAccount: string;
}> {
  const accountDefs = [
    {
      code: '1132',
      nameEn: 'Raw Materials & Accessories Inventory',
      nameBn: 'কাঁচামাল ও অ্যাক্সেসরিজ মজুত',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'INVENTORY',
    },
    {
      code: '1134',
      nameEn: 'Work-in-Progress (WIP) Factory Floor',
      nameBn: 'চলমান উৎপাদন মজুত (ডব্লিউআইপি)',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'INVENTORY',
    },
    {
      code: '1130',
      nameEn: 'Merchandise & Stock Inventory',
      nameBn: 'পণ্য ও মজুত ইনভেন্টরি',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'INVENTORY',
    },
    {
      code: '1140',
      nameEn: 'Input VAT Current Account (Mushak 9.1)',
      nameBn: 'ইনপুট ভ্যাট চলতি হিসাব (মূসক ৯.১)',
      accountType: 'ASSET',
      subCategory: 'CURRENT_ASSET',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'VAT_CURRENT_ACCOUNT',
    },
    {
      code: '5135',
      nameEn: 'Manufacturing Labor & Overhead Absorbed',
      nameBn: 'প্রত্যক্ষ শ্রম ও কারখানার উপরি ব্যয় শোষিত',
      accountType: 'EXPENSE',
      subCategory: 'COST_OF_SALES',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
    },
    {
      code: '5215',
      nameEn: 'Abnormal Wastage & Inventory Variance Expense',
      nameBn: 'অস্বাভাবিক অপচয় ও মজুদ পার্থক্য ব্যয়',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
    },
  ];

  const existing = await client.query<{ id: string; code: string }>(
    `SELECT id, code FROM accounts WHERE company_id = $1 AND code = ANY($2)`,
    [companyId, accountDefs.map((a) => a.code)],
  );

  const accountMap: Record<string, string> = {};
  for (const row of existing.rows) {
    accountMap[row.code] = row.id;
  }

  for (const def of accountDefs) {
    if (!accountMap[def.code]) {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO accounts (
           company_id, code, name_en, name_bn, account_type, sub_category,
           ifrs_category, control_subledger, currency, tax_mapping_json, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'BDT', '{}', true)
         ON CONFLICT (company_id, code) DO UPDATE SET is_active = true
         RETURNING id`,
        [
          companyId,
          def.code,
          def.nameEn,
          def.nameBn,
          def.accountType,
          def.subCategory,
          def.ifrsCategory,
          def.controlSubledger,
        ],
      );
      accountMap[def.code] = ins.rows[0]!.id;
    }
  }

  return {
    rawMaterialsAccount: accountMap['1132']!,
    wipAccount: accountMap['1134']!,
    finishedGoodsAccount: accountMap['1130']!,
    inputVatAccount: accountMap['1140']!,
    absorbedOverheadAccount: accountMap['5135']!,
    abnormalWastageAccount: accountMap['5215']!,
  };
}

// -----------------------------------------------------------------------------
// Mushak 4.3 Declaration Service
// -----------------------------------------------------------------------------

export async function createMushak43Declaration(
  pool: Pool,
  input: CreateMushak43Input,
): Promise<Mushak43DeclarationDto> {
  if (!isValidIsoDate(input.effectiveFrom)) {
    throw new AppError(400, 'INVALID_DATE', 'Effective from date must be a valid ISO date in YYYY-MM-DD format.');
  }
  if (input.effectiveTo && !isValidIsoDate(input.effectiveTo)) {
    throw new AppError(400, 'INVALID_DATE', 'Effective to date must be a valid ISO date in YYYY-MM-DD format.');
  }
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new AppError(400, 'INVALID_DATE_RANGE', 'Effective to date cannot be earlier than effective from date.');
  }

  const outputQtyScaled = parsePositiveQuantity(input.outputQuantity, 'Output quantity');
  if (input.ingredients.length === 0) {
    throw new AppError(
      400,
      'BOM_INGREDIENTS_REQUIRED',
      'A Mushak 4.3 declaration requires at least one raw material ingredient.',
    );
  }

  const laborPoisha = parseNonNegativePoisha(input.directLaborCostPoisha, 'Direct labor cost');
  const overheadPoisha = parseNonNegativePoisha(input.manufacturingOverheadPoisha, 'Manufacturing overhead');
  const packagingPoisha = parseNonNegativePoisha(input.packagingCostPoisha, 'Packaging cost');
  const profitMarginBps = input.targetProfitMarginBps ?? 1500;
  const declaredPriceInput = parseNonNegativePoisha(input.declaredRetailPricePoisha, 'Declared retail price');

  return withTransaction(pool, async (client) => {
    // 1. Verify finished item exists and is active
    const itemRes = await client.query<{ id: string; is_stock_item: boolean; status: string; sku: string }>(
      `SELECT id, is_stock_item, status, sku FROM items WHERE company_id = $1 AND id = $2 FOR SHARE`,
      [input.companyId, input.finishedItemId],
    );
    if (!itemRes.rows[0]) throw new AppError(404, 'FINISHED_ITEM_NOT_FOUND', 'Finished goods item not found.');
    if (itemRes.rows[0].status !== 'ACTIVE')
      throw new AppError(409, 'ITEM_INACTIVE', 'Finished goods item is inactive.');
    if (!itemRes.rows[0].is_stock_item) {
      throw new AppError(400, 'ITEM_NOT_STOCK', 'Finished goods item must be a stock item.');
    }

    // 2. Generate or validate declaration number
    let declarationNumber = input.declarationNumber?.trim();
    if (!declarationNumber) {
      const year = input.effectiveFrom.slice(0, 4);
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `m43_seq:${input.companyId}:${year}`,
      ]);
      const countRes = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM mushak_43_declarations WHERE company_id = $1`,
        [input.companyId],
      );
      const nextSeq = Number(countRes.rows[0]?.count ?? '0') + 1;
      declarationNumber = `M43-${year}-${nextSeq.toString().padStart(4, '0')}`;
    }

    const dupCheck = await client.query(
      `SELECT id FROM mushak_43_declarations WHERE company_id = $1 AND declaration_number = $2`,
      [input.companyId, declarationNumber],
    );
    if (dupCheck.rows[0]) {
      throw new AppError(409, 'DECLARATION_NUMBER_EXISTS', `Declaration number ${declarationNumber} already exists.`);
    }

    // 3. Compute costs and Section 46(3) wastage guardrails for each ingredient
    let totalRmCostPoisha = 0n;
    const computedIngredients: Array<{
      rawItemId: string;
      netQuantity: bigint;
      wastageBps: number;
      grossQuantity: bigint;
      unit: string;
      ratePerUnitPoisha: bigint;
      totalCostPoisha: bigint;
      rebatableInputVat: boolean;
      isAbnormalWastage: boolean;
    }> = [];

    for (const ing of input.ingredients) {
      const rawRes = await client.query<{ id: string; status: string; is_stock_item: boolean }>(
        `SELECT id, status, is_stock_item FROM items WHERE company_id = $1 AND id = $2 FOR SHARE`,
        [input.companyId, ing.rawItemId],
      );
      if (!rawRes.rows[0]) {
        throw new AppError(404, 'RAW_ITEM_NOT_FOUND', `Raw material item ${ing.rawItemId} not found.`);
      }
      if (rawRes.rows[0].status !== 'ACTIVE') {
        throw new AppError(409, 'ITEM_INACTIVE', `Raw material item ${ing.rawItemId} is inactive.`);
      }
      if (!rawRes.rows[0].is_stock_item) {
        throw new AppError(400, 'ITEM_NOT_STOCK', `Raw material item ${ing.rawItemId} must be a stock item.`);
      }

      const netScaled = parsePositiveQuantity(ing.netQuantity, 'Ingredient net quantity');
      const wastageBps = Math.max(0, Math.floor(ing.wastageBps ?? 0));
      const grossScaled = calculateGrossQuantityScaled(netScaled, wastageBps);
      const ratePoisha = parseNonNegativePoisha(ing.ratePerUnitPoisha, 'Ingredient rate per unit');
      const ingCostPoisha = calculateIngredientCostPoisha(grossScaled, ratePoisha);
      const abnormal = isAbnormalWastage(wastageBps);

      totalRmCostPoisha += ingCostPoisha;
      computedIngredients.push({
        rawItemId: ing.rawItemId,
        netQuantity: netScaled,
        wastageBps,
        grossQuantity: grossScaled,
        unit: ing.unit.trim(),
        ratePerUnitPoisha: ratePoisha,
        totalCostPoisha: ingCostPoisha,
        rebatableInputVat: ing.rebatableInputVat ?? true,
        isAbnormalWastage: abnormal,
      });
    }

    const totalCostOfProduction = totalRmCostPoisha + laborPoisha + overheadPoisha + packagingPoisha;
    let declaredPrice = declaredPriceInput;
    if (declaredPrice <= 0n) {
      const profitPoisha = (totalCostOfProduction * BigInt(profitMarginBps)) / 10000n;
      declaredPrice = totalCostOfProduction + profitPoisha;
    }

    const declarationId = randomUUID();
    await client.query(
      `INSERT INTO mushak_43_declarations (
         id, company_id, declaration_number, finished_item_id, output_quantity, output_unit,
         effective_from, effective_to, status, nbr_division_office, total_rm_cost_poisha,
         direct_labor_cost_poisha, overhead_cost_poisha, packaging_cost_poisha,
         target_profit_margin_bps, declared_price_poisha
       ) VALUES ($1,$2,$3,$4,$5::numeric,$6,$7::date,$8::date,'DRAFT',$9,$10,$11,$12,$13,$14,$15)`,
      [
        declarationId,
        input.companyId,
        declarationNumber,
        input.finishedItemId,
        formatQuantity(outputQtyScaled),
        input.outputUnit.trim(),
        input.effectiveFrom,
        input.effectiveTo ?? null,
        input.nbrDivisionOffice ?? null,
        totalRmCostPoisha.toString(),
        laborPoisha.toString(),
        overheadPoisha.toString(),
        packagingPoisha.toString(),
        profitMarginBps,
        declaredPrice.toString(),
      ],
    );

    for (const ing of computedIngredients) {
      await client.query(
        `INSERT INTO mushak_43_ingredients (
           id, company_id, declaration_id, raw_item_id, net_quantity, wastage_bps,
           gross_quantity, unit, rate_per_unit_poisha, total_cost_poisha,
           rebatable_input_vat, is_abnormal_wastage
         ) VALUES ($1,$2,$3,$4,$5::numeric,$6,$7::numeric,$8,$9,$10,$11,$12)`,
        [
          randomUUID(),
          input.companyId,
          declarationId,
          ing.rawItemId,
          formatQuantity(ing.netQuantity),
          ing.wastageBps,
          formatQuantity(ing.grossQuantity),
          ing.unit,
          ing.ratePerUnitPoisha.toString(),
          ing.totalCostPoisha.toString(),
          ing.rebatableInputVat,
          ing.isAbnormalWastage,
        ],
      );
    }

    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'inventory.mushak43_created',
      entityType: 'mushak_43_declarations',
      entityId: declarationId,
      after: {
        declarationNumber,
        totalRmCostPoisha: totalRmCostPoisha.toString(),
        declaredPricePoisha: declaredPrice.toString(),
      },
    });

    const full = await getMushak43Declaration(client, input.companyId, declarationId);
    return full!;
  });
}

export async function listMushak43Declarations(
  database: Queryable,
  companyId: string,
  options: { finishedItemId?: string; status?: string; page?: number; pageSize?: number } = {},
): Promise<{ declarations: Mushak43DeclarationDto[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = ['d.company_id = $1'];
  const values: any[] = [companyId];

  if (options.finishedItemId) {
    values.push(options.finishedItemId);
    conditions.push(`d.finished_item_id = $${values.length}`);
  }
  if (options.status) {
    values.push(options.status);
    conditions.push(`d.status = $${values.length}`);
  }

  const whereClause = conditions.join(' AND ');

  const countRes = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM mushak_43_declarations d WHERE ${whereClause}`,
    values,
  );
  const total = Number(countRes.rows[0]?.total ?? '0');

  const rows = await database.query(
    `SELECT d.*, i.sku AS finished_item_sku, i.name_en AS finished_item_name, i.hs_code AS finished_item_hs_code
       FROM mushak_43_declarations d
       JOIN items i ON i.company_id = d.company_id AND i.id = d.finished_item_id
      WHERE ${whereClause}
      ORDER BY d.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, pageSize, offset],
  );

  const declarationIds = rows.rows.map((r: any) => r.id);
  const ingredientMap: Record<string, Mushak43IngredientDto[]> = {};

  if (declarationIds.length > 0) {
    const ingRows = await database.query(
      `SELECT ing.*, raw.sku AS raw_item_sku, raw.name_en AS raw_item_name, raw.hs_code AS raw_item_hs_code
         FROM mushak_43_ingredients ing
         JOIN items raw ON raw.company_id = ing.company_id AND raw.id = ing.raw_item_id
        WHERE ing.company_id = $1 AND ing.declaration_id = ANY($2::uuid[])
        ORDER BY ing.created_at ASC`,
      [companyId, declarationIds],
    );

    for (const ing of ingRows.rows as any[]) {
      let list = ingredientMap[ing.declaration_id];
      if (!list) {
        list = [];
        ingredientMap[ing.declaration_id] = list;
      }
      const rate = BigInt(ing.rate_per_unit_poisha);
      const cost = BigInt(ing.total_cost_poisha);
      list.push({
        id: ing.id,
        declarationId: ing.declaration_id,
        rawItemId: ing.raw_item_id,
        rawItemSku: ing.raw_item_sku,
        rawItemName: ing.raw_item_name,
        rawItemHsCode: ing.raw_item_hs_code,
        netQuantity: ing.net_quantity,
        wastageBps: ing.wastage_bps,
        grossQuantity: ing.gross_quantity,
        unit: ing.unit,
        ratePerUnitPoisha: ing.rate_per_unit_poisha,
        ratePerUnitBdt: poishaToBdtString(rate),
        totalCostPoisha: ing.total_cost_poisha,
        totalCostBdt: poishaToBdtString(cost),
        rebatableInputVat: ing.rebatable_input_vat,
        isAbnormalWastage: ing.is_abnormal_wastage,
      });
    }
  }

  const declarations: Mushak43DeclarationDto[] = rows.rows.map((r: any) => {
    const rm = BigInt(r.total_rm_cost_poisha);
    const labor = BigInt(r.direct_labor_cost_poisha);
    const overhead = BigInt(r.overhead_cost_poisha);
    const pack = BigInt(r.packaging_cost_poisha);
    const totalCost = rm + labor + overhead + pack;
    const declared = BigInt(r.declared_price_poisha);
    const ings = ingredientMap[r.id] ?? [];
    const hasAbnormal = ings.some((i) => i.isAbnormalWastage);

    return {
      id: r.id,
      companyId: r.company_id,
      declarationNumber: r.declaration_number,
      finishedItemId: r.finished_item_id,
      finishedItemSku: r.finished_item_sku,
      finishedItemName: r.finished_item_name,
      finishedItemHsCode: r.finished_item_hs_code,
      outputQuantity: r.output_quantity,
      outputUnit: r.output_unit,
      effectiveFrom: formatDatabaseDate(r.effective_from),
      effectiveTo: r.effective_to ? formatDatabaseDate(r.effective_to) : null,
      status: r.status,
      nbrSubmissionDate: r.nbr_submission_date ? formatDatabaseDate(r.nbr_submission_date) : null,
      nbrDivisionOffice: r.nbr_division_office,
      totalRawMaterialCostPoisha: r.total_rm_cost_poisha,
      totalRawMaterialCostBdt: poishaToBdtString(rm),
      directLaborCostPoisha: r.direct_labor_cost_poisha,
      directLaborCostBdt: poishaToBdtString(labor),
      manufacturingOverheadPoisha: r.overhead_cost_poisha,
      manufacturingOverheadBdt: poishaToBdtString(overhead),
      packagingCostPoisha: r.packaging_cost_poisha,
      packagingCostBdt: poishaToBdtString(pack),
      totalCostOfProductionPoisha: totalCost.toString(),
      totalCostOfProductionBdt: poishaToBdtString(totalCost),
      targetProfitMarginBps: r.target_profit_margin_bps,
      declaredRetailPricePoisha: r.declared_price_poisha,
      declaredRetailPriceBdt: poishaToBdtString(declared),
      hasAbnormalWastage: hasAbnormal,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      ingredients: ings,
    };
  });

  return { declarations, total, page, pageSize };
}

export async function getMushak43Declaration(
  database: Queryable,
  companyId: string,
  declarationId: string,
): Promise<Mushak43DeclarationDto | null> {
  const rowRes = await database.query(
    `SELECT d.*, i.sku AS finished_item_sku, i.name_en AS finished_item_name, i.hs_code AS finished_item_hs_code
       FROM mushak_43_declarations d
       JOIN items i ON i.company_id = d.company_id AND i.id = d.finished_item_id
      WHERE d.company_id = $1 AND d.id = $2`,
    [companyId, declarationId],
  );
  const r = rowRes.rows[0];
  if (!r) return null;

  const ingRows = await database.query(
    `SELECT ing.*, raw.sku AS raw_item_sku, raw.name_en AS raw_item_name, raw.hs_code AS raw_item_hs_code
       FROM mushak_43_ingredients ing
       JOIN items raw ON raw.company_id = ing.company_id AND raw.id = ing.raw_item_id
      WHERE ing.company_id = $1 AND ing.declaration_id = $2
      ORDER BY ing.created_at ASC`,
    [companyId, declarationId],
  );

  const ings: Mushak43IngredientDto[] = ingRows.rows.map((ing: any) => ({
    id: ing.id,
    declarationId: ing.declaration_id,
    rawItemId: ing.raw_item_id,
    rawItemSku: ing.raw_item_sku,
    rawItemName: ing.raw_item_name,
    rawItemHsCode: ing.raw_item_hs_code,
    netQuantity: ing.net_quantity,
    wastageBps: ing.wastage_bps,
    grossQuantity: ing.gross_quantity,
    unit: ing.unit,
    ratePerUnitPoisha: ing.rate_per_unit_poisha,
    ratePerUnitBdt: poishaToBdtString(BigInt(ing.rate_per_unit_poisha)),
    totalCostPoisha: ing.total_cost_poisha,
    totalCostBdt: poishaToBdtString(BigInt(ing.total_cost_poisha)),
    rebatableInputVat: ing.rebatable_input_vat,
    isAbnormalWastage: ing.is_abnormal_wastage,
  }));

  const rm = BigInt(r.total_rm_cost_poisha);
  const labor = BigInt(r.direct_labor_cost_poisha);
  const overhead = BigInt(r.overhead_cost_poisha);
  const pack = BigInt(r.packaging_cost_poisha);
  const totalCost = rm + labor + overhead + pack;
  const declared = BigInt(r.declared_price_poisha);
  const hasAbnormal = ings.some((i) => i.isAbnormalWastage);

  return {
    id: r.id,
    companyId: r.company_id,
    declarationNumber: r.declaration_number,
    finishedItemId: r.finished_item_id,
    finishedItemSku: r.finished_item_sku,
    finishedItemName: r.finished_item_name,
    finishedItemHsCode: r.finished_item_hs_code,
    outputQuantity: r.output_quantity,
    outputUnit: r.output_unit,
    effectiveFrom: formatDatabaseDate(r.effective_from),
    effectiveTo: r.effective_to ? formatDatabaseDate(r.effective_to) : null,
    status: r.status,
    nbrSubmissionDate: r.nbr_submission_date ? formatDatabaseDate(r.nbr_submission_date) : null,
    nbrDivisionOffice: r.nbr_division_office,
    totalRawMaterialCostPoisha: r.total_rm_cost_poisha,
    totalRawMaterialCostBdt: poishaToBdtString(rm),
    directLaborCostPoisha: r.direct_labor_cost_poisha,
    directLaborCostBdt: poishaToBdtString(labor),
    manufacturingOverheadPoisha: r.overhead_cost_poisha,
    manufacturingOverheadBdt: poishaToBdtString(overhead),
    packagingCostPoisha: r.packaging_cost_poisha,
    packagingCostBdt: poishaToBdtString(pack),
    totalCostOfProductionPoisha: totalCost.toString(),
    totalCostOfProductionBdt: poishaToBdtString(totalCost),
    targetProfitMarginBps: r.target_profit_margin_bps,
    declaredRetailPricePoisha: r.declared_price_poisha,
    declaredRetailPriceBdt: poishaToBdtString(declared),
    hasAbnormalWastage: hasAbnormal,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    ingredients: ings,
  };
}

export async function submitMushak43ToNbr(
  pool: Pool,
  input: {
    companyId: string;
    declarationId: string;
    nbrSubmissionDate?: string;
    nbrDivisionOffice?: string;
    approveImmediately?: boolean;
    userId: string;
  },
): Promise<Mushak43DeclarationDto> {
  const subDate = input.nbrSubmissionDate ?? new Date().toISOString().slice(0, 10);
  if (!isValidIsoDate(subDate)) {
    throw new AppError(400, 'INVALID_DATE', 'NBR submission date must be a valid ISO date in YYYY-MM-DD format.');
  }

  return withTransaction(pool, async (client) => {
    const existing = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM mushak_43_declarations WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.declarationId],
    );
    if (!existing.rows[0]) throw new AppError(404, 'DECLARATION_NOT_FOUND', 'Mushak 4.3 declaration not found.');
    if (existing.rows[0].status === 'SUPERSEDED') {
      throw new AppError(
        409,
        'DECLARATION_SUPERSEDED',
        'A superseded Mushak 4.3 declaration cannot be submitted or approved.',
      );
    }

    const newStatus = input.approveImmediately ? 'APPROVED' : 'SUBMITTED_TO_NBR';

    await client.query(
      `UPDATE mushak_43_declarations
          SET status = $3,
              nbr_submission_date = $4::date,
              nbr_division_office = COALESCE($5, nbr_division_office),
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.declarationId, newStatus, subDate, input.nbrDivisionOffice ?? null],
    );

    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'inventory.mushak43_status_updated',
      entityType: 'mushak_43_declarations',
      entityId: input.declarationId,
      after: { status: newStatus, nbrSubmissionDate: subDate },
    });

    const updated = await getMushak43Declaration(client, input.companyId, input.declarationId);
    return updated!;
  });
}

// -----------------------------------------------------------------------------
// Production Batch & IAS 2 WIP / Finished Goods Costing Engine
// -----------------------------------------------------------------------------

/**
 * Executing a production batch (executeProductionBatch):
 * 1. Atomically deducts raw material stock (1132 / item's inventory_account_id) at actual weighted-average cost.
 * 2. Increments finished goods stock (1130 / item's inventory_account_id) at capitalized IAS 2 cost.
 * 3. Enforces Section 46(3) wastage (>10%): expenses abnormal wastage to 5215 (IAS 2.16(a)) and posts
 *    DR 5215 / CR 1140 Input VAT clawback for Mushak 9.1 Part 5 Note 27.
 * 4. Computes Rule 21 input cost drift against declared Mushak 4.3 rates (priceDriftExceeded when > 750 bps).
 * 5. Posts a balanced GL journal using canonical defaultCoa.ts codes (1130, 1132, 1134, 1140, 5135, 5215).
 */
export async function executeProductionBatch(
  pool: Pool,
  input: ExecuteProductionBatchInput,
): Promise<ProductionBatchExecutionResult> {
  if (!isValidIsoDate(input.batchDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Production batch date must be a valid ISO date in YYYY-MM-DD format.');
  }
  const batchQtyScaled = parsePositiveQuantity(input.batchQuantity, 'Production batch quantity');

  if (!input.idempotencyKey || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required for production.');
  }

  const overrideReason = input.overrideReason?.trim() || null;
  if (input.allowNegativeStock) {
    if (!input.canOverrideNegativeStock) {
      throw new AppError(
        403,
        'NEGATIVE_STOCK_OVERRIDE_FORBIDDEN',
        'Negative stock is disabled by default. A controller with OVERRIDE_NEGATIVE_STOCK must authorise the exception.',
      );
    }
    if (!overrideReason || overrideReason.length < 3 || overrideReason.length > 500) {
      throw new AppError(
        400,
        'NEGATIVE_STOCK_OVERRIDE_REASON_REQUIRED',
        'Negative-stock override requires a reason of 3–500 characters.',
      );
    }
  }

  return withTransaction(pool, async (client) => {
    // 0. Idempotency Check & Advisory Lock
    const normalizedKey = input.idempotencyKey.trim();
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `mfg:${input.companyId}:${normalizedKey}`,
    ]);

    const batchReplayCheck = await client.query<{ id: string }>(
      `SELECT id FROM production_batches WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [input.companyId, normalizedKey],
    );
    let replayBatchId = batchReplayCheck.rows[0]?.id ?? null;
    if (!replayBatchId) {
      const replayCheck = await client.query<{ source_doc_id: string | null; source_type: string }>(
        `SELECT source_doc_id, source_type
           FROM stock_movements
          WHERE company_id = $1 AND idempotency_key = $2
          LIMIT 1`,
        [input.companyId, normalizedKey],
      );
      if (replayCheck.rows[0]) {
        if (replayCheck.rows[0].source_type !== 'MANUFACTURING' || !replayCheck.rows[0].source_doc_id) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
            'This Idempotency-Key was already used for another inventory movement.',
          );
        }
        replayBatchId = replayCheck.rows[0].source_doc_id;
      }
    }
    if (replayBatchId) {
      const existingBatch = await getProductionBatch(client, input.companyId, replayBatchId);
      if (existingBatch) {
        const samePayload =
          existingBatch.declarationId === input.declarationId &&
          existingBatch.warehouseId === input.warehouseId &&
          existingBatch.batchDate === input.batchDate &&
          parseStoredQuantity(existingBatch.batchQuantity) === batchQtyScaled &&
          (!input.batchNumber?.trim() || existingBatch.batchNumber === input.batchNumber.trim());
        if (!samePayload) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
            'This Idempotency-Key was already used for a different production batch payload.',
            { existingBatchId: existingBatch.id },
          );
        }
        return {
          batch: existingBatch,
          journalId: existingBatch.journalId ?? '',
          journalNumber: existingBatch.journalNumber ?? '',
          replayed: true,
          priceDriftExceeded: existingBatch.priceDriftExceeded,
          priceDriftBps: existingBatch.maxPriceDriftBps,
        };
      }
    }

    await assertOpenManufacturingPeriod(client, input.companyId, input.batchDate);

    // 1. Lock and load Mushak 4.3 Declaration
    const declRes = await client.query(
      `SELECT d.*, i.sku AS finished_item_sku, i.name_en AS finished_item_name,
              i.inventory_account_id AS finished_inventory_account_id
         FROM mushak_43_declarations d
         JOIN items i ON i.company_id = d.company_id AND i.id = d.finished_item_id
        WHERE d.company_id = $1 AND d.id = $2 FOR SHARE`,
      [input.companyId, input.declarationId],
    );
    const decl = declRes.rows[0];
    if (!decl) throw new AppError(404, 'DECLARATION_NOT_FOUND', 'Mushak 4.3 declaration not found.');
    if (decl.status === 'DRAFT') {
      throw new AppError(
        409,
        'DECLARATION_NOT_SUBMITTED',
        'Cannot execute production against a DRAFT Mushak 4.3 declaration. Submit or approve the declaration first.',
      );
    }
    if (decl.status === 'SUPERSEDED') {
      throw new AppError(409, 'DECLARATION_SUPERSEDED', 'Cannot execute production against a superseded declaration.');
    }
    if (decl.status !== 'APPROVED' && decl.status !== 'SUBMITTED_TO_NBR') {
      throw new AppError(
        409,
        'DECLARATION_STATUS_INVALID',
        `Cannot execute production against a Mushak 4.3 declaration with status ${decl.status}.`,
      );
    }

    const effectiveFrom = formatDatabaseDate(decl.effective_from);
    const effectiveTo = decl.effective_to ? formatDatabaseDate(decl.effective_to) : null;
    if (input.batchDate < effectiveFrom) {
      throw new AppError(
        409,
        'DECLARATION_NOT_EFFECTIVE',
        `Mushak 4.3 declaration ${decl.declaration_number} is not effective until ${effectiveFrom}.`,
      );
    }
    if (effectiveTo && input.batchDate > effectiveTo) {
      throw new AppError(
        409,
        'DECLARATION_EXPIRED',
        `Mushak 4.3 declaration ${decl.declaration_number} expired on ${effectiveTo}.`,
      );
    }

    const declOutputScaled = parseStoredQuantity(decl.output_quantity);
    if (declOutputScaled <= 0n) {
      throw new AppError(500, 'DECLARATION_OUTPUT_INVALID', 'Declaration output quantity must be greater than zero.');
    }

    // 2. Lock and load Warehouse
    const whRes = await client.query<{ id: string; code: string; name_en: string; status: string }>(
      `SELECT id, code, name_en, status FROM warehouses WHERE company_id = $1 AND id = $2 FOR SHARE`,
      [input.companyId, input.warehouseId],
    );
    const warehouse = whRes.rows[0];
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found.');
    if (warehouse.status !== 'ACTIVE') throw new AppError(409, 'WAREHOUSE_INACTIVE', 'Warehouse is inactive.');

    // 3. Load declaration ingredients
    const ingRows = await client.query(
      `SELECT ing.*, raw.sku AS raw_item_sku, raw.name_en AS raw_item_name, raw.status AS raw_item_status,
              raw.inventory_account_id AS raw_inventory_account_id
         FROM mushak_43_ingredients ing
         JOIN items raw ON raw.company_id = ing.company_id AND raw.id = ing.raw_item_id
        WHERE ing.company_id = $1 AND ing.declaration_id = $2
        ORDER BY ing.created_at ASC`,
      [input.companyId, input.declarationId],
    );
    if (ingRows.rows.length === 0) {
      throw new AppError(400, 'DECLARATION_EMPTY', 'Declaration has no raw material ingredients.');
    }

    // 4. Compute batch numbers and IDs
    const batchId = randomUUID();
    let batchNumber = input.batchNumber?.trim();
    if (!batchNumber) {
      const year = input.batchDate.slice(0, 4);
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `prod_batch_seq:${input.companyId}:${year}`,
      ]);
      const countRes = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM production_batches WHERE company_id = $1`,
        [input.companyId],
      );
      const nextSeq = Number(countRes.rows[0]?.count ?? '0') + 1;
      batchNumber = `PB-${year}-${nextSeq.toString().padStart(4, '0')}`;
    }

    // 5. Aggregate duplicate rawItemId ingredients so total consumption is checked and deducted once per item,
    //    and lock all stock_balances (raw items + finished item) in deterministic sorted itemId order.
    interface AggregatedRawItem {
      rawItemId: string;
      rawItemSku: string;
      rawInventoryAccountId: string | null;
      requiredNetScaled: bigint;
      requiredGrossScaled: bigint;
      abnormalQtyScaled: bigint;
      rebatableAbnormalQtyScaled: bigint;
      declaredCostPoisha: bigint;
      hasAbnormalWastage: boolean;
    }

    const aggregatedMap = new Map<string, AggregatedRawItem>();
    for (const ing of ingRows.rows) {
      const ingNetScaled = parseStoredQuantity(ing.net_quantity);
      const wastageBps = ing.wastage_bps;
      const declaredRatePoisha = BigInt(ing.rate_per_unit_poisha);

      const requiredNetScaled = divideRoundHalfUp(ingNetScaled * batchQtyScaled, declOutputScaled);
      const requiredGrossScaled = calculateGrossQuantityScaled(requiredNetScaled, wastageBps);
      const declaredCostPoisha = calculateIngredientCostPoisha(requiredGrossScaled, declaredRatePoisha);

      const abnormal = isAbnormalWastage(wastageBps);
      const abnormalBps = abnormal ? wastageBps - ABNORMAL_WASTAGE_THRESHOLD_BPS : 0;
      const abnormalQtyScaled = abnormalBps > 0 ? (requiredNetScaled * BigInt(abnormalBps)) / 10000n : 0n;
      const rebatableAbnormalQtyScaled = ing.rebatable_input_vat ? abnormalQtyScaled : 0n;

      const existingAgg = aggregatedMap.get(ing.raw_item_id);
      if (existingAgg) {
        existingAgg.requiredNetScaled += requiredNetScaled;
        existingAgg.requiredGrossScaled += requiredGrossScaled;
        existingAgg.abnormalQtyScaled += abnormalQtyScaled;
        existingAgg.rebatableAbnormalQtyScaled += rebatableAbnormalQtyScaled;
        existingAgg.declaredCostPoisha += declaredCostPoisha;
        existingAgg.hasAbnormalWastage = existingAgg.hasAbnormalWastage || abnormal;
      } else {
        aggregatedMap.set(ing.raw_item_id, {
          rawItemId: ing.raw_item_id,
          rawItemSku: ing.raw_item_sku,
          rawInventoryAccountId: ing.raw_inventory_account_id ?? null,
          requiredNetScaled,
          requiredGrossScaled,
          abnormalQtyScaled,
          rebatableAbnormalQtyScaled,
          declaredCostPoisha,
          hasAbnormalWastage: abnormal,
        });
      }
    }

    const sortedLockItemIds = [...new Set([...aggregatedMap.keys(), decl.finished_item_id as string])].sort();
    const balancesMap = new Map<string, BalanceState>();
    for (const itemId of sortedLockItemIds) {
      balancesMap.set(itemId, await lockBalance(client, input.companyId, itemId, warehouse.id));
    }

    // 6. Cost raw-material consumption at actual weighted-average stock_balances unit cost (B-05),
    //    compute Section 46(3) abnormal wastage / VAT clawback (UHR-18), and compute Rule 21 cost drift (F-04).
    let totalBatchRmCostPoisha = 0n;
    let totalDeclaredRmCostPoisha = 0n;
    let hasAbnormalWastage = false;
    let totalAbnormalCostPoisha = 0n;
    let totalVatClawbackPoisha = 0n;
    let maxPriceDriftBps = 0;

    interface RmPlan {
      movementId: string;
      rawItemId: string;
      rawItemSku: string;
      rawInventoryAccountId: string | null;
      requiredNetScaled: bigint;
      requiredGrossScaled: bigint;
      declaredUnitRatePoisha: bigint;
      declaredCostPoisha: bigint;
      unitCostPoisha: bigint;
      actualCostPoisha: bigint;
      costVariancePoisha: bigint;
      priceDriftBps: number;
      priceDriftExceeded: boolean;
      hasAbnormalWastage: boolean;
      abnormalCostPoisha: bigint;
      vatClawbackPoisha: bigint;
      balanceAfterQuantity: bigint;
      balanceAfterValuePoisha: bigint;
      negativeOverride: boolean;
    }
    const rmPlans: RmPlan[] = [];

    for (const rawItemId of [...aggregatedMap.keys()].sort()) {
      const agg = aggregatedMap.get(rawItemId)!;
      if (agg.requiredGrossScaled <= 0n) continue;

      const balance = balancesMap.get(rawItemId)!;
      const willGoNegative = balance.quantity < agg.requiredGrossScaled;
      if (willGoNegative && !input.allowNegativeStock) {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK',
          `Insufficient stock for raw material ${agg.rawItemSku} at ${warehouse.code}. Required: ${formatQuantity(agg.requiredGrossScaled)}, Available: ${formatQuantity(balance.quantity)}.`,
        );
      }

      const declaredUnitRatePoisha = impliedUnitCostPoisha(agg.requiredGrossScaled, agg.declaredCostPoisha);

      // Weighted-average costing from stock_balances without clamping divergence
      let actualCostPoisha: bigint;
      let actualUnitCostPoisha: bigint;
      if (balance.quantity > 0n && agg.requiredGrossScaled === balance.quantity) {
        actualCostPoisha = balance.valuePoisha;
        actualUnitCostPoisha = impliedUnitCostPoisha(agg.requiredGrossScaled, actualCostPoisha);
      } else if (balance.quantity > 0n) {
        actualCostPoisha = outboundValuePoisha(agg.requiredGrossScaled, balance.quantity, balance.valuePoisha);
        actualUnitCostPoisha = impliedUnitCostPoisha(agg.requiredGrossScaled, actualCostPoisha);
      } else {
        // Negative-stock override when starting balance is zero or negative
        const fallbackUnitCost =
          balance.quantity < 0n && balance.valuePoisha < 0n
            ? impliedUnitCostPoisha(balance.quantity, balance.valuePoisha)
            : declaredUnitRatePoisha;
        actualUnitCostPoisha = fallbackUnitCost > 0n ? fallbackUnitCost : 0n;
        actualCostPoisha =
          actualUnitCostPoisha > 0n ? receiptValuePoisha(agg.requiredGrossScaled, actualUnitCostPoisha) : 0n;
      }

      const balanceAfterQuantity = balance.quantity - agg.requiredGrossScaled;
      const balanceAfterValuePoisha = balance.valuePoisha - actualCostPoisha;
      balancesMap.set(rawItemId, { quantity: balanceAfterQuantity, valuePoisha: balanceAfterValuePoisha });

      totalBatchRmCostPoisha += actualCostPoisha;
      totalDeclaredRmCostPoisha += agg.declaredCostPoisha;

      // Input cost drift check against declared Mushak 4.3 rate_per_unit_poisha (Rule 21 > 7.5% / 750 bps)
      const itemDriftBps = calculatePriceDriftBps(declaredUnitRatePoisha, actualUnitCostPoisha);
      if (itemDriftBps > maxPriceDriftBps) {
        maxPriceDriftBps = itemDriftBps;
      }

      // Section 46(3) abnormal wastage (>10%) cost & Input VAT rebate clawback
      let itemAbnormalCost = 0n;
      let itemVatClawback = 0n;
      if (agg.hasAbnormalWastage) {
        hasAbnormalWastage = true;
        if (agg.abnormalQtyScaled > 0n && actualCostPoisha > 0n) {
          itemAbnormalCost =
            agg.abnormalQtyScaled >= agg.requiredGrossScaled
              ? actualCostPoisha
              : divideRoundHalfUp(actualCostPoisha * agg.abnormalQtyScaled, agg.requiredGrossScaled);
          totalAbnormalCostPoisha += itemAbnormalCost;

          if (agg.rebatableAbnormalQtyScaled > 0n) {
            const rebatableAbnormalCost =
              agg.rebatableAbnormalQtyScaled >= agg.requiredGrossScaled
                ? actualCostPoisha
                : divideRoundHalfUp(actualCostPoisha * agg.rebatableAbnormalQtyScaled, agg.requiredGrossScaled);
            itemVatClawback = (rebatableAbnormalCost * BigInt(STANDARD_VAT_RATE_BPS)) / 10000n;
            totalVatClawbackPoisha += itemVatClawback;
          }
        }
      }

      rmPlans.push({
        movementId: randomUUID(),
        rawItemId,
        rawItemSku: agg.rawItemSku,
        rawInventoryAccountId: agg.rawInventoryAccountId,
        requiredNetScaled: agg.requiredNetScaled,
        requiredGrossScaled: agg.requiredGrossScaled,
        declaredUnitRatePoisha,
        declaredCostPoisha: agg.declaredCostPoisha,
        unitCostPoisha: actualUnitCostPoisha,
        actualCostPoisha,
        costVariancePoisha: actualCostPoisha - agg.declaredCostPoisha,
        priceDriftBps: itemDriftBps,
        priceDriftExceeded: itemDriftBps > MUSHAK_43_PRICE_DRIFT_THRESHOLD_BPS,
        hasAbnormalWastage: agg.hasAbnormalWastage,
        abnormalCostPoisha: itemAbnormalCost,
        vatClawbackPoisha: itemVatClawback,
        balanceAfterQuantity,
        balanceAfterValuePoisha,
        negativeOverride: willGoNegative,
      });
    }

    const overallDriftBps = calculatePriceDriftBps(totalDeclaredRmCostPoisha, totalBatchRmCostPoisha);
    if (overallDriftBps > maxPriceDriftBps) {
      maxPriceDriftBps = overallDriftBps;
    }
    const priceDriftExceeded = maxPriceDriftBps > MUSHAK_43_PRICE_DRIFT_THRESHOLD_BPS;

    // 7. Direct Labor & Overhead absorption (IAS 2 standard allocation)
    const declLabor = BigInt(decl.direct_labor_cost_poisha);
    const declOverhead = BigInt(decl.overhead_cost_poisha);
    const declPackaging = BigInt(decl.packaging_cost_poisha);

    const batchLaborPoisha = divideRoundHalfUp(declLabor * batchQtyScaled, declOutputScaled);
    const batchOverheadPoisha = divideRoundHalfUp(declOverhead * batchQtyScaled, declOutputScaled);
    const batchPackagingPoisha = divideRoundHalfUp(declPackaging * batchQtyScaled, declOutputScaled);
    const absorbedOverheadPoisha = batchLaborPoisha + batchOverheadPoisha + batchPackagingPoisha;

    // IAS 2.16(a): Abnormal wastage is expensed to 5215 rather than capitalized into Finished Goods inventory.
    const capitalizedRmCostPoisha =
      totalBatchRmCostPoisha >= totalAbnormalCostPoisha ? totalBatchRmCostPoisha - totalAbnormalCostPoisha : 0n;
    const capitalizedBatchCostPoisha = capitalizedRmCostPoisha + absorbedOverheadPoisha;
    const unitCostPoisha = divideRoundHalfUp(capitalizedBatchCostPoisha * QUANTITY_SCALE, batchQtyScaled);

    // 8. Compute finished goods stock balance update (already locked in sorted order)
    const fgBalance = balancesMap.get(decl.finished_item_id)!;
    const fgBalanceAfterQty = fgBalance.quantity + batchQtyScaled;
    const fgBalanceAfterValue = fgBalance.valuePoisha + capitalizedBatchCostPoisha;

    // 9. Ensure canonical defaultCoa.ts manufacturing accounts exist
    const {
      rawMaterialsAccount,
      finishedGoodsAccount,
      inputVatAccount,
      absorbedOverheadAccount,
      abnormalWastageAccount,
    } = await ensureManufacturingAccounts(client, input.companyId);

    const fgAccountId = (decl.finished_inventory_account_id as string | null) ?? finishedGoodsAccount;

    // Group RM credit by each raw item's inventory_account_id (fallback 1132) so GL and subledger stay reconciled
    const rmCreditsByAccount = new Map<string, bigint>();
    for (const plan of rmPlans) {
      if (plan.actualCostPoisha <= 0n) continue;
      const acctId = plan.rawInventoryAccountId ?? rawMaterialsAccount;
      rmCreditsByAccount.set(acctId, (rmCreditsByAccount.get(acctId) ?? 0n) + plan.actualCostPoisha);
    }

    // 10. Build balanced General Ledger Journal (guarding zero-cost lines)
    const journalLines: Array<{ accountId: string; debit: string; credit: string; memo?: string }> = [];

    if (capitalizedBatchCostPoisha > 0n) {
      journalLines.push({
        accountId: fgAccountId,
        debit: formatPoishaAsBdt(capitalizedBatchCostPoisha),
        credit: '0.00',
        memo: `DR Finished Goods Inventory — ${decl.finished_item_sku} (${formatQuantity(batchQtyScaled)} ${decl.output_unit})`,
      });
    }

    if (totalAbnormalCostPoisha > 0n) {
      journalLines.push({
        accountId: abnormalWastageAccount,
        debit: formatPoishaAsBdt(totalAbnormalCostPoisha),
        credit: '0.00',
        memo: `DR 5215 Abnormal Wastage Expense (IAS 2.16(a) >10% wastage) — batch ${batchNumber}`,
      });
    }

    if (totalVatClawbackPoisha > 0n) {
      journalLines.push({
        accountId: abnormalWastageAccount,
        debit: formatPoishaAsBdt(totalVatClawbackPoisha),
        credit: '0.00',
        memo: `DR 5215 Input VAT Rebate Clawback (${MUSHAK_9_1_NOTE_27_CITATION}) — batch ${batchNumber}`,
      });
    }

    for (const [acctId, amount] of rmCreditsByAccount.entries()) {
      if (amount > 0n) {
        journalLines.push({
          accountId: acctId,
          debit: '0.00',
          credit: formatPoishaAsBdt(amount),
          memo: `CR Raw Materials Inventory consumed in batch ${batchNumber}`,
        });
      }
    }

    if (absorbedOverheadPoisha > 0n) {
      journalLines.push({
        accountId: absorbedOverheadAccount,
        debit: '0.00',
        credit: formatPoishaAsBdt(absorbedOverheadPoisha),
        memo: `CR 5135 Manufacturing Labor & Overhead Absorbed (IAS 2 standard costing)`,
      });
    }

    if (totalVatClawbackPoisha > 0n) {
      journalLines.push({
        accountId: inputVatAccount,
        debit: '0.00',
        credit: formatPoishaAsBdt(totalVatClawbackPoisha),
        memo: `CR 1140 Input VAT Current Account clawback on abnormal wastage (Section 46(3))`,
      });
    }

    const orgId = await getCompanyOrgId(client, input.companyId);

    let resolvedSessionId = input.sessionId ?? null;
    if (!resolvedSessionId) {
      const sessRes = await client.query<{ id: string }>(
        `SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
        [input.userId],
      );
      if (sessRes.rows[0]) resolvedSessionId = sessRes.rows[0].id;
    }

    let journalId: string | null = null;
    let journalNumber = '';
    if (journalLines.length >= 2) {
      const journal = await postSystemJournalWithinTransaction(client, {
        organisationId: orgId,
        actorUserId: input.userId,
        sessionId: (resolvedSessionId ?? null) as unknown as string,
        ip: input.ip ?? '127.0.0.1',
        userAgent: input.userAgent ?? null,
        requestId: input.requestId ?? `req-prod-${randomUUID()}`,
        companyId: input.companyId,
        date: input.batchDate,
        narration: `Production Batch ${batchNumber} — Finished Item ${decl.finished_item_sku} (BOM ${decl.declaration_number})`,
        sourceModule: 'MANUFACTURING',
        operation: 'MANUFACTURING_PRODUCTION_BATCH',
        sourceDocId: batchId,
        sourceDocRef: batchNumber,
        idempotencyKey: `MFG:${batchId}`,
        lines: journalLines,
      });
      journalId = journal.id;
      journalNumber = journal.journalNumber ?? '';
    } else {
      await assertOpenManufacturingPeriod(client, input.companyId, input.batchDate);
    }

    // 11. Update stock balances and insert stock movements linking journalId directly
    let movementNo = 1;
    for (const plan of rmPlans) {
      await updateBalance(client, input.companyId, plan.rawItemId, warehouse.id, {
        quantity: plan.balanceAfterQuantity,
        valuePoisha: plan.balanceAfterValuePoisha,
      });

      await client.query(
        `INSERT INTO stock_movements (
           id, company_id, command_id, movement_no, idempotency_key, movement_type, movement_date,
           item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
           balance_after_value_poisha, source_type, source_ref, source_doc_id, journal_id,
           negative_stock_override, override_reason, created_by
         ) VALUES (
           $1,$2,$3,$4,$5,'ISSUE',$6,$7,$8,$9::numeric,$10,$11,$12::numeric,$13,'MANUFACTURING',$14,$15,$16,$17,$18,$19
         )`,
        [
          plan.movementId,
          input.companyId,
          batchId,
          movementNo++,
          normalizedKey,
          input.batchDate,
          plan.rawItemId,
          warehouse.id,
          formatQuantity(plan.requiredGrossScaled),
          plan.unitCostPoisha.toString(),
          plan.actualCostPoisha.toString(),
          formatQuantity(plan.balanceAfterQuantity),
          plan.balanceAfterValuePoisha.toString(),
          batchNumber,
          batchId,
          journalId,
          plan.negativeOverride,
          plan.negativeOverride ? overrideReason : null,
          input.userId,
        ],
      );
    }

    // Finished Goods stock balance & movement
    await updateBalance(client, input.companyId, decl.finished_item_id, warehouse.id, {
      quantity: fgBalanceAfterQty,
      valuePoisha: fgBalanceAfterValue,
    });

    await client.query(
      `INSERT INTO stock_movements (
         id, company_id, command_id, movement_no, idempotency_key, movement_type, movement_date,
         item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
         balance_after_value_poisha, source_type, source_ref, source_doc_id, journal_id,
         negative_stock_override, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,'GRN_RECEIPT',$6,$7,$8,$9::numeric,$10,$11,$12::numeric,$13,'MANUFACTURING',$14,$15,$16,false,$17
       )`,
      [
        randomUUID(),
        input.companyId,
        batchId,
        movementNo,
        normalizedKey,
        input.batchDate,
        decl.finished_item_id,
        warehouse.id,
        formatQuantity(batchQtyScaled),
        unitCostPoisha.toString(),
        capitalizedBatchCostPoisha.toString(),
        formatQuantity(fgBalanceAfterQty),
        fgBalanceAfterValue.toString(),
        batchNumber,
        batchId,
        journalId,
        input.userId,
      ],
    );

    // 12. Persist production batch record & immutable per-ingredient variance snapshot (FLOW-008)
    const clawbackNote = hasAbnormalWastage ? MUSHAK_9_1_NOTE_27_CITATION : null;

    await client.query(
      `INSERT INTO production_batches (
         id, company_id, batch_number, declaration_id, finished_item_id, warehouse_id,
         batch_date, batch_quantity, status, declared_rm_cost_poisha, total_rm_cost_poisha,
         direct_labor_cost_poisha, overhead_cost_poisha, packaging_cost_poisha, total_cost_poisha,
         unit_cost_poisha, max_price_drift_bps, overall_price_drift_bps, price_drift_exceeded,
         price_drift_threshold_bps, variance_snapshot_status, has_abnormal_wastage,
         abnormal_wastage_cost_poisha, vat_rebate_clawback_poisha, clawback_note,
         journal_id, idempotency_key, executed_by, executed_at, notes
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7::date,$8::numeric,'COMPLETED',$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'PERSISTED',$20,$21,$22,$23,$24,$25,$26,now(),$27
       )`,
      [
        batchId,
        input.companyId,
        batchNumber,
        input.declarationId,
        decl.finished_item_id,
        warehouse.id,
        input.batchDate,
        formatQuantity(batchQtyScaled),
        totalDeclaredRmCostPoisha.toString(),
        totalBatchRmCostPoisha.toString(),
        batchLaborPoisha.toString(),
        batchOverheadPoisha.toString(),
        batchPackagingPoisha.toString(),
        capitalizedBatchCostPoisha.toString(),
        unitCostPoisha.toString(),
        maxPriceDriftBps,
        overallDriftBps,
        priceDriftExceeded,
        MUSHAK_43_PRICE_DRIFT_THRESHOLD_BPS,
        hasAbnormalWastage,
        totalAbnormalCostPoisha.toString(),
        totalVatClawbackPoisha.toString(),
        clawbackNote,
        journalId,
        normalizedKey,
        input.userId,
        input.notes ?? null,
      ],
    );

    for (const [idx, plan] of rmPlans.entries()) {
      await client.query(
        `INSERT INTO production_batch_ingredients (
           id, company_id, batch_id, line_no, raw_item_id,
           required_net_quantity, required_gross_quantity,
           declared_unit_rate_poisha, declared_cost_poisha,
           actual_unit_cost_poisha, actual_cost_poisha, cost_variance_poisha,
           price_drift_bps, price_drift_exceeded,
           has_abnormal_wastage, abnormal_cost_poisha, vat_clawback_poisha,
           stock_movement_id
         ) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          randomUUID(),
          input.companyId,
          batchId,
          idx + 1,
          plan.rawItemId,
          formatQuantity(plan.requiredNetScaled),
          formatQuantity(plan.requiredGrossScaled),
          plan.declaredUnitRatePoisha.toString(),
          plan.declaredCostPoisha.toString(),
          plan.unitCostPoisha.toString(),
          plan.actualCostPoisha.toString(),
          plan.costVariancePoisha.toString(),
          plan.priceDriftBps,
          plan.priceDriftExceeded,
          plan.hasAbnormalWastage,
          plan.abnormalCostPoisha.toString(),
          plan.vatClawbackPoisha.toString(),
          plan.movementId,
        ],
      );
    }

    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'manufacturing.batch_executed',
      entityType: 'production_batches',
      entityId: batchId,
      after: {
        batchNumber,
        finishedItemSku: decl.finished_item_sku,
        batchQuantity: formatQuantity(batchQtyScaled),
        declaredRmCostPoisha: totalDeclaredRmCostPoisha.toString(),
        totalCostPoisha: capitalizedBatchCostPoisha.toString(),
        journalId,
        journalNumber,
        hasAbnormalWastage,
        abnormalWastageCostPoisha: totalAbnormalCostPoisha.toString(),
        vatRebateClawbackPoisha: totalVatClawbackPoisha.toString(),
        overallPriceDriftBps: overallDriftBps,
        priceDriftBps: maxPriceDriftBps,
        priceDriftExceeded,
      },
    });

    const fullBatch = await getProductionBatch(client, input.companyId, batchId);
    return {
      batch: fullBatch!,
      journalId: journalId ?? '',
      journalNumber,
      replayed: false,
      priceDriftExceeded,
      priceDriftBps: maxPriceDriftBps,
    };
  });
}

async function loadBatchIngredientVariances(
  database: Queryable,
  companyId: string,
  batchIds: string[],
): Promise<Map<string, ProductionBatchIngredientDto[]>> {
  const byBatch = new Map<string, ProductionBatchIngredientDto[]>();
  if (batchIds.length === 0) return byBatch;

  const rows = await database.query<{
    id: string;
    batch_id: string;
    line_no: number;
    raw_item_id: string;
    raw_item_sku: string;
    raw_item_name: string;
    unit: string;
    required_net_quantity: string;
    required_gross_quantity: string;
    declared_unit_rate_poisha: string;
    declared_cost_poisha: string;
    actual_unit_cost_poisha: string;
    actual_cost_poisha: string;
    cost_variance_poisha: string;
    price_drift_bps: number;
    price_drift_exceeded: boolean;
    has_abnormal_wastage: boolean;
    abnormal_cost_poisha: string;
    vat_clawback_poisha: string;
    stock_movement_id: string | null;
  }>(
    `SELECT pbi.id,
            pbi.batch_id,
            pbi.line_no,
            pbi.raw_item_id,
            i.sku AS raw_item_sku,
            i.name_en AS raw_item_name,
            i.unit,
            pbi.required_net_quantity::text AS required_net_quantity,
            pbi.required_gross_quantity::text AS required_gross_quantity,
            pbi.declared_unit_rate_poisha::text AS declared_unit_rate_poisha,
            pbi.declared_cost_poisha::text AS declared_cost_poisha,
            pbi.actual_unit_cost_poisha::text AS actual_unit_cost_poisha,
            pbi.actual_cost_poisha::text AS actual_cost_poisha,
            pbi.cost_variance_poisha::text AS cost_variance_poisha,
            pbi.price_drift_bps,
            pbi.price_drift_exceeded,
            pbi.has_abnormal_wastage,
            pbi.abnormal_cost_poisha::text AS abnormal_cost_poisha,
            pbi.vat_clawback_poisha::text AS vat_clawback_poisha,
            pbi.stock_movement_id
       FROM production_batch_ingredients pbi
       JOIN items i ON i.company_id = pbi.company_id AND i.id = pbi.raw_item_id
      WHERE pbi.company_id = $1 AND pbi.batch_id = ANY($2::uuid[])
      ORDER BY pbi.batch_id ASC, pbi.line_no ASC`,
    [companyId, batchIds],
  );

  for (const row of rows.rows) {
    const list = byBatch.get(row.batch_id) ?? [];
    list.push({
      id: row.id,
      lineNo: row.line_no,
      rawItemId: row.raw_item_id,
      rawItemSku: row.raw_item_sku,
      rawItemName: row.raw_item_name,
      unit: row.unit,
      requiredNetQuantity: row.required_net_quantity,
      requiredGrossQuantity: row.required_gross_quantity,
      declaredUnitRatePoisha: row.declared_unit_rate_poisha,
      declaredUnitRateBdt: poishaToBdtString(BigInt(row.declared_unit_rate_poisha)),
      declaredCostPoisha: row.declared_cost_poisha,
      declaredCostBdt: poishaToBdtString(BigInt(row.declared_cost_poisha)),
      actualUnitCostPoisha: row.actual_unit_cost_poisha,
      actualUnitCostBdt: poishaToBdtString(BigInt(row.actual_unit_cost_poisha)),
      actualCostPoisha: row.actual_cost_poisha,
      actualCostBdt: poishaToBdtString(BigInt(row.actual_cost_poisha)),
      costVariancePoisha: row.cost_variance_poisha,
      costVarianceBdt: poishaToBdtString(BigInt(row.cost_variance_poisha)),
      priceDriftBps: Number(row.price_drift_bps),
      priceDriftExceeded: Boolean(row.price_drift_exceeded),
      hasAbnormalWastage: Boolean(row.has_abnormal_wastage),
      abnormalCostPoisha: row.abnormal_cost_poisha,
      vatClawbackPoisha: row.vat_clawback_poisha,
      stockMovementId: row.stock_movement_id,
    });
    byBatch.set(row.batch_id, list);
  }
  return byBatch;
}

function mapProductionBatchRow(r: any, ingredientVariances: ProductionBatchIngredientDto[]): ProductionBatchDto {
  const declaredRm = BigInt(r.declared_rm_cost_poisha ?? '0');
  const rm = BigInt(r.total_rm_cost_poisha);
  const labor = BigInt(r.direct_labor_cost_poisha);
  const overhead = BigInt(r.overhead_cost_poisha);
  const pack = BigInt(r.packaging_cost_poisha);
  const totalCost = BigInt(r.total_cost_poisha);
  const unitCost = BigInt(r.unit_cost_poisha);
  const abnormalCost = BigInt(r.abnormal_wastage_cost_poisha);
  const clawback = BigInt(r.vat_rebate_clawback_poisha);

  return {
    id: r.id,
    companyId: r.company_id,
    batchNumber: r.batch_number,
    declarationId: r.declaration_id,
    declarationNumber: r.declaration_number,
    finishedItemId: r.finished_item_id,
    finishedItemSku: r.finished_item_sku,
    finishedItemName: r.finished_item_name,
    warehouseId: r.warehouse_id,
    warehouseCode: r.warehouse_code,
    warehouseName: r.warehouse_name,
    batchDate: formatDatabaseDate(r.batch_date),
    batchQuantity: r.batch_quantity,
    status: r.status,
    declaredRawMaterialCostPoisha: declaredRm.toString(),
    declaredRawMaterialCostBdt: poishaToBdtString(declaredRm),
    totalRawMaterialCostPoisha: r.total_rm_cost_poisha,
    totalRawMaterialCostBdt: poishaToBdtString(rm),
    directLaborCostPoisha: r.direct_labor_cost_poisha,
    directLaborCostBdt: poishaToBdtString(labor),
    manufacturingOverheadPoisha: r.overhead_cost_poisha,
    manufacturingOverheadBdt: poishaToBdtString(overhead),
    packagingCostPoisha: r.packaging_cost_poisha,
    packagingCostBdt: poishaToBdtString(pack),
    totalCostPoisha: r.total_cost_poisha,
    totalCostBdt: poishaToBdtString(totalCost),
    unitCostPoisha: r.unit_cost_poisha,
    unitCostBdt: poishaToBdtString(unitCost),
    maxPriceDriftBps: Number(r.max_price_drift_bps ?? 0),
    overallPriceDriftBps: Number(r.overall_price_drift_bps ?? 0),
    priceDriftExceeded: Boolean(r.price_drift_exceeded),
    priceDriftThresholdBps: Number(r.price_drift_threshold_bps ?? MUSHAK_43_PRICE_DRIFT_THRESHOLD_BPS),
    varianceSnapshotStatus: r.variance_snapshot_status === 'LEGACY_ESTIMATED' ? 'LEGACY_ESTIMATED' : 'PERSISTED',
    hasAbnormalWastage: r.has_abnormal_wastage,
    abnormalWastageCostPoisha: r.abnormal_wastage_cost_poisha,
    abnormalWastageCostBdt: poishaToBdtString(abnormalCost),
    vatRebateClawbackPoisha: r.vat_rebate_clawback_poisha,
    vatRebateClawbackBdt: poishaToBdtString(clawback),
    clawbackNote: r.clawback_note,
    journalId: r.journal_id,
    journalNumber: r.journal_number,
    executedBy: r.executed_by,
    executedByName: r.executed_by_name,
    executedAt: r.executed_at ? r.executed_at.toISOString() : null,
    notes: r.notes,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    ingredientVariances,
  };
}

export async function listProductionBatches(
  database: Queryable,
  companyId: string,
  options: { finishedItemId?: string; status?: string; page?: number; pageSize?: number } = {},
): Promise<{ batches: ProductionBatchDto[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = ['b.company_id = $1'];
  const values: any[] = [companyId];

  if (options.finishedItemId) {
    values.push(options.finishedItemId);
    conditions.push(`b.finished_item_id = $${values.length}`);
  }
  if (options.status) {
    values.push(options.status);
    conditions.push(`b.status = $${values.length}`);
  }

  const whereClause = conditions.join(' AND ');

  const countRes = await database.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM production_batches b WHERE ${whereClause}`,
    values,
  );
  const total = Number(countRes.rows[0]?.total ?? '0');

  const rows = await database.query(
    `SELECT b.*,
            d.declaration_number,
            i.sku AS finished_item_sku,
            i.name_en AS finished_item_name,
            w.code AS warehouse_code,
            w.name_en AS warehouse_name,
            j.journal_number,
            u.name AS executed_by_name
       FROM production_batches b
       JOIN mushak_43_declarations d ON d.company_id = b.company_id AND d.id = b.declaration_id
       JOIN items i ON i.company_id = b.company_id AND i.id = b.finished_item_id
       JOIN warehouses w ON w.company_id = b.company_id AND w.id = b.warehouse_id
       LEFT JOIN journals j ON j.company_id = b.company_id AND j.id = b.journal_id
       LEFT JOIN users u ON u.id = b.executed_by
      WHERE ${whereClause}
      ORDER BY b.created_at DESC
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, pageSize, offset],
  );

  const batchIds = rows.rows.map((r: any) => r.id as string);
  const variancesByBatch = await loadBatchIngredientVariances(database, companyId, batchIds);
  const batches: ProductionBatchDto[] = rows.rows.map((r: any) =>
    mapProductionBatchRow(r, variancesByBatch.get(r.id) ?? []),
  );

  return { batches, total, page, pageSize };
}

export async function getProductionBatch(
  database: Queryable,
  companyId: string,
  batchId: string,
): Promise<ProductionBatchDto | null> {
  const rowRes = await database.query(
    `SELECT b.*,
            d.declaration_number,
            i.sku AS finished_item_sku,
            i.name_en AS finished_item_name,
            w.code AS warehouse_code,
            w.name_en AS warehouse_name,
            j.journal_number,
            u.name AS executed_by_name
       FROM production_batches b
       JOIN mushak_43_declarations d ON d.company_id = b.company_id AND d.id = b.declaration_id
       JOIN items i ON i.company_id = b.company_id AND i.id = b.finished_item_id
       JOIN warehouses w ON w.company_id = b.company_id AND w.id = b.warehouse_id
       LEFT JOIN journals j ON j.company_id = b.company_id AND j.id = b.journal_id
       LEFT JOIN users u ON u.id = b.executed_by
      WHERE b.company_id = $1 AND b.id = $2`,
    [companyId, batchId],
  );
  const r = rowRes.rows[0];
  if (!r) return null;

  const variancesByBatch = await loadBatchIngredientVariances(database, companyId, [batchId]);
  return mapProductionBatchRow(r, variancesByBatch.get(batchId) ?? []);
}
