import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, RefreshCw, Scale } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { inventoryApi, type ReorderAlert, type StockBalance, type StockCountSession } from '../../inventory/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import type { InventoryRefs } from './inventoryUi';

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

interface CountDraftLine {
  itemId: string;
  countedQty: string;
  unitCostBdt: string;
}

export function StockCountPanel({
  companyId,
  refs,
  canDispatch,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  refs: InventoryRefs;
  canDispatch: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const [alerts, setAlerts] = useState<ReorderAlert[]>([]);
  const [sessions, setSessions] = useState<StockCountSession[]>([]);
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Reorder editing state
  const [editingReorderItemId, setEditingReorderItemId] = useState<string | null>(null);
  const [reorderDraft, setReorderDraft] = useState('');
  const [savingReorder, setSavingReorder] = useState(false);

  // Physical stock count worksheet state
  const activeWarehouses = useMemo(
    () => refs.warehouses.filter((w) => w.status === 'ACTIVE'),
    [refs.warehouses],
  );
  const stockItems = useMemo(
    () => refs.items.filter((i) => i.isStockItem && i.status === 'ACTIVE'),
    [refs.items],
  );
  const postableAccounts = useMemo(
    () => refs.accounts.filter((a) => a.isActive),
    [refs.accounts],
  );

  const [countDate, setCountDate] = useState(todayIso);
  const [warehouseId, setWarehouseId] = useState('');
  const [varianceAccountId, setVarianceAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<CountDraftLine[]>([{ itemId: '', countedQty: '0.0000', unitCostBdt: '' }]);
  const [varianceOnly, setVarianceOnly] = useState(false);
  const [submittingCount, setSubmittingCount] = useState(false);

  const countNav = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: () => setLines((prev) => [...prev, { itemId: '', countedQty: '0.0000', unitCostBdt: '' }]),
  });

  useEffect(() => {
    if (!warehouseId && activeWarehouses[0]) {
      setWarehouseId(activeWarehouses[0].id);
    }
  }, [warehouseId, activeWarehouses]);

  useEffect(() => {
    if (!varianceAccountId && postableAccounts.length > 0) {
      const def =
        postableAccounts.find((a) => a.code === '5100' || a.code === '5110') ?? postableAccounts[0];
      if (def) setVarianceAccountId(def.id);
    }
  }, [varianceAccountId, postableAccounts]);

  const loadData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [alertsRes, sessionsRes, balancesRes] = await Promise.all([
        inventoryApi.reorderAlerts(companyId),
        inventoryApi.stockCounts(companyId),
        inventoryApi.balances(companyId, { includeZero: true, pageSize: 200 }),
      ]);
      setAlerts(alertsRes.alerts);
      setSessions(sessionsRes.sessions);
      setBalances(balancesRes.balances);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const systemQtyFor = useCallback(
    (itemId: string): { qty: string; weightedCostBdt: string } => {
      if (!warehouseId || !itemId) return { qty: '0.0000', weightedCostBdt: '0.00' };
      const match = balances.find((b) => b.warehouseId === warehouseId && b.itemId === itemId);
      return {
        qty: match?.quantity ?? '0.0000',
        weightedCostBdt: match?.weightedUnitCostBdt ?? '0.00',
      };
    },
    [balances, warehouseId],
  );

  const handleSaveReorder = async (itemId: string) => {
    setSavingReorder(true);
    setError(null);
    setNotice(null);
    try {
      await inventoryApi.updateReorderLevel(companyId, itemId, reorderDraft);
      setEditingReorderItemId(null);
      setNotice(L('Reorder threshold updated.', 'রিঅর্ডার সীমা আপডেট হয়েছে।'));
      await loadData();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSavingReorder(false);
    }
  };

  const handlePopulateAllWarehouseItems = () => {
    if (stockItems.length === 0) return;
    setLines(
      stockItems.map((item) => {
        const sys = systemQtyFor(item.id);
        return {
          itemId: item.id,
          countedQty: sys.qty,
          unitCostBdt: '',
        };
      }),
    );
  };

  const handleSubmitCount = async (event: FormEvent) => {
    event.preventDefault();
    if (!canDispatch) return;
    const validLines = lines.filter((l) => l.itemId && l.countedQty.trim() !== '');
    if (validLines.length === 0) {
      setError(L('Select at least one stock item to reconcile.', 'সমন্বয়ের জন্য অন্তত একটি স্টক আইটেম নির্বাচন করুন।'));
      return;
    }
    setSubmittingCount(true);
    setError(null);
    setNotice(null);
    try {
      const idempotencyKey = `cnt:${companyId}:${warehouseId}:${countDate}:${Date.now()}`;
      const res = await inventoryApi.createStockCount(
        companyId,
        {
          countDate,
          warehouseId,
          varianceAccountId: varianceAccountId || null,
          notes: notes.trim() || null,
          lines: validLines.map((l) => ({
            itemId: l.itemId,
            countedQty: l.countedQty,
            unitCostBdt: l.unitCostBdt.trim() || null,
          })),
        },
        idempotencyKey,
      );
      setNotice(
        L(
          `Physical stock count ${res.session.countNumber} reconciled and posted to GL.`,
          `ভৌত স্টক গণনা ${res.session.countNumber} সমন্বয় ও জিএল-এ পোস্ট হয়েছে।`,
        ),
      );
      setNotes('');
      await loadData();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmittingCount(false);
    }
  };

  const belowReorderCount = useMemo(() => alerts.filter((a) => a.belowReorder).length, [alerts]);

  return (
    <div className="space-y-6">
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {/* Reorder Level Alerts Card */}
      <section className="ql-apple-card ql-card-pad space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border pb-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} aria-hidden="true" className={belowReorderCount > 0 ? 'text-ql-warning' : 'text-ql-brand'} />
            <div>
              <h2 className="text-base font-bold text-ql-ink">
                {L('Reorder threshold alerts & stock health', 'রিঅর্ডার সীমা সতর্কতা ও স্টক স্বাস্থ্য')}
              </h2>
              <p className="text-xs text-ql-ink-muted">
                {L(
                  'Monitor stock items against minimum reorder thresholds across all warehouses.',
                  'সকল গুদামে ন্যূনতম রিঅর্ডার সীমার বিপরীতে স্টক আইটেম পর্যবেক্ষণ করুন।',
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {belowReorderCount > 0 ? (
              <span className="ql-badge ql-badge-warning ql-num">
                {belowReorderCount} {L('below reorder level', 'রিঅর্ডার সীমার নিচে')}
              </span>
            ) : (
              <span className="ql-badge ql-badge-success">
                <CheckCircle2 size={12} aria-hidden="true" className="mr-1 inline" />
                {L('All stock levels healthy', 'সকল স্টক পর্যাপ্ত')}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="ql-btn ql-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-2.5 text-xs"
            >
              <RefreshCw size={13} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
              {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        </div>

        <DataTableContainer>
          <table className="ql-table w-full text-left text-xs">
            <caption className="sr-only">
              {L('Reorder threshold alerts by stock item', 'স্টক আইটেম অনুযায়ী রিঅর্ডার সীমা সতর্কতা')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{L('SKU & Item', 'এসকেইউ ও আইটেম')}</th>
                <th scope="col" className="text-right">{L('On-hand qty', 'মজুদ পরিমাণ')}</th>
                <th scope="col" className="text-right">{L('Reorder threshold', 'রিঅর্ডার সীমা')}</th>
                <th scope="col" className="text-right">{L('Shortfall', 'ঘাটতি')}</th>
                <th scope="col" className="text-right">{L('Stock value (BDT)', 'স্টক মূল্য (টাকা)')}</th>
                <th scope="col" className="text-right">{L('Status / Action', 'অবস্থা / পদক্ষেপ')}</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => {
                const isEditing = editingReorderItemId === alert.itemId;
                return (
                  <tr key={alert.itemId} className={alert.belowReorder ? 'bg-ql-warning-soft/50' : ''}>
                    <td>
                      <div className="ql-num text-xs font-semibold text-ql-ink">{alert.sku}</div>
                      <div className="text-ql-ink-muted">{alert.nameEn}</div>
                    </td>
                    <td className="text-right ql-num font-semibold text-ql-ink">
                      {alert.onHandQty} <span className="text-xs font-normal text-ql-ink-muted">{alert.unit}</span>
                    </td>
                    <td className="text-right ql-num">
                      {isEditing ? (
                        <input
                          type="text"
                          value={reorderDraft}
                          onChange={(e) => setReorderDraft(e.target.value)}
                          className="ql-input ql-num h-9 w-28 text-right text-xs"
                          aria-label={L('Reorder level quantity', 'রিঅর্ডার পরিমাণ')}
                        />
                      ) : (
                        <span>
                          {alert.reorderLevelQty}{' '}
                          <span className="text-xs text-ql-ink-muted">{alert.unit}</span>
                        </span>
                      )}
                    </td>
                    <td className="text-right ql-num">
                      {alert.belowReorder ? (
                        <span className="font-semibold text-ql-warning">
                          -{alert.shortfallQty} {alert.unit}
                        </span>
                      ) : (
                        <span className="text-ql-ink-muted">0.0000</span>
                      )}
                    </td>
                    <td className="text-right ql-num text-ql-ink">
                      ৳{alert.totalValueBdt}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-2">
                        {alert.belowReorder ? (
                          <span className="ql-badge ql-badge-warning">{L('Reorder', 'রিঅর্ডার')}</span>
                        ) : (
                          <span className="ql-badge ql-badge-neutral">{L('OK', 'ঠিক আছে')}</span>
                        )}
                        {canDispatch ? (
                          isEditing ? (
                            <>
                              <button
                                type="button"
                                disabled={savingReorder}
                                onClick={() => void handleSaveReorder(alert.itemId)}
                                className="ql-btn ql-btn-primary min-h-9 px-3 text-xs"
                              >
                                {L('Save', 'সংরক্ষণ')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingReorderItemId(null)}
                                className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-xs"
                              >
                                {L('Cancel', 'বাতিল')}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingReorderItemId(alert.itemId);
                                setReorderDraft(alert.reorderLevelQty);
                              }}
                              className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-xs"
                            >
                              {L('Set threshold', 'সীমা নির্ধারণ')}
                            </button>
                          )
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {alerts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-ql-ink-muted">
                    {L('No active stock items found.', 'কোনো সক্রিয় স্টক আইটেম পাওয়া যায়নি।')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </DataTableContainer>
      </section>

      {/* Physical Stock Count Reconciliation Worksheet */}
      <section className="ql-apple-card ql-card-pad space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border pb-3">
          <div className="flex items-center gap-2.5">
            <Scale size={18} aria-hidden="true" className="text-ql-brand" />
            <div>
              <h2 className="text-base font-bold text-ql-ink">
                {L('Physical stock count & variance reconciliation', 'ভৌত স্টক গণনা ও পার্থক্য সমন্বয়')}
              </h2>
              <p className="text-xs text-ql-ink-muted">
                {L(
                  'Enter physical count quantities to automatically compute system variance, adjust stock balances, and post balanced GL entries.',
                  'ভৌত গণনার পরিমাণ লিখুন; সিস্টেম স্বয়ংক্রিয়ভাবে পার্থক্য নির্ণয় করে স্টক ব্যালেন্স ও জিএল সমন্বয় পোস্ট করবে।',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handlePopulateAllWarehouseItems}
            className="ql-btn ql-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-3 text-xs"
          >
            <ClipboardList size={14} aria-hidden="true" />
            {L('Load all stock items', 'সকল স্টক আইটেম লোড করুন')}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmitCount(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Count date', 'গণনার তারিখ')}
              <input
                type="date"
                required
                value={countDate}
                onChange={(e) => setCountDate(e.target.value)}
                className="ql-input mt-1 w-full"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Warehouse', 'গুদাম')}
              <select
                required
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="ql-input mt-1 w-full"
              >
                <option value="">{L('Select warehouse…', 'গুদাম নির্বাচন করুন…')}</option>
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Variance / shrinkage GL account', 'পার্থক্য / ঘাটতি জিএল হিসাব')}
              <select
                value={varianceAccountId}
                onChange={(e) => setVarianceAccountId(e.target.value)}
                className="ql-input mt-1 w-full"
              >
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.nameEn}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Count reference / notes', 'গণনা রেফারেন্স / নোট')}
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={L('e.g. Monthly cycle count Q4', 'যেমন: মাসিক স্টক গণনা')}
                className="ql-input mt-1 w-full"
              />
            </label>
          </div>

          <SpreadsheetGrid
            locale={locale}
            containerRef={countNav.containerRef}
            onAddRow={() =>
              setLines((prev) => [...prev, { itemId: '', countedQty: '0.0000', unitCostBdt: '' }])
            }
            addRowLabel={L('Add count line', 'সারি যোগ করুন')}
            onAddMultipleRows={(count) =>
              setLines((prev) => [
                ...prev,
                ...Array.from({ length: count }, () => ({ itemId: '', countedQty: '0.0000', unitCostBdt: '' })),
              ])
            }
            pasteHint={L('Use Arrow Up/Down or Enter to advance down Counted Qty rows', 'গণনাকৃত পরিমাণে যেতে Arrow Up/Down বা Enter ব্যবহার করুন')}
            toolbarLeft={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) =>
                      prev.map((l) => {
                        if (!l.itemId) return l;
                        return { ...l, countedQty: systemQtyFor(l.itemId).qty };
                      }),
                    )
                  }
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                >
                  {L('Fill All = System Qty', 'সিস্টেম পরিমাণ অনুযায়ী পূর্ণ')}
                </button>
                <label className="flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ql-ink-muted">
                  <input
                    type="checkbox"
                    checked={varianceOnly}
                    onChange={(e) => setVarianceOnly(e.target.checked)}
                  />
                  {L('Variance rows only', 'শুধু পার্থক্যযুক্ত সারি')}
                </label>
              </div>
            }
          >
            <table className="ql-sheet w-full text-left text-[13px]">
              <caption className="sr-only">
                {L('Physical stock count reconciliation lines', 'ভৌত স্টক গণনা সমন্বয় সারি')}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-9 text-center">#</th>
                  <th scope="col">{L('Item', 'আইটেম')}</th>
                  <th scope="col" className="w-32 text-right">{L('System book qty', 'সিস্টেম পরিমাণ')}</th>
                  <th scope="col" className="w-36 text-right">{L('Physical counted qty', 'ভৌত গণনাকৃত পরিমাণ')}</th>
                  <th scope="col" className="w-32 text-right">{L('Variance qty', 'পার্থক্য')}</th>
                  <th scope="col" className="w-36 text-right">{L('Fallback unit cost (BDT)', 'একক মূল্য')}</th>
                  <th scope="col" className="w-10 text-center" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const sys = systemQtyFor(line.itemId);
                  const sysNum = Number.parseFloat(sys.qty) || 0;
                  const countedNum = Number.parseFloat(line.countedQty) || 0;
                  const diffNum = countedNum - sysNum;
                  if (varianceOnly && Math.abs(diffNum) < 0.0001) return null;
                  return (
                    <tr key={index}>
                      <td className="ql-sheet-rownum">{index + 1}</td>
                      <td>
                        <select
                          required
                          aria-label={L(`Stock item row ${index + 1}`, `স্টক আইটেম সারি ${index + 1}`)}
                          value={line.itemId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            const nextSys = systemQtyFor(nextId);
                            setLines((prev) =>
                              prev.map((entry, i) =>
                                i === index ? { ...entry, itemId: nextId, countedQty: nextSys.qty } : entry,
                              ),
                            );
                          }}
                          data-sheet-row={index}
                          data-sheet-col="item"
                          onKeyDown={(e) => countNav.handleCellKeyDown(index, 'item', e)}
                          className="ql-sheet-select"
                        >
                          <option value="">{L('Select stock item…', 'স্টক আইটেম নির্বাচন করুন…')}</option>
                          {stockItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.sku} — {item.nameEn} ({item.unit})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right text-ql-ink-muted">
                        {sys.qty}
                      </td>
                      <td>
                        <input
                          type="text"
                          required
                          aria-label={L(`Physical counted quantity row ${index + 1}`, `ভৌত গণনাকৃত পরিমাণ সারি ${index + 1}`)}
                          value={line.countedQty}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((entry, i) => (i === index ? { ...entry, countedQty: normalizeNumericPaste(e.target.value) } : entry)),
                            )
                          }
                          data-sheet-row={index}
                          data-sheet-col="countedQty"
                          onKeyDown={(e) => countNav.handleCellKeyDown(index, 'countedQty', e)}
                          className="ql-sheet-input ql-num text-right"
                        />
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right font-semibold">
                        <span
                          className={
                            diffNum > 0
                              ? 'text-ql-success'
                              : diffNum < 0
                                ? 'text-ql-danger'
                                : 'text-ql-ink-muted'
                          }
                        >
                          {diffNum > 0 ? '+' : ''}
                          {diffNum.toFixed(4)}
                        </span>
                      </td>
                      <td>
                        <input
                          type="text"
                          aria-label={L(`Fallback unit cost row ${index + 1}`, `একক মূল্য সারি ${index + 1}`)}
                          value={line.unitCostBdt}
                          placeholder={sys.weightedCostBdt}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((entry, i) => (i === index ? { ...entry, unitCostBdt: normalizeNumericPaste(e.target.value) } : entry)),
                            )
                          }
                          data-sheet-row={index}
                          data-sheet-col="unitCost"
                          onKeyDown={(e) => countNav.handleCellKeyDown(index, 'unitCost', e)}
                          className="ql-sheet-input ql-num text-right"
                        />
                      </td>
                      <td className="text-center">
                        <SheetRemoveButton
                          disabled={lines.length <= 1}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                          label={L('Remove line', 'সারি মুছুন')}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SpreadsheetGrid>

          <div className="flex flex-wrap items-center justify-end gap-3">

            <button
              type="submit"
              disabled={!canDispatch || submittingCount}
              className="ql-btn ql-btn-primary inline-flex min-h-10 items-center gap-2 px-4 text-xs font-semibold"
            >
              <Scale size={14} aria-hidden="true" />
              {submittingCount
                ? L('Reconciling stock count…', 'সমন্বয় করা হচ্ছে…')
                : L('Post physical count & reconcile GL', 'ভৌত গণনা ও জিএল সমন্বয় পোস্ট করুন')}
            </button>
          </div>
        </form>
      </section>

      {/* Historical Stock Count Sessions */}
      <section className="ql-apple-card ql-card-pad space-y-3">
        <h3 className="text-sm font-bold text-ql-ink">
          {L('Posted stock count sessions', 'পোস্টকৃত ভৌত স্টক গণনা সেশন')}
        </h3>
        <DataTableContainer>
          <table className="ql-table w-full text-left text-xs">
            <caption className="sr-only">
              {L('Posted physical stock count sessions', 'পোস্টকৃত ভৌত স্টক গণনা সেশন তালিকা')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{L('Count #', 'গণনা নং')}</th>
                <th scope="col">{L('Date', 'তারিখ')}</th>
                <th scope="col">{L('Warehouse', 'গুদাম')}</th>
                <th scope="col" className="text-right">{L('Lines', 'আইটেম সংখ্যা')}</th>
                <th scope="col" className="text-right">{L('Surplus (BDT)', 'উদ্বৃত্ত (টাকা)')}</th>
                <th scope="col" className="text-right">{L('Shortage (BDT)', 'ঘাটতি (টাকা)')}</th>
                <th scope="col" className="text-right">{L('Net variance (BDT)', 'নিট পার্থক্য (টাকা)')}</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="ql-num font-semibold text-ql-ink">{s.countNumber}</td>
                  <td className="ql-num text-ql-ink-muted">{s.countDate}</td>
                  <td>
                    {s.warehouseCode} — {s.warehouseName}
                  </td>
                  <td className="text-right ql-num">{s.lines.length}</td>
                  <td className="text-right ql-num text-ql-success">
                    +৳{s.totalSurplusBdt}
                  </td>
                  <td className="text-right ql-num text-ql-danger">
                    -৳{s.totalShortageBdt}
                  </td>
                  <td className="text-right ql-num font-semibold text-ql-ink">
                    ৳{s.netVarianceBdt}
                  </td>
                </tr>
              ))}
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ql-ink-muted">
                    {L('No physical stock count sessions recorded yet.', 'এখনও কোনো ভৌত স্টক গণনা রেকর্ড করা হয়নি।')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </DataTableContainer>
      </section>
    </div>
  );
}
