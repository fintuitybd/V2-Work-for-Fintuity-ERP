import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, LockKeyhole, Printer, ShieldCheck } from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import type { BankReconciliation } from '../../banking/api';
import { bankingApi } from '../../banking/api';
import type { FiscalPeriod } from '../../setup/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { InstitutionalVoucherModal } from '../../components/print/InstitutionalVoucherModal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { formatDate, statusChip, TerraProgressBar } from './bankingUi';

function assuranceLabel(
  level: BankReconciliation['assuranceLevel'],
  L: (en: string, bn: string) => string,
): string {
  if (level === 'CLOSING_BALANCE_PROVED') {
    return L('Closing balance proved', 'সমাপনী জের প্রমাণিত');
  }
  if (level === 'MOVEMENT_ONLY_QUALIFIED') {
    return L('Movement-only (no close gate)', 'শুধু লেনদেন (ক্লোজের জন্য অপর্যাপ্ত)');
  }
  return L('Unproved', 'অপ্রমাণিত');
}

function closingSourceLabel(
  source: BankReconciliation['closingBalanceSource'],
  L: (en: string, bn: string) => string,
): string {
  if (source === 'STATEMENT_LINES') {
    return L('Imported statement lines', 'আমদানিকৃত বিবরণীর সারি');
  }
  if (source === 'EXPLICIT_CONFIRMATION') {
    return L('Explicit statement confirmation', 'স্বতন্ত্র বিবরণী নিশ্চিতকরণ');
  }
  return L('Not supplied', 'সরবরাহ করা হয়নি');
}

