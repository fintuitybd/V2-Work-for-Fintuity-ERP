import { useQuery } from '@tanstack/react-query';
import { Download, FilePlus2, Search } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import {
  DataGrid,
  SlideOverDrawer,
  StatusPill,
  type DataGridColumn,
  type DataGridSort,
} from '../../components/precision';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import {
  salesApi,
  type SalesDocumentSort,
  type SalesDocumentSummary,
  type SalesDocumentType,
  type SalesSettlementFilter,
} from '../../sales/api';
import { DocumentDetailPanel } from './DocumentDetailPanel';
import { SalesSummarySection } from './SalesSummarySection';
import {
  salesDocumentOptions,
  salesDocumentPath,
  salesDocumentRedirect,
  salesPaths,
  useSalesChanges,
} from './salesWorkstation';
import { docTypeLabel, todayIso } from './salesUi';

const PAGE_SIZE = 25;
const STATUS_TABS = [
  { id: 'ALL', en: 'All', bn: 'সব' },
  { id: 'DRAFT', en: 'Draft', bn: 'খসড়া' },
  { id: 'AWAITING_PAYMENT', en: 'Awaiting Payment', bn: 'পরিশোধের অপেক্ষায়' },
  { id: 'OVERDUE', en: 'Overdue', bn: 'মেয়াদোত্তীর্ণ' },
  { id: 'PAID', en: 'Paid', bn: 'পরিশোধিত' },
] as const;

type StatusTab = (typeof STATUS_TABS)[number]['id'];

export function salesSettlementLabel(
  row: SalesDocumentSummary,
  asOf: string,
): StatusTab | 'APPROVED' | 'POSTED' | 'CONVERTED' | 'REVERSED' {
  if (row.outstandingPoisha == null) return row.status;
  if (BigInt(row.outstandingPoisha) <= 0n) return 'PAID';
  return row.dueDate < asOf ? 'OVERDUE' : 'AWAITING_PAYMENT';
}

const extraStatus = {
  APPROVED: ['Approved', 'অনুমোদিত'],
  POSTED: ['Posted', 'পোস্ট করা হয়েছে'],
  CONVERTED: ['Converted', 'রূপান্তরিত'],
  REVERSED: ['Reversed', 'বিপরীত এন্ট্রি হয়েছে'],
} as const;

export function salesCsv(rows: readonly SalesDocumentSummary[], headings: readonly string[]) {
  const cell = (input: string) => {
    const safe = /^[\t\r\n ]*[=+@-]/.test(input) ? `'${input}` : input;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    headings,
    ...rows.map((row) => [
      row.documentNo ?? '',
      row.partyNameEn,
      row.docDate,
      row.dueDate,
      row.grossBdt,
      row.outstandingBdt ?? '',
      row.status,
    ]),
  ]
    .map((row) => row.map(cell).join(','))
    .join('\r\n');
}

interface SalesDocumentsViewProps {
  base: string;
  documentId?: string;
  title: string;
  types: readonly SalesDocumentType[];
  newPath: string;
  newLabel: string;
  invoiceStatuses?: boolean;
}

