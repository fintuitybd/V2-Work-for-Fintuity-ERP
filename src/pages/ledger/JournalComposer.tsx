import { useEffect, useMemo, useState } from 'react';
import { useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste, suggestCodingFromDescription } from '../../core/automation/entryAutomation';
import { localized } from '../../core/i18n';
import { ledgerApi, type JournalDetail, type JournalInput } from '../../ledger/api';
import { usePreferences } from '../../preferences/AppPreferences';
import type { FiscalPeriod, SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { JournalComposerToolbar } from './JournalComposerToolbar';
import { JournalEntryDetails } from './JournalEntryDetails';
import { JournalEntryGrid } from './JournalEntryGrid';
import { JournalPostingActions } from './JournalPostingActions';
import { newIdempotencyKey, parseBdt, poishaToBdtString } from './ledgerUi';

import { asOptional, blankLine, defaultDate, fromJournal, type EditorLine } from './journalEditorFields';

export function JournalComposer({
  companyId,
  accounts,
  periods,
  branches,
  centers = [],
  initial,
  canPost,
  onSaved,
  onCancel,
}: {
  companyId: string;
  accounts: SetupAccount[];
  periods: FiscalPeriod[];
  centers?: Array<{ id: string; code: string; name: string }>;
  branches: Array<{ id: string; code: string; nameEn: string }>;
  initial: JournalDetail | null;
  canPost: boolean;
  onSaved: (journal: JournalDetail, message: string) => void;
  onCancel: () => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const activeAccounts = accounts.filter((account) => account.isActive);
  const [date, setDate] = useState(initial?.documentDate ?? defaultDate(periods));
  const [branchId, setBranchId] = useState(initial?.branchId ?? '');
  const [narration, setNarration] = useState(initial?.narrationEn ?? '');
  const [attachmentReference, setAttachmentReference] = useState(initial?.attachmentReference ?? '');
  const [lines, setLines] = useState<EditorLine[]>(() => initial
    ? fromJournal(initial).map((line, index) => ({
        ...line,
        costCenter: centers.find((center) => center.id === initial.lines[index]?.costCenterId)?.code ?? line.costCenter,
      }))
    : [blankLine(), blankLine()]);
  const [busy, setBusy] = useState<'SAVE' | 'SUBMIT' | 'POST' | null>(null);
  const [pendingAction, setPendingAction] = useState<'SUBMIT' | 'POST' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [postKey] = useState(() => newIdempotencyKey());
  const [showAnalysisCols, setShowAnalysisCols] = useState(() =>
    Boolean(initial?.lines.some((l) => l.partyReference || l.partyName || l.projectCode)),
  );

  const totals = useMemo(() => {
    let debit = 0n;
    let credit = 0n;
    let invalid = false;
    for (const line of lines) {
      const parsedDebit = parseBdt(line.debit);
      const parsedCredit = parseBdt(line.credit);
      if (parsedDebit === null || parsedCredit === null) {
        invalid = true;
        continue;
      }
      if (parsedDebit > 0n && parsedCredit > 0n) invalid = true;
      debit += parsedDebit;
      credit += parsedCredit;
    }
    return {
      debit,
      credit,
      difference: debit - credit,
      balanced: debit === credit && debit > 0n && !invalid,
      invalid,
    };
  }, [lines]);

  const setLine = <K extends keyof EditorLine>(key: string, field: K, value: EditorLine[K]): void => {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        if (field === 'debit') {
          const val = String(value);
          const clean = val.includes('৳') || val.includes(',') ? normalizeNumericPaste(val) : val;
          return { ...line, debit: clean, ...(clean.trim() && Number(clean) > 0 ? { credit: '' } : {}) };
        }
        if (field === 'credit') {
          const val = String(value);
          const clean = val.includes('৳') || val.includes(',') ? normalizeNumericPaste(val) : val;
          return { ...line, credit: clean, ...(clean.trim() && Number(clean) > 0 ? { debit: '' } : {}) };
        }
        return { ...line, [field]: value };
      }),
    );
  };

  const addLine = (count = 1): void =>
    setLines((current) => [
      ...current,
      ...Array.from({ length: Math.min(count, Math.max(0, 2000 - current.length)) }, () => blankLine()),
    ]);
  const removeLine = (key: string): void => {
    setLines((current) => (current.length <= 2 ? current : current.filter((line) => line.key !== key)));
  };

  const narrationSuggestion = useMemo(
    () => suggestCodingFromDescription(narration, activeAccounts, 'JOURNAL'),
    [activeAccounts, narration],
  );

  const handlePasteJournalRows = (matrix: string[][], startRowIdx: number, startColKey: string) => {
    const baseCols = showAnalysisCols
      ? ['account', 'memo', 'costCenter', 'partyName', 'projectCode', 'debit', 'credit']
      : ['account', 'memo', 'costCenter', 'debit', 'credit'];
    const startCol = Math.max(0, baseCols.indexOf(startColKey));

    setLines((current) => {
      const next = [...current];
      matrix.forEach((cells, rIdx) => {
        const rowIdx = startRowIdx + rIdx;
        while (next.length <= rowIdx && next.length < 2000) {
          next.push(blankLine());
        }
        const target = next[rowIdx];
        if (!target) return;
        const copy = { ...target };

        cells.forEach((rawCell, cIdx) => {
          const col = baseCols[startCol + cIdx];
          const val = rawCell.trim();
          if (!col || !val) return;
          if (col === 'account') {
            const codeMatch = val
              .split(/[\s—-]+/)[0]
              ?.trim()
              .toLowerCase();
            const matched =
              activeAccounts.find(
                (a) => a.code.toLowerCase() === codeMatch || a.code.toLowerCase() === val.toLowerCase(),
              ) ?? activeAccounts.find((a) => a.nameEn.toLowerCase().includes(val.toLowerCase()));
            if (matched) copy.accountId = matched.id;
          } else if (col === 'memo') {
            copy.memo = val;
          } else if (col === 'costCenter') {
            copy.costCenter = val;
          } else if (col === 'partyName') {
            copy.partyName = val;
          } else if (col === 'projectCode') {
            copy.projectCode = val;
          } else if (col === 'debit') {
            const num = normalizeNumericPaste(val);
            if (num) {
              copy.debit = num;
              if (Number(num) > 0) copy.credit = '';
            }
          } else if (col === 'credit') {
            const num = normalizeNumericPaste(val);
            if (num) {
              copy.credit = num;
              if (Number(num) > 0) copy.debit = '';
            }
          }
        });
        next[rowIdx] = copy;
      });
      return next;
    });
  };

  const {
    containerRef: sheetContainerRef,
    handleCellKeyDown,
    handleCellPaste,
  } = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: lines.length < 2000 ? () => addLine(1) : undefined,
    onPasteRows: handlePasteJournalRows,
    onFillDownCell: (rowIdx, colKey) => {
      if (rowIdx <= 0) return;
      const above = lines[rowIdx - 1];
      const current = lines[rowIdx];
      if (!above || !current) return;
      if (colKey === 'memo') setLine(current.key, 'memo', above.memo);
      if (colKey === 'costCenter') setLine(current.key, 'costCenter', above.costCenter);
      if (colKey === 'partyName') setLine(current.key, 'partyName', above.partyName);
      if (colKey === 'projectCode') setLine(current.key, 'projectCode', above.projectCode);
      if (colKey === 'account') setLine(current.key, 'accountId', above.accountId);
    },
  });

  const autoBalanceLastLine = (): void => {
    setLines((current) => {
      if (current.length < 2) return current;
      const lastIdx = current.length - 1;
      let otherDebit = 0n;
      let otherCredit = 0n;
      for (let i = 0; i < lastIdx; i++) {
        otherDebit += parseBdt(current[i]!.debit) ?? 0n;
        otherCredit += parseBdt(current[i]!.credit) ?? 0n;
      }
      const diff = otherDebit - otherCredit;
      if (diff === 0n) return current;
      const next = [...current];
      const target = { ...next[lastIdx]! };
      if (diff > 0n) {
        target.debit = '';
        target.credit = poishaToBdtString(diff);
      } else {
        target.debit = poishaToBdtString(-diff);
        target.credit = '';
      }
      next[lastIdx] = target;
      return next;
    });
  };

  useEffect(() => {
    const handleGlobalKeyDown = (event: KeyboardEvent): void => {
      if (event.altKey && (event.key === 'b' || event.key === 'B')) {
        event.preventDefault();
        autoBalanceLastLine();
      } else if (event.altKey && event.key === 'Enter') {
        event.preventDefault();
        setLines((current) => (current.length < 2000 ? [...current, blankLine()] : current));
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const payload = (): JournalInput => ({
    date,
    branchId: branchId || null,
    narration: narration.trim(),
    attachmentReference: asOptional(attachmentReference),
    lines: lines.map((line) => ({
      accountId: line.accountId,
      debit: line.debit.trim() || '0',
      credit: line.credit.trim() || '0',
      partyReference: asOptional(line.partyReference),
      partyName: asOptional(line.partyName),
      costCenter: asOptional(line.costCenter),
      costCenterId: centers.find((center) => center.code === line.costCenter.trim())?.id ?? null,
      projectCode: asOptional(line.projectCode),
      memo: asOptional(line.memo),
    })),
  });

  const validateBeforeSend = (requireBalance: boolean): boolean => {
    setError(null);
    setDetails(undefined);
    setNotice(null);
    if (!narration.trim()) {
      setError(L('Enter a narration for the journal.', 'জার্নালের জন্য বিবরণ লিখুন।'));
      return false;
    }
    if (!date) {
      setError(L('Choose a journal date.', 'জার্নালের তারিখ নির্বাচন করুন।'));
      return false;
    }
    if (lines.length < 2) {
      setError(L('A journal needs at least two lines.', 'জার্নালে অন্তত দুইটি লাইন প্রয়োজন।'));
      return false;
    }
    if (
      lines.some(
        (line) =>
          !line.accountId || (!line.debit.trim() && !line.credit.trim()) || (line.debit.trim() && line.credit.trim()),
      )
    ) {
      setError(
        L(
          'Every line needs one account and exactly one positive debit or credit.',
          'প্রতিটি লাইনে একটি হিসাব এবং শুধুমাত্র একটি ডেবিট বা ক্রেডিট থাকতে হবে।',
        ),
      );
      return false;
    }
    if (totals.invalid) {
      setError(
        L(
          'Amounts must be non-negative BDT with up to two decimals.',
          'অঙ্কগুলি অ-ঋণাত্মক টাকা হতে হবে এবং সর্বোচ্চ দুই দশমিক স্থান থাকতে পারে।',
        ),
      );
      return false;
    }
    if (requireBalance && !totals.balanced) {
      setError(
        L(
          'Debit and credit totals must match before submitting or posting.',
          'জমা বা পোস্ট করার আগে ডেবিট ও ক্রেডিট মোট সমান হতে হবে।',
        ),
      );
      return false;
    }
    return true;
  };

  const save = async (): Promise<JournalDetail> => {
    const input = payload();
    return initial
      ? (await ledgerApi.updateJournal(companyId, initial.id, input)).journal
      : (await ledgerApi.createJournal(companyId, input)).journal;
  };

  const executeAction = async (action: 'SAVE' | 'SUBMIT' | 'POST'): Promise<void> => {
    setBusy(action);
    try {
      const saved = await save();
      if (action === 'SAVE') {
        onSaved(saved, L('Journal draft saved with updated totals.', 'হালনাগাদ মোটসহ জার্নাল খসড়া সংরক্ষিত হয়েছে।'));
        return;
      }
      if (action === 'SUBMIT') {
        const submitted = await ledgerApi.submitJournal(companyId, saved.id);
        onSaved(
          submitted.journal,
          L(
            'Journal submitted. A different controller can approve it if approval is required.',
            'জার্নাল জমা হয়েছে। অনুমোদন প্রয়োজন হলে একজন ভিন্ন কন্ট্রোলার এটি অনুমোদন করতে পারেন।',
          ),
        );
        return;
      }
      const posted = await ledgerApi.postJournal(companyId, saved.id, postKey);
      onSaved(
        posted.journal,
        posted.replayed
          ? L(
              'This journal was already posted; the original result was returned.',
              'এই জার্নাল ইতিমধ্যে পোস্ট হয়েছে; মূল ফলাফল ফেরত দেওয়া হয়েছে।',
            )
          : L(
              `Journal ${posted.journal.journalNumber ?? ''} posted.`,
              `জার্নাল ${posted.journal.journalNumber ?? ''} পোস্ট হয়েছে।`,
            ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setBusy(null);
    }
  };

  const run = async (action: 'SAVE' | 'SUBMIT' | 'POST'): Promise<void> => {
    if (!canPost) return;
    if (!validateBeforeSend(action !== 'SAVE')) return;
    if (action === 'SUBMIT' || action === 'POST') {
      setPendingAction(action);
      return;
    }
    await executeAction('SAVE');
  };

  return (
    <section className="ql-apple-card p-4 sm:p-6">
      <JournalEntryDetails
        L={L}
        attachmentReference={attachmentReference}
        branchId={branchId}
        branches={branches}
        busy={busy}
        date={date}
        initial={initial}
        lines={lines}
        locale={locale}
        narration={narration}
        narrationSuggestion={narrationSuggestion}
        setAttachmentReference={setAttachmentReference}
        setBranchId={setBranchId}
        setDate={setDate}
        setLine={setLine}
        setNarration={setNarration}
        totals={totals}
      />

      {!canPost ? (
        <div className="mt-4">
          <Notice
            message={L(
              'Your role can read the ledger but cannot create or post journals.',
              'আপনার ভূমিকা লেজার পড়তে পারে কিন্তু জার্নাল তৈরি বা পোস্ট করতে পারে না।',
            )}
            tone="warning"
          />
        </div>
      ) : null}

      {error ? (
        <div className="mt-4">
          <ErrorBanner message={error} details={details} />
        </div>
      ) : null}
      {notice ? (
        <div className="mt-4">
          <Notice message={notice} tone="success" />
        </div>
      ) : null}

      <datalist id="journal-cost-centers">
        {centers.map((center) => <option key={center.id} value={center.code}>{center.name}</option>)}
      </datalist>
      <JournalEntryGrid
        L={L}
        activeAccounts={activeAccounts}
        addLine={addLine}
        autoBalanceLastLine={autoBalanceLastLine}
        busy={busy}
        handleCellKeyDown={handleCellKeyDown}
        handleCellPaste={handleCellPaste}
        lines={lines}
        locale={locale}
        removeLine={removeLine}
        setLine={setLine}
        setShowAnalysisCols={setShowAnalysisCols}
        sheetContainerRef={sheetContainerRef}
        showAnalysisCols={showAnalysisCols}
        totals={totals}
      />

      <JournalPostingActions
        L={L}
        busy={busy}
        executeAction={executeAction}
        locale={locale}
        pendingAction={pendingAction}
        setPendingAction={setPendingAction}
        totals={totals}
      />

      <JournalComposerToolbar L={L} busy={busy} canPost={canPost} onCancel={onCancel} run={run} />
    </section>
  );
}

export default JournalComposer;
