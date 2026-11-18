import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Link2, RefreshCw, Send, UploadCloud } from 'lucide-react';
import { Link } from 'react-router-dom';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { setupApi, type OpeningBatch } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { formatDate, formatDateTime, newIdempotencyKey, poishaToBdtString } from './ledgerUi';

const OPENING_STATUS_TONE: Record<string, string> = {
  DRAFT: 'ql-badge-neutral',
  SUBMITTED: 'ql-badge-warn',
  APPROVED: 'ql-badge-warn',
  POSTED: 'ql-badge-success',
  REVERSED: 'ql-badge-danger',
};

export function OpeningBalancesPanel({
  companyId,
  canSubmit,
  canApprove,
  canPost,
  refreshToken,
  onChanged,
  onOpenJournal,
}: {
  companyId: string;
  canSubmit: boolean;
  canApprove: boolean;
  canPost: boolean;
  refreshToken: number;
  onChanged: (message: string) => Promise<void> | void;
  onOpenJournal: (journalId: string) => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [batches, setBatches] = useState<OpeningBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [postKeys, setPostKeys] = useState<Record<string, string>>({});
  const [pendingAction, setPendingAction] = useState<{ batch: OpeningBatch; action: 'submit' | 'approve' | 'post' } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await setupApi.openingBatches(companyId);
      setBatches(response.batches);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  const keyFor = (batchId: string): string => {
    const existing = postKeys[batchId];
    if (existing) return existing;
    const key = newIdempotencyKey();
    setPostKeys((current) => ({ ...current, [batchId]: key }));
    return key;
  };

  const executeConfirmedAction = async (): Promise<void> => {
    if (!pendingAction) return;
    const { batch, action } = pendingAction;
    setBusy(`${action}:${batch.id}`);
    setError(null);
    try {
      if (action === 'submit') {
        await setupApi.submitOpeningBatch(companyId, batch.id);
      } else if (action === 'approve') {
        await setupApi.approveOpeningBatch(companyId, batch.id);
      } else {
        await setupApi.postOpeningBatch(companyId, batch.id, keyFor(batch.id));
      }
      setPendingAction(null);
      await load();
      await onChanged(
        action === 'submit'
          ? L('Opening-balance batch submitted.', 'উদ্বোধনী ব্যালেন্স ব্যাচ জমা হয়েছে।')
          : action === 'approve'
            ? L('Opening-balance batch approved.', 'উদ্বোধনী ব্যালেন্স ব্যাচ অনুমোদিত হয়েছে।')
            : L('Opening balances posted to the ledger.', 'উদ্বোধনী ব্যালেন্স লেজারে পোস্ট হয়েছে।'),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setPendingAction(null);
    } finally {
      setBusy(null);
    }
  };

  const confirmCopy = pendingAction
    ? pendingAction.action === 'submit'
      ? {
          title: L('Submit opening balances?', 'উদ্বোধনী ব্যালেন্স জমা দেবেন?'),
          desc: L('Submit this opening-balance batch? It will be locked for approval.', 'এই উদ্বোধনী ব্যালেন্স ব্যাচ জমা দেবেন? এটি অনুমোদনের জন্য লক হবে।'),
          label: L('Submit', 'জমা দিন'),
          tone: 'brand' as const,
        }
      : pendingAction.action === 'approve'
        ? {
            title: L('Approve opening balances?', 'উদ্বোধনী ব্যালেন্স অনুমোদন করবেন?'),
            desc: L('Approve this opening-balance batch for posting? You must be a different user from the preparer.', 'পোস্টিংয়ের জন্য এই উদ্বোধনী ব্যালেন্স ব্যাচ অনুমোদন করবেন? আপনাকে প্রস্তুতকারকের থেকে ভিন্ন ব্যবহারকারী হতে হবে।'),
            label: L('Approve', 'অনুমোদন'),
            tone: 'brand' as const,
          }
        : {
            title: L('Post opening balances to ledger?', 'উদ্বোধনী ব্যালেন্স লেজারে পোস্ট করবেন?'),
            desc: L('Post these opening balances to the ledger? This is a one-time posting and cannot be repeated.', 'এই উদ্বোধনী ব্যালেন্স লেজারে পোস্ট করবেন? এটি একবারই পোস্ট করা যাবে এবং পুনরাবৃত্তি করা যাবে না।'),
            label: L('Post to ledger', 'লেজারে পোস্ট'),
            tone: 'warning' as const,
          }
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
            {L('Opening balances — review, approve and post once', 'উদ্বোধনী ব্যালেন্স — পর্যালোচনা, অনুমোদন ও একবার পোস্ট')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Opening balances follow the exact same period, account, balance, numbering, and audit standards as daily journals—permanently linking the batch to its single posted journal.',
              'উদ্বোধনী ব্যালেন্স দৈনন্দিন জার্নালের মতো একই মেয়াদ, হিসাব, ভারসাম্য, নম্বর ও অডিট নিয়ম অনুসরণ করে—ব্যাচটিকে তার একক পোস্টেড জার্নালের সাথে যুক্ত করে।',
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/setup" className="ql-btn ql-btn-secondary ql-btn-sm">
            <ArrowUpRight size={14} aria-hidden /> {L('Open setup & draft editor', 'সেটআপ ও খসড়া সম্পাদক')}
          </Link>
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-ghost ql-btn-sm">
            <RefreshCw size={14} aria-hidden className={loading ? 'animate-spin' : ''} /> {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      {loading && batches.length === 0 ? (
        <div className="ql-apple-card p-5 space-y-3" role="status" aria-label={L('Loading opening balances', 'উদ্বোধনী ব্যালেন্স লোড হচ্ছে')}>
          <div className="ql-skeleton h-6 w-64" />
          <div className="ql-skeleton h-24 w-full" />
        </div>
      ) : null}
      {!loading && batches.length === 0 ? (
        <Notice
          message={L(
            'No opening-balance batch exists yet. Prepare one in the company setup wizard; it will remain DRAFT until reviewed.',
            'এখনও কোনো উদ্বোধনী ব্যালেন্স ব্যাচ নেই। কোম্পানি সেটআপ উইজার্ডে একটি প্রস্তুত করুন; পর্যালোচনার আগে এটি DRAFT থাকবে।',
          )}
        />
      ) : null}

      <div className="space-y-4">
        {batches.map((batch) => (
          <DataTableContainer
            key={batch.id}
            header={
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`ql-badge ${OPENING_STATUS_TONE[batch.status] ?? 'ql-badge-neutral'}`}>
                      {humanizeEnumLabel(batch.status, locale)}
                    </span>
                    <span className="ql-num text-[12px] font-medium text-ql-ink-muted">{batch.periodCode}</span>
                    <span className="ql-num text-[13px] text-ql-ink">{formatDate(batch.batchDate, locale)}</span>
                  </div>
                  <p className="mt-1.5 text-[13px] text-ql-ink-muted">
                    {L('Debit', 'ডেবিট')}: <strong className="ql-num text-ql-ink">{batch.totalDebitBdt}</strong> ·{' '}
                    {L('Credit', 'ক্রেডিট')}: <strong className="ql-num text-ql-ink">{batch.totalCreditBdt}</strong> ·{' '}
                    {L('Difference', 'পার্থক্য')}: <strong className="ql-num text-ql-ink">{batch.differenceBdt}</strong>
                  </p>
                  <p className="mt-1 text-[12px] text-ql-ink-muted">
                    {L('Evidence', 'প্রমাণ')}: {batch.evidenceReference ?? '—'}
                    {batch.approvedAt ? ` · ${L('Approved', 'অনুমোদিত')} ${formatDateTime(batch.approvedAt, locale)}` : ''}
                    {batch.postedAt ? ` · ${L('Posted', 'পোস্টেড')} ${formatDateTime(batch.postedAt, locale)}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {batch.status === 'DRAFT' && canSubmit ? (
                    <button type="button" onClick={() => setPendingAction({ batch, action: 'submit' })} disabled={busy !== null} className="ql-btn ql-btn-secondary ql-btn-sm">
                      <Send size={14} aria-hidden /> {L('Submit', 'জমা দিন')}
                    </button>
                  ) : null}
                  {batch.status === 'SUBMITTED' && canApprove ? (
                    <button type="button" onClick={() => setPendingAction({ batch, action: 'approve' })} disabled={busy !== null} className="ql-btn ql-btn-accent ql-btn-sm">
                      <CheckCircle2 size={14} aria-hidden /> {L('Approve', 'অনুমোদন')}
                    </button>
                  ) : null}
                  {batch.status === 'SUBMITTED' && !canApprove ? (
                    <span className="self-center text-[12px] font-semibold text-ql-warning">
                      {L('Awaiting a different approver', 'ভিন্ন অনুমোদনকারীর অপেক্ষায়')}
                    </span>
                  ) : null}
                  {batch.status === 'APPROVED' && canPost ? (
                    <button type="button" onClick={() => setPendingAction({ batch, action: 'post' })} disabled={busy !== null} className="ql-btn ql-btn-primary ql-btn-sm">
                      <UploadCloud size={14} aria-hidden /> {L('Post to ledger', 'লেজারে পোস্ট')}
                    </button>
                  ) : null}
                  {batch.journalId ? (
                    <button type="button" onClick={() => onOpenJournal(batch.journalId!)} className="ql-btn ql-btn-ghost ql-btn-sm">
                      <Link2 size={14} aria-hidden /> {batch.journalNumber ?? L('Posted journal', 'পোস্টেড জার্নাল')}
                    </button>
                  ) : null}
                  {batch.reversalJournalId ? (
                    <button type="button" onClick={() => onOpenJournal(batch.reversalJournalId!)} className="ql-btn ql-btn-ghost ql-btn-sm">
                      {L('Reversal', 'রিভার্সাল')} {batch.reversalJournalNumber ?? ''}
                    </button>
                  ) : null}
                </div>
              </div>
            }
          >
            <table className="ql-table min-w-[560px]">
              <caption className="sr-only">{L('Opening-balance lines', 'উদ্বোধনী ব্যালেন্স লাইন')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">{L('Account', 'হিসাব')}</th>
                  <th scope="col" className="text-left">{L('Schedule', 'সিডিউল')}</th>
                  <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                  <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                </tr>
              </thead>
              <tbody>
                {batch.lines.map((line) => (
                  <tr key={line.id}>
                    <td>
                      <span className="ql-num font-medium text-ql-ink-muted">{line.accountCode}</span> {line.accountName}
                    </td>
                    <td className="text-ql-ink-muted">
                      {humanizeEnumLabel(line.scheduleType, locale)}{line.schedule.name ? ` · ${line.schedule.name}` : ''}
                    </td>
                    <td className="ql-num">{BigInt(line.debitPoisha) === 0n ? '—' : line.debitBdt}</td>
                    <td className="ql-num">{BigInt(line.creditPoisha) === 0n ? '—' : line.creditBdt}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-ql-border bg-ql-surface-muted">
                <tr>
                  <th scope="row" colSpan={2} className="px-3.5 py-2.5 text-right text-[12px] font-semibold text-ql-ink-muted">
                    {L('Totals', 'মোট')}
                  </th>
                  <td className="ql-num px-3.5 py-2.5 text-right font-semibold text-ql-ink">{poishaToBdtString(BigInt(batch.totalDebitPoisha))}</td>
                  <td className="ql-num px-3.5 py-2.5 text-right font-semibold text-ql-ink">{poishaToBdtString(BigInt(batch.totalCreditPoisha))}</td>
                </tr>
              </tfoot>
            </table>
          </DataTableContainer>
        ))}
      </div>

      {confirmCopy ? (
        <ConfirmDialog
          open={pendingAction !== null}
          locale={locale}
          tone={confirmCopy.tone}
          loading={busy !== null}
          title={confirmCopy.title}
          description={confirmCopy.desc}
          confirmLabel={confirmCopy.label}
          onConfirm={executeConfirmedAction}
          onCancel={() => setPendingAction(null)}
        />
      ) : null}
    </section>
  );
}

export default OpeningBalancesPanel;