export function SalesDocumentsView({
  base,
  documentId,
  title,
  types,
  newPath,
  newLabel,
  invoiceStatuses = false,
}: SalesDocumentsViewProps) {
  const auth = useAuth();
  const { locale, money } = usePreferences();
  const companyId = auth.activeCompany?.id ?? '';
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const navigate = useNavigate();
  const location = useLocation();
  const changeSales = useSalesChanges(companyId);
  const canCreate = auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canExport = auth.hasCompanyPermission('EXPORT_DATA');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [settlement, setSettlement] = useState<StatusTab>('ALL');
  const statusId = useId();
  const [sort, setSort] = useState<DataGridSort | null>({ columnId: 'date', direction: 'desc' });
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const asOf = todayIso();
  const offset = page * PAGE_SIZE;
  const options = {
    types: types.join(','),
    settlement: settlement === 'ALL' ? undefined : (settlement as SalesSettlementFilter),
    asOf,
    search: search || undefined,
    sort: sort?.columnId as SalesDocumentSort | undefined,
    direction: sort?.direction,
    limit: PAGE_SIZE,
    offset,
  };
  const list = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'documents', options],
    queryFn: () => salesApi.documents(companyId, options),
    enabled: Boolean(companyId),
  });
  const summary = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'summary', asOf],
    queryFn: () => salesApi.summary(companyId, asOf),
    enabled: Boolean(companyId && invoiceStatuses && canViewReports),
  });
  const detail = useQuery(salesDocumentOptions(companyId, documentId, asOf));
  const bankAccounts = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'receipt-accounts'],
    queryFn: async () => (await import('../../setup/api')).setupApi.bankAccounts(companyId),
    enabled: Boolean(
      companyId &&
      documentId &&
      canPost &&
      detail.data?.docType === 'SALES_INVOICE' &&
      detail.data.status === 'POSTED' &&
      (detail.data.arOutstandingPoisha ?? '0') !== '0',
    ),
  });
  const rows = list.data?.entries ?? [];
  const total = list.data?.total;
  useEffect(() => {
    if (total == null) return;
    const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
    if (page > lastPage) {
      setPage(lastPage);
      setSelection(new Set());
    }
  }, [page, total]);
  const count = new Intl.NumberFormat(locale);
  const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const date = (value: string) => dates.format(new Date(`${value}T00:00:00Z`));
  const amount = (minor: string | null) => (minor == null ? '—' : money(BigInt(minor)));

  const columns: DataGridColumn<SalesDocumentSummary>[] = [
    {
      id: 'number',
      header: L('Document', 'ডকুমেন্ট'),
      sortable: true,
      hideable: false,
      width: 'minmax(145px, 1.1fr)',
      cell: (row) => (
        <div className="min-w-0">
          <span className="ql-num block truncate font-semibold">{row.documentNo ?? L('Draft', 'খসড়া')}</span>
          <span className="block truncate text-[12px] text-ql-ink-muted">{docTypeLabel(row.docType, locale)}</span>
        </div>
      ),
    },
    {
      id: 'customer',
      header: L('Customer', 'গ্রাহক'),
      sortable: true,
      width: 'minmax(150px, 1.4fr)',
      cell: (row) => <span className="truncate">{L(row.partyNameEn, row.partyNameBn || row.partyNameEn)}</span>,
    },
    {
      id: 'date',
      header: L('Date', 'তারিখ'),
      sortable: true,
      width: 'minmax(108px, 0.8fr)',
      cell: (row) => <span className="ql-num">{date(row.docDate)}</span>,
    },
    ...(invoiceStatuses
      ? [
          {
            id: 'dueDate',
            header: L('Due date', 'নির্ধারিত তারিখ'),
            sortable: true,
            width: 'minmax(108px, 0.8fr)',
            cell: (row: SalesDocumentSummary) => <span className="ql-num">{date(row.dueDate)}</span>,
          },
        ]
      : []),
    {
      id: 'status',
      header: L('Status', 'অবস্থা'),
      width: 'minmax(120px, 0.9fr)',
      cell: (row) => {
        const status = salesSettlementLabel(row, asOf);
        const options = STATUS_TABS.find((tab) => tab.id === status);
        const [en, bn] = extraStatus[status as keyof typeof extraStatus] ?? extraStatus.POSTED;
        const label = options ? L(options.en, options.bn) : L(en, bn);
        return (
          <StatusPill size="sm" status={status === 'AWAITING_PAYMENT' ? 'PENDING' : status}>
            {label}
          </StatusPill>
        );
      },
    },
    {
      id: 'gross',
      header: L('Total', 'মোট'),
      sortable: true,
      numeric: true,
      width: 'minmax(105px, 0.8fr)',
      cell: (row) => <span className="ql-num">{amount(row.grossPoisha)}</span>,
    },
    ...(invoiceStatuses
      ? [
          {
            id: 'outstanding',
            header: L('Balance', 'বকেয়া'),
            sortable: true,
            numeric: true,
            width: 'minmax(105px, 0.8fr)',
            cell: (row: SalesDocumentSummary) => <span className="ql-num">{amount(row.outstandingPoisha)}</span>,
          },
        ]
      : []),
  ];
  const resetPage = () => {
    setPage(0);
    setSelection(new Set());
  };
  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    setSearch(text.trim());
    resetPage();
  };
  const movePage = (next: number) => {
    setPage(next);
    setSelection(new Set());
  };
  const exportSelection = () => {
    const chosen = rows.filter((row) => selection.has(row.id));
    if (!chosen.length) return;
    const headings = [
      L('Document', 'ডকুমেন্ট'),
      L('Customer', 'গ্রাহক'),
      L('Date', 'তারিখ'),
      L('Due date', 'নির্ধারিত তারিখ'),
      L('Total', 'মোট'),
      L('Balance', 'বকেয়া'),
      L('Status', 'অবস্থা'),
    ];
    const href = URL.createObjectURL(
      new Blob(['\uFEFF', salesCsv(chosen, headings)], { type: 'text/csv;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = href;
    link.download = 'sales-selection.csv';
    link.click();
    URL.revokeObjectURL(href);
  };

  const closeDrawer = () => {
    if (location.state?.salesList) navigate(-1);
    else navigate(base, { replace: true });
  };

  const redirect = detail.data && salesDocumentRedirect(detail.data, location.pathname);
  if (redirect) return <Navigate to={{ pathname: redirect, search: location.search }} state={location.state} replace />;

  return (
    <div className="min-w-0 space-y-4">
      {invoiceStatuses && canViewReports ? (
        <SalesSummarySection
          summary={summary.data?.summary ?? null}
          loading={summary.isPending}
          error={summary.isError ? L('Could not load the sales summary.', 'বিক্রয় সারসংক্ষেপ লোড করা যায়নি।') : null}
          locale={locale}
          onRetry={() => void summary.refetch()}
        />
      ) : null}
      <section aria-label={title} className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ql-ink">{title}</h2>
          {canCreate ? (
            <Link to={newPath} className="ql-btn ql-btn-primary ql-btn-sm">
              <FilePlus2 size={15} aria-hidden="true" /> {newLabel}
            </Link>
          ) : null}
        </div>
        {invoiceStatuses ? (
          <div
            role="tablist"
            aria-label={L('Invoice status', 'চালানের অবস্থা')}
            onKeyDown={(event) => {
              const current = STATUS_TABS.findIndex((tab) => tab.id === settlement);
              const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
              const nextIndex =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? STATUS_TABS.length - 1
                    : event.key === 'ArrowLeft'
                      ? (current + STATUS_TABS.length + (rtl ? 1 : -1)) % STATUS_TABS.length
                      : event.key === 'ArrowRight'
                        ? (current + STATUS_TABS.length + (rtl ? -1 : 1)) % STATUS_TABS.length
                        : null;
              if (nextIndex == null) return;
              event.preventDefault();
              const target = STATUS_TABS[nextIndex]!;
              setSettlement(target.id);
              resetPage();
              document.getElementById(`${statusId}-${target.id}`)?.focus();
            }}
            className="flex flex-wrap gap-1 rounded-ql-control border border-ql-border bg-ql-surface-muted p-1"
          >
            {STATUS_TABS.map((tab) => (
              <button
                className={`rounded-ql-control border px-2.5 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${settlement === tab.id ? 'border-ql-border-strong bg-ql-surface text-ql-ink' : 'border-transparent text-ql-ink-muted hover:bg-ql-surface'}`}
                key={tab.id}
                type="button"
                role="tab"
                id={`${statusId}-${tab.id}`}
                aria-selected={settlement === tab.id}
                aria-controls={statusId}
                tabIndex={settlement === tab.id ? 0 : -1}
                onClick={() => {
                  setSettlement(tab.id);
                  resetPage();
                }}
              >
                {L(tab.en, tab.bn)}
              </button>
            ))}
          </div>
        ) : null}
        <div
          className="min-w-0 space-y-2"
          id={invoiceStatuses ? statusId : undefined}
          role={invoiceStatuses ? 'tabpanel' : undefined}
          aria-labelledby={invoiceStatuses ? `${statusId}-${settlement}` : undefined}
        >
          <DataGrid
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            ariaLabel={title}
            rowHeight={42}
            containerHeight={460}
            loading={list.isPending}
            error={list.isError ? L('Could not load sales documents.', 'বিক্রয় ডকুমেন্ট লোড করা যায়নি।') : null}
            onRetry={() => void list.refetch()}
            retryLabel={L('Retry', 'আবার চেষ্টা করুন')}
            emptyTitle={L('No matching documents', 'মিল আছে এমন ডকুমেন্ট নেই')}
            emptyDescription={L(
              'Change the search or filters to find a document.',
              'ডকুমেন্ট খুঁজতে অনুসন্ধান বা ফিল্টার বদলান।',
            )}
            sort={sort}
            manualSorting
            onSortChange={(next) => {
              setSort(next);
              resetPage();
            }}
            columnsLabel={L('Visible columns', 'দৃশ্যমান কলাম')}
            columnsButtonLabel={L('Columns', 'কলাম')}
            selectionCountLabel={(selected) =>
              L(`${count.format(selected)} selected`, `${count.format(selected)}টি নির্বাচিত`)
            }
            clearSelectionLabel={L('Clear', 'মুছুন')}
            selectAllRowsLabel={L('Select all visible rows', 'দৃশ্যমান সব সারি নির্বাচন করুন')}
            selectRowLabel={(row) =>
              L(`Select row ${count.format(row)}`, `${count.format(row)} নম্বর সারি নির্বাচন করুন`)
            }
            selectable={canExport}
            selectedRowKeys={selection}
            onSelectedRowKeysChange={setSelection}
            onRowOpen={(row) => navigate(`${base}/${encodeURIComponent(row.id)}`, { state: { salesList: base } })}
            bulkActions={
              canExport ? (
                <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" onClick={exportSelection}>
                  <Download size={14} aria-hidden="true" /> {L('Export selected', 'নির্বাচিতগুলো রপ্তানি করুন')}
                </button>
              ) : null
            }
            filterBar={
              <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2" onSubmit={handleSearch}>
                <input
                  className="ql-input min-w-0 flex-1 text-[13px]"
                  type="search"
                  value={text}
                  maxLength={100}
                  onChange={(event) => {
                    setText(event.target.value);
                    if (!event.target.value) {
                      setSearch('');
                      resetPage();
                    }
                  }}
                  placeholder={L('Document number or customer', 'ডকুমেন্ট নম্বর বা গ্রাহক')}
                  aria-label={L('Search documents', 'ডকুমেন্ট খুঁজুন')}
                />
                <button type="submit" className="ql-btn ql-btn-secondary ql-btn-sm">
                  <Search size={14} aria-hidden="true" /> {L('Search', 'খুঁজুন')}
                </button>
              </form>
            }
          />
          {total != null && total > 0 ? (
            <nav
              className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-ql-ink-muted"
              aria-label={L('Sales document pages', 'বিক্রয় ডকুমেন্ট পৃষ্ঠা')}
            >
              <span className="ql-num">
                {L(
                  `${count.format(offset + 1)}–${count.format(Math.min(offset + PAGE_SIZE, total))} of ${count.format(total)}`,
                  `${count.format(total)}টির মধ্যে ${count.format(offset + 1)}–${count.format(Math.min(offset + PAGE_SIZE, total))}`,
                )}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                  disabled={!page || list.isFetching}
                  onClick={() => movePage(page - 1)}
                >
                  {L('Previous', 'আগের পৃষ্ঠা')}
                </button>
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                  disabled={offset + PAGE_SIZE >= total || list.isFetching}
                  onClick={() => movePage(page + 1)}
                >
                  {L('Next', 'পরের পৃষ্ঠা')}
                </button>
              </div>
            </nav>
          ) : null}
        </div>
      </section>
      <SlideOverDrawer
        open={Boolean(documentId)}
        onOpenChange={(open) => {
          if (!open) closeDrawer();
        }}
        size="lg"
        title={detail.data?.documentNo ?? L('Sales document', 'বিক্রয় ডকুমেন্ট')}
        closeLabel={L('Close document', 'ডকুমেন্ট বন্ধ করুন')}
      >
        {detail.isPending ? <div aria-busy="true" className="ql-skeleton h-48 w-full" /> : null}
        {detail.isError ? (
          <div role="alert" className="space-y-2 text-sm text-ql-ink">
            <p>{L('Could not load this document.', 'এই ডকুমেন্ট লোড করা যায়নি।')}</p>
            <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" onClick={() => void detail.refetch()}>
              {L('Retry', 'আবার চেষ্টা করুন')}
            </button>
          </div>
        ) : null}
        {detail.data ? (
          <DocumentDetailPanel
            key={detail.data.id}
            companyId={companyId}
            document={detail.data}
            canCreateDraft={canCreate}
            canPost={canPost}
            canApprove={auth.hasCompanyPermission('APPROVE_HIGH_VALUE')}
            canReverse={auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL')}
            bankAccounts={bankAccounts.data?.bankAccounts ?? []}
            bankLookupState={
              bankAccounts.isError ? 'error' : bankAccounts.isPending || bankAccounts.isFetching ? 'pending' : 'ready'
            }
            onRetryBankAccounts={() => void bankAccounts.refetch()}
            onBack={closeDrawer}
            onEdit={() => navigate(`${salesDocumentPath(detail.data!)}/edit`)}
            onChanged={(updated) => {
              changeSales(updated);
              if (updated.id !== documentId) navigate(salesDocumentPath(updated), { replace: true });
            }}
            onNewReceipt={(document) =>
              navigate(salesPaths.receipts, {
                state: { receiptPartyId: document.partyId, receiptInvoiceId: document.id },
              })
            }
            onReceiptRecorded={() => changeSales()}
          />
        ) : null}
      </SlideOverDrawer>
    </div>
  );
}
