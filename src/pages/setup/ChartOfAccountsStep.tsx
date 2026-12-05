import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { SheetRemoveButton, SpreadsheetGrid, useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { localized, type Locale } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { parseBufferToObjects } from '../../core/import-export/xlsxEngine';
import {
  ACCOUNT_TYPE_OPTIONS,
  CONTROL_SUBLEDGER_OPTIONS,
  SUB_CATEGORY_BY_TYPE,
  setupApi,
  type BatchAccountRowInput,
  type CoaPresetKey,
  type CoaPresetMetadata,
  type SetupAccount,
  type SmartCoaImportResult,
} from '../../setup/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from './setupUi';
import type { SetupStepHandle } from './setupExit';

const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_ROWS = 1_000;

interface SheetAccountRow {
  rowKey: string;
  id: string | null;
  code: string;
  nameEn: string;
  nameBn: string;
  accountType: string;
  subCategory: string;
  ifrsCategory: string;
  controlSubledger: string;
  parentId: string;
  taxMapping: string;
  isActive: boolean;
  isControl: boolean;
  isNew: boolean;
}

function rowFromAccount(account: SetupAccount): SheetAccountRow {
  return {
    rowKey: account.id,
    id: account.id,
    code: account.code,
    nameEn: account.nameEn,
    nameBn: account.nameBn ?? '',
    accountType: account.accountType,
    subCategory: account.subCategory,
    ifrsCategory: account.ifrsCategory,
    controlSubledger: account.controlSubledger,
    parentId: account.parentId ?? '',
    taxMapping: Object.entries(account.taxMapping ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join('|'),
    isActive: account.isActive,
    isControl: account.isControl,
    isNew: false,
  };
}

function makeBlankRow(indexSeed: number): SheetAccountRow {
  return {
    rowKey: `new-${Date.now()}-${indexSeed}-${Math.random().toString(36).slice(2, 6)}`,
    id: null,
    code: '',
    nameEn: '',
    nameBn: '',
    accountType: 'EXPENSE',
    subCategory: 'OPERATING_EXPENSE',
    ifrsCategory: 'OPERATING',
    controlSubledger: 'NONE',
    parentId: '',
    taxMapping: '',
    isActive: true,
    isControl: false,
    isNew: true,
  };
}

function parseTaxMappingInput(raw: string, locale: Locale): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(/[|;]/)) {
    const text = part.trim();
    if (!text) continue;
    const eq = text.indexOf('=');
    if (eq <= 0) {
      throw new Error(
        localized(
          locale,
          'Tax mapping must use key=value pairs separated by | (for example vat=STANDARD_15).',
          'ট্যাক্স ম্যাপিং অবশ্যই | দিয়ে আলাদা করা key=value জোড়া হতে হবে (যেমন vat=STANDARD_15)।',
        ),
      );
    }
    out[text.slice(0, eq).trim()] = text.slice(eq + 1).trim();
  }
  return out;
}

function toBatchRow(row: SheetAccountRow, locale: Locale): BatchAccountRowInput {
  return {
    id: row.id,
    code: row.code.trim().toUpperCase(),
    nameEn: row.nameEn.trim(),
    nameBn: row.nameBn.trim() || null,
    accountType: row.accountType,
    subCategory: row.subCategory,
    ifrsCategory: row.ifrsCategory,
    parentId: row.parentId || null,
    controlSubledger: row.controlSubledger,
    taxMapping: parseTaxMappingInput(row.taxMapping, locale),
    isActive: row.isActive,
  };
}

