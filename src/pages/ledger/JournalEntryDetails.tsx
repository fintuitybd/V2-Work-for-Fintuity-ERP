import { Sparkles } from 'lucide-react';
import { type JournalDetail } from '../../ledger/api';
import type { EditorLine } from './journalEditorFields';

type Props = {
  L: (en: string, bn: string) => string;
  attachmentReference: string;
  branchId: string;
  branches: { id: string; code: string; nameEn: string }[];
  busy: 'SAVE' | 'SUBMIT' | 'POST' | null;
  date: string;
  initial: JournalDetail | null;
  lines: EditorLine[];
  locale: import('../../core/i18n').Locale;
  narration: string;
  narrationSuggestion: import('../../core/automation/entryAutomation').EntryCodingSuggestion | null;
  setAttachmentReference: import('react').Dispatch<import('react').SetStateAction<string>>;
  setBranchId: import('react').Dispatch<import('react').SetStateAction<string>>;
  setDate: import('react').Dispatch<import('react').SetStateAction<string>>;
  setLine: <K extends keyof EditorLine>(key: string, field: K, value: EditorLine[K]) => void;
  setNarration: import('react').Dispatch<import('react').SetStateAction<string>>;
  totals: { debit: bigint; credit: bigint; difference: bigint; balanced: boolean; invalid: boolean };
};

export function JournalEntryDetails({
  L,
  attachmentReference,
  branchId,
  branches,
  busy,
  date,
  initial,
  lines,
  locale,
  narration,
  narrationSuggestion,
  setAttachmentReference,
  setBranchId,
  setDate,
  setLine,
  setNarration,
  totals,
}: Props) {
  return (
    <>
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
          {totals.balanced ? L('Balanced', 'সুষম') : L('Unbalanced', 'অসুষম')}
        </span>
      </div>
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
              title={L(
                'The date must fall inside an OPEN accounting period to post.',
                'পোস্ট করার জন্য তারিখটি একটি OPEN হিসাবকালের মধ্যে থাকতে হবে।',
              )}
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
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.nameEn}
                </option>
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
              placeholder={L(
                'e.g. Office rent for November / Courier charges / Bank fee…',
                'যেমন অফিস ভাড়া / কুরিয়ার / ব্যাংক চার্জ…',
              )}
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
    </>
  );
}
