import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { AppError } from '../errors.ts';
import { formatDatabaseDate, isValidIsoDate } from '../company/dates.ts';
import { formatPoishaAsBdt, parseBdtToPoisha, parseQuantity } from '../company/money.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';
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
  varianceValuePoisha: string;
  varianceValueBdt: string;
  movementId: string | null;
  journalId: string | null;
}

export interface StockCountSessionDto {
  id: string;
  companyId: string;
  countNumber: string;
  countDate: string;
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
  createdBy: string;
  createdAt: string;
  lines: StockCountLineDto[];
}

export interface CreateStockCountSessionInput extends StockCountAuditContext {
  companyId: string;
  idempotencyKey: string;
  countDate: string;
  warehouseId: string;
  varianceAccountId?: string | null;
  notes?: string | null;
  lines: Array<{
    itemId: string;
    countedQty: string;
    unitCostBdt?: string | null;
  }>;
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

export async function listStockCountSessions(database: Queryable, companyId: string): Promise<StockCountSessionDto[]> {
  const sessionsRes = await database.query<{
    id: string;
    company_id: string;
    count_number: string;
    count_date: Date;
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
    created_by: string;
    created_at: Date;
  }>(
    `SELECT scs.id, scs.company_id, scs.count_number, scs.count_date,
            scs.warehouse_id, w.code AS warehouse_code, w.name_en AS warehouse_name,
            scs.variance_account_id, a.code AS variance_account_code, a.name_en AS variance_account_name,
            scs.status, scs.notes,
            scs.total_surplus_poisha::text AS total_surplus_poisha,
            scs.total_shortage_poisha::text AS total_shortage_poisha,
            scs.net_variance_poisha::text AS net_variance_poisha,
            scs.command_id, scs.created_by, scs.created_at
       FROM stock_count_sessions scs
       JOIN warehouses w ON w.company_id = scs.company_id AND w.id = scs.warehouse_id
       JOIN accounts a ON a.company_id = scs.company_id AND a.id = scs.variance_account_id
      WHERE scs.company_id = $1
      ORDER BY scs.count_date DESC, scs.created_at DESC`,
    [companyId],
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
    variance_value_poisha: string;
    movement_id: string | null;
    journal_id: string | null;
  }>(
    `SELECT scl.id, scl.session_id, scl.line_no, scl.item_id,
            i.sku AS item_sku, i.name_en AS item_name, i.unit,
            scl.system_qty::text AS system_qty,
            scl.counted_qty::text AS counted_qty,
            scl.variance_qty::text AS variance_qty,
            scl.unit_cost_poisha::text AS unit_cost_poisha,
            scl.variance_value_poisha::text AS variance_value_poisha,
            scl.movement_id, scl.journal_id
       FROM stock_count_lines scl
       JOIN items i ON i.company_id = scl.company_id AND i.id = scl.item_id
      WHERE scl.company_id = $1
      ORDER BY scl.line_no ASC`,
    [companyId],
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
      varianceValuePoisha: row.variance_value_poisha,
      varianceValueBdt: formatPoishaAsBdt(BigInt(row.variance_value_poisha)),
      movementId: row.movement_id,
      journalId: row.journal_id,
    });
    linesBySession.set(row.session_id, list);
  }

  return sessionsRes.rows.map((row) => ({
    id: row.id,
    companyId: row.company_id,
    countNumber: row.count_number,
    countDate: formatDatabaseDate(row.count_date),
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
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    lines: linesBySession.get(row.id) ?? [],
  }));
}

