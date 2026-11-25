import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha, parseQuantity } from '../company/money.ts';
import { postSystemJournalWithinTransaction, reverseJournalWithinTransaction } from '../ledger/ledgerService.ts';
import { assertOpenInventoryPeriod, getInventoryControlProof } from './inventoryService.ts';
import {
  formatQuantity,
  impliedUnitCostPoisha,
  outboundValuePoisha,
  parseStoredQuantity,
  receiptValuePoisha,
} from './quantity.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export interface StockCountAuditContext {
  organisationId: string;
  actorUserId: string;
  sessionId: string;
  ip: string;
  userAgent: string | null;
  requestId: string;
}

export interface StockCountVarianceComputation {
  systemQty: bigint;
  countedQty: bigint;
  varianceQty: bigint;
  unitCostPoisha: bigint;
  varianceValuePoisha: bigint;
  movementDirection: 'ADJUSTMENT_IN' | 'ADJUSTMENT_OUT' | 'NONE';
}

export interface ReorderAlertDto {
  itemId: string;
  sku: string;
  nameEn: string;
  nameBn: string | null;
  unit: string;
  onHandQty: string;
  reorderLevelQty: string;
  shortfallQty: string;
  belowReorder: boolean;
  totalValueBdt: string;
}

export interface StockCountLineDto {
  id: string;
  lineNo: number;
  itemId: string;
  itemSku: string;
  itemName: string;
  unit: string;
  systemQty: string;
  countedQty: string;
  varianceQty: string;
  unitCostPoisha: string;
  unitCostBdt: string;
  cutoffValuePoisha: string;
  cutoffValueBdt: string;
  varianceValuePoisha: string;
  varianceValueBdt: string;
  movementId: string | null;
  journalId: string | null;
  reversalMovementId: string | null;
  reversalJournalId: string | null;
}

export interface StockCountSessionDto {
  id: string;
  companyId: string;
  countNumber: string;
  countDate: string;
  cutoffAt: string | null;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  varianceAccountId: string;
  varianceAccountCode: string;
  varianceAccountName: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  notes: string | null;
  totalSurplusPoisha: string;
  totalSurplusBdt: string;
  totalShortagePoisha: string;
  totalShortageBdt: string;
  netVariancePoisha: string;
  netVarianceBdt: string;
  commandId: string | null;
  journalId: string | null;
  reversalCommandId: string | null;
  reversalJournalId: string | null;
  reversedBy: string | null;
  reversedAt: string | null;
  reversalDate: string | null;
  reversalReason: string | null;
  createdBy: string;
  createdAt: string;
  lines: StockCountLineDto[];
}

export interface CreateStockCountSessionInput extends StockCountAuditContext {
  companyId: string;
  idempotencyKey: string;
  countDate: string;
  cutoffAt?: string | null;
  warehouseId: string;
  varianceAccountId?: string | null;
  notes?: string | null;
  lines: Array<{
    itemId: string;
    countedQty: string;
    unitCostBdt?: string | null;
  }>;
}

export interface ReverseStockCountSessionInput extends StockCountAuditContext {
  companyId: string;
  countSessionId: string;
  date: string;
  reason: string;
  idempotencyKey: string;
  canOverrideNegativeStock: boolean;
  overrideReason?: string | null;
  alreadyReversedCode?: string;
}

export interface ReverseStockCountSessionResult {
  session: StockCountSessionDto;
  reversalCommandId: string | null;
  reversalJournalId: string | null;
  replayed: boolean;
}

/**
 * Pure helper for physical stock count reconciliation.
 * Computes signed variance quantity and poisha valuation at weighted-average cost.
 */
export function computeStockCountVariance(
  systemQty: bigint,
  systemValuePoisha: bigint,
  countedQty: bigint,
  fallbackUnitCostPoisha: bigint = 0n,
): StockCountVarianceComputation {
  if (countedQty < 0n) {
    throw new AppError(400, 'STOCK_COUNT_NEGATIVE', 'Counted physical quantity cannot be negative.');
  }
  const varianceQty = countedQty - systemQty;
  if (varianceQty === 0n) {
    const unitCost =
      systemQty > 0n && systemValuePoisha > 0n
        ? impliedUnitCostPoisha(systemQty, systemValuePoisha)
        : fallbackUnitCostPoisha;
    return {
      systemQty,
      countedQty,
      varianceQty: 0n,
      unitCostPoisha: unitCost,
      varianceValuePoisha: 0n,
      movementDirection: 'NONE',
    };
  }

  if (varianceQty > 0n) {
    // Surplus (ADJUSTMENT_IN)
    const unitCost =
      systemQty > 0n && systemValuePoisha > 0n
        ? impliedUnitCostPoisha(systemQty, systemValuePoisha)
        : fallbackUnitCostPoisha;
    if (unitCost <= 0n) {
      throw new AppError(
        409,
        'STOCK_COUNT_COST_REQUIRED',
        'A unit cost is required when recording a physical stock surplus on an item with zero system stock value.',
      );
    }
    const surplusValue = receiptValuePoisha(varianceQty, unitCost);
    return {
      systemQty,
      countedQty,
      varianceQty,
      unitCostPoisha: unitCost,
      varianceValuePoisha: surplusValue,
      movementDirection: 'ADJUSTMENT_IN',
    };
  }

  // Shortage (ADJUSTMENT_OUT)
  const shortageAbsQty = -varianceQty;
  let shortageAbsValue: bigint;
  let unitCost: bigint;
  if (systemQty > 0n && systemValuePoisha > 0n && shortageAbsQty === systemQty) {
    shortageAbsValue = systemValuePoisha;
    unitCost = impliedUnitCostPoisha(shortageAbsQty, shortageAbsValue);
  } else if (systemQty > 0n && systemValuePoisha > 0n) {
    shortageAbsValue = outboundValuePoisha(shortageAbsQty, systemQty, systemValuePoisha);
    unitCost = impliedUnitCostPoisha(shortageAbsQty, shortageAbsValue);
  } else {
    unitCost = fallbackUnitCostPoisha;
    shortageAbsValue = unitCost > 0n ? receiptValuePoisha(shortageAbsQty, unitCost) : 0n;
  }

  return {
    systemQty,
    countedQty,
    varianceQty,
    unitCostPoisha: unitCost,
    varianceValuePoisha: -shortageAbsValue,
    movementDirection: 'ADJUSTMENT_OUT',
  };
}

export async function listReorderAlerts(database: Queryable, companyId: string): Promise<ReorderAlertDto[]> {
  const rows = await database.query<{
    id: string;
    sku: string;
    name_en: string;
    name_bn: string | null;
    unit: string;
    reorder_level_qty: string;
    on_hand_qty: string;
    total_value_poisha: string;
  }>(
    `SELECT i.id, i.sku, i.name_en, i.name_bn, i.unit,
            i.reorder_level_qty::text AS reorder_level_qty,
            coalesce(sum(sb.quantity), 0)::numeric(18,4)::text AS on_hand_qty,
            coalesce(sum(sb.value_poisha), 0)::text AS total_value_poisha
       FROM items i
       LEFT JOIN stock_balances sb ON sb.company_id = i.company_id AND sb.item_id = i.id
      WHERE i.company_id = $1 AND i.is_stock_item = true AND i.status = 'ACTIVE'
      GROUP BY i.id, i.sku, i.name_en, i.name_bn, i.unit, i.reorder_level_qty
      ORDER BY (coalesce(sum(sb.quantity), 0) < i.reorder_level_qty AND i.reorder_level_qty > 0) DESC, i.sku ASC`,
    [companyId],
  );

  return rows.rows.map((row) => {
    const onHand = parseStoredQuantity(row.on_hand_qty);
    const reorder = parseStoredQuantity(row.reorder_level_qty);
    const belowReorder = reorder > 0n && onHand < reorder;
    const shortfall = belowReorder ? reorder - onHand : 0n;
    return {
      itemId: row.id,
      sku: row.sku,
      nameEn: row.name_en,
      nameBn: row.name_bn,
      unit: row.unit,
      onHandQty: formatQuantity(onHand),
      reorderLevelQty: formatQuantity(reorder),
      shortfallQty: formatQuantity(shortfall),
      belowReorder,
      totalValueBdt: formatPoishaAsBdt(BigInt(row.total_value_poisha)),
    };
  });
}

