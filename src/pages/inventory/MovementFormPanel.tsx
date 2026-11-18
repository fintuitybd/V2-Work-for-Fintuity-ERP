import { useCallback, useMemo, useState } from 'react';
import { CircleCheck, PackagePlus } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import {
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { dateToday, newIdempotencyKey, PoishaText } from '../ledger/ledgerUi';
import { inventoryApi, type StockCommandResult, type StockCommandType } from '../../inventory/api';
import { movementTypeLabel } from './inventoryUi';
import type { InventoryRefs } from './inventoryUi';

const COMMAND_LABELS: Record<StockCommandType, [string, string]> = {
  OPENING: ['Opening stock', 'উদ্বোধনী স্টক'],
  GRN: ['GRN receipt', 'জিআরএন গ্রহণ'],
  ISSUE: ['Issue / COGS', 'ইস্যু / সিওজিএস'],
  RETURN: ['Sales return', 'বিক্রয় ফেরত'],
  TRANSFER: ['Warehouse transfer', 'গুদাম স্থানান্তর'],
  ADJUSTMENT_IN: ['Adjustment increase', 'সমন্বয় বৃদ্ধি'],
  ADJUSTMENT_OUT: ['Adjustment decrease', 'সমন্বয় হ্রাস'],
};

const COMMAND_HINTS: Record<StockCommandType, [string, string]> = {
  OPENING: [
    'Records opening stock and posts Dr inventory / Cr the selected opening account.',
    'উদ্বোধনী স্টক রেকর্ড করে ডেবিট ইনভেন্টরি / ক্রেডিট নির্বাচিত উদ্বোধনী হিসাব পোস্ট করে।',
  ],
  GRN: [
    'Receives goods and posts Dr inventory / Cr the selected GRN clearing or payable account.',
    'পণ্য গ্রহণ করে ডেবিট ইনভেন্টরি / ক্রেডিট নির্বাচিত জিআরএন ক্লিয়ারিং বা পরিশোধযোগ্য হিসাব পোস্ট করে।',
  ],
  ISSUE: [
    'Issues stock and posts Dr the item expense/COGS account / Cr inventory at weighted-average cost.',
    'স্টক ইস্যু করে ভারিত গড় ব্যয়ে ডেবিট আইটেম ব্যয়/সিওজিএস / ক্রেডিট ইনভেন্টরি পোস্ট করে।',
  ],
  RETURN: [
    'Restores returned stock and posts Dr inventory / Cr the item expense/COGS account.',
    'ফেরত স্টক ফিরিয়ে আনে এবং ডেবিট ইনভেন্টরি / ক্রেডিট আইটেম ব্যয়/সিওজিএস পোস্ট করে।',
  ],
  TRANSFER: [
    'Moves quantity and value between warehouses at the source weighted-average cost. No GL journal is needed.',
    'উৎসের ভারিত গড় ব্যয়ে গুদামের মধ্যে পরিমাণ ও মূল্য স্থানান্তর করে। জিএল জার্নাল লাগে না।',
  ],
  ADJUSTMENT_IN: [
    'Increases counted stock and posts Dr inventory / Cr the selected adjustment account.',
    'গণনাকৃত স্টক বাড়ায় এবং ডেবিট ইনভেন্টরি / ক্রেডিট নির্বাচিত সমন্বয় হিসাব পোস্ট করে।',
  ],
  ADJUSTMENT_OUT: [
    'Reduces counted stock and posts Dr the selected adjustment account / Cr inventory.',
    'গণনাকৃত স্টক কমায় এবং ডেবিট নির্বাচিত সমন্বয় হিসাব / ক্রেডিট ইনভেন্টরি পোস্ট করে।',
  ],
};

interface MovementLineDraft {
  localId: string;
  itemId: string;
  quantity: string;
  unitCost: string;
  offsetAccountId: string;
  sourceRef: string;
  reason: string;
}

function makeEmptyMovementLine(defaultOffsetAccountId = ''): MovementLineDraft {
  return {
    localId: newIdempotencyKey(),
    itemId: '',
    quantity: '',
    unitCost: '',
    offsetAccountId: defaultOffsetAccountId,
    sourceRef: '',
    reason: '',
  };
}

export function MovementFormPanel({
  companyId,
  refs,
  canDispatch,
  canOverride,
  onRecorded,
}: {
  companyId: string;
  refs: InventoryRefs;
  canDispatch: boolean;
  canOverride: boolean;
  onRecorded: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const stockItems = useMemo(() => refs.items.filter((item) => item.isStockItem && item.status === 'ACTIVE'), [refs.items]);
  const activeWarehouses = useMemo(() => refs.warehouses.filter((warehouse) => warehouse.status === 'ACTIVE'), [refs.warehouses]);
  const activeAccounts = useMemo(() => refs.accounts.filter((account) => account.isActive), [refs.accounts]);
  const defaultOffsetAccountId = useMemo(
    () =>
      activeAccounts.find((a) => a.code === '2115' || a.code === '2110' || a.code === '5100')?.id ??
      '',
    [activeAccounts],
  );

  const [type, setType] = useState<StockCommandType>('GRN');
  const [date, setDate] = useState(dateToday());
  const [warehouseId, setWarehouseId] = useState('');
  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [lines, setLines] = useState<MovementLineDraft[]>(() => [makeEmptyMovementLine()]);
  const [key, setKey] = useState(newIdempotencyKey);
  const [saving, setSaving] = useState(false);
  const [confirmNegativeOpen, setConfirmNegativeOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StockCommandResult | null>(null);

  const isTransfer = type === 'TRANSFER';
  const isReceipt = type === 'OPENING' || type === 'GRN';
  const isAdjustment = type === 'ADJUSTMENT_IN' || type === 'ADJUSTMENT_OUT';
  const needsOffset = type === 'OPENING' || type === 'GRN' || isAdjustment;
  const needsUnitCost = isReceipt;
  const needsReason = isAdjustment;

  const updateLine = useCallback((idx: number, patch: Partial<MovementLineDraft>) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }, []);

  const addLine = useCallback(() => {
    setLines((prev) => [...prev, makeEmptyMovementLine(defaultOffsetAccountId)]);
  }, [defaultOffsetAccountId]);

  const sheetNav = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: addLine,
    onFillDownCell: (fromRow, col) => {
      const src = lines[fromRow];
      if (!src) return;
      if (col === 'unitCost') updateLine(fromRow + 1, { unitCost: src.unitCost });
      else if (col === 'offset') updateLine(fromRow + 1, { offsetAccountId: src.offsetAccountId });
      else if (col === 'sourceRef') updateLine(fromRow + 1, { sourceRef: src.sourceRef });
      else if (col === 'reason') updateLine(fromRow + 1, { reason: src.reason });
    },
    onPasteRows: (matrix, startRow) => {
      setLines((prev) => {
        const next = [...prev];
        while (next.length < startRow + matrix.length) {
          next.push(makeEmptyMovementLine(defaultOffsetAccountId));
        }
        matrix.forEach((cols, offset) => {
          const r = next[startRow + offset]!;
          const [skuOrName, qty, cost, sourceRef, reason] = cols;
          const matchedItem = skuOrName
            ? stockItems.find(
                (it) =>
                  it.sku.toLowerCase() === skuOrName.trim().toLowerCase() ||
                  it.nameEn.toLowerCase() === skuOrName.trim().toLowerCase(),
              )
            : undefined;
          next[startRow + offset] = {
            ...r,
            itemId: matchedItem?.id ?? r.itemId,
            quantity: qty ? normalizeNumericPaste(qty) : r.quantity,
            unitCost: cost ? normalizeNumericPaste(cost) : r.unitCost,
            sourceRef: sourceRef?.trim() || r.sourceRef,
            reason: reason?.trim() || r.reason,
          };
        });
        return next;
      });
    },
  });

  const executeSubmit = async () => {
    const activeRows = lines.filter((l) => l.itemId || l.quantity.trim());
    if (activeRows.length === 0) {
      setError(L('Enter at least one stock item and quantity.', 'কমপক্ষে একটি স্টক আইটেম এবং পরিমাণ লিখুন।'));
      return;
    }
    for (const row of activeRows) {
      if (!row.itemId || !row.quantity.trim()) {
        setError(L('Each populated row requires both an item and a quantity.', 'প্রতিটি সারিতে আইটেম ও পরিমাণ উভয়ই আবশ্যক।'));
        return;
      }
      if (needsOffset && !(row.offsetAccountId || defaultOffsetAccountId)) {
        setError(L('Select the offset GL account for each row.', 'প্রতিটি সারির জন্য অফসেট জিএল হিসাব নির্বাচন করুন।'));
        return;
      }
    }

    setSaving(true);
    setError(null);
    const postedMovements: StockCommandResult['movements'] = [];
    let anyReplayed = false;
    let lastCommandId = '';
    const succeededIds = new Set<string>();
    try {
      for (let i = 0; i < activeRows.length; i++) {
        const row = activeRows[i]!;
        const payload = {
          type,
          itemId: row.itemId,
          date,
          quantity: row.quantity,
          sourceRef: row.sourceRef.trim() || null,
          ...(isTransfer ? { fromWarehouseId, toWarehouseId } : { warehouseId }),
          unitCost: row.unitCost.trim() || null,
          offsetAccountId: needsOffset ? row.offsetAccountId || defaultOffsetAccountId : null,
          allowNegativeStock: canOverride ? allowNegativeStock : false,
          overrideReason: canOverride && allowNegativeStock ? overrideReason.trim() || null : null,
          reason: row.reason.trim() || null,
        };
        const rowKey = activeRows.length === 1 ? key : `${key}-${i + 1}`;
        const response = await inventoryApi.postCommand(companyId, payload, rowKey);
        lastCommandId = response.commandId;
        postedMovements.push(...response.movements);
        anyReplayed = anyReplayed || response.replayed;
        succeededIds.add(row.localId);
      }
      setResult({ commandId: lastCommandId, movements: postedMovements, replayed: anyReplayed });
      setKey(newIdempotencyKey());
      setAllowNegativeStock(false);
      setOverrideReason('');
      setLines([makeEmptyMovementLine(defaultOffsetAccountId)]);
      onRecorded();
    } catch (caught) {
      if (succeededIds.size > 0) {
        setLines((prev) => prev.filter((r) => !succeededIds.has(r.localId)));
        setResult({ commandId: lastCommandId, movements: postedMovements, replayed: anyReplayed });
        onRecorded();
      }
      setError(apiErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const submit = async () => {
    if (!canDispatch) {
      setError(L('DISPATCH_OR_RECEIVE_STOCK is required to record a stock movement.', 'স্টক মুভমেন্ট রেকর্ডে DISPATCH_OR_RECEIVE_STOCK প্রয়োজন।'));
      return;
    }
    if (allowNegativeStock) {
      setConfirmNegativeOpen(true);
      return;
    }
    await executeSubmit();
  };

  return (
    <div className="space-y-4">
      <section className="ql-apple-card ql-card-pad space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[19px] font-semibold text-ql-ink">{L('Batch Stock Movements', 'ব্যাচ স্টক মুভমেন্ট এন্ট্রি')}</h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(...COMMAND_HINTS[type])}
            </p>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">
            {L('4-decimal Qty · Poisha Costing', '৪-দশমিক পরিমাণ · পয়সা ব্যয়')}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={L('Movement type', 'মুভমেন্টের ধরন')}>
            <select
              className={INPUT_CLASS}
              value={type}
              onChange={(event) => setType(event.target.value as StockCommandType)}
            >
              {(Object.keys(COMMAND_LABELS) as StockCommandType[]).map((cmd) => (
                <option key={cmd} value={cmd}>{L(...COMMAND_LABELS[cmd])}</option>
              ))}
            </select>
          </Field>
          <Field label={L('Movement date', 'মুভমেন্টের তারিখ')} required>
            <input className={INPUT_CLASS} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>

          {isTransfer ? (
            <>
              <Field label={L('From warehouse', 'উৎস গুদাম')} required>
                <select className={INPUT_CLASS} value={fromWarehouseId} onChange={(event) => setFromWarehouseId(event.target.value)}>
                  <option value="">{L('Choose source', 'উৎস বেছে নিন')}</option>
                  {activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>)}
                </select>
              </Field>
              <Field label={L('To warehouse', 'গন্তব্য গুদাম')} required>
                <select className={INPUT_CLASS} value={toWarehouseId} onChange={(event) => setToWarehouseId(event.target.value)}>
                  <option value="">{L('Choose destination', 'গন্তব্য বেছে নিন')}</option>
                  {activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>)}
                </select>
              </Field>
            </>
          ) : (
            <Field label={L('Warehouse', 'গুদাম')} required>
              <select className={INPUT_CLASS} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                <option value="">{L('Choose a warehouse', 'গুদাম বেছে নিন')}</option>
                {activeWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>)}
              </select>
            </Field>
          )}
        </div>

        <SpreadsheetGrid
          locale={locale}
          containerRef={sheetNav.containerRef}
          onAddRow={addLine}
          addRowLabel={L('Add Item Row', 'আইটেম সারি')}
          onAddMultipleRows={(count) =>
            setLines((prev) => [...prev, ...Array.from({ length: count }, () => makeEmptyMovementLine(defaultOffsetAccountId))])
          }
          pasteHint={L(
            'Paste from Excel: SKU/Item | Qty | Unit Cost | Source Ref | Reason · Alt+D fills down · Enter adds row',
            'এক্সেল পেস্ট: SKU/পণ্য | পরিমাণ | একক ব্যয় | উৎস রেফ | কারণ · Alt+D নিচে কপি · Enter নতুন সারি',
          )}
        >
          <table className="ql-sheet w-full min-w-[960px]">
            <thead>
              <tr>
                <th className="w-9 text-center">#</th>
                <th className="min-w-[220px]">{L('Stock Item', 'স্টক আইটেম')} *</th>
                <th className="w-28 text-right">{L('Quantity', 'পরিমাণ')} *</th>
                <th className="w-32 text-right">
                  {L('Unit Cost', 'একক ব্যয়')} {needsUnitCost ? '*' : ''}
                </th>
                {needsOffset ? <th className="min-w-[200px]">{L('Offset GL', 'অফসেট খাতা')} *</th> : null}
                <th className="w-36">{L('Source Ref', 'উৎস রেফ')}</th>
                <th className="min-w-[160px]">{L('Reason', 'কারণ')} {needsReason ? '*' : ''}</th>
                <th className="w-10 text-center" />
              </tr>
            </thead>
            <tbody>
              {lines.map((row, idx) => (
                <tr key={row.localId}>
                  <td className="ql-sheet-rownum">{idx + 1}</td>
                  <td>
                    <select
                      className="ql-sheet-select"
                      value={row.itemId}
                      onChange={(e) => updateLine(idx, { itemId: e.target.value })}
                      data-sheet-row={idx}
                      data-sheet-col="item"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'item', e)}
                    >
                      <option value="">{L('Choose stock item…', 'স্টক আইটেম…')}</option>
                      {stockItems.map((item) => (
                        <option key={item.id} value={item.id}>{item.sku} · {item.nameEn} ({item.unit})</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num text-right"
                      inputMode="decimal"
                      placeholder="0.0000"
                      value={row.quantity}
                      onChange={(e) => updateLine(idx, { quantity: normalizeNumericPaste(e.target.value) })}
                      data-sheet-row={idx}
                      data-sheet-col="qty"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'qty', e)}
                      onPaste={(e) => sheetNav.handleCellPaste(idx, 'qty', e)}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num text-right"
                      inputMode="decimal"
                      placeholder={needsUnitCost ? '0.00' : L('Auto Avg', 'স্বয়ংক্রিয় গড়')}
                      value={row.unitCost}
                      onChange={(e) => updateLine(idx, { unitCost: normalizeNumericPaste(e.target.value) })}
                      data-sheet-row={idx}
                      data-sheet-col="unitCost"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'unitCost', e)}
                      onPaste={(e) => sheetNav.handleCellPaste(idx, 'unitCost', e)}
                    />
                  </td>
                  {needsOffset ? (
                    <td>
                      <AccountCombobox
                        compact
                        accounts={activeAccounts}
                        value={row.offsetAccountId || defaultOffsetAccountId}
                        onChange={(nextId) => updateLine(idx, { offsetAccountId: nextId })}
                        placeholder={L('Offset GL…', 'অফসেট খাতা…')}
                        ariaLabel={L('Offset GL account', 'অফসেট জিএল হিসাব')}
                        data-sheet-row={idx}
                        data-sheet-col="offset"
                        onGridKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'offset', e)}
                      />
                    </td>
                  ) : null}
                  <td>
                    <input
                      className="ql-sheet-input"
                      placeholder="GRN / Challan"
                      value={row.sourceRef}
                      onChange={(e) => updateLine(idx, { sourceRef: e.target.value })}
                      maxLength={200}
                      data-sheet-row={idx}
                      data-sheet-col="sourceRef"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'sourceRef', e)}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input"
                      placeholder={L('Adjustment note…', 'সমন্বয় নোট…')}
                      value={row.reason}
                      onChange={(e) => updateLine(idx, { reason: e.target.value })}
                      maxLength={500}
                      data-sheet-row={idx}
                      data-sheet-col="reason"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(idx, 'reason', e)}
                    />
                  </td>
                  <td className="text-center">
                    <SheetRemoveButton
                      disabled={lines.length <= 1}
                      label={L('Remove row', 'সারি মুছুন')}
                      onClick={() => setLines((prev) => prev.filter((r) => r.localId !== row.localId))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SpreadsheetGrid>

        {canOverride ? (
          <div className="rounded-ql-control border border-ql-warning/35 bg-ql-warning-soft p-3">
            <label className="flex items-start gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" className="mt-0.5" checked={allowNegativeStock} onChange={(event) => setAllowNegativeStock(event.target.checked)} />
              <span>
                {L('Allow negative stock exception for this batch', 'এই ব্যাচের জন্য নেতিবাচক স্টক ব্যতিক্রম অনুমোদন')}
              </span>
            </label>
            {allowNegativeStock ? (
              <input
                aria-label={L('Override reason (required)', 'ওভাররাইডের কারণ (আবশ্যক)')}
                className={`${INPUT_CLASS} mt-2`}
                placeholder={L('Override reason (required)', 'ওভাররাইডের কারণ (আবশ্যক)')}
                value={overrideReason}
                onChange={(event) => setOverrideReason(event.target.value)}
                maxLength={500}
              />
            ) : null}
          </div>
        ) : null}

        {error ? <ErrorBanner message={error} /> : null}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void submit()} disabled={saving || !canDispatch} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
            <PackagePlus size={16} aria-hidden="true" />
            {saving ? L('Recording Batch…', 'ব্যাচ রেকর্ড হচ্ছে…') : L('Record Stock Batch', 'স্টক ব্যাচ রেকর্ড করুন')}
          </button>
          <button type="button" onClick={() => setKey(newIdempotencyKey())} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            {L('New idempotency key', 'নতুন ইডেম্পোটেন্সি কী')}
          </button>
          <span className="ql-num text-[12px] text-ql-ink-muted">Idempotency-Key: {key}</span>
        </div>
      </section>

      {result ? (
        <section className="ql-apple-card ql-card-pad border-ql-success/35 bg-ql-success-soft">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-2 text-[15px] font-semibold text-ql-ink">
              <CircleCheck size={16} aria-hidden="true" className="text-ql-success" />
              {result.replayed ? L('Existing movement shown (duplicate submit prevented)', 'বিদ্যমান মুভমেন্ট দেখানো হয়েছে (ডুপ্লিকেট এন্ট্রি এড়ানো হয়েছে)') : L('Movement recorded', 'মুভমেন্ট রেকর্ড হয়েছে')}
            </h3>
            <button type="button" onClick={() => setResult(null)} className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]">{L('Dismiss', 'বন্ধ')}</button>
          </div>
          <div className="mt-3">
            <DataTableContainer>
              <table className="ql-table min-w-[680px]">
                <caption className="sr-only">{L('Recorded stock movements', 'রেকর্ডকৃত স্টক মুভমেন্ট')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Item', 'আইটেম')}</th>
                    <th scope="col">{L('Type', 'ধরন')}</th>
                    <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
                    <th scope="col" className="text-right">{L('Value', 'মূল্য')}</th>
                    <th scope="col" className="text-right">{L('Balance after', 'পরবর্তী ব্যালেন্স')}</th>
                    <th scope="col">{L('Journal', 'জার্নাল')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.movements.map((movement) => (
                    <tr key={movement.id}>
                      <td><span className="ql-num">{movement.itemSku}</span> · {movement.warehouseCode}</td>
                      <td>{movementTypeLabel(movement.movementType, L)}</td>
                      <td className="ql-num text-right">{movement.quantity} {movement.unit}</td>
                      <td className="ql-num text-right"><PoishaText value={movement.valuePoisha} /></td>
                      <td className="ql-num text-right">{movement.balanceAfterQuantity}</td>
                      <td className="ql-num text-[12px]">{movement.journalNumber ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DataTableContainer>
          </div>
          {result.movements.some((movement) => movement.negativeStockOverride) ? (
            <div className="mt-3"><Notice message={L('Negative stock was explicitly approved and audited.', 'নেতিবাচক স্টক স্পষ্টভাবে অনুমোদিত ও অডিট করা হয়েছে।')} tone="warning" /></div>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmNegativeOpen}
        tone="warning"
        locale={locale === 'bn-BD' ? 'bn-BD' : 'en-BD'}
        loading={saving}
        title={L('Confirm negative stock exception', 'নেতিবাচক স্টক ব্যতিক্রম নিশ্চিত করুন')}
        description={L(
          'Allow this movement to take stock below zero? The exception and its reason will be saved with the entry for your audit trail. By default, stock stays protected from going negative.',
          'এই মুভমেন্টে স্টক শূন্যের নিচে নামতে দেবেন? ব্যতিক্রম ও কারণটি অডিট ট্রেইলের জন্য এন্ট্রিতে সংরক্ষিত থাকবে। সাধারণত স্টক নেতিবাচক হওয়া থেকে সুরক্ষিত থাকে।',
        )}
        confirmLabel={L('Allow & record', 'অনুমোদন ও রেকর্ড')}
        onCancel={() => setConfirmNegativeOpen(false)}
        onConfirm={async () => {
          setConfirmNegativeOpen(false);
          await executeSubmit();
        }}
      />
    </div>
  );
}