async function resolveDefaultVarianceAccount(
  client: PoolClient,
  companyId: string,
  explicitId?: string | null,
): Promise<string> {
  if (explicitId) {
    const res = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE company_id = $1 AND id = $2 AND is_active = true`,
      [companyId, explicitId],
    );
    if (res.rows[0]) return res.rows[0].id;
    throw new AppError(400, 'VARIANCE_ACCOUNT_INVALID', 'The selected variance/offset account is invalid or inactive.');
  }
  const fallback = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND code IN ('5215', '5100', '5110', '6900')
      ORDER BY CASE code WHEN '5215' THEN 1 WHEN '5100' THEN 2 WHEN '5110' THEN 3 ELSE 4 END, code ASC
      LIMIT 1`,
    [companyId],
  );
  if (fallback.rows[0]) return fallback.rows[0].id;
  const anyExpense = await client.query<{ id: string }>(
    `SELECT id FROM accounts
      WHERE company_id = $1 AND is_active = true AND account_type = 'EXPENSE' AND code <> '5000'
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
      const all = await listStockCountSessions(client, input.companyId);
      const match = all.find((s) => s.id === existing.rows[0]!.id);
      if (match) return { session: match, replayed: true };
    }

    const warehouseRes = await client.query<{ id: string; code: string; name_en: string; status: string }>(
      `SELECT id, code, name_en, status FROM warehouses WHERE company_id = $1 AND id = $2 FOR SHARE`,
      [input.companyId, input.warehouseId],
    );
    const warehouse = warehouseRes.rows[0];
    if (!warehouse || warehouse.status !== 'ACTIVE') {
      throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Active warehouse not found.');
    }

    const varianceAccountId = await resolveDefaultVarianceAccount(client, input.companyId, input.varianceAccountId);

    const countNumber = await allocateStockCountNumber(client, input.companyId, input.countDate);
    const sessionId = randomUUID();
    const commandId = randomUUID();

    let totalSurplusPoisha = 0n;
    let totalShortagePoisha = 0n;
    let movementSeq = 0;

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
      itemsById.set(item.id, {
        ...item,
        inventory_account_id: item.inventory_account_id,
      });
    }

    const lockedBalances = new Map<string, { quantity: bigint; valuePoisha: bigint }>();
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
      lockedBalances.set(itemId, {
        quantity: parseStoredQuantity(balRes.rows[0]?.quantity ?? '0'),
        valuePoisha: BigInt(balRes.rows[0]?.value_poisha ?? '0'),
      });
    }

    // Insert session header first so foreign keys from stock_count_lines succeed
    await client.query(
      `INSERT INTO stock_count_sessions (
         id, company_id, count_number, count_date, warehouse_id, variance_account_id,
         status, notes, total_surplus_poisha, total_shortage_poisha, net_variance_poisha,
         command_id, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,'POSTED',$7,0,0,0,$8,$9,$10)`,
      [
        sessionId,
        input.companyId,
        countNumber,
        input.countDate,
        warehouse.id,
        varianceAccountId,
        input.notes?.trim() || null,
        commandId,
        normalizedIdempotencyKey,
        input.actorUserId,
      ],
    );

    for (const line of parsedLines) {
      const { idx, countedQty, fallbackCost } = line;
      const item = itemsById.get(line.itemId)!;
      const lockedBal = lockedBalances.get(item.id)!;
      const systemQty = lockedBal.quantity;
      const systemValue = lockedBal.valuePoisha;

      const calc = computeStockCountVariance(systemQty, systemValue, countedQty, fallbackCost);

      let movementId: string | null = null;
      let journalId: string | null = null;

      if (calc.movementDirection !== 'NONE') {
        movementSeq += 1;
        movementId = randomUUID();
        const absQty = calc.varianceQty >= 0n ? calc.varianceQty : -calc.varianceQty;
        const absValue = calc.varianceValuePoisha >= 0n ? calc.varianceValuePoisha : -calc.varianceValuePoisha;
        const newQty = calc.countedQty;
        const newValue = systemValue + calc.varianceValuePoisha;

        if (calc.varianceValuePoisha > 0n) {
          totalSurplusPoisha += calc.varianceValuePoisha;
        } else if (calc.varianceValuePoisha < 0n) {
          totalShortagePoisha += -calc.varianceValuePoisha;
        }

        if (absValue > 0n) {
          const isSurplus = calc.movementDirection === 'ADJUSTMENT_IN';
          const journal = await postSystemJournalWithinTransaction(client, {
            organisationId: input.organisationId,
            companyId: input.companyId,
            actorUserId: input.actorUserId,
            sessionId: input.sessionId,
            ip: input.ip,
            userAgent: input.userAgent,
            requestId: input.requestId,
            date: input.countDate,
            narration: `Physical stock count ${countNumber} (${isSurplus ? 'surplus' : 'shortage'}) — ${item.sku} at ${warehouse.code}`,
            sourceModule: 'INVENTORY',
            sourceDocId: movementId,
            sourceDocRef: countNumber,
            idempotencyKey: `STOCK_COUNT:${sessionId}:${idx + 1}`,
            lines: isSurplus
              ? [
                  {
                    accountId: item.inventory_account_id,
                    debit: formatPoishaAsBdt(absValue),
                    credit: '0',
                    memo: `${countNumber} surplus ${item.sku} +${formatQuantity(absQty)} ${item.unit}`,
                  },
                  {
                    accountId: varianceAccountId,
                    debit: '0',
                    credit: formatPoishaAsBdt(absValue),
                    memo: `${countNumber} surplus ${item.sku}`,
                  },
                ]
              : [
                  {
                    accountId: varianceAccountId,
                    debit: formatPoishaAsBdt(absValue),
                    credit: '0',
                    memo: `${countNumber} shortage ${item.sku} -${formatQuantity(absQty)} ${item.unit}`,
                  },
                  {
                    accountId: item.inventory_account_id,
                    debit: '0',
                    credit: formatPoishaAsBdt(absValue),
                    memo: `${countNumber} shortage ${item.sku}`,
                  },
                ],
          });
          journalId = journal.id;
        }

        const lineSuffix = `:line:${idx + 1}`;
        const movementIdempotencyKey = `${normalizedIdempotencyKey.slice(0, 200 - lineSuffix.length)}${lineSuffix}`;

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
            movementId,
            input.companyId,
            commandId,
            movementSeq,
            movementIdempotencyKey,
            calc.movementDirection,
            input.countDate,
            item.id,
            warehouse.id,
            formatQuantity(absQty),
            calc.unitCostPoisha.toString(),
            absValue.toString(),
            formatQuantity(newQty),
            newValue.toString(),
            countNumber,
            sessionId,
            journalId,
            input.actorUserId,
          ],
        );

        await client.query(
          `UPDATE stock_balances
              SET quantity = $4::numeric, value_poisha = $5, updated_at = now()
            WHERE company_id = $1 AND item_id = $2 AND warehouse_id = $3`,
          [input.companyId, item.id, warehouse.id, formatQuantity(newQty), newValue.toString()],
        );
      }

      await client.query(
        `INSERT INTO stock_count_lines (
           id, company_id, session_id, line_no, item_id,
           system_qty, counted_qty, variance_qty, unit_cost_poisha, variance_value_poisha,
           movement_id, journal_id
         ) VALUES ($1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric,$9,$10,$11,$12)`,
        [
          randomUUID(),
          input.companyId,
          sessionId,
          idx + 1,
          item.id,
          formatQuantity(calc.systemQty),
          formatQuantity(calc.countedQty),
          formatQuantity(calc.varianceQty),
          calc.unitCostPoisha.toString(),
          calc.varianceValuePoisha.toString(),
          movementId,
          journalId,
        ],
      );
    }

    const netVariancePoisha = totalSurplusPoisha - totalShortagePoisha;
    await client.query(
      `UPDATE stock_count_sessions
          SET total_surplus_poisha = $3,
              total_shortage_poisha = $4,
              net_variance_poisha = $5
        WHERE company_id = $1 AND id = $2`,
      [
        input.companyId,
        sessionId,
        totalSurplusPoisha.toString(),
        totalShortagePoisha.toString(),
        netVariancePoisha.toString(),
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
      action: 'inventory.stock_count.posted',
      entityType: 'stock_count_session',
      entityId: sessionId,
      after: {
        countNumber,
        warehouseId: warehouse.id,
        lineCount: input.lines.length,
        totalSurplusPoisha: totalSurplusPoisha.toString(),
        totalShortagePoisha: totalShortagePoisha.toString(),
        netVariancePoisha: netVariancePoisha.toString(),
      },
    });

    const sessions = await listStockCountSessions(client, input.companyId);
    const created = sessions.find((s) => s.id === sessionId);
    if (!created) throw new AppError(500, 'STOCK_COUNT_LOAD_FAILED', 'Failed to load stock count session.');
    return { session: created, replayed: false };
  });
}
