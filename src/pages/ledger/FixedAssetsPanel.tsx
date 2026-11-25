import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Calculator,
  Clock,
  Landmark,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import {
  bdtToPoisha,
  formatPoisha,
  bpsToPercent,
  normalizeDigits,
} from '../../core/money';
import { Dialog } from '../../components/ui/Dialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SheetAutoChip,
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { API_BASE, ApiError } from '../../auth/api';
import { formatDate, dateToday } from './ledgerUi';
import { apiErrorMessage, ErrorBanner, Field, Notice } from '../setup/setupUi';
import { setupApi, type BankAccount, type FiscalPeriod, type SetupAccount } from '../../setup/api';
import {
  ledgerApi,
  type CreateFixedAssetInput,
  type DepreciationMethod,
  type FixedAsset,
  type FixedAssetStatus,
  type FixedAssetSummary,
  type FixedAssetTaxRatePolicy,
  type DepreciationPreview,
  type FixedAssetCategory,
} from '../../ledger/api';

// Register labels and book-life defaults. Tax rates come from the server.
const CATEGORY_DEFAULTS: Record<
  FixedAssetCategory,
  { labelEn: string; labelBn: string; usefulLifeMonths: number; codePrefix: string }
> = {
  BUILDING: {
    labelEn: 'Building & Factory Premises',
    labelBn: 'ভবন ও কারখানা প্রাঙ্গণ',
    usefulLifeMonths: 240, // 20 years
    codePrefix: 'FA-BLD',
  },
  PLANT_MACHINERY: {
    labelEn: 'Plant & Heavy Machinery',
    labelBn: 'যন্ত্রপাতি ও ভারী সরঞ্জাম',
    usefulLifeMonths: 120, // 10 years
    codePrefix: 'FA-PLM',
  },
  OFFICE_EQUIPMENT: {
    labelEn: 'Office Equipment',
    labelBn: 'অফিস সরঞ্জাম',
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-OEQ',
  },
  FURNITURE: {
    labelEn: 'Furniture & Fixtures',
    labelBn: 'আসবাবপত্র ও ফিটিংস',
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-FUR',
  },
  VEHICLES: {
    labelEn: 'Motor Vehicles & Logistics',
    labelBn: 'মোটরযান ও পরিবহন সরঞ্জাম',
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-VEH',
  },
  COMPUTERS: {
    labelEn: 'Computer Hardware & Servers',
    labelBn: 'কম্পিউটার হার্ডওয়্যার ও সার্ভার',
    usefulLifeMonths: 36, // 3 years
    codePrefix: 'FA-CMP',
  },
};

interface BatchAssetRow {
  localId: string;
  assetCode: string;
  nameEn: string;
  assetCategory: FixedAssetCategory;
  acquisitionDate: string;
  originalCostBdt: string;
  salvageValueBdt: string;
  method: DepreciationMethod;
  pastedCategory?: string | undefined;
  pastedDate?: string | undefined;
}

