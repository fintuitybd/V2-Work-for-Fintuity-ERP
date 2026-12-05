import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  Clock3,
  FilePenLine,
  FilePlus2,
  FileText,
  Receipt,
  ReceiptText,
  ScrollText,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { localized, type Locale } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { setupApi } from '../../setup/api';
import { masterApi } from '../../masters/api';
import {
  salesApi,
  type SalesDocument,
  type SalesDocumentSummary,
  type SalesDocumentType,
  type SalesSummary,
  type SalesTaxPolicy,
} from '../../sales/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { MasterDetailSplitLayout } from '../../components/ui/ConnectedDocumentHeader';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import type { SalesRefs } from './salesRefs';
import { SALES_INPUT, StatusChip, capsTrackingClass, formatDate } from './salesUi';
import { DocumentListPanel } from './DocumentListPanel';
import { DocumentDetailPanel } from './DocumentDetailPanel';
import { InvoiceFormPanel } from './InvoiceFormPanel';
import { ReceiptsPanel } from './ReceiptsPanel';
import { AgeingPanel } from './AgeingPanel';
import { VatRegisterPanel } from './VatRegisterPanel';
import { TaxPolicyPanel } from './TaxPolicyPanel';

type TabKey = 'DOCUMENTS' | 'RECEIPTS' | 'AGEING' | 'VAT' | 'TAX';
type DocFilterKey = 'ALL' | 'SALES_INVOICE' | 'SALES_QUOTATION' | 'CREDIT_NOTE';

const TABS: Array<{
  key: TabKey;
  en: string;
  bn: string;
  icon: typeof FileText;
  permission?: 'VIEW_REPORTS' | 'MANAGE_COMPANY_SETTINGS';
}> = [
  { key: 'DOCUMENTS', en: 'Documents & Pipeline', bn: 'ডকুমেন্ট ও পাইপলাইন', icon: FileText },
  { key: 'RECEIPTS', en: 'Receipts & Advances', bn: 'রিসিট ও অগ্রিম', icon: Receipt },
  { key: 'AGEING', en: 'Ageing & statement', bn: 'এজিং ও বিবরণী', icon: CalendarClock, permission: 'VIEW_REPORTS' },
  { key: 'VAT', en: 'VAT register', bn: 'ভ্যাট রেজিস্টার', icon: TrendingUp, permission: 'VIEW_REPORTS' },
  { key: 'TAX', en: 'Tax policy', bn: 'কর নীতি', icon: ShieldCheck },
];

const DOC_FILTERS: Array<{ key: DocFilterKey; en: string; bn: string }> = [
  { key: 'ALL', en: 'All', bn: 'সব' },
  { key: 'SALES_INVOICE', en: 'Invoices', bn: 'চালান' },
  { key: 'SALES_QUOTATION', en: 'Quotes', bn: 'কোটেশন' },
  { key: 'CREDIT_NOTE', en: 'Credit', bn: 'ক্রেডিট' },
];

const EMPTY_REFS: SalesRefs = { parties: [], items: [], branches: [], warehouses: [], accounts: [], bankAccounts: [] };
const DIRECT_TABS: readonly TabKey[] = ['DOCUMENTS', 'RECEIPTS', 'AGEING', 'VAT', 'TAX'];

function docFilterForType(docType: SalesDocumentType): DocFilterKey {
  if (docType === 'CREDIT_NOTE') return 'CREDIT_NOTE';
  if (docType === 'SALES_QUOTATION' || docType === 'PROFORMA_INVOICE') return 'SALES_QUOTATION';
  return 'SALES_INVOICE';
}

function resolveTabFromQuery(rawTab: string | null, rawNew: string | null): TabKey {
  if (rawTab && (DIRECT_TABS as readonly string[]).includes(rawTab)) return rawTab as TabKey;
  if (rawTab === 'INVOICES' || rawTab === 'QUOTATIONS' || rawTab === 'CREDIT_NOTES' || rawTab === 'NEW') {
    return 'DOCUMENTS';
  }
  if (rawNew === '1' || rawNew === 'credit') return 'DOCUMENTS';
  return 'DOCUMENTS';
}