export const ChartOfAccountsStep = forwardRef<
  SetupStepHandle,
  {
    companyId: string;
    accounts: SetupAccount[];
    canManage: boolean;
    onChanged: () => Promise<void>;
    initialSearch?: string;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function ChartOfAccountsStep(
  {
    companyId,
    accounts,
    canManage,
    onChanged,
    initialSearch = '',
    onDirtyChange,
  },
  ref,
) {
  const { locale, numeralScript } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);

  const [rows, setRows] = useState<SheetAccountRow[]>(() => accounts.map(rowFromAccount));
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState(initialSearch);
  const [presets, setPresets] = useState<CoaPresetMetadata[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<CoaPresetKey>('STANDARD_BD');
  const [preloading, setPreloading] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<{ account: SetupAccount; isActive: boolean } | null>(null);

  // Smart custom COA import drawer state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importMode, setImportMode] = useState<'SKIP_EXISTING' | 'UPSERT' | 'FAIL_ON_DUPLICATE'>('SKIP_EXISTING');
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<SmartCoaImportResult | null>(null);
  const [importing, setImporting] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setRows((current) => {
      const pendingNew = current.filter((r) => r.isNew && (r.code.trim() || r.nameEn.trim()));
      return [...accounts.map(rowFromAccount), ...pendingNew];
    });
    setDirtyKeys((prev) => {
      const next = new Set<string>();
      for (const k of prev) {
        if (k.startsWith('new-')) next.add(k);
      }
      return next;
    });
  }, [accounts]);

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    setupApi
      .coaPresets(companyId)
      .then((res) => {
        if (!active) return;
        setPresets(res.presets);
        setSelectedPreset(res.recommendedPreset ?? 'STANDARD_BD');
      })
      .catch(() => {
        // Optional metadata enhancement; panel remains usable even if request fails.
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.isNew ||
        r.code.toLowerCase().includes(q) ||
        r.nameEn.toLowerCase().includes(q) ||
        r.nameBn.toLowerCase().includes(q) ||
        r.accountType.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const updateRowCell = <K extends keyof SheetAccountRow>(
    rowKey: string,
    key: K,
    value: SheetAccountRow[K],
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        if (key === 'accountType') {
          const nextType = String(value);
          const nextSub = SUB_CATEGORY_BY_TYPE[nextType]?.[0] ?? row.subCategory;
          return { ...row, accountType: nextType, subCategory: nextSub };
        }
        return { ...row, [key]: value };
      }),
    );
    setDirtyKeys((prev) => new Set(prev).add(rowKey));
  };

  const appendNewRows = (count = 1) => {
    const added = Array.from({ length: count }, (_, idx) => makeBlankRow(idx));
    setRows((prev) => [...prev, ...added]);
    setDirtyKeys((prev) => {
      const next = new Set(prev);
      added.forEach((r) => next.add(r.rowKey));
      return next;
    });
  };

  const removeNewRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
    setDirtyKeys((prev) => {
      const next = new Set(prev);
      next.delete(rowKey);
      return next;
    });
  };

  const handlePasteRows = (matrix: string[][], startVisibleIdx: number, startColKey: string) => {
    if (!canManage) return;
    const colsOrder = ['code', 'nameEn', 'nameBn', 'accountType', 'subCategory', 'taxMapping'];
    const startColOffset = Math.max(0, colsOrder.indexOf(startColKey));
    const targetList = filteredRows;

    setRows((prev) => {
      const updated = [...prev];
      const appended: SheetAccountRow[] = [];
      const touched = new Set(dirtyKeys);

      matrix.forEach((cells, rIdx) => {
        const visibleTarget = targetList[startVisibleIdx + rIdx];
        const targetRowIndex = visibleTarget ? updated.findIndex((r) => r.rowKey === visibleTarget.rowKey) : -1;
        let target: SheetAccountRow;
        if (targetRowIndex >= 0) {
          target = { ...updated[targetRowIndex]! };
        } else {
          target = makeBlankRow(rIdx);
          appended.push(target);
        }

        cells.forEach((rawCell, cIdx) => {
          const col = colsOrder[startColOffset + cIdx];
          if (!col || !rawCell.trim()) return;
          const val = rawCell.trim();
          if (col === 'code' && !target.isControl) target.code = val.toUpperCase();
          if (col === 'nameEn') target.nameEn = val;
          if (col === 'nameBn') target.nameBn = val;
          if (col === 'accountType' && !target.isControl) {
            const norm = val.toUpperCase();
            if (ACCOUNT_TYPE_OPTIONS.includes(norm)) {
              target.accountType = norm;
              target.subCategory = SUB_CATEGORY_BY_TYPE[norm]?.[0] ?? target.subCategory;
            }
          }
          if (col === 'subCategory' && !target.isControl) {
            const norm = val.toUpperCase();
            if ((SUB_CATEGORY_BY_TYPE[target.accountType] ?? []).includes(norm)) {
              target.subCategory = norm;
            }
          }
          if (col === 'taxMapping') target.taxMapping = val;
        });

        touched.add(target.rowKey);
        if (targetRowIndex >= 0) {
          updated[targetRowIndex] = target;
        }
      });

      setDirtyKeys(touched);
      return [...updated, ...appended];
    });
    setNotice(
      L(
        `Pasted ${matrix.length} row(s) into the COA spreadsheet. Review and click Save All Changes.`,
        `হিসাব স্প্রেডশিটে ${formatCount(matrix.length, numeralScript)}টি সারি পেস্ট হয়েছে। যাচাই করে সংরক্ষণ করুন।`,
      ),
    );
  };

  const { containerRef, handleCellKeyDown, handleCellPaste } = useSpreadsheetNavigation({
    rowCount: filteredRows.length,
    onAddRow: canManage ? () => appendNewRows(1) : undefined,
    onPasteRows: handlePasteRows,
    onFillDownCell: (rowIdx, colKey) => {
      if (!canManage || rowIdx <= 0) return;
      const above = filteredRows[rowIdx - 1];
      const current = filteredRows[rowIdx];
      if (!above || !current || current.isControl) return;
      if (colKey === 'accountType') updateRowCell(current.rowKey, 'accountType', above.accountType);
      if (colKey === 'subCategory') updateRowCell(current.rowKey, 'subCategory', above.subCategory);
      if (colKey === 'taxMapping') updateRowCell(current.rowKey, 'taxMapping', above.taxMapping);
    },
  });

  const hasPendingDirtyRows = useMemo(
    () => canManage && rows.some((r) => dirtyKeys.has(r.rowKey) && (r.code.trim().length > 0 || r.nameEn.trim().length > 0)),
    [canManage, dirtyKeys, rows],
  );

  useEffect(() => {
    onDirtyChange?.(hasPendingDirtyRows);
  }, [hasPendingDirtyRows, onDirtyChange]);

  const saveBatch = useCallback(async (): Promise<boolean> => {
    if (!canManage) return true;
    const toSave = rows.filter((r) => dirtyKeys.has(r.rowKey) && (r.code.trim() || r.nameEn.trim()));
    if (toSave.length === 0) {
      setNotice(L('No modified accounts to save.', 'সংরক্ষণের জন্য কোনো পরিবর্তিত হিসাব নেই।'));
      return true;
    }
    setSavingBatch(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const batchInputs = toSave.map((r) => toBatchRow(r, locale));
      const res = await setupApi.batchAccounts(companyId, batchInputs);
      setDirtyKeys(new Set());
      setNotice(
        L(
          `Saved batch: ${res.createdCount} created, ${res.updatedCount} updated.`,
          `ব্যাচ সংরক্ষিত: ${formatCount(res.createdCount, numeralScript)}টি তৈরি, ${formatCount(res.updatedCount, numeralScript)}টি হালনাগাদ হয়েছে।`,
        ),
      );
      await onChanged();
      return true;
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
      return false;
    } finally {
      setSavingBatch(false);
    }
  }, [L, canManage, companyId, dirtyKeys, locale, numeralScript, onChanged, rows]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => hasPendingDirtyRows,
      save: saveBatch,
    }),
    [hasPendingDirtyRows, saveBatch],
  );

  const handlePreload = async () => {
    if (!canManage) return;
    setPreloading(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const res = await setupApi.preloadCoa(companyId, {
        preset: selectedPreset,
        autoActivateTaxPolicy: true,
      });
      setNotice(
        L(
          `Loaded ${res.insertedCount} Bangladesh COA accounts (${res.skippedCount} existing codes kept safely)${
            res.taxActivated.salesActivated ? ' and activated NBR VAT/VDS/TDS posting' : ''
          }.`,
          `${formatCount(res.insertedCount, numeralScript)}টি বাংলাদেশ হিসাব লোড হয়েছে (${formatCount(res.skippedCount, numeralScript)}টি বিদ্যমান কোড অক্ষুণ্ণ ছিল)।`,
        ),
      );
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setPreloading(false);
    }
  };

  const downloadTemplate = async () => {
    setError(null);
    try {
      const res = await setupApi.starterCoaTemplate(companyId, selectedPreset);
      const blob = new Blob([res.content], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = res.filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    }
  };

  const handleFilePicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canManage) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError(L('File exceeds 1 MB limit.', 'ফাইলের আকার ১ মেগাবাইটের বেশি।'));
      return;
    }
    setImporting(true);
    setError(null);
    setDetails(undefined);
    try {
      if (/\.(csv|tsv|txt)$/i.test(file.name)) {
        const text = await file.text();
        setImportText(text);
        const preview = await setupApi.smartImportCoa(companyId, {
          format: file.name.toLowerCase().endsWith('.tsv') ? 'TSV' : 'CSV',
          content: text,
          mode: importMode,
          dryRun: true,
        });
        setImportPreview(preview);
        setShowImportPanel(true);
      } else if (/\.xlsx?$/i.test(file.name)) {
        const buffer = await file.arrayBuffer();
        const xlsxRows = await parseBufferToObjects(buffer);
        if (xlsxRows.length === 0) throw new Error(L('The Excel workbook is empty.', 'এক্সেল ওয়ার্কবুকটি খালি।'));
        if (xlsxRows.length > MAX_IMPORT_ROWS) {
          throw new Error(L(`Max ${MAX_IMPORT_ROWS} rows per import.`, `সর্বোচ্চ ${MAX_IMPORT_ROWS} সারি ইমপোর্ট করা যাবে।`));
        }
        const preview = await setupApi.smartImportCoa(companyId, {
          format: 'XLSX',
          rows: xlsxRows,
          mode: importMode,
          dryRun: true,
        });
        setImportText(
          xlsxRows
            .slice(0, 5)
            .map((r) => Object.values(r).join('\t'))
            .join('\n'),
        );
        setImportPreview(preview);
        setShowImportPanel(true);
      } else {
        throw new Error(L('Upload a .csv, .tsv, .xlsx, or .xls file.', 'দয়া করে .csv, .tsv, .xlsx বা .xls ফাইল নির্বাচন করুন।'));
      }
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setImporting(false);
    }
  };

  const previewPastedImport = async (commit: boolean) => {
    if (!canManage || !importText.trim()) return;
    setImporting(true);
    setError(null);
    setDetails(undefined);
    try {
      const res = await setupApi.smartImportCoa(companyId, {
        format: importText.includes('\t') ? 'TSV' : 'CSV',
        content: importText,
        mode: importMode,
        dryRun: !commit,
      });
      if (!commit) {
        setImportPreview(res);
      } else {
        setImportPreview(null);
        setImportText('');
        setShowImportPanel(false);
        setNotice(
          L(
            `Custom COA import completed: ${res.insertedCount} inserted, ${res.updatedCount} updated, ${res.skippedCount} skipped.`,
            `কাস্টম COA ইমপোর্ট সম্পন্ন: ${formatCount(res.insertedCount, numeralScript)}টি নতুন, ${formatCount(res.updatedCount, numeralScript)}টি হালনাগাদ, ${formatCount(res.skippedCount, numeralScript)}টি বাদ।`,
          ),
        );
        await onChanged();
      }
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setImporting(false);
    }
  };

  const executeToggleActive = async (): Promise<void> => {
    if (!confirmToggle || !canManage) return;
    const { account, isActive } = confirmToggle;
    if (account.isControl && !isActive) return;
    setBusyId(account.id);
    setError(null);
    try {
      await setupApi.updateAccount(companyId, account.id, {
        code: account.code,
        nameEn: account.nameEn,
        nameBn: account.nameBn ?? null,
        accountType: account.accountType,
        subCategory: account.subCategory,
        ifrsCategory: account.ifrsCategory,
        statementNoteRef: account.statementNoteRef ?? null,
        ...(account.taxClassification ? { taxClassification: account.taxClassification } : {}),
        parentId: account.parentId ?? null,
        controlSubledger: account.controlSubledger,
        taxMapping: account.taxMapping ?? {},
        isActive,
      });
      setConfirmToggle(null);
      setNotice(
        isActive
          ? L(`Account ${account.code} reactivated.`, `হিসাব ${account.code} সক্রিয় হয়েছে।`)
          : L(`Account ${account.code} deactivated.`, `হিসাব ${account.code} নিষ্ক্রিয় হয়েছে।`),
      );
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setConfirmToggle(null);
    } finally {
      setBusyId(null);
    }
  };

  const dirtyCount = dirtyKeys.size;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
            {L('Chart of accounts', 'চার্ট অব অ্যাকাউন্টস')}
          </h2>
          <p className="mt-1 text-[13px] text-ql-ink-muted">
            {L(
              'Pre-load a complete Bangladesh IFRS & Mushak chart in one click, import your own CSV/XLSX schedule, or edit accounts directly in the spreadsheet below.',
              'এক ক্লিকে সম্পূর্ণ বাংলাদেশ IFRS ও মূসক চার্ট লোড করুন, নিজস্ব CSV/XLSX ইমপোর্ট করুন, অথবা নিচের স্প্রেডশিটে সরাসরি সম্পাদনা করুন।',
            )}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void downloadTemplate()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              <Download size={14} aria-hidden="true" />
              {L('Starter CSV', 'স্টার্টার CSV')}
            </button>
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              <Upload size={14} aria-hidden="true" />
              {L('Import Own COA', 'নিজস্ব COA ইমপোর্ট')}
            </button>
            <button
              type="button"
              onClick={() => appendNewRows(1)}
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
            >
              <Plus size={14} aria-hidden="true" />
              {L('Add row', 'সারি যোগ করুন')}
            </button>
            <button
              type="button"
              onClick={() => void saveBatch()}
              disabled={savingBatch || dirtyCount === 0}
              className="ql-btn ql-btn-primary min-h-10 text-[13px]"
            >
              {savingBatch ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
              {dirtyCount > 0
                ? L(`Save ${dirtyCount} change${dirtyCount === 1 ? '' : 's'}`, `${formatCount(dirtyCount, numeralScript)}টি পরিবর্তন সংরক্ষণ`)
                : L('Saved', 'সংরক্ষিত')}
            </button>
          </div>
        ) : null}
      </div>

      {/* 1-Click Standard / Industry Pack Preload Bar */}
      {canManage ? (
        <section className="rounded-2xl border border-ql-border bg-ql-surface-muted/55 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-[260px] flex-1">
              <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ql-ink">
                <Sparkles size={15} className="text-ql-brand" aria-hidden="true" />
                {accounts.length < 15
                  ? L('Quick-start: Pre-load Standard Bangladesh Chart of Accounts', 'দ্রুত শুরু: বাংলাদেশ স্ট্যান্ডার্ড চার্ট অব অ্যাকাউন্টস প্রিলোড')
                  : L('Add missing accounts from a Bangladesh industry pack (safe merge)', 'বাংলাদেশ শিল্প প্যাক থেকে অনুপস্থিত হিসাব যোগ করুন')}
              </div>
              <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                {L(
                  'Adds standard IFRS codes, bKash/Nagad, VAT 1140/2120, VDS 2130 & TDS 2140 without overwriting any of your existing codes.',
                  'বিদ্যমান কোনো কোড মুছে না ফেলে মানসম্মত IFRS, বিকাশ/নগদ ও এনবিআর ভ্যাট/ভিডিএস/টিডিএস হিসাব যোগ করে।',
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="coa-preset-select">
                {L('Chart preset', 'COA প্যাক')}
              </label>
              <select
                id="coa-preset-select"
                className="ql-select min-h-10 min-w-[240px] text-[13px]"
                value={selectedPreset}
                onChange={(e) => setSelectedPreset(e.target.value as CoaPresetKey)}
              >
                {(presets.length > 0
                  ? presets
                  : [
                      {
                        key: 'STANDARD_BD' as CoaPresetKey,
                        titleEn: 'Bangladesh Standard IFRS + Mushak Core',
                        titleBn: 'বাংলাদেশ স্ট্যান্ডার্ড আইএফআরএস কোর',
                        descriptionEn: '',
                        descriptionBn: '',
                        accountCount: 44,
                      },
                    ]
                ).map((preset) => (
                  <option key={preset.key} value={preset.key}>
                    {locale === 'bn-BD' ? preset.titleBn : preset.titleEn} ({preset.accountCount})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handlePreload()}
                disabled={preloading}
                className="ql-btn ql-btn-primary min-h-10 text-[13px]"
              >
                {preloading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                {preloading ? L('Loading pack…', 'লোড হচ্ছে…') : L('Pre-load Pack & NBR Tax Links', 'প্যাক প্রিলোড ও কর লিংক')}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.xls"
        onChange={(e) => void handleFilePicked(e)}
        className="hidden"
        aria-label={L('Upload chart of accounts file', 'চার্ট অব অ্যাকাউন্টস ফাইল আপলোড')}
      />

      {error ? (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          className="rounded-ql outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <ErrorBanner message={error} details={details} locale={locale} />
        </div>
      ) : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {/* Flexible Custom COA Importer (File upload + Excel paste + Column alias preview) */}
      {showImportPanel && canManage ? (
        <section className="rounded-2xl border border-ql-border-strong bg-ql-surface p-4 space-y-3 shadow-ql-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-ql-ink">
              <FileSpreadsheet size={16} className="text-ql-brand" aria-hidden="true" />
              {L('Import Custom Chart of Accounts (CSV / Excel / Paste)', 'নিজস্ব চার্ট অব অ্যাকাউন্টস ইমপোর্ট (CSV / Excel / পেস্ট)')}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="ql-select min-h-9 text-[12.5px]"
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as typeof importMode)}
              >
                <option value="SKIP_EXISTING">{L('Skip duplicate codes (Safe merge)', 'বিদ্যমান কোড বাদ দিন')}</option>
                <option value="UPSERT">{L('Update existing names + add new', 'বিদ্যমান নাম হালনাগাদ + নতুন যোগ')}</option>
                <option value="FAIL_ON_DUPLICATE">{L('Strict (Fail on duplicate code)', 'ডুপ্লিকেট কোড পেলে থামুন')}</option>
              </select>
              <button type="button" onClick={() => fileRef.current?.click()} className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12.5px]">
                <Upload size={13} aria-hidden="true" />
                {L('Upload CSV / XLSX', 'CSV / XLSX দিন')}
              </button>
            </div>
          </div>
          <p className="text-[12.5px] text-ql-ink-muted">
            {L(
              'Flexible header matching supports columns like code, name/account_name, type/category (Asset, Liability, Equity, Income, Expense), sub_category, parent_code, control_subledger, and tax_mapping.',
              'যেকোনো সাধারণ কলাম হেডার যেমন code, account_name, type, sub_category, parent_code স্বয়ংক্রিয়ভাবে শনাক্ত হয়।',
            )}
          </p>
          <textarea
            rows={5}
            className="ql-textarea text-[12.5px]"
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setImportPreview(null);
            }}
            placeholder={'code,name_en,account_type,sub_category,tax_mapping\n5350,Packaging & Consumables,EXPENSE,OPERATING_EXPENSE,vat=STANDARD_15'}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void previewPastedImport(false)}
              disabled={importing || !importText.trim()}
              className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12.5px]"
            >
              {importing ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
              {L('Preview & Validate', 'যাচাই ও প্রিভিউ')}
            </button>
            <button
              type="button"
              onClick={() => void previewPastedImport(true)}
              disabled={importing || (!importText.trim() && !importPreview)}
              className="ql-btn ql-btn-primary min-h-9 px-4 text-[12.5px]"
            >
              <Check size={13} aria-hidden="true" />
              {L('Commit Import', 'ইমপোর্ট নিশ্চিত করুন')}
            </button>
            <button type="button" onClick={() => setShowImportPanel(false)} className="ql-btn ql-btn-ghost min-h-9 px-3 text-[12.5px]">
              {L('Close', 'বন্ধ করুন')}
            </button>
          </div>

          {importPreview ? (
            <div className="rounded-xl border border-ql-border bg-ql-surface-muted/50 p-3 space-y-2 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-3 font-semibold text-ql-ink">
                <span>{L(`Rows: ${importPreview.totalRows}`, `সারি: ${importPreview.totalRows}`)}</span>
                <span className="text-ql-success">{L(`Insert: ${importPreview.insertedCount}`, `নতুন: ${importPreview.insertedCount}`)}</span>
                <span className="text-ql-brand">{L(`Update: ${importPreview.updatedCount}`, `হালনাগাদ: ${importPreview.updatedCount}`)}</span>
                <span className="text-ql-ink-muted">{L(`Skip: ${importPreview.skippedCount}`, `বাদ: ${importPreview.skippedCount}`)}</span>
                {importPreview.errors.length > 0 ? (
                  <span className="text-ql-danger">{L(`Errors: ${importPreview.errors.length}`, `ত্রুটি: ${importPreview.errors.length}`)}</span>
                ) : null}
              </div>
              {importPreview.errors.slice(0, 6).map((err, i) => (
                <p key={i} className="text-ql-danger">
                  Row {err.rowNumber} ({err.code || '—'}): {err.message}
                </p>
              ))}
              {importPreview.previewRows.length > 0 ? (
                <div className="max-h-48 overflow-y-auto border border-ql-border rounded-lg bg-ql-surface">
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-ql-border bg-ql-surface-muted text-ql-ink-muted">
                        <th className="px-2 py-1">{L('Action', 'অ্যাকশন')}</th>
                        <th className="px-2 py-1">{L('Code', 'কোড')}</th>
                        <th className="px-2 py-1">{L('Name', 'নাম')}</th>
                        <th className="px-2 py-1">{L('Type', 'ধরন')}</th>
                        <th className="px-2 py-1">{L('Sub-category', 'উপ-বিভাগ')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importPreview.previewRows.slice(0, 30).map((pr) => (
                        <tr key={`${pr.rowNumber}-${pr.code}`} className="border-b border-ql-border/60">
                          <td className="px-2 py-1 font-semibold">{pr.action}</td>
                          <td className="px-2 py-1 ql-num">{pr.code}</td>
                          <td className="px-2 py-1">{pr.nameEn}</td>
                          <td className="px-2 py-1">{pr.accountType}</td>
                          <td className="px-2 py-1">{pr.subCategory}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-[240px] flex-1">
          <span className="sr-only">{L('Search accounts', 'হিসাব খুঁজুন')}</span>
          <input
            className={INPUT_CLASS}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={L('Filter by code, English/Bangla name, or type…', 'কোড, নাম বা ধরন দিয়ে খুঁজুন…')}
          />
        </label>
        {search.trim() ? (
          <button type="button" onClick={() => setSearch('')} className="ql-btn ql-btn-secondary min-h-9 text-[12px]">
            {L('Clear', 'মুছুন')}
          </button>
        ) : null}
        <span className="ql-badge ql-badge-neutral ql-num text-[12px]">
          {L(`${formatCount(filteredRows.length, numeralScript)} rows`, `${formatCount(filteredRows.length, numeralScript)} সারি`)}
        </span>
      </div>

      {/* Inline Editable Spreadsheet Chart of Accounts */}
      <SpreadsheetGrid
        title={L('Inline Chart of Accounts Sheet', 'ইনলাইন চার্ট অব অ্যাকাউন্টস স্প্রেডশিট')}
        subtitle={L('Edit cells directly or paste columns from Excel', 'সরাসরি ঘরে টাইপ করুন বা এক্সেল থেকে পেস্ট করুন')}
        locale={locale}
        containerRef={containerRef}
        onAddRow={canManage ? () => appendNewRows(1) : undefined}
        onAddMultipleRows={canManage ? (n) => appendNewRows(n) : undefined}
        pasteHint={L('Ctrl+V pastes Code · Name EN · Name BN · Type · Sub-Category · Tax Mapping', 'Ctrl+V দিয়ে কোড ও নাম পেস্ট করুন')}
      >
        <table className="ql-sheet min-w-[1140px]">
          <caption className="sr-only">{L('Chart of accounts spreadsheet', 'চার্ট অব অ্যাকাউন্টস স্প্রেডশিট')}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-10 text-center">#</th>
              <th scope="col" className="w-28">{L('Code', 'কোড')}</th>
              <th scope="col" className="min-w-[200px]">{L('Account Name (EN)', 'হিসাবের নাম (ইংরেজি)')}</th>
              <th scope="col" className="min-w-[170px]">{L('Bangla Name', 'বাংলা নাম')}</th>
              <th scope="col" className="w-32">{L('Type', 'ধরন')}</th>
              <th scope="col" className="w-44">{L('Sub-Category', 'উপ-বিভাগ')}</th>
              <th scope="col" className="w-40">{L('Control', 'কন্ট্রোল')}</th>
              <th scope="col" className="w-36">{L('Parent', 'প্যারেন্ট')}</th>
              <th scope="col" className="w-36">{L('Tax Hint', 'কর ম্যাপিং')}</th>
              <th scope="col" className="w-20 text-center">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="w-16 text-center">{L('Act', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={11} className="ql-sheet-cell-pad py-8 text-center text-[13px] text-ql-ink-muted">
                  {L(
                    'No accounts yet. Click "Pre-load Pack & NBR Tax Links" above or click "+ Add row" to start.',
                    'এখনো কোনো হিসাব নেই। উপরে প্যাক প্রিলোড করুন অথবা "+ সারি যোগ করুন" ক্লিক করুন।',
                  )}
                </td>
              </tr>
            ) : (
              filteredRows.map((row, rIdx) => {
                const isDirty = dirtyKeys.has(row.rowKey);
                const subOpts = SUB_CATEGORY_BY_TYPE[row.accountType] ?? ['OPERATING_EXPENSE'];
                const linkedAccount = row.id ? accountById.get(row.id) : undefined;
                return (
                  <tr
                    key={row.rowKey}
                    className={
                      !row.isActive
                        ? 'opacity-60'
                        : isDirty
                          ? 'bg-ql-brand-soft/15'
                          : ''
                    }
                  >
                    <td className="ql-sheet-rownum">
                      {isDirty ? <span title="Unsaved edit" className="text-ql-brand font-bold">●</span> : rIdx + 1}
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num font-semibold"
                        value={row.code}
                        disabled={!canManage || row.isControl}
                        placeholder="5350"
                        maxLength={24}
                        data-sheet-row={rIdx}
                        data-sheet-col="code"
                        onChange={(e) => updateRowCell(row.rowKey, 'code', e.target.value.toUpperCase())}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'code', e)}
                        onPaste={(e) => handleCellPaste(rIdx, 'code', e)}
                        aria-label={`Row ${rIdx + 1} Code`}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input font-medium"
                        value={row.nameEn}
                        disabled={!canManage}
                        placeholder={L('Account title…', 'হিসাবের নাম…')}
                        maxLength={200}
                        data-sheet-row={rIdx}
                        data-sheet-col="nameEn"
                        onChange={(e) => updateRowCell(row.rowKey, 'nameEn', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'nameEn', e)}
                        onPaste={(e) => handleCellPaste(rIdx, 'nameEn', e)}
                        aria-label={`Row ${rIdx + 1} English name`}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input"
                        value={row.nameBn}
                        disabled={!canManage}
                        placeholder="বাংলা নাম"
                        maxLength={200}
                        data-sheet-row={rIdx}
                        data-sheet-col="nameBn"
                        onChange={(e) => updateRowCell(row.rowKey, 'nameBn', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'nameBn', e)}
                        onPaste={(e) => handleCellPaste(rIdx, 'nameBn', e)}
                        aria-label={`Row ${rIdx + 1} Bangla name`}
                      />
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.accountType}
                        disabled={!canManage || row.isControl}
                        data-sheet-row={rIdx}
                        data-sheet-col="accountType"
                        onChange={(e) => updateRowCell(row.rowKey, 'accountType', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'accountType', e)}
                        aria-label={`Row ${rIdx + 1} Type`}
                      >
                        {ACCOUNT_TYPE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {humanizeEnumLabel(t, locale)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.subCategory}
                        disabled={!canManage || row.isControl}
                        data-sheet-row={rIdx}
                        data-sheet-col="subCategory"
                        onChange={(e) => updateRowCell(row.rowKey, 'subCategory', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'subCategory', e)}
                        aria-label={`Row ${rIdx + 1} Sub-Category`}
                      >
                        {subOpts.map((sub) => (
                          <option key={sub} value={sub}>
                            {humanizeEnumLabel(sub, locale)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {row.isControl ? (
                        <div className="flex items-center gap-1.5 px-2 text-[12px] font-semibold text-ql-warning">
                          <Lock size={12} aria-hidden="true" />
                          <span>{humanizeEnumLabel(row.controlSubledger, locale)}</span>
                        </div>
                      ) : (
                        <select
                          className="ql-sheet-select"
                          value={row.controlSubledger}
                          disabled={!canManage}
                          data-sheet-row={rIdx}
                          data-sheet-col="controlSubledger"
                          onChange={(e) => updateRowCell(row.rowKey, 'controlSubledger', e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(rIdx, 'controlSubledger', e)}
                          aria-label={`Row ${rIdx + 1} Control Subledger`}
                        >
                          {CONTROL_SUBLEDGER_OPTIONS.map((ctl) => (
                            <option key={ctl} value={ctl}>
                              {ctl === 'NONE' ? L('None', 'নেই') : humanizeEnumLabel(ctl, locale)}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.parentId}
                        disabled={!canManage}
                        data-sheet-row={rIdx}
                        data-sheet-col="parentId"
                        onChange={(e) => updateRowCell(row.rowKey, 'parentId', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'parentId', e)}
                        aria-label={`Row ${rIdx + 1} Parent account`}
                      >
                        <option value="">{L('Top level', 'শীর্ষ স্তর')}</option>
                        {accounts
                          .filter((a) => a.id !== row.id)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.nameEn}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input text-[12.5px]"
                        value={row.taxMapping}
                        disabled={!canManage}
                        placeholder="vat=STANDARD_15"
                        data-sheet-row={rIdx}
                        data-sheet-col="taxMapping"
                        onChange={(e) => updateRowCell(row.rowKey, 'taxMapping', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(rIdx, 'taxMapping', e)}
                        onPaste={(e) => handleCellPaste(rIdx, 'taxMapping', e)}
                        aria-label={`Row ${rIdx + 1} Tax mapping`}
                      />
                    </td>
                    <td className="ql-sheet-cell-pad text-center">
                      <span className={`ql-badge text-[12px] ${row.isActive ? 'ql-badge-success' : 'ql-badge-neutral'}`}>
                        {row.isActive ? L('Active', 'সক্রিয়') : L('Inactive', 'নিষ্ক্রিয়')}
                      </span>
                    </td>
                    <td className="text-center ql-sheet-no-ring">
                      {row.isNew ? (
                        <SheetRemoveButton onClick={() => removeNewRow(row.rowKey)} label={L('Discard row', 'সারি বাদ দিন')} />
                      ) : canManage && linkedAccount && !linkedAccount.isControl ? (
                        <button
                          type="button"
                          onClick={() => setConfirmToggle({ account: linkedAccount, isActive: !linkedAccount.isActive })}
                          disabled={busyId === linkedAccount.id}
                          title={linkedAccount.isActive ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
                          aria-label={linkedAccount.isActive ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
                          className="mx-auto grid h-8 w-8 place-items-center rounded-md text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink"
                        >
                          {busyId === linkedAccount.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                        </button>
                      ) : (
                        <span className="text-[12px] text-ql-ink-subtle">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </SpreadsheetGrid>

      <ConfirmDialog
        open={confirmToggle !== null}
        locale={locale}
        tone={confirmToggle?.isActive ? 'brand' : 'danger'}
        title={
          confirmToggle
            ? confirmToggle.isActive
              ? L('Reactivate account', 'হিসাব পুনরায় সক্রিয় করুন')
              : L('Deactivate account', 'হিসাব নিষ্ক্রিয় করুন')
            : ''
        }
        description={
          confirmToggle
            ? confirmToggle.isActive
              ? L(
                  `Reactivate account ${confirmToggle.account.code} — ${confirmToggle.account.nameEn}?`,
                  `হিসাব ${confirmToggle.account.code} — ${confirmToggle.account.nameBn ?? confirmToggle.account.nameEn} পুনরায় সক্রিয় করবেন?`,
                )
              : L(
                  `Deactivate account ${confirmToggle.account.code} — ${confirmToggle.account.nameEn}? Existing history remains untouched.`,
                  `হিসাব ${confirmToggle.account.code} — ${confirmToggle.account.nameBn ?? confirmToggle.account.nameEn} নিষ্ক্রিয় করবেন?`,
                )
            : undefined
        }
        confirmLabel={confirmToggle?.isActive ? L('Reactivate', 'সক্রিয় করুন') : L('Deactivate', 'নিষ্ক্রিয় করুন')}
        loading={confirmToggle !== null && busyId === confirmToggle.account.id}
        onCancel={() => {
          if (!busyId) setConfirmToggle(null);
        }}
        onConfirm={() => void executeToggleActive()}
      />
    </div>
  );
});
