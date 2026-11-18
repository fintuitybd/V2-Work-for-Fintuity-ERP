import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Calculator,
  CheckCircle2,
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
} from '../../core/money';
import { Dialog } from '../../components/ui/Dialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SheetAutoChip,
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { formatDate, dateToday } from './ledgerUi';
import { apiErrorMessage, ErrorBanner, Field, Notice } from '../setup/setupUi';
import type { FiscalPeriod, SetupAccount } from '../../setup/api';
import {
  ledgerApi,
  type CreateFixedAssetInput,
  type DepreciationMethod,
  type FixedAsset,
  type FixedAssetCategory,
} from '../../ledger/api';

// Statutory ITA 2023 Third Schedule WDV Rates and Default Useful Life
const CATEGORY_STATUTORY_DEFAULTS: Record<
  FixedAssetCategory,
  { labelEn: string; labelBn: string; taxWdvRateBps: number; usefulLifeMonths: number; codePrefix: string }
> = {
  BUILDING: {
    labelEn: 'Building & Factory Premises',
    labelBn: 'ভবন ও কারখানা প্রাঙ্গণ',
    taxWdvRateBps: 1000, // 10.00%
    usefulLifeMonths: 240, // 20 years
    codePrefix: 'FA-BLD',
  },
  PLANT_MACHINERY: {
    labelEn: 'Plant & Heavy Machinery',
    labelBn: 'যন্ত্রপাতি ও ভারী সরঞ্জাম',
    taxWdvRateBps: 2000, // 20.00%
    usefulLifeMonths: 120, // 10 years
    codePrefix: 'FA-PLM',
  },
  OFFICE_EQUIPMENT: {
    labelEn: 'Office Equipment',
    labelBn: 'অফিস সরঞ্জাম',
    taxWdvRateBps: 1000, // 10.00%
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-OEQ',
  },
  FURNITURE: {
    labelEn: 'Furniture & Fixtures',
    labelBn: 'আসবাবপত্র ও ফিটিংস',
    taxWdvRateBps: 1000, // 10.00%
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-FUR',
  },
  VEHICLES: {
    labelEn: 'Motor Vehicles & Logistics',
    labelBn: 'মোটরযান ও পরিবহন সরঞ্জাম',
    taxWdvRateBps: 2000, // 20.00%
    usefulLifeMonths: 60, // 5 years
    codePrefix: 'FA-VEH',
  },
  COMPUTERS: {
    labelEn: 'Computer Hardware & Servers',
    labelBn: 'কম্পিউটার হার্ডওয়্যার ও সার্ভার',
    taxWdvRateBps: 3000, // 30.00%
    usefulLifeMonths: 36, // 3 years
    codePrefix: 'FA-CMP',
  },
};

const ASSET_CATEGORY_GL_CODES: Record<FixedAssetCategory, { assetCodes: string[]; keyword: string }> = {
  BUILDING: { assetCodes: ['1210', '1220', '1610', '1510'], keyword: 'building' },
  PLANT_MACHINERY: { assetCodes: ['1230', '1220', '1610', '1510'], keyword: 'machinery' },
  OFFICE_EQUIPMENT: { assetCodes: ['1240', '1230', '1610', '1510'], keyword: 'equipment' },
  FURNITURE: { assetCodes: ['1250', '1240', '1610', '1510'], keyword: 'furniture' },
  VEHICLES: { assetCodes: ['1260', '1250', '1610', '1510'], keyword: 'vehicle' },
  COMPUTERS: { assetCodes: ['1270', '1240', '1610', '1510'], keyword: 'computer' },
};

function resolveCategoryGlAccounts(
  category: FixedAssetCategory,
  accounts: SetupAccount[],
): { assetAccount: SetupAccount | undefined; accDepAccount: SetupAccount | undefined; depExpAccount: SetupAccount | undefined } {
  const hint = ASSET_CATEGORY_GL_CODES[category];
  const active = accounts.filter((a) => !a.isControl || a.accountType === 'ASSET');
  const assetAccount =
    hint.assetCodes.map((c) => accounts.find((a) => a.code === c)).find(Boolean) ||
    accounts.find((a) => a.accountType === 'ASSET' && a.nameEn.toLowerCase().includes(hint.keyword)) ||
    accounts.find((a) => a.accountType === 'ASSET' && (a.code.startsWith('12') || a.code.startsWith('15') || a.code.startsWith('16'))) ||
    active[0];
  const accDepAccount =
    ['1299', '1619', '1520', '1590'].map((c) => accounts.find((a) => a.code === c)).find(Boolean) ||
    accounts.find((a) => a.nameEn.toLowerCase().includes('accumulated') || a.nameEn.toLowerCase().includes('acc. dep')) ||
    assetAccount;
  const depExpAccount =
    ['5410', '5400', '5810', '5420'].map((c) => accounts.find((a) => a.code === c)).find(Boolean) ||
    accounts.find((a) => a.accountType === 'EXPENSE' && a.nameEn.toLowerCase().includes('depreciation')) ||
    accounts.find((a) => a.accountType === 'EXPENSE') ||
    accounts[0];
  return { assetAccount, accDepAccount, depExpAccount };
}

