import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, UserMinus, UserPlus } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { ApiError } from '../../auth/api';
import {
  masterApi,
  type Party,
  type PartyOpeningDocumentType,
  type PartyOpeningItem,
  type PartyType,
  type PartyWriteInput,
} from '../../masters/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';

const PARTY_TYPE_LABELS: Record<PartyType, [string, string]> = {
  CUSTOMER: ['Customer', 'গ্রাহক'],
  SUPPLIER: ['Supplier', 'সরবরাহকারী'],
  BOTH: ['Customer & supplier', 'গ্রাহক ও সরবরাহকারী'],
};

const OPENING_TYPE_LABELS: Record<PartyOpeningDocumentType, [string, string]> = {
  SALES_INVOICE: ['Sales invoice', 'বিক্রয় চালান'],
  CREDIT_NOTE: ['Credit note', 'ক্রেডিট নোট'],
  PURCHASE_BILL: ['Purchase bill', 'ক্রয় বিল'],
  EXPENSE_VOUCHER: ['Expense voucher', 'ব্যয় ভাউচার'],
};

interface PartyFormState {
  code: string;
  nameEn: string;
  nameBn: string;
  type: PartyType;
  bin: string;
  tin: string;
  addressEn: string;
  addressBn: string;
  phone: string;
  email: string;
  creditDays: string;
  creditLimit: string;
  isWithholdingBuyer: boolean;
  isGovernment: boolean;
}

function emptyPartyForm(): PartyFormState {
  return {
    code: '',
    nameEn: '',
    nameBn: '',
    type: 'CUSTOMER',
    bin: '',
    tin: '',
    addressEn: '',
    addressBn: '',
    phone: '',
    email: '',
    creditDays: '0',
    creditLimit: '0',
    isWithholdingBuyer: false,
    isGovernment: false,
  };
}

function formFromParty(party: Party): PartyFormState {
  return {
    code: party.code,
    nameEn: party.nameEn,
    nameBn: party.nameBn ?? '',
    type: party.type,
    bin: party.bin ?? '',
    tin: party.tin ?? '',
    addressEn: party.addressEn ?? '',
    addressBn: party.addressBn ?? '',
    phone: party.phone ?? '',
    email: party.email ?? '',
    creditDays: String(party.creditDays),
    creditLimit: party.creditLimitBdt,
    isWithholdingBuyer: party.isWithholdingBuyer,
    isGovernment: party.isGovernment,
  };
}

