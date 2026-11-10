import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Plus, RefreshCw, Scale, Trash2 } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { inventoryApi, type ReorderAlert, type StockBalance, type StockCountSession } from '../../inventory/api';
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
  const [submittingCount, setSubmittingCount] = useState(false);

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
      <section className="ql-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border pb-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} className={belowReorderCount > 0 ? 'text-amber-600' : 'text-ql-brand'} />
            <div>
              <h2 className="text-base font-bold text-ql-ink">
                {L('Reorder threshold alerts & stock health', 'রিঅর্ডার সীমা সতর্কতা ও স্টক স্বাস্থ্য')}
              </h2>
              <p className="text-xs text-ql-muted">
                {L(
                  'Monitor stock items against minimum reorder thresholds across all warehouses.',
                  'সকল গুদামে ন্যূনতম রিঅর্ডার সীমার বিপরীতে স্টক আইটেম পর্যবেক্ষণ করুন।',
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {belowReorderCount > 0 ? (
              <span className="ql-badge ql-badge-warning">
                {belowReorderCount} {L('below reorder level', 'রিঅর্ডার সীমার নিচে')}
              </span>
            ) : (
              <span className="ql-badge ql-badge-success">
                <CheckCircle2 size={12} className="mr-1 inline" />
                {L('All stock levels healthy', 'সকল স্টক পর্যাপ্ত')}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="ql-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-2.5 text-xs"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="ql-table w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ql-border text-[11px] uppercase tracking-wider text-ql-muted">
                <th className="py-2 pr-3">{L('SKU & Item', 'এসকেইউ ও আইটেম')}</th>
                <th className="py-2 px-3 text-right">{L('On-hand qty', 'মজুদ পরিমাণ')}</th>
                <th className="py-2 px-3 text-right">{L('Reorder threshold', 'রিঅর্ডার সীমা')}</th>
                <th className="py-2 px-3 text-right">{L('Shortfall', 'ঘাটতি')}</th>
                <th className="py-2 px-3 text-right">{L('Stock value (BDT)', 'স্টক মূল্য (টাকা)')}</th>
                <th className="py-2 pl-3 text-right">{L('Status / Action', 'অবস্থা / পদক্ষেপ')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ql-border">
              {alerts.map((alert) => {
                const isEditing = editingReorderItemId === alert.itemId;
                return (
                  <tr key={alert.itemId} className={alert.belowReorder ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono text-xs font-semibold text-ql-ink">{alert.sku}</div>
                      <div className="text-ql-muted">{alert.nameEn}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-ql-ink">
                      {alert.onHandQty} <span className="text-[11px] font-normal text-ql-muted">{alert.unit}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="text"
                          value={reorderDraft}
                          onChange={(e) => setReorderDraft(e.target.value)}
                          className="ql-input h-8 w-28 text-right font-mono text-xs"
                          aria-label={L('Reorder level quantity', 'রিঅর্ডার পরিমাণ')}
                        />
                      ) : (
                        <span>
                          {alert.reorderLevelQty}{' '}
                          <span className="text-[11px] text-ql-muted">{alert.unit}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {alert.belowReorder ? (
                        <span className="font-semibold text-amber-700 dark:text-amber-300">
                          -{alert.shortfallQty} {alert.unit}
                        </span>
                      ) : (
                        <span className="text-ql-muted">0.0000</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ql-ink">
                      ৳{alert.totalValueBdt}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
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
                                className="ql-btn-primary min-h-7 px-2.5 text-[11px]"
                              >
                                {L('Save', 'সংরক্ষণ')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingReorderItemId(null)}
                                className="ql-btn-secondary min-h-7 px-2 text-[11px]"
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
                              className="ql-btn-secondary min-h-7 px-2 text-[11px]"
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
                  <td colSpan={6} className="py-6 text-center text-ql-muted">
                    {L('No active stock items found.', 'কোনো সক্রিয় স্টক আইটেম পাওয়া যায়নি।')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {/* Physical Stock Count Reconciliation Worksheet */}
      <section className="ql-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border pb-3">
          <div className="flex items-center gap-2.5">
            <Scale size={18} className="text-ql-brand" />
            <div>
              <h2 className="text-base font-bold text-ql-ink">
                {L('Physical stock count & variance reconciliation', 'ভৌত স্টক গণনা ও পার্থক্য সমন্বয়')}
              </h2>
              <p className="text-xs text-ql-muted">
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
            className="ql-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-3 text-xs"
          >
            <ClipboardList size={14} />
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

          <div className="overflow-x-auto">
            <table className="ql-table w-full text-left text-xs">
              <thead>
                <tr className="border-b border-ql-border text-[11px] uppercase tracking-wider text-ql-muted">
                  <th className="py-2 pr-2">{L('Item', 'আইটেম')}</th>
                  <th className="py-2 px-2 text-right">{L('System book qty', 'সিস্টেম পরিমাণ')}</th>
                  <th className="py-2 px-2 text-right">{L('Physical counted qty', 'ভৌত গণনাকৃত পরিমাণ')}</th>
                  <th className="py-2 px-2 text-right">{L('Variance qty', 'পার্থক্য')}</th>
                  <th className="py-2 px-2 text-right">{L('Fallback unit cost (BDT)', 'একক মূল্য (যদি শূন্য স্টক)')}</th>
                  <th className="py-2 pl-2 text-right">{L('Remove', 'মুছুন')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ql-border">
                {lines.map((line, index) => {
                  const sys = systemQtyFor(line.itemId);
                  const sysNum = Number.parseFloat(sys.qty) || 0;
                  const countedNum = Number.parseFloat(line.countedQty) || 0;
                  const diffNum = countedNum - sysNum;
                  return (
                    <tr key={index}>
                      <td className="py-2 pr-2">
                        <select
                          required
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
                          className="ql-input h-9 w-full text-xs"
                        >
                          <option value="">{L('Select stock item…', 'স্টক আইটেম নির্বাচন করুন…')}</option>
                          {stockItems.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.sku} — {item.nameEn} ({item.unit})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-ql-muted">
                        {sys.qty}
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="text"
                          required
                          value={line.countedQty}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((entry, i) => (i === index ? { ...entry, countedQty: e.target.value } : entry)),
                            )
                          }
                          className="ql-input h-9 w-32 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold">
                        <span
                          className={
                            diffNum > 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : diffNum < 0
                                ? 'text-rose-700 dark:text-rose-300'
                                : 'text-ql-muted'
                          }
                        >
                          {diffNum > 0 ? '+' : ''}
                          {diffNum.toFixed(4)}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="text"
                          value={line.unitCostBdt}
                          placeholder={sys.weightedCostBdt}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((entry, i) => (i === index ? { ...entry, unitCostBdt: e.target.value } : entry)),
                            )
                          }
                          className="ql-input h-9 w-28 text-right font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 pl-2 text-right">
                        <button
                          type="button"
                          disabled={lines.length <= 1}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                          className="ql-btn-secondary inline-flex min-h-8 items-center px-2 text-xs disabled:opacity-40"
                          aria-label={L('Remove line', 'সারি মুছুন')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [...prev, { itemId: '', countedQty: '0.0000', unitCostBdt: '' }])
              }
              className="ql-btn-secondary inline-flex min-h-9 items-center gap-1.5 px-3 text-xs"
            >
              <Plus size={14} />
              {L('Add count line', 'সারি যোগ করুন')}
            </button>

            <button
              type="submit"
              disabled={!canDispatch || submittingCount}
              className="ql-btn-primary inline-flex min-h-10 items-center gap-2 px-4 text-xs font-semibold"
            >
              <Scale size={14} />
              {submittingCount
                ? L('Reconciling stock count…', 'সমন্বয় করা হচ্ছে…')
                : L('Post physical count & reconcile GL', 'ভৌত গণনা ও জিএল সমন্বয় পোস্ট করুন')}
            </button>
          </div>
        </form>
      </section>

      {/* Historical Stock Count Sessions */}
      <section className="ql-card space-y-3">
        <h3 className="text-sm font-bold text-ql-ink">
          {L('Posted stock count sessions', 'পোস্টকৃত ভৌত স্টক গণনা সেশন')}
        </h3>
        <div className="overflow-x-auto">
          <table className="ql-table w-full text-left text-xs">
            <thead>
              <tr className="border-b border-ql-border text-[11px] uppercase tracking-wider text-ql-muted">
                <th className="py-2 pr-3">{L('Count #', 'গণনা নং')}</th>
                <th className="py-2 px-3">{L('Date', 'তারিখ')}</th>
                <th className="py-2 px-3">{L('Warehouse', 'গুদাম')}</th>
                <th className="py-2 px-3 text-right">{L('Lines', 'আইটেম সংখ্যা')}</th>
                <th className="py-2 px-3 text-right">{L('Surplus (BDT)', 'উদ্বৃত্ত (টাকা)')}</th>
                <th className="py-2 px-3 text-right">{L('Shortage (BDT)', 'ঘাটতি (টাকা)')}</th>
                <th className="py-2 pl-3 text-right">{L('Net variance (BDT)', 'নিট পার্থক্য (টাকা)')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ql-border">
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-ql-ink">{s.countNumber}</td>
                  <td className="py-2.5 px-3 font-mono text-ql-muted">{s.countDate}</td>
                  <td className="py-2.5 px-3">
                    {s.warehouseCode} — {s.warehouseName}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.lines.length}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    +৳{s.totalSurplusBdt}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 dark:text-rose-300">
                    -৳{s.totalShortageBdt}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono tabular-nums font-semibold text-ql-ink">
                    ৳{s.netVarianceBdt}
                  </td>
                </tr>
              ))}
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ql-muted">
                    {L('No physical stock count sessions recorded yet.', 'এখনও কোনো ভৌত স্টক গণনা রেকর্ড করা হয়নি।')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
