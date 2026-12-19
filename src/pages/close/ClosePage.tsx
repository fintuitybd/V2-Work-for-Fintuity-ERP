import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Download,
  FileCheck2,
  Lock,
  LockOpen,
  RefreshCcw,
  Send,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi, type FiscalPeriod, type FiscalYear, type SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { PageHeader } from '../../shell/PageHeader';
import {
  closeApi,
  type CloseCheck,
  type CloseRun,
  type FiscalYearCloseResult,
  type SuspenseItem,
  type SuspenseResolution,
} from '../../close/api';

function formatInstant(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

function downloadText(text: string, filename: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function checkLabel(check: CloseCheck, isBn: boolean): string {
  if (!check.applicable) return isBn ? 'প্রযোজ্য নয়' : 'Not applicable';
  return check.passed ? (isBn ? 'সম্পন্ন' : 'Complete') : isBn ? 'মনোযোগ প্রয়োজন' : 'Needs attention';
}

function statusChip(status: CloseRun['status']): string {
  switch (status) {
    case 'APPROVED':
      return 'ql-badge ql-badge-success';
    case 'SUBMITTED':
      return 'ql-badge ql-badge-warn';
    case 'REJECTED':
      return 'ql-badge ql-badge-danger';
    case 'REOPENED':
      return 'ql-badge ql-badge-neutral';
    default:
      return 'ql-badge ql-badge-neutral';
  }
}

export function selectCloseRun<T extends Pick<CloseRun, 'id' | 'periodId'>>(
  runs: readonly T[],
  periodId: string,
  runId?: string,
): T | null {
  return runs.find((run) => run.periodId === periodId && (!runId || run.id === runId)) ?? null;
}

export default function ClosePage({
  initialView,
  initialTarget,
}: {
  initialView?: { periods: FiscalPeriod[]; runs: CloseRun[]; periodId?: string };
  initialTarget?: { periodId: string; runId: string };
}) {
  const { locale, money } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const isBn = locale === 'bn-BD';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const canPrepare = auth.hasCompanyPermission('SUBMIT_CLOSE_MAKER');
  const canApprove = auth.hasCompanyPermission('APPROVE_CLOSE_CHECKER');
  const canReopen = auth.hasCompanyPermission('REOPEN_PERIOD');
  const canExport = auth.hasCompanyPermission('EXPORT_DATA');

  const [periods, setPeriods] = useState<FiscalPeriod[]>(initialView?.periods ?? []);
  const [fiscalYears, setFiscalYears] = useState<FiscalYear[]>([]);
  const [selectedFiscalYearId, setSelectedFiscalYearId] = useState('');
  const [yearEndReason, setYearEndReason] = useState('');
  const [yearEndConfirmOpen, setYearEndConfirmOpen] = useState(false);
  const [yearEndResult, setYearEndResult] = useState<FiscalYearCloseResult | null>(null);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [periodId, setPeriodId] = useState(initialTarget?.periodId ?? initialView?.periodId ?? initialView?.periods[0]?.id ?? '');
  const [runs, setRuns] = useState<CloseRun[]>(initialView?.runs ?? []);
  const [suspenseItems, setSuspenseItems] = useState<SuspenseItem[]>([]);
  const [suspenseRequests, setSuspenseRequests] = useState<SuspenseResolution[]>([]);
  const [suspenseAccounts, setSuspenseAccounts] = useState<Array<{ id: string; code: string; nameEn: string }>>([]);
  const [evidenceReference, setEvidenceReference] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [decisionOpen, setDecisionOpen] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [resolveItem, setResolveItem] = useState<SuspenseItem | null>(null);
  const [resolveTarget, setResolveTarget] = useState('');
  const [resolveReason, setResolveReason] = useState('');
  const [resolveAttachment, setResolveAttachment] = useState('');
  const [suspenseDecision, setSuspenseDecision] = useState<{ id: string; action: 'APPROVE' | 'REJECT' } | null>(null);
  const [suspenseDecisionReason, setSuspenseDecisionReason] = useState('');
  const [loading, setLoading] = useState(!initialView);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedPeriod = periods.find((period) => period.id === periodId) ?? null;
  const targetedRunId = periodId === initialTarget?.periodId ? initialTarget.runId : undefined;
  const selectedRun = selectCloseRun(runs, periodId, targetedRunId);
  const activeChecks = selectedRun?.checks ?? [];
  const failedChecks = activeChecks.filter((check) => check.applicable && !check.passed);
  const passedCount = activeChecks.filter((check) => check.applicable && check.passed).length;

  const loadBase = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [periodResponse, accountResponse, suspenseResponse, fyResponse] = await Promise.all([
        setupApi.periods(companyId),
        setupApi.accounts(companyId),
        closeApi.suspense(companyId),
        setupApi.fiscalYears(companyId).catch(() => ({ fiscalYears: [] as FiscalYear[] })),
      ]);
      setPeriods(periodResponse.periods);
      setFiscalYears(fyResponse.fiscalYears);
      setAccounts(accountResponse.accounts.filter((account) => account.isActive));
      setSuspenseItems(suspenseResponse.suspense.items);
      setSuspenseRequests(suspenseResponse.suspense.requests);
      setSuspenseAccounts(suspenseResponse.suspense.accounts);
      setPeriodId((current) => {
        if (current && (current === initialTarget?.periodId || periodResponse.periods.some((period) => period.id === current))) return current;
        const open = periodResponse.periods.find((period) => period.status === 'OPEN');
        return open?.id ?? periodResponse.periods[0]?.id ?? '';
      });
      setSelectedFiscalYearId((current) => {
        if (current) return current;
        if (fyResponse.fiscalYears.length > 0) {
          return fyResponse.fiscalYears[0]!.id;
        }
        return periodResponse.periods[0]?.fiscalYearId ?? '';
      });
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, initialTarget?.periodId]);

  const loadRuns = useCallback(async () => {
    if (!companyId || !selectedPeriod) {
      setRuns([]);
      return;
    }
    try {
      const response = await closeApi.list(companyId, periodId);
      setRuns(response.closeRuns);
      const run = selectCloseRun(response.closeRuns, periodId, targetedRunId);
      setEvidenceReference(run?.evidenceReference ?? '');
      setEvidenceNote(run?.evidenceNote ?? '');
      if (targetedRunId && !run) {
        setError(L('This close run is unavailable in the selected period.', 'নির্বাচিত হিসাবকালে এই সমাপনী রান উপলব্ধ নয়।'));
      }
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  }, [companyId, periodId, selectedPeriod, targetedRunId, L]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const reload = async (message: string): Promise<void> => {
    await loadRuns();
    const response = await closeApi.suspense(companyId);
    setSuspenseItems(response.suspense.items);
    setSuspenseRequests(response.suspense.requests);
    setSuspenseAccounts(response.suspense.accounts);
    setNotice(message);
  };

  const runAction = async (action: () => Promise<void>, success: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const createRun = () =>
    runAction(async () => {
      if (!selectedPeriod || targetedRunId) return;
      const response = await closeApi.create(companyId, periodId);
      setRuns([response.closeRun, ...runs]);
      await reload(L('Close run prepared from the current control results.', 'বর্তমান নিয়ন্ত্রণ ফলাফল থেকে সমাপনী রান প্রস্তুত হয়েছে।'));
    }, L('Close run prepared.', 'সমাপনী রান প্রস্তুত হয়েছে।'));

  const refreshRun = () =>
    runAction(async () => {
      if (!selectedRun) return;
      const response = await closeApi.refresh(companyId, selectedRun.id);
      setRuns((entries) => entries.map((entry) => entry.id === response.closeRun.id ? response.closeRun : entry));
      setNotice(L('Control results recalculated.', 'নিয়ন্ত্রণ ফলাফল পুনঃগণনা হয়েছে।'));
    }, L('Control results recalculated.', 'নিয়ন্ত্রণ ফলাফল পুনঃগণনা হয়েছে।'));

  const submitRun = () =>
    runAction(async () => {
      if (!selectedRun) return;
      const response = await closeApi.submit(
        companyId,
        selectedRun.id,
        evidenceReference.trim(),
        evidenceNote.trim() || undefined,
      );
      setRuns((entries) => entries.map((entry) => entry.id === response.closeRun.id ? response.closeRun : entry));
      setNotice(L('Close sent for reviewer approval.', 'সমাপনী পর্যালোচকের অনুমোদনের জন্য পাঠানো হয়েছে।'));
    }, L('Close submitted.', 'সমাপনী জমা হয়েছে।'));

  const decide = (action: 'APPROVE' | 'REJECT') => {
    if (!selectedRun) return;
    void runAction(async () => {
      const response = await closeApi.decide(companyId, selectedRun.id, action, decisionReason.trim());
      setRuns((entries) => entries.map((entry) => entry.id === response.closeRun.id ? response.closeRun : entry));
      if (action === 'APPROVE') await loadBase();
      setDecisionOpen(null);
      setDecisionReason('');
      setNotice(
        action === 'APPROVE'
          ? L('Close approved and the period is locked.', 'সমাপনী অনুমোদিত এবং হিসাবকাল লক হয়েছে।')
          : L('Close rejected. The period remains open.', 'সমাপনী প্রত্যাখ্যাত। হিসাবকাল খোলা আছে।'),
      );
    }, action === 'APPROVE' ? L('Close approved.', 'সমাপনী অনুমোদিত।') : L('Close rejected.', 'সমাপনী প্রত্যাখ্যাত।'));
  };

  const reopen = () => {
    if (!selectedPeriod) return;
    void runAction(async () => {
      await closeApi.reopen(companyId, selectedPeriod.id, reopenReason.trim());
      setReopenOpen(false);
      setReopenReason('');
      await loadBase();
      await loadRuns();
      setNotice(L('Period reopened with an audit reason.', 'কারণসহ হিসাবকাল পুনরায় খোলা হয়েছে এবং অডিটে আছে।'));
    }, L('Period reopened.', 'হিসাবকাল পুনরায় খোলা হয়েছে।'));
  };

  const exportPack = () => {
    if (!selectedRun) return;
    void runAction(async () => {
      const exported = await closeApi.exportPack(companyId, selectedRun.id);
      downloadText(exported.text, exported.filename ?? `close-pack-${selectedRun.periodCode}.csv`);
      setNotice(L('Close pack downloaded.', 'সমাপনী প্যাক ডাউনলোড হয়েছে।'));
    }, L('Close pack downloaded.', 'সমাপনী প্যাক ডাউনলোড হয়েছে।'));
  };

  const requestSuspense = () => {
    if (!resolveItem) return;
    void runAction(async () => {
      await closeApi.requestSuspense(companyId, {
        sourceLineId: resolveItem.lineId,
        targetAccountId: resolveTarget,
        reason: resolveReason.trim(),
        attachmentReference: resolveAttachment.trim(),
      });
      setResolveItem(null);
      setResolveTarget('');
      setResolveReason('');
      setResolveAttachment('');
      await reload(L('Suspense resolution sent to a different reviewer.', 'সাসপেন্স নিষ্পত্তি ভিন্ন পর্যালোচকের কাছে পাঠানো হয়েছে।'));
    }, L('Suspense resolution requested.', 'সাসপেন্স নিষ্পত্তি অনুরোধ করা হয়েছে।'));
  };

  const decideSuspense = () => {
    if (!suspenseDecision) return;
    void runAction(async () => {
      await closeApi.decideSuspense(
        companyId,
        suspenseDecision.id,
        suspenseDecision.action,
        suspenseDecisionReason.trim(),
      );
      setSuspenseDecision(null);
      setSuspenseDecisionReason('');
      await reload(
        suspenseDecision.action === 'APPROVE'
          ? L('Suspense resolution approved and posted.', 'সাসপেন্স নিষ্পত্তি অনুমোদিত ও পোস্ট হয়েছে।')
          : L('Suspense resolution rejected.', 'সাসপেন্স নিষ্পত্তি প্রত্যাখ্যাত।'),
      );
    }, L('Suspense decision recorded.', 'সাসপেন্স সিদ্ধান্ত নথিভুক্ত হয়েছে।'));
  };

  const targetAccounts = useMemo(
    () => accounts.filter((account) => account.id !== resolveItem?.suspenseAccountId),
    [accounts, resolveItem?.suspenseAccountId],
  );

  const fiscalYearOptions = useMemo(() => {
    if (fiscalYears.length > 0) {
      return fiscalYears.map((fy) => ({
        id: fy.id,
        label: `${fy.label} (${fy.startDate} → ${fy.endDate}) · ${humanizeEnumLabel(fy.status, locale)}`,
      }));
    }
    const seen = new Set<string>();
    const derived: Array<{ id: string; label: string }> = [];
    for (const p of periods) {
      if (p.fiscalYearId && !seen.has(p.fiscalYearId)) {
        seen.add(p.fiscalYearId);
        derived.push({
          id: p.fiscalYearId,
          label: `FY (${p.code.slice(0, 4)}) · ${p.fiscalYearId.slice(0, 8)}`,
        });
      }
    }
    return derived;
  }, [fiscalYears, locale, periods]);

  const executeYearEndClose = () => {
    const fyId = selectedFiscalYearId || selectedPeriod?.fiscalYearId || '';
    if (!fyId) return;
    setYearEndConfirmOpen(true);
  };

  const confirmYearEndClose = () => {
    const fyId = selectedFiscalYearId || selectedPeriod?.fiscalYearId || '';
    if (!fyId) return;
    setYearEndConfirmOpen(false);
    void runAction(
      async () => {
        const res = await closeApi.closeFiscalYear(
          companyId,
          fyId,
          yearEndReason.trim() || 'Year-End Retained Earnings Closing Entry',
        );
        setYearEndResult(res);
        setYearEndReason('');
        await loadBase();
        await loadRuns();
      },
      L(
        'Fiscal Year closed and Retained Earnings (3200/3210) closing journal posted.',
        'অর্থবছর সমাপ্ত হয়েছে এবং সঞ্চিত মুনাফা (৩২০০/৩২১০) সমাপনী জার্নাল পোস্ট হয়েছে।',
      ),
    );
  };

  if (!auth.hasCompanyPermission('VIEW_REPORTS')) {
    return (
      <Notice
        tone="warning"
        message={L(
          'Your role cannot view the close controls. Ask a controller, owner or administrator for access.',
          'আপনার ভূমিকা সমাপনী নিয়ন্ত্রণ দেখতে পারে না। প্রবেশাধিকারের জন্য নিয়ন্ত্রক, মালিক বা প্রশাসকের কাছে জিজ্ঞাসা করুন।',
        )}
      />
    );
  }

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true" aria-live="polite">
        <span className="sr-only">{L('Loading close controls…', 'সমাপনী নিয়ন্ত্রণ লোড হচ্ছে…')}</span>
        <div className="space-y-2">
          <div className="ql-skeleton h-7 w-64" />
          <div className="ql-skeleton h-4 w-96 max-w-full" />
        </div>
        <div className="ql-card ql-card-pad space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="ql-skeleton h-12" />
            <div className="ql-skeleton h-12" />
            <div className="ql-skeleton h-12" />
            <div className="ql-skeleton h-12" />
          </div>
          <div className="ql-skeleton h-11 w-48" />
        </div>
        <div className="ql-card ql-card-pad space-y-3">
          <div className="ql-skeleton h-5 w-44" />
          <div className="ql-skeleton h-12 w-full" />
          <div className="ql-skeleton h-12 w-full" />
          <div className="ql-skeleton h-12 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={L('Period Closing & Integrity', 'হিসাবকাল সমাপনী ও অখণ্ডতা')}
        title={L('Month-end close checklist', 'মাস-শেষ সমাপনী চেকলিস্ট')}
        description={L(
          'Verify readiness checks, attach close evidence, and send the period close to a reviewer for approval and period lock.',
          'প্রস্তুতি যাচাই সম্পন্ন করুন, সমাপনী প্রমাণ সংযুক্ত করুন এবং অনুমোদন ও হিসাবকাল লক করার জন্য পর্যালোচকের কাছে পাঠান।',
        )}
        meta={
          <>
            {selectedPeriod ? (
              <span className={`ql-badge ${selectedPeriod.status === 'LOCKED' ? 'ql-badge-danger' : selectedPeriod.status === 'CLOSED' ? 'ql-badge-warning' : 'ql-badge-success'}`}>
                {selectedPeriod.status === 'LOCKED' ? <Lock size={12} aria-hidden /> : <LockOpen size={12} aria-hidden />}
                {selectedPeriod.code} · {humanizeEnumLabel(selectedPeriod.status, locale)}
              </span>
            ) : null}
            {selectedRun ? <span className={statusChip(selectedRun.status)}>{humanizeEnumLabel(selectedRun.status, locale)}</span> : null}
          </>
        }
      />

      <section className="ql-card p-4 sm:p-6">
        {error ? <div className="mb-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mb-4"><Notice message={notice} tone="success" /></div> : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(220px,1fr)_2fr] lg:items-end">
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Accounting period', 'হিসাবকাল')}
            <select className={`${INPUT_CLASS} mt-1`} value={periodId} onChange={(event) => setPeriodId(event.target.value)}>
              {periods.map((period) => (
                <option key={period.id} value={period.id}>{period.code} — {period.label} ({humanizeEnumLabel(period.status, locale)})</option>
              ))}
            </select>
          </label>
          <dl className="grid grid-cols-1 divide-y divide-ql-border border-t border-ql-border pt-3 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:border-t-0 sm:pt-0">
            <div className="py-2 sm:px-4 sm:py-0 sm:first:pl-0">
              <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Checks passed', 'উত্তীর্ণ নিয়ন্ত্রণ')}</dt>
              <dd className="ql-num mt-1 text-[20px] font-extrabold tracking-[-0.03em] text-ql-ink">{passedCount} / {activeChecks.filter((check) => check.applicable).length}</dd>
            </div>
            <div className="py-2 sm:px-4 sm:py-0">
              <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Items needing attention', 'মনোযোগ প্রয়োজন')}</dt>
              <dd className={`ql-num mt-1 text-[20px] font-extrabold tracking-[-0.03em] ${failedChecks.length ? 'text-ql-warning' : 'text-ql-success'}`}>{failedChecks.length}</dd>
            </div>
            <div className="py-2 sm:px-4 sm:py-0">
              <dt className="text-[12px] font-medium text-ql-ink-muted">{L('Open suspense items', 'খোলা সাসপেন্স আইটেম')}</dt>
              <dd className={`ql-num mt-1 text-[20px] font-extrabold tracking-[-0.03em] ${suspenseItems.length ? 'text-ql-danger' : 'text-ql-success'}`}>{suspenseItems.length}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {canPrepare && selectedPeriod && !targetedRunId && !selectedRun ? (
            <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || !periodId} onClick={() => void createRun()}>
              <FileCheck2 size={15} /> {L('Prepare close run', 'সমাপনী রান প্রস্তুত')}
            </button>
          ) : null}
          {canPrepare && selectedRun?.status === 'DRAFT' ? (
            <>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy} onClick={() => void refreshRun()}>
                <RefreshCcw size={15} /> {L('Recalculate controls', 'নিয়ন্ত্রণ পুনঃগণনা')}
              </button>
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || failedChecks.length > 0 || evidenceReference.trim().length < 3} onClick={() => void submitRun()}>
                <Send size={15} /> {L('Send period close for approval', 'হিসাবকাল সমাপনের জন্য অনুমোদন চান')}
              </button>
            </>
          ) : null}
          {canApprove && selectedRun?.status === 'SUBMITTED' ? (
            <>
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy} onClick={() => setDecisionOpen('APPROVE')}>
                <CheckCircle2 size={15} /> {L('Approve and lock', 'অনুমোদন ও লক')}
              </button>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 border-ql-danger/35 text-[13px] text-ql-danger" disabled={busy} onClick={() => setDecisionOpen('REJECT')}>
                <XCircle size={15} /> {L('Reject', 'প্রত্যাখ্যান')}
              </button>
            </>
          ) : null}
          {canReopen && selectedPeriod && (selectedPeriod.status === 'CLOSED' || selectedPeriod.status === 'LOCKED') ? (
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy} onClick={() => setReopenOpen(true)}>
              <LockOpen size={15} /> {L('Reopen period', 'হিসাবকাল পুনরায় খুলুন')}
            </button>
          ) : null}
          {canExport && selectedRun ? (
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" disabled={busy} onClick={exportPack}>
              <Download size={15} /> {L('Export close pack', 'সমাপনী প্যাক রপ্তানি')}
            </button>
          ) : null}
        </div>

        {selectedRun?.status === 'SUBMITTED' ? (
          <div className="mt-4 rounded-xl border border-ql-info/35 bg-ql-info-soft p-3 text-[12.5px] text-ql-ink">
            <p className="font-semibold">
              {L(
                'Waiting for independent reviewer approval',
                'স্বতন্ত্র পর্যালোচকের অনুমোদনের অপেক্ষায়',
              )}
            </p>
            <p className="mt-1 text-ql-ink-muted">
              {L(
                'A different reviewer (Owner or Controller) must approve or return this period. It appears in this Close checklist and on the Home approval queue.',
                'একজন ভিন্ন পর্যালোচক (মালিক বা কন্ট্রোলার)-কে এই হিসাবকাল অনুমোদন বা ফেরত পাঠাতে হবে। এটি এই সমাপনী চেকলিস্টে এবং হোমের অনুমোদন তালিকায় দেখা যাবে।',
              )}
            </p>
          </div>
        ) : null}

        {selectedRun?.status === 'DRAFT' ? (
          <div className="mt-4 grid gap-3 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-3 md:grid-cols-2">
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Evidence reference (required)', 'প্রমাণের রেফারেন্স (আবশ্যক)')}
              <input className={`${INPUT_CLASS} mt-1`} value={evidenceReference} maxLength={500} onChange={(event) => setEvidenceReference(event.target.value)} placeholder={L('Signed close file or board pack reference', 'স্বাক্ষরিত সমাপনী ফাইল বা বোর্ড প্যাক রেফারেন্স')} />
            </label>
            <label className="block text-[12px] font-semibold text-ql-ink-muted">
              {L('Evidence note', 'প্রমাণের নোট')}
              <input className={`${INPUT_CLASS} mt-1`} value={evidenceNote} maxLength={2000} onChange={(event) => setEvidenceNote(event.target.value)} />
            </label>
          </div>
        ) : null}

        {decisionOpen ? (
          <div className="mt-4 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-3">
            <p className="text-[13px] font-semibold text-ql-ink">
              {decisionOpen === 'APPROVE' ? L('Approve this close and lock the period', 'এই সমাপনী অনুমোদন করে হিসাবকাল লক করুন') : L('Reject this close', 'এই সমাপনী প্রত্যাখ্যান করুন')}
            </p>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('The reviewer must be a different person from the preparer and submitter. Your decision reason is saved in the audit log.', 'পর্যালোচক অবশ্যই প্রস্তুতকারী ও জমাদানকারীর চেয়ে ভিন্ন ব্যক্তি হতে হবে। আপনার সিদ্ধান্তের কারণ অডিট লগে সংরক্ষিত হবে।')}
            </p>
            <label className="mt-2 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Decision reason', 'সিদ্ধান্তের কারণ')}
              <textarea className={`${INPUT_CLASS} mt-1 min-h-20`} value={decisionReason} maxLength={500} onChange={(event) => setDecisionReason(event.target.value)} />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || decisionReason.trim().length < 3} onClick={() => decide(decisionOpen)}>
                {decisionOpen === 'APPROVE' ? L('Confirm approval', 'অনুমোদন নিশ্চিত') : L('Confirm rejection', 'প্রত্যাখ্যান নিশ্চিত')}
              </button>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => setDecisionOpen(null)}>{L('Cancel', 'বাতিল')}</button>
            </div>
          </div>
        ) : null}

        {reopenOpen ? (
          <div className="mt-4 rounded-xl border border-ql-warning/35 bg-ql-warning-soft p-3 text-ql-ink">
            <p className="text-[13px] font-semibold text-ql-ink">{L('Reopen a closed or locked period', 'বন্ধ বা লক করা হিসাবকাল পুনরায় খুলুন')}</p>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L('New entries will be accepted again, while the prior close approval and your reopen note remain saved in history.', 'নতুন পোস্টিং আবার গ্রহণ করা হবে, এবং পূর্ববর্তী সমাপনী অনুমোদন ও পুনরায় খোলার কারণ ইতিহাসে সংরক্ষিত থাকবে।')}
            </p>
            <label className="mt-2 block text-[12px] font-semibold text-ql-ink">
              {L('Reopen reason', 'পুনরায় খোলার কারণ')}
              <textarea className={`${INPUT_CLASS} mt-1 min-h-20`} value={reopenReason} maxLength={500} onChange={(event) => setReopenReason(event.target.value)} />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || reopenReason.trim().length < 3} onClick={reopen}>{L('Confirm reopen', 'পুনরায় খোলা নিশ্চিত')}</button>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => setReopenOpen(false)}>{L('Cancel', 'বাতিল')}</button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="ql-card overflow-hidden">
        <div className="ql-card-header">
          <div className="min-w-0 flex-1">
            <h2 className="text-[18px] font-semibold text-ql-ink">{L('Readiness checks', 'প্রস্তুতি যাচাই')}</h2>
            {selectedRun ? (() => {
              const totalApplicable = Math.max(activeChecks.filter((c) => c.applicable).length, 1);
              const pct = Math.min(100, Math.round((passedCount / totalApplicable) * 100));
              return (
                <div className="mt-2 flex max-w-md items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-ql-surface-muted">
                    <div
                      className={`h-full rounded-full transition-all ${failedChecks.length === 0 ? 'bg-ql-accent' : 'bg-ql-brand'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="ql-num text-[12px] font-semibold text-ql-ink-muted">
                    {pct}% ({passedCount}/{totalApplicable})
                  </span>
                </div>
              );
            })() : null}
          </div>
          {selectedRun ? (
            <span className="text-[12px] text-ql-ink-muted">
              {L('Prepared', 'প্রস্তুত')} {selectedRun.preparedByName} · {formatInstant(selectedRun.preparedAt)}
            </span>
          ) : null}
        </div>
        {!selectedRun ? (
          <p className="px-5 py-8 text-center text-[13px] text-ql-ink-muted">{L('No close run exists for this period. Prepare one to evaluate the controls.', 'এই হিসাবকালের কোনো সমাপনী রান নেই। নিয়ন্ত্রণ মূল্যায়নের জন্য একটি প্রস্তুত করুন।')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 sm:p-5 md:grid-cols-2">
            {selectedRun.checks.map((check) => {
              const isPassed = check.applicable && check.passed;
              const isAttention = check.applicable && !check.passed;
              return (
                <div
                  key={check.key}
                  className={`flex flex-col justify-between gap-3 rounded-ql border p-4 transition-colors ${
                    isAttention
                      ? 'border-ql-warning/40 bg-ql-warning-soft/35'
                      : isPassed
                        ? 'border-ql-border bg-ql-surface'
                        : 'border-ql-border bg-ql-surface-muted/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold leading-snug text-ql-ink">
                        {isBn ? check.labelBn : check.labelEn}
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-ql-ink-muted">
                        {isBn ? check.detailBn : check.detailEn}
                      </p>
                      {check.differencePoisha && check.differencePoisha !== '0' ? (
                        <p className="ql-num mt-1.5 inline-flex items-center rounded-full bg-ql-warning-soft px-2 py-0.5 text-[12px] font-semibold text-ql-warning">
                          {L('Difference', 'পার্থক্য')}: {money(BigInt(check.differencePoisha))}
                        </p>
                      ) : null}
                    </div>
                    <span
                      role="status"
                      aria-label={checkLabel(check, isBn)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold ${
                        isPassed
                          ? 'border-ql-accent/35 bg-ql-accent-soft text-ql-accent'
                          : isAttention
                            ? 'border-ql-warning/35 bg-ql-warning-soft text-ql-warning'
                            : 'border-ql-border bg-ql-surface-muted text-ql-ink-muted'
                      }`}
                    >
                      {isPassed ? (
                        <CheckCircle2 size={14} aria-hidden />
                      ) : (
                        <CircleAlert size={14} aria-hidden />
                      )}
                      {checkLabel(check, isBn)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {selectedRun && selectedRun.exceptions.length > 0 ? (
          <div className="border-t border-ql-border bg-ql-warning-soft px-4 py-3 text-ql-ink">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ql-ink"><TriangleAlert size={13} aria-hidden /> {L('Exceptions', 'ব্যতিক্রম')}</p>
            <ul className="mt-1 space-y-1">
              {selectedRun.exceptions.map((exception) => (
                <li key={exception.code} className="text-[12px] leading-relaxed text-ql-ink-muted">
                  <span className="ql-num font-semibold text-ql-ink">{exception.code}</span> · {isBn ? exception.messageBn : exception.messageEn}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="ql-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="text-[18px] font-semibold text-ql-ink">{L('Open suspense items', 'খোলা সাসপেন্স আইটেম')}</h2>
            <p className="ql-hint mt-1">
              {L('Choose the right clearing account, add a short note and supporting reference, and route to a teammate to review—keeping suspense balances clean.', 'সঠিক হিসাব নির্বাচন করুন, সংক্ষিপ্ত কারণ ও প্রমাণ সূত্র যোগ করুন এবং সহকর্মীর পর্যালোচনার জন্য পাঠান—এতে সাসপেন্স হিসাব পরিষ্কার থাকে।')}
            </p>
          </div>
          <span className={`ql-badge ${suspenseItems.length ? 'ql-badge-warn' : 'ql-badge-success'}`}>{suspenseItems.length} {L('items', 'আইটেম')}</span>
        </div>
        {suspenseAccounts.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-ql-ink-muted">
            {L('No active suspense clearing account is set up yet. Tag a liability or clearing account with the Suspense control role in your Chart of Accounts.', 'এখনও কোনো সক্রিয় সাসপেন্স নিষ্পত্তি হিসাব নির্ধারিত নেই। হিসাবের চার্টে উপযুক্ত হিসাবকে সাসপেন্স নিয়ন্ত্রণ হিসেবে চিহ্নিত করুন।')}
          </p>
        ) : suspenseItems.length === 0 ? (
          <p className="px-5 py-6 text-[13px] text-ql-success">{L('Suspense account is clear.', 'সাসপেন্স হিসাব পরিষ্কার।')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="ql-table min-w-[900px]">
              <caption className="sr-only">{L('Open suspense items', 'খোলা সাসপেন্স আইটেম')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Journal', 'জার্নাল')}</th>
                  <th scope="col">{L('Date', 'তারিখ')}</th>
                  <th scope="col">{L('Narration', 'বিবরণ')}</th>
                  <th scope="col">{L('Owner', 'দায়িত্বপ্রাপ্ত')}</th>
                  <th scope="col" className="text-right">{L('Age', 'বয়স')}</th>
                  <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                  <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody>
                {suspenseItems.map((item) => (
                  <tr key={item.lineId}>
                    <td className="ql-num text-[12px] font-semibold text-ql-brand">{item.journalNumber ?? item.journalId.slice(0, 8)}</td>
                    <td className="ql-num text-[12px] text-ql-ink-muted">{item.postingDate}</td>
                    <td className="max-w-[280px] text-[12px] text-ql-ink">{item.narration}</td>
                    <td className="text-[12px] text-ql-ink-muted">{item.createdByName ?? '—'}</td>
                    <td className="ql-num text-right text-[12px]">{item.ageDays}d</td>
                    <td className="ql-num text-right text-[12px] font-semibold text-ql-ink">{item.amountBdt} BDT</td>
                    <td className="text-right">
                      {canPrepare ? (
                        <button type="button" className="ql-btn ql-btn-ghost min-h-9 px-2 text-[12px] font-semibold text-ql-brand" onClick={() => { setResolveItem(item); setResolveTarget(''); setResolveReason(''); setResolveAttachment(''); }}>
                          {L('Resolve', 'নিষ্পত্তি')}
                        </button>
                      ) : <span className="text-[12px] text-ql-ink-subtle">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {resolveItem ? (
          <div className="border-t border-ql-border bg-ql-surface-muted/60 px-4 py-4">
            <p className="text-[13px] font-semibold text-ql-ink">
              {L('Resolve suspense line', 'সাসপেন্স লাইন নিষ্পত্তি')} · <span className="ql-num">{resolveItem.amountBdt} BDT</span> · <span className="ql-num">{resolveItem.journalNumber ?? resolveItem.journalId.slice(0, 8)}</span>
            </p>
            <div className="mt-2 grid gap-3 md:grid-cols-3">
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Target account', 'লক্ষ্য হিসাব')}
                <select className={`${INPUT_CLASS} mt-1`} value={resolveTarget} onChange={(event) => setResolveTarget(event.target.value)}>
                  <option value="">{L('Choose an account', 'হিসাব নির্বাচন করুন')}</option>
                  {targetAccounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.code} — {isBn && account.nameBn ? account.nameBn : account.nameEn}</option>
                  ))}
                </select>
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Reason', 'কারণ')}
                <input className={`${INPUT_CLASS} mt-1`} value={resolveReason} maxLength={500} onChange={(event) => setResolveReason(event.target.value)} />
              </label>
              <label className="block text-[12px] font-semibold text-ql-ink-muted">
                {L('Attachment reference', 'সংযুক্তির রেফারেন্স')}
                <input className={`${INPUT_CLASS} mt-1`} value={resolveAttachment} maxLength={500} onChange={(event) => setResolveAttachment(event.target.value)} />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || !resolveTarget || resolveReason.trim().length < 3 || resolveAttachment.trim().length < 3} onClick={requestSuspense}>
                {L('Submit for approval', 'অনুমোদনের জন্য জমা')}
              </button>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => setResolveItem(null)}>{L('Cancel', 'বাতিল')}</button>
            </div>
          </div>
        ) : null}

        {suspenseRequests.length > 0 ? (
          <div className="border-t border-ql-border px-4 py-3">
            <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Resolution history', 'নিষ্পত্তির ইতিহাস')}</p>
            <div className="mt-2 overflow-x-auto">
              <table className="ql-table min-w-[920px]">
                <caption className="sr-only">{L('Resolution history', 'নিষ্পত্তির ইতিহাস')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Journal', 'জার্নাল')}</th>
                    <th scope="col">{L('Target', 'লক্ষ্য')}</th>
                    <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                    <th scope="col">{L('Requested by', 'অনুরোধকারী')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col">{L('Decision', 'সিদ্ধান্ত')}</th>
                    <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
                  </tr>
                </thead>
                <tbody>
                  {suspenseRequests.map((request) => (
                    <tr key={request.id}>
                      <td className="ql-num text-[12px] font-medium">{request.sourceJournalNumber ?? request.sourceJournalId.slice(0, 8)}</td>
                      <td className="text-[12px]">{request.targetAccountCode} — {request.targetAccountName}</td>
                      <td className="ql-num text-right text-[12px]">{request.amountBdt} BDT</td>
                      <td className="text-[12px]">{request.requestedByName}</td>
                      <td className="text-[12px] font-semibold">{humanizeEnumLabel(request.status, locale)}</td>
                      <td className="text-[12px] text-ql-ink-muted">{request.decisionReason ?? '—'}</td>
                      <td className="text-right">
                        {canApprove && request.status === 'PENDING' ? (
                          <div className="flex justify-end gap-1.5">
                            <button type="button" className="ql-btn ql-btn-ghost min-h-9 px-2 text-[12px] font-semibold text-ql-success" onClick={() => { setSuspenseDecision({ id: request.id, action: 'APPROVE' }); setSuspenseDecisionReason(''); }}>{L('Approve', 'অনুমোদন')}</button>
                            <button type="button" className="ql-btn ql-btn-ghost min-h-9 px-2 text-[12px] font-semibold text-ql-danger" onClick={() => { setSuspenseDecision({ id: request.id, action: 'REJECT' }); setSuspenseDecisionReason(''); }}>{L('Reject', 'প্রত্যাখ্যান')}</button>
                          </div>
                        ) : <span className="text-[12px] text-ql-ink-subtle">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {suspenseDecision ? (
          <div className="border-t border-ql-border bg-ql-surface-muted/60 px-4 py-4">
            <p className="text-[13px] font-semibold text-ql-ink">
              {suspenseDecision.action === 'APPROVE' ? L('Approve and post suspense resolution', 'সাসপেন্স নিষ্পত্তি অনুমোদন ও পোস্ট') : L('Reject suspense resolution', 'সাসপেন্স নিষ্পত্তি প্রত্যাখ্যান')}
            </p>
            <label className="mt-2 block text-[12px] font-semibold text-ql-ink-muted">
              {L('Decision reason', 'সিদ্ধান্তের কারণ')}
              <textarea className={`${INPUT_CLASS} mt-1 min-h-20`} value={suspenseDecisionReason} maxLength={500} onChange={(event) => setSuspenseDecisionReason(event.target.value)} />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={busy || suspenseDecisionReason.trim().length < 3} onClick={decideSuspense}>{L('Confirm decision', 'সিদ্ধান্ত নিশ্চিত')}</button>
              <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={() => setSuspenseDecision(null)}>{L('Cancel', 'বাতিল')}</button>
            </div>
          </div>
        ) : null}
      </section>

      {selectedRun ? (
        <section className="ql-card overflow-hidden">
          <div className="ql-card-header">
            <div>
              <h2 className="text-[18px] font-semibold text-ql-ink">{L('Prepared by, reviewed by and activity history', 'প্রস্তুতকারী, পর্যালোচক ও কাজের ইতিহাস')}</h2>
            </div>
            <span className="text-[12px] text-ql-ink-muted">{L('Snapshot', 'স্ন্যাপশট')} <span className="ql-num">{selectedRun.snapshotHash?.slice(0, 12) ?? '—'}</span></span>
          </div>
          <dl className="grid gap-3 border-t border-ql-border px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-[12px] font-semibold text-ql-ink-muted">{L('Prepared by', 'প্রস্তুতকারী')}</dt><dd className="mt-0.5 text-[13px] font-semibold text-ql-ink">{selectedRun.preparedByName}</dd><dd className="text-[12px] text-ql-ink-muted">{formatInstant(selectedRun.preparedAt)}</dd></div>
            <div><dt className="text-[12px] font-semibold text-ql-ink-muted">{L('Sent for approval by', 'অনুমোদনের জন্য পাঠিয়েছেন')}</dt><dd className="mt-0.5 text-[13px] font-semibold text-ql-ink">{selectedRun.submittedByName ?? '—'}</dd><dd className="text-[12px] text-ql-ink-muted">{formatInstant(selectedRun.submittedAt)}</dd></div>
            <div><dt className="text-[12px] font-semibold text-ql-ink-muted">{L('Reviewed by', 'পর্যালোচক')}</dt><dd className="mt-0.5 text-[13px] font-semibold text-ql-ink">{selectedRun.decidedByName ?? '—'}</dd><dd className="text-[12px] text-ql-ink-muted">{formatInstant(selectedRun.decidedAt)}</dd></div>
            <div><dt className="text-[12px] font-semibold text-ql-ink-muted">{L('Evidence', 'প্রমাণ')}</dt><dd className="mt-0.5 text-[13px] font-semibold text-ql-ink">{selectedRun.evidenceReference || '—'}</dd><dd className="text-[12px] text-ql-ink-muted">{selectedRun.evidenceNote ?? ''}</dd></div>
          </dl>
          <div className="border-t border-ql-border px-4 py-3">
            <ol className="space-y-2">
              {selectedRun.events.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-ql-ink">{humanizeEnumLabel(event.action, locale)} {event.fromStatus ? `· ${humanizeEnumLabel(event.fromStatus, locale)} → ${humanizeEnumLabel(event.toStatus ?? '', locale)}` : ''}</span>
                  <span className="text-ql-ink-muted">{event.actorName ?? '—'} · {formatInstant(event.createdAt)} · {event.reason ?? ''}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : null}

      <section className="ql-card p-4 sm:p-6" data-testid="year-end-close-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold text-ql-ink">
              {L(
                'Year-End Retained Earnings Closing Entry',
                'বর্ষসমাপনী সঞ্চিত মুনাফা (Retained Earnings) ক্লোজিং এন্ট্রি',
              )}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Cleanly transfers all revenue and expense balances into Retained Earnings (3200/3210) and finalizes the Fiscal Year.',
                'সকল আয় ও ব্যয় হিসাবের ব্যালেন্স সঞ্চিত মুনাফা (Retained Earnings 3200/3210) হিসাবে স্থানান্তর করে অর্থবছর চূড়ান্ত করে।',
              )}
            </p>
          </div>
          <span className="ql-badge ql-badge-brand">
            <Lock size={12} aria-hidden /> {L('Retained Earnings 3200 / 3210', 'সঞ্চিত মুনাফা ৩২০০ / ৩২১০')}
          </span>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="block text-[12px] font-semibold text-ql-ink-muted">
            {L('Fiscal Year', 'অর্থবছর')}
            <select
              className={`${INPUT_CLASS} mt-1`}
              value={selectedFiscalYearId}
              onChange={(event) => setSelectedFiscalYearId(event.target.value)}
              data-testid="year-end-fiscal-year-select"
            >
              {fiscalYearOptions.length === 0 ? (
                <option value="">{L('Active Fiscal Year', 'সক্রিয় অর্থবছর')}</option>
              ) : (
                fiscalYearOptions.map((fy) => (
                  <option key={fy.id} value={fy.id}>
                    {fy.label}
                  </option>
                ))
              )}
            </select>
          </label>
          <label className="block text-[12px] font-semibold text-ql-ink-muted md:col-span-2">
            {L('Board resolution / audit authorization note', 'বোর্ড রেজোলিউশন / অডিট অনুমোদন নোট')}
            <input
              className={`${INPUT_CLASS} mt-1`}
              value={yearEndReason}
              maxLength={500}
              onChange={(event) => setYearEndReason(event.target.value)}
              placeholder={L(
                'e.g. AGM / Board Resolution ref for FY Retained Earnings transfer',
                'যেমন: বার্ষিক সাধারণ সভা / বোর্ড সিদ্ধান্তের সূত্র',
              )}
              data-testid="year-end-reason-input"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-3 text-[12px]">
          <div className="space-y-0.5 text-ql-ink-muted">
            <p className="font-semibold text-ql-ink">
              {L('What Year-End Close performs:', 'বর্ষসমাপনী যা সম্পাদন করে:')}
            </p>
            <p>
              •{' '}
              {L(
                'Transfers year-to-date revenue and expense totals into Retained Earnings 3200/3210 and closes the fiscal year',
                'সকল আয় ও ব্যয় হিসাবের সমাপনী ব্যালেন্স সঞ্চিত মুনাফা ৩২০০/৩২১০ হিসাবে স্থানান্তর ও অর্থবছর সমাপ্ত করে',
              )}
            </p>
            <p>
              •{' '}
              {L(
                'Carries forward closing asset, liability, and equity balances smoothly into your next fiscal year opening balances.',
                'পরবর্তী অর্থবছরের প্রারম্ভিক জেরের জন্য সম্পদ, দায় ও ইকুইটির সমাপনী জের সঠিকভাবে সংরক্ষণ করে।',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={executeYearEndClose}
            disabled={busy || (!canApprove && !canPrepare)}
            className="ql-btn ql-btn-primary min-h-11 text-[13px]"
            data-testid="execute-year-end-close-btn"
          >
            <Lock size={14} aria-hidden /> {L('Execute Year-End Close', 'বর্ষসমাপনী কার্যকর করুন')}
          </button>
        </div>

        {yearEndResult ? (
          <div className="mt-3 rounded-xl border border-ql-success/35 bg-ql-success-soft p-3 text-[12px] text-ql-ink">
            <p className="font-semibold">
              {L('Year-End Closing Entry Posted', 'বর্ষসমাপনী ক্লোজিং এন্ট্রি পোস্ট হয়েছে')} ·{' '}
              <span className="ql-num">{yearEndResult.journalNumber ?? humanizeEnumLabel(yearEndResult.status, locale)}</span>
            </p>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        open={yearEndConfirmOpen}
        locale={locale}
        tone="warning"
        loading={busy}
        title={L('Execute Year-End Close?', 'বর্ষসমাপনী (Year-End Close) সম্পন্ন করবেন?')}
        description={L(
          'This zeroes all REVENUE & EXPENSE accounts into Retained Earnings 3200/3210 and locks the Fiscal Year.',
          'এটি সকল আয় ও ব্যয় হিসাব শূন্য করে সঞ্চিত মুনাফা (Retained Earnings 3200/3210) হিসাবে স্থানান্তর করবে এবং অর্থবছর লক করবে।',
        )}
        confirmLabel={L('Execute Year-End Close', 'বর্ষসমাপনী কার্যকর করুন')}
        cancelLabel={L('Cancel', 'বাতিল')}
        onConfirm={confirmYearEndClose}
        onCancel={() => setYearEndConfirmOpen(false)}
        onClose={() => setYearEndConfirmOpen(false)}
      />
    </div>
  );
}
