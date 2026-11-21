import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, RotateCcw, Search } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { Dialog } from '../../components/ui/Dialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { dateToday, newIdempotencyKey, PoishaText } from '../ledger/ledgerUi';
import { inventoryApi, type StockMovement } from '../../inventory/api';
import { MOVEMENT_TYPE_LABELS, movementTone, movementTypeLabel, type InventoryRefs } from './inventoryUi';

export type CommercialReversalOrigin = 'MANUFACTURING' | 'SALES' | 'PURCHASES';

type ExtendedStockMovement = StockMovement & {
  sourceDocId?: string | null;
  journalSourceModule?: string | null;
};

/**
 * Mirrors server/src/inventory/inventoryService.ts#isCommercialOrManufacturingMovement so
 * movements linked to commercial or manufacturing documents direct users to their source document.
 */
export function commercialReversalOrigin(movement: StockMovement): CommercialReversalOrigin | null {
  const ext = movement as ExtendedStockMovement;
  if (movement.sourceType === 'MANUFACTURING' || ext.journalSourceModule === 'MANUFACTURING') {
    return 'MANUFACTURING';
  }
  if (ext.journalSourceModule === 'SALES') return 'SALES';
  if (ext.journalSourceModule === 'PURCHASES') return 'PURCHASES';
  if (ext.sourceDocId && ext.sourceDocId === movement.commandId && ext.sourceDocId !== movement.id) {
    if (movement.sourceType === 'SALES' || movement.sourceType === 'RETURN') return 'SALES';
    if (movement.sourceType === 'GRN' || movement.sourceType === 'ADJUSTMENT') return 'PURCHASES';
  }
  return null;
}

