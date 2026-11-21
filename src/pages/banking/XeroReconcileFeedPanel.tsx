import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Check, FilePlus2, RefreshCw, Wrench } from 'lucide-react';
import { bankingApi, type BankMatchType, type BankStatementLine, type MatchCandidate } from '../../banking/api';
import type { Party } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice, poishaToBdtString } from '../setup/setupUi';
import type { BankLineSummary } from './LineWorkbenchPanel';
import { formatDate, newKey, statusChip } from './bankingUi';

type FeedMode = 'MATCH' | 'CREATE' | 'TRANSFER';
type FeedFilter = 'PENDING' | 'ALL' | 'MATCHED';
interface RowDraft { mode: FeedMode; candidateId: string; primaryAccountId: string; partyId: string; glReason: string; transferBankId: string; transferRef: string; }
const DEFAULT_DRAFT: RowDraft = { mode: 'MATCH', candidateId: '', primaryAccountId: '', partyId: '', glReason: '', transferBankId: '', transferRef: '' };
const lineTotalPoisha = (line: BankStatementLine): bigint => BigInt(line.debitPoisha) + BigInt(line.creditPoisha);
const minBigInt = (a: bigint, b: bigint): bigint => (a < b ? a : b);
function resolveMatchType(c: MatchCandidate, remaining: bigint): BankMatchType {
  return c.usesOtherStatementLines ? 'SPLIT' : BigInt(c.availablePoisha) < remaining ? 'PARTIAL' : c.suggestedType === 'EXACT' ? 'EXACT' : 'MANUAL';
}

export interface XeroReconcileFeedProps {
  companyId: string; bank: BankAccount; banks: BankAccount[]; accounts: SetupAccount[]; parties: Party[];
  canPost: boolean; canView: boolean; refreshKey: number; onChanged: () => void;
  onSummaryChange?: (summary: BankLineSummary) => void; onOpenWorkbench: (lineId?: string) => void;
}