export function ReconciliationPanel({
  companyId,
  bankAccountId,
  bankName,
  periods,
  periodId,
  onPeriodChange,
  canPrepare,
  canReview,
  canExport,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  bankAccountId: string;
  bankName: string;
  periods: FiscalPeriod[];
  periodId: string;
  onPeriodChange: (value: string) => void;
  canPrepare: boolean;
  canReview: boolean;
  canExport: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const auth = useAuth();
  const { locale, money } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [reconciliation, setReconciliation] = useState<BankReconciliation | null>(null);
  const [history, setHistory] = useState<BankReconciliation[]>([]);
  const [statementClosingBalance, setStatementClosingBalance] = useState('');
  const [statementEvidenceReference, setStatementEvidenceReference] = useState('');
  const [note, setNote] = useState('');
  const [evidenceReference, setEvidenceReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [printBrsOpen, setPrintBrsOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'PREPARE' | 'REVIEW' | null>(null);

  const load = useCallback(async () => {
    if (!companyId || !bankAccountId || !periodId) {
      setReconciliation(null);
      return;
    }
    setError(null);
    try {
      const [current, historyResponse] = await Promise.all([
        bankingApi.reconciliation(companyId, bankAccountId, periodId),
        bankingApi.reconciliations(companyId, bankAccountId),
      ]);
      const rec = current.reconciliation;
      setReconciliation(rec);
      setHistory(historyResponse.reconciliations);
      setStatementClosingBalance(
        rec.closingBalanceSource === 'EXPLICIT_CONFIRMATION' && rec.proof.statement.closingBalanceBdt !== null
          ? rec.proof.statement.closingBalanceBdt
          : '',
      );
      setStatementEvidenceReference(rec.statementEvidenceReference ?? '');
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  }, [companyId, bankAccountId, periodId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const selectedPeriod = periods.find((period) => period.id === periodId) ?? null;
  const canSelfReview = Boolean(
    reconciliation?.id &&
      reconciliation.preparedBy !== auth.user?.id &&
      reconciliation.canReview &&
      canReview,
  );
  const blockers = reconciliation?.proof.blockers ?? [];
  const warnings = reconciliation?.proof.warnings ?? [];

  const prepare = async (): Promise<void> => {
    if (!companyId || !bankAccountId || !periodId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const trimmedBal = statementClosingBalance.trim();
      const trimmedEv = statementEvidenceReference.trim();
      const response = await bankingApi.prepareReconciliation(companyId, bankAccountId, periodId, {
        ...(trimmedBal
          ? {
              statementClosingBalance: trimmedBal,
              statementEvidenceReference: trimmedEv || null,
            }
          : reconciliation?.closingBalanceSource === 'EXPLICIT_CONFIRMATION'
            ? { clearConfirmedClosingBalance: true }
            : {}),
      });
      setReconciliation(response.reconciliation);
      setNotice(
        response.reconciliation.status === 'PREPARED'
          ? response.reconciliation.satisfiesCloseBalanceGate
            ? L(
                'Reconciliation prepared with closing-balance proof. A different reviewer must sign off.',
                'সমাপনী জের প্রমাণসহ মিলকরণ প্রস্তুত হয়েছে। স্বাক্ষরের জন্য এখন অন্য একজন পর্যালোচকের প্রয়োজন।',
              )
            : L(
                'Qualified movement-only reconciliation prepared. It cannot clear period close until closing balance proof is supplied.',
                'সীমিত লেনদেন-ভিত্তিক মিলকরণ প্রস্তুত হয়েছে। সমাপনী জেরের প্রমাণ ছাড়া এটি হিসাবকাল বন্ধের শর্ত পূরণ করবে না।',
              )
          : L(
              'Draft reconciliation saved. Resolve the listed blockers, then prepare again.',
              'খসড়া মিলকরণ সংরক্ষিত হয়েছে। তালিকাভুক্ত প্রতিবন্ধকতাগুলো সমাধান করে আবার প্রস্তুত করুন।',
            ),
      );
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setConfirmAction(null);
      setBusy(false);
    }
  };

  const review = async (): Promise<void> => {
    if (!reconciliation?.id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.reviewReconciliation(companyId, reconciliation.id, {
        note: note.trim() || null,
        evidenceReference: evidenceReference.trim() || null,
      });
      setReconciliation(response.reconciliation);
      setNotice(
        response.reconciliation.status === 'LOCKED'
          ? L(
              'Reconciliation reviewed and immediately locked because the period is already closed.',
              'হিসাবকাল ইতোমধ্যে বন্ধ থাকায় মিলকরণ পর্যালোচনা করে তাৎক্ষণিক লক করা হয়েছে।',
            )
          : L(
              'Reconciliation reviewed and signed off. The preparation and review are separately audited.',
              'মিলকরণ পর্যালোচনা ও স্বাক্ষর সম্পন্ন হয়েছে। প্রস্তুতি ও পর্যালোচনা পৃথকভাবে অডিট করা হয়েছে।',
            ),
      );
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setConfirmAction(null);
      setBusy(false);
    }
  };

  const download = async (): Promise<void> => {
    if (!reconciliation?.id) return;
    setBusy(true);
    setError(null);
    try {
      const response = await bankingApi.report(companyId, reconciliation.id);
      const blob = new Blob([response.content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = response.filename;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(L('Reconciliation report exported and audited.', 'মিলকরণ প্রতিবেদন এক্সপোর্ট ও অডিট হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const periodOptions = useMemo(
    () => periods.map((period) => ({ value: period.id, label: `${period.code} — ${period.label} (${humanizeEnumLabel(period.status, locale)})` })),
    [periods, locale],
  );

  if (!companyId) return null;

  return (
    <div className="space-y-4">
      <section className="ql-apple-card ql-card-pad">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold text-ql-ink">{bankName}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Compare your imported statement against general ledger balances, prepare your reconciliation summary, and send it to a teammate to review and finalize for the period.',
                'আমদানিকৃত স্টেটমেন্টের সাথে জেনারেল লেজার ব্যালেন্স তুলনা করুন, মিলকরণ সারাংশ প্রস্তুত করুন এবং সহকর্মীর পর্যালোচনা ও চূড়ান্ত অনুমোদনের জন্য পাঠান।',
              )}
            </p>
          </div>
          <label className="min-w-[260px] text-xs font-semibold text-ql-ink-muted">
            {L('Accounting period', 'হিসাবকাল')}
            <select className="ql-select mt-1 min-h-11 w-full text-[13px]" value={periodId} onChange={(event) => onPeriodChange(event.target.value)}>
              <option value="">{L('Choose period', 'হিসাবকাল নির্বাচন করুন')}</option>
              {periodOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>

        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}
        {periods.length === 0 ? (
          <div className="mt-4">
            <Notice
              message={L('No accounting period exists. Generate the fiscal year before reconciling.', 'কোনো হিসাবকাল নেই। মিলকরণের আগে অর্থবছর তৈরি করুন।')}
              tone="warning"
            />
          </div>
        ) : null}

        {reconciliation ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <article className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <p className="text-xs font-medium text-ql-ink-muted">{L('Reconciliation', 'মিলকরণ')}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {statusChip(reconciliation.status, locale)}
                  <span
                    className={`ql-badge ${
                      reconciliation.assuranceLevel === 'CLOSING_BALANCE_PROVED'
                        ? 'ql-badge-success'
                        : reconciliation.assuranceLevel === 'MOVEMENT_ONLY_QUALIFIED'
                          ? 'ql-badge-warning'
                          : 'ql-badge-danger'
                    }`}
                  >
                    {assuranceLabel(reconciliation.assuranceLevel, L)}
                  </span>
                </div>
                <p className="mt-2 text-xs text-ql-ink-muted">
                  <span className="ql-num font-medium text-ql-ink">{reconciliation.periodCode}</span> · {humanizeEnumLabel(reconciliation.periodStatus, locale)}
                </p>
              </article>
              <article className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <p className="text-xs font-medium text-ql-ink-muted">{L('Statement closing', 'স্টেটমেন্ট সমাপনী')}</p>
                <p className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
                  {reconciliation.proof.statement.closingBalanceBdt ?? L('not supplied', 'সরবরাহ করা হয়নি')}
                </p>
                <p className="ql-num mt-1 text-xs text-ql-ink-muted">
                  {L('Movement', 'লেনদেন')} {money(BigInt(reconciliation.proof.statement.movementPoisha))}
                </p>
              </article>
              <article className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <p className="text-xs font-medium text-ql-ink-muted">{L('GL closing', 'জিএল সমাপনী')}</p>
                <p className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">{reconciliation.proof.gl.closingBalanceBdt}</p>
                <p className="ql-num mt-1 text-xs text-ql-ink-muted">{L('Movement', 'লেনদেন')} {money(BigInt(reconciliation.proof.gl.movementPoisha))}</p>
              </article>
              <article className={`rounded-xl border p-3.5 ${BigInt(reconciliation.proof.differencePoisha) === 0n ? 'border-ql-success/40 bg-ql-success-soft/45' : 'border-ql-danger/40 bg-ql-danger-soft/45'}`}>
                <p className="text-xs font-medium text-ql-ink-muted">{L('Difference', 'পার্থক্য')}</p>
                <p className={`ql-num mt-1.5 text-[18px] font-semibold ${BigInt(reconciliation.proof.differencePoisha) === 0n ? 'text-ql-success' : 'text-ql-danger'}`}>
                  {reconciliation.proof.differenceBdt}
                </p>
                <p className="mt-1 text-xs text-ql-ink-muted">{humanizeEnumLabel(reconciliation.proof.differenceBasis, locale)}</p>
              </article>
            </div>

            <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted/30 p-3.5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ql-ink-muted">{L('Statement line completion', 'বিবরণী লাইন সম্পন্নতা')}</span>
                <span className="ql-num font-semibold text-ql-accent">
                  {reconciliation.proof.statement.lineCount > 0
                    ? `${Math.round((reconciliation.proof.statement.matchedCount / reconciliation.proof.statement.lineCount) * 100)}%`
                    : '0%'}{' '}
                  ({reconciliation.proof.statement.matchedCount}/{reconciliation.proof.statement.lineCount})
                </span>
              </div>
              <TerraProgressBar
                value={reconciliation.proof.statement.matchedCount}
                max={Math.max(reconciliation.proof.statement.lineCount, 1)}
              />
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
              {[
                { label: L('Lines', 'সারি'), value: reconciliation.proof.statement.lineCount },
                { label: L('Matched', 'মিলিত'), value: reconciliation.proof.statement.matchedCount },
                { label: L('Partial', 'আংশিক'), value: reconciliation.proof.statement.partialCount },
                { label: L('Unmatched', 'অমিলিত'), value: reconciliation.proof.statement.unmatchedCount },
                { label: L('Categorised', 'শ্রেণীবদ্ধ'), value: reconciliation.proof.statement.categorizedCount },
                { label: L('Excluded', 'বাদকৃত'), value: reconciliation.proof.statement.excludedCount },
              ].map((entry) => (
                <div key={entry.label} className="rounded-lg border border-ql-border bg-ql-surface px-3 py-2">
                  <p className="text-xs text-ql-ink-muted">{entry.label}</p>
                  <p className="ql-num mt-1 text-[16px] font-semibold text-ql-ink">{entry.value}</p>
                </div>
              ))}
            </div>

            {blockers.length > 0 ? (
              <div className="ql-alert ql-alert-danger mt-4 text-[13px]">
                <p className="flex items-center gap-1.5 font-semibold"><AlertTriangle size={15} aria-hidden="true" /> {L('Sign-off blockers', 'স্বাক্ষরের প্রতিবন্ধকতা')}</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                  {blockers.map((blocker) => (
                    <li key={blocker.code}><strong className="ql-num">{blocker.code}</strong>: {blocker.message}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="ql-alert ql-alert-success mt-4 text-[13px]">
                <p className="flex items-center gap-1.5 font-semibold"><CheckCircle2 size={15} aria-hidden="true" /> {L('No blockers', 'কোনো প্রতিবন্ধকতা নেই')}</p>
                <p className="mt-1 text-xs">
                  {L(
                    'All lines in the period are matched or explicitly excluded and the GL/statement difference is zero.',
                    'এই হিসাবকালের সকল সারি মিলানো বা সুস্পষ্টভাবে বাদ দেওয়া হয়েছে এবং জিএল ও স্টেটমেন্টের পার্থক্য শূন্য।',
                  )}
                </p>
              </div>
            )}

            {warnings.length > 0 ? (
              <div className="ql-alert ql-alert-warning mt-3 text-xs">
                {warnings.map((warning) => (
                  <p key={warning} className="flex items-start gap-1.5"><AlertTriangle size={13} aria-hidden="true" className="mt-0.5 shrink-0" /> {warning}</p>
                ))}
              </div>
            ) : null}

            <div className="mt-4 grid gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ql-ink-muted">
                  <ShieldCheck size={13} aria-hidden="true" /> {L('Preparer', 'প্রস্তুতকারী')}
                </p>
                <p className="mt-1 text-[13px] font-semibold text-ql-ink">{reconciliation.preparedByName ?? L('Not prepared', 'প্রস্তুত হয়নি')}</p>
                <p className="mt-1 text-xs text-ql-ink-muted">
                  {reconciliation.preparedAt
                    ? <span className="ql-num">{formatDate(reconciliation.preparedAt)}</span>
                    : L('Prepare the reconciliation to record the maker.', 'প্রস্তুতকারী হিসেবে নথিভুক্ত করতে মিলকরণ প্রস্তুত করুন।')}
                </p>
                {reconciliation.status !== 'REVIEWED' && reconciliation.status !== 'LOCKED' ? (
                  <div className="mt-3 space-y-2">
                    <Field label={L('Independent closing balance (BDT, optional)', 'স্বাধীন সমাপনী জের (টাকা, ঐচ্ছিক)')}>
                      <input
                        className={`${INPUT_CLASS} ql-num`}
                        value={statementClosingBalance}
                        onChange={(event) => setStatementClosingBalance(event.target.value)}
                        placeholder={L('e.g. 10000.00 (for nil-activity or balance-less CSV)', 'যেমন: 10000.00')}
                        maxLength={40}
                        disabled={!canPrepare || busy}
                      />
                    </Field>
                    <Field label={L('Statement evidence reference (required if balance supplied)', 'বিবরণী প্রমাণ রেফারেন্স (জের দিলে আবশ্যক)')}>
                      <input
                        className={INPUT_CLASS}
                        value={statementEvidenceReference}
                        onChange={(event) => setStatementEvidenceReference(event.target.value)}
                        placeholder={L('e.g. BRAC-STMT-2026-02.pdf', 'যেমন: BRAC-STMT-2026-02.pdf')}
                        maxLength={500}
                        disabled={!canPrepare || busy}
                      />
                    </Field>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => setConfirmAction('PREPARE')}
                  disabled={busy || !canPrepare || reconciliation.status === 'REVIEWED' || reconciliation.status === 'LOCKED'}
                  className="ql-btn ql-btn-secondary mt-3 min-h-11 w-full text-[13px]"
                >
                  {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <CheckCircle2 size={15} aria-hidden="true" />}
                  {reconciliation.status === 'DRAFT' ? L('Prepare reconciliation', 'মিলকরণ প্রস্তুত করুন') : L('Re-prepare reconciliation', 'পুনরায় প্রস্তুত করুন')}
                </button>
              </div>
              <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ql-ink-muted">
                  <LockKeyhole size={13} aria-hidden="true" /> {L('Reviewer sign-off', 'পর্যালোচকের স্বাক্ষর')}
                </p>
                <p className="mt-1 text-[13px] font-semibold text-ql-ink">{reconciliation.reviewedByName ?? L('Awaiting review', 'পর্যালোচনার অপেক্ষায়')}</p>
                <p className="mt-1 text-xs text-ql-ink-muted">
                  {reconciliation.reviewedAt
                    ? <span className="ql-num">{formatDate(reconciliation.reviewedAt)}</span>
                    : L('A different controller or administrator must review.', 'অন্য একজন কন্ট্রোলার বা প্রশাসকের পর্যালোচনা প্রয়োজন।')}
                </p>
                {reconciliation.status === 'PREPARED' ? (
                  <div className="mt-3 space-y-2">
                    <Field
                      label={
                        reconciliation.assuranceLevel === 'MOVEMENT_ONLY_QUALIFIED'
                          ? L('Review note (required, min 3 chars for qualified movement-only)', 'পর্যালোচনা নোট (সীমিত মিলকরণের জন্য কমপক্ষে ৩ অক্ষর আবশ্যক)')
                          : L('Review note', 'পর্যালোচনা নোট')
                      }
                    >
                      <input className={INPUT_CLASS} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} disabled={busy || !canSelfReview} />
                    </Field>
                    <Field label={L('Evidence reference', 'প্রমাণ রেফারেন্স')}>
                      <input className={INPUT_CLASS} value={evidenceReference} onChange={(event) => setEvidenceReference(event.target.value)} maxLength={500} disabled={busy || !canSelfReview} />
                    </Field>
                    <button type="button" onClick={() => setConfirmAction('REVIEW')} disabled={busy || !canSelfReview} className="ql-btn ql-btn-primary min-h-11 w-full text-[13px]">
                      {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <ShieldCheck size={15} aria-hidden="true" />} {L('Review and sign off', 'পর্যালোচনা ও স্বাক্ষর করুন')}
                    </button>
                    {!canSelfReview ? (
                      <p className="text-xs text-ql-ink-muted">
                        {reconciliation.preparedBy === auth.user?.id
                          ? L('You prepared this reconciliation. A different reviewer must sign it off.', 'আপনি এটি প্রস্তুত করেছেন। অন্য একজন পর্যালোচককে স্বাক্ষর করতে হবে।')
                          : L('A controller or administrator with approval permission must review it.', 'অনুমোদন ক্ষমতাসম্পন্ন কন্ট্রোলার বা প্রশাসকের পর্যালোচনা প্রয়োজন।')}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {reconciliation.status === 'REVIEWED' || reconciliation.status === 'LOCKED' ? (
                  <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-ql-success">
                    <CheckCircle2 size={13} aria-hidden="true" /> {L('Signed off', 'স্বাক্ষরিত')}
                    {reconciliation.status === 'LOCKED' ? ` · ${L('locked by the closed period', 'বন্ধ হিসাবকাল দ্বারা লককৃত')}` : ''}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPrintBrsOpen(true)}
                className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                data-testid="print-brs-signoff-btn"
              >
                <Printer size={15} aria-hidden="true" /> {L('Print BRS Sign-Off', 'বিআরএস স্বাক্ষরপত্র প্রিন্ট')}
              </button>
              <button type="button" onClick={() => void download()} disabled={busy || !canExport || !reconciliation.id} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                <Download size={15} aria-hidden="true" /> {L('Export reconciliation report (CSV)', 'মিলকরণ প্রতিবেদন এক্সপোর্ট (CSV)')}
              </button>
              {!canExport ? (
                <span className="self-center text-xs text-ql-ink-muted">
                  {L('Export permission is required.', 'এক্সপোর্ট অনুমতি প্রয়োজন।')}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className="mt-4 space-y-3">
            <Notice message={L('Choose an accounting period to load its reconciliation.', 'মিলকরণ লোড করতে একটি হিসাবকাল নির্বাচন করুন।')} />
            <button
              type="button"
              onClick={() => setPrintBrsOpen(true)}
              className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
              data-testid="print-brs-signoff-btn"
            >
              <Printer size={15} aria-hidden="true" /> {L('Print BRS Sign-Off', 'বিআরএস স্বাক্ষরপত্র প্রিন্ট')}
            </button>
          </div>
        )}
      </section>

      <InstitutionalVoucherModal
        open={printBrsOpen}
        onClose={() => setPrintBrsOpen(false)}
        locale={locale}
        voucher={{
          kind: 'BRS_STATEMENT',
          companyName: auth.activeCompany?.legalName ?? 'Bangladesh Statutory Entity',
          companyBin: auth.activeCompany?.bin ?? null,
          companyTin: auth.activeCompany?.tin ?? null,
          voucherNo: reconciliation?.id
            ? `BRS-${reconciliation.periodCode}-${reconciliation.id.slice(0, 6).toUpperCase()}`
            : `BRS-${selectedPeriod?.code ?? 'DRAFT'}`,
          date:
            reconciliation?.proof.periodEnd ??
            selectedPeriod?.endDate ??
            new Date().toISOString().slice(0, 10),
          status: reconciliation?.status ?? 'DRAFT',
          counterpartyName: bankName,
          narration:
            reconciliation?.reviewNote ??
            `Bank Reconciliation Statement (BRS) for ${bankName} — Period ${reconciliation?.periodCode ?? selectedPeriod?.code ?? ''}`,
          metadata: [
            {
              labelEn: 'GL Account Code',
              labelBn: 'জিএল হিসাব কোড',
              value: reconciliation?.glAccountCode ?? '1010',
            },
            {
              labelEn: 'Accounting Period',
              labelBn: 'হিসাবকাল',
              value: `${reconciliation?.periodCode ?? selectedPeriod?.code ?? '—'} (${humanizeEnumLabel(reconciliation?.periodStatus ?? selectedPeriod?.status ?? 'OPEN', locale)})`,
            },
            {
              labelEn: 'Assurance Level',
              labelBn: 'প্রমাণের স্তর',
              value: reconciliation
                ? assuranceLabel(reconciliation.assuranceLevel, L)
                : L('Unproved', 'অপ্রমাণিত'),
            },
            {
              labelEn: 'Closing Balance Source',
              labelBn: 'সমাপনী জেরের উৎস',
              value: reconciliation
                ? closingSourceLabel(reconciliation.closingBalanceSource, L)
                : L('Not supplied', 'সরবরাহ করা হয়নি'),
            },
            {
              labelEn: 'Statement Matching',
              labelBn: 'বিবরণী সমন্বয়',
              value: `${reconciliation?.proof.statement.matchedCount ?? 0} matched · ${reconciliation?.proof.statement.unmatchedCount ?? 0} unmatched`,
            },
          ],
          lines: [
            {
              lineNo: 1,
              description:
                reconciliation?.proof.statement.closingBalancePoisha !== null &&
                reconciliation?.proof.statement.closingBalancePoisha !== undefined
                  ? 'Bank Statement Closing Balance (ব্যাংক বিবরণীর সমাপনী জের)'
                  : 'Bank Statement Closing Balance — Not Supplied (ব্যাংক বিবরণীর সমাপনী জের সরবরাহ করা হয়নি)',
              unit: 'STMT',
              quantity: '1',
              basePoisha: reconciliation?.proof.statement.closingBalancePoisha ?? '0',
              vatPoisha: '0',
              totalPoisha: reconciliation?.proof.statement.closingBalancePoisha ?? '0',
            },
            {
              lineNo: 2,
              description:
                'Documented Timing Differences & Open Items (সময়গত পার্থক্য ও অনিষ্পন্ন সমন্বয়)',
              unit: 'ADJ',
              quantity: (() => {
                const openCount =
                  (reconciliation?.proof.statement.unmatchedCount ?? 0) +
                  (reconciliation?.proof.statement.partialCount ?? 0);
                if (openCount > 0) return String(openCount);
                return reconciliation?.proof.timingDifferencePoisha &&
                  reconciliation.proof.timingDifferencePoisha !== '0'
                  ? '1'
                  : '0';
              })(),
              basePoisha: reconciliation?.proof.timingDifferencePoisha ?? '0',
              vatPoisha: '0',
              totalPoisha: reconciliation?.proof.timingDifferencePoisha ?? '0',
            },
            {
              lineNo: 3,
              description: 'General Ledger Book Closing Balance (জেনারেল লেজার বুক ব্যালেন্স)',
              unit: 'BOOK',
              quantity: '1',
              basePoisha: reconciliation?.proof.gl.closingBalancePoisha ?? '0',
              vatPoisha: '0',
              totalPoisha: reconciliation?.proof.gl.closingBalancePoisha ?? '0',
            },
            {
              lineNo: 4,
              description: 'Unreconciled Variance (অমীমাংসিত পার্থক্য)',
              unit: 'VAR',
              quantity: '1',
              basePoisha: reconciliation?.proof.differencePoisha ?? '0',
              vatPoisha: '0',
              totalPoisha: reconciliation?.proof.differencePoisha ?? '0',
            },
          ],
          glLines: [
            {
              accountCode: reconciliation?.glAccountCode ?? '1010',
              accountName: `${bankName} — GL Book Period Movement`,
              memo: `Statement Lines: ${reconciliation?.proof.statement.lineCount ?? 0}`,
              debitPoisha: reconciliation?.proof.gl.debitPoisha ?? '0',
              creditPoisha: reconciliation?.proof.gl.creditPoisha ?? '0',
            },
          ],
          totalPoisha: reconciliation?.proof.gl.closingBalancePoisha ?? '0',
          preparedBy: reconciliation?.preparedByName ?? auth.user?.name ?? 'Prepared By (Maker)',
          checkedBy: reconciliation?.reviewedByName ?? 'Checked By (Reviewer)',
          approvedBy: reconciliation?.reviewedByName ?? 'Approved By (Controller)',
        }}
      />

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="text-[18px] font-semibold text-ql-ink">{L('Sign-off history', 'স্বাক্ষরের ইতিহাস')} · {bankName}</h2>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">{history.length} {L('reconciliation(s)', 'টি মিলকরণ')}</span>
        </div>
        {history.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-ql-ink-muted">
            {L('No reconciliation has been prepared for this account.', 'এই হিসাবের জন্য এখনও কোনো মিলকরণ প্রস্তুত করা হয়নি।')}
          </p>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[720px] text-left text-xs">
              <caption className="sr-only">{L('Reconciliation history', 'মিলকরণের ইতিহাস')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Period', 'হিসাবকাল')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col">{L('Prepared by', 'প্রস্তুতকারী')}</th>
                  <th scope="col">{L('Reviewed by', 'পর্যালোচক')}</th>
                  <th scope="col" className="text-right">{L('Difference', 'পার্থক্য')}</th>
                  <th scope="col">{L('Locked', 'লক তারিখ')}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry) => (
                  <tr key={entry.id ?? entry.periodId}>
                    <td className="ql-num font-semibold text-ql-ink">{entry.periodCode}</td>
                    <td>{statusChip(entry.status, locale)}</td>
                    <td>{entry.preparedByName ?? '—'}</td>
                    <td>{entry.reviewedByName ?? '—'}</td>
                    <td className={`ql-num text-right ${BigInt(entry.differencePoisha) === 0n ? 'text-ql-success' : 'text-ql-danger'}`}>
                      {entry.differenceBdt}
                    </td>
                    <td className="ql-num">{entry.lockedAt ? formatDate(entry.lockedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      <ConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => void (confirmAction === 'PREPARE' ? prepare() : review())}
        locale={locale}
        loading={busy}
        tone="brand"
        title={
          confirmAction === 'PREPARE'
            ? L('Prepare reconciliation snapshot?', 'মিলকরণ স্ন্যাপশট প্রস্তুত করবেন?')
            : L('Review and sign off reconciliation?', 'মিলকরণ পর্যালোচনা ও স্বাক্ষর করবেন?')
        }
        description={
          confirmAction === 'PREPARE'
            ? L(
                `Prepare the ${selectedPeriod?.code ?? ''} reconciliation for ${bankName}? The snapshot records the statement and GL counts, movement and difference. It is not a sign-off.`,
                `${bankName}-এর ${selectedPeriod?.code ?? ''} হিসাবকালের মিলকরণ প্রস্তুত করবেন? এতে স্টেটমেন্ট ও জিএল-এর সংখ্যা, লেনদেন ও পার্থক্য রেকর্ড হবে। এটি চূড়ান্ত স্বাক্ষর নয়।`,
              )
            : L(
                `Sign off the ${selectedPeriod?.code ?? ''} reconciliation for ${bankName}? This is an audited reviewer sign-off. It is locked when the accounting period is closed.`,
                `${bankName}-এর ${selectedPeriod?.code ?? ''} হিসাবকালের মিলকরণ স্বাক্ষর করবেন? এটি অডিটকৃত পর্যালোচকের স্বাক্ষর এবং হিসাবকাল বন্ধ হলে লক হয়ে যায়।`,
              )
        }
        confirmLabel={
          confirmAction === 'PREPARE'
            ? L('Prepare reconciliation', 'প্রস্তুত করুন')
            : L('Sign off reconciliation', 'স্বাক্ষর করুন')
        }
      />
    </div>
  );
}