export function PartyPanel({ initialSearch = '' }: { initialSearch?: string }) {
  const { locale } = usePreferences();
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canManage = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');

  const [search, setSearch] = useState(initialSearch);
  const [type, setType] = useState<PartyType | 'ALL'>('ALL');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [parties, setParties] = useState<Party[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const didAutoOpenRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PartyFormState>(emptyPartyForm);
  const [saving, setSaving] = useState(false);

  const [statusTarget, setStatusTarget] = useState<Party | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PartyOpeningItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonError, setCancelReasonError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [openingParty, setOpeningParty] = useState<Party | null>(null);
  const [openingItems, setOpeningItems] = useState<PartyOpeningItem[]>([]);
  const [openingLoading, setOpeningLoading] = useState(false);
  const [openingForm, setOpeningForm] = useState({
    documentType: 'SALES_INVOICE' as PartyOpeningDocumentType,
    documentNo: '',
    dueDate: '',
    amount: '',
    base: '',
    memo: '',
  });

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
      const result = await masterApi.parties(companyId, {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(type === 'ALL' ? {} : { type }),
        includeInactive,
        page,
        pageSize,
      });
      setParties(result.parties);
      setTotal(result.total);
      if (
        result.parties.length === 0 &&
        !search.trim() &&
        type === 'ALL' &&
        !includeInactive &&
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
  }, [companyId, search, type, includeInactive, page, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const openOpeningItems = async (party: Party) => {
    setOpeningParty(party);
    setOpeningItems([]);
    setOpeningLoading(true);
    try {
      const result = await masterApi.openingItems(companyId, party.id, true);
      setOpeningItems(result.items);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setOpeningLoading(false);
    }
  };

  const save = async () => {
    if (!companyId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const input: PartyWriteInput = {
        code: form.code,
        nameEn: form.nameEn,
        nameBn: form.nameBn || null,
        type: form.type,
        bin: form.bin || null,
        tin: form.tin || null,
        addressEn: form.addressEn || null,
        addressBn: form.addressBn || null,
        phone: form.phone || null,
        email: form.email || null,
        creditDays: Number(form.creditDays || 0),
        creditLimit: form.creditLimit || '0',
        isWithholdingBuyer: form.isWithholdingBuyer,
        isGovernment: form.isGovernment,
      };
      if (editingId) {
        await masterApi.updateParty(companyId, editingId, input);
        setNotice(L('Party updated.', 'পক্ষ হালনাগাদ হয়েছে।'));
      } else {
        await masterApi.createParty(companyId, input);
        setNotice(L('Party created.', 'পক্ষ তৈরি হয়েছে।'));
      }
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyPartyForm());
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError && caught.fieldErrors ? apiErrorMessage(caught) : apiErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = (party: Party) => {
    setStatusTarget(party);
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
      if (deactivating) await masterApi.deactivateParty(companyId, statusTarget.id, trimmed);
      else await masterApi.reactivateParty(companyId, statusTarget.id, trimmed);
      setNotice(deactivating ? L('Party deactivated.', 'পক্ষ নিষ্ক্রিয় হয়েছে।') : L('Party reactivated.', 'পক্ষ পুনরায় সক্রিয় হয়েছে।'));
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

  const createOpeningItem = async () => {
    if (!openingParty) return;
    setError(null);
    try {
      await masterApi.createOpeningItem(companyId, openingParty.id, {
        documentType: openingForm.documentType,
        documentNo: openingForm.documentNo,
        dueDate: openingForm.dueDate,
        amount: openingForm.amount,
        base: openingForm.base || null,
        memo: openingForm.memo || null,
      });
      setOpeningForm({
        documentType: 'SALES_INVOICE',
        documentNo: '',
        dueDate: '',
        amount: '',
        base: '',
        memo: '',
      });
      await openOpeningItems(openingParty);
      setNotice(L('Opening item recorded. It is an AR/AP schedule until the GL opening batch is posted.', 'উদ্বোধনী আইটেম রেকর্ড হয়েছে। জিএল উদ্বোধনী ব্যাচ পোস্ট না হওয়া পর্যন্ত এটি এআর/এপি সিডিউল।'));
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const cancelOpeningItem = (item: PartyOpeningItem) => {
    if (!openingParty) return;
    setCancelTarget(item);
    setCancelReason('');
    setCancelReasonError(null);
  };

  const executeCancelOpeningItem = async () => {
    if (!openingParty || !cancelTarget) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3 || trimmed.length > 500) {
      setCancelReasonError(L('Enter a cancellation reason between 3 and 500 characters.', '৩ থেকে ৫০০ অক্ষরের মধ্যে বাতিলের কারণ লিখুন।'));
      return;
    }
    setConfirmLoading(true);
    setError(null);
    try {
      await masterApi.cancelOpeningItem(companyId, openingParty.id, cancelTarget.id, trimmed);
      setCancelTarget(null);
      setCancelReason('');
      await openOpeningItems(openingParty);
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setCancelTarget(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  interface BatchPartyRow {
    localId: string;
    code: string;
    nameEn: string;
    type: PartyType;
    bin: string;
    tin: string;
    creditDays: string;
    creditLimit: string;
    phone: string;
    isWithholdingBuyer: boolean;
  }

  const makeEmptyBatchParty = useCallback(
    (): BatchPartyRow => ({
      localId: `party-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: '',
      nameEn: '',
      type: 'CUSTOMER',
      bin: '',
      tin: '',
      creditDays: '30',
      creditLimit: '0',
      phone: '',
      isWithholdingBuyer: false,
    }),
    [],
  );

  const [batchParties, setBatchParties] = useState<BatchPartyRow[]>(() =>
    [0, 1, 2].map((idx) => ({
      localId: `party-init-${idx}`,
      code: '',
      nameEn: '',
      type: 'CUSTOMER',
      bin: '',
      tin: '',
      creditDays: '30',
      creditLimit: '0',
      phone: '',
      isWithholdingBuyer: false,
    })),
  );
  const [batchSaving, setBatchSaving] = useState(false);

  const updateBatchParty = useCallback((idx: number, patch: Partial<BatchPartyRow>) => {
    setBatchParties((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }, []);

  const partySheetNav = useSpreadsheetNavigation({
    rowCount: batchParties.length,
    onAddRow: () => setBatchParties((prev) => [...prev, makeEmptyBatchParty()]),
    onFillDownCell: (fromRow, col) => {
      const src = batchParties[fromRow];
      if (!src) return;
      if (col === 'type') updateBatchParty(fromRow + 1, { type: src.type });
      else if (col === 'creditDays') updateBatchParty(fromRow + 1, { creditDays: src.creditDays });
      else if (col === 'creditLimit') updateBatchParty(fromRow + 1, { creditLimit: src.creditLimit });
    },
    onPasteRows: (matrix, startRow) => {
      setBatchParties((prev) => {
        const next = [...prev];
        while (next.length < startRow + matrix.length) {
          next.push(makeEmptyBatchParty());
        }
        matrix.forEach((cols, offset) => {
          const existing = next[startRow + offset]!;
          const [code, nameEn, typeRaw, bin, tin, creditDays, creditLimit, phone] = cols;
          const upType = typeRaw?.trim().toUpperCase() ?? '';
          const parsedType: PartyType =
            upType.includes('BOTH')
              ? 'BOTH'
              : upType.includes('SUP')
                ? 'SUPPLIER'
                : upType.includes('CUST')
                  ? 'CUSTOMER'
                  : existing.type;
          next[startRow + offset] = {
            ...existing,
            code: code?.trim() || existing.code,
            nameEn: nameEn?.trim() || existing.nameEn,
            type: parsedType,
            bin: bin?.replace(/\D/g, '') || existing.bin,
            tin: tin?.replace(/\D/g, '') || existing.tin,
            creditDays: creditDays ? normalizeNumericPaste(creditDays).replace(/\..*/, '') : existing.creditDays,
            creditLimit: creditLimit ? normalizeNumericPaste(creditLimit) : existing.creditLimit,
            phone: phone?.trim() || existing.phone,
          };
        });
        return next;
      });
    },
  });

  const saveBatchParties = async () => {
    const partial = batchParties.find((r) => Boolean(r.code.trim()) !== Boolean(r.nameEn.trim()));
    if (partial) {
      setError(L('Each populated row requires both Party Code and English name.', 'প্রতিটি সারিতে কোড ও ইংরেজি নাম উভয়ই আবশ্যক।'));
      return;
    }
    const ready = batchParties.filter((r) => r.code.trim() && r.nameEn.trim());
    if (ready.length === 0) {
      setError(L('Enter at least one party code and name.', 'কমপক্ষে একটি পক্ষের কোড ও নাম লিখুন।'));
      return;
    }
    setBatchSaving(true);
    setError(null);
    setNotice(null);
    const createdIds = new Set<string>();
    try {
      for (const row of ready) {
        await masterApi.createParty(companyId, {
          code: row.code.trim(),
          nameEn: row.nameEn.trim(),
          nameBn: null,
          type: row.type,
          bin: row.bin.trim() || null,
          tin: row.tin.trim() || null,
          addressEn: null,
          addressBn: null,
          phone: row.phone.trim() || null,
          email: null,
          creditDays: Number(row.creditDays || 0),
          creditLimit: row.creditLimit.trim() || '0',
          isWithholdingBuyer: row.isWithholdingBuyer,
          isGovernment: false,
        });
        createdIds.add(row.localId);
      }
      setBatchParties([makeEmptyBatchParty(), makeEmptyBatchParty(), makeEmptyBatchParty()]);
      setFormOpen(false);
      setNotice(L(`Created ${createdIds.size} party profile(s).`, `${createdIds.size}টি পক্ষ তৈরি হয়েছে।`));
      await load();
    } catch (caught) {
      if (createdIds.size > 0) {
        setBatchParties((prev) => prev.filter((r) => !createdIds.has(r.localId)));
        await load();
      }
      setError(apiErrorMessage(caught));
    } finally {
      setBatchSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-ql-ink">{L('Parties', 'পক্ষ')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Customers and suppliers are archived instead of deleted so past invoices and ledgers stay complete. Enter BIN or TIN if registered.',
              'গ্রাহক ও সরবরাহকারীদের মুছে না ফেলে নিষ্ক্রিয় করা হয় যাতে পূর্বের চালান ও খতিয়ান অক্ষুণ্ণ থাকে। নিবন্ধিত থাকলে বিআইএন বা টিআইএন লিখুন।',
            )}
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setForm(emptyPartyForm());
              setFormOpen((open) => !open);
            }}
            className="ql-btn ql-btn-primary min-h-10 text-[13px]"
          >
            <Plus size={15} />
            {L('New party', 'নতুন পক্ষ')}
          </button>
        ) : null}
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {formOpen && !editingId ? (
        <SpreadsheetGrid
          locale={locale}
          containerRef={partySheetNav.containerRef}
          title={L('Batch Add Customers / Suppliers', 'স্প্রেডশিটে একসঙ্গে গ্রাহক / সরবরাহকারী যুক্ত করুন')}
          subtitle={L(
            'Validates 13-digit Bangladesh VAT BIN and 12-digit e-TIN inline while entering multiple parties.',
            'একাধিক গ্রাহক ও সরবরাহকারীর ১৩-অঙ্কের বিআইএন এবং ১২-অঙ্কের ই-টিআইএন যাচাইসহ দ্রুত এন্ট্রি করুন।',
          )}
          onAddRow={() => setBatchParties((prev) => [...prev, makeEmptyBatchParty()])}
          addRowLabel={L('Add Party Row', 'পক্ষের সারি')}
          onAddMultipleRows={(count) =>
            setBatchParties((prev) => [...prev, ...Array.from({ length: count }, () => makeEmptyBatchParty())])
          }
          pasteHint={L(
            'Paste from Excel: Code | Name | Type | 13-digit BIN | 12-digit e-TIN | Credit Days | Limit | Phone · Alt+D fills down',
            'এক্সেল পেস্ট: কোড | নাম | ধরন | বিআইএন | ই-টিআইএন | ক্রেডিট দিন | সীমা | ফোন · Alt+D নিচে কপি',
          )}
          toolbarRight={
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary ql-btn-sm">
                {L('Close', 'বন্ধ')}
              </button>
              <button
                type="button"
                disabled={batchSaving}
                onClick={() => void saveBatchParties()}
                className="ql-btn ql-btn-primary ql-btn-sm"
              >
                {batchSaving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Batch Parties', 'ব্যাচ পক্ষ সংরক্ষণ')}
              </button>
            </div>
          }
        >
          <table className="ql-sheet w-full min-w-[1060px]">
            <thead>
              <tr>
                <th className="w-9 text-center">#</th>
                <th className="w-28">{L('Code', 'কোড')} *</th>
                <th className="min-w-[200px]">{L('English Name', 'ইংরেজি নাম')} *</th>
                <th className="w-36">{L('Type', 'ধরন')}</th>
                <th className="w-40">{L('BIN (13d)', 'বিআইএন')}</th>
                <th className="w-36">{L('e-TIN (12d)', 'ই-টিআইএন')}</th>
                <th className="w-24 text-right">{L('Terms (d)', 'শর্ত (দিন)')}</th>
                <th className="w-28 text-right">{L('Limit (BDT)', 'সীমা')}</th>
                <th className="w-32">{L('Phone', 'ফোন')}</th>
                <th className="w-20 text-center">{L('WHT', 'উৎসে কর')}</th>
                <th className="w-10 text-center" />
              </tr>
            </thead>
            <tbody>
              {batchParties.map((row, idx) => {
                const binDigits = row.bin.replace(/\D/g, '');
                const tinDigits = row.tin.replace(/\D/g, '');
                const binOk = binDigits.length === 0 || binDigits.length === 13;
                const tinOk = tinDigits.length === 0 || tinDigits.length === 12;
                return (
                  <tr key={row.localId}>
                    <td className="ql-sheet-rownum">{idx + 1}</td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num"
                        placeholder="CUST-001"
                        maxLength={32}
                        value={row.code}
                        onChange={(e) => updateBatchParty(idx, { code: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="code"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'code', e)}
                        onPaste={(e) => partySheetNav.handleCellPaste(idx, 'code', e)}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input"
                        placeholder={L('Legal company / person name', 'প্রতিষ্ঠানের নাম')}
                        maxLength={200}
                        value={row.nameEn}
                        onChange={(e) => updateBatchParty(idx, { nameEn: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="name"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'name', e)}
                        onPaste={(e) => partySheetNav.handleCellPaste(idx, 'name', e)}
                      />
                    </td>
                    <td>
                      <select
                        className="ql-sheet-select"
                        value={row.type}
                        onChange={(e) => updateBatchParty(idx, { type: e.target.value as PartyType })}
                        data-sheet-row={idx}
                        data-sheet-col="type"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'type', e)}
                      >
                        {(Object.keys(PARTY_TYPE_LABELS) as PartyType[]).map((key) => (
                          <option key={key} value={key}>{L(...PARTY_TYPE_LABELS[key])}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div className="flex items-center gap-1 pr-1">
                        <input
                          className="ql-sheet-input ql-num"
                          placeholder="000123456-0101"
                          maxLength={32}
                          value={row.bin}
                          onChange={(e) => updateBatchParty(idx, { bin: e.target.value })}
                          data-sheet-row={idx}
                          data-sheet-col="bin"
                          onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'bin', e)}
                          onPaste={(e) => partySheetNav.handleCellPaste(idx, 'bin', e)}
                        />
                        {binDigits ? (
                          <span className={`shrink-0 text-[12px] font-semibold ${binOk ? 'text-ql-success' : 'text-ql-warning'}`}>
                            {binDigits.length}/13
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-1 pr-1">
                        <input
                          className="ql-sheet-input ql-num"
                          placeholder="123456789012"
                          maxLength={32}
                          value={row.tin}
                          onChange={(e) => updateBatchParty(idx, { tin: e.target.value })}
                          data-sheet-row={idx}
                          data-sheet-col="tin"
                          onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'tin', e)}
                          onPaste={(e) => partySheetNav.handleCellPaste(idx, 'tin', e)}
                        />
                        {tinDigits ? (
                          <span className={`shrink-0 text-[12px] font-semibold ${tinOk ? 'text-ql-success' : 'text-ql-warning'}`}>
                            {tinDigits.length}/12
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num text-right"
                        type="number"
                        min={0}
                        max={3650}
                        value={row.creditDays}
                        onChange={(e) => updateBatchParty(idx, { creditDays: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="creditDays"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'creditDays', e)}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num text-right"
                        inputMode="decimal"
                        value={row.creditLimit}
                        onChange={(e) => updateBatchParty(idx, { creditLimit: normalizeNumericPaste(e.target.value) })}
                        data-sheet-row={idx}
                        data-sheet-col="creditLimit"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'creditLimit', e)}
                        onPaste={(e) => partySheetNav.handleCellPaste(idx, 'creditLimit', e)}
                      />
                    </td>
                    <td>
                      <input
                        className="ql-sheet-input ql-num"
                        placeholder="+8801..."
                        maxLength={32}
                        value={row.phone}
                        onChange={(e) => updateBatchParty(idx, { phone: e.target.value })}
                        data-sheet-row={idx}
                        data-sheet-col="phone"
                        onKeyDown={(e) => partySheetNav.handleCellKeyDown(idx, 'phone', e)}
                      />
                    </td>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        checked={row.isWithholdingBuyer}
                        onChange={(e) => updateBatchParty(idx, { isWithholdingBuyer: e.target.checked })}
                        aria-label={L('Withholding buyer', 'উৎসে কর কাটার ক্রেতা')}
                      />
                    </td>
                    <td className="text-center">
                      <SheetRemoveButton
                        disabled={batchParties.length <= 1}
                        label={L('Remove row', 'সারি মুছুন')}
                        onClick={() => setBatchParties((prev) => prev.filter((r) => r.localId !== row.localId))}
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
          <h3 className="text-[15px] font-semibold text-ql-ink">
            {L('Edit party', 'পক্ষ সম্পাদনা')}
          </h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Field label={L('Code', 'কোড')} required>
              <input className={INPUT_CLASS} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} maxLength={32} />
            </Field>
            <Field label={L('English name', 'ইংরেজি নাম')} required>
              <input className={INPUT_CLASS} value={form.nameEn} onChange={(event) => setForm({ ...form, nameEn: event.target.value })} maxLength={200} />
            </Field>
            <Field label={L('Bangla name', 'বাংলা নাম')}>
              <input className={INPUT_CLASS} value={form.nameBn} onChange={(event) => setForm({ ...form, nameBn: event.target.value })} maxLength={200} />
            </Field>
            <Field label={L('Type', 'ধরন')}>
              <select className={INPUT_CLASS} value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as PartyType })}>
                {(Object.keys(PARTY_TYPE_LABELS) as PartyType[]).map((key) => (
                  <option key={key} value={key}>{L(...PARTY_TYPE_LABELS[key])}</option>
                ))}
              </select>
            </Field>
            <Field label={L('BIN', 'বিআইএন')} hint={L('13 digits; formatting is removed on save.', '১৩ সংখ্যা; সংরক্ষণে ফরম্যাটিং সরানো হয়।')}>
              <input className={INPUT_CLASS} value={form.bin} onChange={(event) => setForm({ ...form, bin: event.target.value })} maxLength={32} />
            </Field>
            <Field label={L('TIN', 'টিআইএন')} hint={L('12 digits; formatting is removed on save.', '১২ সংখ্যা; সংরক্ষণে ফরম্যাটিং সরানো হয়।')}>
              <input className={INPUT_CLASS} value={form.tin} onChange={(event) => setForm({ ...form, tin: event.target.value })} maxLength={32} />
            </Field>
            <Field label={L('Credit days', 'ক্রেডিট দিন')}>
              <input className={INPUT_CLASS} type="number" min={0} max={3650} value={form.creditDays} onChange={(event) => setForm({ ...form, creditDays: event.target.value })} />
            </Field>
            <Field label={L('Credit limit (BDT)', 'ক্রেডিট সীমা (টাকা)')}>
              <input className={`${INPUT_CLASS} ql-num`} inputMode="decimal" value={form.creditLimit} onChange={(event) => setForm({ ...form, creditLimit: event.target.value })} />
            </Field>
            <Field label={L('Phone', 'ফোন')}>
              <input className={INPUT_CLASS} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={32} />
            </Field>
            <Field label={L('Email', 'ইমেইল')}>
              <input className={INPUT_CLASS} type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} maxLength={320} />
            </Field>
            <Field label={L('English address', 'ইংরেজি ঠিকানা')}>
              <input className={INPUT_CLASS} value={form.addressEn} onChange={(event) => setForm({ ...form, addressEn: event.target.value })} maxLength={500} />
            </Field>
            <Field label={L('Bangla address', 'বাংলা ঠিকানা')}>
              <input className={INPUT_CLASS} value={form.addressBn} onChange={(event) => setForm({ ...form, addressBn: event.target.value })} maxLength={500} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={form.isWithholdingBuyer} onChange={(event) => setForm({ ...form, isWithholdingBuyer: event.target.checked })} />
              {L('Withholding buyer', 'উৎসে কর কাটার ক্রেতা')}
            </label>
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={form.isGovernment} onChange={(event) => setForm({ ...form, isGovernment: event.target.checked })} />
              {L('Government entity', 'সরকারি প্রতিষ্ঠান')}
            </label>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void save()} disabled={saving} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
              {saving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save party', 'পক্ষ সংরক্ষণ')}
            </button>
            <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              {L('Cancel', 'বাতিল')}
            </button>
          </div>
        </section>
      ) : null}

      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[220px] flex-1">
              <span className="sr-only">{L('Search code, name, BIN or TIN', 'কোড, নাম, বিআইএন বা টিআইএন খুঁজুন')}</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-subtle" />
              <input
                className={`${INPUT_CLASS} pl-9`}
                placeholder={L('Search code, name, BIN or TIN', 'কোড, নাম, বিআইএন বা টিআইএন খুঁজুন')}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className="block">
              <span className="sr-only">{L('Party type', 'পক্ষের ধরন')}</span>
              <select
                className={`${INPUT_CLASS} w-auto`}
                value={type}
                onChange={(event) => {
                  setType(event.target.value as PartyType | 'ALL');
                  setPage(1);
                }}
              >
                <option value="ALL">{L('All types', 'সব ধরন')}</option>
                {(Object.keys(PARTY_TYPE_LABELS) as PartyType[]).map((key) => (
                  <option key={key} value={key}>{L(...PARTY_TYPE_LABELS[key])}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(event) => {
                  setIncludeInactive(event.target.checked);
                  setPage(1);
                }}
              />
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
            <span>{L(`${total} parties`, `${total} পক্ষ`)}</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="ql-btn ql-btn-ghost ql-btn-sm disabled:opacity-40">{L('Previous', 'পূর্ববর্তী')}</button>
              <span className="ql-num">{page} / {Math.max(1, Math.ceil(total / pageSize))}</span>
              <button type="button" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage((value) => value + 1)} className="ql-btn ql-btn-ghost ql-btn-sm disabled:opacity-40">{L('Next', 'পরবর্তী')}</button>
            </div>
          </div>
        }
      >
        <table className="ql-table w-full min-w-[860px] text-left text-[13px]">
          <caption className="sr-only">{L('Parties directory', 'পক্ষ তালিকা')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">{L('Code', 'কোড')}</th>
              <th scope="col" className="text-left">{L('Name', 'নাম')}</th>
              <th scope="col" className="text-left">{L('Type', 'ধরন')}</th>
              <th scope="col" className="text-left">{L('BIN / TIN', 'বিআইএন / টিআইএন')}</th>
              <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th>
              <th scope="col" className="text-left">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && parties.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  <td colSpan={7} className="py-3">
                    <div className="ql-skeleton h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : parties.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-[13px] text-ql-ink-muted">{L('No parties found.', 'কোনো পক্ষ পাওয়া যায়নি।')}</td></tr>
            ) : parties.map((party) => (
              <tr key={party.id} className="align-top">
                <td className="ql-num text-[12px] text-ql-ink">{party.code}</td>
                <td>
                  <p className="font-semibold text-ql-ink">{party.nameEn}</p>
                  {party.nameBn ? <p className="text-[12px] text-ql-ink-muted">{party.nameBn}</p> : null}
                </td>
                <td>{L(...PARTY_TYPE_LABELS[party.type])}</td>
                <td className="ql-num text-[12px] text-ql-ink-muted">{party.bin || '—'}<br />{party.tin || '—'}</td>
                <td className="text-right ql-num text-[12px] text-ql-ink">{party.creditDays}d · {party.creditLimitBdt}</td>
                <td>
                  <span className={party.status === 'ACTIVE' ? 'ql-badge ql-badge-success' : 'ql-badge ql-badge-neutral'}>{humanizeEnumLabel(party.status, locale)}</span>
                </td>
                <td>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <button type="button" onClick={() => void openOpeningItems(party)} className="ql-btn ql-btn-secondary ql-btn-sm">
                      {L('Opening items', 'উদ্বোধনী আইটেম')}
                    </button>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(party.id);
                          setForm(formFromParty(party));
                          setFormOpen(true);
                        }}
                        className="ql-btn ql-btn-secondary ql-btn-sm"
                      >
                        <Pencil size={12} /> {L('Edit', 'সম্পাদনা')}
                      </button>
                    ) : null}
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => changeStatus(party)}
                        className="ql-btn ql-btn-secondary ql-btn-sm"
                      >
                        {party.status === 'ACTIVE' ? <UserMinus size={12} /> : <UserPlus size={12} />}
                        {party.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      {openingParty ? (
        <section className="ql-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold text-ql-ink">{L('Opening items', 'উদ্বোধনী আইটেম')} · {openingParty.code}</h3>
              <p className="mt-1 text-[12px] text-ql-ink-muted">
                {L('These are AR/AP schedules. They do not post to the GL; include them in the approved opening-balance batch.', 'এগুলো এআর/এপি সিডিউল। এগুলো জিএল-এ পোস্ট হয় না; অনুমোদিত উদ্বোধনী ব্যালেন্স ব্যাচে অন্তর্ভুক্ত করুন।')}
              </p>
            </div>
            <button type="button" onClick={() => setOpeningParty(null)} className="ql-btn ql-btn-secondary ql-btn-sm">{L('Close', 'বন্ধ')}</button>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-6">
            <label className="block">
              <span className="sr-only">{L('Document type', 'নথির ধরন')}</span>
              <select className={INPUT_CLASS} value={openingForm.documentType} onChange={(event) => setOpeningForm({ ...openingForm, documentType: event.target.value as PartyOpeningDocumentType })}>
                {(Object.keys(OPENING_TYPE_LABELS) as PartyOpeningDocumentType[]).map((key) => (
                  <option key={key} value={key}>{L(...OPENING_TYPE_LABELS[key])}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">{L('Document number', 'নথি নং')}</span>
              <input className={INPUT_CLASS} placeholder={L('Document no.', 'নথি নং')} value={openingForm.documentNo} onChange={(event) => setOpeningForm({ ...openingForm, documentNo: event.target.value })} />
            </label>
            <label className="block">
              <span className="sr-only">{L('Due date', 'মেয়াদের তারিখ')}</span>
              <input className={INPUT_CLASS} type="date" value={openingForm.dueDate} onChange={(event) => setOpeningForm({ ...openingForm, dueDate: event.target.value })} />
            </label>
            <label className="block">
              <span className="sr-only">{L('Amount BDT', 'টাকা')}</span>
              <input className={`${INPUT_CLASS} ql-num`} inputMode="decimal" placeholder={L('Amount BDT', 'টাকা')} value={openingForm.amount} onChange={(event) => setOpeningForm({ ...openingForm, amount: event.target.value })} />
            </label>
            <label className="block">
              <span className="sr-only">{L('Base BDT', 'ভিত্তি টাকা')}</span>
              <input className={`${INPUT_CLASS} ql-num`} inputMode="decimal" placeholder={L('Base BDT', 'ভিত্তি টাকা')} value={openingForm.base} onChange={(event) => setOpeningForm({ ...openingForm, base: event.target.value })} />
            </label>
            <button type="button" onClick={() => void createOpeningItem()} disabled={!canManage || openingLoading} className="ql-btn ql-btn-primary min-h-11 text-[13px]">{L('Add', 'যোগ')}</button>
          </div>
          <DataTableContainer className="mt-3">
            <table className="ql-table w-full min-w-[720px] text-left text-[13px]">
              <caption className="sr-only">{L('Party opening items', 'পক্ষের উদ্বোধনী আইটেম')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Document', 'নথি')}</th>
                  <th scope="col">{L('Due', 'মেয়াদ')}</th>
                  <th scope="col" className="text-right">{L('Amount', 'পরিমাণ')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col" className="text-right">{L('Action', 'কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody>
                {openingLoading && openingItems.length === 0 ? (
                  Array.from({ length: 2 }).map((_, idx) => (
                    <tr key={`skeleton-${idx}`}>
                      <td colSpan={5} className="py-3">
                        <div className="ql-skeleton h-5 w-full" />
                      </td>
                    </tr>
                  ))
                ) : openingItems.length === 0 ? (
                  <tr><td colSpan={5} className="px-2 py-4 text-center text-[12px] text-ql-ink-muted">{L('No opening items.', 'কোনো উদ্বোধনী আইটেম নেই।')}</td></tr>
                ) : openingItems.map((item) => (
                  <tr key={item.id}>
                    <td><span className="ql-num text-[12px] font-medium text-ql-ink">{item.documentNo}</span><br /><span className="text-[12px] text-ql-ink-muted">{L(...OPENING_TYPE_LABELS[item.documentType])}</span></td>
                    <td className="ql-num text-[12px] text-ql-ink-muted">{item.dueDate}</td>
                    <td className="text-right ql-num text-[12px] text-ql-ink">{item.amountBdt}</td>
                    <td>{humanizeEnumLabel(item.status, locale)}</td>
                    <td className="text-right">
                      {item.status === 'OPEN' && canManage ? (
                        <button type="button" onClick={() => cancelOpeningItem(item)} className="ql-btn ql-btn-secondary ql-btn-sm">{L('Cancel', 'বাতিল')}</button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        </section>
      ) : null}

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
            ? L('Deactivate party?', 'পক্ষ নিষ্ক্রিয় করবেন?')
            : L('Reactivate party?', 'পক্ষ পুনরায় সক্রিয় করবেন?')
        }
        description={
          statusTarget
            ? statusTarget.status === 'ACTIVE'
              ? L(
                  `Deactivate ${statusTarget.code} — ${statusTarget.nameEn}? It stays in history and on existing documents but cannot be used for new entries.`,
                  `${statusTarget.code} — ${statusTarget.nameEn} নিষ্ক্রিয় করবেন? এটি ইতিহাসে থাকবে কিন্তু নতুন এন্ট্রিতে ব্যবহার করা যাবে না।`,
                )
              : L(`Reactivate ${statusTarget.code} — ${statusTarget.nameEn}?`, `${statusTarget.code} — ${statusTarget.nameEn} পুনরায় সক্রিয় করবেন?`)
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
            placeholder={L('State why this party status is changing…', 'কেন এই পক্ষের অবস্থা পরিবর্তন হচ্ছে লিখুন…')}
          />
          {statusReasonError ? (
            <p role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">{statusReasonError}</p>
          ) : null}
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={cancelTarget !== null}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason('');
          setCancelReasonError(null);
        }}
        onConfirm={() => void executeCancelOpeningItem()}
        locale={locale}
        loading={confirmLoading}
        confirmDisabled={cancelReason.trim().length < 3}
        tone="danger"
        title={L('Cancel opening item?', 'উদ্বোধনী আইটেম বাতিল করবেন?')}
        description={L(
          'Cancel this opening item? It remains in history and cannot be reused for new allocations.',
          'এই উদ্বোধনী আইটেম বাতিল করবেন? এটি ইতিহাসে থাকবে এবং নতুন বরাদ্দে ব্যবহার করা যাবে না।',
        )}
        confirmLabel={L('Cancel item', 'আইটেম বাতিল')}
      >
        <Field
          label={L('Cancellation reason (3–500 characters)', 'বাতিলের কারণ (৩–৫০০ অক্ষর)')}
          required
        >
          <textarea
            rows={2}
            value={cancelReason}
            onChange={(event) => {
              setCancelReason(event.target.value);
              if (cancelReasonError) setCancelReasonError(null);
            }}
            className={INPUT_CLASS}
            maxLength={500}
            placeholder={L('Enter cancellation reason…', 'বাতিলের কারণ লিখুন…')}
          />
          {cancelReasonError ? (
            <p role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">{cancelReasonError}</p>
          ) : null}
        </Field>
      </ConfirmDialog>
    </div>
  );
}