function resolveDocFilterFromQuery(rawTab: string | null, rawNew: string | null): DocFilterKey {
  if (rawTab === 'QUOTATIONS') return 'SALES_QUOTATION';
  if (rawTab === 'CREDIT_NOTES' || rawNew === 'credit') return 'CREDIT_NOTE';
  if (rawTab === 'INVOICES') return 'SALES_INVOICE';
  return 'ALL';
}

function resolveFormModeFromQuery(
  rawTab: string | null,
  rawNew: string | null,
): { docType: SalesDocumentType; editing: SalesDocument | null } | null {
  if (rawNew === 'credit') return { docType: 'CREDIT_NOTE', editing: null };
  if (rawNew === '1' || rawTab === 'NEW') return { docType: 'SALES_INVOICE', editing: null };
  return null;
}

export interface SalesSummarySectionProps {
  summary: SalesSummary | null;
  loading: boolean;
  error: string | null;
  locale: Locale;
  activeTab: TabKey;
  docFilter: DocFilterKey;
  canViewReports: boolean;
  onSelectTab: (tab: TabKey, nextFilter?: DocFilterKey | null) => void;
  onRetry: () => void;
}

export function SalesSummarySection({
  summary,
  loading,
  error,
  locale,
  activeTab,
  docFilter,
  canViewReports,
  onSelectTab,
  onRetry,
}: SalesSummarySectionProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);

  if (error) {
    return (
      <section aria-label={L('Sales & receivables snapshot', 'বিক্রয় ও প্রাপ্য সংক্ষেপ')}>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-ql border border-ql-danger/35 bg-ql-danger-soft px-4 py-3 text-[13px] text-ql-danger"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {L('Could not load sales summary KPIs', 'বিক্রয় সারসংক্ষেপ তথ্য লোড করা যায়নি')}
              </p>
              <p className="mt-0.5 text-[12.5px]">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="ql-btn ql-btn-secondary min-h-8 border-ql-danger/35 px-3 text-[12px] text-ql-danger"
          >
            {L('Retry', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      </section>
    );
  }

  if (loading && !summary) {
    return (
      <section
        aria-label={L('Sales & receivables snapshot', 'বিক্রয় ও প্রাপ্য সংক্ষেপ')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {[0, 1, 2, 3].map((slot) => (
          <div
            key={slot}
            role="status"
            aria-label={L('Loading sales summary…', 'বিক্রয় সারসংক্ষেপ লোড হচ্ছে…')}
            className="ql-apple-card space-y-3 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="ql-skeleton h-3.5 w-28" />
              <div className="ql-skeleton h-7 w-7 rounded-[7px]" />
            </div>
            <div className="ql-skeleton h-6 w-32" />
            <div className="ql-skeleton h-3.5 w-24" />
          </div>
        ))}
      </section>
    );
  }

  if (!summary) {
    return null;
  }

  const summaryMetrics = [
    {
      id: 'outstanding',
      targetTab: 'DOCUMENTS' as TabKey,
      targetFilter: 'SALES_INVOICE' as DocFilterKey,
      label: L('Outstanding receivables', 'বকেয়া প্রাপ্য'),
      value: formatPoishaBdt(toBigIntSafe(summary.outstandingPoisha), locale),
      note: `${summary.openInvoiceCount} ${L('open invoices', 'খোলা চালান')}`,
      icon: ReceiptText,
      tintClass: 'bg-ql-brand-soft text-ql-brand',
    },
    {
      id: 'overdue',
      targetTab: 'AGEING' as TabKey,
      targetFilter: null,
      label: L('Overdue balance', 'মেয়াদোত্তীর্ণ বকেয়া'),
      value: formatPoishaBdt(toBigIntSafe(summary.overduePoisha), locale),
      note:
        summary.overdueInvoiceCount > 0
          ? `${summary.overdueInvoiceCount} ${L('invoices past due', 'মেয়াদোত্তীর্ণ চালান')}`
          : L('All open invoices within terms', 'সব চালান সময়সীমার মধ্যে'),
      icon: Clock3,
      tintClass: 'bg-ql-danger-soft text-ql-danger',
    },
    {
      id: 'collected',
      targetTab: 'RECEIPTS' as TabKey,
      targetFilter: null,
      label: L('Receipts collected', 'আদায় ও রিসিট'),
      value: formatPoishaBdt(toBigIntSafe(summary.collectedPoisha), locale),
      note: `${summary.postedReceiptCount} ${L('posted receipts', 'পোস্টকৃত রিসিট')}`,
      icon: BadgeCheck,
      tintClass: 'bg-ql-accent-soft text-ql-accent',
    },
    {
      id: 'drafts',
      targetTab: 'DOCUMENTS' as TabKey,
      targetFilter: 'SALES_QUOTATION' as DocFilterKey,
      label: L('Drafts & quotations', 'খসড়া ও কোটেশন'),
      value: formatPoishaBdt(toBigIntSafe(summary.draftAndQuotationPoisha), locale),
      note: `${summary.draftInvoiceCount} ${L('drafts', 'খসড়া')} · ${summary.quotationCount} ${L('quotes', 'কোটেশন')}`,
      icon: FilePenLine,
      tintClass: 'bg-ql-sand text-ql-sand-ink',
    },
  ];

  return (
    <section
      aria-label={L('Sales & receivables snapshot', 'বিক্রয় ও প্রাপ্য সংক্ষেপ')}
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {summaryMetrics.map((metric) => {
        const Icon = metric.icon;
        const resolvedTab = metric.targetTab === 'AGEING' && !canViewReports ? 'DOCUMENTS' : metric.targetTab;
        const active =
          activeTab === resolvedTab &&
          (metric.targetFilter === null || docFilter === metric.targetFilter);
        return (
          <button
            key={metric.id}
            type="button"
            onClick={() => onSelectTab(resolvedTab, metric.targetFilter)}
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
  );
}

export default function SalesPage() {
  const { locale } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<TabKey>(() =>
    resolveTabFromQuery(searchParams.get('tab'), searchParams.get('new')),
  );
  const [docFilter, setDocFilter] = useState<DocFilterKey>(() =>
    resolveDocFilterFromQuery(searchParams.get('tab'), searchParams.get('new')),
  );
  const [docSearch, setDocSearch] = useState('');
  const [formMode, setFormMode] = useState<{ docType: SalesDocumentType; editing: SalesDocument | null } | null>(() =>
    resolveFormModeFromQuery(searchParams.get('tab'), searchParams.get('new')),
  );
  const [refs, setRefs] = useState<SalesRefs>(EMPTY_REFS);
  const [policy, setPolicy] = useState<SalesTaxPolicy | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<SalesDocument | null>(null);
  const [receiptSeed, setReceiptSeed] = useState<{ partyId: string; invoiceId: string; key: number } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [summaryRefreshKey, setSummaryRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pipelineDocs, setPipelineDocs] = useState<SalesDocumentSummary[]>([]);
  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const selectedDocumentId = selectedDocument?.id ?? null;

  useEffect(() => {
    setSummary(null);
    setSummaryError(null);
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    setSummaryLoading(true);
    setSummaryError(null);
    void salesApi
      .summary(companyId)
      .then((res) => {
        if (cancelled) return;
        setSummary(res.summary);
      })
      .catch((caught) => {
        if (cancelled) return;
        setSummary(null);
        setSummaryError(apiErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setSummaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey, summaryRefreshKey]);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    void salesApi
      .documents(companyId, { limit: 100 })
      .then((docsRes) => {
        if (cancelled) return;
        setPipelineDocs(docsRes.entries);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(apiErrorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey]);

  const tabCounts: Partial<Record<TabKey, number>> = useMemo(
    () =>
      summary && !summaryError
        ? {
            DOCUMENTS: summary.totalDocumentCount,
            RECEIPTS: summary.postedReceiptCount,
          }
        : {},
    [summary, summaryError],
  );

  const filteredRailDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return pipelineDocs.filter((doc) => {
      if (docFilter === 'SALES_INVOICE' && doc.docType !== 'SALES_INVOICE') return false;
      if (
        docFilter === 'SALES_QUOTATION' &&
        doc.docType !== 'SALES_QUOTATION' &&
        doc.docType !== 'PROFORMA_INVOICE'
      ) {
        return false;
      }
      if (docFilter === 'CREDIT_NOTE' && doc.docType !== 'CREDIT_NOTE') return false;
      if (!q) return true;
      return (
        (doc.documentNo ?? '').toLowerCase().includes(q) ||
        (doc.statutorySerial ?? '').toLowerCase().includes(q) ||
        doc.partyNameEn.toLowerCase().includes(q) ||
        doc.partyCode.toLowerCase().includes(q)
      );
    });
  }, [docFilter, docSearch, pipelineDocs]);

  const requestedTab = searchParams.get('tab');
  const requestedNew = searchParams.get('new');
  const requestedDocument = searchParams.get('document');

  useEffect(() => {
    if (!requestedTab && !requestedNew) return;
    setTab(resolveTabFromQuery(requestedTab, requestedNew));
    const nextFilter = resolveDocFilterFromQuery(requestedTab, requestedNew);
    if (requestedTab === 'INVOICES' || requestedTab === 'QUOTATIONS' || requestedTab === 'CREDIT_NOTES' || requestedNew === 'credit') {
      setDocFilter(nextFilter);
    }
    const nextForm = resolveFormModeFromQuery(requestedTab, requestedNew);
    if (nextForm) {
      setFormMode(nextForm);
      setSelectedDocument(null);
    } else if (requestedTab && !requestedDocument) {
      setFormMode(null);
      setSelectedDocument(null);
    }
  }, [requestedDocument, requestedNew, requestedTab]);

  useEffect(() => {
    if (!companyId || !requestedDocument) return undefined;
    let cancelled = false;
    setError(null);
    void salesApi
      .document(companyId, requestedDocument)
      .then((response) => {
        if (cancelled) return;
        setSelectedDocument(response.document);
        setFormMode(null);
        setTab('DOCUMENTS');
        setDocFilter(docFilterForType(response.document.docType));
      })
      .catch((caught) => {
        if (!cancelled) setError(apiErrorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, requestedDocument]);

  const canCreateDraft = auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [parties, items, branches, warehouses, accounts, bankAccounts, policyResponse] = await Promise.all([
        masterApi.parties(companyId, { type: 'CUSTOMER', pageSize: 100 }),
        masterApi.items(companyId, { includeInactive: false, pageSize: 100 }),
        masterApi.branches(companyId, false),
        auth.pilotScopeProfile === 'service_sme'
          ? Promise.resolve({ warehouses: [] })
          : masterApi.warehouses(companyId, { includeInactive: false }),
        setupApi.accounts(companyId),
        setupApi.bankAccounts(companyId),
        salesApi.taxPolicy(companyId),
      ]);
      setRefs({
        parties: parties.parties,
        items: items.items,
        branches: branches.branches,
        warehouses: warehouses.warehouses,
        accounts: accounts.accounts,
        bankAccounts: bankAccounts.bankAccounts,
      });
      setPolicy(policyResponse.policy);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [auth.pilotScopeProfile, companyId]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!companyId || !selectedDocumentId) return;
    let cancelled = false;
    void salesApi
      .document(companyId, selectedDocumentId)
      .then((response) => {
        if (!cancelled) setSelectedDocument(response.document);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [companyId, selectedDocumentId]);

  const openDocument = (documentId: string) => {
    setError(null);
    setFormMode(null);
    setSearchParams({ document: documentId });
  };

  const selectTab = (key: TabKey, nextFilter?: DocFilterKey | null) => {
    setTab(key);
    if (nextFilter) setDocFilter(nextFilter);
    setSelectedDocument(null);
    setFormMode(null);
    setSearchParams({ tab: key });
  };

  const onDocumentChanged = (document: SalesDocument) => {
    setSelectedDocument(document);
    setFormMode(null);
    setRefreshKey((value) => value + 1);
    void salesApi
      .taxPolicy(companyId)
      .then((response) => setPolicy(response.policy))
      .catch(() => undefined);
  };

  const openNewDocument = (docType: SalesDocumentType = 'SALES_INVOICE') => {
    setSelectedDocument(null);
    setTab('DOCUMENTS');
    setFormMode({ docType, editing: null });
    setSearchParams({ tab: 'DOCUMENTS' });
  };

  const closeDocument = () => {
    setSelectedDocument(null);
    const next = new URLSearchParams(searchParams);
    next.delete('document');
    setSearchParams(next);
  };

  const onRecordReceipt = (document: SalesDocument) => {
    setReceiptSeed({ partyId: document.partyId, invoiceId: document.id, key: Date.now() });
    setSelectedDocument(null);
    setFormMode(null);
    selectTab('RECEIPTS');
  };

  if (!company) {
    return (
      <Notice
        message={L(
          'Select an active company to use sales and receivables.',
          'বিক্রয় ও প্রাপ্য ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।',
        )}
        tone="warning"
      />
    );
  }

  const visibleTabs = TABS.filter((entry) => {
    if (entry.permission === 'VIEW_REPORTS' && !canViewReports) return false;
    if (entry.permission === 'MANAGE_COMPANY_SETTINGS' && !canManageSettings) return false;
    return true;
  });

  const quickNewDocType: SalesDocumentType =
    docFilter === 'CREDIT_NOTE'
      ? 'CREDIT_NOTE'
      : docFilter === 'SALES_QUOTATION'
        ? 'SALES_QUOTATION'
        : 'SALES_INVOICE';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Sales & receivables', 'বিক্রয় ও প্রাপ্য')}
        title={L('Sales, credit notes & receivables', 'বিক্রয়, ক্রেডিট নোট ও প্রাপ্য')}
        description={L(
          'Create quotations, Mushak 6.3 tax invoices, Mushak 6.7 credit notes, and customer receipts with automatic inventory/COGS posting and VDS/AIT tracking.',
          'কোটেশন, মূসক ৬.৩ কর চালান, মূসক ৬.৭ ক্রেডিট নোট ও গ্রাহক রিসিট তৈরি করুন—স্বয়ংক্রিয় মজুদ/বিক্রিত পণ্যের ব্যয় ও ভিডিএস/এআইটি ট্র্যাকিংসহ।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company.legalName}</span>
            <span className="ql-badge ql-badge-neutral">
              {L('Currency', 'মুদ্রা')}: BDT · {L('poisha precision', 'পয়সা নির্ভুলতা')}
            </span>
            {canPost ? (
              <span className="ql-badge ql-badge-success">{L('Posting enabled', 'পোস্টিং সক্রিয়')}</span>
            ) : (
              <span className="ql-badge ql-badge-warning">{L('Read-only', 'শুধু পাঠযোগ্য')}</span>
            )}
            {policy?.canPost ? (
              <span className="ql-badge ql-badge-neutral ql-num">
                {L('Rule pack', 'রুল প্যাক')} {policy.pack.version}
              </span>
            ) : null}
          </>
        }
        actions={
          canCreateDraft ? (
            <>
              <button
                type="button"
                className="ql-btn ql-btn-secondary"
                onClick={() => openNewDocument('CREDIT_NOTE')}
              >
                <ScrollText size={16} aria-hidden="true" /> {L('Credit note', 'ক্রেডিট নোট')}
              </button>
              <button
                type="button"
                className="ql-btn ql-btn-primary"
                onClick={() => openNewDocument('SALES_INVOICE')}
              >
                <FilePlus2 size={16} aria-hidden="true" /> {L('New invoice', 'নতুন চালান')}
              </button>
            </>
          ) : null
        }
      />

      <SalesSummarySection
        summary={summary}
        loading={summaryLoading}
        error={summaryError}
        locale={locale}
        activeTab={tab}
        docFilter={docFilter}
        canViewReports={canViewReports}
        onSelectTab={selectTab}
        onRetry={() => setSummaryRefreshKey((value) => value + 1)}
      />

      {policy && !policy.canPost ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-ql border border-ql-warning/35 bg-ql-warning-soft px-3.5 py-2.5 text-[13px] text-ql-ink"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-ql-warning" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {L('Sales posting is blocked pending tax-policy approval', 'কর-নীতি অনুমোদনের আগে বিক্রয় পোস্টিং বন্ধ')}
            </p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ql-ink-muted">
              {policy.blockingReason ??
                L(
                  'Record reviewer approval for the exact rule-pack version.',
                  'সঠিক রুল-প্যাক সংস্করণের জন্য পর্যালোচকের অনুমোদন সংরক্ষণ করুন।',
                )}
            </p>
          </div>
        </div>
      ) : null}

      <nav className="ql-tab-bar" aria-label={L('Sales sections', 'বিক্রয় বিভাগ')}>
        {visibleTabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          const count = tabCounts[entry.key];
          return (
            <button
              key={entry.key}
              type="button"
              aria-current={active ? 'page' : undefined}
              data-active={active}
              onClick={() => selectTab(entry.key)}
              className="ql-tab-item"
            >
              <Icon size={15} aria-hidden="true" className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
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

      {error ? <ErrorBanner message={error} /> : null}
      {loading && refs.parties.length === 0 ? (
        <div
          role="status"
          aria-label={L('Loading sales master data and tax policy…', 'বিক্রয় মাস্টার ডেটা ও কর নীতি লোড হচ্ছে…')}
          className="ql-card space-y-3 p-4 sm:p-6"
        >
          <div className="ql-skeleton h-5 w-48" />
          <div className="ql-skeleton h-10 w-full" />
          <div className="ql-skeleton h-10 w-full" />
        </div>
      ) : null}

      {tab === 'DOCUMENTS' ? (
        formMode ? (
          <InvoiceFormPanel
            key={formMode.editing?.id ?? `new-${formMode.docType}`}
            companyId={companyId}
            refs={refs}
            docType={formMode.editing?.docType ?? formMode.docType}
            initialDocument={formMode.editing}
            onSaved={(document) => {
              setFormMode(null);
              setSelectedDocument(document);
              setTab('DOCUMENTS');
              setDocFilter(docFilterForType(document.docType));
              setSearchParams({ document: document.id });
              setRefreshKey((value) => value + 1);
            }}
            onCancel={() => {
              setFormMode(null);
              const next = new URLSearchParams(searchParams);
              next.delete('new');
              if (next.get('tab') === 'NEW') next.set('tab', 'DOCUMENTS');
              setSearchParams(next);
            }}
          />
        ) : (
          <MasterDetailSplitLayout
            masterAriaLabel={L('Sales documents rail', 'বিক্রয় ডকুমেন্ট তালিকা')}
            master={
              <div className="ql-card space-y-3 rounded-ql-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ql-ink">
                    {L('Sales Pipeline', 'বিক্রয় পাইপলাইন')}{' '}
                    <span className="ql-num text-ql-ink-muted">({filteredRailDocs.length})</span>
                  </span>
                  {canCreateDraft ? (
                    <button
                      type="button"
                      className="ql-btn ql-btn-primary min-h-9 px-2.5 text-[12px]"
                      onClick={() => openNewDocument(quickNewDocType)}
                    >
                      <FilePlus2 size={14} aria-hidden="true" /> {L('New', 'নতুন')}
                    </button>
                  ) : null}
                </div>

                <div className="relative">
                  <Search
                    size={14}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted"
                  />
                  <input
                    type="search"
                    value={docSearch}
                    onChange={(event) => setDocSearch(event.target.value)}
                    placeholder={L('Search number or customer…', 'নম্বর বা গ্রাহক খুঁজুন…')}
                    aria-label={L('Search sales pipeline', 'বিক্রয় পাইপলাইন খুঁজুন')}
                    className={`${SALES_INPUT} pl-8 text-[13px]`}
                  />
                </div>

                <div className="flex flex-wrap gap-1" role="group" aria-label={L('Filter document type', 'ডকুমেন্ট ধরন ফিল্টার')}>
                  {DOC_FILTERS.map((f) => {
                    const active = docFilter === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDocFilter(f.key)}
                        className={`min-h-8 rounded-ql-control border px-2.5 py-1 text-[12px] transition-colors ${
                          active
                            ? 'border-ql-accent bg-ql-accent-soft font-semibold text-ql-accent'
                            : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:bg-ql-surface-muted'
                        }`}
                      >
                        {L(f.en, f.bn)}
                      </button>
                    );
                  })}
                </div>

                {filteredRailDocs.length === 0 ? (
                  <p className="rounded-ql-control border border-dashed border-ql-border px-3 py-6 text-center text-[12.5px] text-ql-ink-muted">
                    {L('No matching documents found.', 'কোনো মিল থাকা ডকুমেন্ট পাওয়া যায়নি।')}
                  </p>
                ) : (
                  <ul className="max-h-[580px] space-y-1.5 overflow-y-auto pr-0.5">
                    {filteredRailDocs.map((doc) => {
                      const active = doc.id === selectedDocumentId;
                      const outPoisha = toBigIntSafe(doc.outstandingPoisha);
                      return (
                        <li key={doc.id}>
                          <button
                            type="button"
                            onClick={() => openDocument(doc.id)}
                            aria-current={active ? 'true' : undefined}
                            className={`w-full rounded-ql-control border px-3 py-2.5 text-left transition-colors ${
                              active
                                ? 'border-ql-brand bg-ql-brand-soft/60 ring-1 ring-ql-brand/30'
                                : 'border-ql-border bg-ql-surface hover:bg-ql-surface-muted/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="ql-num truncate text-[13px] font-semibold text-ql-ink">
                                {doc.documentNo ?? L('Draft', 'খসড়া')}
                              </span>
                              <StatusChip status={doc.status} locale={locale} />
                            </div>
                            <p className="mt-1 truncate text-[12.5px] font-medium text-ql-ink">{doc.partyNameEn}</p>
                            <div className="mt-1 flex items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                              <span>{formatDate(doc.docDate)}</span>
                              <span className="ql-num font-semibold text-ql-ink">
                                {formatPoishaBdt(doc.grossPoisha, locale)}
                              </span>
                            </div>
                            {outPoisha > 0n ? (
                              <p className="ql-num mt-0.5 text-right text-[12px] font-medium text-ql-brand">
                                {L('Open', 'বাকি')}: {formatPoishaBdt(outPoisha, locale)}
                              </p>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            }
            detail={
              selectedDocument ? (
                <DocumentDetailPanel
                  companyId={companyId}
                  document={selectedDocument}
                  canCreateDraft={canCreateDraft}
                  canPost={canPost}
                  canApprove={canApprove}
                  canReverse={canReverse}
                  bankAccounts={refs.bankAccounts}
                  onBack={closeDocument}
                  onEdit={() => setFormMode({ docType: selectedDocument.docType, editing: selectedDocument })}
                  onChanged={onDocumentChanged}
                  onNewReceipt={onRecordReceipt}
                  onReceiptRecorded={() => setRefreshKey((v) => v + 1)}
                />
              ) : (
                <DocumentListPanel
                  companyId={companyId}
                  docType={docFilter === 'ALL' ? 'SALES_INVOICE' : docFilter}
                  canCreate={canCreateDraft}
                  onOpen={openDocument}
                  onNew={() => openNewDocument(quickNewDocType)}
                  refreshKey={refreshKey}
                />
              )
            }
          />
        )
      ) : null}

      {tab === 'RECEIPTS' ? (
        <ReceiptsPanel
          key={receiptSeed?.key ?? 'receipts'}
          companyId={companyId}
          refs={refs}
          canPost={canPost}
          canReverse={canReverse}
          initialPartyId={receiptSeed?.partyId ?? null}
          initialInvoiceId={receiptSeed?.invoiceId ?? null}
          onChanged={() => setRefreshKey((value) => value + 1)}
        />
      ) : null}

      {tab === 'AGEING' && canViewReports ? <AgeingPanel companyId={companyId} refs={refs} /> : null}
      {tab === 'VAT' && canViewReports ? <VatRegisterPanel companyId={companyId} /> : null}
      {tab === 'TAX' && policy ? (
        <TaxPolicyPanel
          companyId={companyId}
          policy={policy}
          accounts={refs.accounts}
          canManage={canManageSettings}
          onApproved={(next) => setPolicy(next)}
        />
      ) : null}
    </div>
  );
}
