import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Clock3,
  FilePlus2,
  FileText,
  Landmark,
  ReceiptText,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { setupApi } from '../../setup/api';
import { masterApi } from '../../masters/api';
import {
  purchaseApi,
  type PurchaseDocument,
  type PurchaseDocumentSummary,
  type PurchaseDocumentType,
  type PurchasePaymentSummary,
  type SupplierAdvance,
  type WithholdingLiability,
} from '../../purchases/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import type { PurchaseRefs } from './purchasesRefs';
import { capsTrackingClass, todayIso } from './purchasesUi';
import { PurchaseListPanel } from './PurchaseListPanel';
import { PurchaseFormPanel } from './PurchaseFormPanel';
import { PurchaseDetailPanel } from './PurchaseDetailPanel';
import { PaymentsPanel } from './PaymentsPanel';
import { SupplierAdvancesPanel, WalletCards } from './SupplierAdvancesPanel';
import { AgeingAndStatementPanel, WithholdingPanel } from './PayablesPanel';
import { TaxPolicyPanel } from './TaxPolicyPanel';

type TabKey = 'BILLS' | 'NEW_BILL' | 'NEW_EXPENSE' | 'PAYMENTS' | 'ADVANCES' | 'AGEING' | 'WITHHOLDING' | 'TAX';

const TAB_KEYS: readonly TabKey[] = ['BILLS', 'NEW_BILL', 'NEW_EXPENSE', 'PAYMENTS', 'ADVANCES', 'AGEING', 'WITHHOLDING', 'TAX'];

function tabFromQuery(value: string | null): TabKey | null {
  return value && (TAB_KEYS as readonly string[]).includes(value) ? (value as TabKey) : null;
}

const EMPTY_REFS: PurchaseRefs = {
  suppliers: [],
  items: [],
  branches: [],
  warehouses: [],
  accounts: [],
  bankAccounts: [],
};

