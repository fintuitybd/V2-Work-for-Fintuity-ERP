import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  FilePlus2,
  RefreshCw,
  ShieldCheck,
  Split,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import type {
  BankGlRequest,
  BankMatchType,
  BankStatementLine,
  BankStatementMatch,
  MatchCandidate,
} from '../../banking/api';
import { bankingApi } from '../../banking/api';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import type { Party } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, poishaToBdtString } from '../setup/setupUi';
import { formatDate, newKey, statusChip, TerraProgressBar } from './bankingUi';

type StatusFilter = 'ALL' | 'UNMATCHED' | 'PARTIALLY_MATCHED' | 'MATCHED' | 'CATEGORIZED' | 'EXCLUDED';
type InspectorTab = 'MATCH' | 'CREATE_GL' | 'FEE' | 'EXCEPTION';

export interface BankLineSummary {
  bankId: string;
  total: number;
  matched: number;
  partial: number;
  unmatched: number;
  categorized: number;
  excluded: number;
}

type PendingConfirmAction =
  | { kind: 'unmatch' }
  | { kind: 'exclude' }
  | { kind: 'postFee' }
  | { kind: 'glAction'; request: BankGlRequest; action: 'approve' | 'cancel' | 'reject' };

function activeMatches(matches: BankStatementMatch[]): BankStatementMatch[] {
  return matches.filter((match) => match.status === 'ACTIVE');
}

