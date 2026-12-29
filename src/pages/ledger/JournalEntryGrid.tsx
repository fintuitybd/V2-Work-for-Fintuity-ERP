import { Columns3, Scale } from 'lucide-react';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { SheetRemoveButton, SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import type { SetupAccount } from '../../setup/api';
import type { EditorLine } from './journalEditorFields';
import { poishaToBdtString } from './ledgerUi';

type Props = {
  L: (en: string, bn: string) => string;
  activeAccounts: SetupAccount[];
  addLine: (count?: number) => void;
  autoBalanceLastLine: () => void;
  busy: 'SAVE' | 'SUBMIT' | 'POST' | null;
  handleCellKeyDown: (rowIndex: number, colKey: string, event: import('react').KeyboardEvent<HTMLElement>) => void;
  handleCellPaste: (rowIndex: number, colKey: string, event: import('react').ClipboardEvent<HTMLElement>) => void;
  lines: EditorLine[];
  locale: import('../../core/i18n').Locale;
  removeLine: (key: string) => void;
  setLine: <K extends keyof EditorLine>(key: string, field: K, value: EditorLine[K]) => void;
  setShowAnalysisCols: import('react').Dispatch<import('react').SetStateAction<boolean>>;
  sheetContainerRef: import('react').MutableRefObject<HTMLDivElement | null>;
  showAnalysisCols: boolean;
  totals: { debit: bigint; credit: bigint; difference: bigint; balanced: boolean; invalid: boolean };
};

export function JournalEntryGrid({
  L,
  activeAccounts,
  addLine,
  autoBalanceLastLine,
  busy,
  handleCellKeyDown,
  handleCellPaste,
  lines,
  locale,
  removeLine,
  setLine,
  setShowAnalysisCols,
  sheetContainerRef,
  showAnalysisCols,
  totals,
}: Props) {
  return (
    <>
      <SpreadsheetGrid
        className="mt-5 [&_.ql-sheet-wrap]:max-h-[55vh] [&_.ql-sheet-wrap]:overflow-auto"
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
              {showAnalysisCols
                ? L('Hide Analysis Cols', 'বিশ্লেষণ কলাম লুকান')
                : L('+ Party / Project Cols', '+ পক্ষ / প্রকল্প কলাম')}
            </button>
            <button
              type="button"
              onClick={autoBalanceLastLine}
              disabled={busy !== null || lines.length < 2}
              className="ql-btn ql-btn-secondary px-2.5 py-1.5 text-[12.5px]"
              title={L(
                'Auto-fill the final line to balance Debits and Credits (Alt+B)',
                'ডেবিট ও ক্রেডিট সমান করতে শেষ লাইনটি পূরণ করুন (Alt+B)',
              )}
            >
              <Scale size={13} aria-hidden="true" />
              {L('Auto-balance (Alt+B)', 'অটো-ব্যালেন্স (Alt+B)')}
            </button>
          </div>
        }
      >
        <table className="ql-sheet min-w-[820px]">
          <caption className="sr-only">
            {L('Journal entry spreadsheet lines', 'জার্নাল এন্ট্রি স্প্রেডশিট সারি')}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-10 text-center">
                #
              </th>
              <th scope="col" className="min-w-[260px]">
                {L('Account', 'হিসাব')}
              </th>
              <th scope="col" className="min-w-[170px]">
                {L('Line Memo', 'লাইনের মেমো')}
              </th>
              <th scope="col" className="w-32">
                {L('Cost Center', 'খরচ কেন্দ্র')}
              </th>
              {showAnalysisCols ? (
                <>
                  <th scope="col" className="w-36">
                    {L('Party Name', 'পক্ষের নাম')}
                  </th>
                  <th scope="col" className="w-28">
                    {L('Party Ref', 'পক্ষ রেফ')}
                  </th>
                  <th scope="col" className="w-28">
                    {L('Project', 'প্রকল্প')}
                  </th>
                </>
              ) : null}
              <th scope="col" className="ql-sheet-num w-36">
                {L('Debit (BDT)', 'ডেবিট (টাকা)')}
              </th>
              <th scope="col" className="ql-sheet-num w-36">
                {L('Credit (BDT)', 'ক্রেডিট (টাকা)')}
              </th>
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
                    list="journal-cost-centers"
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
                    className="ql-sheet-input ql-num text-end font-semibold"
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
          <tfoot className="sticky bottom-0 z-10 bg-ql-surface-muted">
            <tr>
              <td colSpan={showAnalysisCols ? 7 : 4} className="text-end text-ql-ink-muted">
                <span aria-live="polite" className={totals.balanced ? 'text-ql-success-ink' : 'text-ql-danger-ink'}>
                  {totals.balanced ? L('Dr = Cr · Balanced', 'ডেবিট = ক্রেডিট · সুষম') : L('Unbalanced', 'অসুষম')}
                </span>
              </td>
              <td className="ql-num text-end">{poishaToBdtString(totals.debit)}</td>
              <td className="ql-num text-end">{poishaToBdtString(totals.credit)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </SpreadsheetGrid>
    </>
  );
}