export function XeroReconcileFeedPanel({
  companyId, bank, banks, accounts, parties, canPost, canView, refreshKey, onChanged, onSummaryChange, onOpenWorkbench,
}: XeroReconcileFeedProps) {
  const { locale, money } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const [lines, setLines] = useState<BankStatementLine[]>([]);
  const [filter, setFilter] = useState<FeedFilter>('PENDING');
  const [candidatesByLine, setCandidatesByLine] = useState<Record<string, MatchCandidate[]>>({});
  const [remainingByLine, setRemainingByLine] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [loading, setLoading] = useState(false);
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const glAccounts = useMemo(
    () => accounts.filter((a) => a.isActive && a.id !== bank.glAccountId && a.accountType !== 'EQUITY'),
    [accounts, bank.glAccountId],
  );
  const transferTargets = useMemo(() => banks.filter((b) => b.status === 'ACTIVE' && b.id !== bank.id), [banks, bank.id]);

  const loadFeed = useCallback(async () => {
    if (!companyId || !bank.id || !canView) return;
    setLoading(true);
    setError(null);
    try {
      const res = await bankingApi.lines(companyId, bank.id, { limit: 200 });
      setLines(res.entries);
      onSummaryChange?.({
        bankId: bank.id,
        total: res.entries.length,
        matched: res.entries.filter((e) => e.status === 'MATCHED').length,
        partial: res.entries.filter((e) => e.status === 'PARTIALLY_MATCHED').length,
        unmatched: res.entries.filter((e) => e.status === 'UNMATCHED').length,
        categorized: res.entries.filter((e) => e.status === 'CATEGORIZED').length,
        excluded: res.entries.filter((e) => e.status === 'EXCLUDED').length,
      });
      const pending = res.entries.filter((e) => e.status === 'UNMATCHED' || e.status === 'PARTIALLY_MATCHED').slice(0, 15);
      if (pending.length === 0) {
        setCandidatesByLine({});
        setRemainingByLine({});
        return;
      }
      const settled = await Promise.allSettled(pending.map((line) => bankingApi.candidates(companyId, line.id, { windowDays: 7, limit: 6 })));
      const nextCands: Record<string, MatchCandidate[]> = {};
      const nextRem: Record<string, string> = {};
      settled.forEach((result, idx) => {
        const line = pending[idx];
        if (line && result.status === 'fulfilled') {
          nextCands[line.id] = result.value.candidates;
          nextRem[line.id] = result.value.remainingPoisha;
        }
      });
      setCandidatesByLine(nextCands);
      setRemainingByLine(nextRem);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, bank.id, canView, onSummaryChange]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, refreshKey]);

  const visibleLines = useMemo(() => {
    if (filter === 'PENDING') return lines.filter((l) => l.status === 'UNMATCHED' || l.status === 'PARTIALLY_MATCHED');
    if (filter === 'MATCHED') return lines.filter((l) => l.status === 'MATCHED' || l.status === 'CATEGORIZED');
    return lines;
  }, [lines, filter]);

  const getDraft = (lineId: string): RowDraft => drafts[lineId] ?? DEFAULT_DRAFT;
  const patchDraft = (lineId: string, patch: Partial<RowDraft>) =>
    setDrafts((prev) => ({ ...prev, [lineId]: { ...(prev[lineId] ?? DEFAULT_DRAFT), ...patch } }));

  const fetchCandidatesForLine = async (lineId: string) => {
    try {
      const res = await bankingApi.candidates(companyId, lineId, { windowDays: 7, limit: 6 });
      setCandidatesByLine((prev) => ({ ...prev, [lineId]: res.candidates }));
      setRemainingByLine((prev) => ({ ...prev, [lineId]: res.remainingPoisha }));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const handleOk = async (line: BankStatementLine) => {
    if (!canPost) return;
    const draft = getDraft(line.id);
    const cands = candidatesByLine[line.id] ?? [];
    const candidate = cands.find((c) => c.journalLineId === draft.candidateId) ?? cands[0] ?? null;
    const remaining = BigInt(remainingByLine[line.id] ?? lineTotalPoisha(line).toString());
    const amountBdt = poishaToBdtString(lineTotalPoisha(line).toString());
    setBusyLineId(line.id);
    setError(null);
    setNotice(null);
    try {
      if (draft.mode === 'MATCH') {
        if (!candidate) {
          setError(L('Select a candidate or switch to Create / Transfer.', 'একটি প্রার্থী নির্বাচন করুন অথবা Create / Transfer-এ যান।'));
          return;
        }
        const allocPoisha = minBigInt(BigInt(candidate.availablePoisha), remaining);
        const res = await bankingApi.match(companyId, line.id, {
          allocations: [{ journalId: candidate.journalId, journalLineId: candidate.journalLineId, amount: poishaToBdtString(allocPoisha.toString()) }],
          matchType: resolveMatchType(candidate, remaining),
          reason: candidate.reason?.trim().length >= 3 ? candidate.reason.trim() : 'Matched in reconciliation feed',
        });
        setNotice(L(`Line #${res.line.lineNo} matched (${res.line.status}).`, `লাইন #${res.line.lineNo} মিলিত হয়েছে।`));
      } else if (draft.mode === 'CREATE') {
        if (!draft.primaryAccountId || draft.glReason.trim().length < 3) {
          setError(L('Choose an account and enter a reason (min 3 chars).', 'হিসাব নির্বাচন করুন এবং কমপক্ষে ৩ অক্ষরের কারণ লিখুন।'));
          return;
        }
        const res = await bankingApi.createGl(
          companyId, line.id,
          { amount: amountBdt, primaryAccountId: draft.primaryAccountId, partyId: draft.partyId || null, reason: draft.glReason.trim() },
          newKey('feed-gl'),
        );
        setNotice(L(`Draft journal ${res.request.journalNumber ?? ''} created for approval.`, 'অনুমোদনের জন্য খসড়া জার্নাল তৈরি হয়েছে।'));
      } else {
        if (!draft.transferBankId) {
          setError(L('Select the counterparty bank or MFS account.', 'অপর ব্যাংক বা এমএফএস হিসাব নির্বাচন করুন।'));
          return;
        }
        const isIncoming = BigInt(line.debitPoisha) > 0n;
        const res = await bankingApi.createTransfer(companyId, {
          fromBankAccountId: isIncoming ? draft.transferBankId : bank.id,
          toBankAccountId: isIncoming ? bank.id : draft.transferBankId,
          transferDate: line.valueDate.slice(0, 10),
          amount: amountBdt,
          reference: (draft.transferRef || line.reference || `FEED-${line.lineNo}`).trim(),
          narration: line.description.slice(0, 200) || null,
        }, newKey('feed-xfer'));
        patchDraft(line.id, { mode: 'MATCH', transferRef: '' });
        setNotice(L(`Transfer ${res.transfer.transferNumber} posted — click OK to match the new journal.`, `স্থানান্তর ${res.transfer.transferNumber} পোস্ট হয়েছে — মেলাতে OK চাপুন।`));
      }
      await loadFeed();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusyLineId(null);
    }
  };

  if (!canView) {
    return <Notice message={L('Your role cannot view bank statement lines.', 'আপনার ভূমিকায় ব্যাংক বিবরণীর লাইন দেখার অনুমতি নেই।')} tone="warning" />;
  }

  return (
    <section className="ql-apple-card rounded-ql-card overflow-hidden">
      <div className="ql-card-header">
        <div>
          <h2 className="text-lg font-semibold text-ql-ink">{bank.name} · {L('Reconcile Feed', 'মিলকরণ ফিড')}</h2>
          <p className="mt-0.5 text-xs text-ql-ink-muted">
            <span className="ql-num font-medium text-ql-ink">{bank.glAccountCode}</span> · {bank.maskedNumber ?? '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="ql-seg" role="tablist" aria-label={L('Feed filter', 'ফিড ফিল্টার')}>
            {([['PENDING', 'To reconcile', 'বাকি'], ['ALL', 'All', 'সকল'], ['MATCHED', 'Reconciled', 'মিলিত']] as const).map(([key, en, bn]) => (
              <button key={key} type="button" role="tab" aria-selected={filter === key} data-active={filter === key} onClick={() => setFilter(key)} className="ql-seg-item text-xs">
                {L(en, bn)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void loadFeed()} disabled={loading} className="ql-btn ql-btn-secondary min-h-10 text-xs">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
          </button>
          <button type="button" onClick={() => onOpenWorkbench()} className="ql-btn ql-btn-ghost min-h-10 text-xs">
            <Wrench size={14} aria-hidden="true" /> {L('Line Workbench', 'লাইন ওয়ার্কবেঞ্চ')}
          </button>
        </div>
      </div>

      {error ? <div className="px-4 pt-3"><ErrorBanner message={error} /></div> : null}
      {notice ? <div className="px-4 pt-3"><Notice message={notice} tone="success" /></div> : null}

      <div className="space-y-3 p-4">
        {loading && lines.length === 0 ? (
          <div className="space-y-3" aria-busy="true" aria-label={L('Loading feed', 'ফিড লোড হচ্ছে')}>
            <div className="ql-skeleton h-20 w-full rounded-ql-card" />
            <div className="ql-skeleton h-20 w-full rounded-ql-card" />
          </div>
        ) : visibleLines.length === 0 ? (
          <div className="rounded-ql-card border border-dashed border-ql-border px-4 py-10 text-center text-[13px] text-ql-ink-muted">
            {L('No statement lines in this view. Import a statement or switch filters.', 'এই দৃশ্যে কোনো বিবরণীর লাইন নেই। স্টেটমেন্ট আমদানি করুন বা ফিল্টার পরিবর্তন করুন।')}
          </div>
        ) : (
          visibleLines.map((line) => {
            const isDebit = BigInt(line.debitPoisha) > 0n;
            const amount = lineTotalPoisha(line);
            const pending = line.status === 'UNMATCHED' || line.status === 'PARTIALLY_MATCHED';
            const draft = getDraft(line.id);
            const cands = candidatesByLine[line.id] ?? [];
            const selectedCand = cands.find((c) => c.journalLineId === draft.candidateId) ?? cands[0] ?? null;
            const ready = pending && (
              (draft.mode === 'MATCH' && Boolean(selectedCand)) ||
              (draft.mode === 'CREATE' && Boolean(draft.primaryAccountId && draft.glReason.trim().length >= 3)) ||
              (draft.mode === 'TRANSFER' && Boolean(draft.transferBankId))
            );
            return (
              <article key={line.id} className="grid gap-3 rounded-ql-card border border-ql-border bg-ql-surface-muted/30 p-3.5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.15fr)] lg:items-center">
                <div className="min-w-0 space-y-1.5 rounded-ql-control border border-ql-border bg-ql-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="ql-num text-xs font-medium text-ql-ink-muted">{formatDate(line.valueDate)}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="ql-badge ql-badge-neutral text-xs">{isDebit ? L('Received', 'জমা') : L('Spent', 'খরচ')}</span>
                      {statusChip(line.status, locale)}
                    </div>
                  </div>
                  <p className="break-words text-[14px] font-semibold text-ql-ink">{line.description}</p>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 pt-0.5">
                    <span className="ql-num text-xs text-ql-ink-muted">{line.reference ?? L('No reference', 'রেফারেন্স নেই')}</span>
                    <span className={`ql-num ql-money text-[16px] font-semibold ${isDebit ? 'text-ql-success' : 'text-ql-danger'}`}>
                      {isDebit ? '+' : '−'}{money(amount)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-center">
                  {pending ? (
                    <button type="button" disabled={!canPost || !ready || busyLineId === line.id} onClick={() => void handleOk(line)} className={`ql-btn min-h-11 min-w-[78px] text-[13px] font-semibold ${ready && canPost ? 'ql-btn-accent' : 'ql-btn-secondary opacity-65'}`}>
                      <Check size={15} aria-hidden="true" /> {busyLineId === line.id ? '…' : 'OK'}
                    </button>
                  ) : (
                    <span className="ql-badge ql-badge-success text-xs">{L('Settled', 'নিষ্পন্ন')}</span>
                  )}
                </div>
                <div className="min-w-0 space-y-2.5 rounded-ql-control border border-ql-border bg-ql-surface p-3">
                  <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Line action mode', 'লাইন কার্যপদ্ধতি')}>
                    {([['MATCH', 'Match', 'মেলান', ArrowRightLeft], ['CREATE', 'Create', 'তৈরি', FilePlus2], ['TRANSFER', 'Transfer', 'স্থানান্তর', RefreshCw]] as const).map(([mode, en, bn, Icon]) => (
                      <button key={mode} type="button" role="tab" aria-selected={draft.mode === mode} data-active={draft.mode === mode} onClick={() => patchDraft(line.id, { mode })} className="ql-seg-item text-xs">
                        <Icon size={12} aria-hidden="true" /> {L(en, bn)}
                      </button>
                    ))}
                    <button type="button" onClick={() => onOpenWorkbench(line.id)} className="ql-seg-item text-xs">
                      <Wrench size={12} aria-hidden="true" /> {L('Workbench', 'ওয়ার্কবেঞ্চ')}
                    </button>
                  </div>
                  {!pending ? (
                    <p className="text-xs text-ql-ink-muted">{L('Already reconciled. Open Workbench to inspect links or unmatch.', 'ইতিমধ্যে সমন্বিত। বিস্তারিত বা আনম্যাচ করতে ওয়ার্কবেঞ্চ খুলুন।')}</p>
                  ) : draft.mode === 'MATCH' ? (
                    selectedCand ? (
                      <div className="space-y-1.5 text-xs">
                        {cands.length > 1 ? (
                          <select className="ql-select min-h-9 w-full text-xs" value={selectedCand.journalLineId} onChange={(e) => patchDraft(line.id, { candidateId: e.target.value })}>
                            {cands.map((c) => <option key={c.journalLineId} value={c.journalLineId}>{c.journalNumber ?? c.journalId.slice(0, 8)} · {c.partyName ?? c.narration} · {money(BigInt(c.availablePoisha))} ({c.score}%)</option>)}
                          </select>
                        ) : null}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ql-accent/35 bg-ql-accent-soft/20 px-2.5 py-2">
                          <div className="min-w-0">
                            <p className="ql-num font-semibold text-ql-ink">{selectedCand.journalNumber ?? selectedCand.journalId.slice(0, 8)} · {selectedCand.partyName ?? selectedCand.narration}</p>
                            <p className="text-xs text-ql-ink-muted">{formatDate(selectedCand.postingDate)} · {selectedCand.reason}</p>
                          </div>
                          <span className="ql-num ql-money font-semibold text-ql-accent">{money(BigInt(selectedCand.availablePoisha))}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ql-ink-muted">
                        <span>{L('No candidate in 7d window.', '৭ দিনে কোনো প্রার্থী পাওয়া যায়নি।')}</span>
                        <button type="button" onClick={() => void fetchCandidatesForLine(line.id)} className="ql-btn ql-btn-ghost min-h-9 text-xs">{L('Search again', 'আবার খুঁজুন')}</button>
                      </div>
                    )
                  ) : draft.mode === 'CREATE' ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <select className={INPUT_CLASS} value={draft.primaryAccountId} onChange={(e) => patchDraft(line.id, { primaryAccountId: e.target.value })} aria-label={L('GL account', 'জিএল হিসাব')}>
                        <option value="">{L('Choose GL account *', 'জিএল হিসাব *')}</option>
                        {glAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.nameEn}</option>)}
                      </select>
                      <select className={INPUT_CLASS} value={draft.partyId} onChange={(e) => patchDraft(line.id, { partyId: e.target.value })} aria-label={L('Party', 'পক্ষ')}>
                        <option value="">{L('Party (optional)', 'পক্ষ (ঐচ্ছিক)')}</option>
                        {parties.map((p) => <option key={p.id} value={p.id}>{p.nameEn}</option>)}
                      </select>
                      <input className={INPUT_CLASS} placeholder={L('Reason (min 3 chars) *', 'কারণ (কমপক্ষে ৩ অক্ষর) *')} value={draft.glReason} onChange={(e) => patchDraft(line.id, { glReason: e.target.value })} />
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <select className={INPUT_CLASS} value={draft.transferBankId} onChange={(e) => patchDraft(line.id, { transferBankId: e.target.value })} aria-label={L('Counterparty account', 'অপর হিসাব')}>
                        <option value="">{isDebit ? L('From account *', 'উৎস হিসাব *') : L('To account *', 'গন্তব্য হিসাব *')}</option>
                        {transferTargets.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.glAccountCode})</option>)}
                      </select>
                      <input className={`${INPUT_CLASS} ql-num`} placeholder={L('Transfer ref (optional)', 'রেফারেন্স (ঐচ্ছিক)')} value={draft.transferRef} onChange={(e) => patchDraft(line.id, { transferRef: e.target.value })} />
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
