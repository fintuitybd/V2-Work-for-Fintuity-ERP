import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileText, RefreshCw, Search, X } from 'lucide-react';
import type { PurchaseDocumentStatus, PurchaseDocumentSummary, PurchaseDocumentType } from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { DataTableContainer } from '../../components/ui/DataTable';
import { toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS } from '../setup/setupUi';
import { ColumnPicker, SavedViews, loadVisibleColumns, saveVisibleColumns } from '../tables/TableControls';
import { EmptyState, SectionCard, TERRA_THEAD_ROW_CLASS, daysOverdueCount, docTypeLabel, formatDate, statusChip, thLabelClass } from './purchasesUi';

const ALL_COLUMNS = ['document', 'supplier', 'supplierInvoice', 'date', 'due', 'gross', 'outstanding', 'status'] as const;
type ColumnKey = (typeof ALL_COLUMNS)[number];

export function PurchaseListPanel({
  companyId,
  refreshKey,
  onSelect,
  onCreate,
}: {
  companyId: string;
  refreshKey: number;
  onSelect: (documentId: string) => void;
  onCreate: (type: PurchaseDocumentType) => void;
}) {
  const [entries, setEntries] = useState<PurchaseDocumentSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [type, setType] = useState<'' | PurchaseDocumentType>('');
  const [status, setStatus] = useState<'' | PurchaseDocumentStatus>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(() =>
    loadVisibleColumns('purchase-documents', ALL_COLUMNS),
  );
  const limit = 25;
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const columnLabels = useMemo<Record<ColumnKey, string>>(
    () => ({
      document: L('Document', 'ডকুমেন্ট'),
      supplier: L('Supplier', 'সরবরাহকারী'),
      supplierInvoice: L('Supplier invoice', 'সরবরাহকারীর চালান'),
      date: L('Date', 'তারিখ'),
      due: L('Due', 'পরিশোধ'),
      gross: L('Gross BDT', 'মোট বিডিটি'),
      outstanding: L('Outstanding', 'বাকি'),
      status: L('Status', 'স্ট্যাটাস'),
    }),
    [L],
  );
  const visibleSet = useMemo(() => new Set(visibleColumns), [visibleColumns]);
  const currentViewState = useMemo(() => ({ type, status, search }), [search, status, type]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await purchaseApi.documents(companyId, {
        ...(type ? { type } : {}),
        ...(status ? { status } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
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
  }, [companyId, type, status, search, offset]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const page = Math.floor(offset / limit) + 1;
  const pages = Math.max(1, Math.ceil(total / limit));

  const typeFilters: Array<{ value: '' | PurchaseDocumentType; label: string }> = [
    { value: '', label: L('All types', 'সব ধরন') },
    { value: 'PURCHASE_BILL', label: L('Bills', 'বিল') },
    { value: 'IMPORT_BOE', label: L('Import BoE', 'আমদানি বিওই') },
    { value: 'DEBIT_NOTE', label: L('Debit notes', 'ডেবিট নোট') },
    { value: 'EXPENSE_VOUCHER', label: L('Expenses', 'ব্যয়') },
  ];

  const statusFilters: Array<{ value: '' | PurchaseDocumentStatus; label: string }> = [
    { value: '', label: L('All', 'সব') },
    { value: 'DRAFT', label: L('Draft', 'খসড়া') },
    { value: 'POSTED', label: L('Posted', 'পোস্টেড') },
    { value: 'REVERSED', label: L('Reversed', 'বাতিল') },
  ];

  return (
    <SectionCard
      title={L('Bills & payables', 'বিল ও প্রদেয়')}
      action={
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ql-btn ql-btn-secondary min-h-10 text-[12.5px]" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
          <button type="button" className="ql-btn ql-btn-secondary min-h-10 text-[13px]" onClick={() => onCreate('EXPENSE_VOUCHER')}>
            <FileText size={15} /> {L('Expense voucher', 'ব্যয় ভাউচার')}
          </button>
          <button type="button" className="ql-btn ql-btn-primary min-h-10 text-[13px]" onClick={() => onCreate('PURCHASE_BILL')}>
            <FileText size={15} /> {L('New supplier bill', 'নতুন সরবরাহকারী বিল')}
          </button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ql-border pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="ql-seg flex-wrap" role="group" aria-label={L('Filter by document type', 'ডকুমেন্টের ধরন অনুযায়ী ফিল্টার')}>
            {typeFilters.map((entry) => (
              <button
                key={entry.value || 'ALL_TYPES'}
                type="button"
                data-active={type === entry.value}
                onClick={() => {
                  setType(entry.value);
                  setOffset(0);
                }}
                className="ql-seg-item"
              >
                {entry.label}
              </button>
            ))}
          </div>
          <div className="ql-seg flex-wrap" role="group" aria-label={L('Filter by status', 'স্ট্যাটাস অনুযায়ী ফিল্টার')}>
            {statusFilters.map((entry) => (
              <button
                key={entry.value || 'ALL_STATUS'}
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
        </div>

        <label className="relative block min-w-[220px] flex-1 sm:max-w-[290px]">
          <span className="sr-only">{L('Search purchase documents', 'ক্রয় ডকুমেন্ট খুঁজুন')}</span>
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted" />
          <input
            className={`${INPUT_CLASS} min-h-10 pl-9 pr-8`}
            placeholder={L('Bill, supplier invoice or vendor…', 'বিল, চালান বা সরবরাহকারী…')}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }}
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
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ql-border/75 pt-3">
        <SavedViews
          storageKey="purchase-documents"
          currentState={currentViewState}
          onApply={(state) => {
            setType((state.type ?? '') as '' | PurchaseDocumentType);
            setStatus((state.status ?? '') as '' | PurchaseDocumentStatus);
            setSearch(state.search ?? '');
            setOffset(0);
          }}
        />
        <ColumnPicker
          columns={ALL_COLUMNS.map((key) => ({ key, label: columnLabels[key] }))}
          visible={visibleColumns}
          onChange={(next) => {
            setVisibleColumns(next);
            saveVisibleColumns('purchase-documents', next);
          }}
        />
      </div>

      {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}

      <div className="mt-4">
        {loading && entries.length === 0 ? (
          <div className="space-y-2.5" aria-busy="true" aria-label={L('Loading purchase documents', 'ক্রয় ডকুমেন্ট লোড হচ্ছে')}>
            <div className="ql-skeleton h-10 w-full rounded-ql-control" />
            <div className="ql-skeleton h-12 w-full rounded-ql-control" />
            <div className="ql-skeleton h-12 w-full rounded-ql-control" />
          </div>
        ) : entries.length === 0 ? (
          <EmptyState
            title={L('No purchase documents match', 'কোনো ক্রয় ডকুমেন্ট পাওয়া যায়নি')}
            hint={L(
              'Create a supplier bill or expense voucher to get started. Saved drafts remain available here for review before posting.',
              'শুরু করতে একটি সরবরাহকারী বিল বা ব্যয় ভাউচার তৈরি করুন। সংরক্ষিত খসড়া পোস্ট করার আগে এখানে পর্যালোচনা করা যায়।',
            )}
          />
        ) : (
          <DataTableContainer
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                <span className="ql-num">
                  {total} {L('document(s)', 'ডকুমেন্ট')} · {L('page', 'পৃষ্ঠা')} {page}/{pages}
                </span>
                {total > limit ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                      disabled={offset === 0}
                      onClick={() => setOffset(Math.max(0, offset - limit))}
                    >
                      {L('Previous', 'পূর্ববর্তী')}
                    </button>
                    <span className="ql-num inline-flex h-9 min-w-9 items-center justify-center rounded-ql-control border border-ql-border bg-ql-surface px-2 font-semibold text-ql-ink">
                      {page}
                    </span>
                    <button
                      type="button"
                      className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                      disabled={offset + limit >= total}
                      onClick={() => setOffset(offset + limit)}
                    >
                      {L('Next', 'পরবর্তী')}
                    </button>
                  </div>
                ) : null}
              </div>
            }
          >
            <table className="ql-table w-full min-w-[900px] text-[13px]">
              <caption className="sr-only">{L('Purchase documents and supplier bills', 'ক্রয় ডকুমেন্ট ও সরবরাহকারী বিল')}</caption>
              <thead>
                <tr className={TERRA_THEAD_ROW_CLASS}>
                  {visibleSet.has('document') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.document}</th> : null}
                  {visibleSet.has('supplier') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.supplier}</th> : null}
                  {visibleSet.has('supplierInvoice') ? <th scope="col" className={thLabelClass(locale)}>{columnLabels.supplierInvoice}</th> : null}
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
                      onClick={() => onSelect(entry.id)}
                      onKeyDown={(event) => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          onSelect(entry.id);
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
                              onSelect(entry.id);
                            }}
                            className="ql-num text-left font-semibold text-ql-brand underline-offset-2 hover:text-ql-accent hover:underline"
                          >
                            {entry.documentNo ?? L('Draft', 'খসড়া')}
                          </button>
                          <p className="mt-0.5 text-[12px] text-ql-ink-muted">{docTypeLabel(entry.docType, locale)}</p>
                        </td>
                      ) : null}
                      {visibleSet.has('supplier') ? (
                        <td>
                          <p className="font-medium text-ql-ink">{entry.partyNameEn}</p>
                          <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">{entry.partyCode}</p>
                          {entry.supplierTinMissing ? (
                            <span className="mt-1 inline-flex items-center gap-1 text-[12px] text-ql-warning">
                              <AlertTriangle size={12} /> {L('e-TIN missing', 'ই-টিআইএন অনুপস্থিত')}
                            </span>
                          ) : null}
                        </td>
                      ) : null}
                      {visibleSet.has('supplierInvoice') ? <td className="ql-num text-[12px] text-ql-ink-muted">{entry.supplierInvoiceNo}</td> : null}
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
                      {visibleSet.has('status') ? <td>{statusChip(entry.status, locale)}</td> : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </div>
    </SectionCard>
  );
}
