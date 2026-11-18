import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { localized } from '../../core/i18n';
import { formatDate } from '../../core/money';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { ledgerApi, type JournalDetail } from '../../ledger/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';

export function JournalEvidenceModal({
  companyId,
  journalId,
  locale,
  money,
  onClose,
}: {
  companyId: string;
  journalId: string | null;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  onClose: () => void;
}) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const [journal, setJournal] = useState<JournalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!journalId) {
      setJournal(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void ledgerApi
      .journal(companyId, journalId)
      .then((response) => {
        if (!cancelled) setJournal(response.journal);
      })
      .catch((caught) => {
        if (!cancelled) setError(apiErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, journalId]);

  const description = journal
    ? `${formatDate(journal.postingDate, locale)} · ${humanizeEnumLabel(journal.status, locale)} · ${humanizeEnumLabel(journal.sourceModule, locale)}${journal.branchCode ? ` · ${journal.branchCode}` : ''}`
    : L('Journal entry and audit trail', 'জার্নাল এবং অডিট ট্রেইল');

  return (
    <Dialog
      open={Boolean(journalId)}
      onClose={onClose}
      size="xl"
      maxWidth="64rem"
      title={journal?.journalNumber ?? L('Journal evidence', 'জার্নাল প্রমাণ')}
      description={description}
      closeLabel={L('Close', 'বন্ধ')}
    >
      {error ? <div className="mb-4"><ErrorBanner message={error} /></div> : null}
      {loading && !journal ? (
        <div className="space-y-3 py-2" aria-busy="true" aria-live="polite">
          <span className="sr-only">{L('Loading the journal and its audit trail…', 'জার্নাল ও অডিট ট্রেইল লোড হচ্ছে…')}</span>
          <div className="ql-skeleton h-24 w-full" />
          <div className="ql-skeleton h-32 w-full" />
        </div>
      ) : null}

      {journal ? (
        <div className="space-y-4">
          <section className="rounded-ql border border-ql-border bg-ql-surface-muted/55 p-4">
            <p className="ql-terra-eyebrow">{L('Source evidence', 'উৎস প্রমাণ')}</p>
            <dl className="mt-2.5 grid gap-3 text-[12.5px] sm:grid-cols-2 xl:grid-cols-3">
              {[
                [L('Evidence type', 'প্রমাণের ধরন'), humanizeEnumLabel(journal.sourceEvidence.kind, locale)],
                [L('Reference', 'রেফারেন্স'), journal.sourceEvidence.reference ?? '—'],
                [L('Source status', 'উৎসের অবস্থা'), journal.sourceEvidence.status ? humanizeEnumLabel(journal.sourceEvidence.status, locale) : '—'],
                [L('Source date', 'উৎসের তারিখ'), journal.sourceEvidence.documentDate ?? '—'],
                [L('Party', 'পক্ষ'), journal.sourceEvidence.partyName ?? '—'],
                [L('Tax decision', 'কর সিদ্ধান্ত'), journal.sourceEvidence.taxDecisionState ? humanizeEnumLabel(journal.sourceEvidence.taxDecisionState, locale) : '—'],
                [L('Rule pack', 'রুল প্যাক'), journal.sourceEvidence.rulePackVersion ?? '—'],
                [L('Tax trace', 'কর ট্রেস'), journal.sourceEvidence.taxTraceId ?? '—'],
                [L('Source id', 'উৎস আইডি'), journal.sourceEvidence.id ?? '—'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[12px] text-ql-ink-muted">{label}</dt>
                  <dd className="ql-num mt-0.5 break-all font-semibold text-ql-ink">{value}</dd>
                </div>
              ))}
            </dl>
            {journal.sourceEvidence.note ? <p className="mt-2.5 text-[12px] text-ql-ink-muted">{journal.sourceEvidence.note}</p> : null}
            {journal.reversalOfJournalId ? (
              <p className="mt-2.5 rounded-lg border border-ql-warning/35 bg-ql-warning-soft p-2.5 text-[12px] text-ql-ink">
                {L('This journal is a linked reversal of', 'এই জার্নালটি লিংকড রিভার্সাল')}{' '}
                <span className="ql-num font-semibold">{journal.originalJournalNumber ?? journal.reversalOfJournalId}</span>
                {journal.reversalReason ? ` — ${journal.reversalReason}` : ''}
              </p>
            ) : null}
            {journal.reversedByJournalId ? (
              <p className="mt-2.5 rounded-lg border border-ql-danger/35 bg-ql-danger-soft p-2.5 text-[12px] text-ql-ink">
                {L('This journal was reversed by', 'এই জার্নালটি রিভার্স করা হয়েছে')}{' '}
                <span className="ql-num font-semibold">{journal.reversalJournalNumber ?? journal.reversedByJournalId}</span>
                {journal.reversalReason ? ` — ${journal.reversalReason}` : ''}
              </p>
            ) : null}
          </section>

          <section className="overflow-x-auto rounded-ql border border-ql-border bg-ql-surface">
            <table className="ql-table w-full min-w-[720px] text-[12.5px]">
              <caption className="sr-only">{L('Journal lines', 'জার্নাল লাইন')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="text-left">#</th>
                  <th scope="col" className="text-left">{L('Account', 'হিসাব')}</th>
                  <th scope="col" className="text-left">{L('Party / memo', 'পক্ষ / মেমো')}</th>
                  <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                  <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                </tr>
              </thead>
              <tbody>
                {journal.lines.map((line) => (
                  <tr key={line.id}>
                    <td className="ql-num">{line.lineNo}</td>
                    <td>
                      <span className="ql-num text-ql-ink-muted">{line.accountCode}</span> {line.accountNameEn}
                    </td>
                    <td>{line.partyName ?? line.memo ?? '—'}</td>
                    <td className="ql-num text-right">{line.debitPoisha === '0' ? '—' : money(BigInt(line.debitPoisha))}</td>
                    <td className="ql-num text-right">{line.creditPoisha === '0' ? '—' : money(BigInt(line.creditPoisha))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-ql-border p-3">
              <p className="text-[12px] font-semibold text-ql-ink">{L('Document events', 'ডকুমেন্ট ইভেন্ট')}</p>
              {journal.sourceEvidence.events.length === 0 ? (
                <p className="mt-1 text-[12px] text-ql-ink-muted">{L('No document events recorded for this source.', 'এই উৎসের জন্য কোনো ডকুমেন্ট ইভেন্ট নেই।')}</p>
              ) : (
                <ul className="mt-1 space-y-1.5 text-[12px] text-ql-ink-muted">
                  {journal.sourceEvidence.events.map((event, index) => (
                    <li key={`${event.action}-${index}`}>
                      <span className="font-semibold text-ql-ink">{event.action}</span>
                      {event.actorName ? ` · ${event.actorName}` : ''}
                      {event.reason ? ` · ${event.reason}` : ''}
                      <span className="block text-ql-ink-subtle">{new Date(event.createdAt).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-GB')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-ql-border p-3">
              <p className="text-[12px] font-semibold text-ql-ink">{L('Audit trail', 'অডিট ট্রেইল')}</p>
              {journal.auditTrail.length === 0 ? (
                <p className="mt-1 text-[12px] text-ql-ink-muted">{L('No audit events recorded for this journal.', 'এই জার্নালের জন্য কোনো অডিট ইভেন্ট নেই।')}</p>
              ) : (
                <ul className="mt-1 space-y-1.5 text-[12px] text-ql-ink-muted">
                  {journal.auditTrail.map((event) => (
                    <li key={event.id}>
                      <span className="font-semibold text-ql-ink">{event.action}</span>
                      {event.actorName ? ` · ${event.actorName}` : ''}
                      {event.reason ? ` · ${event.reason}` : ''}
                      <span className="block text-ql-ink-subtle">{new Date(event.createdAt).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-GB')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <p className="flex items-start gap-1.5 text-[12px] text-ql-ink-muted">
            <ArrowUpRight size={13} className="mt-0.5 shrink-0" aria-hidden />
            {L('This evidence is read-only. Posted journals remain locked in the audit trail; adjustments use linked reversal journals.', 'এই প্রমাণ শুধুমাত্র পঠনযোগ্য। পোস্টকৃত জার্নাল অডিট ট্রেইলে সুরক্ষিত থাকে; সমন্বয়ের জন্য লিংকড রিভার্সাল জার্নাল ব্যবহার করা হয়।')}
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
