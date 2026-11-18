import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Factory,
  History,
  PackageSearch,
  Scale,
  Warehouse,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { setupApi } from '../../setup/api';
import { masterApi } from '../../masters/api';
import { inventoryApi, type ReorderAlert, type StockBalance } from '../../inventory/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { RouteLoading } from '../../shell/RouteStates';
import { MovementFormPanel } from './MovementFormPanel';
import { StockLedgerPanel } from './StockLedgerPanel';
import { ValuationPanel } from './ValuationPanel';
import { ControlProofPanel } from './ControlProofPanel';
import { StockCountPanel } from './StockCountPanel';
import type { InventoryRefs } from './inventoryUi';

const Mushak43Page = lazy(() =>
  import('./Mushak43Page').then((m) => ({ default: m.Mushak43Page }))
);

type TabKey = 'LEDGER' | 'VALUATION' | 'STOCK_COUNT' | 'PROOF' | 'RECORD' | 'MUSHAK43';

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof History }> = [
  { key: 'LEDGER', en: 'Stock ledger', bn: 'স্টক লেজার', icon: History },
  { key: 'VALUATION', en: 'Valuation', bn: 'মূল্যায়ন', icon: PackageSearch },
  { key: 'STOCK_COUNT', en: 'Stock count & reorder', bn: 'ভৌত গণনা ও রিঅর্ডার', icon: Scale },
  { key: 'MUSHAK43', en: 'Mushak 4.3 & BOM', bn: 'মূসক ৪.৩ ও বিওএম', icon: Factory },
  { key: 'PROOF', en: 'Control proof', bn: 'নিয়ন্ত্রণ প্রমাণ', icon: ClipboardCheck },
  { key: 'RECORD', en: 'Record movement', bn: 'মুভমেন্ট রেকর্ড', icon: Warehouse },
];