function makeEmptyBatchAssetRow(index: number, category: FixedAssetCategory = 'PLANT_MACHINERY'): BatchAssetRow {
  const prefix = CATEGORY_DEFAULTS[category].codePrefix;
  return {
    localId: `asset-row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    assetCode: `${prefix}-${String(101 + index).padStart(3, '0')}`,
    nameEn: '',
    assetCategory: category,
    acquisitionDate: dateToday(),
    originalCostBdt: '',
    salvageValueBdt: '0.00',
    method: 'STRAIGHT_LINE',
  };
}

function normalizePastedAssetCategory(raw: string): FixedAssetCategory | undefined {
  const normalize = (text: string) => text.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const upper = normalize(raw);
  return (Object.keys(CATEGORY_DEFAULTS) as FixedAssetCategory[]).find((category) => {
    const { labelEn, labelBn } = CATEGORY_DEFAULTS[category];
    return [category, normalize(labelEn), normalize(labelBn)].includes(upper);
  });
}

function isBatchAcquisitionDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeBatchAmount(value: string): string {
  const text = normalizeDigits(value).trim().replace(/^(?:BDT\s*|৳\s*)/i, '');
  const grouped = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$|^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$/;
  return grouped.test(text) ? text.replace(/,/g, '') : text;
}

export function FixedAssetsPanel({
  companyId,
  accounts,
  periods,
  canPost,
  refreshToken,
  onOpenJournal,
  onChanged,
}: {
  companyId: string;
  accounts: SetupAccount[];
  periods: FiscalPeriod[];
  canPost: boolean;
  refreshToken: number;
  onOpenJournal: (journalId: string) => void;
  onChanged?: (message?: string) => void;
}) {
  const { locale, numeralScript, grouping } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const fmtMoney = (poisha: bigint): string =>
    formatPoisha(poisha, { locale, numeral: numeralScript, grouping });

  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [summary, setSummary] = useState<FixedAssetSummary | null>(null);
  const [taxRatePolicy, setTaxRatePolicy] = useState<FixedAssetTaxRatePolicy | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FixedAssetStatus>('ALL');
  const [rollforwardPeriodId, setRollforwardPeriodId] = useState('');
  const rollforwardPeriod = periods.find((period) => period.id === rollforwardPeriodId);

  // Modals
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showDepreciationModal, setShowDepreciationModal] = useState(false);
  const [disposingAsset, setDisposingAsset] = useState<FixedAsset | null>(null);

  // Modal 1 Form: Register Asset
  const [regCategory, setRegCategory] = useState<FixedAssetCategory>('PLANT_MACHINERY');
  const [regCode, setRegCode] = useState('');
  const [regNameEn, setRegNameEn] = useState('');
  const [regNameBn, setRegNameBn] = useState('');
  const [regAcqDate, setRegAcqDate] = useState(dateToday());
  const [regCostBdt, setRegCostBdt] = useState('1000000.00');
  const [voucherId, setVoucherId] = useState('');
  const [openingAsset, setOpeningAsset] = useState(false);
  const [openingAccumulated, setOpeningAccumulated] = useState('');
  const [openingTaxWdv, setOpeningTaxWdv] = useState('');
  const [openingMonths, setOpeningMonths] = useState('');
  const [regSalvageBdt, setRegSalvageBdt] = useState('0.00');
  const [regLifeMonths, setRegLifeMonths] = useState(120);
  const [regMethod, setRegMethod] = useState<DepreciationMethod>('STRAIGHT_LINE');
  const [regDeprRateBps, setRegDeprRateBps] = useState(1000); // 10.00%
  const [taxRateOverride, setTaxRateOverride] = useState('');
  const [regAssetAccountId, setRegAssetAccountId] = useState('');
  const [regAccDepAccountId, setRegAccDepAccountId] = useState('');
  const [regDepExpAccountId, setRegDepExpAccountId] = useState('');

  // Modal 2 Form: Depreciation Run
  const openPeriods = useMemo(() => periods.filter((p) => p.status === 'OPEN'), [periods]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>(openPeriods[0]?.id ?? '');
  const [runDate, setRunDate] = useState<string>(dateToday());
  const [deprPreview, setDeprPreview] = useState<DepreciationPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Modal 3 Form: Asset Disposal
  const [dispDate, setDispDate] = useState(dateToday());
  const [dispProceedsBdt, setDispProceedsBdt] = useState('0.00');
  const [disposalBankAccounts, setDisposalBankAccounts] = useState<BankAccount[] | null>(null);
  const [disposalBankError, setDisposalBankError] = useState<string | null>(null);
  const [dispBankAccountId, setDispBankAccountId] = useState('');
  const [dispGainAccountId, setDispGainAccountId] = useState('');
  const [dispLossAccountId, setDispLossAccountId] = useState('');
  const [dispNotes, setDispNotes] = useState('');

  // Inline Batch Fixed Asset Spreadsheet
  const [showBatchSheet, setShowBatchSheet] = useState(false);
  const [batchRows, setBatchRows] = useState<BatchAssetRow[]>(() => [
    makeEmptyBatchAssetRow(0, 'PLANT_MACHINERY'),
    makeEmptyBatchAssetRow(1, 'COMPUTERS'),
  ]);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchIssues, setBatchIssues] = useState<string[]>([]);

  useEffect(() => {
    if (!disposingAsset || disposingAsset.companyId !== companyId) return;
    let current = true;
    void setupApi.bankAccounts(companyId).then(
      ({ bankAccounts }) => {
        if (current) setDisposalBankAccounts(bankAccounts);
      },
      (err: unknown) => {
        if (current) setDisposalBankError(apiErrorMessage(err));
      },
    );
    return () => {
      current = false;
    };
  }, [companyId, disposingAsset]);

  // Handle category change in New Asset modal
  const handleCategoryChange = (cat: FixedAssetCategory) => {
    setRegCategory(cat);
    const defaults = CATEGORY_DEFAULTS[cat];
    setRegLifeMonths(defaults.usefulLifeMonths);
    if (!regCode || regCode.startsWith('FA-')) {
      const randomSeq = String(Math.floor(Math.random() * 900) + 100);
      setRegCode(`${defaults.codePrefix}-${randomSeq}`);
    }
    // Update straight-line annual rate
    if (defaults.usefulLifeMonths > 0) {
      const annualRateBps = Math.round((120000 / defaults.usefulLifeMonths));
      setRegDeprRateBps(annualRateBps);
    }
  };

  // Load Assets
  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await ledgerApi.fixedAssets(companyId);
      setAssets(response.assets);
      setSummary(response.summary);
      setTaxRatePolicy(response.taxRatePolicy);
    } catch (err) {
      setError(apiErrorMessage(err));
      setAssets([]);
      setSummary(null);
      setTaxRatePolicy(null);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets, refreshToken]);

  const grossCostPoisha = BigInt(summary?.grossCostPoisha ?? 0);
  const accumulatedDeprPoisha = BigInt(summary?.accumulatedDepreciationPoisha ?? 0);
  const kpis = {
    grossCostPoisha,
    accumulatedDeprPoisha,
    carryingAmountPoisha: BigInt(summary?.carryingAmountPoisha ?? 0),
    taxWdvPoisha: BigInt(summary?.taxWdvPoisha ?? 0),
    tempDiffPoisha: BigInt(summary?.temporaryDifferencePoisha ?? 0),
    deprPct: (grossCostPoisha > 0n ? Number((accumulatedDeprPoisha * 10000n) / grossCostPoisha) / 100 : 0).toFixed(1),
    activeCount: summary?.activeAssetCount ?? 0,
    fullyDepreciatedCount: summary?.fullyDepreciatedAssetCount ?? 0,
  };
  const statusLabels: Record<FixedAssetStatus, string> = {
    ACTIVE: L('Active', 'সক্রিয়'),
    FULLY_DEPRECIATED: L('Fully depreciated', 'পূর্ণ অবচয় হয়েছে'),
    DISPOSED: L('Disposed', 'নিষ্পত্তি হয়েছে'),
    WRITTEN_OFF: L('Written off', 'অবলোপন করা হয়েছে'),
  };
  const statusCounts: Record<FixedAssetStatus, number> = {
    ACTIVE: summary?.activeAssetCount ?? 0,
    FULLY_DEPRECIATED: summary?.fullyDepreciatedAssetCount ?? 0,
    DISPOSED: summary?.disposedAssetCount ?? 0,
    WRITTEN_OFF: summary?.writtenOffAssetCount ?? 0,
  };
  const rateFor = (category: FixedAssetCategory, date: string) =>
    taxRatePolicy && date >= taxRatePolicy.effectiveFrom ? taxRatePolicy.ratesBps[category] : undefined;
  const registrationRate = rateFor(regCategory, regAcqDate);

  const balanceSheetAccounts = accounts.filter((account) =>
    account.isActive && account.accountType === 'ASSET' && account.subCategory === 'NON_CURRENT_ASSET' &&
    ['NONE', 'FIXED_ASSETS'].includes(account.controlSubledger));
  const expenseAccounts = accounts.filter((account) =>
    account.isActive && account.accountType === 'EXPENSE' && account.controlSubledger === 'NONE');
  const hasAssetMappings =
    balanceSheetAccounts.some((account) => account.id === regAssetAccountId) &&
    balanceSheetAccounts.some((account) => account.id === regAccDepAccountId) &&
    regAssetAccountId !== regAccDepAccountId &&
    expenseAccounts.some((account) => account.id === regDepExpAccountId);
  const assetAccountFields = [
    { label: L('Asset cost account', 'সম্পদের ক্রয়মূল্যের হিসাব'), options: balanceSheetAccounts,
      value: regAssetAccountId, setValue: setRegAssetAccountId },
    { label: L('Accumulated depreciation account', 'সঞ্চিত অবচয়ের হিসাব'),
      options: balanceSheetAccounts.filter((account) => account.id !== regAssetAccountId),
      value: regAccDepAccountId, setValue: setRegAccDepAccountId },
    { label: L('Depreciation expense account', 'অবচয় ব্যয়ের হিসাব'), options: expenseAccounts,
      value: regDepExpAccountId, setValue: setRegDepExpAccountId },
  ].map(({ label, options, value, setValue }) => (
    <Field key={label} label={label} required>
      <select value={value} onChange={(event) => setValue(event.target.value)}
        className="ql-select w-full text-[12px]" required disabled={batchSaving || busy}>
        <option value="">{L('Select an account', 'একটি হিসাব নির্বাচন করুন')}</option>
        {options.map((account) => (
          <option key={account.id} value={account.id}>{account.code} - {account.nameEn}</option>
        ))}
      </select>
    </Field>
  ));

  // Filtered asset list
  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      if (statusFilter !== 'ALL' && asset.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && asset.assetCategory !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const codeMatch = asset.assetCode.toLowerCase().includes(q);
        const nameEnMatch = asset.nameEn.toLowerCase().includes(q);
        const nameBnMatch = asset.nameBn?.toLowerCase().includes(q) ?? false;
        if (!codeMatch && !nameEnMatch && !nameBnMatch) return false;
      }
      return true;
    });
  }, [assets, statusFilter, categoryFilter, searchQuery]);

  // Action: Register New Asset
  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const costPoisha = bdtToPoisha(regCostBdt);
      const salvagePoisha = bdtToPoisha(regSalvageBdt);
      if (costPoisha <= 0n) {
        throw new Error(L('Original cost must be greater than zero.', 'মূল ক্রয়মূল্য শূন্যের বেশি হতে হবে।'));
      }
      if (salvagePoisha > costPoisha) {
        throw new Error(L('Salvage value cannot exceed original cost.', 'অবশেষ মূল্য মূল ক্রয়মূল্যের চেয়ে বেশি হতে পারে না।'));
      }
      if (!regCode.trim()) {
        throw new Error(L('Asset code is required.', 'সম্পদ কোড আবশ্যক।'));
      }
      if (!regNameEn.trim()) {
        throw new Error(L('Asset name (English) is required.', 'সম্পদের নাম (ইংরেজি) আবশ্যক।'));
      }

      const input: CreateFixedAssetInput = {
        assetCode: regCode.trim(),
        nameEn: regNameEn.trim(),
        nameBn: regNameBn.trim() || null,
        assetCategory: regCategory,
        acquisitionDate: regAcqDate,
        originalCostBdt: regCostBdt,
        ...(voucherId.trim() ? { voucherJournalId: voucherId.trim() } : {}),
        ...(openingAsset ? { opening: { accumulatedBdt: normalizeBatchAmount(openingAccumulated),
          taxWdvBdt: normalizeBatchAmount(openingTaxWdv), monthsDepreciated: Number(openingMonths) } } : {}),
        salvageValueBdt: regSalvageBdt,
        usefulLifeMonths: regLifeMonths,
        depreciationMethod: regMethod,
        depreciationRateBps: regDeprRateBps,
        ...(taxRateOverride.trim() ? { taxWdvRateBps: Number(taxRateOverride) } : {}),
        assetAccountId: regAssetAccountId,
        accumulatedDepreciationAccountId: regAccDepAccountId,
        depreciationExpenseAccountId: regDepExpAccountId,
      };

      await ledgerApi.createFixedAsset(companyId, input);
      setVoucherId('');
      setOpeningAsset(false);
      setOpeningAccumulated('');
      setOpeningTaxWdv('');
      setOpeningMonths('');
      await loadAssets();

      setShowRegisterModal(false);
      setFeedback(L(`Registered fixed asset ${input.assetCode} successfully.`, `স্থায়ী সম্পদ ${input.assetCode} সফলভাবে নিবন্ধিত হয়েছে।`));
      onChanged?.(L(`Fixed asset ${input.assetCode} registered`, `স্থায়ী সম্পদ ${input.assetCode} নিবন্ধিত হয়েছে`));
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const updateBatchRow = useCallback((idx: number, patch: Partial<BatchAssetRow>) => {
    setBatchRows((prev) =>
      prev.map((row, rowIdx) => {
        if (rowIdx !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.assetCategory && patch.assetCategory !== row.assetCategory) {
          const oldPrefix = CATEGORY_DEFAULTS[row.assetCategory].codePrefix;
          const newPrefix = CATEGORY_DEFAULTS[patch.assetCategory].codePrefix;
          if (!row.assetCode.trim() || row.assetCode.startsWith(oldPrefix)) {
            next.assetCode = `${newPrefix}-${String(101 + idx).padStart(3, '0')}`;
          }
        }
        return next;
      }),
    );
  }, []);

  const addBatchRow = useCallback(() => {
    setBatchRows((prev) => [...prev, makeEmptyBatchAssetRow(prev.length)]);
  }, []);

  const batchNav = useSpreadsheetNavigation({
    rowCount: batchRows.length,
    onAddRow: () => { if (!batchSaving) addBatchRow(); },
    onFillDownCell: (fromRow, col) => {
      if (batchSaving) return;
      const src = batchRows[fromRow];
      if (!src) return;
      if (col === 'category') {
        updateBatchRow(fromRow + 1, { assetCategory: src.assetCategory, pastedCategory: src.pastedCategory });
      } else if (col === 'acqDate') {
        updateBatchRow(fromRow + 1, { acquisitionDate: src.acquisitionDate, pastedDate: src.pastedDate });
      } else if (col === 'cost') {
        updateBatchRow(fromRow + 1, { originalCostBdt: src.originalCostBdt });
      } else if (col === 'salvage') {
        updateBatchRow(fromRow + 1, { salvageValueBdt: src.salvageValueBdt });
      } else if (col === 'method') {
        updateBatchRow(fromRow + 1, { method: src.method });
      }
    },
    onPasteRows: (matrix, startRow) => {
      if (batchSaving) return;
      setBatchRows((prev) => {
        const next = [...prev];
        while (next.length < startRow + matrix.length) {
          next.push(makeEmptyBatchAssetRow(next.length));
        }
        matrix.forEach((cols, offset) => {
          const r = next[startRow + offset]!;
          const [code, name, catRaw, acqDate, costRaw, salvageRaw] = cols;
          const nextCat = catRaw === undefined ? r.assetCategory : normalizePastedAssetCategory(catRaw);
          const date = acqDate === undefined ? r.acquisitionDate : normalizeDigits(acqDate.trim());
          next[startRow + offset] = {
            ...r,
            assetCode: code?.trim() ?? r.assetCode,
            nameEn: name?.trim() ?? r.nameEn,
            assetCategory: nextCat ?? r.assetCategory,
            pastedCategory: catRaw === undefined ? r.pastedCategory : nextCat ? undefined : catRaw.trim(),
            acquisitionDate: isBatchAcquisitionDate(date) ? date : '',
            pastedDate: acqDate === undefined ? r.pastedDate : isBatchAcquisitionDate(date) ? undefined : date,
            originalCostBdt: costRaw === undefined ? r.originalCostBdt : normalizeBatchAmount(costRaw),
            salvageValueBdt: salvageRaw === undefined ? r.salvageValueBdt : normalizeBatchAmount(salvageRaw),
          };
        });
        return next;
      });
    },
  });

  const handleSaveBatchAssets = async () => {
    if (batchSaving || !hasAssetMappings) return;
    setError(null);
    setFeedback(null);
    setBatchIssues([]);
    const amountPattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/;
    const codes = new Set<string>();
    const jobs: { row: BatchAssetRow; input: CreateFixedAssetInput }[] = [];
    const issues: string[] = [];
    batchRows.forEach((row, index) => {
      const assetCode = row.assetCode.trim();
      const nameEn = row.nameEn.trim();
      const cost = normalizeBatchAmount(row.originalCostBdt);
      const salvage = normalizeBatchAmount(row.salvageValueBdt) || '0';
      if (!nameEn && !cost && row.pastedCategory === undefined && row.pastedDate === undefined) return;
      const prefix = L('Row', 'সারি') + ' ' + (index + 1);
      const errors: string[] = [];
      if (!assetCode || assetCode.length > 60 || codes.has(assetCode)) {
        errors.push(L('Enter a unique asset code (1–60 characters).', 'পৃথক সম্পদ কোড লিখুন (১–৬০ অক্ষর)।'));
      }
      codes.add(assetCode);
      if (!nameEn || nameEn.length > 200) {
        errors.push(L('Enter an asset name (1–200 characters).', 'সম্পদের নাম লিখুন (১–২০০ অক্ষর)।'));
      }
      if (row.pastedCategory !== undefined) {
        errors.push(L('Select a valid category.', 'সঠিক শ্রেণি নির্বাচন করুন।'));
      }
      if (!isBatchAcquisitionDate(row.acquisitionDate) || rateFor(row.assetCategory, row.acquisitionDate) === undefined) {
        errors.push(L('Enter a valid acquisition date covered by the rate policy.', 'হার নীতির আওতায় পড়ে এমন সঠিক ক্রয়ের তারিখ লিখুন।'));
      }
      if (!amountPattern.test(cost) || !amountPattern.test(salvage) || bdtToPoisha(salvage) >= bdtToPoisha(cost)) {
        errors.push(L('Enter a positive cost and a lower, non-negative salvage value.', 'ধনাত্মক ক্রয়মূল্য ও তার চেয়ে কম, অঋণাত্মক অবশেষ মূল্য লিখুন।'));
      }
      if (errors.length > 0) {
        issues.push(prefix + ' · ' + errors.join(' '));
        return;
      }
      const { usefulLifeMonths } = CATEGORY_DEFAULTS[row.assetCategory];
      jobs.push({ row, input: {
        importRow: true,
        assetCode,
        nameEn,
        assetCategory: row.assetCategory,
        acquisitionDate: row.acquisitionDate,
        originalCostBdt: cost,
        salvageValueBdt: salvage,
        usefulLifeMonths,
        depreciationMethod: row.method,
        depreciationRateBps: Math.round(120000 / usefulLifeMonths),
        assetAccountId: regAssetAccountId,
        accumulatedDepreciationAccountId: regAccDepAccountId,
        depreciationExpenseAccountId: regDepExpAccountId,
      } });
    });
    if (issues.length > 0) {
      setBatchIssues(issues);
      return;
    }
    if (jobs.length === 0) {
      setError(L('Enter at least one asset name and original cost.', 'কমপক্ষে একটি সম্পদের নাম ও ক্রয়মূল্য লিখুন।'));
      return;
    }

    setBatchSaving(true);
    const committed = new Set<string>();
    try {
      for (const { row, input } of jobs) {
        try {
          await ledgerApi.createFixedAsset(companyId, input);
          committed.add(row.localId);
        } catch (err) {
          const rejected = err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408;
          const pending = jobs.length - committed.size - 1;
          const state = rejected ? L('rejected', 'প্রত্যাখ্যাত') : L('unconfirmed', 'অনিশ্চিত');
          setBatchIssues([
            L(
              'Committed ' + committed.size + ' · ' + input.assetCode + ' ' + state + ' · Pending ' + pending,
              'সংরক্ষিত ' + committed.size + ' · ' + input.assetCode + ' ' + state + ' · অপেক্ষমাণ ' + pending,
            ),
            apiErrorMessage(err, locale),
            rejected
              ? L('Correct the rejected row and retry.', 'প্রত্যাখ্যাত সারি সংশোধন করে আবার চেষ্টা করুন।')
              : L('Retry with the same asset code and values to recover the result.', 'ফলাফল পেতে একই সম্পদ কোড ও তথ্য দিয়ে আবার চেষ্টা করুন।'),
          ]);
          return;
        }
      }
      setBatchRows([makeEmptyBatchAssetRow(assets.length + committed.size)]);
      setShowBatchSheet(false);
      const msg = L(
        'Confirmed ' + committed.size + ' fixed asset registrations.',
        committed.size + 'টি স্থায়ী সম্পদের নিবন্ধন নিশ্চিত হয়েছে।',
      );
      setFeedback(msg);
      onChanged?.(msg);
    } finally {
      if (committed.size > 0) {
        setBatchRows((prev) => prev.filter((r) => !committed.has(r.localId)));
        await loadAssets();
      }
      setBatchSaving(false);
    }
  };

  const openDepreciationPeriod = openPeriods.find((period) => period.id === selectedPeriodId);
  const validRunDate = Boolean(openDepreciationPeriod && runDate === openDepreciationPeriod.endDate);
  const handlePreviewDepreciation = async () => {
    if (!validRunDate) return;
    setError(null);
    setDeprPreview(null);
    setPreviewLoading(true);
    try {
      setDeprPreview(await ledgerApi.previewDepreciation(companyId, { periodId: selectedPeriodId, runDate }));
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecuteDepreciationRun = async () => {
    if (!deprPreview || !validRunDate) return;
    setBusy(true);
    setError(null);
    try {
      const res = await ledgerApi.runDepreciation(companyId, {
        periodId: selectedPeriodId,
        runDate,
        previewToken: deprPreview.previewToken,
      });

      setShowDepreciationModal(false);
      const totalPoisha = BigInt(res.totalDepreciationPoisha);
      const message = res.run.status === 'NO_ACTIVITY'
        ? L('No depreciation activity recorded for this period.', 'এই মেয়াদে অবচয় কার্যক্রম নেই বলে নথিভুক্ত হয়েছে।')
        : res.journalIds.length === 0
          ? L('Tax depreciation recorded.', 'কর অবচয় নথিভুক্ত হয়েছে।')
          : L(`Posted ${formatPoisha(totalPoisha)} to the GL across ${res.journalIds.length} journal(s).`,
            `${res.journalIds.length}টি জার্নালে ${formatPoisha(totalPoisha)} লেজারে পোস্ট হয়েছে।`);
      setFeedback(message);
      onChanged?.(message);
      await loadAssets();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DEPRECIATION_PREVIEW_CHANGED') setDeprPreview(null);
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const normalizedDisposalProceeds = normalizeDigits(dispProceedsBdt).trim();
  const validDisposalProceeds = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(normalizedDisposalProceeds);

  // Preview for Asset Disposal Modal
  const disposalPreview = useMemo(() => {
    if (!disposingAsset) return null;
    const originalCost = BigInt(disposingAsset.originalCostPoisha);
    const accumulatedDepr = BigInt(disposingAsset.accumulatedDepreciationPoisha);
    const carryingAmount = originalCost - accumulatedDepr;
    const taxWdv = BigInt(disposingAsset.taxWdvPoisha);
    const proceeds = validDisposalProceeds ? bdtToPoisha(normalizedDisposalProceeds) : 0n;

    const netDifference = proceeds - carryingAmount;
    const isGain = netDifference >= 0n;
    const gainAmount = isGain ? netDifference : 0n;
    const lossAmount = !isGain ? -netDifference : 0n;

    // NBR ITA 2023 Section 57 Balancing Charge & Capital Gain
    let balancingCharge = 0n;
    let capitalGain = 0n;
    if (proceeds > taxWdv) {
      const taxSurplus = proceeds - taxWdv;
      const maxBalancingCharge = originalCost - taxWdv;
      balancingCharge = taxSurplus > maxBalancingCharge ? maxBalancingCharge : taxSurplus;
      if (proceeds > originalCost) {
        capitalGain = proceeds - originalCost;
      }
    }

    // Double Entry Check
    const totalDebits = proceeds + accumulatedDepr + lossAmount;
    const totalCredits = originalCost + gainAmount;
    const isBalanced = totalDebits === totalCredits && totalDebits > 0n;

    return {
      originalCost,
      accumulatedDepr,
      carryingAmount,
      taxWdv,
      proceeds,
      netDifference,
      isGain,
      gainAmount,
      lossAmount,
      balancingCharge,
      capitalGain,
      totalDebits,
      totalCredits,
      isBalanced,
    };
  }, [disposingAsset, normalizedDisposalProceeds, validDisposalProceeds]);

  const settlementAccounts = disposalBankAccounts?.filter(
    (bank) =>
      bank.status === 'ACTIVE' &&
      accounts.some(
        (gl) => gl.id === bank.glAccountId && gl.isActive && gl.accountType === 'ASSET' && gl.controlSubledger === 'BANK_MFS',
      ),
  );
  const selectedSettlement = settlementAccounts?.find((bank) => bank.id === dispBankAccountId);
  const resultAccounts = accounts.filter(
    (account) =>
      account.isActive &&
      account.controlSubledger === 'NONE' &&
      account.id !== disposingAsset?.depreciationExpenseAccountId &&
      account.accountType === (disposalPreview?.isGain ? 'REVENUE' : 'EXPENSE'),
  );
  const selectedResultId = disposalPreview?.isGain ? dispGainAccountId : dispLossAccountId;
  const canConfirmDisposal = Boolean(
    disposingAsset?.companyId === companyId &&
      selectedSettlement &&
      disposalPreview &&
      validDisposalProceeds &&
      (disposalPreview.netDifference === 0n || resultAccounts.some((account) => account.id === selectedResultId)),
  );

  // Action: Execute Asset Disposal
  const handleExecuteDisposal = async () => {
    if (!disposingAsset || !disposalPreview || !selectedSettlement || !canConfirmDisposal) return;
    setBusy(true);
    setError(null);
    try {
      const proceeds = bdtToPoisha(dispProceedsBdt || '0');
      if (proceeds < 0n) {
        throw new Error(L('Proceeds cannot be negative.', 'বিক্রয়লব্ধ অর্থ ঋণাত্মক হতে পারে না।'));
      }

      await ledgerApi.disposeFixedAsset(companyId, disposingAsset.id, {
        disposalDate: dispDate,
        proceedsBdt: normalizedDisposalProceeds,
        bankAccountId: selectedSettlement.id,
        ...(disposalPreview.netDifference > 0n ? { gainAccountId: dispGainAccountId } : {}),
        ...(disposalPreview.netDifference < 0n ? { lossAccountId: dispLossAccountId } : {}),
        notes: dispNotes,
      });

      await loadAssets();

      setDisposingAsset(null);
      setFeedback(
        L(
          `Asset ${disposingAsset.assetCode} derecognized and disposed per IAS 16.68.`,
          `আইএএস ১৬.৬৮ অনুসারে সম্পদ ${disposingAsset.assetCode} অবমুক্ত ও নিষ্পত্তি করা হয়েছে।`,
        ),
      );
      onChanged?.(L(`Fixed asset ${disposingAsset.assetCode} disposed`, `স্থায়ী সম্পদ ${disposingAsset.assetCode} নিষ্পত্তি করা হয়েছে`));
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & KPI Strip (flat layout without nested bordered cards) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
              {L('Fixed Assets & Depreciation', 'স্থায়ী সম্পদ ও অবচয়')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'IAS 16 & ITA 2023 Third Schedule: deterministic BigInt poisha book depreciation halting strictly at salvage value, alongside parallel NBR Written Down Value (WDV) tax calculations feeding IAS 12 Deferred Tax.',
                'আইএএস ১৬ ও আয়কর আইন ২০২৩ তৃতীয় তফসিল: অবশেষ মূল্যে সুনির্দিষ্টভাবে অবচয় বন্ধের সাথে নির্ভুল পূর্ণসংখ্যা পয়সা বই-অবচয় এবং আইএএস ১২ স্থগিত করের জন্য সমান্তরাল কর ডব্লিউডিভি হিসাব।',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAssets()}
              disabled={loading || busy}
              className="ql-btn ql-btn-secondary ql-btn-sm"
              title={L('Refresh fixed assets register', 'স্থায়ী সম্পদ রেজিস্টার রিফ্রেশ করুন')}
            >
              <RefreshCw size={14} aria-hidden className={loading ? 'animate-spin' : ''} />
              {L('Refresh', 'রিফ্রেশ')}
            </button>
            {canPost ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setDeprPreview(null);
                    const period = openPeriods.find((item) => item.id === selectedPeriodId) ?? openPeriods[0];
                    setSelectedPeriodId(period?.id ?? '');
                    setRunDate(period?.endDate ?? '');
                    setShowDepreciationModal(true);
                  }}
                  disabled={loading || busy || previewLoading || kpis.activeCount === 0}
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                >
                  <Calculator size={14} aria-hidden />
                  {L('Monthly Depreciation Run', 'মাসিক অবচয় পোস্টিং')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setShowBatchSheet((prev) => !prev);
                  }}
                  disabled={loading || busy}
                  className={`ql-btn ql-btn-sm ${showBatchSheet ? 'ql-btn-primary' : 'ql-btn-secondary'}`}
                >
                  <Plus size={14} aria-hidden />
                  {L('Batch Sheet Entry', 'স্প্রেডশিট ব্যাচ এন্ট্রি')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    handleCategoryChange('PLANT_MACHINERY');
                    setShowRegisterModal(true);
                  }}
                  disabled={loading || busy}
                  className="ql-btn ql-btn-primary ql-btn-sm"
                >
                  <Plus size={14} aria-hidden />
                  {L('Detailed Asset Modal', 'একক বিস্তারিত নিবন্ধন')}
                </button>
              </>
            ) : null}
          </div>
        </div>

        {error && !showRegisterModal && !showDepreciationModal && !disposingAsset ? (
          <ErrorBanner message={error} />
        ) : null}

        {feedback ? <Notice message={feedback} tone="success" /> : null}

        {/* 4-Card KPI Summary Strip */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {/* Card 1: Gross Fixed Assets */}
          <div className="ql-apple-card ql-card-pad">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[12px] font-medium text-ql-ink-muted">
                  {L('Gross Assets at Cost', 'মোট সম্পদ ক্রয়মূল্য')}
                </span>
                <p className="ql-num mt-1.5 text-[20px] font-semibold text-ql-ink">
                  {fmtMoney(kpis.grossCostPoisha)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
                <Landmark size={16} />
              </span>
            </div>
            <p className="mt-2 text-[12px] text-ql-ink-muted">
              {L(`${kpis.activeCount} active / ${kpis.fullyDepreciatedCount} fully depreciated`, `${kpis.activeCount} সক্রিয় / ${kpis.fullyDepreciatedCount} পূর্ণ অবচয় হয়েছে`)}
            </p>
          </div>

          {/* Card 2: Accumulated Depreciation */}
          <div className="ql-apple-card ql-card-pad">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[12px] font-medium text-ql-ink-muted">
                  {L('Accumulated Depreciation', 'পুঞ্জীভূত অবচয়')}
                </span>
                <p className="ql-num mt-1.5 text-[20px] font-semibold text-ql-warning">
                  {fmtMoney(kpis.accumulatedDeprPoisha)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning" aria-hidden="true">
                <Clock size={16} />
              </span>
            </div>
            <p className="mt-2 text-[12px] text-ql-ink-muted">
              {L(`${kpis.deprPct}% of gross value depreciated`, `মোট মূল্যের ${kpis.deprPct}% অবচিত হয়েছে`)}
            </p>
          </div>

          {/* Card 3: IAS 16 Net Carrying Amount */}
          <div className="ql-apple-card ql-card-pad">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[12px] font-medium text-ql-ink-muted">
                  {L('IAS 16 Net Carrying Amount', 'আইএএস ১৬ নিট বহিমূল্য')}
                </span>
                <p className="ql-num mt-1.5 text-[20px] font-semibold text-ql-success">
                  {fmtMoney(kpis.carryingAmountPoisha)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
                <Scale size={16} />
              </span>
            </div>
            <p className="mt-2 text-[12px] text-ql-ink-muted">
              {L('Recognized in GL Balance Sheet', 'সাধারণ লেজার ব্যালেন্স শিটে প্রদর্শিত')}
            </p>
          </div>

          {/* Card 4: ITA 2023 Tax WDV & Temporary Difference */}
          <div className="ql-apple-card ql-card-pad">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[12px] font-medium text-ql-ink-muted">
                  {L('ITA 2023 Tax WDV', 'আয়কর ২০২৩ কর ডব্লিউডিভি')}
                </span>
                <p className="ql-num mt-1.5 text-[20px] font-semibold text-ql-info">
                  {fmtMoney(kpis.taxWdvPoisha)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control bg-ql-info-soft text-ql-info" aria-hidden="true">
                <ShieldCheck size={16} />
              </span>
            </div>
            <p className="mt-2 text-[12px] text-ql-ink-muted">
              {L('Diff (IAS 12): ', 'ব্যবধান (আইএএস ১২): ')}
              <span className="ql-num font-medium text-ql-ink">
                {fmtMoney(kpis.tempDiffPoisha)}
              </span>
            </p>
          </div>
        </div>
      </section>

      {canPost && showBatchSheet ? (
        <SpreadsheetGrid
          locale={locale}
          containerRef={batchNav.containerRef}
          title={L('Batch Fixed Asset Sheet', 'ব্যাচ স্থায়ী সম্পদ শিট')}
          subtitle={L('Select the GL accounts for all rows. Keep the same asset codes when retrying.', 'সব সারির জিএল হিসাব নির্বাচন করুন। আবার চেষ্টা করলে একই সম্পদ কোড রাখুন।')}
          {...(!batchSaving ? { onAddRow: addBatchRow } : {})}
          addRowLabel={L('Add Asset Row', 'নতুন সারি')}
          {...(!batchSaving ? { onAddMultipleRows: (count: number) => {
            setBatchRows((prev) => [
              ...prev,
              ...Array.from({ length: count }, (_, i) => makeEmptyBatchAssetRow(prev.length + i)),
            ]);
          } } : {})}
          pasteHint={L(
            'Paste from Excel: Code | Asset Name | Category | YYYY-MM-DD | Cost | Salvage · Alt+D fills down',
            'এক্সেল পেস্ট: কোড | নাম | শ্রেণি | তারিখ | ক্রয়মূল্য | অবশেষ · Alt+D নিচে কপি',
          )}
          toolbarRight={
            <button
              type="button"
              onClick={() => void handleSaveBatchAssets()}
              disabled={batchSaving || busy || !hasAssetMappings}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              <Save size={14} aria-hidden />
              {batchSaving ? L('Saving Batch…', 'সংরক্ষণ হচ্ছে…') : L('Save Batch Assets', 'ব্যাচ সম্পদ সংরক্ষণ')}
            </button>
          }
        >
          {batchIssues.length > 0 ? (
            <div className="space-y-2 p-3">
              {batchIssues.map((message, index) => <ErrorBanner key={index} message={message} locale={locale} />)}
            </div>
          ) : null}
          <fieldset disabled={batchSaving} className="min-w-0">
          <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-3">{assetAccountFields}</div>
          <table className="ql-sheet min-w-[980px]">
            <thead>
              <tr>
                <th className="w-9 text-center">#</th>
                <th className="w-32">{L('Asset Code', 'সম্পদ কোড')}</th>
                <th className="min-w-[200px]">{L('Asset Name (EN)', 'সম্পদের নাম')}</th>
                <th className="w-52">{L('ITA 2023 Class', 'আয়কর ২০২৩ শ্রেণি')}</th>
                <th className="w-32">{L('Acq. Date', 'তারিখ')}</th>
                <th className="w-28">{L('Method', 'পদ্ধতি')}</th>
                <th className="w-32 text-right">{L('Cost (BDT)', 'ক্রয়মূল্য')}</th>
                <th className="w-28 text-right">{L('Salvage', 'অবশেষ')}</th>
                <th className="w-36">{L('Tax WDV rate', 'কর অবচয়ের হার')}</th>
                <th className="w-10 text-center" />
              </tr>
            </thead>
            <tbody>
              {batchRows.map((row, idx) => {
                const rate = rateFor(row.assetCategory, row.acquisitionDate);
                return (
                  <tr key={row.localId}>
                    <td className="ql-sheet-rownum">{idx + 1}</td>
                    <td>
                      <input
                        type="text"
                        value={row.assetCode}
                        onChange={(e) => updateBatchRow(idx, { assetCode: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="code"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'code', e)}
                        onPaste={(e) => batchNav.handleCellPaste(idx, 'code', e)}
                        className="ql-sheet-input ql-num"
                        placeholder="FA-PLM-101"
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={row.nameEn}
                        onChange={(e) => updateBatchRow(idx, { nameEn: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="name"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'name', e)}
                        onPaste={(e) => batchNav.handleCellPaste(idx, 'name', e)}
                        className="ql-sheet-input"
                        placeholder={L('e.g. CNC Milling Unit', 'উদাহরণ: সিএনসি মেশিন')}
                      />
                    </td>
                    <td>
                      <select
                        value={row.pastedCategory === undefined ? row.assetCategory : ''}
                        aria-invalid={row.pastedCategory !== undefined}
                        onChange={(e) => updateBatchRow(idx, { assetCategory: e.target.value as FixedAssetCategory, pastedCategory: undefined })}
                        data-sheet-row={idx}
                        data-sheet-col="category"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'category', e)}
                        className="ql-sheet-select"
                      >
                        {row.pastedCategory !== undefined ? (
                          <option value="" disabled>{row.pastedCategory || L('Select a category', 'শ্রেণি নির্বাচন করুন')}</option>
                        ) : null}
                        {Object.entries(CATEGORY_DEFAULTS).map(([key, meta]) => (
                          <option key={key} value={key}>
                            {localized(locale, meta.labelEn, meta.labelBn)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <input
                        type="date"
                        value={row.acquisitionDate}
                        aria-invalid={row.pastedDate !== undefined}
                        title={row.pastedDate}
                        onChange={(e) => updateBatchRow(idx, { acquisitionDate: e.target.value, pastedDate: undefined })}
                        data-sheet-row={idx}
                        data-sheet-col="acqDate"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'acqDate', e)}
                        className="ql-sheet-input ql-num"
                      />
                    </td>
                    <td>
                      <select
                        value={row.method}
                        onChange={(e) => updateBatchRow(idx, { method: e.target.value as DepreciationMethod })}
                        data-sheet-row={idx}
                        data-sheet-col="method"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'method', e)}
                        className="ql-sheet-select"
                      >
                        <option value="STRAIGHT_LINE">{L('Straight Line', 'সরলরৈখিক')}</option>
                        <option value="REDUCING_BALANCE">{L('Reducing Bal.', 'ক্রমহ্রাসমান')}</option>
                      </select>
                    </td>
                    <td>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.originalCostBdt}
                        onChange={(e) => updateBatchRow(idx, { originalCostBdt: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="cost"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'cost', e)}
                        onPaste={(e) => batchNav.handleCellPaste(idx, 'cost', e)}
                        className="ql-sheet-input ql-num text-right"
                        placeholder="0.00"
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.salvageValueBdt}
                        onChange={(e) => updateBatchRow(idx, { salvageValueBdt: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="salvage"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'salvage', e)}
                        onPaste={(e) => batchNav.handleCellPaste(idx, 'salvage', e)}
                        className="ql-sheet-input ql-num text-right"
                        placeholder="0.00"
                      />
                    </td>
                    <td className="ql-sheet-cell-pad text-[12px] text-ql-ink-muted">
                      <SheetAutoChip
                        label={rate === undefined ? L('Rate required', 'হার প্রয়োজন') : bpsToPercent(rate)}
                      />
                    </td>
                    <td className="text-center">
                      <SheetRemoveButton
                        onClick={() => setBatchRows((prev) => prev.filter((r) => r.localId !== row.localId))}
                        disabled={batchRows.length <= 1}
                        label={L('Remove row', 'সারি মুছুন')}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </fieldset>
        </SpreadsheetGrid>
      ) : null}

      {/* Fixed Asset Register Table */}
      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[220px]">
                <span className="sr-only">{L('Search fixed assets', 'স্থায়ী সম্পদ অনুসন্ধান')}</span>
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-subtle" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={L('Search code or name…', 'কোড বা নাম অনুসন্ধান…')}
                  className="ql-input min-h-9 w-full pl-8 text-[13px]"
                />
              </label>
              <label className="block">
                <span className="sr-only">{L('Filter by category', 'শ্রেণি অনুযায়ী ফিল্টার')}</span>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="ql-select min-h-9 text-[13px]"
                >
                  <option value="ALL">{L('All Categories', 'সকল শ্রেণি')}</option>
                  <option value="BUILDING">{L(CATEGORY_DEFAULTS.BUILDING.labelEn, CATEGORY_DEFAULTS.BUILDING.labelBn)}</option>
                  <option value="PLANT_MACHINERY">{L(CATEGORY_DEFAULTS.PLANT_MACHINERY.labelEn, CATEGORY_DEFAULTS.PLANT_MACHINERY.labelBn)}</option>
                  <option value="OFFICE_EQUIPMENT">{L(CATEGORY_DEFAULTS.OFFICE_EQUIPMENT.labelEn, CATEGORY_DEFAULTS.OFFICE_EQUIPMENT.labelBn)}</option>
                  <option value="FURNITURE">{L(CATEGORY_DEFAULTS.FURNITURE.labelEn, CATEGORY_DEFAULTS.FURNITURE.labelBn)}</option>
                  <option value="VEHICLES">{L(CATEGORY_DEFAULTS.VEHICLES.labelEn, CATEGORY_DEFAULTS.VEHICLES.labelBn)}</option>
                  <option value="COMPUTERS">{L(CATEGORY_DEFAULTS.COMPUTERS.labelEn, CATEGORY_DEFAULTS.COMPUTERS.labelBn)}</option>
                </select>
              </label>
              <label className="block">
                <span className="sr-only">{L('Filter by status', 'অবস্থা অনুযায়ী ফিল্টার')}</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | FixedAssetStatus)}
                  className="ql-select min-h-9 text-[13px]"
                >
                  <option value="ALL">{L('All Statuses', 'সকল অবস্থা')}</option>
                  {Object.entries(statusLabels).map(([status, label]) => (
                    <option key={status} value={status}>{label} ({statusCounts[status as FixedAssetStatus]})</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select className="ql-select min-h-9 text-[13px]" value={rollforwardPeriodId}
                aria-label={L('Rollforward period', 'সম্পদের জের বিবরণীর মেয়াদ')}
                onChange={(event) => setRollforwardPeriodId(event.target.value)}>
                <option value="">{L('Select export period', 'রপ্তানির মেয়াদ নির্বাচন করুন')}</option>
                {periods.map((period) => <option key={period.id} value={period.id}>{period.code}</option>)}
              </select>
              {rollforwardPeriod ? (
                <a className="ql-btn ql-btn-secondary ql-btn-sm"
                  href={`${API_BASE}/companies/${companyId}/fixed-assets/rollforward?from=${rollforwardPeriod.startDate}&to=${rollforwardPeriod.endDate}&format=csv`}>
                  {L('Download Rollforward', 'জের বিবরণী ডাউনলোড করুন')}
                </a>
              ) : null}
              <span className="ql-num text-[12px] text-ql-ink-muted">
                {L(`Showing ${filteredAssets.length} of ${assets.length} assets`, `${assets.length}টির মধ্যে ${filteredAssets.length}টি সম্পদ প্রদর্শিত`)}
              </span>
            </div>
          </div>
        }
      >
        <table className="ql-table min-w-[980px]">
          <caption className="sr-only">
            {L('Fixed asset register', 'স্থায়ী সম্পদ নিবন্ধন তালিকা')}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-28">{L('Asset Code', 'সম্পদ কোড')}</th>
              <th scope="col">{L('Name & Category', 'নাম ও শ্রেণি')}</th>
              <th scope="col" className="w-24">{L('Acquired', 'অধিগ্রহণ')}</th>
              <th scope="col" className="w-32">{L('Method & Rate', 'পদ্ধতি ও হার')}</th>
              <th scope="col" className="text-right">{L('Original Cost', 'ক্রয়মূল্য')}</th>
              <th scope="col" className="text-right">{L('Salvage', 'অবশেষ')}</th>
              <th scope="col" className="text-right">{L('Acc. Depr.', 'পুঞ্জীভূত')}</th>
              <th scope="col" className="text-right">{L('IAS 16 Carrying', 'আইএএস ১৬ বহিমূল্য')}</th>
              <th scope="col" className="text-right">{L('Tax WDV', 'কর ডব্লিউডিভি')}</th>
              <th scope="col" className="w-20 text-center">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="w-24 text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && assets.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={idx}>
                  <td colSpan={11} className="py-2">
                    <div className="ql-skeleton h-8 w-full" />
                  </td>
                </tr>
              ))
            ) : filteredAssets.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-8 text-center text-[13px] text-ql-ink-muted">
                  {L('No fixed assets match the selected filters.', 'নির্বাচিত ফিল্টারে কোনো স্থায়ী সম্পদ পাওয়া যায়নি।')}
                </td>
              </tr>
            ) : (
              filteredAssets.map((asset) => {
                const catMeta = CATEGORY_DEFAULTS[asset.assetCategory] || {
                  labelEn: asset.assetCategory,
                  labelBn: asset.assetCategory,
                };
                const canDispose = asset.status === 'ACTIVE' || asset.status === 'FULLY_DEPRECIATED';

                return (
                  <tr key={asset.id}>
                    <td className="ql-num text-[12px] font-semibold text-ql-ink">
                      {asset.assetCode}
                    </td>
                    <td>
                      <div className="font-medium text-ql-ink">{asset.nameEn}</div>
                      {asset.nameBn ? (
                        <div className="text-[12px] text-ql-ink-muted">{asset.nameBn}</div>
                      ) : null}
                      <span className="mt-0.5 inline-block text-[12px] text-ql-ink-subtle">
                        {localized(locale, catMeta.labelEn, catMeta.labelBn)}
                      </span>
                    </td>
                    <td className="text-[12px] text-ql-ink-muted">
                      {formatDate(asset.acquisitionDate, locale)}
                    </td>
                    <td className="text-[12px] text-ql-ink">
                      <div>
                        {asset.depreciationMethod === 'STRAIGHT_LINE'
                          ? L('Straight Line', 'সরলরৈখিক')
                          : L('Reducing Bal.', 'ক্রমহ্রাসমান')}
                      </div>
                      <div className="ql-num text-[12px] text-ql-ink-muted">
                        {bpsToPercent(asset.depreciationRateBps)} · {asset.usefulLifeMonths} {L('mo', 'মাস')}
                      </div>
                    </td>
                    <td className="ql-num text-ql-ink">
                      {fmtMoney(BigInt(asset.originalCostPoisha))}
                    </td>
                    <td className="ql-num text-ql-ink-muted">
                      {fmtMoney(BigInt(asset.salvageValuePoisha))}
                    </td>
                    <td className="ql-num text-ql-warning">
                      {fmtMoney(BigInt(asset.accumulatedDepreciationPoisha))}
                    </td>
                    <td className="ql-num font-semibold text-ql-success">
                      {fmtMoney(BigInt(asset.carryingAmountPoisha))}
                    </td>
                    <td className="ql-num text-ql-info">
                      {fmtMoney(BigInt(asset.taxWdvPoisha))}
                    </td>
                    <td className="text-center">
                      <span className={`ql-badge ${asset.status === 'ACTIVE' ? 'ql-badge-success' : 'ql-badge-neutral'}`}>
                        {statusLabels[asset.status]}
                      </span>
                    </td>
                    <td className="text-right">
                      {canDispose && canPost ? (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setDisposingAsset(asset);
                            setDispProceedsBdt(asset.carryingAmountBdt || '0.00');
                            setDispDate(dateToday());
                            setDisposalBankAccounts(null);
                            setDisposalBankError(null);
                            setDispBankAccountId('');
                            setDispGainAccountId('');
                            setDispLossAccountId('');
                          }}
                          className="ql-btn ql-btn-secondary ql-btn-sm"
                        >
                          {L('Dispose', 'নিষ্পত্তি')}
                        </button>
                      ) : asset.status === 'DISPOSED' && asset.disposalJournalId ? (
                        <button
                          type="button"
                          onClick={() => onOpenJournal(asset.disposalJournalId!)}
                          className="ql-btn ql-btn-secondary ql-btn-sm"
                          title={L('View disposal journal in General Ledger', 'সাধারণ লেজারে নিষ্পত্তি জার্নাল দেখুন')}
                        >
                          <ArrowUpRight size={12} aria-hidden />
                          {L('Journal', 'জার্নাল')}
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
      </DataTableContainer>

      {/* MODAL 1: REGISTER NEW ASSET */}
      <Dialog
        open={showRegisterModal}
        onClose={() => {
          setShowRegisterModal(false);
          setError(null);
        }}
        size="lg"
        title={L('Register New Fixed Asset', 'নতুন স্থায়ী সম্পদ নিবন্ধন')}
        description={L('IAS 16 asset recognition with parallel ITA 2023 tax WDV defaults.', 'আইএএস ১৬ সম্পদ স্বীকৃতি ও আয়কর আইন ২০২৩ কর ডব্লিউডিভি সেটআপ।')}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setShowRegisterModal(false);
                setError(null);
              }}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              form="register-fixed-asset-form"
              disabled={busy || !hasAssetMappings}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              {busy ? L('Registering…', 'নিবন্ধিত হচ্ছে…') : L('Register Fixed Asset', 'সম্পদ নিবন্ধন নিশ্চিত করুন')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}

          <form id="register-fixed-asset-form" onSubmit={handleRegisterSubmit} className="space-y-4">
            {/* Category Picker */}
            <Field
              label={L('Asset Category (Statutory)', 'সম্পদের শ্রেণি (সংবিধিবদ্ধ)')}
              hint={L(
                'The default depends on the category and acquisition date.',
                'শ্রেণি ও অধিগ্রহণের তারিখ অনুযায়ী প্রস্তাবিত হার নির্ধারিত হয়।',
              )}
              required
            >
              <select
                value={regCategory}
                onChange={(e) => handleCategoryChange(e.target.value as FixedAssetCategory)}
                className="ql-select w-full text-[13px]"
              >
                <option value="BUILDING">{L(CATEGORY_DEFAULTS.BUILDING.labelEn, CATEGORY_DEFAULTS.BUILDING.labelBn)}</option>
                <option value="PLANT_MACHINERY">{L(CATEGORY_DEFAULTS.PLANT_MACHINERY.labelEn, CATEGORY_DEFAULTS.PLANT_MACHINERY.labelBn)}</option>
                <option value="OFFICE_EQUIPMENT">{L(CATEGORY_DEFAULTS.OFFICE_EQUIPMENT.labelEn, CATEGORY_DEFAULTS.OFFICE_EQUIPMENT.labelBn)}</option>
                <option value="FURNITURE">{L(CATEGORY_DEFAULTS.FURNITURE.labelEn, CATEGORY_DEFAULTS.FURNITURE.labelBn)}</option>
                <option value="VEHICLES">{L(CATEGORY_DEFAULTS.VEHICLES.labelEn, CATEGORY_DEFAULTS.VEHICLES.labelBn)}</option>
                <option value="COMPUTERS">{L(CATEGORY_DEFAULTS.COMPUTERS.labelEn, CATEGORY_DEFAULTS.COMPUTERS.labelBn)}</option>
              </select>
            </Field>

            {/* Code and Names */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={L('Asset Code', 'সম্পদ কোড')} required>
                <input
                  type="text"
                  value={regCode}
                  onChange={(e) => setRegCode(e.target.value)}
                  className="ql-input ql-num text-[13px]"
                  placeholder="FA-PLM-001"
                  required
                />
              </Field>
              <Field label={L('Name (English)', 'নাম (ইংরেজি)')} required>
                <input
                  type="text"
                  value={regNameEn}
                  onChange={(e) => setRegNameEn(e.target.value)}
                  className="ql-input text-[13px]"
                  placeholder="CNC Automatic Lathe"
                  required
                />
              </Field>
              <Field label={L('Name (Bangla)', 'নাম (বাংলা)')}>
                <input
                  type="text"
                  value={regNameBn}
                  onChange={(e) => setRegNameBn(e.target.value)}
                  className="ql-input text-[13px]"
                  placeholder="সিএনসি লেদ মেশিন"
                />
              </Field>
            </div>

            {/* Acquisition Date, Cost, Salvage */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={L('Acquisition Date', 'অধিগ্রহণের তারিখ')} required>
                <input
                  type="date"
                  value={regAcqDate}
                  onChange={(e) => setRegAcqDate(e.target.value)}
                  className="ql-input text-[13px]"
                  required
                />
              </Field>
              <Field label={L('Original Cost (BDT)', 'ক্রয়মূল্য (টাকা)')} required>
                <input
                  type="text"
                  value={regCostBdt}
                  onChange={(e) => setRegCostBdt(e.target.value)}
                  className="ql-input ql-num text-right text-[13px]"
                  placeholder="1000000.00"
                  required
                />
              </Field>
              <Field
                label={L('Salvage Value (BDT)', 'অবশেষ মূল্য (টাকা)')}
                hint={L('Depreciation halts strictly at this amount per IAS 16.', 'আইএএস ১৬ অনুসারে এই মূল্যে পৌঁছালে অবচয় বন্ধ হবে।')}
              >
                <input
                  type="text"
                  value={regSalvageBdt}
                  onChange={(e) => setRegSalvageBdt(e.target.value)}
                  className="ql-input ql-num text-right text-[13px]"
                  placeholder="0.00"
                />
              </Field>
            </div>

            {/* Method, Useful Life, Rate */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={L('Depreciation Method', 'অবচয় পদ্ধতি')} required>
                <select
                  value={regMethod}
                  onChange={(e) => setRegMethod(e.target.value as DepreciationMethod)}
                  className="ql-select w-full text-[13px]"
                >
                  <option value="STRAIGHT_LINE">{L('Straight Line', 'সরলরৈখিক পদ্ধতি')}</option>
                  <option value="REDUCING_BALANCE">{L('Reducing Balance', 'ক্রমহ্রাসমান পদ্ধতি')}</option>
                </select>
              </Field>
              <Field label={L('Useful Life (Months)', 'ব্যবহারযোগ্য জীবনকাল (মাস)')} required>
                <input
                  type="number"
                  min={1}
                  max={1200}
                  value={regLifeMonths}
                  onChange={(e) => {
                    const m = Math.max(1, parseInt(e.target.value || '1', 10));
                    setRegLifeMonths(m);
                    if (regMethod === 'STRAIGHT_LINE') {
                      setRegDeprRateBps(Math.round(120000 / m));
                    }
                  }}
                  className="ql-input ql-num text-right text-[13px]"
                  required
                />
              </Field>
              <Field
                label={L('Annual Rate (bps / %)', 'বার্ষিক হার (বেসিস পয়েন্ট / %)')}
                hint={`${bpsToPercent(regDeprRateBps)} ${L('book rate', 'বই হার')}`}
              >
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={regDeprRateBps}
                  onChange={(e) => setRegDeprRateBps(parseInt(e.target.value || '0', 10))}
                  className="ql-input ql-num text-right text-[13px]"
                />
              </Field>
            </div>

            <Field
              label={L('Tax WDV rate override (basis points)', 'কর অবচয়ের বিকল্প হার (বেসিস পয়েন্ট)')}
              hint={registrationRate === undefined
                ? L('Enter the applicable rate for this acquisition date.', 'অধিগ্রহণের তারিখ অনুযায়ী প্রযোজ্য হার লিখুন।')
                : L(`General class default: ${bpsToPercent(registrationRate)}. Enter a different rate for a special class.`,
                    `সাধারণ শ্রেণির হার: ${bpsToPercent(registrationRate)}। বিশেষ শ্রেণির জন্য প্রযোজ্য হার লিখুন।`)}
              required={registrationRate === undefined}
            >
              <input type="number" min={0} max={10000} step={1} value={taxRateOverride}
                onChange={(event) => setTaxRateOverride(event.target.value)}
                className="ql-input ql-num" required={registrationRate === undefined} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{assetAccountFields}</div>

            <label className="flex items-center gap-2">
              <input type="checkbox" checked={openingAsset} onChange={(event) => setOpeningAsset(event.target.checked)} />
              {L('Bring forward an opening balance', 'উদ্বোধনী জের আনুন')}
            </label>
            <Field label={L('Posted voucher journal ID', 'পোস্ট করা ভাউচারের জার্নাল আইডি')} required={openingAsset}>
              <input className="ql-input" value={voucherId} required={openingAsset}
                onChange={(event) => setVoucherId(event.target.value)} />
            </Field>
            {openingAsset ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={L('Accumulated depreciation (BDT)', 'পুঞ্জীভূত অবচয় (টাকা)')} required>
                  <input className="ql-input" inputMode="decimal" required value={openingAccumulated}
                    onChange={(event) => setOpeningAccumulated(event.target.value)} />
                </Field>
                <Field label={L('Tax written-down value (BDT)', 'কর অবচয়ের পর মূল্য (টাকা)')} required>
                  <input className="ql-input" inputMode="decimal" required value={openingTaxWdv}
                    onChange={(event) => setOpeningTaxWdv(event.target.value)} />
                </Field>
                <Field label={L('Months already depreciated', 'অবচয় হয়েছে এমন মাস')} required>
                  <input className="ql-input" type="number" min={0} max={regLifeMonths} step={1} required value={openingMonths}
                    onChange={(event) => setOpeningMonths(event.target.value)} />
                </Field>
              </div>
            ) : null}

            {/* Live Preview Strip */}
            <div className="rounded-ql-control border border-ql-info/30 bg-ql-info-soft p-3 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-ql-ink">
                <span>
                  {L('Depreciable Base: ', 'অবচয়যোগ্য ভিত্তি: ')}
                  <strong className="ql-num">
                    {fmtMoney(
                      bdtToPoisha(regCostBdt) > bdtToPoisha(regSalvageBdt)
                        ? bdtToPoisha(regCostBdt) - bdtToPoisha(regSalvageBdt)
                        : 0n,
                    )}
                  </strong>
                </span>
                <span>
                  {L('Est. Monthly Book Charge: ', 'আনুমানিক মাসিক অবচয়: ')}
                  <strong className="ql-num">
                    {fmtMoney(
                      regLifeMonths > 0 && bdtToPoisha(regCostBdt) > bdtToPoisha(regSalvageBdt)
                        ? (bdtToPoisha(regCostBdt) - bdtToPoisha(regSalvageBdt)) / BigInt(regLifeMonths)
                        : 0n,
                    )}
                  </strong>
                </span>
                <span>
                  {L('Initial Tax WDV: ', 'প্রাথমিক কর ডব্লিউডিভি: ')}
                  <strong className="ql-num">{fmtMoney(bdtToPoisha(regCostBdt))}</strong>
                </span>
              </div>
            </div>
          </form>
        </div>
      </Dialog>

      {/* MODAL 2: MONTHLY DEPRECIATION RUN */}
      <Dialog
        open={showDepreciationModal}
        onClose={() => {
          setShowDepreciationModal(false);
          setError(null);
        }}
        size="xl"
        title={L('Execute Monthly Depreciation Run', 'মাসিক অবচয় পোস্টিং সম্পাদন')}
        description={L(
          'Computes IAS 16 straight-line / reducing-balance book charges and parallel ITA 2023 Third Schedule Tax WDV.',
          'আইএএস ১৬ বই-অবচয় এবং আয়কর আইন ২০২৩ সমান্তরাল কর ডব্লিউডিভি হিসাব সম্পন্ন করবে।',
        )}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setShowDepreciationModal(false);
                setError(null);
              }}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {L('Cancel', 'বাতিল')}
            </button>

            <button
              type="button"
              onClick={() => void handlePreviewDepreciation()}
              disabled={busy || previewLoading || !validRunDate}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {previewLoading ? L('Loading preview…', 'পূর্বরূপ লোড হচ্ছে…') : L('Preview depreciation', 'অবচয়ের পূর্বরূপ দেখুন')}
            </button>
            <button
              type="button"
              onClick={handleExecuteDepreciationRun}
              disabled={busy || previewLoading || !validRunDate || !deprPreview}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              {busy ? L('Recording…', 'নথিভুক্ত হচ্ছে…') : deprPreview?.list.length === 0
                ? L('Record No Activity', 'কার্যক্রম নেই নথিভুক্ত করুন')
                : L('Record Depreciation', 'অবচয় নথিভুক্ত করুন')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {error ? <ErrorBanner message={error} /> : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={L('Target Fiscal Period', 'হিসাবকাল')} required>
              <select
                value={selectedPeriodId}
                disabled={previewLoading || busy}
                onChange={(e) => {
                  const period = openPeriods.find((item) => item.id === e.target.value);
                  setSelectedPeriodId(e.target.value);
                  setRunDate(period?.endDate ?? '');
                  setDeprPreview(null);
                  setError(null);
                }}
                className="ql-select w-full text-[13px]"
              >
                {openPeriods.length === 0 ? (
                  <option value="">{L('No open periods found', 'কোনো উন্মুক্ত হিসাবকাল নেই')}</option>
                ) : (
                  openPeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} ({formatDate(p.startDate, locale)} — {formatDate(p.endDate, locale)})
                    </option>
                  ))
                )}
              </select>
            </Field>
            <Field label={L('Period-end posting date', 'মেয়াদ শেষের পোস্টিং তারিখ')} required>
              <input
                type="date"
                value={runDate}
                readOnly
                className="ql-input text-[13px]"
                required
              />
            </Field>
          </div>

          {deprPreview ? (
            <>
              <DataTableContainer maxHeightClassName="max-h-56">
                <table className="ql-table text-[12px]">
                  <caption className="sr-only">{L('Depreciation preview', 'অবচয়ের পূর্বরূপ')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Asset', 'সম্পদ')}</th>
                      <th scope="col" className="text-right">{L('Book charge', 'বইয়ের অবচয়')}</th>
                      <th scope="col" className="text-right">{L('Closing carrying amount', 'সমাপনী বহনমূল্য')}</th>
                      <th scope="col" className="text-right">{L('Tax charge', 'কর অবচয়')}</th>
                      <th scope="col" className="text-right">{L('Closing tax WDV', 'সমাপনী কর অবশিষ্ট মূল্য')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deprPreview.list.map((item) => (
                      <tr key={item.id}>
                        <td>{item.assetCode} · {item.name}</td>
                        <td className="ql-num text-right">{fmtMoney(BigInt(item.bookDepr))}</td>
                        <td className="ql-num text-right">{fmtMoney(BigInt(item.newCarrying))}</td>
                        <td className="ql-num text-right">{fmtMoney(BigInt(item.taxDepr))}</td>
                        <td className="ql-num text-right">{fmtMoney(BigInt(item.newTaxWdv))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DataTableContainer>
              {deprPreview.journalLines.length ? (
                <DataTableContainer maxHeightClassName="max-h-56">
                  <table className="ql-table text-[12px]">
                    <caption className="sr-only">{L('Journal preview', 'জার্নালের পূর্বরূপ')}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{L('GL account', 'জিএল হিসাব')}</th>
                        <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
                        <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deprPreview.journalLines.map((line, index) => (
                        <tr key={index}>
                          <td>{line.code} · {line.name}</td>
                          <td className="ql-num text-right">{fmtMoney(bdtToPoisha(line.debit))}</td>
                          <td className="ql-num text-right">{fmtMoney(bdtToPoisha(line.credit))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DataTableContainer>
              ) : (
                <p role="status">{L('No book depreciation is due for this date.', 'এই তারিখে বইয়ের অবচয় প্রযোজ্য নয়।')}</p>
              )}
              <dl className="grid gap-2 text-[12px] sm:grid-cols-3">
                {[
                  [L('Book depreciation', 'বইয়ের অবচয়'), deprPreview.totalDeprPoisha],
                  [L('Tax depreciation', 'কর অবচয়'), deprPreview.totalTaxDeprPoisha],
                  [L('Temporary difference movement', 'সাময়িক পার্থক্যের পরিবর্তন'), deprPreview.temporaryDifferenceMovementPoisha],
                ].map(([label, amount]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="ql-num">{fmtMoney(BigInt(amount ?? '0'))}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
        </div>
      </Dialog>

      {/* MODAL 3: IAS 16 ASSET DISPOSAL */}
      <Dialog
        open={Boolean(disposingAsset && disposalPreview)}
        onClose={() => {
          setDisposingAsset(null);
          setError(null);
        }}
        size="lg"
        title={L('Fixed Asset Disposal & Gain/Loss Recognition', 'স্থায়ী সম্পদ নিষ্পত্তি ও লাভ/ক্ষতি স্বীকৃতি')}
        description={L('IAS 16.68 asset derecognition and ITA 2023 Section 57 balancing charge calculation.', 'আইএএস ১৬.৬৮ সম্পদ অবমুক্তি ও আয়কর ২০২৩ ধারা ৫৭ সমন্বয় হিসাব।')}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setDisposingAsset(null);
                setError(null);
              }}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="button"
              onClick={handleExecuteDisposal}
              disabled={busy || !canConfirmDisposal}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              {busy ? L('Derecognizing…', 'নিষ্পত্তি হচ্ছে…') : L('Confirm & Post Disposal Journal', 'নিষ্পত্তি নিশ্চিত করুন')}
            </button>
          </>
        }
      >
        {disposingAsset && disposalPreview ? (
          <div className="space-y-4">
            {error ? <ErrorBanner message={error} /> : null}

            {/* Asset Snapshot Card */}
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5 text-[12px]">
              <div className="font-semibold text-ql-ink">
                <span className="ql-num">{disposingAsset.assetCode}</span> — {disposingAsset.nameEn}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <span className="text-ql-ink-muted">{L('Original Cost:', 'ক্রয়মূল্য:')}</span>
                  <div className="ql-num font-medium text-ql-ink">{fmtMoney(disposalPreview.originalCost)}</div>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Acc. Depr:', 'পুঞ্জীভূত:')}</span>
                  <div className="ql-num font-medium text-ql-ink">{fmtMoney(disposalPreview.accumulatedDepr)}</div>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Book Carrying:', 'বই বহিমূল্য:')}</span>
                  <div className="ql-num font-semibold text-ql-success">
                    {fmtMoney(disposalPreview.carryingAmount)}
                  </div>
                </div>
                <div>
                  <span className="text-ql-ink-muted">{L('Tax WDV:', 'কর ডব্লিউডিভি:')}</span>
                  <div className="ql-num font-medium text-ql-info">
                    {fmtMoney(disposalPreview.taxWdv)}
                  </div>
                </div>
              </div>
            </div>

            {/* Disposal Inputs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={L('Disposal Date', 'নিষ্পত্তির তারিখ')} required>
                <input
                  type="date"
                  value={dispDate}
                  onChange={(e) => setDispDate(e.target.value)}
                  className="ql-input text-[13px]"
                  required
                />
              </Field>
              <Field
                label={L('Gross Disposal Proceeds (BDT)', 'বিক্রয়লব্ধ অর্থ (টাকা)')}
                hint={L('Enter the agreed settlement proceeds.', 'সম্মত বিক্রয়মূল্য লিখুন।')}
                error={
                  validDisposalProceeds
                    ? undefined
                    : L('Enter a non-negative amount with up to two decimal places.', 'শূন্য বা তার বেশি লিখুন, দশমিকের পরে সর্বোচ্চ দুই অঙ্ক।')
                }
                required
              >
                <input
                  type="text"
                  value={dispProceedsBdt}
                  onChange={(e) => setDispProceedsBdt(e.target.value)}
                  className="ql-input ql-num text-right text-[13px]"
                  placeholder="0.00"
                  required
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label={L('Settlement account (bank, cash or MFS)', 'নিষ্পত্তির হিসাব (ব্যাংক, নগদ বা এমএফএস)')}
                hint={
                  settlementAccounts?.length === 0
                    ? L('Set up an active settlement account with a bank GL mapping.', 'সক্রিয় নিষ্পত্তির হিসাবে ব্যাংক জিএল সংযোগ দিন।')
                    : L('Required for every disposal, including zero proceeds.', 'বিক্রয়মূল্য শূন্য হলেও প্রতিটি নিষ্পত্তির জন্য প্রয়োজন।')
                }
                error={disposalBankError}
                required
              >
                <select
                  value={dispBankAccountId}
                  onChange={(e) => setDispBankAccountId(e.target.value)}
                  disabled={!settlementAccounts?.length}
                  className="ql-select w-full text-[12px]"
                >
                  <option value="">
                    {disposalBankAccounts || disposalBankError
                      ? L('Select a settlement account', 'নিষ্পত্তির হিসাব নির্বাচন করুন')
                      : L('Loading settlement accounts…', 'নিষ্পত্তির হিসাব লোড হচ্ছে…')}
                  </option>
                  {settlementAccounts?.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.name} ({bank.glAccountCode})
                    </option>
                  ))}
                </select>
              </Field>
              {disposalPreview.netDifference !== 0n ? (
                <Field
                  label={
                    disposalPreview.isGain
                      ? L('Disposal gain account', 'নিষ্পত্তির লাভের হিসাব')
                      : L('Disposal loss account', 'নিষ্পত্তির ক্ষতির হিসাব')
                  }
                  hint={
                    resultAccounts.length === 0
                      ? L('Set up an active account for this gain or loss in the chart of accounts.', 'হিসাবের তালিকায় এই লাভ বা ক্ষতির জন্য একটি সক্রিয় হিসাব তৈরি করুন।')
                      : undefined
                  }
                  required
                >
                  <select
                    value={selectedResultId}
                    onChange={(e) => (disposalPreview.isGain ? setDispGainAccountId : setDispLossAccountId)(e.target.value)}
                    disabled={resultAccounts.length === 0}
                    className="ql-select w-full text-[12px]"
                  >
                    <option value="">{L('Select a P&L account', 'লাভ-ক্ষতির হিসাব নির্বাচন করুন')}</option>
                    {resultAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.code} - {account.nameEn}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
            </div>

            <Field label={L('Disposal Notes / Reason', 'নিষ্পত্তির কারণ / বিবরণ')}>
              <input
                type="text"
                value={dispNotes}
                onChange={(e) => setDispNotes(e.target.value)}
                className="ql-input text-[13px]"
                placeholder={L('e.g. Replaced due to obsolescence / wear and tear', 'যেমন: অপ্রচলিত বা ক্ষয়জনিত কারণে প্রতিস্থাপন')}
              />
            </Field>

            {/* Accounting & Tax Disclosure Preview */}
            <div className="space-y-2 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ql-ink">
                  {L('Accounting & Statutory Tax Position', 'হিসাবরক্ষণ ও সংবিধিবদ্ধ কর অবস্থান')}
                </span>
                <span className={`ql-badge ${disposalPreview.isGain ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                  {disposalPreview.isGain
                    ? L('Gain on Disposal', 'নিষ্পত্তিতে লাভ')
                    : L('Loss on Disposal', 'নিষ্পত্তিতে ক্ষতি')}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <div>
                  <span className="text-ql-ink-muted">{L('IAS 16 Book Net Gain/Loss:', 'আইএএস ১৬ বই লাভ/ক্ষতি:')}</span>
                  <div className="ql-num text-[14px] font-semibold text-ql-ink">
                    {disposalPreview.isGain ? '+' : '−'}
                    {fmtMoney(disposalPreview.gainAmount || disposalPreview.lossAmount)}
                  </div>
                </div>
                <div>
                  <span className="text-ql-ink-muted">
                    {L('ITA 2023 Sec 57 Balancing Charge:', 'আয়কর ধারা ৫৭ সমন্বয় চার্জ:')}
                  </span>
                  <div className="ql-num text-[14px] font-semibold text-ql-info">
                    {fmtMoney(disposalPreview.balancingCharge)}
                    {disposalPreview.capitalGain > 0n ? (
                      <span className="ml-1 text-[12px] text-ql-ink-muted">
                        (+{fmtMoney(disposalPreview.capitalGain)} {L('Cap Gain', 'মূলধনী লাভ')})
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            {/* 5-Leg Balanced Journal Preview */}
            <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5 text-[12px]">
              <div className="flex items-center justify-between border-b border-ql-border pb-1.5 font-semibold text-ql-ink">
                <span>{L('Double-Entry Journal Lines (5-Leg Disposal)', 'ডাবল এন্ট্রি জার্নাল লাইন')}</span>
                <span className="ql-badge ql-badge-success">
                  {L('Balanced', 'ভারসাম্যপূর্ণ')}
                </span>
              </div>
              <div className="mt-2 space-y-1">
                {disposalPreview.proceeds > 0n ? (
                  <div className="flex items-center justify-between py-0.5">
                    <span className="font-semibold text-ql-ink">{L('DR Settlement account', 'ডেবিট নিষ্পত্তির হিসাব')}</span>
                    <span className="ql-num font-medium text-ql-ink">{fmtMoney(disposalPreview.proceeds)}</span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between py-0.5">
                  <span className="font-semibold text-ql-ink">{L('DR Accumulated Depreciation', 'ডেবিট পুঞ্জীভূত অবচয়')}</span>
                  <span className="ql-num font-medium text-ql-ink">{fmtMoney(disposalPreview.accumulatedDepr)}</span>
                </div>
                {!disposalPreview.isGain && disposalPreview.lossAmount > 0n ? (
                  <div className="flex items-center justify-between py-0.5 text-ql-danger">
                    <span className="font-semibold">{L('DR Loss on Disposal of Asset (Account 5820)', 'ডেবিট সম্পদ নিষ্পত্তি ক্ষতি (হিসাব ৫৮২০)')}</span>
                    <span className="ql-num font-medium">{fmtMoney(disposalPreview.lossAmount)}</span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between py-0.5 pl-4">
                  <span className="font-semibold text-ql-ink">{L('CR Fixed Asset at Cost (Account 1610)', 'ক্রেডিট স্থায়ী সম্পদ ক্রয়মূল্য (হিসাব ১৬১০)')}</span>
                  <span className="ql-num font-medium text-ql-ink">{fmtMoney(disposalPreview.originalCost)}</span>
                </div>
                {disposalPreview.isGain && disposalPreview.gainAmount > 0n ? (
                  <div className="flex items-center justify-between py-0.5 pl-4 text-ql-success">
                    <span className="font-semibold">{L('CR Gain on Disposal of Asset (Account 4250)', 'ক্রেডিট সম্পদ নিষ্পত্তি লাভ (হিসাব ৪২৫০)')}</span>
                    <span className="ql-num font-medium">{fmtMoney(disposalPreview.gainAmount)}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