export async function updateItemReorderLevel(
  database: Queryable,
  companyId: string,
  itemId: string,
  reorderLevelQtyInput: string,
): Promise<{ itemId: string; reorderLevelQty: string }> {
  const parsed = parseQuantity(reorderLevelQtyInput);
  if (parsed === null || parsed < 0n) {
    throw new AppError(
      400,
      'REORDER_LEVEL_INVALID',
      'Reorder level must be a non-negative quantity (up to 4 decimals).',
    );
  }
  const formatted = formatQuantity(parsed);
  const res = await database.query<{ id: string }>(
    `UPDATE items
        SET reorder_level_qty = $3::numeric, updated_at = now()
      WHERE company_id = $1 AND id = $2
      RETURNING id`,
    [companyId, itemId, formatted],
  );
  if (res.rowCount !== 1) {
    throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found.');
  }
  return { itemId, reorderLevelQty: formatted };
}

function validateOptionalCutoffAt(cutoffAt?: string | null): string | null {
  if (cutoffAt === undefined || cutoffAt === null || cutoffAt.trim() === '') return null;
  const trimmed = cutoffAt.trim();
  const isoTsMatch = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(trimmed);
  if (!isoTsMatch || !isValidIsoDate(trimmed.slice(0, 10))) {
    throw new AppError(
      400,
      'INVALID_CUTOFF_TIMESTAMP',
      'Cutoff timestamp must be a valid ISO 8601 date-time with timezone (e.g. 2025-11-10T18:00:00Z).',
    );
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    throw new AppError(
      400,
      'INVALID_CUTOFF_TIMESTAMP',
      'Cutoff timestamp must be a valid ISO 8601 date-time with timezone (e.g. 2025-11-10T18:00:00Z).',
    );
  }
  return new Date(ms).toISOString();
}

export async function listStockCountSessions(
  database: Queryable,
  companyId: string,
  sessionId?: string,
): Promise<StockCountSessionDto[]> {
  const sessionsRes = await database.query<{
    id: string;
    company_id: string;
    count_number: string;
    count_date: Date;
    cutoff_at: Date | null;
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    variance_account_id: string;
    variance_account_code: string;
    variance_account_name: string;
    status: 'DRAFT' | 'POSTED' | 'REVERSED';
    notes: string | null;
    total_surplus_poisha: string;
    total_shortage_poisha: string;
    net_variance_poisha: string;
    command_id: string | null;
    journal_id: string | null;
    reversal_command_id: string | null;
    reversal_journal_id: string | null;
    reversed_by: string | null;
    reversed_at: Date | null;
    reversal_date: Date | null;
    reversal_reason: string | null;
    created_by: string;
    created_at: Date;
  }>(
    `SELECT scs.id, scs.company_id, scs.count_number, scs.count_date, scs.cutoff_at,
            scs.warehouse_id, w.code AS warehouse_code, w.name_en AS warehouse_name,
            scs.variance_account_id, a.code AS variance_account_code, a.name_en AS variance_account_name,
            scs.status, scs.notes,
            scs.total_surplus_poisha::text AS total_surplus_poisha,
            scs.total_shortage_poisha::text AS total_shortage_poisha,
            scs.net_variance_poisha::text AS net_variance_poisha,
            scs.command_id, scs.journal_id,
            scs.reversal_command_id, scs.reversal_journal_id,
            scs.reversed_by, scs.reversed_at, scs.reversal_date, scs.reversal_reason,
            scs.created_by, scs.created_at
       FROM stock_count_sessions scs
       JOIN warehouses w ON w.company_id = scs.company_id AND w.id = scs.warehouse_id
       JOIN accounts a ON a.company_id = scs.company_id AND a.id = scs.variance_account_id
      WHERE scs.company_id = $1
        AND ($2::uuid IS NULL OR scs.id = $2::uuid)
      ORDER BY scs.count_date DESC, scs.created_at DESC`,
    [companyId, sessionId ?? null],
  );

  if (sessionsRes.rows.length === 0) return [];

  const linesRes = await database.query<{
    id: string;
    session_id: string;
    line_no: number;
    item_id: string;
    item_sku: string;
    item_name: string;
    unit: string;
    system_qty: string;
    counted_qty: string;
    variance_qty: string;
    unit_cost_poisha: string;
    cutoff_value_poisha: string;
    variance_value_poisha: string;
    movement_id: string | null;
    journal_id: string | null;
    reversal_movement_id: string | null;
    reversal_journal_id: string | null;
  }>(
    `SELECT scl.id, scl.session_id, scl.line_no, scl.item_id,
            i.sku AS item_sku, i.name_en AS item_name, i.unit,
            scl.system_qty::text AS system_qty,
            scl.counted_qty::text AS counted_qty,
            scl.variance_qty::text AS variance_qty,
            scl.unit_cost_poisha::text AS unit_cost_poisha,
            scl.cutoff_value_poisha::text AS cutoff_value_poisha,
            scl.variance_value_poisha::text AS variance_value_poisha,
            scl.movement_id, scl.journal_id,
            scl.reversal_movement_id, scl.reversal_journal_id
       FROM stock_count_lines scl
       JOIN items i ON i.company_id = scl.company_id AND i.id = scl.item_id
      WHERE scl.company_id = $1
        AND ($2::uuid IS NULL OR scl.session_id = $2::uuid)
      ORDER BY scl.line_no ASC`,
    [companyId, sessionId ?? null],
  );

  const linesBySession = new Map<string, StockCountLineDto[]>();
  for (const row of linesRes.rows) {
    const list = linesBySession.get(row.session_id) ?? [];
    list.push({
      id: row.id,
      lineNo: row.line_no,
      itemId: row.item_id,
      itemSku: row.item_sku,
      itemName: row.item_name,
      unit: row.unit,
      systemQty: formatQuantity(parseStoredQuantity(row.system_qty)),
      countedQty: formatQuantity(parseStoredQuantity(row.counted_qty)),
      varianceQty: formatQuantity(parseStoredQuantity(row.variance_qty)),
      unitCostPoisha: row.unit_cost_poisha,
      unitCostBdt: formatPoishaAsBdt(BigInt(row.unit_cost_poisha)),
      cutoffValuePoisha: row.cutoff_value_poisha,
      cutoffValueBdt: formatPoishaAsBdt(BigInt(row.cutoff_value_poisha)),
      varianceValuePoisha: row.variance_value_poisha,
      varianceValueBdt: formatPoishaAsBdt(BigInt(row.variance_value_poisha)),
      movementId: row.movement_id,
      journalId: row.journal_id,
      reversalMovementId: row.reversal_movement_id,
      reversalJournalId: row.reversal_journal_id,
    });
    linesBySession.set(row.session_id, list);
  }

  return sessionsRes.rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    countNumber: row.count_number,
    countDate: formatDatabaseDate(row.count_date),
    cutoffAt: row.cutoff_at ? row.cutoff_at.toISOString() : null,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    warehouseName: row.warehouse_name,
    varianceAccountId: row.variance_account_id,
    varianceAccountCode: row.variance_account_code,
    varianceAccountName: row.variance_account_name,
    status: row.status,
    notes: row.notes,
    totalSurplusPoisha: row.total_surplus_poisha,
    totalSurplusBdt: formatPoishaAsBdt(BigInt(row.total_surplus_poisha)),
    totalShortagePoisha: row.total_shortage_poisha,
    totalShortageBdt: formatPoishaAsBdt(BigInt(row.total_shortage_poisha)),
    netVariancePoisha: row.net_variance_poisha,
    netVarianceBdt: formatPoishaAsBdt(BigInt(row.net_variance_poisha)),
    commandId: row.command_id,
    journalId: row.journal_id,
    reversalCommandId: row.reversal_command_id,
    reversalJournalId: row.reversal_journal_id,
    reversedBy: row.reversed_by,
    reversedAt: row.reversed_at ? row.reversed_at.toISOString() : null,
    reversalDate: row.reversal_date ? formatDatabaseDate(row.reversal_date) : null,
    reversalReason: row.reversal_reason,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    lines: linesBySession.get(row.id) ?? [],
  }));
}

