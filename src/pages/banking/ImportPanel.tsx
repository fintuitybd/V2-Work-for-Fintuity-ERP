import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Download, FileSpreadsheet, Loader2, UploadCloud } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { buildCsv, parseBufferToRows } from '../../core/import-export/xlsxEngine';
import type { BankStatement, BankStatementPreview, BankStatementPreviewRow } from '../../banking/api';
import { bankingApi } from '../../banking/api';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, poishaToBdtString } from '../setup/setupUi';
import { formatDate, newKey } from './bankingUi';

const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_ROWS = 5_000;

function templateCsv(): string {
  const today = new Date();
  const previous = new Date(today.getTime() - 86_400_000);
  const iso = (value: Date): string => value.toISOString().slice(0, 10);
  return [
    'date,description,reference,debit,credit,balance',
    `${iso(previous)},Customer receipt via bank,RCPT-001,1250.00,,11250.00`,
    `${iso(today)},Bank charge,CHG-001,,50.00,11200.00`,
  ].join('\n');
}

const TEMPLATE = templateCsv();

const MAPPING_FIELDS = [
  { key: 'date', en: 'Date', bn: 'তারিখ', required: true },
  { key: 'description', en: 'Description', bn: 'বিবরণ', required: true },
  { key: 'reference', en: 'Reference', bn: 'রেফারেন্স', required: false },
  { key: 'debit', en: 'Debit / deposit (money in)', bn: 'ডেবিট / জমা (আয়)', required: true },
  { key: 'credit', en: 'Credit / withdrawal (money out)', bn: 'ক্রেডিট / উত্তোলন (ব্যয়)', required: true },
  { key: 'balance', en: 'Running balance', bn: 'চলতি ব্যালেন্স', required: false },
] as const;

async function workbookSheetToCsv(buffer: ArrayBuffer): Promise<string> {
  const rows = await parseBufferToRows(buffer);
  if (rows.length === 0) throw new Error('The workbook has no worksheet or is empty.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(`The worksheet has more than ${MAX_IMPORT_ROWS} rows. Split the statement before importing.`);
  }
  return buildCsv(rows);
}

