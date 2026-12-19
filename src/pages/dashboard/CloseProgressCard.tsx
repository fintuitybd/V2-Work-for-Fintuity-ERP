import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../components/precision';
import type { DashboardSnapshot } from '../../dashboard/api';
import { usePreferences } from '../../preferences/AppPreferences';

const closeStatusLabels: Record<string, readonly [string, string]> = {
  NOT_STARTED: ['Not started', 'শুরু হয়নি'],
  DRAFT: ['Draft', 'খসড়া'],
  SUBMITTED: ['Awaiting approval', 'অনুমোদনের অপেক্ষায়'],
  APPROVED: ['Approved', 'অনুমোদিত'],
  REJECTED: ['Rejected', 'প্রত্যাখ্যাত'],
  REOPENED: ['Reopened', 'পুনরায় খোলা'],
};

interface CloseProgressCardProps {
  snapshot?: DashboardSnapshot;
  pending: boolean;
  canOpen: boolean;
}

export function CloseProgressCard({ snapshot, pending, canOpen }: CloseProgressCardProps) {
  const { locale, numeralScript } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const formatCount = new Intl.NumberFormat(locale, { numberingSystem: numeralScript === 'bn' ? 'beng' : 'latn' });
  const source = snapshot?.sourceStatus.close.state;
  const progress = source === 'ok' ? snapshot?.closeProgress : undefined;
  const { periodCode, checksPassed, checksTotal, status } = progress ?? {};
  const statusLabel = status ? closeStatusLabels[status] : undefined;
  const meter = checksPassed != null && checksTotal != null && checksTotal > 0;
  const title = L('Close progress', 'সমাপনী অগ্রগতি');
  return (
    <section
      aria-labelledby="dashboard-close-heading"
      className="rounded-ql-card border border-ql-border bg-ql-surface [.hc_&]:border-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border px-4 py-3">
        <h2 id="dashboard-close-heading" className="text-base font-semibold text-ql-ink">
          {title}
        </h2>
        {canOpen ? (
          <Link
            to="/app/accounting/close"
            className="inline-flex items-center gap-1 rounded-ql-control text-[12px] font-semibold text-ql-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            {L('Open close', 'সমাপনী খুলুন')} <ArrowRight size={13} className="rtl:rotate-180" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      <div className="space-y-2.5 p-4 text-sm text-ql-ink-muted">
        {pending ? (
          <div className="space-y-2.5" aria-busy="true">
            <div className="ql-skeleton h-4 w-32" aria-hidden="true" />
            <div className="ql-skeleton h-2 w-full" aria-hidden="true" />
          </div>
        ) : source === 'inaccessible' ? (
          <p>{L('Restricted', 'প্রবেশাধিকার সীমিত')}</p>
        ) : source === 'not_applicable' ? (
          <p>{L('Not applicable', 'প্রযোজ্য নয়')}</p>
        ) : !progress ? (
          <p>{L('Close progress is unavailable.', 'সমাপনী অগ্রগতি উপলব্ধ নয়।')}</p>
        ) : !periodCode ? (
          <p>{L('Set up an accounting period to begin the close.', 'সমাপনী শুরু করতে একটি হিসাবকাল সেটআপ করুন।')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="ql-num font-medium text-ql-ink">{periodCode}</span>
              {status && statusLabel ? (
                <StatusPill status={status} size="sm">
                  {L(...statusLabel)}
                </StatusPill>
              ) : null}
            </div>
            {meter ? (
              <>
                <div
                  role="progressbar"
                  aria-label={title}
                  aria-valuenow={checksPassed}
                  aria-valuemin={0}
                  aria-valuemax={checksTotal}
                  className="h-2 overflow-hidden rounded-full border border-ql-border bg-ql-surface-muted"
                >
                  <div
                    className="h-full rounded-full bg-ql-accent"
                    style={{ inlineSize: `${(checksPassed / checksTotal) * 100}%` }}
                  />
                </div>
                <p className="ql-num text-[12px]">
                  {L(
                    `${formatCount.format(checksPassed)} of ${formatCount.format(checksTotal)} checks passed`,
                    `${formatCount.format(checksTotal)}টির মধ্যে ${formatCount.format(checksPassed)}টি যাচাই সম্পন্ন`,
                  )}
                </p>
              </>
            ) : status && status !== 'NOT_STARTED' ? (
              <p>{L('No applicable checks', 'প্রযোজ্য কোনো যাচাই নেই')}</p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