async function getStockCountSession(
  database: Queryable,
  companyId: string,
  sessionId: string,
): Promise<StockCountSessionDto | null> {
  const rows = await listStockCountSessions(database, companyId, sessionId);
  return rows[0] ?? null;
}

async function assertNoSubsequentClosedPeriods(
  client: PoolClient,
  companyId: string,
  effectiveDate: string,
  actionLabel: string,
): Promise<void> {
  const laterClosedRes = await client.query<{ code: string; status: string }>(
    `SELECT code, status
       FROM periods
      WHERE company_id = $1 AND start_date > $2::date AND status <> 'OPEN'
      ORDER BY start_date ASC
      LIMIT 1
      FOR SHARE`,
    [companyId, effectiveDate],
  );
  if (laterClosedRes.rows[0]) {
    throw new AppError(
      409,
      'STOCK_COUNT_SUBSEQUENT_PERIOD_LOCKED',
      `Cannot apply a backdated ${actionLabel} for ${effectiveDate} while a subsequent period (${laterClosedRes.rows[0].code}) is ${laterClosedRes.rows[0].status}.`,
      { periodCode: laterClosedRes.rows[0].code, status: laterClosedRes.rows[0].status },
    );
  }
}

async function resolveDefaultVarianceAccount(
  client: PoolClient,
  companyId: string,
  explicitId?: string | null,
): Promise<string> {
  if (explicitId) {
    const res = await client.query<{ id: string; is_active: boolean; control_subledger: string }>(
      `SELECT id, is_active, control_subledger FROM accounts WHERE company_id = $1 AND id = $2`,
      [companyId, explicitId],
    );
    const acc = res.rows[0];
    if (acc && acc.is_active && acc.control_subledger !== 'INVENTORY') return acc.id;
    throw new AppError(
      400,
      'VARIANCE_ACCOUNT_INVALID',
      'The selected variance/offset account must be an active non-inventory GL account.',
    );
  }
  const fallback = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND control_subledger <> 'INVENTORY'
        AND code IN ('5215', '5100', '5110', '6900')
      ORDER BY CASE code WHEN '5215' THEN 1 WHEN '5100' THEN 2 WHEN '5110' THEN 3 ELSE 4 END, code ASC
      LIMIT 1`,
    [companyId],
  );
  if (fallback.rows[0]) return fallback.rows[0].id;
  const anyExpense = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND control_subledger <> 'INVENTORY'
        AND account_type = 'EXPENSE' AND code <> '5000'
      ORDER BY code ASC LIMIT 1`,
    [companyId],
  );
  if (anyExpense.rows[0]) return anyExpense.rows[0].id;
  throw new AppError(400, 'VARIANCE_ACCOUNT_REQUIRED', 'Please choose an inventory variance/offset account.');
}