function lineTotal(line: BankStatementLine): bigint {
  return BigInt(line.debitPoisha) + BigInt(line.creditPoisha);
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function bdtStringToPoisha(value: string): bigint | null {
  const text = value.trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(text)) return null;
  const [whole = '', fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function LineWorkbenchPanel({
  initialLineId,
  companyId,
  bank,
  accounts,
  parties,
  canPost,
  canApprove,
  canView,
  refreshKey,
  onChanged,
  onSummaryChange,
}: {
  initialLineId?: string;
  companyId: string;
  bank: BankAccount;
  accounts: SetupAccount[];
  parties: Party[];
  canPost: boolean;
  canApprove: boolean;
  canView: boolean;
  refreshKey: number;
  onChanged: () => void;
  onSummaryChange?: (summary: BankLineSummary) => void;
}) {
  const auth = useAuth();
  const { locale, money } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);

  const [lines, setLines] = useState<BankStatementLine[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('MATCH');
  const [lineSummary, setLineSummary] = useState<BankLineSummary | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(initialLineId ?? null);
  const [selectedLine, setSelectedLine] = useState<BankStatementLine | null>(null);
  const [matches, setMatches] = useState<BankStatementMatch[]>([]);
  const [glRequests, setGlRequests] = useState<BankGlRequest[]>([]);
  const [candidates, setCandidates] = useState<MatchCandidate[]>([]);
  const [candidateId, setCandidateId] = useState('');
  const [matchAmount, setMatchAmount] = useState('');
  const [matchReason, setMatchReason] = useState('');
  const [windowDays, setWindowDays] = useState(7);
  const [unmatchReason, setUnmatchReason] = useState('');
  const [excludeReason, setExcludeReason] = useState('');
  const [exceptionNote, setExceptionNote] = useState('');
  const [glAmount, setGlAmount] = useState('');
  const [glPrimaryAccountId, setGlPrimaryAccountId] = useState('');
  const [glPartyId, setGlPartyId] = useState('');
  const [glTaxEnabled, setGlTaxEnabled] = useState(false);
  const [glTaxAmount, setGlTaxAmount] = useState('0.00');
  const [glTaxAccountId, setGlTaxAccountId] = useState('');
  const [glReason, setGlReason] = useState('');
  const [glEvidence, setGlEvidence] = useState('');
  const [feePosting, setFeePosting] = useState<Awaited<ReturnType<typeof bankingApi.feeForLine>>['posting']>(null);
  const [feeOverrideAmount, setFeeOverrideAmount] = useState('');
  const [feeOverrideReason, setFeeOverrideReason] = useState('');
  const [feeEvidence, setFeeEvidence] = useState('');
  const [feeAccountId, setFeeAccountId] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);
  const [glActionReason, setGlActionReason] = useState('');

  const expenseAccounts = useMemo(
    () => accounts.filter((account) => account.isActive && account.accountType === 'EXPENSE'),
    [accounts],
  );
  const primaryAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.isActive &&
          account.id !== bank.glAccountId &&
          account.accountType !== 'EQUITY',
      ),
    [accounts, bank.glAccountId],
  );
  const taxAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.isActive &&
          account.id !== bank.glAccountId &&
          ['ASSET', 'LIABILITY', 'EXPENSE'].includes(account.accountType),
      ),
    [accounts, bank.glAccountId],
  );

  const loadLines = useCallback(async () => {
    if (!companyId || !bank.id || !canView) return;
    setLoading(true);
    setError(null);
    try {
      const response = await bankingApi.lines(companyId, bank.id, {
        ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
        limit: 500,
      });
      setLines(response.entries);
      if (statusFilter === 'ALL') {
        const summary: BankLineSummary = {
          bankId: bank.id,
          total: response.entries.length,
          matched: response.entries.filter((entry) => entry.status === 'MATCHED').length,
          partial: response.entries.filter((entry) => entry.status === 'PARTIALLY_MATCHED').length,
          unmatched: response.entries.filter((entry) => entry.status === 'UNMATCHED').length,
          categorized: response.entries.filter((entry) => entry.status === 'CATEGORIZED').length,
          excluded: response.entries.filter((entry) => entry.status === 'EXCLUDED').length,
        };
        setLineSummary(summary);
        onSummaryChange?.(summary);
      }
      setSelectedLineId((current) => {
        if (current && (current === initialLineId || response.entries.some((line) => line.id === current))) return current;
        return response.entries.find((line) => line.status !== 'MATCHED')?.id ?? response.entries[0]?.id ?? null;
      });
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, bank.id, statusFilter, canView, onSummaryChange, initialLineId]);

  useEffect(() => {
    setLineSummary(null);
  }, [bank.id]);

  useEffect(() => {
    void loadLines();
  }, [loadLines, refreshKey]);

  const loadDetail = useCallback(async () => {
    if (!companyId || !selectedLineId || !canView) {
      setSelectedLine(null);
      setMatches([]);
      setGlRequests([]);
      setCandidates([]);
      setFeePosting(null);
      return;
    }
    setError(null);
    try {
      const [detail, candidateResponse, feeResponse] = await Promise.all([
        bankingApi.line(companyId, selectedLineId),
        bankingApi.candidates(companyId, selectedLineId, { windowDays, limit: 20 }),
        bankingApi.feeForLine(companyId, selectedLineId),
      ]);
      if (detail.line.bankAccountId !== bank.id) {
        setSelectedLine(null);
        setError(locale === 'bn-BD' ? 'বিবরণীর লাইনটি এই ব্যাংক হিসাবের নয়।' : 'The statement line does not belong to this bank account.');
        return;
      }
      setSelectedLine(detail.line);
      setMatches(detail.matches);
      setGlRequests(detail.glRequests);
      setCandidates(candidateResponse.candidates);
      setFeePosting(feeResponse.posting);
      setCandidateId((current) =>
        candidateResponse.candidates.some((candidate) => candidate.journalLineId === current)
          ? current
          : candidateResponse.candidates[0]?.journalLineId ?? '',
      );
    } catch (caught) {
      setSelectedLine(null);
      setError(apiErrorMessage(caught));
    }
  }, [companyId, selectedLineId, windowDays, canView, bank.id, locale]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail, refreshKey]);

  const selectedCandidate = candidates.find((candidate) => candidate.journalLineId === candidateId) ?? null;
  const active = useMemo(() => activeMatches(matches), [matches]);
  const matchedPoisha = active.reduce((total, match) => total + BigInt(match.amountPoisha), 0n);
  const totalPoisha = selectedLine ? lineTotal(selectedLine) : 0n;
  const remainingPoisha = selectedLine ? totalPoisha - matchedPoisha : 0n;
  const openGlRequest = glRequests.find((request) =>
    ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(request.status),
  );

  useEffect(() => {
    if (!selectedCandidate) {
      setMatchAmount('');
      return;
    }
    const available = BigInt(selectedCandidate.availablePoisha);
    setMatchAmount(poishaToBdtString(minBigInt(available, remainingPoisha).toString()));
    setMatchReason(
      selectedCandidate.score >= 80
        ? locale === 'bn-BD'
          ? 'পোস্টকৃত জার্নালের সাথে সঠিক পরিমাণ, তারিখ ও রেফারেন্স মিলেছে।'
          : 'Exact amount, date and reference agree with the posted journal.'
        : locale === 'bn-BD'
          ? 'বিবরণীর লাইন ও জার্নাল প্রমাণ যাচাইয়ের পর ম্যানুয়াল সমন্বয়।'
          : 'Manual reconciliation after checking the statement line and journal evidence.',
    );
  }, [selectedCandidate, remainingPoisha, locale]);

  useEffect(() => {
    if (!selectedLine) return;
    setInspectorTab('MATCH');
    setGlAmount(poishaToBdtString(remainingPoisha.toString()));
    setGlReason('');
    setGlEvidence('');
    setGlPartyId('');
    setGlTaxEnabled(false);
    setGlTaxAmount('0.00');
    setGlTaxAccountId('');
    setExceptionNote('');
  }, [selectedLine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const effectiveMatchType = (): BankMatchType => {
    if (!selectedCandidate) return 'MANUAL';
    if (selectedCandidate.usesOtherStatementLines) return 'SPLIT';
    if (active.length > 0) return 'PARTIAL';
    const amount = bdtStringToPoisha(matchAmount) ?? 0n;
    if (amount < remainingPoisha) return 'PARTIAL';
    if (selectedCandidate.suggestedType === 'EXACT') return 'EXACT';
    return 'MANUAL';
  };

  const doMatch = async (): Promise<void> => {
    if (!selectedLine || !selectedCandidate) {
      setError(L('Select a journal candidate first.', 'প্রথমে একটি জার্নাল প্রার্থী নির্বাচন করুন।'));
      return;
    }
    if (matchReason.trim().length < 3) {
      setError(L('Enter a matching reason of at least 3 characters.', 'কমপক্ষে ৩ অক্ষরের সমন্বয়ের কারণ লিখুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.match(companyId, selectedLine.id, {
        allocations: [
          {
            journalId: selectedCandidate.journalId,
            journalLineId: selectedCandidate.journalLineId,
            amount: matchAmount,
          },
        ],
        matchType: effectiveMatchType(),
        reason: matchReason.trim(),
      });
      setSelectedLine(response.line);
      setMatches(response.matches);
      setNotice(
        response.line.status === 'MATCHED'
          ? L('Line fully matched. The journal was not changed.', 'লাইনটি সম্পূর্ণভাবে মিলিত হয়েছে। জার্নালে কোনো পরিবর্তন হয়নি।')
          : L('Line partially matched. The journal was not changed.', 'লাইনটি আংশিকভাবে মিলিত হয়েছে। জার্নালে কোনো পরিবর্তন হয়নি।'),
      );
      await loadLines();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const requestUnmatch = (): void => {
    if (!selectedLine) return;
    if (unmatchReason.trim().length < 3) {
      setError(L('Enter an unmatch reason of at least 3 characters.', 'অমিল করার কমপক্ষে ৩ অক্ষরের কারণ লিখুন।'));
      return;
    }
    setPendingConfirm({ kind: 'unmatch' });
  };

  const executeUnmatch = async (): Promise<void> => {
    if (!selectedLine) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.unmatch(companyId, selectedLine.id, unmatchReason.trim());
      setSelectedLine(response.line);
      setMatches(response.matches);
      setUnmatchReason('');
      setPendingConfirm(null);
      setNotice(
        L(
          'Reconciliation link removed. The original journal and its audit trail remain.',
          'সমন্বয় সংযোগ অপসারণ করা হয়েছে। মূল জার্নাল এবং এর অডিট ট্রেইল অক্ষুণ্ণ রয়েছে।',
        ),
      );
      await loadLines();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const requestExclude = (): void => {
    if (!selectedLine) return;
    if (excludeReason.trim().length < 3) {
      setError(L('Enter an exclusion reason of at least 3 characters.', 'বাদ দেওয়ার কমপক্ষে ৩ অক্ষরের কারণ লিখুন।'));
      return;
    }
    setPendingConfirm({ kind: 'exclude' });
  };

  const executeExclude = async (): Promise<void> => {
    if (!selectedLine) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.exclude(companyId, selectedLine.id, excludeReason.trim());
      setSelectedLine(response.line);
      setExcludeReason('');
      setPendingConfirm(null);
      setNotice(
        L(
          'Statement line excluded with a reason and audit event.',
          'কারণ ও অডিট ইভেন্টসহ বিবরণীর লাইনটি বাদ দেওয়া হয়েছে।',
        ),
      );
      await loadLines();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const doAssignToMe = async (): Promise<void> => {
    if (!selectedLine || !auth.user?.id) return;
    if (exceptionNote.trim().length < 3) {
      setError(L('Enter an exception note of at least 3 characters.', 'কমপক্ষে ৩ অক্ষরের ব্যতিক্রম নোট লিখুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await bankingApi.assignException(companyId, selectedLine.id, auth.user.id, exceptionNote.trim());
      setSelectedLine(response.line);
      setNotice(L('Exception owner and note updated.', 'ব্যতিক্রমের দায়িত্বপ্রাপ্ত ও নোট হালনাগাদ হয়েছে।'));
      await loadDetail();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const doCreateGl = async (): Promise<void> => {
    if (!selectedLine) return;
    if (!glPrimaryAccountId || glReason.trim().length < 3) {
      setError(
        L(
          'Choose the primary account and enter a reason of at least 3 characters.',
          'মূল হিসাব নির্বাচন করুন এবং কমপক্ষে ৩ অক্ষরের কারণ লিখুন।',
        ),
      );
      return;
    }
    if (glTaxEnabled && !glTaxAccountId) {
      setError(L('Choose the tax account when tax is included.', 'কর অন্তর্ভুক্ত থাকলে কর হিসাব নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.createGl(
        companyId,
        selectedLine.id,
        {
          amount: glAmount,
          primaryAccountId: glPrimaryAccountId,
          ...(glTaxEnabled ? { taxPoisha: glTaxAmount, taxAccountId: glTaxAccountId } : {}),
          partyId: glPartyId || null,
          reason: glReason.trim(),
          evidenceReference: glEvidence.trim() || null,
        },
        newKey('bank-gl'),
      );
      setGlRequests((current) => [response.request, ...current.filter((request) => request.id !== response.request.id)]);
      setNotice(
        L(
          `Draft journal ${response.request.journalNumber ?? ''} created. It must be submitted and approved by a different user before posting.`,
          `খসড়া জার্নাল ${response.request.journalNumber ?? ''} তৈরি হয়েছে। পোস্ট করার আগে এটি জমা দিতে হবে এবং অন্য একজন ব্যবহারকারীকে অনুমোদন করতে হবে।`,
        ),
      );
      await loadDetail();
      await loadLines();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const executeGlAction = async (
    request: BankGlRequest,
    action: 'submit' | 'approve' | 'cancel' | 'reject',
    reason = '',
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === 'submit') await bankingApi.submitGl(companyId, request.id);
      if (action === 'approve') await bankingApi.approveGl(companyId, request.id);
      if (action === 'cancel') await bankingApi.cancelGl(companyId, request.id, reason);
      if (action === 'reject') await bankingApi.rejectGl(companyId, request.id, reason);
      setPendingConfirm(null);
      setGlActionReason('');
      setNotice(
        action === 'submit'
          ? L('Create-GL request submitted for a different controller to approve.', 'অন্য একজন কন্ট্রোলারের অনুমোদনের জন্য জিএল অনুরোধ জমা দেওয়া হয়েছে।')
          : action === 'approve'
            ? L('Journal approved, posted and matched to the statement line.', 'জার্নাল অনুমোদিত, পোস্টকৃত এবং বিবরণীর লাইনের সাথে মিলিত হয়েছে।')
            : action === 'cancel'
              ? L('Create-GL request cancelled; the draft journal was removed.', 'জিএল অনুরোধ বাতিল করা হয়েছে; খসড়া জার্নাল মুছে ফেলা হয়েছে।')
              : L(
                  'Create-GL request rejected. The unposted journal remains in the audit trail and cannot be posted by the banking flow.',
                  'জিএল অনুরোধ প্রত্যাখ্যাত হয়েছে। অপোস্টকৃত জার্নাল অডিট ট্রেইলে সংরক্ষিত থাকবে এবং ব্যাংকিং প্রবাহ থেকে পোস্ট করা যাবে না।',
                ),
      );
      await loadDetail();
      await loadLines();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleGlActionClick = (request: BankGlRequest, action: 'submit' | 'approve' | 'cancel' | 'reject'): void => {
    if (action === 'submit') {
      void executeGlAction(request, 'submit');
      return;
    }
    setGlActionReason('');
    setPendingConfirm({ kind: 'glAction', request, action });
  };

  const executePostFee = async (): Promise<void> => {
    if (!selectedLine) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.postFee(
        companyId,
        selectedLine.id,
        {
          ...(feeOverrideAmount ? { overrideAmount: feeOverrideAmount } : {}),
          overrideReason: feeOverrideReason.trim() || null,
          evidenceReference: feeEvidence.trim() || null,
          feeAccountId: feeAccountId || null,
        },
        newKey('bank-fee'),
      );
      setFeePosting(response.posting);
      setPendingConfirm(null);
      setNotice(
        L(
          `Fee ${response.posting.amountBdt} BDT posted as journal ${response.posting.journalNumber ?? ''}. Duplicate postings are automatically prevented.`,
          `${response.posting.amountBdt} টাকা ফি জার্নাল ${response.posting.journalNumber ?? ''} হিসেবে পোস্ট হয়েছে। দ্বৈত পোস্টিং স্বয়ংক্রিয়ভাবে প্রতিরোধ করা হয়।`,
        ),
      );
      await loadDetail();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = (): void => {
    if (!pendingConfirm) return;
    if (pendingConfirm.kind === 'unmatch') {
      void executeUnmatch();
    } else if (pendingConfirm.kind === 'exclude') {
      void executeExclude();
    } else if (pendingConfirm.kind === 'postFee') {
      void executePostFee();
    } else if (pendingConfirm.kind === 'glAction') {
      const trimmed = glActionReason.trim();
      if ((pendingConfirm.action === 'cancel' || pendingConfirm.action === 'reject') && trimmed.length < 3) {
        return;
      }
      void executeGlAction(pendingConfirm.request, pendingConfirm.action, trimmed);
    }
  };

  if (!canView) {
    return (
      <Notice
        message={L('Your role cannot view bank statement lines.', 'আপনার ভূমিকায় ব্যাংক বিবরণীর লাইন দেখার অনুমতি নেই।')}
        tone="warning"
      />
    );
  }

  const totalInSummary = lineSummary?.total ?? 0;
  const reconciledRatio =
    lineSummary && totalInSummary > 0
      ? Math.round((lineSummary.matched / totalInSummary) * 100)
      : 0;

  const inspectorTabs: Array<{ key: InspectorTab; en: string; bn: string; badge?: number | null }> = [
    { key: 'MATCH', en: 'Match', bn: 'মেলানো', badge: candidates.length > 0 ? candidates.length : null },
    { key: 'CREATE_GL', en: 'Create GL', bn: 'জিএল তৈরি', badge: glRequests.length > 0 ? glRequests.length : null },
    { key: 'FEE', en: 'Fee', bn: 'ফি', badge: feePosting?.status === 'POSTED' ? 1 : null },
    {
      key: 'EXCEPTION',
      en: 'Exception',
      bn: 'ব্যতিক্রম',
      badge: selectedLine && (selectedLine.exceptionOwnerName || selectedLine.status === 'EXCLUDED') ? 1 : null,
    },
  ];

  const statusFilters: Array<{ key: StatusFilter; en: string; bn: string; count?: number }> = [
    { key: 'ALL', en: 'All', bn: 'সকল', count: lineSummary?.total },
    { key: 'UNMATCHED', en: 'Unmatched', bn: 'অমিলিত', count: lineSummary?.unmatched },
    { key: 'PARTIALLY_MATCHED', en: 'Partial', bn: 'আংশিক', count: lineSummary?.partial },
    { key: 'MATCHED', en: 'Matched', bn: 'মিলিত', count: lineSummary?.matched },
    { key: 'CATEGORIZED', en: 'GL open', bn: 'জিএল চলমান', count: lineSummary?.categorized },
    { key: 'EXCLUDED', en: 'Excluded', bn: 'বাদকৃত', count: lineSummary?.excluded },
  ];

  return (
    <div className="space-y-4">
      {lineSummary ? (
        <section className="ql-apple-card ql-card-pad" aria-label={L('Statement reconciliation summary', 'স্টেটমেন্ট মিলকরণ সারসংক্ষেপ')}>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.45fr)] lg:items-center">
            <div className="grid grid-cols-2 divide-y divide-ql-border sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="py-1 sm:pr-4">
                <p className="text-xs font-medium text-ql-ink-muted">{L('Loaded lines', 'লোডকৃত লাইন')}</p>
                <p className="ql-num mt-1 text-xl font-semibold text-ql-ink">{lineSummary.total}</p>
              </div>
              <div className="py-1 sm:px-4">
                <p className="text-xs font-medium text-ql-ink-muted">{L('Matched', 'মিলিত')}</p>
                <p className="ql-num mt-1 text-xl font-semibold text-ql-success-ink">{lineSummary.matched}</p>
              </div>
              <div className="py-1 sm:px-4">
                <p className="text-xs font-medium text-ql-ink-muted">{L('Pending / partial', 'বাকি / আংশিক')}</p>
                <p className="ql-num mt-1 text-xl font-semibold text-ql-warning">
                  {lineSummary.unmatched + lineSummary.partial}
                </p>
              </div>
              <div className="py-1 sm:pl-4">
                <p className="text-xs font-medium text-ql-ink-muted">{L('GL open / excluded', 'জিএল / বাদকৃত')}</p>
                <p className="ql-num mt-1 text-xl font-semibold text-ql-brand">
                  {lineSummary.categorized + lineSummary.excluded}
                </p>
              </div>
            </div>
            <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ql-ink-muted">
                  {L('Matched progress', 'মিলকরণ অগ্রগতি')}
                </span>
                <span className="ql-num font-semibold text-ql-accent">
                  {reconciledRatio}% ({lineSummary.matched}/{totalInSummary})
                </span>
              </div>
              <div className="mt-2">
                <TerraProgressBar value={lineSummary.matched} max={Math.max(totalInSummary, 1)} />
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <section className="ql-apple-card overflow-hidden">
          <div className="ql-card-header">
            <div>
              <h2 className="text-lg font-semibold text-ql-ink">{bank.name}</h2>
              <p className="mt-1 text-xs text-ql-ink-muted">
                <span className="ql-num font-medium text-ql-ink">{bank.glAccountCode}</span> · {humanizeEnumLabel(bank.kind, locale)} ·{' '}
                {bank.provider ?? '—'} · <span className="ql-num">{bank.maskedNumber ?? '—'}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadLines()}
              disabled={loading}
              className="ql-btn ql-btn-secondary min-h-10 text-xs"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface-muted/30 px-4 py-2.5">
            <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Filter statement lines by status', 'অবস্থা অনুযায়ী বিবরণী লাইন ফিল্টার করুন')}>
              {statusFilters.map((filter) => {
                const active = statusFilter === filter.key;
                return (
                  <button
                    key={filter.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-active={active}
                    onClick={() => setStatusFilter(filter.key)}
                    className="ql-seg-item text-xs"
                  >
                    {L(filter.en, filter.bn)}
                    {filter.count !== undefined ? (
                      <span className="ql-num ms-1 text-xs">({filter.count})</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <span className="ql-num text-xs text-ql-ink-muted">
              {L(`${lines.length} line(s) shown`, `${lines.length}টি লাইন প্রদর্শিত`)}
            </span>
          </div>

          {error ? (
            <div className="p-4">
              <ErrorBanner message={error} />
            </div>
          ) : null}
          {notice ? (
            <div className="p-4 pb-0">
              <Notice message={notice} tone="success" />
            </div>
          ) : null}

          {loading && lines.length === 0 ? (
            <div className="space-y-3 p-6" aria-busy="true" aria-label={L('Loading statement lines', 'বিবরণীর লাইন লোড হচ্ছে')}>
              <div className="ql-skeleton h-9 w-full" />
              <div className="ql-skeleton h-9 w-5/6" />
              <div className="ql-skeleton h-9 w-4/5" />
            </div>
          ) : (
            <DataTableContainer maxHeightClassName="max-h-[700px]">
              <table className="ql-table min-w-[740px]">
                <caption className="sr-only">
                  {L('Imported bank statement lines', 'আমদানিকৃত ব্যাংক বিবরণীর লাইনসমূহ')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Date', 'তারিখ')}</th>
                    <th scope="col">{L('Description / reference', 'বিবরণ / রেফারেন্স')}</th>
                    <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                    <th scope="col">{L('Status', 'অবস্থা')}</th>
                    <th scope="col">{L('Owner', 'দায়িত্বপ্রাপ্ত')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => {
                    const activeLine = selectedLineId === line.id;
                    const isDebit = BigInt(line.debitPoisha) > 0n;
                    return (
                      <tr
                        key={line.id}
                        onClick={() => setSelectedLineId(line.id)}
                        className={`cursor-pointer transition-colors ${
                          activeLine ? 'bg-ql-accent-soft/35 ring-1 ring-inset ring-ql-accent/40' : ''
                        }`}
                      >
                        <td className="ql-num whitespace-nowrap">{formatDate(line.valueDate)}</td>
                        <td>
                          <p className="max-w-[300px] break-words font-medium text-ql-ink">{line.description}</p>
                          <p className="ql-num text-xs text-ql-ink-muted">
                            {line.reference ?? L('no reference', 'রেফারেন্স নেই')}
                          </p>
                        </td>
                        <td
                          className={`ql-num whitespace-nowrap text-right font-semibold ${
                            isDebit ? 'text-ql-success-ink' : 'text-ql-danger-ink'
                          }`}
                        >
                          {isDebit ? '+' : '−'}
                          {money(BigInt(isDebit ? line.debitPoisha : line.creditPoisha), { symbol: false })}
                          <span className="block text-[11px] font-normal text-ql-ink-muted">
                            {isDebit ? L('Received', 'জমা') : L('Spent', 'খরচ')}
                          </span>
                        </td>
                        <td>{statusChip(line.status, locale)}</td>
                        <td className="text-xs text-ql-ink-muted">
                          {line.exceptionOwnerName ?? L('Unassigned', 'অনির্ধারিত')}
                        </td>
                      </tr>
                    );
                  })}
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-[13px] text-ql-ink-muted">
                        {L(
                          'No statement lines in this view. Import a statement or change the status filter.',
                          'এই দৃশ্যে কোনো বিবরণীর লাইন নেই। একটি বিবরণী আমদানি করুন অথবা অবস্থার ফিল্টার পরিবর্তন করুন।',
                        )}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </DataTableContainer>
          )}
        </section>

        <section className="ql-apple-card overflow-hidden xl:sticky xl:top-24 xl:self-start">
          <div className="ql-card-header">
            <div>
              <h2 className="text-base font-semibold text-ql-ink">
                {L('Statement line → journal / GL', 'বিবরণীর লাইন → জার্নাল / জিএল')}
              </h2>
              <p className="mt-0.5 text-xs text-ql-ink-muted">
                {L('Match candidates, create GL draft, post fee or manage exceptions', 'প্রার্থী মেলান, জিএল খসড়া তৈরি করুন, ফি পোস্ট করুন অথবা ব্যতিক্রম পরিচালনা করুন')}
              </p>
            </div>
          </div>
          {!selectedLine ? (
            <div className="px-4 py-12 text-center text-[13px] text-ql-ink-muted">
              {L(
                'Select a statement line to review candidates, match it, create an approved GL journal or resolve a fee.',
                'প্রার্থী পর্যালোচনা করতে, মেলাতে, অনুমোদিত জিএল জার্নাল তৈরি করতে বা ফি নিষ্পত্তি করতে একটি বিবরণীর লাইন নির্বাচন করুন।',
              )}
            </div>
          ) : (
            <div className="space-y-4 p-4">
              <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-[14px] font-semibold text-ql-ink">{selectedLine.description}</p>
                    <p className="mt-0.5 text-xs text-ql-ink-muted">
                      <span className="ql-num">{selectedLine.reference ?? L('no reference', 'রেফারেন্স নেই')}</span> ·{' '}
                      <span className="ql-num">{formatDate(selectedLine.valueDate)}</span>
                    </p>
                  </div>
                  {statusChip(selectedLine.status, locale)}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-ql-border bg-ql-surface px-2.5 py-2">
                    <p className="text-xs font-medium text-ql-ink-muted">{L('Statement', 'বিবরণী')}</p>
                    <p className="ql-num mt-0.5 text-sm font-semibold text-ql-ink">{money(totalPoisha)}</p>
                  </div>
                  <div className="rounded-lg border border-ql-border bg-ql-surface px-2.5 py-2">
                    <p className="text-xs font-medium text-ql-ink-muted">{L('Matched', 'মিলিত')}</p>
                    <p className="ql-num mt-0.5 text-sm font-semibold text-ql-success-ink">{money(matchedPoisha)}</p>
                  </div>
                  <div className="rounded-lg border border-ql-border bg-ql-surface px-2.5 py-2">
                    <p className="text-xs font-medium text-ql-ink-muted">{L('Remaining', 'অবশিষ্ট')}</p>
                    <p className="ql-num mt-0.5 text-sm font-semibold text-ql-warning">{money(remainingPoisha)}</p>
                  </div>
                </div>
                {selectedLine.exceptionOwnerName || selectedLine.exceptionNote ? (
                  <p className="mt-2 text-xs leading-relaxed text-ql-ink-muted">
                    {L('Exception owner:', 'ব্যতিক্রমের দায়িত্বপ্রাপ্ত:')}{' '}
                    <strong className="text-ql-ink">
                      {selectedLine.exceptionOwnerName ?? L('Unassigned', 'অনির্ধারিত')}
                    </strong>
                    {selectedLine.exceptionNote ? ` · ${selectedLine.exceptionNote}` : ''}
                  </p>
                ) : null}
              </div>

              {openGlRequest ? (
                <Notice
                  message={L(
                    `Journal request is ${humanizeEnumLabel(openGlRequest.status, locale).toLowerCase()} for ${openGlRequest.amountBdt} BDT. Manual matching resumes once it is approved or cancelled.`,
                    `${openGlRequest.amountBdt} টাকার জার্নাল অনুরোধটি ${humanizeEnumLabel(openGlRequest.status, locale)} অবস্থায় রয়েছে। অনুমোদিত বা বাতিল হলে ম্যানুয়াল সমন্বয় পুনরায় চালু হবে।`,
                  )}
                  tone="warning"
                />
              ) : null}

              <div className="ql-seg w-full justify-between" role="tablist" aria-label={L('Line inspector actions', 'লাইন পরিদর্শক কার্যক্রম')}>
                {inspectorTabs.map((item) => {
                  const activeTab = inspectorTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab}
                      data-active={activeTab}
                      onClick={() => setInspectorTab(item.key)}
                      className="ql-seg-item flex-1 justify-center text-xs"
                    >
                      {L(item.en, item.bn)}
                      {item.badge ? (
                        <span className="ql-num ml-1.5 rounded-full bg-ql-surface-muted px-1.5 py-0.5 text-xs font-semibold text-ql-ink">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {inspectorTab === 'MATCH' ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-ql-ink">
                        {L('Suggested journal matches', 'প্রস্তাবিত জার্নাল মিলসমূহ')}
                      </h3>
                      <label className="flex items-center gap-2 text-xs text-ql-ink-muted">
                        {L('Date window', 'তারিখের পরিসর')}
                        <select
                          className="ql-select min-h-9 text-xs"
                          value={windowDays}
                          onChange={(event) => setWindowDays(Number(event.target.value))}
                        >
                          {[0, 3, 7, 14, 31].map((days) => (
                            <option key={days} value={days}>
                              {L(`${days} day(s)`, `${days} দিন`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="mt-2 space-y-2">
                      {candidates.map((candidate) => {
                        const selected = candidateId === candidate.journalLineId;
                        return (
                          <label
                            key={candidate.journalLineId}
                            className={`block cursor-pointer rounded-xl border p-3 transition-colors ${
                              selected
                                ? 'border-ql-accent bg-ql-accent-soft/25'
                                : candidate.score >= 80
                                  ? 'border-ql-accent/40 bg-ql-surface hover:border-ql-accent'
                                  : 'border-ql-border bg-ql-surface hover:border-ql-border-strong'
                            }`}
                          >
                            <span className="flex items-start justify-between gap-2">
                              <span className="flex min-w-0 items-start gap-2">
                                <input
                                  type="radio"
                                  name="bank-candidate"
                                  className="mt-1 accent-ql-accent"
                                  checked={selected}
                                  onChange={() => setCandidateId(candidate.journalLineId)}
                                />
                                <span className="min-w-0">
                                  <span className="ql-num block text-[13px] font-semibold text-ql-ink">
                                    {candidate.journalNumber ?? candidate.journalId.slice(0, 8)} ·{' '}
                                    {humanizeEnumLabel(candidate.sourceModule, locale)}
                                  </span>
                                  <span className="mt-0.5 block break-words text-xs text-ql-ink-muted">
                                    {candidate.narration}
                                  </span>
                                  <span className="mt-1 block text-xs leading-relaxed text-ql-ink-muted">
                                    {candidate.reason}
                                  </span>
                                </span>
                              </span>
                              <span
                                className={`ql-badge shrink-0 ${
                                  candidate.score >= 80
                                    ? 'ql-badge-success'
                                    : candidate.score >= 50
                                      ? 'ql-badge-warning'
                                      : 'ql-badge-neutral'
                                }`}
                              >
                                {L(`score ${candidate.score}`, `স্কোর ${candidate.score}`)}
                              </span>
                            </span>
                            <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ql-ink-muted">
                              <span className="ql-num">{formatDate(candidate.postingDate)}</span>
                              <span className="ql-num font-medium text-ql-ink">
                                {L('Available', 'উপলব্ধ')} {money(BigInt(candidate.availablePoisha))}
                              </span>
                              <span>{candidate.sourceDocRef ?? L('no source document', 'উৎস নথি নেই')}</span>
                              {candidate.usesOtherStatementLines ? (
                                <span className="ql-badge ql-badge-warning">
                                  <Split size={12} aria-hidden="true" /> {L('split required', 'বিভাজন প্রয়োজন')}
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                      {candidates.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-ql-border px-3 py-4 text-[13px] text-ql-ink-muted">
                          {L(
                            'No posted journal line has an available amount on this bank GL account in the selected date window. Switch to Create GL or widen the window.',
                            'নির্বাচিত তারিখের পরিসরে এই ব্যাংক জিএল হিসাবে কোনো পোস্টকৃত জার্নাল লাইনের অবশিষ্ট পরিমাণ নেই। জিএল তৈরি ট্যাবে যান অথবা পরিসর বাড়ান।',
                          )}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {candidates.length > 0 && !openGlRequest && selectedLine.status !== 'MATCHED' && selectedLine.status !== 'EXCLUDED' ? (
                    <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3">
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,0.4fr)_minmax(0,1fr)]">
                        <Field label={L('Match amount (BDT)', 'সমন্বয় পরিমাণ (টাকা)')} required>
                          <input
                            className={`${INPUT_CLASS} ql-num`}
                            value={matchAmount}
                            onChange={(event) => setMatchAmount(event.target.value)}
                            inputMode="decimal"
                          />
                        </Field>
                        <Field label={L('Matching reason', 'সমন্বয়ের কারণ')} required>
                          <input
                            className={INPUT_CLASS}
                            value={matchReason}
                            onChange={(event) => setMatchReason(event.target.value)}
                            maxLength={500}
                          />
                        </Field>
                      </div>
                      <button
                        type="button"
                        onClick={() => void doMatch()}
                        disabled={busy || !canPost}
                        className="ql-btn ql-btn-accent mt-3 min-h-11 w-full text-[13px]"
                      >
                        <ArrowRightLeft size={15} aria-hidden="true" /> {L('Match', 'মেলান')}{' '}
                        {humanizeEnumLabel(effectiveMatchType(), locale).toLowerCase()}
                      </button>
                      {!canPost ? (
                        <p className="mt-2 text-xs text-ql-ink-muted">
                          {L('Your role is read-only for matching.', 'আপনার ভূমিকা সমন্বয়ের জন্য শুধুমাত্র পঠনযোগ্য।')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {matches.length > 0 ? (
                    <div>
                      <h3 className="text-sm font-semibold text-ql-ink">
                        {L('Reconciliation links', 'সমন্বয় সংযোগসমূহ')}
                      </h3>
                      <div className="mt-2 space-y-2">
                        {matches.map((match) => (
                          <div key={match.id} className="rounded-xl border border-ql-border bg-ql-surface p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="ql-num text-[13px] font-semibold text-ql-ink">
                                {match.journalNumber ?? match.journalId}
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(match.matchType, locale)}</span>
                                {statusChip(match.status, locale)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-ql-ink-muted">
                              <span className="ql-num font-medium text-ql-ink">{match.amountBdt} BDT</span> · {L('score', 'স্কোর')}{' '}
                              <span className="ql-num">{match.matchScore}</span> ·{' '}
                              {humanizeEnumLabel(match.journalSourceModule, locale)}
                              {match.journalSourceDocRef ? ` · ${match.journalSourceDocRef}` : ''} · {match.matchedByName} ·{' '}
                              <span className="ql-num">{formatDate(match.matchedAt)}</span>
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">{match.reason}</p>
                            {match.status === 'REVERSED' ? (
                              <p className="mt-1 text-xs text-ql-danger-ink">
                                {L('Reversed:', 'উল্টানো হয়েছে:')} {match.reversalReason}
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </div>
                      {active.length > 0 && canPost ? (
                        <div className="mt-3 rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3">
                          <Field label={L('Unmatch reason', 'অমিল করার কারণ')} required>
                            <input
                              className={INPUT_CLASS}
                              value={unmatchReason}
                              onChange={(event) => setUnmatchReason(event.target.value)}
                              maxLength={500}
                            />
                          </Field>
                          <button
                            type="button"
                            onClick={requestUnmatch}
                            disabled={busy}
                            className="ql-btn ql-btn-secondary mt-2 min-h-11 w-full text-[13px]"
                          >
                            <Ban size={15} aria-hidden="true" /> {L('Remove reconciliation link (journal is not reversed)', 'সমন্বয় সংযোগ সরান (জার্নাল উল্টানো হবে না)')}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {inspectorTab === 'CREATE_GL' ? (
                <div className="space-y-4">
                  {selectedLine.status !== 'MATCHED' && selectedLine.status !== 'EXCLUDED' && !openGlRequest ? (
                    <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ql-ink">
                        <FilePlus2 size={14} aria-hidden="true" /> {L('Create GL from this line', 'এই লাইন থেকে জিএল তৈরি করুন')}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">
                        {L(
                          'Choose a real asset, liability, revenue or expense account. Equity is rejected. The draft journal must be approved by a different user before it posts and matches.',
                          'একটি প্রকৃত সম্পদ, দায়, আয় বা ব্যয় হিসাব নির্বাচন করুন। ইকুইটি অনুমোদিত নয়। পোস্ট ও সমন্বয় করার আগে খসড়া জার্নালটি অন্য ব্যবহারকারীর দ্বারা অনুমোদিত হতে হবে।',
                        )}
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field label={L('Amount from statement (BDT)', 'বিবরণী থেকে পরিমাণ (টাকা)')} required>
                          <input
                            className={`${INPUT_CLASS} ql-num`}
                            value={glAmount}
                            onChange={(event) => setGlAmount(event.target.value)}
                            inputMode="decimal"
                          />
                        </Field>
                        <Field label={L('Primary account', 'মূল হিসাব')} required>
                          <select
                            className={INPUT_CLASS}
                            value={glPrimaryAccountId}
                            onChange={(event) => setGlPrimaryAccountId(event.target.value)}
                          >
                            <option value="">{L('Choose account', 'হিসাব নির্বাচন করুন')}</option>
                            {primaryAccounts.map((account) => (
                              <option key={account.id} value={account.id}>
                                {account.code} — {account.nameEn}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={L('Party (optional)', 'পক্ষ (ঐচ্ছিক)')}>
                          <select
                            className={INPUT_CLASS}
                            value={glPartyId}
                            onChange={(event) => setGlPartyId(event.target.value)}
                          >
                            <option value="">{L('No party', 'কোনো পক্ষ নেই')}</option>
                            {parties.map((party) => (
                              <option key={party.id} value={party.id}>
                                {party.code} — {party.nameEn}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={L('Reason', 'কারণ')} required>
                          <input
                            className={INPUT_CLASS}
                            value={glReason}
                            onChange={(event) => setGlReason(event.target.value)}
                            maxLength={500}
                          />
                        </Field>
                        <Field label={L('Evidence reference', 'প্রমাণ রেফারেন্স')}>
                          <input
                            className={INPUT_CLASS}
                            value={glEvidence}
                            onChange={(event) => setGlEvidence(event.target.value)}
                            maxLength={500}
                          />
                        </Field>
                        <div className="flex items-end">
                          <label className="flex min-h-11 items-center gap-2 text-[13px] text-ql-ink-muted">
                            <input
                              type="checkbox"
                              checked={glTaxEnabled}
                              onChange={(event) => setGlTaxEnabled(event.target.checked)}
                            />
                            {L('Tax included in the statement amount', 'বিবরণীর পরিমাণে কর অন্তর্ভুক্ত')}
                          </label>
                        </div>
                        {glTaxEnabled ? (
                          <>
                            <Field label={L('Tax amount (BDT)', 'করের পরিমাণ (টাকা)')}>
                              <input
                                className={`${INPUT_CLASS} ql-num`}
                                value={glTaxAmount}
                                onChange={(event) => setGlTaxAmount(event.target.value)}
                                inputMode="decimal"
                              />
                            </Field>
                            <Field label={L('Tax account', 'কর হিসাব')}>
                              <select
                                className={INPUT_CLASS}
                                value={glTaxAccountId}
                                onChange={(event) => setGlTaxAccountId(event.target.value)}
                              >
                                <option value="">{L('Choose tax account', 'কর হিসাব নির্বাচন করুন')}</option>
                                {taxAccounts.map((account) => (
                                  <option key={account.id} value={account.id}>
                                    {account.code} — {account.nameEn}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          </>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void doCreateGl()}
                        disabled={busy || !canPost}
                        className="ql-btn ql-btn-primary mt-3 min-h-11 w-full text-[13px]"
                      >
                        <FilePlus2 size={15} aria-hidden="true" /> {L('Create draft journal', 'খসড়া জার্নাল তৈরি করুন')}
                      </button>
                    </div>
                  ) : null}

                  {glRequests.length > 0 ? (
                    <div>
                      <h3 className="text-sm font-semibold text-ql-ink">
                        {L('Create-GL requests', 'জিএল তৈরির অনুরোধসমূহ')}
                      </h3>
                      <div className="mt-2 space-y-2">
                        {glRequests.map((request) => (
                          <div key={request.id} className="rounded-xl border border-ql-border bg-ql-surface p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="ql-num text-[13px] font-semibold text-ql-ink">
                                {request.journalNumber ?? L('draft journal', 'খসড়া জার্নাল')}
                              </span>
                              {statusChip(request.status, locale)}
                            </div>
                            <p className="mt-1 text-xs text-ql-ink-muted">
                              <span className="ql-num font-medium text-ql-ink">{request.amountBdt} BDT</span> ·{' '}
                              <span className="ql-num">{request.primaryAccountCode}</span> {request.primaryAccountName}
                              {request.taxPoisha !== '0' ? (
                                <span className="ql-num"> · {L('tax', 'কর')} {request.taxBdt}</span>
                              ) : (
                                ''
                              )}
                            </p>
                            <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">{request.reason}</p>
                            {request.status === 'REVERSED' ? (
                              <p className="mt-1 text-xs text-ql-danger-ink">
                                {L('Reversed by journal', 'উল্টানো হয়েছে জার্নাল')}{' '}
                                <span className="ql-num">{request.reversalJournalNumber ?? request.reversalJournalId}</span>:{' '}
                                {request.reversalReason}
                              </p>
                            ) : null}
                            <div className="mt-2 flex flex-wrap gap-2">
                              {request.status === 'DRAFT' && canPost ? (
                                <button
                                  type="button"
                                  onClick={() => handleGlActionClick(request, 'submit')}
                                  disabled={busy}
                                  className="ql-btn ql-btn-secondary min-h-9 text-xs"
                                >
                                  {L('Submit for approval', 'অনুমোদনের জন্য জমা দিন')}
                                </button>
                              ) : null}
                              {request.status === 'SUBMITTED' && canApprove && request.createdBy !== auth.user?.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleGlActionClick(request, 'approve')}
                                    disabled={busy}
                                    className="ql-btn ql-btn-primary min-h-9 text-xs"
                                  >
                                    <ShieldCheck size={13} aria-hidden="true" /> {L('Approve & post', 'অনুমোদন ও পোস্ট')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleGlActionClick(request, 'reject')}
                                    disabled={busy}
                                    className="ql-btn ql-btn-secondary min-h-9 text-xs"
                                  >
                                    {L('Reject', 'প্রত্যাখ্যান')}
                                  </button>
                                </>
                              ) : null}
                              {request.status === 'DRAFT' && request.createdBy === auth.user?.id ? (
                                <button
                                  type="button"
                                  onClick={() => handleGlActionClick(request, 'cancel')}
                                  disabled={busy}
                                  className="ql-btn ql-btn-secondary min-h-9 text-xs"
                                >
                                  {L('Cancel', 'বাতিল')}
                                </button>
                              ) : null}
                              {request.status === 'SUBMITTED' && request.createdBy !== auth.user?.id && !canApprove ? (
                                <span className="text-xs text-ql-ink-muted">
                                  {L('Awaiting a controller or administrator.', 'একজন কন্ট্রোলার বা প্রশাসকের অপেক্ষায়।')}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {(selectedLine.status === 'MATCHED' || selectedLine.status === 'EXCLUDED') && glRequests.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-ql-border px-3 py-4 text-[13px] text-ql-ink-muted">
                      {L('This statement line is already settled; no Create-GL requests are pending.', 'এই বিবরণী লাইনটি ইতিমধ্যে নিষ্পত্তি হয়েছে; কোনো জিএল অনুরোধ নেই।')}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {inspectorTab === 'FEE' ? (
                <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ql-ink">
                    <Wallet size={14} aria-hidden="true" /> {L('MFS / bank fee', 'এমএফএস / ব্যাংক ফি')}
                  </h3>
                  {feePosting?.status === 'POSTED' ? (
                    <div className="mt-2 rounded-lg border border-ql-success/30 bg-ql-success-soft/30 px-3 py-2 text-xs text-ql-ink">
                      <p className="flex items-center gap-1.5 font-semibold text-ql-success-ink">
                        <CheckCircle2 size={13} aria-hidden="true" /> {L('Fee posted once', 'ফি একবার পোস্ট হয়েছে')}
                      </p>
                      <p className="mt-1 text-ql-ink-muted">
                        <span className="ql-num font-medium text-ql-ink">{feePosting.amountBdt} BDT</span> ·{' '}
                        <span className="ql-num">{feePosting.feeAccountCode}</span> {feePosting.feeAccountName} ·{' '}
                        {L('journal', 'জার্নাল')}{' '}
                        <span className="ql-num">{feePosting.journalNumber ?? feePosting.journalId}</span>
                      </p>
                      {feePosting.overrideReason ? (
                        <p className="mt-1 text-ql-ink-muted">
                          {L('Override:', 'ওভাররাইড:')} {feePosting.overrideReason} · {feePosting.evidenceReference}
                        </p>
                      ) : null}
                    </div>
                  ) : selectedLine.status === 'MATCHED' || selectedLine.status === 'EXCLUDED' ? (
                    <p className="mt-2 text-xs text-ql-ink-muted">
                      {L('Resolve the fee before fully matching or excluding a line.', 'লাইনটি সম্পূর্ণভাবে মেলানো বা বাদ দেওয়ার আগে ফি নিষ্পত্তি করুন।')}
                    </p>
                  ) : (
                    <>
                      {feePosting?.status === 'REVERSED' ? (
                        <div className="mt-2 rounded-lg border border-ql-danger/30 bg-ql-danger-soft/30 px-3 py-2 text-xs text-ql-ink">
                          <p className="font-semibold text-ql-danger-ink">
                            {L('Previous fee was reversed', 'পূর্ববর্তী ফি উল্টানো হয়েছিল')}
                          </p>
                          <p className="mt-1 text-ql-ink-muted">
                            <span className="ql-num font-medium">{feePosting.amountBdt} BDT</span> · {L('journal', 'জার্নাল')}{' '}
                            <span className="ql-num">{feePosting.journalNumber ?? feePosting.journalId}</span> ·{' '}
                            {L('reversal', 'রিভার্সাল')}{' '}
                            <span className="ql-num">{feePosting.reversalJournalNumber ?? feePosting.reversalJournalId}</span>
                          </p>
                          <p className="mt-1 text-ql-ink-muted">{feePosting.reversalReason}</p>
                        </div>
                      ) : null}
                      <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">
                        {L(
                          'Leave the override blank to use the active fee rule for this account. A manual override requires a reason and evidence and is posted only once.',
                          'এই হিসাবের সক্রিয় ফি নিয়ম ব্যবহার করতে ওভাররাইড খালি রাখুন। ম্যানুয়াল ওভাররাইডের জন্য কারণ ও প্রমাণ প্রয়োজন এবং এটি কেবল একবার পোস্ট হয়।',
                        )}
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <Field label={L('Override amount (BDT)', 'ওভাররাইড পরিমাণ (টাকা)')}>
                          <input
                            className={`${INPUT_CLASS} ql-num`}
                            value={feeOverrideAmount}
                            onChange={(event) => setFeeOverrideAmount(event.target.value)}
                            inputMode="decimal"
                          />
                        </Field>
                        <Field label={L('Fee expense account (required if no rule applies)', 'ফি ব্যয় হিসাব (কোনো নিয়ম প্রযোজ্য না হলে আবশ্যক)')}>
                          <select
                            className={INPUT_CLASS}
                            value={feeAccountId}
                            onChange={(event) => setFeeAccountId(event.target.value)}
                          >
                            <option value="">{L('Use rule account', 'নিয়মের হিসাব ব্যবহার করুন')}</option>
                            {expenseAccounts.map((account) => (
                              <option key={account.id} value={account.id}>
                                {account.code} — {account.nameEn}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label={L('Override reason', 'ওভাররাইড কারণ')}>
                          <input
                            className={INPUT_CLASS}
                            value={feeOverrideReason}
                            onChange={(event) => setFeeOverrideReason(event.target.value)}
                            maxLength={500}
                          />
                        </Field>
                        <Field label={L('Override evidence', 'ওভাররাইড প্রমাণ')}>
                          <input
                            className={INPUT_CLASS}
                            value={feeEvidence}
                            onChange={(event) => setFeeEvidence(event.target.value)}
                            maxLength={500}
                          />
                        </Field>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPendingConfirm({ kind: 'postFee' })}
                        disabled={busy || !canPost}
                        className="ql-btn ql-btn-secondary mt-3 min-h-11 w-full text-[13px]"
                      >
                        <Wallet size={15} aria-hidden="true" /> {L('Post fee journal once', 'ফি জার্নাল একবার পোস্ট করুন')}
                      </button>
                    </>
                  )}
                </div>
              ) : null}

              {inspectorTab === 'EXCEPTION' ? (
                selectedLine.status !== 'MATCHED' && selectedLine.status !== 'EXCLUDED' ? (
                  <div className="rounded-xl border border-ql-border bg-ql-surface-muted/40 p-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ql-ink">
                      <UserCheck size={14} aria-hidden="true" /> {L('Exception ownership and exclusion', 'ব্যতিক্রমের দায়িত্ব ও বাদ দেওয়া')}
                    </h3>
                    <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <Field label={L('Exception note', 'ব্যতিক্রম নোট')}>
                        <input
                          className={INPUT_CLASS}
                          value={exceptionNote}
                          onChange={(event) => setExceptionNote(event.target.value)}
                          maxLength={500}
                        />
                      </Field>
                      <button
                        type="button"
                        onClick={() => void doAssignToMe()}
                        disabled={busy || !canPost || !auth.user?.id}
                        className="ql-btn ql-btn-secondary min-h-11 self-end text-[13px]"
                      >
                        {L('Assign to me', 'আমার নামে নির্ধারণ করুন')}
                      </button>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <Field label={L('Exclusion reason', 'বাদ দেওয়ার কারণ')} required>
                        <input
                          className={INPUT_CLASS}
                          value={excludeReason}
                          onChange={(event) => setExcludeReason(event.target.value)}
                          maxLength={500}
                        />
                      </Field>
                      <button
                        type="button"
                        onClick={requestExclude}
                        disabled={busy || !canPost}
                        className="ql-btn ql-btn-secondary min-h-11 self-end text-[13px]"
                      >
                        {L('Exclude line', 'লাইন বাদ দিন')}
                      </button>
                    </div>
                    <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-ql-ink-muted">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      {L(
                        'Excluding is not deletion. The line stays in the retained statement, is counted as excluded and requires a reason.',
                        'বাদ দেওয়া মানে মুছে ফেলা নয়। লাইনটি সংরক্ষিত বিবরণীতে থাকে, বাদকৃত হিসেবে গণনা করা হয় এবং এর জন্য একটি কারণ আবশ্যক।',
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-ql-border px-3 py-4 text-[13px] text-ql-ink-muted">
                    {L('Matched or excluded lines cannot change exception ownership here.', 'মিলিত বা বাদকৃত লাইনের ব্যতিক্রম দায়িত্ব এখানে পরিবর্তন করা যাবে না।')}
                  </p>
                )
              ) : null}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={pendingConfirm !== null}
        onClose={() => {
          setPendingConfirm(null);
          setGlActionReason('');
        }}
        onConfirm={handleConfirm}
        locale={locale}
        loading={busy}
        tone={
          pendingConfirm?.kind === 'unmatch' ||
          pendingConfirm?.kind === 'exclude' ||
          (pendingConfirm?.kind === 'glAction' && pendingConfirm.action !== 'approve')
            ? 'danger'
            : 'brand'
        }
        confirmDisabled={
          pendingConfirm?.kind === 'glAction' &&
          (pendingConfirm.action === 'cancel' || pendingConfirm.action === 'reject') &&
          glActionReason.trim().length < 3
        }
        title={
          pendingConfirm?.kind === 'unmatch'
            ? L('Remove reconciliation link?', 'সমন্বয় সংযোগ অপসারণ করবেন?')
            : pendingConfirm?.kind === 'exclude'
              ? L('Exclude this statement line?', 'এই বিবরণীর লাইনটি বাদ দেবেন?')
              : pendingConfirm?.kind === 'postFee'
                ? L('Post fee journal entry now?', 'ফি জার্নাল এন্ট্রি এখনই পোস্ট করবেন?')
                : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'approve'
                  ? L(
                      `Approve and post journal ${pendingConfirm.request.journalNumber ?? ''}?`,
                      `জার্নাল ${pendingConfirm.request.journalNumber ?? ''} অনুমোদন ও পোস্ট করবেন?`,
                    )
                  : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'cancel'
                    ? L('Cancel Create-GL request', 'জিএল তৈরির অনুরোধ বাতিল করুন')
                    : L('Reject Create-GL request', 'জিএল তৈরির অনুরোধ প্রত্যাখ্যান করুন')
        }
        description={
          pendingConfirm?.kind === 'unmatch'
            ? L(
                'The posted journal is not reversed. The line becomes partially or fully unmatched again.',
                'পোস্টকৃত জার্নাল উল্টানো হবে না। লাইনটি পুনরায় আংশিক বা সম্পূর্ণ অমিলিত হয়ে যাবে।',
              )
            : pendingConfirm?.kind === 'exclude'
              ? L(
                  'The line remains in the retained statement evidence and will be counted as excluded, with your reason and audit event.',
                  'লাইনটি সংরক্ষিত বিবরণীর প্রমাণে থাকবে এবং আপনার কারণ ও অডিট ইভেন্টসহ বাদকৃত হিসেবে গণনা করা হবে।',
                )
              : pendingConfirm?.kind === 'postFee'
                ? L(
                    'Each statement line allows one fee entry (debit fee expense, credit bank). You can review it anytime alongside your bank line.',
                    'প্রতিটি বিবরণী লাইনে একটি ফি এন্ট্রির অনুমতি রয়েছে (ডেবিট ফি ব্যয়, ক্রেডিট ব্যাংক)। আপনি যেকোনো সময় এটি পর্যালোচনা করতে পারবেন।',
                  )
                : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'approve'
                  ? L(
                      'This posts the journal to the GL and matches it to the statement line. The action is audited.',
                      'এটি জার্নালকে জিএল-এ পোস্ট করে এবং বিবরণীর লাইনের সাথে মেলায়। এই কাজটি অডিট করা হয়।',
                    )
                  : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'cancel'
                    ? L('Enter the cancellation reason (at least 3 characters).', 'বাতিলের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।')
                    : L('Enter the rejection reason (at least 3 characters).', 'প্রত্যাখ্যানের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।')
        }
        confirmLabel={
          pendingConfirm?.kind === 'unmatch'
            ? L('Remove link', 'সংযোগ সরান')
            : pendingConfirm?.kind === 'exclude'
              ? L('Exclude line', 'লাইন বাদ দিন')
              : pendingConfirm?.kind === 'postFee'
                ? L('Post fee journal', 'ফি জার্নাল পোস্ট করুন')
                : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'approve'
                  ? L('Approve & post', 'অনুমোদন ও পোস্ট')
                  : pendingConfirm?.kind === 'glAction' && pendingConfirm.action === 'cancel'
                    ? L('Cancel request', 'অনুরোধ বাতিল করুন')
                    : L('Reject request', 'অনুরোধ প্রত্যাখ্যান করুন')
        }
      >
        {pendingConfirm?.kind === 'glAction' &&
        (pendingConfirm.action === 'cancel' || pendingConfirm.action === 'reject') ? (
          <Field
            label={
              pendingConfirm.action === 'cancel'
                ? L('Cancellation reason', 'বাতিলের কারণ')
                : L('Rejection reason', 'প্রত্যাখ্যানের কারণ')
            }
            required
          >
            <input
              type="text"
              className={INPUT_CLASS}
              value={glActionReason}
              onChange={(event) => setGlActionReason(event.target.value)}
              placeholder={L('Minimum 3 characters…', 'কমপক্ষে ৩ অক্ষর…')}
              maxLength={500}
              autoFocus
            />
          </Field>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
