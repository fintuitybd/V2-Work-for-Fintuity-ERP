import { useCallback, useEffect, useState } from 'react';
import { CircleAlert, RefreshCw, Scale } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { dateToday, PoishaText } from '../ledger/ledgerUi';
import { inventoryApi, type InventoryControlProof } from '../../inventory/api';
import { isNegativeQuantity } from './inventoryUi';

export function ControlProofPanel({ companyId, refreshKey }: { companyId: string; refreshKey: number }) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [asOf, setAsOf] = useState(dateToday());
  const [proof, setProof] = useState<InventoryControlProof | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await inventoryApi.controlProof(companyId, asOf);
      setProof(result.proof);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, asOf]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold text-ql-ink">{L('Inventory control proof', 'ইনভেন্টরি নিয়ন্ত্রণ প্রমাণ')}</h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Inventory stock values compared side-by-side with your inventory general ledger accounts. Any difference is surfaced clearly for review and is never hidden or forced to balance.',
              'স্টক মূল্যায়ন আপনার ইনভেন্টরি সাধারণ খতিয়ানের হিসাবগুলোর সাথে পাশাপাশি তুলনা করা হয়। কোনো পার্থক্য থাকলে তা স্পষ্টভাবে পর্যালোচনার জন্য দেখানো হয়, কখনও গোপন বা জোরপূর্বক সমন্বয় করা হয় না।',
            )}
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-[12px] font-semibold text-ql-ink-muted">
            {L('As of', 'তারিখ অনুযায়ী')}
            <input className={`${INPUT_CLASS} mt-1 w-auto`} type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} />
          </label>
          <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
      </div>

      {error ? <ErrorBanner message={error} /> : null}

      {loading && !proof ? (
        <div className="space-y-2" aria-busy="true">
          <div className="ql-skeleton h-12 w-full" />
          <div className="ql-skeleton h-32 w-full" />
        </div>
      ) : proof ? (
        <>
          {proof.differences.length === 0 ? (
            <Notice message={L('Stock valuation reconciles to the inventory GL for every account in scope.', 'সব হিসাবে স্টক মূল্যায়ন ইনভেন্টরি জিএলের সঙ্গে মিলেছে।')} tone="success" />
          ) : (
            <div role="alert" className="ql-alert ql-alert-warning">
              <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-ql-warning" />
              <p className="text-[13px] font-semibold">
                {L(`${proof.differences.length} inventory account(s) do not reconcile. Investigate the source journals; do not post a plug.`, `${proof.differences.length} ইনভেন্টরি হিসাব মেলেনি। উৎস জার্নাল তদন্ত করুন; সমন্বয় এন্ট্রি দিয়ে ঢেকে দেবেন না।`)}
              </p>
            </div>
          )}

          <DataTableContainer
            header={
              <div className="flex items-center gap-2">
                <Scale size={16} aria-hidden="true" className="text-ql-ink-muted" />
                <h3 className="text-[15px] font-semibold text-ql-ink">{L('Account-level proof', 'হিসাবভিত্তিক প্রমাণ')}</h3>
                <span className="ml-auto text-[12px] text-ql-ink-muted">{L('As of', 'তারিখ')} {proof.asOfDate}</span>
              </div>
            }
          >
            <table className="ql-table min-w-[920px]">
              <caption className="sr-only">{L('Account-level inventory control proof', 'হিসাবভিত্তিক ইনভেন্টরি নিয়ন্ত্রণ প্রমাণ')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Inventory account', 'ইনভেন্টরি হিসাব')}</th>
                  <th scope="col" className="text-right">{L('Stock value', 'স্টক মূল্য')}</th>
                  <th scope="col" className="text-right">{L('GL balance', 'জিএল ব্যালেন্স')}</th>
                  <th scope="col" className="text-right">{L('Difference', 'পার্থক্য')}</th>
                  <th scope="col" className="text-right">{L('Items', 'আইটেম')}</th>
                </tr>
              </thead>
              <tbody>
                {proof.accounts.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-[13px] text-ql-ink-muted">{L('No inventory accounts are configured.', 'কোনো ইনভেন্টরি হিসাব কনফিগার করা নেই।')}</td></tr>
                ) : proof.accounts.map((account) => {
                  const difference = BigInt(account.differencePoisha);
                  return (
                    <tr key={account.accountId} className={difference !== 0n ? 'bg-ql-warning-soft/50' : ''}>
                      <td>
                        <p className="font-mono text-[12px] text-ql-ink-muted">{account.accountCode}</p>
                        <p className="font-semibold text-ql-ink">{account.accountNameEn}</p>
                      </td>
                      <td className="ql-num text-right text-[13px]"><PoishaText value={account.stockValuePoisha} /></td>
                      <td className="ql-num text-right text-[13px]"><PoishaText value={account.glBalancePoisha} /></td>
                      <td className={`ql-num text-right text-[13px] font-semibold ${difference !== 0n ? 'text-ql-warning' : 'text-ql-success'}`}><PoishaText value={account.differencePoisha} /></td>
                      <td className="ql-num text-right text-[13px]">{account.itemCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DataTableContainer>

          <DataTableContainer
            header={<h3 className="text-[15px] font-semibold text-ql-ink">{L('Valuation by item and warehouse', 'আইটেম ও গুদামভিত্তিক মূল্যায়ন')}</h3>}
          >
            <table className="ql-table min-w-[760px]">
              <caption className="sr-only">{L('Valuation by item and warehouse', 'আইটেম ও গুদামভিত্তিক মূল্যায়ন')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Item', 'আইটেম')}</th>
                  <th scope="col">{L('Account', 'হিসাব')}</th>
                  <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
                  <th scope="col" className="text-right">{L('Value', 'মূল্য')}</th>
                  <th scope="col">{L('Warehouses', 'গুদাম')}</th>
                </tr>
              </thead>
              <tbody>
                {proof.items.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-[13px] text-ql-ink-muted">{L('No stock valuation in scope for this date.', 'এই তারিখে কোনো স্টক মূল্যায়ন নেই।')}</td></tr>
                ) : proof.items.map((item) => (
                  <tr key={item.itemId} className="align-top">
                    <td>
                      <p className="font-mono font-semibold text-ql-ink">{item.sku}</p>
                      <p className="text-[12px] text-ql-ink-muted">{item.nameEn}</p>
                    </td>
                    <td className="font-mono text-[12px] text-ql-ink-muted">{item.inventoryAccountCode}</td>
                    <td className={`ql-num text-right text-[13px] ${isNegativeQuantity(item.quantity) ? 'text-ql-danger' : ''}`}>{item.quantity} {item.unit}</td>
                    <td className="ql-num text-right text-[13px]"><PoishaText value={item.valuePoisha} /></td>
                    <td className="text-[12px] text-ql-ink-muted">{item.warehouses.map((warehouse) => `${warehouse.warehouseCode}: ${warehouse.quantity} / ${warehouse.valuePoisha}`).join(' · ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        </>
      ) : null}
    </div>
  );
}
