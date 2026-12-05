import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import type { PilotScopeProfile } from '../../auth/types';
import type { TaxCategory } from '../../core/types';
import { setupApi, type SetupAccount } from '../../setup/api';
import { masterApi, type Item, type ItemWriteInput } from '../../masters/api';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SheetAutoChip,
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { suggestTaxCategoryFromHsCode } from '../../core/automation/entryAutomation';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';

const TAX_LABELS: Record<TaxCategory, [string, string]> = {
  STANDARD_15: ['Standard 15%', 'আদর্শ ১৫%'],
  TRADING_5: ['Trading 5%', 'বাণিজ্যিক ৫%'],
  PROCUREMENT_7_5: ['Procurement 7.5%', 'ক্রয় ৭.৫%'],
  EXPORT_ZERO: ['Export zero-rated', 'রপ্তানি শূন্য-হার'],
  EXEMPT: ['Exempt', 'মুক্ত'],
  REVERSE_CHARGE: ['Reverse charge', 'রিভার্স চার্জ'],
  OUT_OF_SCOPE: ['Out of scope', 'পরিধির বাইরে'],
};
const TAX_ORDER = Object.keys(TAX_LABELS) as TaxCategory[];

interface ItemFormState {
  sku: string;
  hsCode: string;
  nameEn: string;
  nameBn: string;
  unit: string;
  unitBn: string;
  isStockItem: boolean;
  defaultTaxCategory: TaxCategory;
  inventoryAccountId: string;
  expenseAccountId: string;
}

export function emptyItemForm(pilotScopeProfile: PilotScopeProfile = 'full'): ItemFormState {
  return {
    sku: '',
    hsCode: '',
    nameEn: '',
    nameBn: '',
    unit: 'pcs',
    unitBn: '',
    isStockItem: pilotScopeProfile !== 'service_sme',
    defaultTaxCategory: 'STANDARD_15',
    inventoryAccountId: '',
    expenseAccountId: '',
  };
}