interface BatchAssetRow {
  localId: string;
  assetCode: string;
  nameEn: string;
  assetCategory: FixedAssetCategory;
  acquisitionDate: string;
  originalCostBdt: string;
  salvageValueBdt: string;
  method: DepreciationMethod;
}

function makeEmptyBatchAssetRow(index: number, category: FixedAssetCategory = 'PLANT_MACHINERY'): BatchAssetRow {
  const prefix = CATEGORY_STATUTORY_DEFAULTS[category].codePrefix;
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

function normalizePastedAssetCategory(raw: string): FixedAssetCategory {
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (upper in CATEGORY_STATUTORY_DEFAULTS) return upper as FixedAssetCategory;
  if (upper.includes('BUILD')) return 'BUILDING';
  if (upper.includes('VEHIC') || upper.includes('CAR') || upper.includes('TRUCK')) return 'VEHICLES';
  if (upper.includes('COMP') || upper.includes('SERVER') || upper.includes('LAPTOP')) return 'COMPUTERS';
  if (upper.includes('FURN')) return 'FURNITURE';
  if (upper.includes('OFFICE') || upper.includes('EQUIP')) return 'OFFICE_EQUIPMENT';
  return 'PLANT_MACHINERY';
}

// Compute deterministic IAS 16 monthly charge with final-month absorption
function calculateMonthlyBookDepreciationPoisha(asset: FixedAsset): bigint {
  const carrying = BigInt(asset.carryingAmountPoisha);
  const salvage = BigInt(asset.salvageValuePoisha);
  const depreciableRemaining = carrying - salvage;
  if (depreciableRemaining <= 0n) return 0n;

  const remainingMonths = asset.usefulLifeMonths - asset.monthsDepreciated;
  if (remainingMonths <= 1) {
    // Absorb entire remainder in final month
    return depreciableRemaining;
  }

  if (asset.depreciationMethod === 'STRAIGHT_LINE') {
    const cost = BigInt(asset.originalCostPoisha);
    const totalDepreciable = cost - salvage;
    const monthlyCharge = totalDepreciable / BigInt(asset.usefulLifeMonths);
    return monthlyCharge > depreciableRemaining ? depreciableRemaining : monthlyCharge;
  } else {
    // REDUCING_BALANCE: (Carrying * Rate) / 120,000 bps
    const monthlyCharge = (carrying * BigInt(asset.depreciationRateBps)) / 120000n;
    return monthlyCharge > depreciableRemaining ? depreciableRemaining : monthlyCharge;
  }
}

// Compute deterministic ITA 2023 3rd Schedule Tax WDV monthly depreciation
function calculateMonthlyTaxDepreciationPoisha(asset: FixedAsset): bigint {
  const taxWdv = BigInt(asset.taxWdvPoisha);
  if (taxWdv <= 0n) return 0n;
  const taxDepr = (taxWdv * BigInt(asset.taxWdvRateBps)) / 120000n;
  return taxDepr > taxWdv ? taxWdv : taxDepr;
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
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DISPOSED'>('ALL');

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
  const [regSalvageBdt, setRegSalvageBdt] = useState('0.00');
  const [regLifeMonths, setRegLifeMonths] = useState(120);
  const [regMethod, setRegMethod] = useState<DepreciationMethod>('STRAIGHT_LINE');
  const [regDeprRateBps, setRegDeprRateBps] = useState(1000); // 10.00%
  const [regTaxWdvRateBps, setRegTaxWdvRateBps] = useState(2000); // 20.00%
  const [regAssetAccountId, setRegAssetAccountId] = useState('');
  const [regAccDepAccountId, setRegAccDepAccountId] = useState('');
  const [regDepExpAccountId, setRegDepExpAccountId] = useState('');

  // Modal 2 Form: Depreciation Run
  const openPeriods = useMemo(() => periods.filter((p) => p.status === 'OPEN'), [periods]);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>(openPeriods[0]?.id ?? '');
  const [runDate, setRunDate] = useState<string>(dateToday());

  // Modal 3 Form: Asset Disposal
  const [dispDate, setDispDate] = useState(dateToday());
  const [dispProceedsBdt, setDispProceedsBdt] = useState('0.00');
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

  // Auto-find default accounts
  useEffect(() => {
    if (accounts.length > 0) {
      if (!regAssetAccountId) {
        const found = accounts.find((a) => a.code === '1610' || a.code === '1510') || accounts[0];
        if (found) setRegAssetAccountId(found.id);
      }
      if (!regAccDepAccountId) {
        const found = accounts.find((a) => a.code === '1619' || a.code === '1520') || accounts[1] || accounts[0];
        if (found) setRegAccDepAccountId(found.id);
      }
      if (!regDepExpAccountId) {
        const found = accounts.find((a) => a.code === '5400' || a.code === '5810') || accounts[2] || accounts[0];
        if (found) setRegDepExpAccountId(found.id);
      }
      if (!dispBankAccountId) {
        const found = accounts.find((a) => a.code === '1120' || a.code === '1110' || a.accountType === 'ASSET') || accounts[0];
        if (found) setDispBankAccountId(found.id);
      }
      if (!dispGainAccountId) {
        const found = accounts.find((a) => a.code === '4250' || a.code === '4100' || a.accountType === 'REVENUE') || accounts[0];
        if (found) setDispGainAccountId(found.id);
      }
      if (!dispLossAccountId) {
        const found = accounts.find((a) => a.code === '5820' || a.code === '5450' || a.accountType === 'EXPENSE') || accounts[0];
        if (found) setDispLossAccountId(found.id);
      }
    }
  }, [accounts, regAssetAccountId, regAccDepAccountId, regDepExpAccountId, dispBankAccountId, dispGainAccountId, dispLossAccountId]);

  // Handle category change in New Asset modal
  const handleCategoryChange = (cat: FixedAssetCategory) => {
    setRegCategory(cat);
    const defaults = CATEGORY_STATUTORY_DEFAULTS[cat];
    setRegTaxWdvRateBps(defaults.taxWdvRateBps);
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
      setAssets(response?.assets ?? []);
    } catch (err) {
      setError(apiErrorMessage(err));
      setAssets([]);
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets, refreshToken]);

  // Compute live KPI Strip values
  const kpis = useMemo(() => {
    let grossCostPoisha = 0n;
    let accumulatedDeprPoisha = 0n;
    let carryingAmountPoisha = 0n;
    let taxWdvPoisha = 0n;
    let activeCount = 0;
    let disposedCount = 0;

    for (const a of assets) {
      if (a.status === 'ACTIVE') {
        activeCount++;
        grossCostPoisha += BigInt(a.originalCostPoisha);
        accumulatedDeprPoisha += BigInt(a.accumulatedDepreciationPoisha);
        carryingAmountPoisha += BigInt(a.carryingAmountPoisha);
        taxWdvPoisha += BigInt(a.taxWdvPoisha);
      } else {
        disposedCount++;
      }
    }

    const tempDiffPoisha = carryingAmountPoisha - taxWdvPoisha;
    const deprPct =
      grossCostPoisha > 0n
        ? Number((accumulatedDeprPoisha * 10000n) / grossCostPoisha) / 100
        : 0;

    return {
      grossCostPoisha,
      accumulatedDeprPoisha,
      carryingAmountPoisha,
      taxWdvPoisha,
      tempDiffPoisha,
      deprPct: deprPct.toFixed(1),
      activeCount,
      disposedCount,
    };
  }, [assets]);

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
        salvageValueBdt: regSalvageBdt,
        usefulLifeMonths: regLifeMonths,
        depreciationMethod: regMethod,
        depreciationRateBps: regDeprRateBps,
        taxWdvRateBps: regTaxWdvRateBps,
        assetAccountId: regAssetAccountId,
        accumulatedDepreciationAccountId: regAccDepAccountId,
        depreciationExpenseAccountId: regDepExpAccountId,
      };

      const res = await ledgerApi.createFixedAsset(companyId, input);
      if (res && res.asset) {
        setAssets((prev) => [res.asset, ...prev]);
      } else {
        await loadAssets();
      }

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
          const oldPrefix = CATEGORY_STATUTORY_DEFAULTS[row.assetCategory].codePrefix;
          const newPrefix = CATEGORY_STATUTORY_DEFAULTS[patch.assetCategory].codePrefix;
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
    onAddRow: addBatchRow,
    onFillDownCell: (fromRow, col) => {
      const src = batchRows[fromRow];
      if (!src) return;
      if (col === 'category') {
        updateBatchRow(fromRow + 1, { assetCategory: src.assetCategory });
      } else if (col === 'acqDate') {
        updateBatchRow(fromRow + 1, { acquisitionDate: src.acquisitionDate });
      } else if (col === 'cost') {
        updateBatchRow(fromRow + 1, { originalCostBdt: src.originalCostBdt });
      } else if (col === 'salvage') {
        updateBatchRow(fromRow + 1, { salvageValueBdt: src.salvageValueBdt });
      } else if (col === 'method') {
        updateBatchRow(fromRow + 1, { method: src.method });
      }
    },
    onPasteRows: (matrix, startRow) => {
      setBatchRows((prev) => {
        const next = [...prev];
        while (next.length < startRow + matrix.length) {
          next.push(makeEmptyBatchAssetRow(next.length));
        }
        matrix.forEach((cols, offset) => {
          const r = next[startRow + offset]!;
          const [code, name, catRaw, acqDate, costRaw, salvageRaw] = cols;
          const nextCat = catRaw ? normalizePastedAssetCategory(catRaw) : r.assetCategory;
          next[startRow + offset] = {
            ...r,
            assetCode: code?.trim() || r.assetCode,
            nameEn: name?.trim() || r.nameEn,
            assetCategory: nextCat,
            acquisitionDate: acqDate && /^\d{4}-\d{2}-\d{2}$/.test(acqDate.trim()) ? acqDate.trim() : r.acquisitionDate,
            originalCostBdt: costRaw ? normalizeNumericPaste(costRaw) : r.originalCostBdt,
            salvageValueBdt: salvageRaw ? normalizeNumericPaste(salvageRaw) : r.salvageValueBdt,
          };
        });
        return next;
      });
    },
  });

  const handleSaveBatchAssets = async () => {
    const partialRow = batchRows.find((r) => Boolean(r.nameEn.trim()) !== Boolean(r.originalCostBdt.trim()));
    if (partialRow) {
      setError(L(
        `Enter both Asset Name and Original Cost for ${partialRow.assetCode || 'row'}.`,
        `${partialRow.assetCode || 'সারি'}-এর নাম এবং ক্রয়মূল্য উভয়ই লিখুন।`,
      ));
      return;
    }
    const readyRows = batchRows.filter((r) => r.nameEn.trim() && r.originalCostBdt.trim());
    if (readyRows.length === 0) {
      setError(L('Enter at least one asset name and original cost.', 'কমপক্ষে একটি সম্পদের নাম ও ক্রয়মূল্য লিখুন।'));
      return;
    }
    setBatchSaving(true);
    setError(null);
    const succeededIds = new Set<string>();
    try {
      for (const row of readyRows) {
        const costPoisha = bdtToPoisha(row.originalCostBdt);
        const salvagePoisha = bdtToPoisha(row.salvageValueBdt || '0');
        if (costPoisha <= 0n) {
          throw new Error(L(`Invalid cost for ${row.assetCode || row.nameEn}`, `${row.assetCode || row.nameEn}-এর ক্রয়মূল্য সঠিক নয়`));
        }
        if (salvagePoisha > costPoisha) {
          throw new Error(L(`Salvage exceeds cost for ${row.assetCode}`, `${row.assetCode}-এর অবশেষ মূল্য ক্রয়মূল্যের চেয়ে বেশি`));
        }
        const defaults = CATEGORY_STATUTORY_DEFAULTS[row.assetCategory];
        const gl = resolveCategoryGlAccounts(row.assetCategory, accounts);
        if (!gl.assetAccount || !gl.accDepAccount || !gl.depExpAccount) {
          throw new Error(L('Fixed asset GL accounts are missing from Chart of Accounts.', 'চার্ট অব অ্যাকাউন্টসে স্থায়ী সম্পদের খাতা নেই।'));
        }
        const annualRateBps = defaults.usefulLifeMonths > 0 ? Math.round(120000 / defaults.usefulLifeMonths) : 1000;
        const res = await ledgerApi.createFixedAsset(companyId, {
          assetCode: row.assetCode.trim(),
          nameEn: row.nameEn.trim(),
          nameBn: null,
          assetCategory: row.assetCategory,
          acquisitionDate: row.acquisitionDate,
          originalCostBdt: row.originalCostBdt,
          salvageValueBdt: row.salvageValueBdt || '0.00',
          usefulLifeMonths: defaults.usefulLifeMonths,
          depreciationMethod: row.method,
          depreciationRateBps: annualRateBps,
          taxWdvRateBps: defaults.taxWdvRateBps,
          assetAccountId: gl.assetAccount.id,
          accumulatedDepreciationAccountId: gl.accDepAccount.id,
          depreciationExpenseAccountId: gl.depExpAccount.id,
        });
        if (res?.asset) {
          setAssets((prev) => [res.asset, ...prev]);
        }
        succeededIds.add(row.localId);
      }
      setBatchRows([makeEmptyBatchAssetRow(assets.length + succeededIds.size)]);
      setShowBatchSheet(false);
      await loadAssets();
      const msg = L(
        `Registered ${succeededIds.size} fixed asset(s) with ITA 2023 tax WDV schedules.`,
        `আয়কর আইন ২০২৩ কর ডব্লিউডিভিসহ ${succeededIds.size}টি স্থায়ী সম্পদ নিবন্ধিত হয়েছে।`,
      );
      setFeedback(msg);
      onChanged?.(msg);
    } catch (err) {
      if (succeededIds.size > 0) {
        setBatchRows((prev) => prev.filter((r) => !succeededIds.has(r.localId)));
        await loadAssets();
      }
      setError(apiErrorMessage(err));
    } finally {
      setBatchSaving(false);
    }
  };

  // Preview for Depreciation Run Modal
  const deprPreview = useMemo(() => {
    let totalDeprPoisha = 0n;
    let totalTaxDeprPoisha = 0n;

    const list = assets
      .filter((a) => a.status === 'ACTIVE')
      .map((asset) => {
        const bookDepr = calculateMonthlyBookDepreciationPoisha(asset);
        const taxDepr = calculateMonthlyTaxDepreciationPoisha(asset);
        const currentCarrying = BigInt(asset.carryingAmountPoisha);
        const currentTaxWdv = BigInt(asset.taxWdvPoisha);
        const newCarrying = currentCarrying - bookDepr;
        const newTaxWdv = currentTaxWdv - taxDepr;
        const remainingMonths = asset.usefulLifeMonths - asset.monthsDepreciated;
        const isFinalMonthAbsorbed = remainingMonths <= 1 && bookDepr > 0n;

        totalDeprPoisha += bookDepr;
        totalTaxDeprPoisha += taxDepr;

        return {
          asset,
          bookDepr,
          taxDepr,
          currentCarrying,
          newCarrying,
          currentTaxWdv,
          newTaxWdv,
          isFinalMonthAbsorbed,
        };
      });

    return { list, totalDeprPoisha, totalTaxDeprPoisha };
  }, [assets]);

  // Action: Execute Depreciation Run
  const handleExecuteDepreciationRun = async () => {
    if (!selectedPeriodId && openPeriods.length > 0) {
      setError(L('Please select an open fiscal period.', 'একটি উন্মুক্ত হিসাবকাল নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await ledgerApi.runDepreciation(companyId, {
        periodId: selectedPeriodId || (openPeriods[0]?.id ?? 'period-01'),
        runDate,
      });

      setShowDepreciationModal(false);
      const totalPoisha = res?.totalDepreciationPoisha
        ? BigInt(res.totalDepreciationPoisha)
        : deprPreview.totalDeprPoisha;
      setFeedback(
        L(
          `Monthly depreciation run executed: ${formatPoisha(totalPoisha)} posted to GL.`,
          `মাসিক অবচয় সম্পন্ন হয়েছে: লেজারে ${formatPoisha(totalPoisha)} পোস্ট হয়েছে।`,
        ),
      );
      onChanged?.(L('Monthly depreciation posted to General Ledger', 'সাধারণ লেজারে মাসিক অবচয় পোস্ট হয়েছে'));
      await loadAssets();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // Preview for Asset Disposal Modal
  const disposalPreview = useMemo(() => {
    if (!disposingAsset) return null;
    const originalCost = BigInt(disposingAsset.originalCostPoisha);
    const accumulatedDepr = BigInt(disposingAsset.accumulatedDepreciationPoisha);
    const carryingAmount = originalCost - accumulatedDepr;
    const taxWdv = BigInt(disposingAsset.taxWdvPoisha);
    const proceeds = bdtToPoisha(dispProceedsBdt || '0');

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
  }, [disposingAsset, dispProceedsBdt]);

  // Action: Execute Asset Disposal
  const handleExecuteDisposal = async () => {
    if (!disposingAsset) return;
    setBusy(true);
    setError(null);
    try {
      const proceeds = bdtToPoisha(dispProceedsBdt || '0');
      if (proceeds < 0n) {
        throw new Error(L('Proceeds cannot be negative.', 'বিক্রয়লব্ধ অর্থ ঋণাত্মক হতে পারে না।'));
      }

      const res = await ledgerApi.disposeFixedAsset(companyId, disposingAsset.id, {
        disposalDate: dispDate,
        proceedsBdt: dispProceedsBdt,
        bankAccountId: dispBankAccountId,
        gainAccountId: dispGainAccountId,
        lossAccountId: dispLossAccountId,
        notes: dispNotes,
      });

      if (res?.asset) {
        setAssets((prev) => prev.map((a) => (a.id === res.asset.id ? res.asset : a)));
      } else {
        await loadAssets();
      }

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
                    setShowDepreciationModal(true);
                  }}
                  disabled={loading || busy || kpis.activeCount === 0}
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
              {L(`${kpis.activeCount} active assets registered`, `${kpis.activeCount}টি সক্রিয় সম্পদ নিবন্ধিত`)}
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
          subtitle={L(
            'ITA 2023 Third Schedule WDV rates and GL accounts (1210-1270 / 1299 / 5410) auto-fill from Category.',
            'শ্রেণি নির্বাচন করলে আয়কর ২০২৩ তৃতীয় তফসিল হার ও খাতা স্বয়ংক্রিয়ভাবে পূর্ণ হয়।',
          )}
          onAddRow={addBatchRow}
          addRowLabel={L('Add Asset Row', 'নতুন সারি')}
          onAddMultipleRows={(count) =>
            setBatchRows((prev) => [
              ...prev,
              ...Array.from({ length: count }, (_, i) => makeEmptyBatchAssetRow(prev.length + i)),
            ])
          }
          pasteHint={L(
            'Paste from Excel: Code | Asset Name | Category | YYYY-MM-DD | Cost | Salvage · Alt+D fills down',
            'এক্সেল পেস্ট: কোড | নাম | শ্রেণি | তারিখ | ক্রয়মূল্য | অবশেষ · Alt+D নিচে কপি',
          )}
          toolbarRight={
            <button
              type="button"
              onClick={() => void handleSaveBatchAssets()}
              disabled={batchSaving || busy}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              <Save size={14} aria-hidden />
              {batchSaving ? L('Saving Batch…', 'সংরক্ষণ হচ্ছে…') : L('Save Batch Assets', 'ব্যাচ সম্পদ সংরক্ষণ')}
            </button>
          }
        >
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
                <th className="w-36">{L('Auto WDV & GL', 'স্বয়ংক্রিয় হার ও খাতা')}</th>
                <th className="w-10 text-center" />
              </tr>
            </thead>
            <tbody>
              {batchRows.map((row, idx) => {
                const defaults = CATEGORY_STATUTORY_DEFAULTS[row.assetCategory];
                const gl = resolveCategoryGlAccounts(row.assetCategory, accounts);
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
                        value={row.assetCategory}
                        onChange={(e) => updateBatchRow(idx, { assetCategory: e.target.value as FixedAssetCategory })}
                        data-sheet-row={idx}
                        data-sheet-col="category"
                        onKeyDown={(e) => batchNav.handleCellKeyDown(idx, 'category', e)}
                        className="ql-sheet-select"
                      >
                        {Object.entries(CATEGORY_STATUTORY_DEFAULTS).map(([key, meta]) => (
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
                        onChange={(e) => updateBatchRow(idx, { acquisitionDate: e.target.value })}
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
                        onChange={(e) => updateBatchRow(idx, { originalCostBdt: normalizeNumericPaste(e.target.value) })}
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
                        onChange={(e) => updateBatchRow(idx, { salvageValueBdt: normalizeNumericPaste(e.target.value) })}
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
                        label={`WDV ${bpsToPercent(defaults.taxWdvRateBps)} · ${gl.assetAccount?.code ?? '12xx'}`}
                        title={`Asset ${gl.assetAccount?.code ?? ''} · AccDep ${gl.accDepAccount?.code ?? ''} · Exp ${gl.depExpAccount?.code ?? ''}`}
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
                  <option value="BUILDING">{L('Building', 'ভবন')}</option>
                  <option value="PLANT_MACHINERY">{L('Plant & Machinery', 'যন্ত্রপাতি ও কারখানা')}</option>
                  <option value="OFFICE_EQUIPMENT">{L('Office Equipment', 'অফিস সরঞ্জাম')}</option>
                  <option value="FURNITURE">{L('Furniture & Fixtures', 'আসবাবপত্র')}</option>
                  <option value="VEHICLES">{L('Motor Vehicles', 'যানবাহন')}</option>
                  <option value="COMPUTERS">{L('Computers & Hardware', 'কম্পিউটার ও হার্ডওয়্যার')}</option>
                </select>
              </label>
              <label className="block">
                <span className="sr-only">{L('Filter by status', 'অবস্থা অনুযায়ী ফিল্টার')}</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'DISPOSED')}
                  className="ql-select min-h-9 text-[13px]"
                >
                  <option value="ALL">{L('All Statuses', 'সকল অবস্থা')}</option>
                  <option value="ACTIVE">{L('Active Only', 'শুধুমাত্র সক্রিয়')}</option>
                  <option value="DISPOSED">{L('Disposed Only', 'শুধুমাত্র নিষ্পত্তি')}</option>
                </select>
              </label>
            </div>
            <div className="ql-num text-[12px] text-ql-ink-muted">
              {L(`Showing ${filteredAssets.length} of ${assets.length} assets`, `${assets.length}টির মধ্যে ${filteredAssets.length}টি সম্পদ প্রদর্শিত`)}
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
                const catMeta = CATEGORY_STATUTORY_DEFAULTS[asset.assetCategory] || {
                  labelEn: asset.assetCategory,
                  labelBn: asset.assetCategory,
                };
                const isDisposed = asset.status === 'DISPOSED';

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
                      <span className={`ql-badge ${isDisposed ? 'ql-badge-neutral' : 'ql-badge-success'}`}>
                        {isDisposed ? L('Disposed', 'নিষ্পত্তি') : L('Active', 'সক্রিয়')}
                      </span>
                    </td>
                    <td className="text-right">
                      {!isDisposed && canPost ? (
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setDisposingAsset(asset);
                            setDispProceedsBdt(asset.carryingAmountBdt || '0.00');
                            setDispDate(dateToday());
                          }}
                          className="ql-btn ql-btn-secondary ql-btn-sm"
                        >
                          {L('Dispose', 'নিষ্পত্তি')}
                        </button>
                      ) : isDisposed && asset.disposalJournalId ? (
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
              disabled={busy}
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
                'Selecting category automatically sets the ITA 2023 3rd Schedule Tax WDV rate.',
                'শ্রেণি নির্বাচন করলে আয়কর আইন ২০২৩ তৃতীয় তফশিলের কর অবচয় হার স্বয়ংক্রিয়ভাবে নির্ধারিত হয়।',
              )}
              required
            >
              <select
                value={regCategory}
                onChange={(e) => handleCategoryChange(e.target.value as FixedAssetCategory)}
                className="ql-select w-full text-[13px]"
              >
                <option value="BUILDING">{L('Building & Factory Premises (Tax WDV: 10%)', 'ভবন ও কারখানা প্রাঙ্গণ (কর ডব্লিউডিভি: ১০%)')}</option>
                <option value="PLANT_MACHINERY">{L('Plant & Heavy Machinery (Tax WDV: 20%)', 'ভারী যন্ত্রপাতি ও সরঞ্জাম (কর ডব্লিউডিভি: ২০%)')}</option>
                <option value="OFFICE_EQUIPMENT">{L('Office Equipment (Tax WDV: 10%)', 'অফিস সরঞ্জাম (কর ডব্লিউডিভি: ১০%)')}</option>
                <option value="FURNITURE">{L('Furniture & Fixtures (Tax WDV: 10%)', 'আসবাবপত্র ও ফিটিংস (কর ডব্লিউডিভি: ১০%)')}</option>
                <option value="VEHICLES">{L('Motor Vehicles & Logistics (Tax WDV: 20%)', 'মোটরযান ও পরিবহন (কর ডব্লিউডিভি: ২০%)')}</option>
                <option value="COMPUTERS">{L('Computer Hardware & Servers (Tax WDV: 30%)', 'কম্পিউটার হার্ডওয়্যার ও সার্ভার (কর ডব্লিউডিভি: ৩০%)')}</option>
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

            {/* GL Accounts */}
            <div className="space-y-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
              <p className="text-[12px] font-semibold text-ql-ink">
                {L('General Ledger Account Mappings', 'সাধারণ লেজার হিসাব ম্যাপিং')}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={L('Asset Cost (Asset)', 'সম্পদ ব্যয় (সম্পদ)')} required>
                  <select
                    value={regAssetAccountId}
                    onChange={(e) => setRegAssetAccountId(e.target.value)}
                    className="ql-select w-full text-[12px]"
                    required
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} - {acc.nameEn}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={L('Accumulated Depr. (Contra-Asset)', 'পুঞ্জীভূত অবচয় (বিপরীত সম্পদ)')} required>
                  <select
                    value={regAccDepAccountId}
                    onChange={(e) => setRegAccDepAccountId(e.target.value)}
                    className="ql-select w-full text-[12px]"
                    required
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} - {acc.nameEn}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={L('Depr. Expense (P&L)', 'অবচয় ব্যয় (লাভ-ক্ষতি)')} required>
                  <select
                    value={regDepExpAccountId}
                    onChange={(e) => setRegDepExpAccountId(e.target.value)}
                    className="ql-select w-full text-[12px]"
                    required
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} - {acc.nameEn}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>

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
              onClick={handleExecuteDepreciationRun}
              disabled={busy || deprPreview.totalDeprPoisha <= 0n}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              {busy ? L('Posting Journal…', 'পোস্ট হচ্ছে…') : L('Execute & Post Depreciation Journal', 'অবচয় জার্নাল পোস্ট করুন')}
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
                onChange={(e) => setSelectedPeriodId(e.target.value)}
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
            <Field label={L('Run / Posting Date', 'পোস্টিংয়ের তারিখ')} required>
              <input
                type="date"
                value={runDate}
                onChange={(e) => setRunDate(e.target.value)}
                className="ql-input text-[13px]"
                required
              />
            </Field>
          </div>

          {/* Asset Depreciation Run Preview Table */}
          <DataTableContainer
            maxHeightClassName="max-h-56"
            header={
              <p className="text-[12px] font-semibold text-ql-ink">
                {L(
                  `Assets to Depreciate (${deprPreview.list.length} active assets)`,
                  `অবচয়যোগ্য সম্পদ তালিকা (${deprPreview.list.length}টি সক্রিয় সম্পদ)`,
                )}
              </p>
            }
          >
            <table className="ql-table text-[12px]">
              <caption className="sr-only">
                {L('Monthly depreciation run preview', 'মাসিক অবচয় পোস্টিং প্রিভিউ')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Asset', 'সম্পদ')}</th>
                  <th scope="col" className="text-right">{L('Current Carrying', 'বর্তমান বহিমূল্য')}</th>
                  <th scope="col" className="text-right">{L('Monthly Charge', 'মাসিক চার্জ')}</th>
                  <th scope="col" className="text-right">{L('New Carrying', 'নতুন বহিমূল্য')}</th>
                  <th scope="col" className="text-right">{L('New Tax WDV', 'নতুন কর ডব্লিউডিভি')}</th>
                </tr>
              </thead>
              <tbody>
                {deprPreview.list.map((item) => (
                  <tr key={item.asset.id}>
                    <td>
                      <span className="ql-num font-medium text-ql-ink">{item.asset.assetCode}</span>
                      <span className="ml-1.5 text-ql-ink-muted">{item.asset.nameEn}</span>
                      {item.isFinalMonthAbsorbed ? (
                        <span className="ml-1.5 ql-badge ql-badge-warn">
                          {L('Remainder Absorbed', 'অবশিষ্টাংশ সমন্বয়')}
                        </span>
                      ) : null}
                    </td>
                    <td className="ql-num">
                      {fmtMoney(item.currentCarrying)}
                    </td>
                    <td className="ql-num font-semibold text-ql-warning">
                      {fmtMoney(item.bookDepr)}
                    </td>
                    <td className="ql-num text-ql-success">
                      {fmtMoney(item.newCarrying)}
                    </td>
                    <td className="ql-num text-ql-info">
                      {fmtMoney(item.newTaxWdv)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>

          {/* Balanced Double Entry GL Journal Preview */}
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
            <div className="flex items-center justify-between border-b border-ql-border pb-2">
              <span className="text-[12px] font-semibold text-ql-ink">
                {L('Balanced General Ledger Journal Preview', 'ভারসাম্যপূর্ণ সাধারণ লেজার জার্নাল প্রিভিউ')}
              </span>
              <span className="ql-badge ql-badge-success">
                <CheckCircle2 size={12} aria-hidden />
                {L('Balanced Double-Entry', 'সম্পূর্ণ ভারসাম্যপূর্ণ')}
              </span>
            </div>
            <div className="mt-2 space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between border-b border-ql-border/50 py-1">
                <div>
                  <span className="ql-num font-semibold text-ql-ink">DR 5810 / 5400</span>{' '}
                  <span className="text-ql-ink-muted">{L('Depreciation Expense (P&L)', 'অবচয় ব্যয় (লাভ-ক্ষতি)')}</span>
                </div>
                <span className="ql-num font-semibold text-ql-ink">
                  {fmtMoney(deprPreview.totalDeprPoisha)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <div className="pl-4">
                  <span className="ql-num font-semibold text-ql-ink">CR 1520 / 1619</span>{' '}
                  <span className="text-ql-ink-muted">{L('Accumulated Depreciation (Balance Sheet)', 'পুঞ্জীভূত অবচয় (ব্যালেন্স শিট)')}</span>
                </div>
                <span className="ql-num font-semibold text-ql-ink">
                  {fmtMoney(deprPreview.totalDeprPoisha)}
                </span>
              </div>
            </div>
          </div>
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
              disabled={busy}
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
                hint={L('Cash or receivable amount agreed for disposal.', 'সম্পদ বিক্রয় বাবদ প্রাপ্ত বা প্রাপ্য অর্থ।')}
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

            {/* Accounts */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label={L('Settlement Account (Bank/Cash)', 'নিষ্পত্তি হিসাব (ব্যাংক/নগদ)')} required>
                <select
                  value={dispBankAccountId}
                  onChange={(e) => setDispBankAccountId(e.target.value)}
                  className="ql-select w-full text-[12px]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} - {acc.nameEn}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Gain Account (P&L)', 'লাভ হিসাব (লাভ-ক্ষতি)')} required>
                <select
                  value={dispGainAccountId}
                  onChange={(e) => setDispGainAccountId(e.target.value)}
                  className="ql-select w-full text-[12px]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} - {acc.nameEn}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={L('Loss Account (P&L)', 'ক্ষতি হিসাব (লাভ-ক্ষতি)')} required>
                <select
                  value={dispLossAccountId}
                  onChange={(e) => setDispLossAccountId(e.target.value)}
                  className="ql-select w-full text-[12px]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.code} - {acc.nameEn}
                    </option>
                  ))}
                </select>
              </Field>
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
                    <span className="font-semibold text-ql-ink">{L('DR Bank / Receivable', 'ডেবিট ব্যাংক / প্রাপ্য')}</span>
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
