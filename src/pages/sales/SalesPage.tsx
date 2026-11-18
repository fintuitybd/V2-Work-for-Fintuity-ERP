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
  FileSpreadsheet,
  FileText,
  Receipt,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { setupApi } from '../../setup/api';
import { masterApi } from '../../masters/api';
import { salesApi, type SalesDocument, type SalesDocumentSummary, type SalesDocumentType, type SalesReceiptSummary, type SalesTaxPolicy } from '../../sales/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import type { SalesRefs } from './salesRefs';
import { capsTrackingClass, todayIso } from './salesUi';
import { DocumentListPanel } from './DocumentListPanel';
import { DocumentDetailPanel } from './DocumentDetailPanel';
import { InvoiceFormPanel } from './InvoiceFormPanel';
import { ReceiptsPanel } from './ReceiptsPanel';
import { AgeingPanel } from './AgeingPanel';
import { VatRegisterPanel } from './VatRegisterPanel';
import { TaxPolicyPanel } from './TaxPolicyPanel';

type TabKey = 'QUOTATIONS' | 'INVOICES' | 'NEW' | 'CREDIT_NOTES' | 'RECEIPTS' | 'AGEING' | 'VAT' | 'TAX';

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; permission?: 'VIEW_REPORTS' | 'MANAGE_COMPANY_SETTINGS' }> = [
  { key: 'QUOTATIONS', en: 'Quotations & Proforma', bn: 'কোটেশন ও প্রোফর্মা', icon: FileSpreadsheet },
  { key: 'INVOICES', en: 'Invoices & AR', bn: 'চালান ও এআর', icon: FileText },
  { key: 'NEW', en: 'New invoice', bn: 'নতুন চালান', icon: FilePlus2 },
  { key: 'CREDIT_NOTES', en: 'Credit notes', bn: 'ক্রেডিট নোট', icon: ScrollText },
  { key: 'RECEIPTS', en: 'Receipts & Advances', bn: 'রিসিট ও অগ্রিম', icon: Receipt },
  { key: 'AGEING', en: 'Ageing & statement', bn: 'এজিং ও বিবরণী', icon: CalendarClock, permission: 'VIEW_REPORTS' },
  { key: 'VAT', en: 'VAT register', bn: 'ভ্যাট রেজিস্টার', icon: TrendingUp, permission: 'VIEW_REPORTS' },
  { key: 'TAX', en: 'Tax policy', bn: 'কর নীতি', icon: ShieldCheck },
];

const EMPTY_REFS: SalesRefs = { parties: [], items: [], branches: [], warehouses: [], accounts: [], bankAccounts: [] };
const TAB_KEYS: readonly TabKey[] = ['QUOTATIONS', 'INVOICES', 'NEW', 'CREDIT_NOTES', 'RECEIPTS', 'AGEING', 'VAT', 'TAX'];

function tabFromQuery(value: string | null): TabKey | null {
  return value && (TAB_KEYS as readonly string[]).includes(value) ? (value as TabKey) : null;
}