export default function PurchasesPage() {
  const { locale, experienceMode } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedNew = searchParams.get('new');
  const requestedTab = tabFromQuery(searchParams.get('tab'));
  const requestedDocument = searchParams.get('document');
  const [tab, setTab] = useState<TabKey>(
    requestedTab ?? (requestedNew === 'expense' ? 'NEW_EXPENSE' : requestedNew === '1' ? 'NEW_BILL' : 'BILLS'),
  );
  const [refs, setRefs] = useState<PurchaseRefs>(EMPTY_REFS);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [editingDocument, setEditingDocument] = useState<PurchaseDocument | null>(null);
  const [newBillDocType, setNewBillDocType] = useState<PurchaseDocumentType>('PURCHASE_BILL');
  const [paymentSeed, setPaymentSeed] = useState<{ partyId: string; documentId: string; key: number } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pipelineDocs, setPipelineDocs] = useState<PurchaseDocumentSummary[]>([]);
  const [pipelinePayments, setPipelinePayments] = useState<PurchasePaymentSummary[]>([]);
  const [pipelineWithholdings, setPipelineWithholdings] = useState<WithholdingLiability[]>([]);
  const [pipelineAdvances, setPipelineAdvances] = useState<SupplierAdvance[]>([]);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    void Promise.all([
      purchaseApi.documents(companyId, { limit: 100 }).catch(() => ({ entries: [] as PurchaseDocumentSummary[] })),
      purchaseApi.payments(companyId, { limit: 100 }).catch(() => ({ entries: [] as PurchasePaymentSummary[] })),
      purchaseApi.withholdingLiabilities(companyId, { limit: 100 }).catch(() => ({ entries: [] as WithholdingLiability[] })),
      purchaseApi.advances(companyId).catch(() => ({ advances: [] as SupplierAdvance[] })),
    ]).then(([docsRes, payRes, whtRes, advRes]) => {
      if (cancelled) return;
      setPipelineDocs(docsRes.entries);
      setPipelinePayments(payRes.entries);
      setPipelineWithholdings(whtRes.entries);
      setPipelineAdvances(advRes.advances);
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey]);

  const { summaryMetrics, tabCounts } = useMemo(() => {
    const today = todayIso();
    const activeDocs = pipelineDocs.filter((d) => d.status !== 'REVERSED');
    const openBills = activeDocs.filter(
      (d) => d.docType !== 'DEBIT_NOTE' && toBigIntSafe(d.outstandingPoisha) > 0n,
    );
    const overdueBills = openBills.filter((d) => Boolean(d.dueDate) && d.dueDate.slice(0, 10) < today);
    const activePayments = pipelinePayments.filter((p) => p.status === 'POSTED');
    const pendingWithholding = pipelineWithholdings.filter((w) => w.status === 'PENDING');
    const openAdvances = pipelineAdvances.filter((a) => a.status === 'OPEN');

    const openPayablesPoisha = openBills.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const overduePoisha = overdueBills.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const paidPoisha = activePayments.reduce((sum, p) => sum + toBigIntSafe(p.amountPoisha), 0n);
    const pendingWhtPoisha = pendingWithholding.reduce((sum, w) => sum + toBigIntSafe(w.amountPoisha), 0n);

    return {
      summaryMetrics: [
        {
          id: 'open-payables',
          targetTab: 'BILLS' as TabKey,
          label: L('Open payables', 'বকেয়া প্রদেয়'),
          value: formatPoishaBdt(openPayablesPoisha, locale),
          note: `${openBills.length} ${L('bills awaiting settlement', 'বিল পরিশোধের অপেক্ষায়')}`,
          icon: FileText,
          tintClass: 'bg-ql-brand-soft text-ql-brand',
        },
        {
          id: 'overdue-payables',
          targetTab: 'AGEING' as TabKey,
          label: L('Overdue payables', 'মেয়াদোত্তীর্ণ বিল'),
          value: formatPoishaBdt(overduePoisha, locale),
          note:
            overdueBills.length > 0
              ? `${overdueBills.length} ${L('bills past due', 'মেয়াদোত্তীর্ণ বিল')}`
              : L('All supplier bills within terms', 'সব বিল সময়সীমার মধ্যে'),
          icon: Clock3,
          tintClass: 'bg-ql-danger-soft text-ql-danger',
        },
        {
          id: 'paid',
          targetTab: 'PAYMENTS' as TabKey,
          label: L('Paid to suppliers', 'সরবরাহকারী পরিশোধ'),
          value: formatPoishaBdt(paidPoisha, locale),
          note: `${activePayments.length} ${L('posted payments', 'পোস্টকৃত পরিশোধ')}`,
          icon: BadgeCheck,
          tintClass: 'bg-ql-accent-soft text-ql-accent',
        },
        {
          id: 'withholding',
          targetTab: 'WITHHOLDING' as TabKey,
          label: L('VDS / TDS & advances', 'ভিডিএস / টিডিএস ও অগ্রিম'),
          value: formatPoishaBdt(pendingWhtPoisha, locale),
          note: `${pendingWithholding.length} ${L('challans due', 'চালান বকেয়া')} · ${openAdvances.length} ${L('advances', 'অগ্রিম')}`,
          icon: Scale,
          tintClass: 'bg-ql-sand text-ql-sand-ink',
        },
      ],
      tabCounts: {
        BILLS: activeDocs.length,
        PAYMENTS: activePayments.length,
        ADVANCES: openAdvances.length,
        WITHHOLDING: pendingWithholding.length,
      } as Partial<Record<TabKey, number>>,
    };
  }, [L, locale, pipelineAdvances, pipelineDocs, pipelinePayments, pipelineWithholdings]);

  useEffect(() => {
    if (!requestedTab) return;
    setTab(requestedTab);
    setSelectedDocumentId(null);
    setEditingDocument(null);
  }, [requestedTab]);

  useEffect(() => {
    if (!companyId || !requestedDocument) return;
    setTab('BILLS');
    setSelectedDocumentId(requestedDocument);
    setEditingDocument(null);
  }, [companyId, requestedDocument]);

  const canCreateDraft = auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [parties, items, branches, warehouses, accounts, bankAccounts] = await Promise.all([
        masterApi.parties(companyId, { pageSize: 100 }),
        masterApi.items(companyId, { includeInactive: false, pageSize: 100 }),
        masterApi.branches(companyId, false),
        masterApi.warehouses(companyId, { includeInactive: false }),
        setupApi.accounts(companyId),
        setupApi.bankAccounts(companyId),
      ]);
      setRefs({
        suppliers: parties.parties,
        items: items.items,
        branches: branches.branches,
        warehouses: warehouses.warehouses,
        accounts: accounts.accounts,
        bankAccounts: bankAccounts.bankAccounts,
      });
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!requestedNew) return;
    setTab(requestedNew === 'expense' ? 'NEW_EXPENSE' : 'NEW_BILL');
    setSelectedDocumentId(null);
    setEditingDocument(null);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [requestedNew, searchParams, setSearchParams]);

  const selectTab = (key: TabKey) => {
    setTab(key);
    setSelectedDocumentId(null);
    setEditingDocument(null);
    setSearchParams({ tab: key });
  };

  const openDocument = (documentId: string) => {
    setSelectedDocumentId(documentId);
    setEditingDocument(null);
    setSearchParams({ document: documentId });
  };

  const closeDocument = () => {
    setSelectedDocumentId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('document');
    setSearchParams(next);
  };

  const onSaved = (document: PurchaseDocument) => {
    setSelectedDocumentId(document.id);
    setEditingDocument(null);
    setTab('BILLS');
    setSearchParams({ document: document.id });
    setRefreshKey((value) => value + 1);
  };

  const onChanged = () => {
    setRefreshKey((value) => value + 1);
  };

  const onPay = (document: PurchaseDocument) => {
    setPaymentSeed({ partyId: document.partyId, documentId: document.id, key: Date.now() });
    selectTab('PAYMENTS');
  };

  const tabs: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; permission?: boolean }> = [
    { key: 'BILLS', en: 'Bills & AP', bn: 'বিল ও প্রদেয়', icon: FileText },
    { key: 'NEW_BILL', en: 'New bill', bn: 'নতুন সরবরাহকারী বিল', icon: FilePlus2, permission: canCreateDraft },
    { key: 'NEW_EXPENSE', en: 'Expense voucher', bn: 'ব্যয় ভাউচার', icon: ReceiptText, permission: canCreateDraft },
    { key: 'PAYMENTS', en: 'Payments', bn: 'সরবরাহকারী পরিশোধ', icon: Landmark },
    { key: 'ADVANCES', en: 'Advances & knock-off', bn: 'অগ্রিম ও বিল সমন্বয়', icon: WalletCards },
    { key: 'AGEING', en: 'Ageing & statement', bn: 'প্রদেয় বয়স ও বিবরণী', icon: CalendarClock, permission: canViewReports },
    { key: 'WITHHOLDING', en: 'Withholding queue', bn: 'উৎসে কর দায়', icon: ShieldCheck, permission: canViewReports },
    { key: 'TAX', en: 'Tax policy', bn: 'ক্রয় কর নীতি', icon: ShieldCheck, permission: canManageSettings },
  ];

  if (!companyId) {
    return (
      <section className="ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ql-ink">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}</h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before recording purchases.', 'ক্রয় লিপিবদ্ধ করার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Purchases & payables', 'ক্রয় ও প্রদেয়')}
        title={L('Purchases, bills & payables', 'ক্রয়, বিল ও প্রদেয়')}
        description={L(
          'Record supplier bills, expense vouchers, and imports with clear Bangladesh VAT rebate checks, TDS/VDS withholding, and automatic stock & payable updates on posting.',
          'সরবরাহকারী বিল, ব্যয় ভাউচার ও আমদানি এন্ট্রি করুন—স্বয়ংক্রিয় ভ্যাট রেয়াত যাচাই, টিডিএস/ভিডিএস কর্তন এবং পোস্টের সাথে সাথে মজুদ ও প্রদেয় হালনাগাদসহ।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company?.legalName}</span>
            <span className="ql-badge ql-badge-neutral">{L('Currency', 'মুদ্রা')}: BDT · {L('poisha precision', 'পয়সা নির্ভুলতা')}</span>
            {canPost ? <span className="ql-badge ql-badge-success">{L('Posting enabled', 'পোস্টিং সক্রিয়')}</span> : <span className="ql-badge ql-badge-warning">{L('Read-only', 'শুধু পাঠযোগ্য')}</span>}
          </>
        }
        actions={
          <>
            {canCreateDraft ? (
              <button
                type="button"
                className="ql-btn ql-btn-secondary"
                onClick={() => selectTab('NEW_EXPENSE')}
              >
                <ReceiptText size={16} aria-hidden /> {L('Expense voucher', 'ব্যয় ভাউচার')}
              </button>
            ) : null}
            {canCreateDraft ? (
              <button
                type="button"
                className="ql-btn ql-btn-primary"
                onClick={() => {
                  setNewBillDocType('PURCHASE_BILL');
                  selectTab('NEW_BILL');
                }}
              >
                <FilePlus2 size={16} aria-hidden /> {L('New bill', 'নতুন বিল')}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <ErrorBanner message={error} /> : null}

      <section
        aria-label={L('Purchases & payables snapshot', 'ক্রয় ও প্রদেয় সংক্ষেপ')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryMetrics.map((metric) => {
          const Icon = metric.icon;
          const resolvedTab =
            (metric.targetTab === 'AGEING' || metric.targetTab === 'WITHHOLDING') && !canViewReports
              ? metric.targetTab === 'WITHHOLDING'
                ? 'ADVANCES'
                : 'BILLS'
              : metric.targetTab;
          const active = tab === resolvedTab;
          return (
            <button
              key={metric.id}
              type="button"
              onClick={() => selectTab(resolvedTab)}
              aria-pressed={active}
              className={`ql-apple-card group flex flex-col justify-between p-4 text-left ${
                active ? 'border-ql-accent/55 ring-1 ring-ql-accent/25' : ''
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>
                  {metric.label}
                </span>
                <span className="flex items-center gap-1.5">
                  <ArrowUpRight
                    size={13}
                    aria-hidden="true"
                    className="text-ql-ink-subtle opacity-0 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                  />
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-[7px] ${metric.tintClass}`}>
                    <Icon size={15} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                </span>
              </div>
              <p className="ql-num mt-2.5 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">
                {metric.value}
              </p>
              <div className="mt-2.5 flex w-full items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                <span className="truncate">{metric.note}</span>
                {active ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-accent" aria-hidden="true" /> : null}
              </div>
            </button>
          );
        })}
      </section>

      <Notice
        message={
          experienceMode === 'accountant'
            ? L(
                'Posting a purchase bill updates inventory valuation, accounts payable, Mushak 9.1 input VAT evidence, and scheduled ITA 2023 TDS / VDS treasury liabilities together.',
                'ক্রয় বিল পোস্ট করলে মজুদ মূল্যায়ন, প্রদেয় হিসাব, মূসক ৯.১ ইনপুট ভ্যাট প্রমাণ এবং নির্ধারিত আয়কর ২০২৩ টিডিএস/ভিডিএস দায় একসাথে হালনাগাদ হয়।',
              )
            : experienceMode === 'cfo'
              ? L(
                  'Track immediate vendor cash vs. scheduled government treasury challans across every bill, while safeguarding Section 46 input VAT rebates and Section 55 expense deductibility.',
                  'প্রতিটি বিলে সরবরাহকারীর তাৎক্ষণিক নগদ বনাম সরকারি ট্রেজারি দায় আলাদাভাবে দেখুন এবং ধারা ৪৬ ভ্যাট রেয়াত ও ধারা ৫৫ খরচ অনুমোদন সুরক্ষিত রাখুন।',
                )
              : L(
                  'Pick a business scenario when entering a bill — inventory receipt, input VAT rebate eligibility, and tax deductions are organised automatically for you.',
                  'বিল এন্ট্রির সময় আপনার ব্যবসার ধরন নির্বাচন করুন—মজুদ গ্রহণ, ভ্যাট রেয়াত যোগ্যতা ও কর কর্তন আপনার জন্য স্বয়ংক্রিয়ভাবে গুছিয়ে দেওয়া হবে।',
                )
        }
      />

      <nav className="ql-tab-bar" aria-label={L('Purchases sections', 'ক্রয় বিভাগসমূহ')}>
        {tabs
          .filter((entry) => entry.permission !== false)
          .map((entry) => {
            const Icon = entry.icon;
            const active = tab === entry.key;
            const count = tabCounts[entry.key];
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => selectTab(entry.key)}
                aria-current={active ? 'page' : undefined}
                data-active={active}
                className="ql-tab-item"
              >
                <Icon size={15} className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
                <span>{L(entry.en, entry.bn)}</span>
                {count !== undefined && count > 0 ? (
                  <span className="ql-num rounded-[5px] bg-ql-surface-muted px-1.5 py-0.5 text-[12px] font-semibold leading-none text-ql-ink-muted">
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
      </nav>

      {loading ? (
        <div className="space-y-2.5 py-2" aria-busy="true" aria-label={L('Loading purchase references', 'ক্রয় তথ্য লোড হচ্ছে')}>
          <div className="ql-skeleton h-14 w-full rounded-ql-card" />
          <div className="ql-skeleton h-20 w-full rounded-ql-card" />
        </div>
      ) : null}

      {tab === 'BILLS' ? (
        selectedDocumentId ? (
          <PurchaseDetailPanel
            companyId={companyId}
            documentId={selectedDocumentId}
            canPost={canPost}
            canReverse={canReverse}
            canApprove={canApprove}
            canEdit={canCreateDraft}
            onEdit={(document) => {
              setEditingDocument(document);
              setTab(document.docType === 'EXPENSE_VOUCHER' ? 'NEW_EXPENSE' : 'NEW_BILL');
            }}
            onChanged={onChanged}
            onPay={onPay}
            onBack={closeDocument}
          />
        ) : (
          <PurchaseListPanel
            companyId={companyId}
            refreshKey={refreshKey}
            onSelect={openDocument}
            onCreate={(docType: PurchaseDocumentType) => {
              if (docType === 'EXPENSE_VOUCHER') {
                selectTab('NEW_EXPENSE');
              } else {
                setNewBillDocType(docType);
                selectTab('NEW_BILL');
              }
            }}
          />
        )
      ) : null}

      {tab === 'NEW_BILL' || tab === 'NEW_EXPENSE' ? (
        <PurchaseFormPanel
          companyId={companyId}
          refs={refs}
          docType={
            editingDocument?.docType ??
            (tab === 'NEW_EXPENSE' ? 'EXPENSE_VOUCHER' : newBillDocType)
          }
          initialDocument={editingDocument}
          onSaved={onSaved}
          onCancel={() => {
            if (editingDocument) {
              setSelectedDocumentId(editingDocument.id);
              setEditingDocument(null);
              setTab('BILLS');
            } else {
              selectTab('BILLS');
            }
          }}
        />
      ) : null}

      {tab === 'PAYMENTS' ? (
        <PaymentsPanel
          companyId={companyId}
          refs={refs}
          seed={paymentSeed}
          canPost={canPost}
          canReverse={canReverse}
          canApprove={canApprove}
          canViewReports={canViewReports}
          onChanged={onChanged}
        />
      ) : null}

      {tab === 'ADVANCES' ? (
        <SupplierAdvancesPanel
          companyId={companyId}
          refs={refs}
          canPost={canPost}
          onChanged={onChanged}
        />
      ) : null}

      {tab === 'AGEING' ? <AgeingAndStatementPanel companyId={companyId} refs={refs} /> : null}
      {tab === 'WITHHOLDING' ? <WithholdingPanel companyId={companyId} /> : null}
      {tab === 'TAX' ? <TaxPolicyPanel companyId={companyId} refs={refs} canManage={canManageSettings} /> : null}
    </div>
  );
}