async function allocateStockCountNumber(client: PoolClient, companyId: string, countDate: string): Promise<string> {
  const yearStr = countDate.slice(0, 4);
  const yearPrefix = `CNT-${yearStr}-`;
  const fyRes = await client.query<{ id: string }>(
    `SELECT id FROM fiscal_years
      WHERE company_id = $1
      ORDER BY (start_date <= $2::date AND end_date >= $2::date) DESC, start_date DESC
      LIMIT 1`,
    [companyId, countDate],
  );
  if (fyRes.rows[0]) {
    const fyId = fyRes.rows[0].id;
    await client.query('SAVEPOINT sp_stock_count_seq');
    try {
      await client.query(
        `INSERT INTO number_sequences (company_id, fiscal_year_id, doc_type, prefix, pad, next_value)
         VALUES ($1, $2, 'STOCK_COUNT', $3, 4, 1)
         ON CONFLICT DO NOTHING`,
        [companyId, fyId, yearPrefix],
      );
      const seqRes = await client.query<{ id: string; next_value: string }>(
        `SELECT id, next_value::text AS next_value
           FROM number_sequences
          WHERE company_id = $1 AND fiscal_year_id = $2 AND doc_type = 'STOCK_COUNT'
          FOR UPDATE`,
        [companyId, fyId],
      );
      if (seqRes.rows[0]) {
        const value = BigInt(seqRes.rows[0].next_value);
        await client.query(
          `UPDATE number_sequences SET next_value = $3, version = version + 1 WHERE company_id = $1 AND id = $2`,
          [companyId, seqRes.rows[0].id, (value + 1n).toString()],
        );
        await client.query('RELEASE SAVEPOINT sp_stock_count_seq');
        return `${yearPrefix}${value.toString().padStart(4, '0')}`;
      }
      await client.query('RELEASE SAVEPOINT sp_stock_count_seq');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT sp_stock_count_seq');
      const pgCode = (error as { code?: string })?.code;
      if (pgCode !== '23514') {
        throw error;
      }
    }
  }
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `stock_count_seq:${companyId}:${yearStr}`,
  ]);
  const maxRes = await client.query<{ max_seq: string }>(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(count_number, '^.*-([0-9]+)$', '\\1'), '')::bigint), 0)::text AS max_seq
       FROM stock_count_sessions
      WHERE company_id = $1 AND count_number LIKE $2`,
    [companyId, `${yearPrefix}%`],
  );
  const seq = BigInt(maxRes.rows[0]?.max_seq ?? '0') + 1n;
  return `${yearPrefix}${seq.toString().padStart(4, '0')}`;
}

export async function createStockCountSession(
  pool: Pool,
  input: CreateStockCountSessionInput,
): Promise<{ session: StockCountSessionDto; replayed: boolean }> {
  if (!isValidIsoDate(input.countDate)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a valid stock count date in YYYY-MM-DD format.');
  }
  const normalizedCutoffAt = validateOptionalCutoffAt(input.cutoffAt);
  if (!input.idempotencyKey || !input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
    throw new AppError(
      400,
      'IDEMPOTENCY_KEY_INVALID',
      'A valid Idempotency-Key header (at most 200 characters) is required.',
    );
  }
  const normalizedIdempotencyKey = input.idempotencyKey.trim().slice(0, 200);
  if (!input.lines || input.lines.length === 0) {
    throw new AppError(400, 'STOCK_COUNT_LINES_REQUIRED', 'Include at least one item in the physical stock count.');
  }

  const seenItems = new Set<string>();
  const parsedLines: Array<{
    idx: number;
    itemId: string;
    countedQty: bigint;
    fallbackCost: bigint;
  }> = [];
  for (let idx = 0; idx < input.lines.length; idx++) {
    const rawLine = input.lines[idx]!;
    if (seenItems.has(rawLine.itemId)) {
      throw new AppError(
        400,
        'STOCK_COUNT_DUPLICATE_ITEM',
        'Each item may only appear once in a single count session.',
      );
    }
    seenItems.add(rawLine.itemId);
    const countedQty = parseQuantity(rawLine.countedQty);
    if (countedQty === null || countedQty < 0n) {
      throw new AppError(400, 'STOCK_COUNT_QTY_INVALID', `Line ${idx + 1} counted quantity must be non-negative.`);
    }
    let fallbackCost = 0n;
    if (rawLine.unitCostBdt !== undefined && rawLine.unitCostBdt !== null && rawLine.unitCostBdt.trim() !== '') {
      const parsedCost = parseBdtToPoisha(rawLine.unitCostBdt.trim());
      if (parsedCost === null || parsedCost < 0n) {
        throw new AppError(
          400,
          'STOCK_COUNT_UNIT_COST_INVALID',
          `Line ${idx + 1} unit cost must be a valid non-negative BDT amount with up to 2 decimal places.`,
        );
      }
      fallbackCost = parsedCost;
    }
    parsedLines.push({ idx, itemId: rawLine.itemId, countedQty, fallbackCost });
  }

  return withTransaction(pool, async (client) => {
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `stock_count:${input.companyId}:${normalizedIdempotencyKey}`,
    ]);

    const existing = await client.query<{ id: string }>(
      `SELECT id FROM stock_count_sessions WHERE company_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [input.companyId, normalizedIdempotencyKey],
    );
    if (existing.rows[0]) {
      const match = await getStockCountSession(client, input.companyId, existing.rows[0].id);
      if (match) {
        const existingByItem = new Map(match.lines.map((l) => [l.itemId, l]));
        const linesMatch =
          parsedLines.length === match.lines.length &&
          parsedLines.every((l) => {
            const ex = existingByItem.get(l.itemId);
            if (!ex || ex.countedQty !== formatQuantity(l.countedQty)) return false;
            if (l.fallbackCost !== null && parseStoredQuantity(ex.systemQty) === 0n) {
              return BigInt(ex.unitCostPoisha) === l.fallbackCost;
            }
            return true;
          });
        const samePayload =
          match.countDate === input.countDate &&
          match.cutoffAt === normalizedCutoffAt &&
          match.warehouseId === input.warehouseId &&
          (!input.varianceAccountId || match.varianceAccountId === input.varianceAccountId) &&
          (!input.notes?.trim() || (match.notes ?? '') === input.notes.trim()) &&
          linesMatch;
        if (!samePayload) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
            'This Idempotency-Key was already used for a different physical stock count session.',
          );
        }
        return { session: match, replayed: true };
      }
    }

    // Enforce open accounting period on countDate BEFORE evaluating or skipping zero-variance sessions.
    await assertOpenInventoryPeriod(client, input.companyId, input.countDate);

    const warehouseRes = await client.query<{ id: string; code: string; name_en: string; status: string }>(
      `SELECT id, code, name_en, status FROM warehouses WHERE company_id = $1 AND id = $2 FOR SHARE`,
      [input.companyId, input.warehouseId],
    );
    const warehouse = warehouseRes.rows[0];
    if (!warehouse || warehouse.status !== 'ACTIVE') {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Active warehouse not found.');
    }

    const varianceAccountId = await resolveDefaultVarianceAccount(client, input.companyId, input.varianceAccountId);

    // Validate all items first and lock stock_balances in deterministic sorted itemId order to avoid deadlocks.
    const sortedItemIds = [...seenItems].sort();
    const itemsById = new Map<
      string,
      {
        id: string;
        sku: string;
        name_en: string;
        unit: string;
        is_stock_item: boolean;
        status: string;
        inventory_account_id: string;
      }
    >();
    for (const itemId of sortedItemIds) {
      const itemRes = await client.query<{
        id: string;
        sku: string;
        name_en: string;
        unit: string;
        is_stock_item: boolean;
        status: string;
        inventory_account_id: string | null;
      }>(
        `SELECT id, sku, name_en, unit, is_stock_item, status, inventory_account_id
           FROM items WHERE company_id = $1 AND id = $2 FOR SHARE`,
        [input.companyId, itemId],
      );
      const item = itemRes.rows[0];
      if (!item || !item.is_stock_item || item.status !== 'ACTIVE' || !item.inventory_account_id) {
        throw new AppError(
          400,
          'STOCK_COUNT_ITEM_INVALID',
          'All counted items must be active stock items with an inventory account.',
        );
      }
      if (item.inventory_account_id === varianceAccountId) {
        throw new AppError(
          400,
          'VARIANCE_ACCOUNT_INVALID',
          'The variance/offset account cannot be the same as the item inventory account.',
        );
      }
      itemsById.set(item.id, {
        ...item,
        inventory_account_id: item.inventory_account_id,
      });
    }

    const lockedBalances = new Map<string, { quantity: bigint; valuePoisha: bigint }>();
    const cutoffBalances = new Map<string, { quantity: bigint; valuePoisha: bigint }>();
    for (const itemId of sortedItemIds) {
      await client.query(
        `INSERT INTO stock_balances (company_id, item_id, warehouse_id, quantity, value_poisha)
         VALUES ($1,$2,$3,0,0) ON CONFLICT DO NOTHING`,
        [input.companyId, itemId, warehouse.id],
      );
      const balRes = await client.query<{ quantity: string; value_poisha: string }>(
        `SELECT quantity::text AS quantity, value_poisha::text AS value_poisha
           FROM stock_balances
          WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
          FOR UPDATE`,
        [input.companyId, itemId, warehouse.id],
      );
      const liveQty = parseStoredQuantity(balRes.rows[0]?.quantity ?? '0');
      const liveValue = BigInt(balRes.rows[0]?.value_poisha ?? '0');
      lockedBalances.set(itemId, { quantity: liveQty, valuePoisha: liveValue });

      const movRes = await client.query<{
        all_qty: string;
        all_value_poisha: string;
        cutoff_qty: string;
        cutoff_value_poisha: string;
      }>(
        `SELECT
           coalesce(sum(CASE WHEN sm.movement_type IN (
             'OPENING_RECEIPT', 'GRN_RECEIPT', 'RETURN_IN', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'REVERSAL_IN'
           ) THEN sm.quantity ELSE -sm.quantity END), 0)::text AS all_qty,
           coalesce(sum(CASE WHEN sm.movement_type IN (
             'OPENING_RECEIPT', 'GRN_RECEIPT', 'RETURN_IN', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'REVERSAL_IN'
           ) THEN sm.value_poisha ELSE -sm.value_poisha END), 0)::text AS all_value_poisha,
           coalesce(sum(CASE WHEN sm.movement_date <= $4::date AND ($5::timestamptz IS NULL OR sm.created_at <= $5::timestamptz) THEN
             CASE WHEN sm.movement_type IN (
               'OPENING_RECEIPT', 'GRN_RECEIPT', 'RETURN_IN', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'REVERSAL_IN'
             ) THEN sm.quantity ELSE -sm.quantity END
           ELSE 0 END), 0)::text AS cutoff_qty,
           coalesce(sum(CASE WHEN sm.movement_date <= $4::date AND ($5::timestamptz IS NULL OR sm.created_at <= $5::timestamptz) THEN
             CASE WHEN sm.movement_type IN (
               'OPENING_RECEIPT', 'GRN_RECEIPT', 'RETURN_IN', 'TRANSFER_IN', 'ADJUSTMENT_IN', 'REVERSAL_IN'
             ) THEN sm.value_poisha ELSE -sm.value_poisha END
           ELSE 0 END), 0)::text AS cutoff_value_poisha
         FROM stock_movements sm
        WHERE sm.company_id = $1 AND sm.item_id = $2 AND sm.warehouse_id = $3`,
        [input.companyId, itemId, warehouse.id, input.countDate, normalizedCutoffAt],
      );
      const mov = movRes.rows[0]!;
      const allQty = parseStoredQuantity(mov.all_qty);
      const allValue = BigInt(mov.all_value_poisha);
      if (allQty !== liveQty || allValue !== liveValue) {
        const item = itemsById.get(itemId)!;
        throw new AppError(
          409,
          'STOCK_SUBLEDGER_BALANCE_MISMATCH',
          `Stock movement ledger disagrees with stock_balances for ${item.sku} at ${warehouse.code}. Reconcile subledger drift before posting physical counts.`,
          {
            itemId,
            sku: item.sku,
            warehouseId: warehouse.id,
            balanceQuantity: formatQuantity(liveQty),
            movementQuantity: formatQuantity(allQty),
            balanceValuePoisha: liveValue.toString(),
            movementValuePoisha: allValue.toString(),
          },
        );
      }
      cutoffBalances.set(itemId, {
        quantity: parseStoredQuantity(mov.cutoff_qty),
        valuePoisha: BigInt(mov.cutoff_value_poisha),
      });
    }

    // Verify inventory movements tie to GL as of countDate before posting count variances.
    const controlProof = await getInventoryControlProof(client, input.companyId, input.countDate);
    if (controlProof.differences.length > 0 || !controlProof.subledgerBalancesMatch) {
      throw new AppError(
        409,
        'INVENTORY_GL_OUT_OF_SYNC',
        `Inventory subledger and GL control balances disagree as of ${input.countDate}. Resolve the discrepancy before posting physical stock counts.`,
        {
          asOfDate: input.countDate,
          accounts: controlProof.differences,
          subledgerDriftCount: controlProof.subledgerDriftCount,
        },
      );
    }

    interface PlannedCountLine {
      idx: number;
      item: {
        id: string;
        sku: string;
        name_en: string;
        unit: string;
        inventory_account_id: string;
      };
      cutoffValuePoisha: bigint;
      calc: StockCountVarianceComputation;
      movementId: string | null;
      absQty: bigint;
      absValue: bigint;
      cutoffAfterQty: bigint;
      cutoffAfterValue: bigint;
      liveAfterQty: bigint;
      liveAfterValue: bigint;
    }

    const plannedLines: PlannedCountLine[] = [];
    let totalSurplusPoisha = 0n;
    let totalShortagePoisha = 0n;
    let hasAnyMovement = false;

    for (const line of parsedLines) {
      const item = itemsById.get(line.itemId)!;
      const cutoffBal = cutoffBalances.get(item.id)!;
      const lockedBal = lockedBalances.get(item.id)!;
      const calc = computeStockCountVariance(
        cutoffBal.quantity,
        cutoffBal.valuePoisha,
        line.countedQty,
        line.fallbackCost,
      );

      const absQty = calc.varianceQty >= 0n ? calc.varianceQty : -calc.varianceQty;
      const absValue = calc.varianceValuePoisha >= 0n ? calc.varianceValuePoisha : -calc.varianceValuePoisha;
      const cutoffAfterQty = cutoffBal.quantity + calc.varianceQty;
      const cutoffAfterValue = cutoffBal.valuePoisha + calc.varianceValuePoisha;
      const liveAfterQty = lockedBal.quantity + calc.varianceQty;
      const liveAfterValue = lockedBal.valuePoisha + calc.varianceValuePoisha;

      let movementId: string | null = null;
      if (calc.movementDirection !== 'NONE') {
        hasAnyMovement = true;
        if (liveAfterQty < 0n) {
          throw new AppError(
            409,
            'STOCK_COUNT_NEGATIVE_LIVE_BALANCE',
            `Applying the count variance (${formatQuantity(calc.varianceQty)} ${item.unit}) for ${item.sku} as of ${input.countDate} would reduce current live stock (${formatQuantity(lockedBal.quantity)}) below zero due to subsequent outbound movements.`,
            {
              itemId: item.id,
              sku: item.sku,
              cutoffDate: input.countDate,
              varianceQty: formatQuantity(calc.varianceQty),
              liveQuantity: formatQuantity(lockedBal.quantity),
              projectedLiveQuantity: formatQuantity(liveAfterQty),
            },
          );
        }
        if ((liveAfterQty === 0n && liveAfterValue !== 0n) || (liveAfterQty > 0n && liveAfterValue < 0n)) {
          throw new AppError(
            409,
            'STOCK_COUNT_SUBSEQUENT_COST_CONFLICT',
            `Applying the count variance for ${item.sku} as of ${input.countDate} conflicts with subsequent stock valuation on live balances. Post a valuation adjustment instead.`,
            {
              itemId: item.id,
              sku: item.sku,
              projectedLiveQuantity: formatQuantity(liveAfterQty),
              projectedLiveValuePoisha: liveAfterValue.toString(),
            },
          );
        }
        movementId = randomUUID();
        if (calc.varianceValuePoisha > 0n) {
          totalSurplusPoisha += calc.varianceValuePoisha;
        } else if (calc.varianceValuePoisha < 0n) {
          totalShortagePoisha += -calc.varianceValuePoisha;
        }
      }

      plannedLines.push({
        idx: line.idx,
        item,
        cutoffValuePoisha: cutoffBal.valuePoisha,
        calc,
        movementId,
        absQty,
        absValue,
        cutoffAfterQty,
        cutoffAfterValue,
        liveAfterQty,
        liveAfterValue,
      });
    }

    if (hasAnyMovement) {
      await assertNoSubsequentClosedPeriods(client, input.companyId, input.countDate, 'stock count variance');
    }

    const countNumber = await allocateStockCountNumber(client, input.companyId, input.countDate);
    const sessionId = randomUUID();
    const commandId = hasAnyMovement ? randomUUID() : null;

    const consolidatedJournalLines: Array<{ accountId: string; debit: string; credit: string; memo: string }> = [];
    for (const plan of plannedLines) {
      if (plan.calc.movementDirection === 'NONE' || plan.absValue <= 0n) continue;
      const isSurplus = plan.calc.movementDirection === 'ADJUSTMENT_IN';
      if (isSurplus) {
        consolidatedJournalLines.push(
          {
            accountId: plan.item.inventory_account_id,
            debit: formatPoishaAsBdt(plan.absValue),
            credit: '0',
            memo: `${countNumber} surplus ${plan.item.sku} +${formatQuantity(plan.absQty)} ${plan.item.unit}`,
          },
          {
            accountId: varianceAccountId,
            debit: '0',
            credit: formatPoishaAsBdt(plan.absValue),
            memo: `${countNumber} surplus ${plan.item.sku}`,
          },
        );
      } else {
        consolidatedJournalLines.push(
          {
            accountId: varianceAccountId,
            debit: formatPoishaAsBdt(plan.absValue),
            credit: '0',
            memo: `${countNumber} shortage ${plan.item.sku} -${formatQuantity(plan.absQty)} ${plan.item.unit}`,
          },
          {
            accountId: plan.item.inventory_account_id,
            debit: '0',
            credit: formatPoishaAsBdt(plan.absValue),
            memo: `${countNumber} shortage ${plan.item.sku}`,
          },
        );
      }
    }

    let sessionJournalId: string | null = null;
    if (consolidatedJournalLines.length >= 2) {
      const journal = await postSystemJournalWithinTransaction(client, {
        organisationId: input.organisationId,
        companyId: input.companyId,
        actorUserId: input.actorUserId,
        sessionId: input.sessionId,
        ip: input.ip,
        userAgent: input.userAgent,
        requestId: input.requestId,
        date: input.countDate,
        narration: `Physical stock count ${countNumber} — ${warehouse.code} (${plannedLines.length} item(s))`,
        sourceModule: 'INVENTORY',
        operation: 'STOCK_COUNT',
        sourceDocId: sessionId,
        sourceDocRef: countNumber,
        idempotencyKey: `STOCK_COUNT:${sessionId}`,
        lines: consolidatedJournalLines,
      });
      sessionJournalId = journal.id;
    }

    const netVariancePoisha = totalSurplusPoisha - totalShortagePoisha;
    await client.query(
      `INSERT INTO stock_count_sessions (
         id, company_id, count_number, count_date, cutoff_at, warehouse_id, variance_account_id,
         status, notes, total_surplus_poisha, total_shortage_poisha, net_variance_poisha,
         command_id, journal_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,$5::timestamptz,$6,$7,'POSTED',$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        sessionId,
        input.companyId,
        countNumber,
        input.countDate,
        normalizedCutoffAt,
        warehouse.id,
        varianceAccountId,
        input.notes?.trim() || null,
        totalSurplusPoisha.toString(),
        totalShortagePoisha.toString(),
        netVariancePoisha.toString(),
        commandId,
        sessionJournalId,
        normalizedIdempotencyKey,
        input.actorUserId,
      ],
    );

    const movementIdempotencyKey = `STOCK_COUNT:${sessionId}`;
    let movementSeq = 0;
    for (const plan of plannedLines) {
      const lineJournalId = plan.absValue > 0n ? sessionJournalId : null;
      if (plan.calc.movementDirection !== 'NONE' && plan.movementId && commandId) {
        movementSeq += 1;
        await client.query(
          `INSERT INTO stock_movements (
             id, company_id, command_id, movement_no, idempotency_key, movement_type, movement_date,
             item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
             balance_after_value_poisha, source_type, source_ref, source_doc_id, journal_id,
             negative_stock_override, override_reason, created_by
           ) VALUES (
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::numeric,$11,$12,$13::numeric,$14,'ADJUSTMENT',$15,$16,$17,false,null,$18
           )`,
          [
            plan.movementId,
            input.companyId,
            commandId,
            movementSeq,
            movementIdempotencyKey,
            plan.calc.movementDirection,
            input.countDate,
            plan.item.id,
            warehouse.id,
            formatQuantity(plan.absQty),
            plan.calc.unitCostPoisha.toString(),
            plan.absValue.toString(),
            formatQuantity(plan.cutoffAfterQty),
            plan.cutoffAfterValue.toString(),
            countNumber,
            sessionId,
            lineJournalId,
            input.actorUserId,
          ],
        );

        await client.query(
          `UPDATE stock_balances
              SET quantity = $4::numeric, value_poisha = $5, updated_at = now()
            WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
          [
            input.companyId,
            plan.item.id,
            warehouse.id,
            formatQuantity(plan.liveAfterQty),
            plan.liveAfterValue.toString(),
          ],
        );
      }

      await client.query(
        `INSERT INTO stock_count_lines (
           id, company_id, session_id, line_no, item_id,
           system_qty, counted_qty, variance_qty, unit_cost_poisha, cutoff_value_poisha, variance_value_poisha,
           movement_id, journal_id
         ) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric,$9,$10,$11,$12,$13)`,
        [
          randomUUID(),
          input.companyId,
          sessionId,
          plan.idx + 1,
          plan.item.id,
          formatQuantity(plan.calc.systemQty),
          formatQuantity(plan.calc.countedQty),
          formatQuantity(plan.calc.varianceQty),
          plan.calc.unitCostPoisha.toString(),
          plan.cutoffValuePoisha.toString(),
          plan.calc.varianceValuePoisha.toString(),
          plan.movementId,
          lineJournalId,
        ],
      );
    }

    await writeAuditEvent(client, {
      organisationId: input.organisationId,
      companyId: input.companyId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      action: 'inventory.stock_count.posted',
      entityType: 'stock_count_session',
      entityId: sessionId,
      after: {
        countNumber,
        countDate: input.countDate,
        cutoffAt: normalizedCutoffAt,
        warehouseId: warehouse.id,
        lineCount: input.lines.length,
        journalId: sessionJournalId,
        commandId,
        totalSurplusPoisha: totalSurplusPoisha.toString(),
        totalShortagePoisha: totalShortagePoisha.toString(),
        netVariancePoisha: netVariancePoisha.toString(),
      },
    });

    const created = await getStockCountSession(client, input.companyId, sessionId);
    if (!created) throw new AppError(500, 'STOCK_COUNT_LOAD_FAILED', 'Failed to load stock count session.');
    return { session: created, replayed: false };
  });
}

