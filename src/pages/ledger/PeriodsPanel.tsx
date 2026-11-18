import { useState } from 'react';
import { Lock, LockOpen, ShieldCheck } from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import type { FiscalPeriod } from '../../setup/api';
import { closeApi } from '../../close/api';
import { apiErrorMessage, ErrorBanner, Field, Notice } from '../setup/setupUi';
import { formatDate } from './ledgerUi';

const PERIOD_TONE: Record<string, string> = {
  OPEN: 'ql-badge-success',
  CLOSED: 'ql-badge-warn',
  LOCKED: 'ql-badge-danger',
};

export function PeriodsPanel({
  companyId,
  periods,
  canManage,
  onChanged,
}: {
  companyId: string;
  periods: FiscalPeriod[];
  canManage: boolean;
  onChanged: (message: string) => Promise<void> | void;
}) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reopenTarget, setReopenTarget] = useState<FiscalPeriod | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);
  const canReopen = auth.hasCompanyPermission('REOPEN_PERIOD');

  const confirmReopen = async (): Promise<void> => {
    if (!reopenTarget) return;
    const trimmed = reopenReason.trim();
    if (trimmed.length < 3) {
      setReopenError(L('The reason must be at least three characters.', 'কারণ কমপক্ষে তিন অক্ষরের হতে হবে।'));
      return;
    }
    setBusy(reopenTarget.id);
    setError(null);
    setReopenError(null);
    try {
      await closeApi.reopen(companyId, reopenTarget.id, trimmed);
      const code = reopenTarget.code;
      setReopenTarget(null);
      setReopenReason('');
      await onChanged(L(`Period ${code} is now open for postings.`, `হিসাবকাল ${code} এখন পোস্টিংয়ের জন্য খোলা হয়েছে।`));
    } catch (caught) {
      setReopenError(apiErrorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="ql-apple-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
            {L('Period status and controlled reopen', 'হিসাবকালের অবস্থা ও নিয়ন্ত্রিত পুনরায় খোলা')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Journals post smoothly into open periods matching the entry date. Closing and locking are handled through the Month-End Close checklist; authorized team members can reopen a period here when needed.',
              'খোলা হিসাবকালে তারিখের সাথে মিল রেখে জার্নাল পোস্ট হয়। মাস-শেষ সমাপনী চেকলিস্টের মাধ্যমে হিসাবকাল বন্ধ ও লক করা হয়; প্রয়োজনে অনুমোদিত সদস্য এখান থেকে পুনরায় খুলতে পারেন।',
            )}
          </p>
        </div>
        {!canManage ? (
          <span className="ql-badge ql-badge-neutral">
            <ShieldCheck size={12} aria-hidden /> {L('Read-only', 'শুধু পাঠযোগ্য')}
          </span>
        ) : null}
      </div>

      {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
      {!canManage ? (
        <div className="mt-4">
          <Notice message={L('View-only access — you can review fiscal periods here; opening or closing periods requires manager approval.', 'শুধুমাত্র দেখার অনুমতি — আপনি এখানে হিসাবকাল পর্যালোচনা করতে পারবেন; হিসাবকাল খোলা বা বন্ধ করতে অনুমোদন প্রয়োজন।')} tone="info" />
        </div>
      ) : null}

      <DataTableContainer className="mt-5">
        <table className="ql-table min-w-[760px]">
          <caption className="sr-only">{L('Accounting periods', 'হিসাবকালসমূহ')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">{L('Code', 'কোড')}</th>
              <th scope="col" className="text-left">{L('Period', 'হিসাবকাল')}</th>
              <th scope="col" className="text-left">{L('Dates', 'তারিখ')}</th>
              <th scope="col" className="text-left">{L('Status', 'স্ট্যাটাস')}</th>
              <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {periods.map((period) => (
              <tr key={period.id}>
                <td className="ql-num font-medium text-ql-ink-muted">{period.code}</td>
                <td className="text-ql-ink">{period.label}</td>
                <td className="ql-num text-ql-ink-muted">{formatDate(period.startDate, locale)} – {formatDate(period.endDate, locale)}</td>
                <td>
                  <span className={`ql-badge ${PERIOD_TONE[period.status] ?? 'ql-badge-neutral'}`}>
                    {period.status === 'LOCKED' ? <Lock size={12} aria-hidden /> : period.status === 'OPEN' ? <LockOpen size={12} aria-hidden /> : null}
                    {humanizeEnumLabel(period.status, locale)}
                  </span>
                  {period.reopenedReason ? <span className="ml-2 text-[12px] text-ql-ink-muted">{period.reopenedReason}</span> : null}
                </td>
                <td className="text-right">
                  {canReopen && period.status !== 'OPEN' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setReopenTarget(period);
                        setReopenReason('');
                        setReopenError(null);
                      }}
                      disabled={busy !== null}
                      className="ql-btn ql-btn-ghost ql-btn-sm"
                    >
                      <LockOpen size={13} aria-hidden /> {busy === period.id ? L('Reopening…', 'খোলা হচ্ছে…') : L('Reopen', 'পুনরায় খুলুন')}
                    </button>
                  ) : (
                    <span className="text-[12px] text-ql-ink-subtle">{L('Close workflow', 'সমাপনী কার্যপ্রবাহ')}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <ConfirmDialog
        open={reopenTarget !== null}
        locale={locale}
        tone="warning"
        loading={busy !== null}
        confirmDisabled={reopenReason.trim().length < 3}
        title={
          reopenTarget
            ? L(`Reopen period ${reopenTarget.code}`, `${reopenTarget.code} হিসাবকাল পুনরায় খুলুন`)
            : L('Reopen period', 'হিসাবকাল পুনরায় খুলুন')
        }
        description={L(
          'Reopening permits new postings in this period. The controlled close and checker approval are required again before it can be locked.',
          'পুনরায় খুললে এই মেয়াদে নতুন পোস্টিং অনুমোদিত হবে। আবার লক করার আগে নিয়ন্ত্রিত সমাপনী ও চেকার অনুমোদন প্রয়োজন হবে।',
        )}
        confirmLabel={L('Reopen period', 'পুনরায় খুলুন')}
        onConfirm={confirmReopen}
        onCancel={() => {
          setReopenTarget(null);
          setReopenReason('');
          setReopenError(null);
        }}
      >
        <div className="space-y-3">
          {reopenError ? <ErrorBanner message={reopenError} /> : null}
          <Field
            label={L('Reason for reopening', 'পুনরায় খোলার কারণ')}
            hint={L(
              'Saved permanently in close history for reviewers (minimum 3 characters).',
              'পর্যালোচকদের জন্য সমাপনী ইতিহাসে স্থায়ীভাবে সংরক্ষিত থাকবে (কমপক্ষে ৩ অক্ষর)।',
            )}
            required
          >
            <textarea
              rows={3}
              value={reopenReason}
              onChange={(event) => {
                setReopenReason(event.target.value);
                if (reopenError) setReopenError(null);
              }}
              className="ql-input min-h-20 py-2 text-[13px]"
              placeholder={L('Enter reason…', 'কারণ লিখুন…')}
            />
          </Field>
        </div>
      </ConfirmDialog>
    </section>
  );
}

export default PeriodsPanel;
