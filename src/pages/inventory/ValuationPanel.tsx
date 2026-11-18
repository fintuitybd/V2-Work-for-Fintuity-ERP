import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS } from '../setup/setupUi';
import { PoishaText } from '../ledger/ledgerUi';
import { inventoryApi, type StockBalance } from '../../inventory/api';
import { isNegativeQuantity, type InventoryRefs } from './inventoryUi';

export function ValuationPanel({ companyId, refs, refreshKey }: { companyId: string; refs: InventoryRefs; refreshKey: number }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [includeZero, setIncludeZero] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<StockBalance[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pageSize = 50;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await inventoryApi.balances(companyId, {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(warehouseId ? { warehouseId } : {}),
        includeZero,
        page,
        pageSize,
      });
      setRows(result.balances);
      setTotal(result.total);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, search, warehouseId, includeZero, page]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const totalValue = useMemo(() => rows.reduce((sum, row) => sum + BigInt(row.valuePoisha), 0n), [rows]);
  const negative = rows.filter((row) => isNegativeQuantity(row.quantity));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold text-ql-ink">{L('Stock valuation', 'স্টক মূল্যায়ন')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L('Weighted-average inventory value by item and warehouse calculated across posted movements. Any negative balance reflects a controller-approved exception.', 'পোস্টকৃত মুভমেন্ট থেকে আইটেম ও গুদামভিত্তিক ভারিত গড় স্টক মূল্য। কোনো নেতিবাচক পরিমাণ থাকলে তা নিয়ন্ত্রক-অনুমোদিত ব্যতিক্রম নির্দেশ করে।')}
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
          <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
        </button>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      <div className="grid gap-3.5 sm:grid-cols-3">
        <div className="ql-apple-card ql-card-pad">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Rows on page', 'পৃষ্ঠার সারি')}</p>
          <p className="ql-num mt-1.5 text-[22px] font-semibold text-ql-ink">{rows.length}</p>
        </div>
        <div className="ql-apple-card ql-card-pad">
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Value on page', 'পৃষ্ঠার মূল্য')}</p>
          <p className="ql-num mt-1.5 text-[22px] font-semibold text-ql-ink"><PoishaText value={totalValue.toString()} /></p>
        </div>
        <div className={`ql-apple-card ql-card-pad ${negative.length > 0 ? 'border-ql-warning/40 bg-ql-warning-soft' : ''}`}>
          <p className="text-[12px] font-medium text-ql-ink-muted">{L('Negative balances', 'নেতিবাচক ব্যালেন্স')}</p>
          <p className="ql-num mt-1.5 text-[22px] font-semibold text-ql-ink">{negative.length}</p>
        </div>
      </div>

      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[220px] flex-1">
              <span className="sr-only">{L('Search item or warehouse', 'আইটেম বা গুদাম খুঁজুন')}</span>
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted" />
              <input className={`${INPUT_CLASS} pl-9`} placeholder={L('Search item or warehouse', 'আইটেম বা গুদাম খুঁজুন')} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
            </label>
            <select aria-label={L('Filter by warehouse', 'গুদাম অনুযায়ী ফিল্টার')} className={`${INPUT_CLASS} w-auto`} value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); setPage(1); }}>
              <option value="">{L('All warehouses', 'সব গুদাম')}</option>
              {refs.warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>)}
            </select>
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={includeZero} onChange={(event) => { setIncludeZero(event.target.checked); setPage(1); }} />
              {L('Include zero balances', 'শূন্য ব্যালেন্স সহ')}
            </label>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
            <span>{L(`${total} balances`, `${total} ব্যালেন্স`)}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px] disabled:opacity-40">{L('Previous', 'পূর্ববর্তী')}</button>
              <span className="ql-num">{page} / {Math.max(1, Math.ceil(total / pageSize))}</span>
              <button type="button" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage((value) => value + 1)} className="ql-btn ql-btn-ghost min-h-9 px-2.5 text-[12px] disabled:opacity-40">{L('Next', 'পরবর্তী')}</button>
            </div>
          </div>
        }
      >
        <table className="ql-table min-w-[900px]">
          <caption className="sr-only">{L('Stock valuation balances', 'স্টক মূল্যায়ন ব্যালেন্স')}</caption>
          <thead>
            <tr>
              <th scope="col">{L('Item', 'আইটেম')}</th>
              <th scope="col">{L('Warehouse', 'গুদাম')}</th>
              <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
              <th scope="col" className="text-right">{L('Weighted unit cost', 'ভারিত একক ব্যয়')}</th>
              <th scope="col" className="text-right">{L('Value', 'মূল্য')}</th>
              <th scope="col">{L('Updated', 'হালনাগাদ')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-4">
                  <div className="space-y-2" aria-busy="true">
                    <div className="ql-skeleton h-8 w-full" />
                    <div className="ql-skeleton h-8 w-full" />
                    <div className="ql-skeleton h-8 w-full" />
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="py-8 text-center text-[13px] text-ql-ink-muted">{L('No stock balances.', 'কোনো স্টক ব্যালেন্স নেই।')}</td></tr>
            ) : rows.map((row) => (
              <tr key={`${row.itemId}-${row.warehouseId}`}>
                <td>
                  <p className="ql-num font-semibold text-ql-ink">{row.itemSku}</p>
                  <p className="text-[12px] text-ql-ink-muted">{row.itemName}</p>
                </td>
                <td className="text-ql-ink">{row.warehouseCode} · {row.warehouseName}</td>
                <td className={`ql-num text-right text-[13px] ${isNegativeQuantity(row.quantity) ? 'text-ql-danger' : ''}`}>{row.quantity} {row.unit}</td>
                <td className="ql-num text-right text-[13px]">{row.weightedUnitCostBdt}</td>
                <td className="ql-num text-right text-[13px]"><PoishaText value={row.valuePoisha} /></td>
                <td className="text-[12px] text-ql-ink-muted">{new Date(row.updatedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
    </div>
  );
}
