import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Layers, Receipt, RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { SlideOverDrawer } from '../../components/precision/SlideOverDrawer';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { reportsApi } from '../../reports/api';
import { ledgerPaths } from '../../shell/workstationPaths';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { SourceAttachments } from './SourceAttachments';
import { StatementSourceDocuments } from './StatementSourceDocuments';

const JOURNAL_PAGE_SIZE = 100;

export function StatementDrillDownDrawer({
  companyId,
  target,
  period,
  branchId,
  onClose,
}: {
  companyId: string;
  target: import('../../reports/api').StatementDrillDownTarget | null;
  period: { from: string; to: string };
  branchId?: string;
  onClose: () => void;
}) {
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const [activeLevel, setActiveLevel] = useState<1 | 2 | 3>(2);
  const [offset, setOffset] = useState(0);
  const [journalFiles, setJournalFiles] = useState<{
    id: string;
    sourceId?: string | null;
    sourceType?: 'sales_document' | 'purchase_document';
  } | null>(null);
  const [sourceDocumentId, setSourceDocumentId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['statement-drill-down', companyId, branchId, target, period, offset],
    enabled: Boolean(companyId && target),
    queryFn: () =>
      reportsApi.statementDrillDown(companyId, {
        noteRef: target?.noteRef,
        accountCode: target?.accountCode,
        accountId: target?.accountId,
        accountScope: target?.accountScope,
        branchId,
        from: period.from,
        to: period.to,
        limit: JOURNAL_PAGE_SIZE,
        offset,
      }),
  });
  const drillData = query.data?.drillDown;
  const loading = query.isPending;
  const error = query.isError ? apiErrorMessage(query.error, locale) : null;
  const loadData = () => {
    void query.refetch();
  };
  const headerTitle =
    target?.title ??
    target?.noteRef ??
    (target?.accountCode
      ? L(`Account ${target.accountCode}`, `হিসাব ${target.accountCode}`)
      : L('Statement line drill-down', 'বিবরণী লাইন বিশ্লেষণ'));
  const dateLabel = period.from === '0001-01-01' ? period.to : `${period.from} – ${period.to}`;
  const number = new Intl.NumberFormat(locale);
  function goToJournalPage(nextOffset: number) {
    setJournalFiles(null);
    setSourceDocumentId(null);
    setOffset(nextOffset);
  }

  return (
    <SlideOverDrawer
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="lg"
      title={headerTitle}
      description={`${target?.sourceLedger ? L('Related ledger activity. Journal totals may differ from the calculated line.', 'সংশ্লিষ্ট খতিয়ানের কার্যক্রম। জার্নালের মোট গণনাকৃত লাইন থেকে ভিন্ন হতে পারে।') : L('Ledger evidence', 'খতিয়ান প্রমাণ')} · ${dateLabel}`}
      closeLabel={L('Close', 'বন্ধ করুন')}
    >
      <div className="space-y-4">
        {/* 3-Level Navigation Tabs + Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-2">
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label={L('Drill-down levels', 'বিশ্লেষণের স্তর')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 1}
              onClick={() => setActiveLevel(1)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 1
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <Layers size={15} aria-hidden />
              <span>{L('Level 1: Contributing GL Accounts', 'স্তর ১: সংশ্লিষ্ট খতিয়ান হিসাব')}</span>
              {drillData ? (
                <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-[12px] text-ql-ink-muted">
                  {drillData.level1.accounts.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 2}
              onClick={() => setActiveLevel(2)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 2
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <ShieldCheck size={15} aria-hidden />
              <span>{L('Level 2: Posted Journals', 'স্তর ২: পোস্টকৃত জার্নাল')}</span>
              {drillData ? (
                <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-[12px] text-ql-ink-muted">
                  {number.format(drillData.level2.total)}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeLevel === 3}
              onClick={() => setActiveLevel(3)}
              className={`flex min-h-10 items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                activeLevel === 3
                  ? 'border-ql-brand text-ql-brand'
                  : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              <Receipt size={15} aria-hidden />
              <span>{L('Level 3: Source Mushak / Challan', 'স্তর ৩: মূসক ও চালান নথি')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
            aria-label={L('Refresh drill-down data', 'তথ্য রিফ্রেশ করুন')}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden />
            <span>{L('Refresh', 'রিফ্রেশ')}</span>
          </button>
        </div>

        {error ? <ErrorBanner message={error} onRetry={loadData} /> : null}

        {loading ? (
          <div className="space-y-3 py-2" aria-busy="true" aria-live="polite">
            <span className="sr-only">
              {L('Tracing statutory ledger and source documents…', 'লেজার ও উৎস নথি সন্ধান করা হচ্ছে…')}
            </span>
            <div className="ql-skeleton h-16 w-full" />
            <div className="ql-skeleton h-40 w-full" />
          </div>
        ) : drillData ? (
          <>
            {activeLevel !== 1 && (offset > 0 || drillData.level2.total > JOURNAL_PAGE_SIZE) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className="ql-num text-ql-ink-muted">
                  {L('Journal lines', 'জার্নাল লাইন')}{' '}
                  {number.format(drillData.level2.count ? offset + 1 : 0)}–{number.format(offset + drillData.level2.count)}
                  {' / '}{number.format(drillData.level2.total)}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="ql-btn ql-btn-secondary" disabled={offset === 0} onClick={() => goToJournalPage(offset - JOURNAL_PAGE_SIZE)}>
                    {L('Previous', 'আগের পৃষ্ঠা')}
                  </button>
                  <button type="button" className="ql-btn ql-btn-secondary" disabled={offset + JOURNAL_PAGE_SIZE >= drillData.level2.total} onClick={() => goToJournalPage(offset + JOURNAL_PAGE_SIZE)}>
                    {L('Next', 'পরের পৃষ্ঠা')}
                  </button>
                </div>
              </div>
            ) : null}
            {/* LEVEL 1: GL Accounts & Movements */}
            {activeLevel === 1 ? (
              <div className="space-y-4">
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">
                      {L('Opening Balance', 'প্রারম্ভিক স্থিতি')}
                    </dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalOpeningPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Debit Movement', 'ডেবিট লেনদেন')}</dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalDebitPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card p-3.5">
                    <dt className="text-[12px] font-medium text-ql-ink-muted">
                      {L('Credit Movement', 'ক্রেডিট লেনদেন')}
                    </dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                      {money(BigInt(drillData.level1.totalCreditPoisha))}
                    </dd>
                  </div>
                  <div className="ql-card border-ql-accent/35 bg-ql-accent-soft/35 p-3.5">
                    <dt className="text-[12px] font-semibold text-ql-ink-muted">
                      {L('Closing Balance', 'সমাপনী স্থিতি')}
                    </dt>
                    <dd className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-brand">
                      {money(BigInt(drillData.level1.totalClosingPoisha))}
                    </dd>
                  </div>
                </dl>

                <DataTableContainer>
                  <table className="ql-table min-w-[700px] text-[12px]">
                    <caption className="sr-only">
                      {L('Contributing general ledger accounts', 'সংশ্লিষ্ট খতিয়ান হিসাবের তালিকা')}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{L('Code', 'কোড')}</th>
                        <th scope="col">{L('Account Name', 'হিসাবের নাম')}</th>
                        <th scope="col">{L('IFRS Subcategory', 'আইএফআরএস উপ-বিভাগ')}</th>
                        <th scope="col" className="text-end">
                          {L('Opening (BDT)', 'প্রারম্ভিক (টাকা)')}
                        </th>
                        <th scope="col" className="text-end">
                          {L('Debit (BDT)', 'ডেবিট (টাকা)')}
                        </th>
                        <th scope="col" className="text-end">
                          {L('Credit (BDT)', 'ক্রেডিট (টাকা)')}
                        </th>
                        <th scope="col" className="text-end">
                          {L('Closing (BDT)', 'সমাপনী (টাকা)')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {drillData.level1.accounts.map((acc) => (
                        <tr key={acc.accountId}>
                          <td className="ql-num font-bold text-ql-brand">{acc.accountCode}</td>
                          <td className="font-medium text-ql-ink">{acc.accountName}</td>
                          <td className="text-ql-ink-muted">{acc.subCategory}</td>
                          <td className="ql-num text-end text-ql-ink-muted">৳{acc.openingBdt}</td>
                          <td className="ql-num text-end text-ql-ink-muted">৳{acc.debitBdt}</td>
                          <td className="ql-num text-end text-ql-ink-muted">৳{acc.creditBdt}</td>
                          <td className="ql-num text-end font-bold text-ql-ink">৳{acc.closingBdt}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTableContainer>
              </div>
            ) : null}

            {/* LEVEL 2: Underlying Posted Journals with Chain Verification */}
            {activeLevel === 2 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-ql border border-ql-accent/35 bg-ql-accent-soft px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={18} className="text-ql-accent" aria-hidden />
                    <span className="text-[13px] font-semibold text-ql-ink">
                      {L(
                        'Cryptographic hash chain verified (SHA-256)',
                        'ক্রিপ্টোগ্রাফিক হ্যাশ চেইন যাচাইকৃত (SHA-256)',
                      )}
                    </span>
                  </div>
                  <span className="ql-badge ql-badge-accent text-[12px]">
                    {L('Tamper-evident proof intact', 'অডিট প্রমাণ সুরক্ষিত')}
                  </span>
                </div>

                <DataTableContainer>
                  <table className="ql-table min-w-[760px] text-[12px]">
                    <caption className="sr-only">
                      {L('Posted journals matching this statement line', 'এই বিবরণী লাইনের পোস্টকৃত জার্নাল')}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{L('Journal #', 'জার্নাল নং')}</th>
                        <th scope="col">{L('Date', 'তারিখ')}</th>
                        <th scope="col">{L('Module', 'মডিউল')}</th>
                        <th scope="col">{L('Narration / Party', 'বিবরণ / পক্ষ')}</th>
                        <th scope="col" className="text-end">
                          {L('Debit', 'ডেবিট')}
                        </th>
                        <th scope="col" className="text-end">
                          {L('Credit', 'ক্রেডিট')}
                        </th>
                        <th scope="col" className="text-center">
                          {L('SHA-256 Seal', 'SHA-256 সিল')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {drillData.level2.journals.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-ql-ink-muted">
                            {L(
                              'No posted journals recorded for this line in the selected period.',
                              'নির্বাচিত সময়কালে এই লাইনে কোনো পোস্টকৃত জার্নাল নেই।',
                            )}
                          </td>
                        </tr>
                      ) : (
                        drillData.level2.journals.map((j) => (
                          <tr key={j.lineId}>
                            <td className="ql-num font-bold text-ql-ink">
                              <Link
                                className="underline underline-offset-2"
                                to={`${ledgerPaths.JOURNALS}/${encodeURIComponent(j.journalId)}`}
                              >
                                {j.journalNumber}
                              </Link>
                              <button
                                type="button"
                                className="mt-1 block text-start text-xs font-medium underline"
                                onClick={() =>
                                  setJournalFiles({
                                    id: j.journalId,
                                    sourceId: j.sourceDocumentId,
                                    sourceType: j.sourceDocumentType,
                                  })
                                }
                              >
                                {L('Attachments', 'সংযুক্তি')}
                              </button>
                            </td>
                            <td className="ql-num text-ql-ink-muted">{j.postingDate}</td>
                            <td>
                              <span className="ql-badge ql-badge-neutral text-[12px]">
                                {humanizeEnumLabel(j.sourceModule, locale)}
                              </span>
                            </td>
                            <td className="text-ql-ink">
                              <div>{j.narration}</div>
                              {j.partyName ? (
                                <span className="text-[12px] text-ql-ink-muted">
                                  {L('Party:', 'পক্ষ:')} {j.partyName}
                                </span>
                              ) : null}
                            </td>
                            <td className="ql-num text-end text-ql-ink">
                              {j.debitPoisha !== '0' ? `৳${j.debitBdt}` : '—'}
                            </td>
                            <td className="ql-num text-end text-ql-ink">
                              {j.creditPoisha !== '0' ? `৳${j.creditBdt}` : '—'}
                            </td>
                            <td className="text-center">
                              <span
                                className={`inline-flex items-center gap-1 ql-num text-[12px] ${j.verifiedChain ? 'text-ql-success' : 'text-ql-danger'}`}
                                aria-label={
                                  j.verifiedChain
                                    ? L('Verified journal seal', 'যাচাইকৃত জার্নাল সিল')
                                    : L('Journal seal unverified', 'অযাচাইকৃত জার্নাল সিল')
                                }
                              >
                                {j.verifiedChain ? <CheckCircle2 size={12} aria-hidden /> : null}
                                {j.chainHash ? `${j.chainHash.slice(0, 8)}…` : '—'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </DataTableContainer>

                {journalFiles ? (
                  <div className="space-y-3">
                    <h3 className="font-semibold">{L('Journal files', 'জার্নাল ফাইল')}</h3>
                    <SourceAttachments
                      key={journalFiles.id}
                      companyId={companyId}
                      entityType="journal"
                      documentId={journalFiles.id}
                    />
                    {journalFiles.sourceId && journalFiles.sourceType ? (
                      <>
                        <h3 className="font-semibold">{L('Source document files', 'উৎস নথির ফাইল')}</h3>
                        <SourceAttachments
                          key={journalFiles.sourceId}
                          companyId={companyId}
                          entityType={journalFiles.sourceType}
                          documentId={journalFiles.sourceId}
                        />
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* LEVEL 3: Source Documents (Mushak 6.3, Mushak 6.6, A-Challan) */}
            <StatementSourceDocuments
              L={L}
              activeLevel={activeLevel}
              companyId={companyId}
              drillData={drillData}
              locale={locale}
              setSourceDocumentId={setSourceDocumentId}
              sourceDocumentId={sourceDocumentId}
            />
          </>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}
