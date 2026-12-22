import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { bankingApi, type BankStatementLine, type MatchCandidate } from '../../banking/api';
import type { Party } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import type { BankAccount, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, poishaToBdtString } from '../setup/setupUi';
import { formatDate, newKey, statusChip } from './bankingUi';

const PAGE_SIZE = 20;
const EMPTY_LINES: BankStatementLine[] = [];
type QueueView = 'pending' | 'all' | 'reconciled';
type ActionMode = 'match' | 'create' | 'transfer';
type LinePage = Awaited<ReturnType<typeof bankingApi.lines>>;

const MODE_LABELS = [
  ['match', 'Match', 'মেলান'],
  ['create', 'Create', 'তৈরি করুন'],
  ['transfer', 'Transfer', 'স্থানান্তর'],
] as const;

interface Draft {
  mode: ActionMode;
  candidateId: string;
  accountId: string;
  partyId: string;
  reason: string;
  transferBankId: string;
  reference: string;
}
const DEFAULT_DRAFT: Draft = {
  mode: 'match',
  candidateId: '',
  accountId: '',
  partyId: '',
  reason: '',
  transferBankId: '',
  reference: '',
};

type QueueOperation =
  | { kind: 'match'; line: BankStatementLine; candidate: MatchCandidate; remaining: bigint; allocation: bigint }
  | { kind: 'create'; line: BankStatementLine; input: Parameters<typeof bankingApi.createGl>[2]; key: string }
  | { kind: 'transfer'; line: BankStatementLine; input: Parameters<typeof bankingApi.createTransfer>[1] };

function isPending(line: BankStatementLine) {
  return line.status === 'UNMATCHED' || line.status === 'PARTIALLY_MATCHED';
}

function lineAmount(line: Pick<BankStatementLine, 'debitPoisha' | 'creditPoisha'>) {
  return BigInt(line.debitPoisha) + BigInt(line.creditPoisha);
}

export function reconcileMatchType(
  line: Pick<BankStatementLine, 'status' | 'debitPoisha' | 'creditPoisha'>,
  candidate: Pick<MatchCandidate, 'usesOtherStatementLines' | 'suggestedType'>,
  remaining: bigint,
  allocation: bigint,
) {
  if (candidate.usesOtherStatementLines) return 'SPLIT';
  if (line.status === 'PARTIALLY_MATCHED' || remaining < lineAmount(line) || allocation < remaining) return 'PARTIAL';
  return candidate.suggestedType === 'EXACT' ? 'EXACT' : 'MANUAL';
}

export function optimisticReconcilePage(page: LinePage, view: QueueView, lineId: string, full: boolean): LinePage {
  if (!page.entries.some((line) => line.id === lineId)) return page;
  if (view === 'pending' && full) {
    return { ...page, total: page.total - 1, entries: page.entries.filter((line) => line.id !== lineId) };
  }
  return {
    ...page,
    entries: page.entries.map((line) =>
      line.id === lineId ? { ...line, status: full ? 'MATCHED' : 'PARTIALLY_MATCHED' } : line,
    ),
  };
}

