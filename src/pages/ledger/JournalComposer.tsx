import { useEffect, useMemo, useState } from 'react';
import { Columns3, Save, Scale, Send, Sparkles, UploadCloud } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { FiscalPeriod, SetupAccount } from '../../setup/api';
import { ledgerApi, type JournalDetail, type JournalInput } from '../../ledger/api';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { SheetRemoveButton, SpreadsheetGrid, useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { BalanceBeamSvg, poishaToWords } from '../../components/ui/WorkstationVisuals';
import { normalizeNumericPaste, suggestCodingFromDescription } from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { dateToday, dateWithin, newIdempotencyKey, parseBdt, poishaToBdtString } from './ledgerUi';

interface EditorLine {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  partyReference: string;
  partyName: string;
  costCenter: string;
  projectCode: string;
  memo: string;
}

function lineKey(): string {
  return `jl-${Math.random().toString(36).slice(2, 10)}`;
}

function blankLine(): EditorLine {
  return {
    key: lineKey(),
    accountId: '',
    debit: '',
    credit: '',
    partyReference: '',
    partyName: '',
    costCenter: '',
    projectCode: '',
    memo: '',
  };
}

function fromJournal(journal: JournalDetail): EditorLine[] {
  return journal.lines.map((line) => ({
    key: line.id,
    accountId: line.accountId,
    debit: line.debitBdt === '0.00' ? '' : line.debitBdt,
    credit: line.creditBdt === '0.00' ? '' : line.creditBdt,
    partyReference: line.partyReference ?? '',
    partyName: line.partyName ?? '',
    costCenter: line.costCenter ?? '',
    projectCode: line.projectCode ?? '',
    memo: line.memo ?? '',
  }));
}

function defaultDate(periods: FiscalPeriod[]): string {
  const today = dateToday();
  const current = periods.find((period) => dateWithin(period, today));
  if (current) return today;
  return periods.find((period) => period.status === 'OPEN')?.startDate ?? periods[0]?.startDate ?? today;
}

function asOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function JournalComposer({
  companyId,
  accounts,
  periods,
  branches,
  initial,
  canPost,
  onSaved,
  onCancel,
}: {
  companyId: string;
  accounts: SetupAccount[];
  periods: FiscalPeriod[];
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
  const [lines, setLines] = useState<EditorLine[]>(() =>
    initial ? fromJournal(initial) : [blankLine(), blankLine()],
  );
  const [busy, setBusy] = useState<'SAVE' | 'SUBMIT' | 'POST' | null>(null);
  const [pendingAction, setPendingAction] = useState<'SUBMIT' | 'POST' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [postKey] = useState(() => newIdempotencyKey());
  const [showAnalysisCols, setShowAnalysisCols] = useState(() =>
    Boolean(
      initial?.lines.some(
        (l) => l.partyReference || l.partyName || l.projectCode,
      ),
    ),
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
            const codeMatch = val.split(/[\s—-]+/)[0]?.trim().toLowerCase();
            const matched =
              activeAccounts.find((a) => a.code.toLowerCase() === codeMatch || a.code.toLowerCase() === val.toLowerCase()) ??
              activeAccounts.find((a) => a.nameEn.toLowerCase().includes(val.toLowerCase()));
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

  const { containerRef: sheetContainerRef, handleCellKeyDown, handleCellPaste } = useSpreadsheetNavigation({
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
          !line.accountId ||
          (!line.debit.trim() && !line.credit.trim()) ||
          (line.debit.trim() && line.credit.trim()),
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
        onSaved(
          saved,
          L(
            'Journal draft saved with updated totals.',
            'হালনাগাদ মোটসহ জার্নাল খসড়া সংরক্ষিত হয়েছে।',
          ),
        );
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
          ? L('This journal was already posted; the original result was returned.', 'এই জার্নাল ইতিমধ্যে পোস্ট হয়েছে; মূল ফলাফল ফেরত দেওয়া হয়েছে।')
          : L(`Journal ${posted.journal.journalNumber ?? ''} posted.`, `জার্নাল ${posted.journal.journalNumber ?? ''} পোস্ট হয়েছে।`),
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">
            {initial
              ? L('Edit journal draft', 'জার্নাল খসড়া সম্পাদনা')
              : L('New manual journal', 'নতুন ম্যানুয়াল জার্নাল')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Save a draft anytime while balancing your entry. Before submitting or posting, ensure the date is in an open period and total debits equal total credits.',
              'কাজ চলাকালীন যেকোনো সময় খসড়া সংরক্ষণ করুন। জমা বা পোস্ট করার আগে নিশ্চিত করুন যে তারিখটি খোলা হিসাবকালে আছে এবং মোট ডেবিট ও ক্রেডিট সমান।',
            )}
          </p>
        </div>
        <span className={`ql-badge ${totals.balanced ? 'ql-badge-success' : 'ql-badge-danger'}`} role="status">
          {totals.balanced
            ? L('Balanced', 'সুষম')
            : L('Unbalanced', 'অসুষম')}
        </span>
      </div>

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

      <div className="mt-4 space-y-2">
        <div className="ql-sheet-meta md:grid-cols-6">
          <div className="ql-sheet-meta-cell">
            <label htmlFor="jc-date" className="ql-sheet-meta-label">
              {L('Journal date', 'জার্নাল তারিখ')} *
            </label>
            <input
              id="jc-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              disabled={busy !== null}
              required
              title={L('The date must fall inside an OPEN accounting period to post.', 'পোস্ট করার জন্য তারিখটি একটি OPEN হিসাবকালের মধ্যে থাকতে হবে।')}
            />
          </div>
          <div className="ql-sheet-meta-cell">
            <label htmlFor="jc-branch" className="ql-sheet-meta-label">
              {L('Branch', 'শাখা')}
            </label>
            <select
              id="jc-branch"
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
              disabled={busy !== null}
            >
              <option value="">{L('Company-wide', 'কোম্পানি-ব্যাপী')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.code} — {branch.nameEn}</option>
              ))}
            </select>
          </div>
          <div className="ql-sheet-meta-cell md:col-span-2">
            <label htmlFor="jc-narration" className="ql-sheet-meta-label">
              {L('Narration', 'বিবরণ')} *
            </label>
            <input
              id="jc-narration"
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              maxLength={500}
              disabled={busy !== null}
              placeholder={L('e.g. Office rent for November / Courier charges / Bank fee…', 'যেমন অফিস ভাড়া / কুরিয়ার / ব্যাংক চার্জ…')}
            />
          </div>
          <div className="ql-sheet-meta-cell md:col-span-2">
            <label htmlFor="jc-ref" className="ql-sheet-meta-label">
              {L('Voucher / evidence ref', 'ভাউচার / প্রমাণ রেফারেন্স')}
            </label>
            <input
              id="jc-ref"
              value={attachmentReference}
              onChange={(event) => setAttachmentReference(event.target.value)}
              maxLength={500}
              disabled={busy !== null}
              placeholder={L('Voucher no, invoice ID, or file link', 'ভাউচার নম্বর, চালান আইডি বা নথি রেফারেন্স')}
            />
          </div>
        </div>
        {narrationSuggestion?.accountId ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                const firstEmpty = lines.find((l) => !l.accountId) ?? lines[0];
                if (firstEmpty && narrationSuggestion.accountId) {
                  setLine(firstEmpty.key, 'accountId', narrationSuggestion.accountId);
                }
              }}
              className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[12px]"
              title={locale === 'bn-BD' ? narrationSuggestion.reasonBn : narrationSuggestion.reasonEn}
            >
              <Sparkles size={13} className="text-ql-accent" aria-hidden="true" />
              {L(
                `Suggest GL ${narrationSuggestion.accountCode} (${narrationSuggestion.accountName})`,
                `প্রস্তাবিত হিসাব ${narrationSuggestion.accountCode}`,
              )}
            </button>
          </div>
        ) : null}
      </div>

      <SpreadsheetGrid
        className="mt-5"
        containerRef={sheetContainerRef}
        locale={locale}
        title={L('Journal Entry Sheet', 'জার্নাল এন্ট্রি স্প্রেডশিট')}
        subtitle={L('Type or paste lines directly from Excel', 'সরাসরি টাইপ করুন বা এক্সেল থেকে পেস্ট করুন')}
        onAddRow={busy === null && lines.length < 2000 ? () => addLine(1) : undefined}
        onAddMultipleRows={busy === null && lines.length < 1995 ? (n) => addLine(n) : undefined}
        toolbarRight={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAnalysisCols((v) => !v)}
              className={`ql-btn px-2.5 py-1.5 text-[12.5px] ${showAnalysisCols ? 'ql-btn-primary' : 'ql-btn-secondary'}`}
            >
              <Columns3 size={13} aria-hidden="true" />
              {showAnalysisCols ? L('Hide Analysis Cols', 'বিশ্লেষণ কলাম লুকান') : L('+ Party / Project Cols', '+ পক্ষ / প্রকল্প কলাম')}
            </button>
            <button
              type="button"
              onClick={autoBalanceLastLine}
              disabled={busy !== null || lines.length < 2}
              className="ql-btn ql-btn-secondary px-2.5 py-1.5 text-[12.5px]"
              title={L('Auto-fill the final line to balance Debits and Credits (Alt+B)', 'ডেবিট ও ক্রেডিট সমান করতে শেষ লাইনটি পূরণ করুন (Alt+B)')}
            >
              <Scale size={13} aria-hidden="true" />
              {L('Auto-balance (Alt+B)', 'অটো-ব্যালেন্স (Alt+B)')}
            </button>
          </div>
        }
      >
        <table className="ql-sheet min-w-[820px]">
          <caption className="sr-only">{L('Journal entry spreadsheet lines', 'জার্নাল এন্ট্রি স্প্রেডশিট সারি')}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-10 text-center">#</th>
              <th scope="col" className="min-w-[260px]">{L('Account', 'হিসাব')}</th>
              <th scope="col" className="min-w-[170px]">{L('Line Memo', 'লাইনের মেমো')}</th>
              <th scope="col" className="w-32">{L('Cost Center', 'খরচ কেন্দ্র')}</th>
              {showAnalysisCols ? (
                <>
                  <th scope="col" className="w-36">{L('Party Name', 'পক্ষের নাম')}</th>
                  <th scope="col" className="w-28">{L('Party Ref', 'পক্ষ রেফ')}</th>
                  <th scope="col" className="w-28">{L('Project', 'প্রকল্প')}</th>
                </>
              ) : null}
              <th scope="col" className="ql-sheet-num w-36">{L('Debit (BDT)', 'ডেবিট (টাকা)')}</th>
              <th scope="col" className="ql-sheet-num w-36">{L('Credit (BDT)', 'ক্রেডিট (টাকা)')}</th>
              <th scope="col" className="w-12 text-center">
                <span className="sr-only">{L('Remove', 'সরান')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={line.key}>
                <td className="ql-sheet-rownum">{index + 1}</td>
                <td>
                  <AccountCombobox
                    compact
                    accounts={activeAccounts}
                    value={line.accountId}
                    onChange={(accountId) => setLine(line.key, 'accountId', accountId)}
                    placeholder={L('Code or account name…', 'কোড বা হিসাবের নাম…')}
                    disabled={busy !== null}
                    ariaLabel={`${L('Account', 'হিসাব')} ${index + 1}`}
                    data-sheet-row={index}
                    data-sheet-col="account"
                    onGridKeyDown={(e) => handleCellKeyDown(index, 'account', e)}
                  />
                </td>
                <td>
                  <input
                    value={line.memo}
                    onChange={(e) => setLine(line.key, 'memo', e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(index, 'memo', e)}
                    onPaste={(e) => handleCellPaste(index, 'memo', e)}
                    className="ql-sheet-input"
                    maxLength={500}
                    disabled={busy !== null}
                    placeholder={L('Line detail…', 'বিবরণ…')}
                    data-sheet-row={index}
                    data-sheet-col="memo"
                    aria-label={`${L('Memo', 'মেমো')} ${index + 1}`}
                  />
                </td>
                <td>
                  <input
                    value={line.costCenter}
                    onChange={(e) => setLine(line.key, 'costCenter', e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(index, 'costCenter', e)}
                    onPaste={(e) => handleCellPaste(index, 'costCenter', e)}
                    className="ql-sheet-input"
                    maxLength={120}
                    disabled={busy !== null}
                    placeholder="CC-HQ"
                    data-sheet-row={index}
                    data-sheet-col="costCenter"
                    data-testid={`journal-line-cost-center-${index}`}
                    aria-label={`${L('Cost Center', 'খরচ কেন্দ্র')} ${index + 1}`}
                  />
                </td>
                {showAnalysisCols ? (
                  <>
                    <td>
                      <input
                        value={line.partyName}
                        onChange={(e) => setLine(line.key, 'partyName', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'partyName', e)}
                        onPaste={(e) => handleCellPaste(index, 'partyName', e)}
                        className="ql-sheet-input"
                        maxLength={200}
                        disabled={busy !== null}
                        placeholder={L('Party…', 'পক্ষ…')}
                        data-sheet-row={index}
                        data-sheet-col="partyName"
                      />
                    </td>
                    <td>
                      <input
                        value={line.partyReference}
                        onChange={(e) => setLine(line.key, 'partyReference', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'partyReference', e)}
                        className="ql-sheet-input"
                        maxLength={200}
                        disabled={busy !== null}
                        placeholder={L('Ref…', 'রেফ…')}
                        data-sheet-row={index}
                        data-sheet-col="partyReference"
                      />
                    </td>
                    <td>
                      <input
                        value={line.projectCode}
                        onChange={(e) => setLine(line.key, 'projectCode', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'projectCode', e)}
                        onPaste={(e) => handleCellPaste(index, 'projectCode', e)}
                        className="ql-sheet-input"
                        maxLength={120}
                        disabled={busy !== null}
                        placeholder="PRJ"
                        data-sheet-row={index}
                        data-sheet-col="projectCode"
                      />
                    </td>
                  </>
                ) : null}
                <td>
                  <input
                    inputMode="decimal"
                    data-sheet-row={index}
                    data-sheet-col="debit"
                    data-grid-cell={`debit-${index}`}
                    value={line.debit}
                    onChange={(e) => setLine(line.key, 'debit', e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(index, 'debit', e)}
                    onPaste={(e) => handleCellPaste(index, 'debit', e)}
                    className="ql-sheet-input ql-num text-right font-semibold"
                    placeholder="0.00"
                    disabled={busy !== null}
                    autoComplete="off"
                    aria-label={`${L('Debit', 'ডেবিট')} ${index + 1}`}
                  />
                </td>
                <td>
                  <input
                    inputMode="decimal"
                    data-sheet-row={index}
                    data-sheet-col="credit"
                    data-grid-cell={`credit-${index}`}
                    value={line.credit}
                    onChange={(e) => setLine(line.key, 'credit', e.target.value)}
                    onKeyDown={(e) => handleCellKeyDown(index, 'credit', e)}
                    onPaste={(e) => handleCellPaste(index, 'credit', e)}
                    className="ql-sheet-input ql-num text-right font-semibold"
                    placeholder="0.00"
                    disabled={busy !== null}
                    autoComplete="off"
                    aria-label={`${L('Credit', 'ক্রেডিট')} ${index + 1}`}
                  />
                </td>
                <td className="ql-sheet-no-ring text-center">
                  <SheetRemoveButton
                    onClick={() => removeLine(line.key)}
                    disabled={lines.length <= 2 || busy !== null}
                    label={`${L('Remove line', 'লাইন সরান')} ${index + 1}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={showAnalysisCols ? 7 : 4} className="text-right text-ql-ink-muted">
                {L('Totals', 'মোট')}
              </td>
              <td className="text-right">{poishaToBdtString(totals.debit)}</td>
              <td className="text-right">{poishaToBdtString(totals.credit)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </SpreadsheetGrid>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-3 rounded-xl border border-ql-border bg-ql-surface-muted p-4 text-[13px]">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div>
              <dt className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}>{L('Debit total', 'ডেবিট মোট')}</dt>
              <dd className="mt-1 ql-num text-[16px] font-semibold text-ql-ink">{poishaToBdtString(totals.debit)}</dd>
            </div>
            <div>
              <dt className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}>{L('Credit total', 'ক্রেডিট মোট')}</dt>
              <dd className="mt-1 ql-num text-[16px] font-semibold text-ql-ink">{poishaToBdtString(totals.credit)}</dd>
            </div>
            <div>
              <dt className={`text-[12px] font-semibold text-ql-ink-subtle ${locale === 'bn-BD' ? '' : 'uppercase tracking-[0.05em]'}`}>{L('Difference', 'পার্থক্য')}</dt>
              <dd className={`mt-1 ql-num text-[16px] font-semibold ${totals.difference === 0n ? 'text-ql-success' : 'text-ql-danger'}`}>
                {poishaToBdtString(totals.difference)}
              </dd>
            </div>
          </dl>
          {totals.debit > 0n ? (
            <p className="border-t border-ql-border pt-2.5 text-[12px] text-ql-ink-muted">
              <strong className="text-ql-ink">{L('Amount in words:', 'কথায় পরিমাণ:')}</strong>{' '}
              {poishaToWords(totals.debit, locale)}
            </p>
          ) : null}
        </div>
        <BalanceBeamSvg debitPoisha={totals.debit} creditPoisha={totals.credit} locale={locale} />
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void run('SAVE')} disabled={!canPost || busy !== null} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
          <Save size={15} /> {busy === 'SAVE' ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save draft', 'খসড়া সংরক্ষণ')}
        </button>
        <button type="button" onClick={() => void run('SUBMIT')} disabled={!canPost || busy !== null} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
          <Send size={15} /> {busy === 'SUBMIT' ? L('Submitting…', 'জমা হচ্ছে…') : L('Submit', 'জমা দিন')}
        </button>
        <button type="button" onClick={() => void run('POST')} disabled={!canPost || busy !== null} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
          <UploadCloud size={15} /> {busy === 'POST' ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post to ledger', 'লেজারে পোস্ট')}
        </button>
        <button type="button" onClick={onCancel} disabled={busy !== null} className="ql-btn ql-btn-ghost min-h-11 text-[13px]">
          {L('Cancel', 'বাতিল')}
        </button>
      </div>

      <ConfirmDialog
        open={pendingAction !== null}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          const action = pendingAction;
          setPendingAction(null);
          if (action) void executeAction(action);
        }}
        locale={locale}
        loading={busy !== null}
        tone={pendingAction === 'POST' ? 'brand' : 'warning'}
        title={
          pendingAction === 'SUBMIT'
            ? L('Submit journal for approval?', 'অনুমোদনের জন্য জার্নাল জমা দেবেন?')
            : L('Post journal to ledger?', 'লেজারে জার্নাল পোস্ট করবেন?')
        }
        description={
          pendingAction === 'SUBMIT'
            ? L(
                'Submit this journal for approval? Its content will be locked and cannot be edited.',
                'এই জার্নালটি অনুমোদনের জন্য জমা দেবেন? এর বিষয়বস্তু লক হয়ে যাবে এবং সম্পাদনা করা যাবে না।',
              )
            : L(
                'Post this journal to the ledger? Posted journals cannot be edited or deleted; corrections require a linked reversal.',
                'এই জার্নালটি লেজারে পোস্ট করবেন? পোস্ট করা জার্নাল সম্পাদনা বা মুছে ফেলা যাবে না; সংশোধনের জন্য লিংকড রিভার্সাল প্রয়োজন।',
              )
        }
        confirmLabel={
          pendingAction === 'SUBMIT' ? L('Submit', 'জমা দিন') : L('Post to ledger', 'লেজারে পোস্ট')
        }
      />
    </section>
  );
}

export default JournalComposer;
