import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, FilePlus2 } from 'lucide-react';
import { useState } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/precision/DataGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { ledgerApi, type JournalSummary } from '../../ledger/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { apiErrorMessage, INPUT_CLASS } from '../setup/setupUi';
import { formatDate, PoishaText, StatusChip } from './ledgerUi';

export function JournalListPanel({
  companyId,
  refreshToken,
  canCreate,
  onOpen,
  onNew,
}: {
  companyId: string;
  refreshToken: number;
  canCreate: boolean;
  onOpen: (journalId: string) => void;
  onNew: () => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const journals = useQuery({
    queryKey: ['accounting', companyId, 'journals', refreshToken, status, from, to, offset],
    queryFn: () =>
      ledgerApi.journals(companyId, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(status ? { status: status as JournalSummary['status'] } : {}),
        limit,
        offset,
      }),
  });
  const entries = journals.data?.entries ?? [];
  const total = journals.data?.total ?? 0;
  const loading = journals.isPending;
  const error = journals.isError ? apiErrorMessage(journals.error, locale) : null;
  const load = () => journals.refetch();

  const columns: DataGridColumn<JournalSummary>[] = [
    {
      id: 'number',
      header: L('Number', 'নম্বর'),
      width: '9rem',
      numeric: true,
      cell: (journal) => (
        <button
          type="button"
          className="text-ql-accent underline underline-offset-2"
          onClick={() => onOpen(journal.id)}
        >
          {journal.journalNumber ?? L('Draft', 'খসড়া')}
        </button>
      ),
    },
    {
      id: 'date',
      header: L('Date', 'তারিখ'),
      width: '8rem',
      numeric: true,
      cell: (journal) => formatDate(journal.postingDate, locale),
    },
    {
      id: 'narration',
      header: L('Narration', 'বিবরণ'),
      width: 'minmax(15rem, 2fr)',
      cell: (journal) => (
        <div className="min-w-0">
          <p className="truncate" title={journal.narrationEn}>
            {journal.narrationEn}
          </p>
          {journal.reversalJournalNumber || journal.sourceDocRef ? (
            <span className="ql-num block truncate text-xs text-ql-ink-muted">
              {journal.reversalJournalNumber ?? journal.sourceDocRef}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'source',
      header: L('Source', 'উৎস'),
      width: '8rem',
      cell: (journal) => humanizeEnumLabel(journal.sourceModule, locale),
    },
    {
      id: 'status',
      header: L('Status', 'স্ট্যাটাস'),
      width: '7rem',
      cell: (journal) => <StatusChip status={journal.status} />,
    },
    {
      id: 'debit',
      header: L('Debit', 'ডেবিট'),
      align: 'end',
      numeric: true,
      width: '7rem',
      cell: (journal) => <PoishaText value={journal.totalDebitPoisha} />,
    },
    {
      id: 'credit',
      header: L('Credit', 'ক্রেডিট'),
      align: 'end',
      numeric: true,
      width: '7rem',
      cell: (journal) => <PoishaText value={journal.totalCreditPoisha} />,
    },
    { id: 'creator', header: L('Created by', 'তৈরি করেছেন'), width: '9rem', cell: (journal) => journal.createdByName },
  ];

  return (
    <section className="ql-apple-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ql-ink">
            {L('Journal listing', 'জার্নাল তালিকা')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Select a journal row to inspect lines, approval status, and audit trail.',
              'লাইন, অনুমোদন অবস্থা এবং অডিট ট্রেইল দেখতে একটি জার্নাল সারি নির্বাচন করুন।',
            )}
          </p>
        </div>
        {canCreate ? (
          <button type="button" onClick={onNew} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
            <FilePlus2 size={15} aria-hidden="true" /> {L('New journal', 'নতুন জার্নাল')}
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('Status', 'স্ট্যাটাস')}
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setOffset(0);
            }}
            className="ql-select mt-1 min-h-10 w-full text-[13px]"
          >
            <option value="">{L('All statuses', 'সব স্ট্যাটাস')}</option>
            <option value="DRAFT">{L('Draft', 'খসড়া')}</option>
            <option value="SUBMITTED">{L('Submitted', 'জমা দেওয়া')}</option>
            <option value="APPROVED">{L('Approved', 'অনুমোদিত')}</option>
            <option value="POSTED">{L('Posted', 'পোস্টেড')}</option>
            <option value="REVERSED">{L('Reversed', 'বাতিল')}</option>
          </select>
        </label>
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('From', 'থেকে')}
          <input
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setOffset(0);
            }}
            className={`${INPUT_CLASS} mt-1 min-h-10`}
          />
        </label>
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('To', 'পর্যন্ত')}
          <input
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setOffset(0);
            }}
            className={`${INPUT_CLASS} mt-1 min-h-10`}
          />
        </label>
        <div className="flex items-end">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="ql-btn ql-btn-secondary min-h-10 w-full text-[13px]"
          >
            {loading ? L('Loading…', 'লোড হচ্ছে…') : L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
      </div>

      <DataGrid
        className="mt-4"
        columns={columns}
        rows={entries}
        getRowKey={(journal) => journal.id}
        onRowOpen={(journal) => onOpen(journal.id)}
        rowHeight={44}
        containerHeight={480}
        ariaLabel={L('Journal entries', 'জার্নাল এন্ট্রি')}
        loading={loading}
        error={error}
        onRetry={() => void load()}
        retryLabel={L('Retry', 'আবার চেষ্টা করুন')}
        emptyTitle={L('No journals match these filters.', 'এই ফিল্টারে কোনো জার্নাল নেই।')}
      />

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
        <span className="ql-num">
          {L('Showing', 'দেখানো হচ্ছে')} {entries.length === 0 ? 0 : offset + 1}–{offset + entries.length}{' '}
          {L('of', 'এর মধ্যে')} {total}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOffset((value) => Math.max(0, value - limit))}
            disabled={offset === 0 || loading}
            className="ql-btn ql-btn-ghost min-h-9 text-[12px]"
          >
            <ChevronLeft size={13} aria-hidden="true" /> {L('Previous', 'পূর্ববর্তী')}
          </button>
          <button
            type="button"
            onClick={() => setOffset((value) => value + limit)}
            disabled={offset + entries.length >= total || loading}
            className="ql-btn ql-btn-ghost min-h-9 text-[12px]"
          >
            {L('Next', 'পরবর্তী')} <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