export async function reverseStockCountSessionWithinTransaction(
  client: PoolClient,
  input: ReverseStockCountSessionInput,
): Promise<ReverseStockCountSessionResult> {
  if (!isValidIsoDate(input.date)) {
    throw new AppError(400, 'INVALID_DATE', 'Use a real reversal date in YYYY-MM-DD format.');
  }
  const reason = input.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new AppError(400, 'STOCK_REVERSAL_REASON_REQUIRED', 'A reversal reason of 3–500 characters is required.');
  }
  if (!input.idempotencyKey || !input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_INVALID', 'A valid Idempotency-Key header is required.');
  }
  const normalizedKey = input.idempotencyKey.trim().slice(0, 200);
  const overrideReason = input.overrideReason?.trim() || null;
  if (overrideReason && (overrideReason.length < 3 || overrideReason.length > 500)) {
    throw new AppError(400, 'NEGATIVE_STOCK_OVERRIDE_REASON_REQUIRED', 'Override reason must be 3–500 characters.');
  }

  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `stock_count_rev:${input.companyId}:${input.countSessionId}`,
  ]);
  await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `stock_count_rev_key:${input.companyId}:${normalizedKey}`,
  ]);

  const keyOwnerRes = await client.query<{ id: string }>(
    `SELECT id FROM stock_count_sessions WHERE company_id = $1 AND reversal_idempotency_key = $2 LIMIT 1`,
    [input.companyId, normalizedKey],
  );
  if (keyOwnerRes.rows[0] && keyOwnerRes.rows[0].id !== input.countSessionId) {
    throw new AppError(
      409,
      'IDEMPOTENCY_KEY_CONFLICT',
      'This Idempotency-Key was already used to reverse a different stock count session.',
    );
  }

  const sessionRes = await client.query<{
    id: string;
    count_number: string;
    count_date: Date;
    warehouse_id: string;
    status: string;
    journal_id: string | null;
    command_id: string | null;
    reversal_command_id: string | null;
    reversal_journal_id: string | null;
    reversal_idempotency_key: string | null;
    reversal_date: Date | null;
    reversal_reason: string | null;
  }>(
    `SELECT id, count_number, count_date, warehouse_id, status, journal_id, command_id,
            reversal_command_id, reversal_journal_id, reversal_idempotency_key, reversal_date, reversal_reason
       FROM stock_count_sessions
      WHERE company_id = $1 AND id = $2
      FOR UPDATE`,
    [input.companyId, input.countSessionId],
  );
  const sessionRow = sessionRes.rows[0];
  if (!sessionRow) {
    throw new AppError(404, 'STOCK_COUNT_NOT_FOUND', 'Stock count session not found.');
  }

  if (sessionRow.status === 'REVERSED') {
    if (sessionRow.reversal_idempotency_key === normalizedKey) {
      const sameDate = sessionRow.reversal_date ? formatDatabaseDate(sessionRow.reversal_date) === input.date : false;
      const sameReason = (sessionRow.reversal_reason ?? '') === reason;
      if (!sameDate || !sameReason) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'This Idempotency-Key was already used for a different stock count reversal payload.',
        );
      }
      const match = await getStockCountSession(client, input.companyId, sessionRow.id);
      if (!match) throw new AppError(500, 'STOCK_COUNT_LOAD_FAILED', 'Failed to load stock count session.');
      return {
        session: match,
        reversalCommandId: sessionRow.reversal_command_id,
        reversalJournalId: sessionRow.reversal_journal_id,
        replayed: true,
      };
    }
    throw new AppError(
      409,
      input.alreadyReversedCode ?? 'STOCK_COUNT_ALREADY_REVERSED',
      'That stock count session has already been reversed.',
    );
  }

  if (sessionRow.status !== 'POSTED') {
    throw new AppError(409, 'STOCK_COUNT_NOT_POSTED', 'Only posted stock count sessions can be reversed.');
  }

  const countDateStr = formatDatabaseDate(sessionRow.count_date);
  if (input.date < countDateStr) {
    throw new AppError(
      400,
      'REVERSAL_DATE_BEFORE_COUNT',
      `Reversal date (${input.date}) cannot precede stock count date (${countDateStr}).`,
    );
  }

  await assertOpenInventoryPeriod(client, input.companyId, input.date);

  const linesRes = await client.query<{
    line_id: string;
    line_no: number;
    item_id: string;
    item_sku: string;
    item_unit: string;
    line_journal_id: string | null;
    movement_id: string | null;
    movement_type: string | null;
    movement_quantity: string | null;
    unit_cost_poisha: string | null;
    value_poisha: string | null;
    source_ref: string | null;
  }>(
    `SELECT scl.id AS line_id,
            scl.line_no,
            scl.item_id,
            i.sku AS item_sku,
            i.unit AS item_unit,
            scl.journal_id AS line_journal_id,
            sm.id AS movement_id,
            sm.movement_type,
            sm.quantity::text AS movement_quantity,
            sm.unit_cost_poisha::text AS unit_cost_poisha,
            sm.value_poisha::text AS value_poisha,
            sm.source_ref
       FROM stock_count_lines scl
       JOIN items i ON i.company_id = scl.company_id AND i.id = scl.item_id
       LEFT JOIN stock_movements sm ON sm.company_id = scl.company_id AND sm.id = scl.movement_id
      WHERE scl.company_id = $1 AND scl.session_id = $2
      ORDER BY scl.line_no ASC`,
    [input.companyId, sessionRow.id],
  );

  const movementLines = linesRes.rows.filter((r) => Boolean(r.movement_id));
  const hasJournalToReverse = Boolean(sessionRow.journal_id) || linesRes.rows.some((r) => Boolean(r.line_journal_id));
  if (movementLines.length > 0 || hasJournalToReverse) {
    await assertNoSubsequentClosedPeriods(client, input.companyId, input.date, 'stock count reversal');
  }
  if (movementLines.length > 0) {
    const alreadyRevMovRes = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM stock_movements
        WHERE company_id = $1 AND reversal_of_movement_id = ANY($2::uuid[])`,
      [input.companyId, movementLines.map((m) => m.movement_id!)],
    );
    if (Number(alreadyRevMovRes.rows[0]?.count ?? '0') > 0) {
      throw new AppError(
        409,
        input.alreadyReversedCode ?? 'STOCK_COUNT_ALREADY_REVERSED',
        'Movements for this stock count session have already been reversed.',
      );
    }
  }

  const whRes = await client.query<{ id: string; code: string }>(
    `SELECT id, code FROM warehouses WHERE company_id = $1 AND id = $2 FOR SHARE`,
    [input.companyId, sessionRow.warehouse_id],
  );
  const warehouseCode = whRes.rows[0]?.code ?? sessionRow.warehouse_id;

  const balances = new Map<string, { quantity: bigint; valuePoisha: bigint }>();
  const sortedItemIds = [...new Set(movementLines.map((m) => m.item_id))].sort();
  for (const itemId of sortedItemIds) {
    await client.query(
      `INSERT INTO stock_balances (company_id, item_id, warehouse_id, quantity, value_poisha)
       VALUES ($1,$2,$3,0,0) ON CONFLICT DO NOTHING`,
      [input.companyId, itemId, sessionRow.warehouse_id],
    );
    const balRes = await client.query<{ quantity: string; value_poisha: string }>(
      `SELECT quantity::text AS quantity, value_poisha::text AS value_poisha
         FROM stock_balances
        WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3
        FOR UPDATE`,
      [input.companyId, itemId, sessionRow.warehouse_id],
    );
    balances.set(itemId, {
      quantity: parseStoredQuantity(balRes.rows[0]?.quantity ?? '0'),
      valuePoisha: BigInt(balRes.rows[0]?.value_poisha ?? '0'),
    });
  }

  interface ReversalPlan {
    row: (typeof movementLines)[number];
    reversalMovementId: string;
    reversalType: 'REVERSAL_IN' | 'REVERSAL_OUT';
    quantity: bigint;
    unitCostPoisha: bigint;
    valuePoisha: bigint;
    newQuantity: bigint;
    newValuePoisha: bigint;
    negativeOverride: boolean;
  }

  const plans: ReversalPlan[] = [];
  for (const row of movementLines) {
    const balance = balances.get(row.item_id)!;
    const quantity = parseStoredQuantity(row.movement_quantity!);
    const unitCostPoisha = BigInt(row.unit_cost_poisha!);
    const valuePoisha = BigInt(row.value_poisha!);
    const originalWasReceipt = row.movement_type === 'ADJUSTMENT_IN';
    const reversalType: 'REVERSAL_IN' | 'REVERSAL_OUT' = originalWasReceipt ? 'REVERSAL_OUT' : 'REVERSAL_IN';
    const reversalIsReceipt = !originalWasReceipt;
    let negativeOverride = false;

    if (!reversalIsReceipt && quantity > balance.quantity) {
      if (!input.canOverrideNegativeStock) {
        throw new AppError(
          409,
          'STOCK_INSUFFICIENT',
          `Insufficient stock for ${row.item_sku} at ${warehouseCode}: requested ${formatQuantity(quantity)} ${row.item_unit}, available ${formatQuantity(balance.quantity)} ${row.item_unit}.`,
        );
      }
      if (!overrideReason) {
        throw new AppError(
          400,
          'NEGATIVE_STOCK_OVERRIDE_REASON_REQUIRED',
          'Reversing this stock count surplus would create negative stock. Provide an override reason.',
        );
      }
      negativeOverride = true;
    }
    if (
      !reversalIsReceipt &&
      !negativeOverride &&
      (valuePoisha > balance.valuePoisha || (quantity === balance.quantity && valuePoisha !== balance.valuePoisha))
    ) {
      throw new AppError(
        409,
        'STOCK_REVERSAL_VALUE_INSUFFICIENT',
        `Cannot reverse stock count surplus for ${row.item_sku}: current stock value disagrees with or is lower than the original surplus value.`,
      );
    }

    const newQuantity = reversalIsReceipt ? balance.quantity + quantity : balance.quantity - quantity;
    const newValuePoisha = reversalIsReceipt ? balance.valuePoisha + valuePoisha : balance.valuePoisha - valuePoisha;
    balances.set(row.item_id, { quantity: newQuantity, valuePoisha: newValuePoisha });
    plans.push({
      row,
      reversalMovementId: randomUUID(),
      reversalType,
      quantity,
      unitCostPoisha,
      valuePoisha,
      newQuantity,
      newValuePoisha,
      negativeOverride,
    });
  }

  const distinctOrigJournalIds = new Set<string>();
  if (sessionRow.journal_id) distinctOrigJournalIds.add(sessionRow.journal_id);
  for (const row of linesRes.rows) {
    if (row.line_journal_id) distinctOrigJournalIds.add(row.line_journal_id);
  }
  const reversalJournalByOrig = new Map<string, string>();
  for (const origJournalId of [...distinctOrigJournalIds].sort()) {
    const reversed = await reverseJournalWithinTransaction(client, {
      organisationId: input.organisationId,
      actorUserId: input.actorUserId,
      sessionId: input.sessionId,
      ip: input.ip,
      userAgent: input.userAgent,
      requestId: input.requestId,
      companyId: input.companyId,
      journalId: origJournalId,
      date: input.date,
      reason,
      idempotencyKey: `STOCK_COUNT_REV:${sessionRow.id}:${origJournalId}`,
    });
    reversalJournalByOrig.set(origJournalId, reversed.reversal.id);
  }

  const primaryReversalJournalId = sessionRow.journal_id
    ? (reversalJournalByOrig.get(sessionRow.journal_id) ?? null)
    : reversalJournalByOrig.size === 1
      ? ([...reversalJournalByOrig.values()][0] ?? null)
      : null;

  const reversalCommandId = plans.length > 0 ? randomUUID() : null;
  const revMovementKey = `STOCK_COUNT_REV:${sessionRow.id}`;
  for (const [index, plan] of plans.entries()) {
    const lineRevJournalId = plan.row.line_journal_id
      ? (reversalJournalByOrig.get(plan.row.line_journal_id) ?? primaryReversalJournalId)
      : null;
    await client.query(
      `INSERT INTO stock_movements (
         id, company_id, command_id, movement_no, idempotency_key, movement_type, movement_date,
         item_id, warehouse_id, quantity, unit_cost_poisha, value_poisha, balance_after_quantity,
         balance_after_value_poisha, source_type, source_ref, source_doc_id, journal_id,
         reversal_of_movement_id, reversal_reason, negative_stock_override, override_reason, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10::numeric,$11,$12,$13::numeric,$14,'REVERSAL',$15,$16,$17,$18,$19,$20,$21,$22
       )`,
      [
        plan.reversalMovementId,
        input.companyId,
        reversalCommandId!,
        index + 1,
        revMovementKey,
        plan.reversalType,
        input.date,
        plan.row.item_id,
        sessionRow.warehouse_id,
        formatQuantity(plan.quantity),
        plan.unitCostPoisha.toString(),
        plan.valuePoisha.toString(),
        formatQuantity(plan.newQuantity),
        plan.newValuePoisha.toString(),
        plan.row.source_ref ?? sessionRow.count_number,
        sessionRow.id,
        lineRevJournalId,
        plan.row.movement_id!,
        reason,
        plan.negativeOverride,
        plan.negativeOverride ? overrideReason : null,
        input.actorUserId,
      ],
    );

    await client.query(
      `UPDATE stock_count_lines
          SET reversal_movement_id = $3,
              reversal_journal_id = $4
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, plan.row.line_id, plan.reversalMovementId, lineRevJournalId],
    );
  }

  for (const [itemId, state] of balances.entries()) {
    await client.query(
      `UPDATE stock_balances
          SET quantity = $4::numeric, value_poisha = $5, updated_at = now()
        WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
      [input.companyId, itemId, sessionRow.warehouse_id, formatQuantity(state.quantity), state.valuePoisha.toString()],
    );
  }

  await client.query(
    `UPDATE stock_count_sessions
        SET status = 'REVERSED',
            reversal_command_id = $3,
            reversal_journal_id = $4,
            reversal_idempotency_key = $5,
            reversed_by = $6,
            reversed_at = now(),
            reversal_date = $7::date,
            reversal_reason = $8
      WHERE company_id = $1 AND id = $2`,
    [
      input.companyId,
      sessionRow.id,
      reversalCommandId,
      primaryReversalJournalId,
      normalizedKey,
      input.actorUserId,
      input.date,
      reason,
    ],
  );

  await writeAuditEvent(client, {
    organisationId: input.organisationId,
    companyId: input.companyId,
    actorUserId: input.actorUserId,
    sessionId: input.sessionId,
    ip: input.ip,
    userAgent: input.userAgent,
    requestId: input.requestId,
    action: 'inventory.stock_count.reversed',
    entityType: 'stock_count_session',
    entityId: sessionRow.id,
    before: { status: 'POSTED', commandId: sessionRow.command_id, journalId: sessionRow.journal_id },
    after: {
      status: 'REVERSED',
      countNumber: sessionRow.count_number,
      reversalCommandId,
      reversalJournalId: primaryReversalJournalId,
      reversalDate: input.date,
      reversedLineCount: plans.length,
      reason,
    },
    reason,
  });

  const updated = await getStockCountSession(client, input.companyId, sessionRow.id);
  if (!updated) throw new AppError(500, 'STOCK_COUNT_LOAD_FAILED', 'Failed to load reversed stock count session.');
  return {
    session: updated,
    reversalCommandId,
    reversalJournalId: primaryReversalJournalId,
    replayed: false,
  };
}

export async function reverseStockCountSession(
  pool: Pool,
  input: ReverseStockCountSessionInput,
): Promise<ReverseStockCountSessionResult> {
  return withTransaction(pool, (client) => reverseStockCountSessionWithinTransaction(client, input));
}