export default function InventoryPage() {
  const { locale, experienceMode, money } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canDispatch = auth.hasCompanyPermission('DISPATCH_OR_RECEIVE_STOCK');
  const canOverride = auth.hasCompanyPermission('OVERRIDE_NEGATIVE_STOCK');
  const canViewProof = auth.hasCompanyPermission('VIEW_REPORTS');

  const [tab, setTab] = useState<TabKey>('LEDGER');
  const [refs, setRefs] = useState<InventoryRefs>({ accounts: [], items: [], warehouses: [] });
  const [balances, setBalances] = useState<StockBalance[]>([]);
  const [balanceTotalCount, setBalanceTotalCount] = useState<number>(0);
  const [alerts, setAlerts] = useState<ReorderAlert[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    setLoadingRefs(true);
    setError(null);
    try {
      const [accounts, items, warehouses, balancesRes, alertsRes] = await Promise.all([
        setupApi.accounts(companyId),
        masterApi.items(companyId, { includeInactive: true, pageSize: 100 }),
        masterApi.warehouses(companyId, { includeInactive: true }),
        inventoryApi.balances(companyId, { page: 1, pageSize: 500 }).catch(() => ({
          balances: [] as StockBalance[],
          total: 0,
          page: 1,
          pageSize: 500,
        })),
        inventoryApi.reorderAlerts(companyId).catch(() => ({ alerts: [] as ReorderAlert[] })),
      ]);
      setRefs({
        accounts: accounts.accounts,
        items: items.items,
        warehouses: warehouses.warehouses,
      });
      setBalances(balancesRes.balances);
      setBalanceTotalCount(balancesRes.total);
      setAlerts(alertsRes.alerts);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoadingRefs(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const onChanged = useCallback(() => {
    setRefreshKey((value) => value + 1);
    void loadRefs();
  }, [loadRefs]);

  const kpis = useMemo(() => {
    const activeItems = refs.items.filter((i) => i.status === 'ACTIVE').length;
    const activeWarehouses = refs.warehouses.filter((w) => w.status === 'ACTIVE').length;
    let totalValuePoisha = 0n;
    let negativeCount = 0;
    for (const b of balances) {
      totalValuePoisha += BigInt(b.valuePoisha || '0');
      if (b.quantity.trim().startsWith('-')) negativeCount += 1;
    }
    const belowReorderCount = alerts.filter((a) => a.belowReorder).length;
    return {
      activeItems,
      totalItems: refs.items.length,
      activeWarehouses,
      totalWarehouses: refs.warehouses.length,
      totalValuePoisha,
      negativeCount,
      belowReorderCount,
    };
  }, [refs.items, refs.warehouses, balances, alerts]);

  if (!company) {
    return <Notice message={L('Select an active company to use inventory.', 'ইনভেন্টরি ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।')} tone="warning" />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('Stock, valuation and GL proof', 'স্টক, মূল্যায়ন ও জিএল প্রমাণ')}
        description={L(
          'Every stock receipt, dispatch, and manufacturing batch stays paired with its accounting journal so quantities and ledger balances always agree. Stock levels stay protected against accidental negative balances unless an authorized controller logs an exception.',
          'প্রতিটি স্টক গ্রহণ, প্রেরণ এবং উৎপাদন ব্যাচ হিসাবরক্ষণ জার্নালের সাথে যুক্ত থাকে যাতে পরিমাণ ও খতিয়ানের ব্যালেন্স সবসময় মিলে যায়। অনুমোদিত নিয়ন্ত্রক কারণসহ ব্যতিক্রম অনুমোদন না করা পর্যন্ত স্টক নেতিবাচক হওয়া থেকে সুরক্ষিত থাকে।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company.legalName}</span>
            <span className="ql-badge ql-badge-neutral">{L('Precision', 'নির্ভুলতা')}: 4 dp</span>
          </>
        }
      />

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Active SKUs', 'সক্রিয় পণ্য (SKU)')}</p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-ink">{kpis.activeItems}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <PackageSearch size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L(`${kpis.totalItems} catalog items tracked`, `মোট ${kpis.totalItems}টি আইটেম নিবন্ধিত`)}
          </p>
        </article>

        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('On-hand stock value', 'মজুদ স্টক মূল্য')}</p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-accent">{money(kpis.totalValuePoisha)}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <Scale size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {balanceTotalCount > balances.length
              ? L(`Weighted valuation (first ${balances.length} rows)`, `ভারিত মূল্যায়ন (প্রথম ${balances.length} সারি)`)
              : L(`${balances.length} active balance slot(s)`, `${balances.length}টি সক্রিয় ব্যালেন্স অবস্থান`)}
          </p>
        </article>

        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Warehouses', 'গুদামসমূহ')}</p>
              <p className="ql-num mt-1.5 text-[22px] font-semibold tracking-tight text-ql-ink">{kpis.activeWarehouses}</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <Warehouse size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {kpis.negativeCount > 0
              ? L(`${kpis.negativeCount} negative exception(s) logged`, `${kpis.negativeCount}টি নেতিবাচক ব্যতিক্রম লগকৃত`)
              : L('No negative balances detected', 'কোনো নেতিবাচক স্টক নেই')}
          </p>
        </article>

        <article className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-ql-ink-muted">{L('Reorder alerts', 'রিঅর্ডার সতর্কতা')}</p>
              <p className={`ql-num mt-1.5 text-[22px] font-semibold tracking-tight ${kpis.belowReorderCount > 0 ? 'text-ql-warning' : 'text-ql-success'}`}>
                {kpis.belowReorderCount}
              </p>
            </div>
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control ${
                kpis.belowReorderCount > 0 ? 'bg-ql-warning-soft text-ql-warning' : 'bg-ql-accent-soft text-ql-accent'
              }`}
              aria-hidden="true"
            >
              <AlertTriangle size={17} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {kpis.belowReorderCount > 0
              ? L('Items below minimum threshold', 'ন্যূনতম সীমার নিচে থাকা আইটেম')
              : L('All SKUs above reorder floor', 'সকল পণ্য পর্যাপ্ত স্তরে আছে')}
          </p>
        </article>
      </div>

      {tab !== 'MUSHAK43' ? (
        <div className="ql-apple-card ql-card-pad flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-[260px] flex-1 items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-ql-control bg-ql-accent-soft text-ql-accent">
              <Factory size={18} aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14px] font-bold text-ql-ink">
                  {experienceMode === 'guided'
                    ? L('Manufacturing recipe & Mushak 4.3 readiness', 'উৎপাদন রেসিপি ও মূসক ৪.৩ প্রস্তুতি')
                    : experienceMode === 'cfo'
                      ? L('Unit economics, wastage drag & NBR 7.5% corridor', 'একক অর্থনীতি, অপচয় ও এনবিআর ৭.৫% সীমা')
                      : L('Rule 21 Input-Output Coefficients & Sec 46(3) VAT check', 'বিধি ২১ ইনপুট-আউটপুট সহগ ও ধারা ৪৬(৩) ভ্যাট যাচাই')}
                </p>
                <span className="ql-badge ql-badge-brand">
                  {L('Mushak 4.3 · NBR 7.5%', 'মূসক ৪.৩ · এনবিআর ৭.৫%')}
                </span>
              </div>
              <p className="text-[13px] leading-relaxed text-ql-ink-muted">
                {experienceMode === 'guided'
                  ? L(
                      'See plainly how raw material usage, normal workshop wastage (up to 10%), and conversion overhead build your declared product cost — with clear alerts before prices shift 7.5%.',
                      'সহজভাবে দেখুন কীভাবে কাঁচামাল, স্বাভাবিক অপচয় (১০% পর্যন্ত) ও উৎপাদন খরচ পণ্যের ঘোষিত মূল্য তৈরি করে — দাম ৭.৫% পরিবর্তনের আগেই পরিষ্কার সতর্কতা পাবেন।',
                    )
                  : experienceMode === 'cfo'
                    ? L(
                        'Monitor weighted raw-material plus overhead drift against active Mushak 4.3 filings. Catch margin compression or abnormal wastage (>10% Sec 46(3) clawback) before batches dilute input VAT credit.',
                        'সক্রিয় মূসক ৪.৩ ঘোষণার বিপরীতে কাঁচামাল ও ওভারহেড ব্যয়-বিচ্যুতি পর্যবেক্ষণ করুন। অস্বাভাবিক অপচয় (>১০% ধারা ৪৬(৩) ভ্যাট বাতিল) বা ৭.৫% মূল্য-সীমা অতিক্রমের আগেই পদক্ষেপ নিন।',
                      )
                    : L(
                        'Normal wastage up to 10% retains full Section 46 input VAT rebate; excess triggers Mushak 9.1 Note 27 adjustment. Unit cost shifts of ±7.5% require a revised Mushak 4.3 declaration.',
                        '১০% পর্যন্ত স্বাভাবিক অপচয়ে ধারা ৪৬ অনুযায়ী সম্পূর্ণ ইনপুট ভ্যাট রিবেট প্রযোজ্য থাকে; এর বেশি হলে মূসক ৯.১ নোট ২৭ সমন্বয় প্রয়োজন। একক ব্যয়ে ±৭.৫% পরিবর্তনে সংশোধিত মূসক ৪.৩ দাখিল আবশ্যক।',
                      )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('MUSHAK43')}
            className="ql-btn ql-btn-secondary inline-flex shrink-0 items-center gap-1.5"
          >
            <Factory size={14} aria-hidden="true" />
            {L('Open Mushak 4.3 Workspace', 'মূসক ৪.৩ কর্মক্ষেত্র খুলুন')}
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <nav className="ql-tab-bar" aria-label={L('Inventory sections', 'ইনভেন্টরি বিভাগ')}>
        {TABS.map((entry) => {
          const Icon = entry.icon;
          const disabled = entry.key === 'PROOF' && !canViewProof;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              disabled={disabled}
              aria-current={active ? 'page' : undefined}
              data-active={active}
              onClick={() => setTab(entry.key)}
              className="ql-tab-item disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon size={15} aria-hidden="true" className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
              {L(entry.en, entry.bn)}
            </button>
          );
        })}
      </nav>

      {error ? <ErrorBanner message={error} /> : null}
      {loadingRefs && refs.items.length === 0 ? (
        <div className="space-y-2" aria-busy="true" aria-label={L('Loading master data…', 'মাস্টার ডেটা লোড হচ্ছে…')}>
          <div className="ql-skeleton h-10 w-full" />
        </div>
      ) : null}

      {tab === 'LEDGER' ? (
        <StockLedgerPanel companyId={companyId} refs={refs} canDispatch={canDispatch} canOverride={canOverride} refreshKey={refreshKey} onChanged={onChanged} />
      ) : null}
      {tab === 'VALUATION' ? <ValuationPanel companyId={companyId} refs={refs} refreshKey={refreshKey} /> : null}
      {tab === 'STOCK_COUNT' ? (
        <StockCountPanel
          companyId={companyId}
          refs={refs}
          canDispatch={canDispatch}
          refreshKey={refreshKey}
          onChanged={onChanged}
        />
      ) : null}
      {tab === 'MUSHAK43' ? (
        <Suspense fallback={<RouteLoading label={L('Loading Mushak 4.3 Workspace…', 'মূসক ৪.৩ কর্মক্ষেত্র লোড হচ্ছে…')} />}>
          <Mushak43Page
            companyId={companyId}
            refs={refs}
            canDispatch={canDispatch}
            canOverride={canOverride}
            refreshKey={refreshKey}
            onChanged={onChanged}
          />
        </Suspense>
      ) : null}
      {tab === 'PROOF' && canViewProof ? <ControlProofPanel companyId={companyId} refreshKey={refreshKey} /> : null}
      {tab === 'RECORD' ? (
        <MovementFormPanel companyId={companyId} refs={refs} canDispatch={canDispatch} canOverride={canOverride} onRecorded={onChanged} />
      ) : null}
    </div>
  );
}