function downloadTemplate(): void {
  const blob = new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'bank-statement-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportPanel({
  companyId,
  bankAccountId,
  bankName,
  canPost,
  onImported,
}: {
  companyId: string;
  bankAccountId: string;
  bankName: string;
  canPost: boolean;
  onImported: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState('text/csv');
  const [preview, setPreview] = useState<BankStatementPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [statements, setStatements] = useState<BankStatement[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!companyId || !bankAccountId) return;
    setLoadingHistory(true);
    try {
      const response = await bankingApi.statements(companyId, bankAccountId, { limit: 25 });
      setStatements(response.entries);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoadingHistory(false);
    }
  }, [companyId, bankAccountId]);

  useEffect(() => {
    setPreview(null);
    setContent('');
    setFileName('');
    setNotice(null);
    setError(null);
    void loadHistory();
  }, [bankAccountId, loadHistory]);

  const parseFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError(
        L(
          `The statement file is larger than ${Math.round(MAX_IMPORT_BYTES / 1000)} KB. Split it into smaller files; nothing was imported.`,
          `স্টেটমেন্ট ফাইলটি ${Math.round(MAX_IMPORT_BYTES / 1000)} কেবি-এর চেয়ে বড়। ছোট ফাইলে ভাগ করুন; কোনো কিছু আমদানি হয়নি।`,
        ),
      );
      event.target.value = '';
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setPreview(null);
    try {
      let text = '';
      let mime = 'text/csv';
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        text = await workbookSheetToCsv(await file.arrayBuffer());
        mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      } else {
        text = await file.text();
      }
      setContent(text);
      setFileName(file.name);
      setMimeType(mime);
      const response = await bankingApi.preview(companyId, bankAccountId, { content: text });
      setPreview(response.preview);
      setMapping(response.preview.mapping);
      setNotice(
        L(
          `Parsed ${response.preview.summary.rowCount} row(s): ${response.preview.summary.validCount} valid, ${response.preview.summary.errorCount} error row(s), ${response.preview.summary.duplicateCount} duplicate(s).`,
          `${response.preview.summary.rowCount}টি সারি বিশ্লেষিত হয়েছে: ${response.preview.summary.validCount}টি বৈধ, ${response.preview.summary.errorCount}টি ত্রুটিপূর্ণ, ${response.preview.summary.duplicateCount}টি ডুপ্লিকেট।`,
        ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setContent('');
      setFileName('');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  };

  const rerunPreview = async (): Promise<void> => {
    if (!content) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.preview(companyId, bankAccountId, {
        content,
        mapping,
      });
      setPreview(response.preview);
      setMapping(response.preview.mapping);
      setNotice(
        L(
          `Preview refreshed: ${response.preview.summary.validCount} valid row(s), ${response.preview.summary.errorCount} error row(s).`,
          `প্রিভিউ হালনাগাদ হয়েছে: ${response.preview.summary.validCount}টি বৈধ সারি, ${response.preview.summary.errorCount}টি ত্রুটিপূর্ণ সারি।`,
        ),
      );
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const commit = async (): Promise<void> => {
    if (!content || !preview) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.import(
        companyId,
        bankAccountId,
        {
          content,
          sourceFileName: fileName || 'statement.csv',
          sourceMimeType: mimeType,
          mapping,
        },
        newKey('bank-statement-import'),
      );
      setNotice(
        L(
          `Statement imported (${humanizeEnumLabel(response.statement.status, locale)}): ${response.statement.validCount} line(s) stored, ${response.statement.errorCount} error row(s), ${response.statement.duplicateCount} duplicate(s). No journal entry was posted automatically.`,
          `স্টেটমেন্ট আমদানি হয়েছে (${humanizeEnumLabel(response.statement.status, locale)}): ${response.statement.validCount}টি সারি সংরক্ষিত, ${response.statement.errorCount}টি ত্রুটিপূর্ণ, ${response.statement.duplicateCount}টি ডুপ্লিকেট। স্বয়ংক্রিয়ভাবে কোনো জার্নাল পোস্ট হয়নি।`,
        ),
      );
      setConfirmOpen(false);
      setPreview(null);
      setContent('');
      setFileName('');
      await loadHistory();
      onImported();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const errorRows = useMemo(
    () => preview?.rows.filter((row) => row.errors.length > 0) ?? [],
    [preview],
  );
  const validRows = useMemo(
    () => preview?.rows.filter((row) => row.errors.length === 0) ?? [],
    [preview],
  );

  if (!canPost) {
    return (
      <Notice
        message={L(
          'You have view-only access to imported statements. Ask an accountant, controller, or administrator to import a new statement.',
          'আমদানি করা স্টেটমেন্টে আপনার কেবল দেখার অনুমতি রয়েছে। নতুন স্টেটমেন্ট আমদানি করতে হিসাবরক্ষক, কন্ট্রোলার বা প্রশাসকের সহায়তা নিন।',
        )}
        tone="warning"
      />
    );
  }

  return (
    <div className="space-y-4">
      <section className="ql-apple-card ql-card-pad">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold text-ql-ink">
              {L('Import a bank or MFS statement', 'ব্যাংক বা এমএফএস স্টেটমেন্ট আমদানি')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'Use the CSV/XLSX template to map columns: money in goes to debit/deposit, money out goes to credit/withdrawal. Your original file stays untouched for reference, and nothing posts to your ledger until you review and match lines.',
                'CSV/XLSX টেমপ্লেট ব্যবহার করে কলাম ম্যাপ করুন: প্রাপ্ত টাকা ডেবিট/জমা ঘরে এবং পরিশোধিত টাকা ক্রেডিট/উত্তোলন ঘরে যাবে। মূল ফাইলটি প্রমাণ হিসেবে অপরিবর্তিত থাকে এবং সারি পর্যালোচনা ও মিলকরণ ছাড়া লেজারে কিছু পোস্ট হয় না।',
              )}
            </p>
          </div>
          <button type="button" onClick={downloadTemplate} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <Download size={15} aria-hidden="true" /> {L('CSV template', 'CSV টেমপ্লেট')}
          </button>
        </div>

        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}

        <div className="mt-4 rounded-2xl border border-dashed border-ql-border bg-ql-surface-muted/40 p-5 transition-colors hover:border-ql-accent/50">
          <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <UploadCloud size={22} />
            </span>
            <span className="text-[14px] font-semibold text-ql-ink">
              {busy ? L('Reading and validating…', 'পড়া ও যাচাই করা হচ্ছে…') : L('Choose a CSV or XLSX statement', 'CSV বা XLSX স্টেটমেন্ট নির্বাচন করুন')}
            </span>
            <span className="text-xs text-ql-ink-muted">
              {fileName
                ? `${fileName} · ${mimeType.includes('sheet') ? L('XLSX converted to CSV in the browser', 'ব্রাউজারে XLSX থেকে CSV-তে রূপান্তরিত') : 'CSV'}`
                : L('Maximum 1 MB and 5,000 rows. XLSX is converted to CSV in the browser before upload.', 'সর্বোচ্চ ১ মেগাবাইট ও ৫,০০০ সারি। আপলোডের আগে XLSX ব্রাউজারে CSV-তে রূপান্তরিত হয়।')}
            </span>
            <input
              type="file"
              accept=".csv,text/csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(event) => void parseFile(event)}
              disabled={busy}
            />
          </label>
        </div>

        {preview ? (
          <div className="mt-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-ql-ink-muted">
                {L('Column mapping', 'কলাম ম্যাপিং')}
              </h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {MAPPING_FIELDS.map((entry) => (
                  <Field key={entry.key} label={L(entry.en, entry.bn)} required={entry.required}>
                    <select
                      className={INPUT_CLASS}
                      value={mapping[entry.key] ?? ''}
                      onChange={(event) =>
                        setMapping((current) => ({ ...current, [entry.key]: event.target.value }))
                      }
                    >
                      <option value="">
                        {entry.required ? L('Choose a column', 'কলাম নির্বাচন করুন') : L('Not supplied', 'সরবরাহ করা হয়নি')}
                      </option>
                      {preview.headers.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => void rerunPreview()} disabled={busy} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                  {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <FileSpreadsheet size={15} aria-hidden="true" />}{' '}
                  {L('Refresh preview', 'প্রিভিউ রিফ্রেশ')}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(true)}
                  disabled={busy || preview.summary.validCount === 0}
                  className="ql-btn ql-btn-primary min-h-11 text-[13px]"
                >
                  {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <UploadCloud size={15} aria-hidden="true" />}{' '}
                  {L(`Import ${preview.summary.validCount} line(s)`, `${preview.summary.validCount}টি সারি আমদানি করুন`)}
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-4">
              {[
                { label: L('Rows', 'সারি'), value: preview.summary.rowCount },
                { label: L('Valid', 'বৈধ'), value: preview.summary.validCount },
                { label: L('Errors', 'ত্রুটি'), value: preview.summary.errorCount },
                { label: L('Duplicates', 'ডুপ্লিকেট'), value: preview.summary.duplicateCount },
              ].map((entry) => (
                <div key={entry.label} className="rounded-xl border border-ql-border bg-ql-surface-muted/40 px-3 py-2.5">
                  <p className="text-xs font-medium text-ql-ink-muted">{entry.label}</p>
                  <p className="ql-num mt-1 text-[18px] font-semibold text-ql-ink">{entry.value}</p>
                </div>
              ))}
            </div>

            {errorRows.length > 0 ? (
              <DataTableContainer className="border border-ql-danger/30">
                <table className="ql-table w-full min-w-[720px] text-left text-xs">
                  <caption className="sr-only">{L('Rows rejected from the statement import', 'আমদানি থেকে বাতিলকৃত সারি')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Row', 'সারি')}</th>
                      <th scope="col">{L('Date', 'তারিখ')}</th>
                      <th scope="col">{L('Description', 'বিবরণ')}</th>
                      <th scope="col">{L('Errors', 'ত্রুটি')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {errorRows.slice(0, 50).map((row) => (
                      <tr key={row.rowNumber} className="bg-ql-danger-soft/30">
                        <td className="ql-num">{row.rowNumber}</td>
                        <td className="ql-num">{row.date ?? '—'}</td>
                        <td className="max-w-[260px] truncate">{row.description ?? '—'}</td>
                        <td className="text-ql-danger">
                          {row.errors.map((entry) => `${entry.field}: ${entry.message}`).join(' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
            ) : null}

            {validRows.length > 0 ? (
              <DataTableContainer
                footer={
                  preview.truncated ? (
                    <p className="text-xs text-ql-ink-muted">
                      {L(
                        `The preview stops at ${preview.limits.previewRows} rows. Import still validates the full file up to ${preview.limits.maxRows} rows.`,
                        `প্রিভিউতে প্রথম ${preview.limits.previewRows}টি সারি দেখানো হচ্ছে। আমদানি সম্পূর্ণ ফাইলের ${preview.limits.maxRows}টি সারি পর্যন্ত যাচাই করবে।`,
                      )}
                    </p>
                  ) : undefined
                }
              >
                <table className="ql-table w-full min-w-[720px] text-left text-xs">
                  <caption className="sr-only">{L('Valid statement rows ready to import', 'আমদানির জন্য প্রস্তুত বৈধ সারি')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Row', 'সারি')}</th>
                      <th scope="col">{L('Date', 'তারিখ')}</th>
                      <th scope="col">{L('Description', 'বিবরণ')}</th>
                      <th scope="col">{L('Reference', 'রেফারেন্স')}</th>
                      <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                      <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validRows.slice(0, 50).map((row: BankStatementPreviewRow) => (
                      <tr key={row.rowNumber}>
                        <td className="ql-num">{row.rowNumber}</td>
                        <td className="ql-num">{row.date ?? '—'}</td>
                        <td className="max-w-[260px] truncate">{row.description ?? '—'}</td>
                        <td className="ql-num">{row.reference ?? '—'}</td>
                        <td className="ql-num text-right text-ql-success">{row.debitPoisha && row.debitPoisha !== '0' ? poishaToBdtString(row.debitPoisha) : '—'}</td>
                        <td className="ql-num text-right text-ql-danger">{row.creditPoisha && row.creditPoisha !== '0' ? poishaToBdtString(row.creditPoisha) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="text-[20px] font-semibold text-ql-ink">{bankName}</h2>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">{statements.length} {L('batch(es)', 'টি ব্যাচ')}</span>
        </div>
        {loadingHistory ? (
          <div className="space-y-2 p-4" aria-busy="true">
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-full" />
            <div className="ql-skeleton h-9 w-3/4" />
          </div>
        ) : statements.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-ql-ink-muted">
            {L('No statement has been imported for this account.', 'এই হিসাবের জন্য এখনও কোনো স্টেটমেন্ট আমদানি করা হয়নি।')}
          </p>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[860px] text-left text-xs">
              <caption className="sr-only">{L('Statement import history', 'স্টেটমেন্ট আমদানি ইতিহাস')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('File', 'ফাইল')}</th>
                  <th scope="col">{L('Imported', 'আমদানিকৃত')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col" className="text-right">{L('Rows', 'সারি')}</th>
                  <th scope="col" className="text-right">{L('Valid', 'বৈধ')}</th>
                  <th scope="col" className="text-right">{L('Errors', 'ত্রুটি')}</th>
                  <th scope="col" className="text-right">{L('Duplicates', 'ডুপ্লিকেট')}</th>
                  <th scope="col">{L('Hash', 'হ্যাশ')}</th>
                </tr>
              </thead>
              <tbody>
                {statements.map((statement) => (
                  <tr key={statement.id}>
                    <td className="max-w-[260px] truncate font-semibold text-ql-ink">{statement.sourceFileName}</td>
                    <td>
                      <span className="ql-num">{formatDate(statement.importedAt)}</span> · {statement.importedByName}
                    </td>
                    <td>{humanizeEnumLabel(statement.status, locale)}</td>
                    <td className="ql-num text-right">{statement.rowCount}</td>
                    <td className="ql-num text-right text-ql-success">{statement.validCount}</td>
                    <td className="ql-num text-right text-ql-danger">{statement.errorCount}</td>
                    <td className="ql-num text-right text-ql-warning">{statement.duplicateCount}</td>
                    <td className="ql-num text-xs text-ql-ink-muted">{statement.sourceFileHash.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void commit()}
        locale={locale}
        loading={busy}
        tone="brand"
        title={L('Import statement lines?', 'স্টেটমেন্ট সারি আমদানি করবেন?')}
        description={
          preview
            ? L(
                `Import ${preview.summary.validCount} valid row(s) from ${fileName}? The source file is retained as evidence. No journal will be posted. Duplicate and invalid rows remain in the import error record.`,
                `${fileName} থেকে ${preview.summary.validCount}টি বৈধ সারি আমদানি করবেন? মূল ফাইলটি প্রমাণ হিসেবে সংরক্ষিত থাকবে এবং কোনো জার্নাল পোস্ট হবে না।`,
              )
            : undefined
        }
        confirmLabel={L('Import statement', 'আমদানি করুন')}
      />
    </div>
  );
}