export function ItemPanel({ initialSearch = '' }: { initialSearch?: string }) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const isServiceSmePilot = auth.pilotScopeProfile === 'service_sme';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canManage = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');

  const [search, setSearch] = useState(initialSearch);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [stockOnly, setStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const didAutoOpenRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ItemFormState>(() => emptyItemForm(auth.pilotScopeProfile));
  const [saving, setSaving] = useState(false);

  const [statusTarget, setStatusTarget] = useState<Item | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const pageSize = 25;

  useEffect(() => {
    setSearch(initialSearch);
    setPage(1);
  }, [initialSearch]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await masterApi.items(companyId, {
        ...(search.trim() ? { search: search.trim() } : {}),
        includeInactive,
        stockOnly,
        page,
        pageSize,
      });
      setItems(result.items);
      setTotal(result.total);
      if (
        result.items.length === 0 &&
        !search.trim() &&
        !includeInactive &&
        !stockOnly &&
        page === 1 &&
        canManage &&
        !didAutoOpenRef.current
      ) {
        didAutoOpenRef.current = true;
        setFormOpen(true);
      }
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, search, includeInactive, stockOnly, page, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!companyId) return;
    void setupApi
      .accounts(companyId)
      .then((result) => setAccounts(result.accounts))
      .catch((caught) => setError(apiErrorMessage(caught)));
  }, [companyId]);

  const assetAccounts = accounts.filter((account) => account.isActive && account.accountType === 'ASSET');
  const expenseAccounts = accounts.filter((account) => account.isActive && account.accountType === 'EXPENSE');

  const defaultInventoryAccountId =
    assetAccounts.find((a) => a.code === '1310' || a.code === '1300')?.id ?? assetAccounts[0]?.id ?? '';
  const defaultExpenseAccountId =
    expenseAccounts.find((a) => a.code === '5100' || a.code === '5110')?.id ?? expenseAccounts[0]?.id ?? '';

  interface BatchItemRow {
    localId: string;
    sku: string;
    hsCode: string;
    nameEn: string;
    unit: string;
    isStockItem: boolean;
    defaultTaxCategory: TaxCategory;
    inventoryAccountId: string;
    expenseAccountId: string;
  }

  const makeEmptyBatchItem = useCallback(
    (): BatchItemRow => ({
      localId: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sku: '',
      hsCode: '',
      nameEn: '',
      unit: 'pcs',
      isStockItem: !isServiceSmePilot,
      defaultTaxCategory: 'STANDARD_15',
      inventoryAccountId: defaultInventoryAccountId,
      expenseAccountId: defaultExpenseAccountId,
    }),
    [defaultExpenseAccountId, defaultInventoryAccountId, isServiceSmePilot],
  );

  const [batchRows, setBatchRows] = useState<BatchItemRow[]>(() =>
    [0, 1, 2].map((idx) => ({
      localId: `item-init-${idx}`,
      sku: '',
      hsCode: '',
      nameEn: '',
      unit: 'pcs',
      isStockItem: !isServiceSmePilot,
      defaultTaxCategory: 'STANDARD_15',
      inventoryAccountId: '',
      expenseAccountId: '',
    })),
  );
  const [batchSaving, setBatchSaving] = useState(false);

  useEffect(() => {
    if (!isServiceSmePilot) return;
    setForm((prev) => (editingId ? prev : prev.isStockItem ? { ...prev, isStockItem: false } : prev));
    setBatchRows((prev) => prev.map((row) => (row.isStockItem ? { ...row, isStockItem: false } : row)));
  }, [editingId, isServiceSmePilot]);

  useEffect(() => {
    if (!defaultInventoryAccountId && !defaultExpenseAccountId) return;
    setBatchRows((prev) =>
      prev.map((row) => ({
        ...row,
        inventoryAccountId: row.inventoryAccountId || defaultInventoryAccountId,
        expenseAccountId: row.expenseAccountId || defaultExpenseAccountId,
      })),
    );
  }, [defaultInventoryAccountId, defaultExpenseAccountId]);

  const updateBatchRow = useCallback((idx: number, patch: Partial<BatchItemRow>) => {
    setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }, []);

  const itemSheetNav = useSpreadsheetNavigation({
    rowCount: batchRows.length,
    onAddRow: () => setBatchRows((prev) => [...prev, makeEmptyBatchItem()]),
    onFillDownCell: (fromRow, col) => {
      const src = batchRows[fromRow];
      if (!src) return;
      if (col === 'unit') updateBatchRow(fromRow + 1, { unit: src.unit });
      else if (col === 'tax') updateBatchRow(fromRow + 1, { defaultTaxCategory: src.defaultTaxCategory });
      else if (col === 'inv') updateBatchRow(fromRow + 1, { inventoryAccountId: src.inventoryAccountId });
      else if (col === 'exp') updateBatchRow(fromRow + 1, { expenseAccountId: src.expenseAccountId });
    },
    onPasteRows: (matrix, startRow) => {
      setBatchRows((prev) => {
        const next = [...prev];
        while (next.length < startRow + matrix.length) {
          next.push(makeEmptyBatchItem());
        }
        matrix.forEach((cols, offset) => {
          const existing = next[startRow + offset]!;
          const [sku, hsCode, nameEn, unit, typeRaw, taxRaw] = cols;
          const hs = hsCode?.trim() ?? existing.hsCode;
          const hsSuggested = suggestTaxCategoryFromHsCode(hs);
          const isStock = isServiceSmePilot
            ? false
            : typeRaw
              ? !typeRaw.trim().toUpperCase().includes('SERV') && !typeRaw.trim().toUpperCase().includes('NON')
              : existing.isStockItem;
          next[startRow + offset] = {
            ...existing,
            sku: sku?.trim() || existing.sku,
            hsCode: hs,
            nameEn: nameEn?.trim() || existing.nameEn,
            unit: unit?.trim() || existing.unit,
            isStockItem: isStock,
            defaultTaxCategory: (taxRaw?.trim().toUpperCase() as TaxCategory) || hsSuggested || existing.defaultTaxCategory,
          };
        });
        return next;
      });
    },
  });

  const saveBatchItems = async () => {
    const partial = batchRows.find((r) => Boolean(r.sku.trim()) !== Boolean(r.nameEn.trim()));
    if (partial) {
      setError(L('Each populated row requires both SKU and English name.', 'প্রতিটি সারিতে এসকেইউ ও ইংরেজি নাম উভয়ই আবশ্যক।'));
      return;
    }
    const ready = batchRows.filter((r) => r.sku.trim() && r.nameEn.trim());
    if (ready.length === 0) {
      setError(L('Enter at least one item SKU and name.', 'কমপক্ষে একটি আইটেমের এসকেইউ ও নাম লিখুন।'));
      return;
    }
    setBatchSaving(true);
    setError(null);
    setNotice(null);
    const createdIds = new Set<string>();
    try {
      for (const row of ready) {
        await masterApi.createItem(companyId, {
          sku: row.sku.trim(),
          hsCode: row.hsCode.trim() || null,
          nameEn: row.nameEn.trim(),
          nameBn: null,
          unit: row.unit.trim() || 'pcs',
          unitBn: null,
          isStockItem: row.isStockItem,
          defaultTaxCategory: row.defaultTaxCategory,
          inventoryAccountId: row.isStockItem ? (row.inventoryAccountId || defaultInventoryAccountId || null) : null,
          expenseAccountId: row.expenseAccountId || defaultExpenseAccountId || null,
        });
        createdIds.add(row.localId);
      }
      setBatchRows([makeEmptyBatchItem(), makeEmptyBatchItem(), makeEmptyBatchItem()]);
      setFormOpen(false);
      setNotice(L(`Created ${createdIds.size} item(s).`, `${createdIds.size}টি আইটেম তৈরি হয়েছে।`));
      await load();
    } catch (caught) {
      if (createdIds.size > 0) {
        setBatchRows((prev) => prev.filter((r) => !createdIds.has(r.localId)));
        await load();
      }
      setError(apiErrorMessage(caught));
    } finally {
      setBatchSaving(false);
    }
  };

  const save = async () => {
    if (!companyId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const input: ItemWriteInput = {
        sku: form.sku,
        hsCode: form.hsCode || null,
        nameEn: form.nameEn,
        nameBn: form.nameBn || null,
        unit: form.unit,
        unitBn: form.unitBn || null,
        isStockItem: form.isStockItem,
        defaultTaxCategory: form.defaultTaxCategory,
        inventoryAccountId: form.isStockItem ? form.inventoryAccountId || null : null,
        expenseAccountId: form.expenseAccountId || null,
      };
      if (editingId) {
        await masterApi.updateItem(companyId, editingId, input);
        setNotice(L('Item updated.', 'আইটেম হালনাগাদ হয়েছে।'));
      } else {
        await masterApi.createItem(companyId, input);
        setNotice(L('Item created.', 'আইটেম তৈরি হয়েছে।'));
      }
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyItemForm(auth.pilotScopeProfile));
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = (item: Item) => {
    setStatusTarget(item);
    setStatusReason('');
    setStatusReasonError(null);
  };

  const executeStatusChange = async () => {
    if (!statusTarget) return;
    const trimmed = statusReason.trim();
    if (trimmed.length < 3 || trimmed.length > 500) {
      setStatusReasonError(L('Enter a reason between 3 and 500 characters.', '৩ থেকে ৫০০ অক্ষরের মধ্যে একটি কারণ লিখুন।'));
      return;
    }
    const deactivating = statusTarget.status === 'ACTIVE';
    setConfirmLoading(true);
    setError(null);
    try {
      if (deactivating) await masterApi.deactivateItem(companyId, statusTarget.id, trimmed);
      else await masterApi.reactivateItem(companyId, statusTarget.id, trimmed);
      setNotice(deactivating ? L('Item deactivated.', 'আইটেম নিষ্ক্রিয় হয়েছে।') : L('Item reactivated.', 'আইটেম পুনরায় সক্রিয় হয়েছে।'));
      setStatusTarget(null);
      setStatusReason('');
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setStatusTarget(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-ql-ink">{L('Items', 'আইটেম')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Quantities carry four decimal places (kg, metres, litres). A stock item must point at an inventory asset account and an expense/COGS account from this company.',
              'পরিমাণে চার দশমিক স্থান (কেজি, মিটার, লিটার)। স্টক আইটেমকে এই কোম্পানির ইনভেন্টরি অ্যাসেট ও ব্যয়/সিওজিএস হিসাবে সংযুক্ত করতে হবে।',
            )}
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setForm(emptyItemForm(auth.pilotScopeProfile));
              setFormOpen((open) => !open);
            }}
            className="ql-btn ql-btn-primary min-h-10 text-[13px]"
          >
            <Plus size={15} />
            {L('New item', 'নতুন আইটেম')}
          </button>
        ) : null}
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {formOpen && !editingId ? (
        <SpreadsheetGrid
          locale={locale}
          containerRef={itemSheetNav.containerRef}
          title={L('Batch Add Items / Services', 'স্প্রেডশিটে একসঙ্গে আইটেম যুক্ত করুন')}
          subtitle={L(
            'Enter HS Code (e.g. 5208 textile, 8471 IT, 3004 pharma) to auto-suggest statutory VAT rate.',
            'এইচএস কোড লিখলে প্রযোজ্য ভ্যাট হার স্বয়ংক্রিয়ভাবে প্রস্তাবিত হয়।',
          )}
          onAddRow={() => setBatchRows((prev) => [...prev, makeEmptyBatchItem()])}
          addRowLabel={L('Add Item Row', 'আইটেম সারি')}
          onAddMultipleRows={(count) =>
            setBatchRows((prev) => [...prev, ...Array.from({ length: count }, () => makeEmptyBatchItem())])
          }
          pasteHint={L(
            'Paste from Excel: SKU | HS Code | Name (EN) | Unit | Type (STOCK/SERVICE) | Tax Category · Alt+D fills down',
            'এক্সেল পেস্ট: SKU | HS Code | নাম | একক | ধরন | কর · Alt+D নিচে কপি',
          )}
          toolbarRight={
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary ql-btn-sm">
                {L('Close', 'বন্ধ')}
              </button>
              <button
                type="button"
                disabled={batchSaving}
                onClick={() => void saveBatchItems()}
                className="ql-btn ql-btn-primary ql-btn-sm"
              >
                {batchSaving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Batch Items', 'ব্যাচ আইটেম সংরক্ষণ')}
              </button>
            </div>
          }
        >
          <table className="ql-sheet w-full min-w-[1060px]">
            <thead>
              <tr>
                <th className="w-9 text-center">#</th>
                <th className="w-28">{L('SKU', 'এসকেইউ')} *</th>
                <th className="w-28">{L('HS Code', 'এইচএস কোড')}</th>
                <th className="min-w-[200px]">{L('English Name', 'ইংরেজি নাম')} *</th>
                <th className="w-20">{L('Unit', 'একক')} *</th>
                <th className="w-28">{L('Type', 'ধরন')}</th>
                <th className="w-40">{L('Default VAT', 'ডিফল্ট ভ্যাট')}</th>
                <th className="w-44">{L('Inventory GL', 'ইনভেন্টরি খাতা')}</th>
                <th className="w-44">{L('Expense / COGS GL', 'ব্যয় খাতা')}</th>
                <th className="w-10 text-center" />
              </tr>
            </thead>
            <tbody>
              {batchRows.map((row, idx) => {
                const hsHint = suggestTaxCategoryFromHsCode(row.hsCode);
                return (
                  <tr key={row.localId}>
                    <td className="ql-sheet-rownum">{idx + 1}</td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num"
                        placeholder="SKU-001"
                        maxLength={64}
                        value={row.sku}
                        onChange={(e) => updateBatchRow(idx, { sku: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="sku"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'sku', e)}
                        onPaste={(e) => itemSheetNav.handleCellPaste(idx, 'sku', e)}
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-1 pr-1">
                        <input
                          className="ql-sheet-input ql-num"
                          placeholder="8471.30"
                          maxLength={20}
                          value={row.hsCode}
                          onChange={(e) => {
                            const hs = e.target.value;
                            const autoTax = suggestTaxCategoryFromHsCode(hs);
                            updateBatchRow(idx, {
                              hsCode: hs,
                              ...(autoTax ? { defaultTaxCategory: autoTax } : {}),
                            });
                          }}
                          data-sheet-row={idx}
                          data-sheet-col="hs"
                          onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'hs', e)}
                          onPaste={(e) => itemSheetNav.handleCellPaste(idx, 'hs', e)}
                        />
                        {hsHint && hsHint !== row.defaultTaxCategory ? (
                          <SheetAutoChip
                            label="VAT"
                            title={L(`Apply suggested VAT category (${hsHint})`, `প্রস্তাবিত ভ্যাট (${hsHint}) প্রয়োগ করুন`)}
                            onApply={() => updateBatchRow(idx, { defaultTaxCategory: hsHint })}
                          />
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input"
                        placeholder={L('Item / product name', 'আইটেম বা সেবার নাম')}
                        maxLength={200}
                        value={row.nameEn}
                        onChange={(e) => updateBatchRow(idx, { nameEn: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="name"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'name', e)}
                        onPaste={(e) => itemSheetNav.handleCellPaste(idx, 'name', e)}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input"
                        placeholder="pcs"
                        maxLength={20}
                        value={row.unit}
                        onChange={(e) => updateBatchRow(idx, { unit: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="unit"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'unit', e)}
                      />
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.isStockItem ? 'STOCK' : 'SERVICE'}
                        onChange={(e) => updateBatchRow(idx, { isStockItem: e.target.value === 'STOCK' })}
                        data-sheet-row={idx}
                        data-sheet-col="type"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'type', e)}
                      >
                        {!isServiceSmePilot ? <option value="STOCK">{L('Stock Item', 'স্টক পণ্য')}</option> : null}
                        <option value="SERVICE">{L('Service', 'সেবা')}</option>
                      </select>
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.defaultTaxCategory}
                        onChange={(e) => updateBatchRow(idx, { defaultTaxCategory: e.target.value as TaxCategory })}
                        data-sheet-row={idx}
                        data-sheet-col="tax"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'tax', e)}
                      >
                        {TAX_ORDER.map((key) => <option key={key} value={key}>{L(...TAX_LABELS[key])}</option>)}
                      </select>
                    </td>
                    <td>
                      {row.isStockItem ? (
                        <select
                          className="ql-sheet-select"
                          value={row.inventoryAccountId}
                          onChange={(e) => updateBatchRow(idx, { inventoryAccountId: e.target.value })}
                          data-sheet-row={idx}
                          data-sheet-col="inv"
                          onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'inv', e)}
                        >
                          <option value="">{L('Select asset GL…', 'অ্যাসেট…')}</option>
                          {assetAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}
                        </select>
                      ) : (
                        <span className="ql-sheet-cell-pad block text-[12px] text-ql-ink-muted">—</span>
                      )}
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.expenseAccountId}
                        onChange={(e) => updateBatchRow(idx, { expenseAccountId: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="exp"
                        onKeyDown={(e) => itemSheetNav.handleCellKeyDown(idx, 'exp', e)}
                      >
                        <option value="">{L('Select expense GL…', 'ব্যয় খাতা…')}</option>
                        {expenseAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}
                      </select>
                    </td>
                    <td className="text-center">
                      <SheetRemoveButton
                        disabled={batchRows.length <= 1}
                        label={L('Remove row', 'সারি মুছুন')}
                        onClick={() => setBatchRows((prev) => prev.filter((r) => r.localId !== row.localId))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </SpreadsheetGrid>
      ) : formOpen && editingId ? (
        <section className="ql-card p-4">
          <h3 className="text-[15px] font-semibold text-ql-ink">{L('Edit item', 'আইটেম সম্পাদনা')}</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Field label="SKU" required>
              <input className={INPUT_CLASS} value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} maxLength={64} />
            </Field>
            <Field label={L('HS code', 'এইচএস কোড')} hint={L('Auto-suggests statutory VAT category if matched.', 'সংশ্লিষ্ট হলে স্বয়ংক্রিয় ভ্যাট শ্রেণি প্রস্তাব করে।')}>
              <input
                className={INPUT_CLASS}
                value={form.hsCode}
                onChange={(event) => {
                  const hs = event.target.value;
                  const hsVat = suggestTaxCategoryFromHsCode(hs);
                  setForm({ ...form, hsCode: hs, ...(hsVat ? { defaultTaxCategory: hsVat } : {}) });
                }}
                maxLength={20}
              />
            </Field>
            <Field label={L('English name', 'ইংরেজি নাম')} required>
              <input className={INPUT_CLASS} value={form.nameEn} onChange={(event) => setForm({ ...form, nameEn: event.target.value })} maxLength={200} />
            </Field>
            <Field label={L('Bangla name', 'বাংলা নাম')}>
              <input className={INPUT_CLASS} value={form.nameBn} onChange={(event) => setForm({ ...form, nameBn: event.target.value })} maxLength={200} />
            </Field>
            <Field label={L('Unit', 'একক')} required hint={L('Example: kg, metre, pcs.', 'উদাহরণ: কেজি, মিটার, পিস।')}>
              <input className={INPUT_CLASS} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} maxLength={20} />
            </Field>
            <Field label={L('Bangla unit', 'বাংলা একক')}>
              <input className={INPUT_CLASS} value={form.unitBn} onChange={(event) => setForm({ ...form, unitBn: event.target.value })} maxLength={40} />
            </Field>
            <Field label={L('Default tax category', 'ডিফল্ট কর শ্রেণি')}>
              <select className={INPUT_CLASS} value={form.defaultTaxCategory} onChange={(event) => setForm({ ...form, defaultTaxCategory: event.target.value as TaxCategory })}>
                {TAX_ORDER.map((key) => <option key={key} value={key}>{L(...TAX_LABELS[key])}</option>)}
              </select>
            </Field>
            <Field label={L('Inventory account', 'ইনভেন্টরি হিসাব')} required={form.isStockItem}>
              <select className={INPUT_CLASS} value={form.inventoryAccountId} onChange={(event) => setForm({ ...form, inventoryAccountId: event.target.value })}>
                <option value="">{L('Choose an asset account', 'অ্যাসেট হিসাব বেছে নিন')}</option>
                {assetAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}
              </select>
            </Field>
            <Field label={L('Expense / COGS account', 'ব্যয় / সিওজিএস হিসাব')} required={form.isStockItem}>
              <select className={INPUT_CLASS} value={form.expenseAccountId} onChange={(event) => setForm({ ...form, expenseAccountId: event.target.value })}>
                <option value="">{L('Choose an expense account', 'ব্যয় হিসাব বেছে নিন')}</option>
                {expenseAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.nameEn}</option>)}
              </select>
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px] font-medium text-ql-ink">
            <input
              type="checkbox"
              checked={form.isStockItem}
              disabled={isServiceSmePilot && !form.isStockItem}
              onChange={(event) => setForm({ ...form, isStockItem: event.target.checked })}
            />
            {L('Stock item (moves through the inventory subledger)', 'স্টক আইটেম (ইনভেন্টরি সাবলেজারে চলে)')}
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="ql-btn ql-btn-primary min-h-10 text-[13px]">{saving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save item', 'আইটেম সংরক্ষণ')}</button>
            <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">{L('Cancel', 'বাতিল')}</button>
          </div>
        </section>
      ) : null}

      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[220px] flex-1">
              <span className="sr-only">{L('Search SKU, name or HS code', 'এসকেইউ, নাম বা এইচএস কোড খুঁজুন')}</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-subtle" />
              <input
                className={`${INPUT_CLASS} pl-9`}
                placeholder={L('Search SKU, name or HS code', 'এসকেইউ, নাম বা এইচএস কোড খুঁজুন')}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={stockOnly} onChange={(event) => { setStockOnly(event.target.checked); setPage(1); }} />
              {L('Stock only', 'শুধু স্টক')}
            </label>
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={includeInactive} onChange={(event) => { setIncludeInactive(event.target.checked); setPage(1); }} />
              {L('Include inactive', 'নিষ্ক্রিয় সহ')}
            </label>
            <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
            <span>{L(`${total} items`, `${total} আইটেম`)}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="ql-btn ql-btn-ghost ql-btn-sm disabled:opacity-40">{L('Previous', 'পূর্ববর্তী')}</button>
              <span className="ql-num">{page} / {Math.max(1, Math.ceil(total / pageSize))}</span>
              <button type="button" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage((value) => value + 1)} className="ql-btn ql-btn-ghost ql-btn-sm disabled:opacity-40">{L('Next', 'পরবর্তী')}</button>
            </div>
          </div>
        }
      >
        <table className="ql-table w-full min-w-[920px] text-left text-[13px]">
          <caption className="sr-only">{L('Items register', 'আইটেম নিবন্ধন')}</caption>
          <thead>
            <tr>
              <th scope="col">SKU</th>
              <th scope="col">{L('Name', 'নাম')}</th>
              <th scope="col">{L('Unit', 'একক')}</th>
              <th scope="col">{L('Stock', 'স্টক')}</th>
              <th scope="col">{L('Tax', 'কর')}</th>
              <th scope="col">{L('Accounts', 'হিসাব')}</th>
              <th scope="col">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  <td colSpan={8} className="py-3">
                    <div className="ql-skeleton h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-[13px] text-ql-ink-muted">{L('No items found.', 'কোনো আইটেম পাওয়া যায়নি।')}</td></tr>
            ) : items.map((item) => (
              <tr key={item.id} className="align-top">
                <td className="ql-num text-[12px] text-ql-ink">{item.sku}</td>
                <td>
                  <p className="font-semibold text-ql-ink">{item.nameEn}</p>
                  {item.nameBn ? <p className="text-[12px] text-ql-ink-muted">{item.nameBn}</p> : null}
                </td>
                <td>{item.unit}</td>
                <td>{item.isStockItem ? L('Stock', 'স্টক') : L('Non-stock', 'স্টক নয়')}</td>
                <td>{L(...TAX_LABELS[item.defaultTaxCategory as TaxCategory])}</td>
                <td className="ql-num text-[12px] text-ql-ink-muted">
                  {item.inventoryAccountCode || '—'}<br />{item.expenseAccountCode || '—'}
                </td>
                <td><span className={item.status === 'ACTIVE' ? 'ql-badge ql-badge-success' : 'ql-badge ql-badge-neutral'}>{humanizeEnumLabel(item.status, locale)}</span></td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setForm({
                            sku: item.sku,
                            hsCode: item.hsCode ?? '',
                            nameEn: item.nameEn,
                            nameBn: item.nameBn ?? '',
                            unit: item.unit,
                            unitBn: item.unitBn ?? '',
                            isStockItem: item.isStockItem,
                            defaultTaxCategory: item.defaultTaxCategory as TaxCategory,
                            inventoryAccountId: item.inventoryAccountId ?? '',
                            expenseAccountId: item.expenseAccountId ?? '',
                          });
                          setFormOpen(true);
                        }}
                        className="ql-btn ql-btn-secondary ql-btn-sm"
                      >
                        <Pencil size={12} /> {L('Edit', 'সম্পাদনা')}
                      </button>
                    ) : null}
                    {canManage ? (
                      <button type="button" onClick={() => changeStatus(item)} className="ql-btn ql-btn-secondary ql-btn-sm">
                        {item.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <ConfirmDialog
        open={statusTarget !== null}
        onCancel={() => {
          setStatusTarget(null);
          setStatusReason('');
          setStatusReasonError(null);
        }}
        onConfirm={() => void executeStatusChange()}
        locale={locale}
        loading={confirmLoading}
        confirmDisabled={statusReason.trim().length < 3}
        tone={statusTarget?.status === 'ACTIVE' ? 'danger' : 'brand'}
        title={
          statusTarget?.status === 'ACTIVE'
            ? L('Deactivate item?', 'আইটেম নিষ্ক্রিয় করবেন?')
            : L('Reactivate item?', 'আইটেম পুনরায় সক্রিয় করবেন?')
        }
        description={
          statusTarget
            ? statusTarget.status === 'ACTIVE'
              ? L(
                  `Deactivate ${statusTarget.sku} — ${statusTarget.nameEn}? It stays in stock history but cannot be used for new movements. Items with stock on hand cannot be deactivated.`,
                  `${statusTarget.sku} — ${statusTarget.nameEn} নিষ্ক্রিয় করবেন? এটি স্টক ইতিহাসে থাকবে কিন্তু নতুন মুভমেন্টে ব্যবহার করা যাবে না। স্টক থাকা আইটেম নিষ্ক্রিয় করা যাবে না।`,
                )
              : L(`Reactivate ${statusTarget.sku}?`, `${statusTarget.sku} পুনরায় সক্রিয় করবেন?`)
            : undefined
        }
        confirmLabel={statusTarget?.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
      >
        <Field
          label={L('Reason (3–500 characters)', 'কারণ (৩–৫০০ অক্ষর)')}
          required
        >
          <textarea
            rows={2}
            value={statusReason}
            onChange={(event) => {
              setStatusReason(event.target.value);
              if (statusReasonError) setStatusReasonError(null);
            }}
            className={INPUT_CLASS}
            maxLength={500}
            placeholder={L('State why this item status is changing…', 'কেন এই আইটেমের অবস্থা পরিবর্তন হচ্ছে লিখুন…')}
          />
          {statusReasonError ? (
            <p role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">{statusReasonError}</p>
          ) : null}
        </Field>
      </ConfirmDialog>
    </div>
  );
}
