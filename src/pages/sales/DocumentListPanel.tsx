import { useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2, RefreshCw, Search, X } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { salesApi, type SalesDocumentStatus, type SalesDocumentSummary, type SalesDocumentType } from '../../sales/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import {
  ColumnPicker,
  SavedViews,
  loadVisibleColumns,
  saveVisibleColumns,
} from '../tables/TableControls';
import { EmptyState, SALES_INPUT, StatusChip, TERRA_THEAD_ROW_CLASS, daysOverdueCount, formatDate, thLabelClass } from './salesUi';

const ALL_COLUMNS = ['document', 'customer', 'date', 'due', 'gross', 'outstanding', 'status'] as const;
type ColumnKey = (typeof ALL_COLUMNS)[number];

export function DocumentListPanel({
  companyId,
  docType,
  canCreate,
  onOpen,
  onNew,
  refreshKey,
}: {
  companyId: string;
  docType: SalesDocumentType;
  canCreate: boolean;
  onOpen: (documentId: string) => void;
  onNew: () => void;
  refreshKey: number;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [status, setStatus] = useState<SalesDocumentStatus | ''>('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const [entries, setEntries] = useState<SalesDocumentSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(() =>
    loadVisibleColumns('sales-documents', ALL_COLUMNS),
  );
  const columnLabels = useMemo<Record<ColumnKey, string>>(
    () => ({
      document: L('Document', 'ডকুমেন্ট'),
      customer: L('Customer', 'গ্রাহক'),
      date: L('Date', 'তারিখ'),
      due: L('Due', 'পরিশোধ'),
      gross: L('Gross', 'মোট'),
      outstanding: L('Outstanding', 'বাকি'),
      status: L('Status', 'স্ট্যাটাস'),
    }),
    [L],
  );
  const visibleSet = useMemo(() => new Set(visibleColumns), [visibleColumns]);
  const currentViewState = useMemo(
    () => ({ status, from, to, search }),
    [from, search, status, to],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await salesApi.documents(companyId, {
        type: docType,
        ...(status ? { status } : {}),
        ...(search ? { search } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        limit,
        offset,
      });
      setEntries(response.entries);
      setTotal(response.total);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, docType, from, offset, search, status, to]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));
  const isQuotation = docType === 'SALES_QUOTATION' || docType === 'PROFORMA_INVOICE';
  const isCredit = docType === 'CREDIT_NOTE';

  const statusFilters: Array<{ value: SalesDocumentStatus | ''; label: string }> = [
    { value: '', label: L('All', 'সব') },
    { value: 'DRAFT', label: L('Draft', 'খসড়া') },
    { value: 'APPROVED', label: L('Approved', 'অনুমোদিত') },
    { value: 'POSTED', label: L('Posted', 'পোস্টেড') },
    { value: 'REVERSED', label: L('Reversed', 'বাতিল') },
  ];

  return (
    <section className="ql-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
            {isQuotation
              ? L('Quotations & proforma invoices', 'কোটেশন ও প্রোফর্মা চালান')
              : isCredit
                ? L('Credit notes (Mushak 6.7)', 'ক্রেডিট নোট (মূসক ৬.৭)')
                : L('Sales invoices', 'বিক্রয় চালান')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {isQuotation
              ? L(
                  'Prepare commercial estimates and proforma invoices without impacting stock or accounts receivable, then convert accepted quotes into tax invoices.',
                  'মজুদ বা প্রাপ্য হিসাবে প্রভাব না ফেলে কোটেশন ও প্রোফর্মা তৈরি করুন এবং অনুমোদিত কোটেশন সরাসরি কর চালানে রূপান্তর করুন।',
                )
              : isCredit
                ? L(
                    'Credit notes have their own number and 6.7-style serial series. They never consume a 6.3 invoice serial.',
                    'ক্রেডিট নোটের নিজস্ব নম্বর ও ৬.৭-ধাঁচের সিরিজ আছে। তারা কখনও ৬.৩ চালান সিরিয়াল ব্যবহার করে না।',
                  )
                : L(
                    'Drafts persist on the server. Posted invoices create AR open items, VAT evidence and stock/COGS in one transaction.',
                    'খসড়া সার্ভারে সংরক্ষিত থাকে। পোস্টকৃত চালান এক লেনদেনে এআর ওপেন আইটেম, ভ্যাট প্রমাণ এবং স্টক/সিওজিএস তৈরি করে।',
                  )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-10 text-[12.5px]">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
          {canCreate ? (
            <button type="button" onClick={onNew} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
              <FilePlus2 size={15} />{' '}
              {isQuotation
                ? L('New quotation', 'নতুন কোটেশন')
                : isCredit
                  ? L('New credit note', 'নতুন ক্রেডিট নোট')
                  : L('New invoice', 'নতুন চালান')}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ql-border pt-4">
        <div className="ql-seg flex-wrap" role="group" aria-label={L('Filter by status', 'স্ট্যাটাস অনুযায়ী ফিল্টার')}>
          {statusFilters.map((entry) => (
            <button
              key={entry.value || 'ALL'}
              type="button"
              data-active={status === entry.value}
              onClick={() => {
                setStatus(entry.value);
                setOffset(0);
              }}
              className="ql-seg-item"
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block min-w-[210px] sm:w-[250px]">
            <span className="sr-only">{L('Search document, serial or customer', 'ডকুমেন্ট, সিরিয়াল বা গ্রাহক খুঁজুন')}</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
              className={`${SALES_INPUT} min-h-10 pl-9 pr-8 text-[13px]`}
              placeholder={L('Invoice, M63 serial or customer…', 'চালান, M63 সিরিয়াল বা গ্রাহক…')}
            />
            {search ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setOffset(0);
                }}
                aria-label={L('Clear search', 'খোঁজা মুছুন')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ql-ink-muted hover:text-ql-ink"
              >
                <X size={13} />
              </button>
            ) : null}
          </label>
          <input
            type="date"
            value={from}
            aria-label={L('From date', 'শুরুর তারিখ')}
            onChange={(event) => {
              setFrom(event.target.value);
              setOffset(0);
            }}
            className={`${SALES_INPUT} min-h-10 w-[142px] text-[13px]`}
          />
          <input
            type="date"
            value={to}
            aria-label={L('To date', 'শেষ তারিখ')}
            onChange={(event) => {
              setTo(event.target.value);
              setOffset(0);
            }}
            className={`${SALES_INPUT} min-h-10 w-[142px] text-[13px]`}
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ql-border/75 pt-3">
        <SavedViews
          storageKey={`sales-${docType}`}
          currentState={currentViewState}
          onApply={(state) => {
            setStatus((state.status ?? '') as SalesDocumentStatus | '');
            setFrom(state.from ?? '');
            setTo(state.to ?? '');
            setSearch(state.search ?? '');
            setOffset(0);
          }}
        />
        <ColumnPicker
          columns={ALL_COLUMNS.map((key) => ({ key, label: columnLabels[key] }))}
          visible={visibleColumns}
          onChange={(next) => {
            setVisibleColumns(next);
            saveVisibleColumns('sales-documents', next);
          }}
        />
      </div>

      {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}

      {loading && entries.length === 0 ? (
        <div className="mt-4 space-y-2.5" aria-busy="true" aria-label={L('Loading sales documents', 'বিক্রয় ডকুমেন্ট লোড হচ্ছে')}>
          <div className="ql-skeleton h-10 w-full rounded-ql-control" />
          <div className="ql-skeleton h-12 w-full rounded-ql-control" />
          <div className="ql-skeleton h-12 w-full rounded-ql-control" />
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title={
              isQuotation
                ? L('No quotations yet', 'এখনও কোনো কোটেশন নেই')
                : isCredit
                  ? L('No credit notes yet', 'এখনও কোনো ক্রেডিট নোট নেই')
                  : L('No sales invoices yet', 'এখনও কোনো বিক্রয় চালান নেই')
            }
            hint={L(
              'Create a draft, review the VAT breakdown and credit position, and post it when ready.',
              'খসড়া তৈরি করুন, ভ্যাট ও ঋণসীমা পর্যালোচনা করুন এবং প্রস্তুত হলে পোস্ট করুন।',
            )}
          />
        </div>
      ) : (
        <DataTableContainer
          className="mt-4"
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
              <span className="ql-num">
                {total} {L('document(s)', 'ডকুমেন্ট')} · {L('page', 'পৃষ্ঠা')} {page}/{pages}
              </span>
              {total > limit ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                    disabled={offset === 0}
                    className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                  >
                    {L('Previous', 'পূর্ববর্তী')}
                  </button>
                  <span className="ql-num inline-flex h-9 min-w-9 items-center justify-center rounded-ql-control border border-ql-border bg-ql-surface px-2 font-semibold text-ql-ink">
                    {page}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOffset(offset + limit)}
                    disabled={offset + limit >= total}
                    className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                  >
                    {L('Next', 'পরবর্তী')}
                  </button>
                </div>
              ) : null}
            </div>
          }
        >
          <table className="ql-table w-full min-w-[960px] text-[13px]">
            <caption className="sr-only">{L('Sales documents', 'বিক্রয় ডকুমেন্ট')}</caption>
            <thead>
              <tr className={TERRA_THEAD_ROW_CLASS}>
                {visibleSet.has('document') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.document}</th> : null}
                {visibleSet.has('customer') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.customer}</th> : null}
                {visibleSet.has('date') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.date}</th> : null}
                {visibleSet.has('due') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.due}</th> : null}
                {visibleSet.has('gross') ? <th scope="col" className={thLabelClass(locale, 'right')}>{columnLabels.gross}</th> : null}
                {visibleSet.has('outstanding') ? <th scope="col" className={thLabelClass(locale, 'right')}>{columnLabels.outstanding}</th> : null}
                {visibleSet.has('status') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.status}</th> : null}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const openBalance = toBigIntSafe(entry.outstandingPoisha) > 0n;
                const overdueDays = entry.status === 'POSTED' && openBalance ? daysOverdueCount(entry.dueDate) : 0;
                return (
                  <tr
                    key={entry.id}
                    tabIndex={0}
                    onClick={() => onOpen(entry.id)}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault();
                        onOpen(entry.id);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-[#FAFBF9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-accent/40 dark:hover:bg-ql-surface-muted/50"
                  >
                    {visibleSet.has('document') ? (
                      <td>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpen(entry.id);
                          }}
                          className="ql-num text-left font-semibold text-ql-brand underline-offset-2 hover:text-ql-accent hover:underline"
                        >
                          {entry.documentNo ?? L('Draft', 'খসড়া')}
                        </button>
                        <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                          {entry.statutorySerial ?? (isCredit ? L('M67 pending', 'M67 অপেক্ষমাণ') : isQuotation ? L('Estimate', 'কোটেশন') : L('M63 pending', 'M63 অপেক্ষমাণ'))}
                        </p>
                        {entry.originalDocumentNo ? (
                          <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                            {L('Against', 'বিরুদ্ধে')} <span className="ql-num font-medium">{entry.originalDocumentNo}</span>
                          </p>
                        ) : null}
                      </td>
                    ) : null}
                    {visibleSet.has('customer') ? (
                      <td>
                        <p className="font-medium text-ql-ink">{entry.partyNameEn}</p>
                        <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{entry.partyCode}</p>
                      </td>
                    ) : null}
                    {visibleSet.has('date') ? <td className="whitespace-nowrap text-ql-ink-muted">{formatDate(entry.docDate)}</td> : null}
                    {visibleSet.has('due') ? (
                      <td className="whitespace-nowrap">
                        <span className={overdueDays > 0 ? 'font-medium text-ql-danger' : 'text-ql-ink-muted'}>
                          {formatDate(entry.dueDate)}
                        </span>
                        {overdueDays > 0 ? (
                          <p className="ql-num mt-0.5 text-[12px] font-medium text-ql-danger">
                            {overdueDays} {L('days overdue', 'দিন মেয়াদোত্তীর্ণ')}
                          </p>
                        ) : null}
                      </td>
                    ) : null}
                    {visibleSet.has('gross') ? <td className="ql-num text-right font-medium text-ql-ink">{entry.grossBdt}</td> : null}
                    {visibleSet.has('outstanding') ? (
                      <td className={`ql-num text-right ${openBalance ? 'font-semibold text-ql-ink' : 'text-ql-ink-muted'}`}>
                        {entry.outstandingBdt ?? '—'}
                      </td>
                    ) : null}
                    {visibleSet.has('status') ? <td><StatusChip status={entry.status} locale={locale} /></td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </DataTableContainer>
      )}
    </section>
  );
}