export function StockLedgerPanel({
  companyId,
  refs,
  canDispatch,
  canOverride,
  refreshKey,
  onChanged,
  initialEntries,
}: {
  companyId: string;
  refs: InventoryRefs;
  canDispatch: boolean;
  canOverride: boolean;
  refreshKey: number;
  onChanged: () => void;
  initialEntries?: StockMovement[];
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [itemId, setItemId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [movementType, setMovementType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState<StockMovement[]>(initialEntries ?? []);
  const [total, setTotal] = useState(initialEntries?.length ?? 0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [reverseTarget, setReverseTarget] = useState<StockMovement | null>(null);
  const [reverseDate, setReverseDate] = useState(dateToday());
  const [reverseReason, setReverseReason] = useState('');
  const [needsOverride, setNeedsOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);

  const pageSize = 50;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await inventoryApi.movements(companyId, {
        ...(itemId ? { itemId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
        ...(movementType ? { movementType } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        page,
        pageSize,
      });
      setEntries(result.movements);
      setTotal(result.total);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setLoading(false);
    }
  }, [companyId, itemId, warehouseId, movementType, from, to, page, locale]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const openReverseDialog = (movement: StockMovement) => {
    setReverseTarget(movement);
    setReverseDate(dateToday());
    setReverseReason('');
    setNeedsOverride(false);
    setOverrideReason('');
    setReverseError(null);
  };

  const submitReverse = async () => {
    if (!reverseTarget) return;
    if (reverseReason.trim().length < 3) {
      setReverseError(L('Enter a reversal reason (3–500 characters).', 'রিভার্সালের কারণ লিখুন (৩–৫০০ অক্ষর)।'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reverseDate)) {
      setReverseError(L('Enter a valid reversal date.', 'সঠিক রিভার্সালের তারিখ দিন।'));
      return;
    }
    if (needsOverride && overrideReason.trim().length < 3) {
      setReverseError(L('Enter an override reason (at least 3 characters) to continue as controller.', 'নিয়ন্ত্রক হিসেবে চালিয়ে যেতে ওভাররাইডের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'));
      return;
    }
    setReversing(true);
    setReverseError(null);
    setError(null);
    try {
      const result = await inventoryApi.reverseCommand(
        companyId,
        reverseTarget.commandId,
        {
          date: reverseDate,
          reason: reverseReason.trim(),
          ...(needsOverride ? { overrideReason: overrideReason.trim() } : {}),
        },
        newIdempotencyKey(),
      );
      setNotice(
        needsOverride
          ? L(
              `Reversal recorded with a negative-stock override: ${result.movements.length} movement(s).`,
              `নেতিবাচক স্টক ওভাররাইডসহ রিভার্সাল রেকর্ড হয়েছে: ${result.movements.length} মুভমেন্ট।`,
            )
          : L(
              `Reversal recorded: ${result.movements.length} movement(s).`,
              `রিভার্সাল রেকর্ড হয়েছে: ${result.movements.length} মুভমেন্ট।`,
            ),
      );
      setReverseTarget(null);
      onChanged();
      await load();
    } catch (caught) {
      const message = apiErrorMessage(caught, locale);
      const code = (caught as { code?: string }).code;
      if (code === 'STOCK_INSUFFICIENT' && canOverride && !needsOverride) {
        setNeedsOverride(true);
        setReverseError(
          L(
            'Reversing this receipt would create negative stock. Enter a controller override reason below to proceed.',
            'এই গ্রহণ রিভার্স করলে নেতিবাচক স্টক হবে। চালিয়ে যেতে নিচে নিয়ন্ত্রকের ওভাররাইডের কারণ লিখুন।',
          ),
        );
      } else {
        setReverseError(message);
      }
    } finally {
      setReversing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold text-ql-ink">{L('Stock ledger', 'স্টক লেজার')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L('Full stock movement history showing source, posted by, value, and running balance. Post a reversal if an entry needs correction.', 'উৎস, পোস্টকারী, মূল্য ও চলমান ব্যালেন্সসহ সম্পূর্ণ স্টক মুভমেন্ট ইতিহাস। কোনো এন্ট্রি সংশোধনের প্রয়োজন হলে রিভার্স করুন।')}
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
          <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
        </button>
      </div>

      {error ? <ErrorBanner message={error} locale={locale} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label={L('Filter by item', 'আইটেম অনুযায়ী ফিল্টার')} className={`${INPUT_CLASS} w-auto`} value={itemId} onChange={(event) => { setItemId(event.target.value); setPage(1); }}>
              <option value="">{L('All items', 'সব আইটেম')}</option>
              {refs.items.map((item) => <option key={item.id} value={item.id}>{item.sku} · {item.nameEn}</option>)}
            </select>
            <select aria-label={L('Filter by warehouse', 'গুদাম অনুযায়ী ফিল্টার')} className={`${INPUT_CLASS} w-auto`} value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setPage(1); }}>
              <option value="">{L('All warehouses', 'সব গুদাম')}</option>
              {refs.warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>)}
            </select>
            <select aria-label={L('Filter by movement type', 'মুভমেন্টের ধরন অনুযায়ী ফিল্টার')} className={`${INPUT_CLASS} w-auto`} value={movementType} onChange={(event) => { setMovementType(event.target.value); setPage(1); }}>
              <option value="">{L('All movement types', 'সব মুভমেন্ট ধরন')}</option>
              {Object.entries(MOVEMENT_TYPE_LABELS).map(([key, labels]) => <option key={key} value={key}>{L(...labels)}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-[12px] font-medium text-ql-ink-muted">
              {L('From', 'হতে')} <input className={`${INPUT_CLASS} w-auto`} type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
            </label>
            <label className="flex items-center gap-1.5 text-[12px] font-medium text-ql-ink-muted">
              {L('To', 'পর্যন্ত')} <input className={`${INPUT_CLASS} w-auto`} type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
            </label>
            <span className="inline-flex items-center gap-1 text-[12px] text-ql-ink-muted">
              <Search size={13} aria-hidden="true" />
              {L('Live ledger filter', 'লাইভ লেজার ফিল্টার')}
            </span>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
            <span>{L(`${total} movements`, `${total} মুভমেন্ট`)}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px] disabled:opacity-40">{L('Previous', 'পূর্ববর্তী')}</button>
              <span className="ql-num">{page} / {Math.max(1, Math.ceil(total / pageSize))}</span>
              <button type="button" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage((value) => value + 1)} className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px] disabled:opacity-40">{L('Next', 'পরবর্তী')}</button>
            </div>
          </div>
        }
      >
        <table className="ql-table min-w-[1120px]">
          <caption className="sr-only">{L('Stock movement ledger', 'স্টক মুভমেন্ট লেজার')}</caption>
          <thead>
            <tr>
              <th scope="col">{L('Date', 'তারিখ')}</th>
              <th scope="col">{L('Item / warehouse', 'আইটেম / গুদাম')}</th>
              <th scope="col">{L('Type', 'ধরন')}</th>
              <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
              <th scope="col" className="text-right">{L('Unit cost', 'একক ব্যয়')}</th>
              <th scope="col" className="text-right">{L('Value', 'মূল্য')}</th>
              <th scope="col" className="text-right">{L('Balance after', 'পরবর্তী ব্যালেন্স')}</th>
              <th scope="col">{L('Journal', 'জার্নাল')}</th>
              <th scope="col">{L('Source / actor', 'উৎস / কর্তা')}</th>
              <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && entries.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-4">
                  <div className="space-y-2" aria-busy="true">
                    <div className="ql-skeleton h-8 w-full" />
                    <div className="ql-skeleton h-8 w-full" />
                    <div className="ql-skeleton h-8 w-full" />
                  </div>
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={10} className="py-8 text-center text-[13px] text-ql-ink-muted">{L('No stock movements match the filters.', 'ফিল্টারে কোনো স্টক মুভমেন্ট নেই।')}</td></tr>
            ) : entries.map((movement) => {
              const origin = commercialReversalOrigin(movement);
              return (
              <tr key={movement.id} className="align-top">
                <td className="ql-num text-[12px] text-ql-ink-muted">{movement.movementDate}</td>
                <td>
                  <p className="ql-num font-semibold text-ql-ink">{movement.itemSku}</p>
                  <p className="text-[12px] text-ql-ink-muted">{movement.warehouseCode} · {movement.warehouseName}</p>
                </td>
                <td className={`font-semibold ${movementTone(movement.movementType)}`}>
                  {movementTypeLabel(movement.movementType, L)}
                  {movement.negativeStockOverride ? <p className="mt-1 text-[12px] font-normal text-ql-warning">{L('Negative override', 'নেতিবাচক ওভাররাইড')}</p> : null}
                  {movement.reversalOfMovementId ? <p className="mt-1 text-[12px] font-normal text-ql-ink-muted">{L('Linked reversal', 'লিংকড রিভার্সাল')}</p> : null}
                </td>
                <td className="ql-num text-right text-[13px]">{movement.quantity} {movement.unit}</td>
                <td className="ql-num text-right text-[13px]">{movement.unitCostBdt}</td>
                <td className="ql-num text-right text-[13px]"><PoishaText value={movement.valuePoisha} /></td>
                <td className="ql-num text-right text-[13px]">
                  {movement.balanceAfterQuantity}
                  <br />
                  <span className="text-[12px] text-ql-ink-muted">{movement.balanceAfterValueBdt}</span>
                </td>
                <td className="ql-num text-[12px] text-ql-ink-muted">{movement.journalNumber ?? '—'}</td>
                <td className="text-[12px] text-ql-ink-muted">
                  {movement.sourceRef ?? movement.sourceType}
                  <br />
                  {movement.createdByName} · {new Date(movement.createdAt).toLocaleDateString()}
                </td>
                <td className="text-right">
                  {movement.isReversed ? (
                    <span className="text-[12px] text-ql-ink-muted">{L('Reversed', 'রিভার্সড')}</span>
                  ) : origin && !movement.reversalOfMovementId ? (
                    <span
                      className="ql-badge ql-badge-neutral inline-flex cursor-default items-center gap-1 text-[12px]"
                      title={
                        origin === 'MANUFACTURING'
                          ? L(
                              'Manufacturing movements must be reversed via the originating Manufacturing batch.',
                              'উৎপাদন স্টক মুভমেন্ট অবশ্যই মূল উৎপাদন ব্যাচ থেকে রিভার্স করতে হবে।',
                            )
                          : origin === 'SALES'
                            ? L(
                                'Commercial sales movements must be reversed via the originating Sales Invoice or Credit Note.',
                                'বাণিজ্যিক বিক্রয় স্টক মুভমেন্ট অবশ্যই মূল বিক্রয় চালান বা ক্রেডিট নোট থেকে রিভার্স করতে হবে।',
                              )
                            : L(
                                'Commercial purchase movements must be reversed via the originating Purchase Bill or Debit Note.',
                                'বাণিজ্যিক ক্রয় স্টক মুভমেন্ট অবশ্যই মূল ক্রয় বিল বা ডেবিট নোট থেকে রিভার্স করতে হবে।',
                              )
                      }
                    >
                      {origin === 'MANUFACTURING'
                        ? L('Reverse in Manufacturing', 'উৎপাদন থেকে রিভার্স')
                        : origin === 'SALES'
                          ? L('Reverse in Sales', 'বিক্রয় থেকে রিভার্স')
                          : L('Reverse in Purchases', 'ক্রয় থেকে রিভার্স')}
                    </span>
                  ) : canDispatch && movement.movementNo === 1 && !movement.reversalOfMovementId ? (
                    <button type="button" onClick={() => openReverseDialog(movement)} className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-[12px]">
                      <RotateCcw size={12} aria-hidden="true" /> {L('Reverse', 'রিভার্স')}
                    </button>
                  ) : null}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </DataTableContainer>

      <Dialog
        open={Boolean(reverseTarget)}
        onClose={() => (reversing ? undefined : setReverseTarget(null))}
        size="md"
        title={L('Reverse stock movement', 'স্টক মুভমেন্ট রিভার্স করুন')}
        description={
          reverseTarget
            ? L(
                `Reverse the stock entry for ${reverseTarget.itemSku} at ${reverseTarget.warehouseCode}? A new reversing movement and any linked accounting reversal will be posted, while keeping the original entry on record.`,
                `${reverseTarget.itemSku} — ${reverseTarget.warehouseCode}-এর স্টক এন্ট্রি রিভার্স করবেন? মূল এন্ট্রিটি রেকর্ডে রেখে একটি নতুন রিভার্সিং মুভমেন্ট ও সংশ্লিষ্ট রিভার্সাল জার্নাল পোস্ট হবে।`,
              )
            : undefined
        }
        footer={
          <>
            <button
              type="button"
              disabled={reversing}
              onClick={() => setReverseTarget(null)}
              className="ql-btn ql-btn-ghost min-h-10 text-[13px]"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="button"
              disabled={reversing || reverseReason.trim().length < 3 || (needsOverride && overrideReason.trim().length < 3)}
              onClick={() => void submitReverse()}
              className="ql-btn ql-btn-danger min-h-10 text-[13px]"
            >
              {reversing ? L('Reversing…', 'রিভার্স হচ্ছে…') : L('Confirm reversal', 'রিভার্স নিশ্চিত করুন')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          {reverseError ? <ErrorBanner message={reverseError} locale={locale} /> : null}
          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">{L('Reversal date', 'রিভার্সালের তারিখ')}</span>
            <input
              type="date"
              className={INPUT_CLASS}
              value={reverseDate}
              onChange={(event) => setReverseDate(event.target.value)}
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-ql-ink-muted">
              {L('Reversal reason (3–500 characters)', 'রিভার্সালের কারণ (৩–৫০০ অক্ষর)')}
            </span>
            <input
              className={INPUT_CLASS}
              value={reverseReason}
              maxLength={500}
              placeholder={L('State why this stock entry is being reversed', 'কেন এই স্টক এন্ট্রি রিভার্স করা হচ্ছে তা লিখুন')}
              onChange={(event) => setReverseReason(event.target.value)}
            />
          </label>
          {needsOverride ? (
            <label className="block rounded-ql-control border border-ql-warning/40 bg-ql-warning-soft p-3">
              <span className="mb-1 block font-semibold text-ql-ink">
                {L('Controller negative-stock override reason', 'নিয়ন্ত্রক নেতিবাচক স্টক ওভাররাইডের কারণ')}
              </span>
              <input
                className={INPUT_CLASS}
                value={overrideReason}
                maxLength={500}
                placeholder={L('Required to allow temporary negative stock', 'অস্থায়ী নেতিবাচক স্টক অনুমোদনের কারণ লিখুন')}
                onChange={(event) => setOverrideReason(event.target.value)}
              />
            </label>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