export default function SalesPage() {
  const { locale, experienceMode } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = tabFromQuery(searchParams.get('tab')) ?? (searchParams.get('new') === '1' ? 'NEW' : 'INVOICES');
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [refs, setRefs] = useState<SalesRefs>(EMPTY_REFS);
  const [policy, setPolicy] = useState<SalesTaxPolicy | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<SalesDocument | null>(null);
  const [editingDocument, setEditingDocument] = useState<SalesDocument | null>(null);
  const [newDocType, setNewDocType] = useState<SalesDocumentType>('SALES_INVOICE');
  const [creditFormOpen, setCreditFormOpen] = useState(false);
  const [receiptSeed, setReceiptSeed] = useState<{ partyId: string; invoiceId: string; key: number } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pipelineDocs, setPipelineDocs] = useState<SalesDocumentSummary[]>([]);
  const [pipelineReceipts, setPipelineReceipts] = useState<SalesReceiptSummary[]>([]);
  const selectedDocumentId = selectedDocument?.id ?? null;

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    void Promise.all([
      salesApi.documents(companyId, { limit: 100 }).catch(() => ({ entries: [] as SalesDocumentSummary[] })),
      salesApi.receipts(companyId, { limit: 100 }).catch(() => ({ entries: [] as SalesReceiptSummary[] })),
    ]).then(([docsRes, recRes]) => {
      if (cancelled) return;
      setPipelineDocs(docsRes.entries);
      setPipelineReceipts(recRes.entries);
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey]);

  const { summaryMetrics, tabCounts } = useMemo(() => {
    const today = todayIso();
    const quotations = pipelineDocs.filter(
      (d) => d.docType === 'SALES_QUOTATION' || d.docType === 'PROFORMA_INVOICE',
    );
    const invoices = pipelineDocs.filter((d) => d.docType === 'SALES_INVOICE' && d.status !== 'REVERSED');
    const credits = pipelineDocs.filter((d) => d.docType === 'CREDIT_NOTE' && d.status !== 'REVERSED');
    const activeReceipts = pipelineReceipts.filter((r) => r.status === 'POSTED');

    const openInvoices = invoices.filter((d) => toBigIntSafe(d.outstandingPoisha) > 0n);
    const overdueInvoices = openInvoices.filter((d) => Boolean(d.dueDate) && d.dueDate.slice(0, 10) < today);
    const draftInvoices = invoices.filter((d) => d.status === 'DRAFT' || d.status === 'APPROVED');

    const outstandingPoisha = openInvoices.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const overduePoisha = overdueInvoices.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const collectedPoisha = activeReceipts.reduce((sum, r) => sum + toBigIntSafe(r.amountPoisha), 0n);
    const draftQuotePoisha =
      draftInvoices.reduce((sum, d) => sum + toBigIntSafe(d.grossPoisha), 0n) +
      quotations.reduce((sum, d) => sum + toBigIntSafe(d.grossPoisha), 0n);

    return {
      summaryMetrics: [
        {
          id: 'outstanding',
          targetTab: 'INVOICES' as TabKey,
          label: L('Outstanding receivables', 'বকেয়া প্রাপ্য'),
          value: formatPoishaBdt(outstandingPoisha, locale),
          note: `${openInvoices.length} ${L('open invoices', 'খোলা চালান')}`,
          icon: ReceiptText,
          tintClass: 'bg-ql-brand-soft text-ql-brand',
        },
        {
          id: 'overdue',
          targetTab: 'AGEING' as TabKey,
          label: L('Overdue balance', 'মেয়াদোত্তীর্ণ বকেয়া'),
          value: formatPoishaBdt(overduePoisha, locale),
          note:
            overdueInvoices.length > 0
              ? `${overdueInvoices.length} ${L('invoices past due', 'মেয়াদোত্তীর্ণ চালান')}`
              : L('All open invoices within terms', 'সব চালান সময়সীমার মধ্যে'),
          icon: Clock3,
          tintClass: 'bg-ql-danger-soft text-ql-danger',
        },
        {
          id: 'collected',
          targetTab: 'RECEIPTS' as TabKey,
          label: L('Receipts collected', 'আদায় ও রিসিট'),
          value: formatPoishaBdt(collectedPoisha, locale),
          note: `${activeReceipts.length} ${L('posted receipts', 'পোস্টকৃত রিসিট')}`,
          icon: BadgeCheck,
          tintClass: 'bg-ql-accent-soft text-ql-accent',
        },
        {
          id: 'drafts',
          targetTab: 'QUOTATIONS' as TabKey,
          label: L('Drafts & quotations', 'খসড়া ও কোটেশন'),
          value: formatPoishaBdt(draftQuotePoisha, locale),
          note: `${draftInvoices.length} ${L('drafts', 'খসড়া')} · ${quotations.length} ${L('quotes', 'কোটেশন')}`,
          icon: FilePenLine,
          tintClass: 'bg-ql-sand text-ql-sand-ink',
        },
      ],
      tabCounts: {
        QUOTATIONS: quotations.length,
        INVOICES: invoices.length,
        CREDIT_NOTES: credits.length,
        RECEIPTS: activeReceipts.length,
      } as Partial<Record<TabKey, number>>,
    };
  }, [L, locale, pipelineDocs, pipelineReceipts]);

  // Deep links: the palette and dashboard use `?document=...` and `?tab=...`. The tab is derived
  // from the URL only on arrival/query change; manual tab clicks stay in-page and clear stale params.
  const requestedTab = tabFromQuery(searchParams.get('tab'));
  const requestedDocument = searchParams.get('document');
  useEffect(() => {
    if (!requestedTab) return;
    setTab(requestedTab);
    setSelectedDocument(null);
    setEditingDocument(null);
    setCreditFormOpen(false);
  }, [requestedTab]);

  useEffect(() => {
    if (!companyId || !requestedDocument) return undefined;
    let cancelled = false;
    setError(null);
    void salesApi
      .document(companyId, requestedDocument)
      .then((response) => {
        if (cancelled) return;
        setSelectedDocument(response.document);
        setTab(response.document.docType === 'CREDIT_NOTE' ? 'CREDIT_NOTES' : 'INVOICES');
      })
      .catch((caught) => {
        if (!cancelled) setError(apiErrorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, requestedDocument]);

  useEffect(() => {
    if (searchParams.get('new') !== 'credit') return;
    setTab('CREDIT_NOTES');
    setCreditFormOpen(true);
    setSelectedDocument(null);
  }, [searchParams]);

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
        masterApi.warehouses(companyId, { includeInactive: false }),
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
  }, [companyId]);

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
    setSearchParams({ document: documentId });
  };


  const selectTab = (key: TabKey) => {
    setTab(key);
    setSelectedDocument(null);
    setEditingDocument(null);
    setCreditFormOpen(false);
    setSearchParams({ tab: key });
  };

  const onDocumentChanged = (document: SalesDocument) => {
    setSelectedDocument(document);
    setEditingDocument(null);
    setRefreshKey((value) => value + 1);
    void salesApi
      .taxPolicy(companyId)
      .then((response) => setPolicy(response.policy))
      .catch(() => undefined);
  };

  const openNewInvoice = (docType: SalesDocumentType = 'SALES_INVOICE') => {
    setEditingDocument(null);
    setNewDocType(docType);
    selectTab('NEW');
  };

  const openNewCredit = () => {
    setEditingDocument(null);
    setCreditFormOpen(true);
    setSelectedDocument(null);
    setTab('CREDIT_NOTES');
    setSearchParams({ tab: 'CREDIT_NOTES', new: 'credit' });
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
    selectTab('RECEIPTS');
  };

  if (!company) {
    return <Notice message={L('Select an active company to use sales and receivables.', 'বিক্রয় ও প্রাপ্য ব্যবহার করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।')} tone="warning" />;
  }

  const visibleTabs = TABS.filter((entry) => {
    if (entry.permission === 'VIEW_REPORTS' && !canViewReports) return false;
    if (entry.permission === 'MANAGE_COMPANY_SETTINGS' && !canManageSettings) return false;
    return true;
  });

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
            <span className="ql-badge ql-badge-neutral">{L('Currency', 'মুদ্রা')}: BDT · {L('poisha precision', 'পয়সা নির্ভুলতা')}</span>
            {canPost ? <span className="ql-badge ql-badge-success">{L('Posting enabled', 'পোস্টিং সক্রিয়')}</span> : <span className="ql-badge ql-badge-warning">{L('Read-only', 'শুধু পাঠযোগ্য')}</span>}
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
              <button type="button" className="ql-btn ql-btn-secondary" onClick={openNewCredit}>
                <ScrollText size={16} aria-hidden="true" /> {L('Credit note', 'ক্রেডিট নোট')}
              </button>
              <button type="button" className="ql-btn ql-btn-primary" onClick={() => openNewInvoice('SALES_INVOICE')}>
                <FilePlus2 size={16} aria-hidden="true" /> {L('New invoice', 'নতুন চালান')}
              </button>
            </>
          ) : null
        }
      />

      <section
        aria-label={L('Sales & receivables snapshot', 'বিক্রয় ও প্রাপ্য সংক্ষেপ')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryMetrics.map((metric) => {
          const Icon = metric.icon;
          const resolvedTab = metric.targetTab === 'AGEING' && !canViewReports ? 'INVOICES' : metric.targetTab;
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

      {policy && !policy.canPost ? (
        <div role="alert" className="flex items-start gap-2 rounded-ql border border-ql-warning/35 bg-ql-warning-soft px-3.5 py-2.5 text-[13px] text-ql-ink">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-ql-warning" aria-hidden="true" />
          <div>
            <p className="font-semibold">{L('Sales posting is blocked pending tax-policy approval', 'কর-নীতি অনুমোদনের আগে বিক্রয় পোস্টিং বন্ধ')}</p>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ql-ink-muted">{policy.blockingReason ?? L('Record reviewer approval for the exact rule-pack version.', 'সঠিক রুল-প্যাক সংস্করণের জন্য পর্যালোচকের অনুমোদন সংরক্ষণ করুন।')}</p>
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

      {tab === 'QUOTATIONS' ? (
        selectedDocument ? (
          <DocumentDetailPanel
            companyId={companyId}
            document={selectedDocument}
            canCreateDraft={canCreateDraft}
            canPost={canPost}
            canApprove={canApprove}
            canReverse={canReverse}
            onBack={closeDocument}
            onEdit={() => {
              setEditingDocument(selectedDocument);
              setNewDocType(selectedDocument.docType);
              setTab('NEW');
            }}
            onChanged={onDocumentChanged}
            onNewReceipt={onRecordReceipt}
          />
        ) : (
          <DocumentListPanel
            companyId={companyId}
            docType="SALES_QUOTATION"
            canCreate={canCreateDraft}
            onOpen={openDocument}
            onNew={() => openNewInvoice('SALES_QUOTATION')}
            refreshKey={refreshKey}
          />
        )
      ) : null}

      {tab === 'INVOICES' ? (
        selectedDocument ? (
          <DocumentDetailPanel
            companyId={companyId}
            document={selectedDocument}
            canCreateDraft={canCreateDraft}
            canPost={canPost}
            canApprove={canApprove}
            canReverse={canReverse}
            onBack={closeDocument}
            onEdit={() => {
              setEditingDocument(selectedDocument);
              setNewDocType(selectedDocument.docType);
              setTab('NEW');
            }}
            onChanged={onDocumentChanged}
            onNewReceipt={onRecordReceipt}
          />
        ) : (
          <DocumentListPanel
            companyId={companyId}
            docType="SALES_INVOICE"
            canCreate={canCreateDraft}
            onOpen={openDocument}
            onNew={() => openNewInvoice('SALES_INVOICE')}
            refreshKey={refreshKey}
          />
        )
      ) : null}

      {tab === 'NEW' ? (
        <InvoiceFormPanel
          key={editingDocument?.id ?? `new-${newDocType}`}
          companyId={companyId}
          refs={refs}
          docType={editingDocument?.docType ?? newDocType}
          initialDocument={editingDocument}
          onSaved={(document) => {
            setSelectedDocument(document);
            setTab(
              document.docType === 'CREDIT_NOTE'
                ? 'CREDIT_NOTES'
                : document.docType === 'SALES_QUOTATION' || document.docType === 'PROFORMA_INVOICE'
                  ? 'QUOTATIONS'
                  : 'INVOICES',
            );
            setSearchParams({ document: document.id });
            setRefreshKey((value) => value + 1);
          }}
          onCancel={() => selectTab('INVOICES')}
        />
      ) : null}

      {tab === 'CREDIT_NOTES' ? (
        selectedDocument ? (
          <DocumentDetailPanel
            companyId={companyId}
            document={selectedDocument}
            canCreateDraft={canCreateDraft}
            canPost={canPost}
            canApprove={canApprove}
            canReverse={canReverse}
            onBack={closeDocument}
            onEdit={() => {
              setEditingDocument(selectedDocument);
              setCreditFormOpen(true);
            }}
            onChanged={onDocumentChanged}
            onNewReceipt={onRecordReceipt}
          />
        ) : creditFormOpen ? (
          <InvoiceFormPanel
            key={editingDocument?.id ?? 'new-credit'}
            companyId={companyId}
            refs={refs}
            docType="CREDIT_NOTE"
            initialDocument={editingDocument}
            onSaved={(document) => {
              setCreditFormOpen(false);
              setSelectedDocument(document);
              setTab('CREDIT_NOTES');
              setSearchParams({ document: document.id });
              setRefreshKey((value) => value + 1);
            }}
            onCancel={() => {
              setCreditFormOpen(false);
              setEditingDocument(null);
            }}
          />
        ) : (
          <DocumentListPanel
            companyId={companyId}
            docType="CREDIT_NOTE"
            canCreate={canCreateDraft}
            onOpen={openDocument}
            onNew={openNewCredit}
            refreshKey={refreshKey}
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

      <footer className="rounded-ql-card border border-ql-border bg-ql-surface-muted px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ql-ink-muted">
        <span className="font-semibold text-ql-ink">
          {L('Billing & VAT guidance:', 'বিলিং ও ভ্যাট নির্দেশিকা:')}
        </span>{' '}
        {experienceMode === 'accountant'
          ? L(
              'Posted invoices assign sequential Mushak 6.3 serials and post output VAT to Mushak 9.1 Note 4. Corporate buyers deducting VDS or AIT can be settled cleanly in Receipts with Mushak 6.6.',
              'পোস্টকৃত চালানে ধারাবাহিক মূসক ৬.৩ সিরিয়াল বরাদ্দ হয় এবং আউটপুট ভ্যাট মূসক ৯.১ নোট ৪-এ যুক্ত হয়। কর্পোরেট ক্রেতা ভিডিএস বা এআইটি কাটলে রিসিটে মূসক ৬.৬ সহ সমন্বয় করুন।',
            )
          : experienceMode === 'cfo'
            ? L(
                'Monitor net collectible cash after corporate VDS/AIT deductions, track export zero-rating to claim refundable VAT, and review customer credit exposure before shipping.',
                'কর্পোরেট ভিডিএস/এআইটি বাদে নিট আদায়যোগ্য নগদ দেখুন, রপ্তানির শূন্য-হারে ভ্যাট রিফান্ড নিশ্চিত করুন এবং সরবরাহের আগে ক্রেতার ঋণসীমা যাচাই করুন।',
              )
            : L(
                'Start from a quotation or go straight to a tax invoice. If your customer is a corporate or government office, preview their VDS and AIT deductions right inside the invoice form.',
                'কোটেশন থেকে শুরু করুন অথবা সরাসরি কর চালান তৈরি করুন। ক্রেতা কর্পোরেট বা সরকারি প্রতিষ্ঠান হলে চালান ফর্মেই ভিডিএস ও এআইটি কর্তনের পূর্বাভাস দেখুন।',
              )}
      </footer>
    </div>
  );
}