export function XeroReconcileFeedPanel({
  companyId,
  bank,
  banks,
  accounts,
  parties,
  canPost,
  canView,
}: {
  companyId: string;
  bank: BankAccount;
  banks: BankAccount[];
  accounts: SetupAccount[];
  parties: Party[];
  canPost: boolean;
  canView: boolean;
}) {
  const { locale, money } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const formatError = (error: unknown) =>
    L(apiErrorMessage(error, locale), 'ব্যাংকিং অনুরোধটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।');
  const client = useQueryClient();
  const companyKey = queryKeys.banking.all(companyId);
  const linesKey = [...companyKey, 'queue', bank.id];
  const [selection, setSelection] = useState<{ view: QueueView; offset: number }>({ view: 'pending', offset: 0 });
  const queryKey = [...linesKey, selection.view, selection.offset];
  const [activeId, setActiveId] = useState('');
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [notice, setNotice] = useState('');
  const root = useRef<HTMLElement>(null);
  const queue = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const replay = useRef(new Map<string, { fingerprint: string; key: string }>());
  const focusActionForLine = useRef('');

  const lines = useQuery({
    queryKey,
    queryFn: () =>
      bankingApi.lines(companyId, bank.id, {
        view: selection.view === 'all' ? undefined : selection.view,
        offset: selection.offset,
        limit: PAGE_SIZE,
      }),
    enabled: canView,
  });
  const entries = lines.data?.entries ?? EMPTY_LINES;
  const active = entries.find((line) => line.id === activeId) ?? entries[0];
  const draft = active ? (drafts[active.id] ?? DEFAULT_DRAFT) : DEFAULT_DRAFT;
  const candidates = useQuery({
    queryKey: [...companyKey, 'candidates', active?.id],
    queryFn: () => bankingApi.candidates(companyId, active!.id, { windowDays: 7, limit: 6 }),
    enabled: Boolean(canView && active && isPending(active)),
  });
  const choices = candidates.data?.candidates ?? [];
  const top = choices[0];
  const candidate = draft.candidateId ? choices.find((entry) => entry.journalLineId === draft.candidateId) : top;
  const remaining = candidates.data ? BigInt(candidates.data.remainingPoisha) : 0n;
  const writable = canPost && bank.status === 'ACTIVE';
  const canTransferLine =
    active?.status === 'UNMATCHED' && candidates.data?.line.status === 'UNMATCHED' && remaining === lineAmount(active);

  useEffect(() => {
    if (!active || focusActionForLine.current !== active.id || candidates.isPending) return;
    focusActionForLine.current = '';
    root.current?.querySelector<HTMLSelectElement>('[data-action-input]')?.focus();
  }, [active, candidates.isPending, draft.mode]);

  const patchDraft = (lineId: string, next: Partial<Draft>) => {
    setDrafts((previous) => ({ ...previous, [lineId]: { ...(previous[lineId] ?? DEFAULT_DRAFT), ...next } }));
  };

  const mutation = useMutation({
    mutationFn: async (operation: QueueOperation) => {
      switch (operation.kind) {
        case 'create':
          return bankingApi.createGl(companyId, operation.line.id, operation.input, operation.key);
        case 'transfer':
          return bankingApi.createTransfer(companyId, operation.input, 'queue-transfer-' + operation.line.id);
        case 'match': {
          const { candidate: chosen, remaining: amountLeft, allocation, line } = operation;
          return bankingApi.match(companyId, line.id, {
            allocations: [
              {
                journalId: chosen.journalId,
                journalLineId: chosen.journalLineId,
                amount: poishaToBdtString(allocation.toString()),
              },
            ],
            matchType: reconcileMatchType(line, chosen, amountLeft, allocation),
            reason: chosen.reason.trim().length >= 3 ? chosen.reason.trim() : 'Matched in reconciliation queue',
          });
        }
      }
    },
    onMutate: async (operation) => {
      setNotice('');
      if (operation.kind !== 'match') return;
      await client.cancelQueries({ queryKey, exact: true });
      const before = client.getQueryData<LinePage>(queryKey);
      if (before) {
        const full = operation.allocation === operation.remaining;
        if (full && selection.view === 'pending') {
          const index = before.entries.findIndex((line) => line.id === operation.line.id);
          setActiveId((before.entries[index + 1] ?? before.entries[index - 1])?.id ?? '');
        }
        client.setQueryData(queryKey, optimisticReconcilePage(before, selection.view, operation.line.id, full));
      }
      return { before };
    },
    onError: (_error, operation, snapshot) => {
      if (snapshot?.before && client.getQueryState(queryKey)) client.setQueryData(queryKey, snapshot.before);
      setActiveId(operation.line.id);
    },
    onSuccess: (result, operation) => {
      if (operation.kind === 'match') {
        setNotice(L('Match saved.', 'মিল সংরক্ষিত হয়েছে।'));
      } else if (operation.kind === 'create') {
        replay.current.delete(operation.line.id);
        setNotice(
          L(
            'Draft journal created. Review it in the line workbench.',
            'খসড়া জার্নাল তৈরি হয়েছে। লাইন ওয়ার্কবেঞ্চে পর্যালোচনা করুন।',
          ),
        );
      } else if ('transfer' in result) {
        patchDraft(operation.line.id, { mode: 'match', transferBankId: '', reference: '' });
        if (result.replayed) {
          setNotice(
            L(
              `Transfer ${result.transfer.transferNumber} already exists for this line. Review it in Transfers.`,
              `এই লাইনের জন্য ${result.transfer.transferNumber} স্থানান্তর আগে তৈরি হয়েছে। স্থানান্তর তালিকায় দেখুন।`,
            ),
          );
          return;
        }
        setNotice(
          L(
            'Transfer posted. Select its journal to match the line.',
            'স্থানান্তর পোস্ট হয়েছে। লাইন মেলাতে জার্নালটি নির্বাচন করুন।',
          ),
        );
      }
    },
    onSettled: async () => {
      try {
        await Promise.all([
          client.invalidateQueries({ queryKey: linesKey }),
          client.invalidateQueries({ queryKey: [...companyKey, 'candidates'] }),
          client.invalidateQueries({ queryKey: queryKeys.dashboard.commandCenter(companyId) }),
        ]);
      } finally {
        submitting.current = false;
      }
    },
  });

  function submit(line: BankStatementLine, mode: ActionMode, chosen = candidate) {
    const checked = candidates.data?.line;
    if (
      !writable ||
      submitting.current ||
      !isPending(line) ||
      checked?.id !== line.id ||
      !isPending(checked) ||
      candidates.isFetching ||
      candidates.isError ||
      remaining <= 0n
    )
      return;
    let operation: QueueOperation;
    if (mode === 'match') {
      if (!chosen) return;
      const available = BigInt(chosen.availablePoisha);
      const allocation = available < remaining ? available : remaining;
      if (allocation <= 0n) return;
      operation = { kind: mode, line: checked, candidate: chosen, remaining, allocation };
    } else {
      const amount = poishaToBdtString(remaining.toString());
      if (mode === 'create') {
        if (!draft.accountId || draft.reason.trim().length < 3) return;
        const input = {
          amount,
          primaryAccountId: draft.accountId,
          partyId: draft.partyId || null,
          reason: draft.reason.trim(),
        };
        const fingerprint = JSON.stringify(input);
        const previous = replay.current.get(line.id);
        const key = previous?.fingerprint === fingerprint ? previous.key : newKey('queue-create');
        replay.current.set(line.id, { fingerprint, key });
        operation = {
          kind: mode,
          line,
          key,
          input,
        };
      } else {
        if (!draft.transferBankId || !canTransferLine) return;
        const incoming = BigInt(line.debitPoisha) > 0n;
        operation = {
          kind: mode,
          line,
          input: {
            amount,
            fromBankAccountId: incoming ? draft.transferBankId : bank.id,
            toBankAccountId: incoming ? bank.id : draft.transferBankId,
            transferDate: line.valueDate.slice(0, 10),
            reference: draft.reference.trim() || line.reference || 'BANK-' + line.id,
            narration: line.description.slice(0, 200),
          },
        };
      }
    }
    submitting.current = true;
    if (mode === 'match') queue.current?.focus({ preventScroll: true });
    mutation.mutate(operation);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (
      !active ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.repeat ||
      submitting.current ||
      event.nativeEvent.isComposing
    )
      return;
    if (
      !(event.target instanceof HTMLElement) ||
      event.target.closest('input, select, textarea, [contenteditable], [role=combobox]')
    )
      return;
    const focusedLineId = event.target.dataset.bankQueueLine;
    if (focusedLineId && focusedLineId !== active.id) return;
    const key = event.key.toLowerCase();
    if (key === 'j' || key === 'k') {
      const current = entries.indexOf(active);
      const next = Math.max(0, Math.min(entries.length - 1, current + (key === 'j' ? 1 : -1)));
      setActiveId(entries[next]!.id);
      root.current?.querySelectorAll<HTMLButtonElement>('[data-bank-queue-line]')[next]?.focus();
      event.preventDefault();
    } else if (writable && isPending(active) && (key === 'c' || key === 't')) {
      const input = root.current?.querySelector<HTMLSelectElement>('[data-action-input]');
      if (input && draft.mode === (key === 'c' ? 'create' : 'transfer')) input.focus();
      else focusActionForLine.current = active.id;
      patchDraft(active.id, { mode: key === 'c' ? 'create' : 'transfer' });
      event.preventDefault();
    } else if (
      key === 'enter' &&
      draft.mode === 'match' &&
      (event.target === queue.current || focusedLineId === active.id)
    ) {
      if (writable && top) {
        event.preventDefault();
        submit(active, 'match', top);
      }
    }
  }

  if (!canView)
    return (
      <p className="text-sm text-ql-ink-muted">
        {L('Your role cannot view bank statement lines.', 'আপনার ভূমিকায় ব্যাংক বিবরণীর লাইন দেখা যাবে না।')}
      </p>
    );
  const selectView = (view: QueueView) => {
    focusActionForLine.current = '';
    setSelection({ view, offset: 0 });
    setActiveId('');
    mutation.reset();
    setNotice('');
  };
  const page = (offset: number) => {
    focusActionForLine.current = '';
    setSelection({ view: selection.view, offset });
    setActiveId('');
    mutation.reset();
    setNotice('');
  };
  const pending = Boolean(active && isPending(active));
  const busy = mutation.isPending;
  const ready = pending && writable && !busy && !candidates.isFetching && !candidates.isError && remaining > 0n;
  const modeReady =
    draft.mode === 'match'
      ? Boolean(candidate)
      : draft.mode === 'create'
        ? Boolean(draft.accountId && draft.reason.trim().length >= 3)
        : Boolean(draft.transferBankId) && canTransferLine;
  const selectLine = (lineId: string) => {
    if (lineId === active?.id) return;
    focusActionForLine.current = '';
    setActiveId(lineId);
    mutation.reset();
    setNotice('');
  };
  const refresh = () => {
    void lines.refetch();
    if (active && isPending(active)) void candidates.refetch();
  };

  return (
    <section
      ref={root}
      onKeyDown={onKeyDown}
      aria-label={L('Reconciliation queue', 'মিলকরণ তালিকা')}
      className="ql-card min-w-0 space-y-3 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-ql-ink">{L('Reconciliation queue', 'মিলকরণ তালিকা')}</h2>
          <p className="text-xs text-ql-ink-muted">
            {writable
              ? L(
                  'J / K Move · Enter Match top suggestion · C Create · T Transfer',
                  'J / K সরান · Enter প্রথম প্রস্তাব মেলান · C তৈরি · T স্থানান্তর',
                )
              : L('J / K Move', 'J / K সরান')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="ql-btn ql-btn-secondary ql-btn-sm"
            disabled={busy || lines.isFetching}
            onClick={refresh}
          >
            {L('Refresh queue', 'তালিকা হালনাগাদ করুন')}
          </button>
          <div role="group" aria-label={L('Statement filter', 'বিবরণী ফিল্টার')} className="ql-seg flex-wrap">
            {(
              [
                ['pending', 'To reconcile', 'মিলকরণ বাকি'],
                ['all', 'All', 'সব'],
                ['reconciled', 'Reconciled', 'মিল হয়েছে'],
              ] as const
            ).map(([view, en, bn]) => (
              <button
                type="button"
                key={view}
                className="ql-seg-item"
                aria-pressed={selection.view === view}
                data-active={selection.view === view}
                disabled={busy}
                onClick={() => selectView(view)}
              >
                {L(en, bn)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {mutation.isError && <ErrorBanner message={formatError(mutation.error)} locale={locale} />}
      {notice && (
        <p role="status" className="text-sm text-ql-ink">
          {notice}
        </p>
      )}
      {lines.isError ? (
        <div className="space-y-2">
          <ErrorBanner message={formatError(lines.error)} locale={locale} />
          <button type="button" className="ql-btn ql-btn-secondary" onClick={() => void lines.refetch()}>
            {L('Retry', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div
            ref={queue}
            tabIndex={0}
            role="group"
            aria-label={L('Statement lines', 'বিবরণীর লাইন')}
            className="min-w-0 space-y-2 rounded-ql-control"
          >
            {lines.isPending ? (
              <div className="space-y-2" aria-busy="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="ql-skeleton h-12 rounded-ql-control" />
                ))}
              </div>
            ) : entries.length ? (
              <ul className="max-h-[34rem] overflow-auto rounded-ql-control border border-ql-border divide-y divide-ql-border">
                {entries.map((line) => (
                  <li key={line.id} className="min-w-0">
                    <button
                      type="button"
                      data-bank-queue-line={line.id}
                      aria-pressed={line.id === active?.id}
                      aria-keyshortcuts="J K Enter C T"
                      disabled={busy}
                      onFocus={() => selectLine(line.id)}
                      onClick={() => selectLine(line.id)}
                      className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-start hover:bg-ql-surface-muted aria-[pressed=true]:bg-ql-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus"
                    >
                      <span className="min-w-0 max-w-full break-words text-[13px] font-medium">{line.description}</span>
                      <span className="ql-num ql-money text-[13px] font-semibold">
                        {BigInt(line.debitPoisha) > 0n ? '+' : '−'}
                        {money(lineAmount(line))}
                      </span>
                      <span className="ql-num text-xs text-ql-ink-muted">
                        {formatDate(line.valueDate)}
                        {line.reference ? ' · ' + line.reference : ''}
                      </span>
                      {statusChip(line.status, locale)}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-ql-control border border-ql-border p-3 text-sm text-ql-ink-muted">
                {L(
                  'No statement lines in this view. Import a statement or choose another filter.',
                  'এই দৃশ্যে কোনো লাইন নেই। বিবরণী আমদানি করুন অথবা অন্য ফিল্টার বাছুন।',
                )}
              </p>
            )}
            {lines.data && (selection.offset > 0 || lines.data.total > PAGE_SIZE) && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                  onClick={() => page(selection.offset - PAGE_SIZE)}
                  disabled={selection.offset === 0 || busy}
                >
                  {L('Previous', 'আগের পৃষ্ঠা')}
                </button>
                <button
                  type="button"
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                  onClick={() => page(selection.offset + PAGE_SIZE)}
                  disabled={selection.offset + PAGE_SIZE >= lines.data.total || busy}
                >
                  {L('Next', 'পরের পৃষ্ঠা')}
                </button>
              </div>
            )}
          </div>
          {active && (
            <div className="min-w-0 space-y-3 rounded-ql-control border border-ql-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="min-w-0 break-words text-sm font-semibold">{active.description}</h3>
                <Link
                  to={'/app/banking/reconcile/' + bank.id + '/' + active.id}
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                >
                  {L('Line workbench', 'লাইন ওয়ার্কবেঞ্চ')}
                </Link>
              </div>
              {pending && (
                <div role="group" aria-label={L('Line action', 'লাইনের কাজ')} className="ql-seg flex-wrap">
                  {MODE_LABELS.map(([mode, en, bn]) => (
                    <button
                      type="button"
                      key={mode}
                      disabled={busy || (mode !== 'match' && !writable)}
                      aria-pressed={draft.mode === mode}
                      data-active={draft.mode === mode}
                      className="ql-seg-item"
                      onClick={() => {
                        patchDraft(active.id, { mode });
                        mutation.reset();
                      }}
                    >
                      {L(en, bn)}
                    </button>
                  ))}
                </div>
              )}
              {!pending ? (
                <p className="text-sm text-ql-ink-muted">
                  {L('Open the line workbench to review this line.', 'লাইনটি দেখতে ওয়ার্কবেঞ্চ খুলুন।')}
                </p>
              ) : candidates.isError ? (
                <div className="space-y-2">
                  <ErrorBanner message={formatError(candidates.error)} locale={locale} />
                  <button type="button" className="ql-btn ql-btn-secondary" onClick={() => void candidates.refetch()}>
                    {L('Retry suggestions', 'প্রস্তাবের জন্য আবার চেষ্টা করুন')}
                  </button>
                </div>
              ) : candidates.isPending ? (
                <div className="ql-skeleton h-20 rounded-ql-control" aria-busy="true" />
              ) : (
                <div className="space-y-3">
                  {draft.mode === 'match' ? (
                    choices.length ? (
                      <>
                        <Field label={L('Journal suggestion', 'জার্নাল প্রস্তাব')}>
                          <select
                            className={INPUT_CLASS}
                            disabled={busy}
                            value={candidate?.journalLineId ?? ''}
                            onChange={(event) => patchDraft(active.id, { candidateId: event.target.value })}
                          >
                            {!candidate && (
                              <option value="" disabled>
                                {L('Select a current suggestion', 'বর্তমান প্রস্তাব থেকে নির্বাচন করুন')}
                              </option>
                            )}
                            {choices.map((choice) => (
                              <option key={choice.journalLineId} value={choice.journalLineId}>
                                {choice.journalNumber ?? choice.journalId.slice(0, 8)} ·{' '}
                                {choice.partyName ?? choice.narration} · {money(BigInt(choice.availablePoisha))}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {candidate && (
                          <p className="ql-num text-sm text-ql-ink-muted">
                            {formatDate(candidate.postingDate)} · {money(BigInt(candidate.availablePoisha))}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-ql-ink-muted">
                        {L(
                          'No matching journal found within 7 days.',
                          '৭ দিনের মধ্যে কোনো মিলযুক্ত জার্নাল পাওয়া যায়নি।',
                        )}
                      </p>
                    )
                  ) : draft.mode === 'create' ? (
                    <>
                      <Field label={L('GL account', 'জিএল হিসাব')} required>
                        <select
                          data-action-input
                          className={INPUT_CLASS}
                          disabled={busy}
                          value={draft.accountId}
                          onChange={(event) => patchDraft(active.id, { accountId: event.target.value })}
                        >
                          <option value="">{L('Select an account', 'হিসাব নির্বাচন করুন')}</option>
                          {accounts
                            .filter(
                              (account) =>
                                account.isActive && account.id !== bank.glAccountId && account.accountType !== 'EQUITY',
                            )
                            .map((account) => (
                              <option key={account.id} value={account.id}>
                                {account.code} — {account.nameEn}
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label={L('Party', 'পক্ষ')}>
                        <select
                          className={INPUT_CLASS}
                          disabled={busy}
                          value={draft.partyId}
                          onChange={(event) => patchDraft(active.id, { partyId: event.target.value })}
                        >
                          <option value="">{L('No party', 'পক্ষ নেই')}</option>
                          {parties.map((party) => (
                            <option key={party.id} value={party.id}>
                              {L(party.nameEn, party.nameBn || party.nameEn)}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label={L('Reason', 'কারণ')} required>
                        <input
                          className={INPUT_CLASS}
                          disabled={busy}
                          value={draft.reason}
                          onChange={(event) => patchDraft(active.id, { reason: event.target.value })}
                        />
                      </Field>
                      <Link
                        to="/app/banking/accounts/fee-rules"
                        className="text-sm font-medium text-ql-accent underline"
                      >
                        {L('Bank fee rules', 'ব্যাংক ফি নিয়ম')}
                      </Link>
                    </>
                  ) : (
                    <>
                      <Field label={L('Counterparty account', 'অপর হিসাব')} required>
                        <select
                          data-action-input
                          className={INPUT_CLASS}
                          disabled={busy}
                          value={draft.transferBankId}
                          onChange={(event) => patchDraft(active.id, { transferBankId: event.target.value })}
                        >
                          <option value="">{L('Select an account', 'হিসাব নির্বাচন করুন')}</option>
                          {banks
                            .filter((target) => target.status === 'ACTIVE' && target.id !== bank.id)
                            .map((target) => (
                              <option key={target.id} value={target.id}>
                                {target.name} ({target.glAccountCode})
                              </option>
                            ))}
                        </select>
                      </Field>
                      <Field label={L('Transfer reference', 'স্থানান্তর রেফারেন্স')}>
                        <input
                          className={INPUT_CLASS}
                          disabled={busy}
                          value={draft.reference}
                          onChange={(event) => patchDraft(active.id, { reference: event.target.value })}
                        />
                      </Field>
                      {active.status === 'PARTIALLY_MATCHED' && (
                        <p className="text-sm text-ql-ink-muted">
                          {L(
                            'Use the workbench to allocate the remaining amount.',
                            'অবশিষ্ট টাকা বরাদ্দ করতে ওয়ার্কবেঞ্চ ব্যবহার করুন।',
                          )}
                        </p>
                      )}
                    </>
                  )}
                  {writable && (draft.mode !== 'match' || candidate) && (
                    <button
                      type="button"
                      className="ql-btn ql-btn-primary"
                      disabled={!ready || !modeReady}
                      onClick={() => submit(active, draft.mode)}
                    >
                      {busy
                        ? L('Saving…', 'সংরক্ষণ হচ্ছে…')
                        : draft.mode === 'match'
                          ? L('Confirm match', 'মিল নিশ্চিত করুন')
                          : draft.mode === 'create'
                            ? L('Create draft journal', 'খসড়া জার্নাল তৈরি করুন')
                            : L('Post transfer', 'স্থানান্তর পোস্ট করুন')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
