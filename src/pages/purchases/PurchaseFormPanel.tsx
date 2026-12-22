import { useQuery, useQueryClient } from '@tanstack/react-query';
import { SplitPdfCodingPane } from '../../components/precision/SplitPdfCodingPane';
import { BillAttachmentPreview } from './BillAttachmentPreview';
import { BillUploadZone } from './BillUploadZone';
import { linkedBillFilesOptions, linkBillFile, type BillAttachment } from './billAttachments';
import { threeWayMatchBadge } from './purchaseOrderMatching';
import { grnOptions, orderOptions, purchaseKey } from './purchaseWorkspace';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Plus, Save, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { ApiError } from '../../auth/api';
import { localized } from '../../core/i18n';
import { applyRateBps, bdtToPoisha, normalizeDigits, poishaToBdtNumber } from '../../core/money';
import type { TaxCategory } from '../../core/types';
import { usePreferences } from '../../preferences/AppPreferences';
import { DraftSaveIndicator, ValidationSummary, useUnsavedChangesGuard, type DraftSaveState } from '../forms/draftSupport';
import type {
  PurchaseDocument,
  PurchaseDocumentType,
  PurchaseDraftInput,
  PurchasePaymentMethod,
  PurchaseTdsNature,
} from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import { setupApi } from '../../setup/api';
import { CollapsibleStatutoryGlDrawer } from '../../components/ui/ConnectedDocumentHeader';
import {
  BalanceBeamSvg,
  TaxWaterfallBar,
  formatPoishaBdt,
  humanizeEnumLabel,
  poishaToWords,
  toBigIntSafe,
} from '../../components/ui/WorkstationVisuals';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { EntityCombobox } from '../../components/ui/EntityCombobox';
import {
  SheetAutoChip,
  SheetRemoveButton,
  SpreadsheetGrid,
  useSpreadsheetNavigation,
} from '../../components/ui/SpreadsheetGrid';
import {
  computeDueDateFromTerms,
  normalizeNumericPaste,
  suggestCodingFromDescription,
  suggestTaxCategoryFromHsCode,
} from '../../core/automation/entryAutomation';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { evaluatePurchaseSec46Status } from '../shared/bdTaxScenarios';
import type { PurchaseRefs } from './purchasesRefs';
import { addDaysIso, formatDate, newKey, PurchaseQueryError, todayIso } from './purchasesUi';

const TAX_CATEGORY_OPTIONS = [
  ['STANDARD_15', 'Standard 15% VAT', 'স্ট্যান্ডার্ড ১৫% ভ্যাট'],
  ['TRADING_5', 'Truncated trading 5%', 'হ্রাসকৃত ট্রেডিং ৫%'],
  ['PROCUREMENT_7_5', 'Procurement provider 7.5%', 'প্রকিউরমেন্ট প্রোভাইডার ৭.৫%'],
  ['EXPORT_ZERO', 'Export / zero-rated', 'রপ্তানি / শূন্য-হার'],
  ['EXEMPT', 'Exempt', 'অব্যাহতিপ্রাপ্ত'],
  ['REVERSE_CHARGE', 'Reverse charge (imported service)', 'রিভার্স চার্জ (আমদানি সেবা)'],
  ['OUT_OF_SCOPE', 'Out of scope (blocked)', 'আওতার বাইরে (ব্লকড)'],
] as const;

const TDS_OPTIONS: Array<[PurchaseTdsNature, string, string]> = [
  ['NONE', 'No TDS', 'টিডিএস প্রযোজ্য নয়'],
  ['SUPPLY_OF_GOODS', 'Supply of goods', 'পণ্য সরবরাহ'],
  ['PROFESSIONAL_OR_TECHNICAL_SERVICES', 'Professional / technical services', 'পেশাগত / কারিগরি সেবা'],
  ['COMMERCIAL_RENT', 'Commercial rent', 'বাণিজ্যিক ভাড়া'],
  ['ADVERTISING_OR_MEDIA', 'Advertising / media', 'বিজ্ঞাপন / মিডিয়া'],
  ['TRANSPORT_OR_LOGISTICS', 'Transport / logistics', 'পরিবহন / লজিস্টিকস'],
  ['CONTRACTOR_OR_SUBCONTRACTOR', 'Contractor / subcontractor', 'ঠিকাদার / উপ-ঠিকাদার'],
];

const PAYMENT_METHODS: Array<[PurchasePaymentMethod, string, string]> = [
  ['BANK', 'Bank', 'ব্যাংক'],
  ['MFS', 'MFS', 'এমএফএস'],
  ['CASH', 'Cash', 'নগদ'],
  ['CHEQUE', 'Cheque', 'চেক'],
  ['CREDIT_CARD', 'Credit card', 'ক্রেডিট কার্ড'],
];

interface FormLine {
  key: string;
  itemId: string;
  descriptionEn: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discount: string;
  taxCategory: string;
  accountId: string;
  warehouseId: string;
}

function blankLine(): FormLine {
  return {
    key: newKey('line'),
    itemId: '',
    descriptionEn: '',
    quantity: '1.0000',
    unit: '',
    unitPrice: '',
    discount: '0.00',
    taxCategory: 'STANDARD_15',
    accountId: '',
    warehouseId: '',
  };
}

function fromDocument(document: PurchaseDocument): FormLine[] {
  return document.lines.map((line) => ({
    key: line.id,
    itemId: line.itemId ?? '',
    descriptionEn: line.descriptionEn,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPriceBdt,
    discount: line.discountBdt,
    taxCategory: line.taxCategory,
    accountId: line.accountId,
    warehouseId: line.warehouseId ?? '',
  }));
}

function safeBdtToPoisha(raw: string): bigint {
  try {
    const val = bdtToPoisha(raw.trim() || '0');
    return val < 0n ? 0n : val;
  } catch {
    return 0n;
  }
}

function poishaToInput(poisha: string | bigint | null | undefined): string {
  if (poisha === null || poisha === undefined || poisha === '') return '0.00';
  const raw = toBigIntSafe(poisha);
  const safe = raw < 0n ? 0n : raw;
  return `${safe / 100n}.${(safe % 100n).toString().padStart(2, '0')}`;
}

function parseQtyScaled4(raw: string): bigint {
  const cleaned = normalizeDigits(raw).replace(/[,\s]/g, '').trim();
  if (!cleaned || !/^\d*(\.\d*)?$/.test(cleaned) || cleaned === '.') return 0n;
  const [wholeRaw = '0', fracRaw = ''] = cleaned.split('.');
  const whole = wholeRaw === '' ? 0n : BigInt(wholeRaw);
  const frac = BigInt((fracRaw + '0000').slice(0, 4));
  return whole * 10_000n + frac;
}

function computeLineBasePoisha(line: FormLine): bigint {
  const qtyScaled = parseQtyScaled4(line.quantity);
  const unitPricePoisha = safeBdtToPoisha(line.unitPrice);
  const discountPoisha = safeBdtToPoisha(line.discount);
  const gross = (qtyScaled * unitPricePoisha + 5_000n) / 10_000n;
  return gross > discountPoisha ? gross - discountPoisha : 0n;
}

export function PurchaseFormPanel({
  companyId,
  refs,
  docType,
  initialDocument,
  initialPoId,
  initialGrnId,
  initialPartyId,
  defaultGlDrawerOpen = false,
  attachmentsEnabled = false,
  initialAttachment,
  onSaved,
  onCancel,
}: {
  companyId: string;
  refs: PurchaseRefs;
  docType: PurchaseDocumentType;
  initialDocument?: PurchaseDocument | null;
  initialPoId?: string | null;
  initialGrnId?: string | null;
  initialPartyId?: string | null;
  defaultGlDrawerOpen?: boolean;
  attachmentsEnabled?: boolean;
  initialAttachment?: BillAttachment;
  onSaved: (document: PurchaseDocument) => void;
  onCancel: () => void;
}) {
  const { locale, defaultBranchId } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const mushak63InputRef = useRef<HTMLInputElement | null>(null);
  const reverseChallanInputRef = useRef<HTMLInputElement | null>(null);
  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const lineAccounts = useMemo(
    () =>
      refs.accounts.filter(
        (account) =>
          account.isActive &&
          (account.accountType === 'EXPENSE' || account.accountType === 'ASSET') &&
          account.controlSubledger === 'NONE',
      ),
    [refs.accounts],
  );
  const [activeDocType, setActiveDocType] = useState<PurchaseDocumentType>(
    initialDocument?.docType ?? docType,
  );
  useEffect(() => {
    if (!initialDocument) {
      setActiveDocType(docType);
    }
  }, [docType, initialDocument]);

  const isExpense = activeDocType === 'EXPENSE_VOUCHER';
  const isImportBoe = activeDocType === 'IMPORT_BOE';
  const isDebitNote = activeDocType === 'DEBIT_NOTE';

  const initPartyId = initialDocument?.partyId ?? initialPartyId ?? '';
  const initSupplier = suppliers.find((entry) => entry.id === initPartyId);
  const [partyId, setPartyId] = useState(initPartyId);
  const [poId, setPoId] = useState(initialDocument?.poId ?? initialPoId ?? '');
  const [grnId, setGrnId] = useState(initialDocument?.grnId ?? initialGrnId ?? '');
  const queryClient = useQueryClient();
  const canLoadMatches = Boolean(activeDocType === 'PURCHASE_BILL' && partyId && companyId);
  const orders = useQuery({ ...orderOptions(companyId, partyId), enabled: canLoadMatches });
  const receipts = useQuery({ ...grnOptions(companyId, partyId), enabled: canLoadMatches });
  const partyPos = orders.data?.entries ?? [];
  const partyGrns = receipts.data?.entries ?? [];
  const linkedFiles = useQuery(linkedBillFilesOptions(companyId, attachmentsEnabled ? initialDocument?.id : null));
  const [attachment, setAttachment] = useState(initialAttachment);
  const [uploading, setUploading] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  const [branchId, setBranchId] = useState(initialDocument?.branchId ?? defaultBranchId ?? '');
  const [docDate, setDocDate] = useState(initialDocument?.docDate ?? todayIso());
  const [dueDate, setDueDate] = useState(
    initialDocument?.dueDate ?? addDaysIso(todayIso(), initSupplier?.creditDays ?? 30),
  );
  const [paymentTermsDays, setPaymentTermsDays] = useState(
    String(initialDocument?.paymentTermsDays ?? initSupplier?.creditDays ?? 30),
  );
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState(initialDocument?.supplierInvoiceNo ?? '');
  const [supplierInvoiceDate, setSupplierInvoiceDate] = useState(
    initialDocument?.supplierInvoiceDate ?? todayIso(),
  );
  const [supplierMushak63Serial, setSupplierMushak63Serial] = useState(
    initialDocument?.supplierMushak63Serial ?? '',
  );
  const [supplierMushak63Date, setSupplierMushak63Date] = useState(
    initialDocument?.supplierMushak63Date ?? '',
  );
  const [reverseChargeChallanReference, setReverseChargeChallanReference] = useState(
    initialDocument?.reverseChargeChallanReference ?? '',
  );
  const [attachmentReference, setAttachmentReference] = useState(initialDocument?.attachmentReference ?? '');
  const [narrationEn, setNarrationEn] = useState(initialDocument?.narrationEn ?? '');
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>(
    (initialDocument?.paymentMethod as PurchasePaymentMethod) ?? 'BANK',
  );
  const [supplierTinMissing, setSupplierTinMissing] = useState(
    initialDocument?.supplierTinMissing ?? (initSupplier ? !initSupplier.tin : false),
  );
  const [supplierPsrMissing, setSupplierPsrMissing] = useState(
    Boolean((initialDocument?.taxSnapshot as { psrPenaltyApplied?: boolean } | undefined)?.psrPenaltyApplied ?? false),
  );
  const [vdsApplicable, setVdsApplicable] = useState(initialDocument?.vdsApplicable ?? true);
  const [tdsNature, setTdsNature] = useState<PurchaseTdsNature>(
    (initialDocument?.tdsNature as PurchaseTdsNature) ?? 'NONE',
  );

  // Import Bill of Entry (IMPORT_BOE) & Debit Note (Mushak 6.8) fields
  const [customHouseCode, setCustomHouseCode] = useState(initialDocument?.customHouseCode ?? '301-CHATTOGRAM');
  const [boeNumber, setBoeNumber] = useState(initialDocument?.boeNumber ?? '');
  const [boeDate, setBoeDate] = useState(initialDocument?.boeDate ?? todayIso());
  const [cdBdt, setCdBdt] = useState(poishaToInput(initialDocument?.cdPoisha));
  const [rdBdt, setRdBdt] = useState(poishaToInput(initialDocument?.rdPoisha));
  const [sdBdt, setSdBdt] = useState(poishaToInput(initialDocument?.sdPoisha));
  const [importVatBdt, setImportVatBdt] = useState(poishaToInput(initialDocument?.importVatPoisha));
  const [aitImportBdt, setAitImportBdt] = useState(poishaToInput(initialDocument?.aitImportPoisha));
  const [atImportBdt, setAtImportBdt] = useState(poishaToInput(initialDocument?.atImportPoisha));
  const [originalDocumentId, setOriginalDocumentId] = useState(initialDocument?.originalDocumentId ?? '');
  const [mushak68Number, setMushak68Number] = useState(initialDocument?.mushak68Number ?? '');
  const [debitReason, setDebitReason] = useState(initialDocument?.debitReason ?? '');
  const [postedBills, setPostedBills] = useState<Array<{ id: string; label: string }>>([]);

  useEffect(() => {
    if (!isDebitNote || !companyId) return undefined;
    let cancelled = false;
    void purchaseApi
      .documents(companyId, { type: 'PURCHASE_BILL', status: 'POSTED', limit: 100 })
      .then((res) => {
        if (cancelled) return;
        setPostedBills(
          res.entries.map((entry) => ({
            id: entry.id,
            label: `${entry.documentNo ?? entry.supplierInvoiceNo} · ${entry.partyNameEn} · ৳${entry.grossBdt}`,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [companyId, isDebitNote]);
  const [lines, setLines] = useState<FormLine[]>(initialDocument ? fromDocument(initialDocument) : [blankLine()]);
  const addLine = () => setLines((current) => [...current, blankLine()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [adoptingTax, setAdoptingTax] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedDocumentId, setSavedDocumentId] = useState<string | null>(initialDocument?.id ?? null);
  const [saveState, setSaveState] = useState<DraftSaveState>('IDLE');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFingerprint, setSavedFingerprint] = useState('');
  const [summaryErrors, setSummaryErrors] = useState<Array<{ message: string; href?: string }>>([]);
  const draftKeyRef = useRef(newKey('purchase-draft'));
  const savingRef = useRef(false);

  const updateLine = (key: string, patch: Partial<FormLine>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const updateLineByIndex = useCallback((index: number, patch: Partial<FormLine>) => {
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }, []);

  const itemComboboxOptions = useMemo(
    () =>
      refs.items
        .filter((entry) => entry.status === 'ACTIVE')
        .map((entry) => ({
          id: entry.id,
          code: entry.sku,
          label: entry.nameEn,
          labelBn: entry.nameBn,
          badge: entry.unit,
        })),
    [refs.items],
  );

  const defaultWarehouseId = useMemo(
    () => refs.warehouses.find((w) => w.status === 'ACTIVE')?.id ?? '',
    [refs.warehouses],
  );

  const onItemChange = (key: string, itemId: string) => {
    const item = refs.items.find((entry) => entry.id === itemId);
    if (!item) {
      updateLine(key, { itemId, descriptionEn: '', unit: '', accountId: '', warehouseId: '' });
      return;
    }
    const existingLine = lines.find((l) => l.key === key);
    const coding = suggestCodingFromDescription(item.nameEn, lineAccounts, 'PURCHASE');
    updateLine(key, {
      itemId,
      descriptionEn: item.nameEn,
      unit: item.unit,
      taxCategory: item.defaultTaxCategory || suggestTaxCategoryFromHsCode(item.hsCode) || 'STANDARD_15',
      accountId: item.isStockItem
        ? item.inventoryAccountId ?? ''
        : (item.expenseAccountId ?? coding?.accountId ?? ''),
      warehouseId: item.isStockItem ? (existingLine?.warehouseId || defaultWarehouseId) : '',
    });
  };

  const onSupplierChange = (value: string) => {
    setPartyId(value);
    if (initialDocument) return;
    setPoId('');
    setGrnId('');
    const supplier = suppliers.find((entry) => entry.id === value);
    if (supplier) {
      setPaymentTermsDays(String(supplier.creditDays));
      setDueDate(computeDueDateFromTerms(docDate, supplier.creditDays));
      setSupplierTinMissing(!supplier.tin);
    }
  };

  const addMultipleLines = useCallback((count: number) => {
    setLines((current) => [...current, ...Array.from({ length: count }, () => blankLine())]);
  }, []);

  const sheetNav = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: addLine,
    onFillDownCell: (fromRow, col) => {
      const src = lines[fromRow];
      if (!src) return;
      if (col === 'unit') updateLineByIndex(fromRow + 1, { unit: src.unit });
      else if (col === 'unitPrice') updateLineByIndex(fromRow + 1, { unitPrice: src.unitPrice });
      else if (col === 'discount') updateLineByIndex(fromRow + 1, { discount: src.discount });
      else if (col === 'tax') updateLineByIndex(fromRow + 1, { taxCategory: src.taxCategory });
      else if (col === 'account') updateLineByIndex(fromRow + 1, { accountId: src.accountId });
      else if (col === 'warehouse') updateLineByIndex(fromRow + 1, { warehouseId: src.warehouseId });
    },
    onPasteRows: (matrix, startRow) => {
      setLines((current) => {
        const next = [...current];
        while (next.length < startRow + matrix.length) {
          next.push(blankLine());
        }
        matrix.forEach((cols, offset) => {
          const targetIdx = startRow + offset;
          const existing = next[targetIdx]!;
          const [col0, col1, col2, col3, col4, col5] = cols;
          const matchedItem = col0
            ? refs.items.find(
                (it) =>
                  it.status === 'ACTIVE' &&
                  (it.sku.toLowerCase() === col0.trim().toLowerCase() ||
                    it.nameEn.toLowerCase() === col0.trim().toLowerCase()),
              )
            : undefined;
          const descriptionText = matchedItem ? matchedItem.nameEn : (col0?.trim() || existing.descriptionEn);
          const coding = suggestCodingFromDescription(descriptionText, lineAccounts, 'PURCHASE');
          next[targetIdx] = {
            ...existing,
            itemId: matchedItem?.id ?? existing.itemId,
            descriptionEn: descriptionText,
            quantity: col1 ? normalizeNumericPaste(col1) : existing.quantity,
            unit: col2?.trim() || matchedItem?.unit || existing.unit,
            unitPrice: col3 ? normalizeNumericPaste(col3) : existing.unitPrice,
            discount: col4 ? normalizeNumericPaste(col4) : existing.discount,
            taxCategory: col5?.trim().toUpperCase() || matchedItem?.defaultTaxCategory || coding?.taxCategory || existing.taxCategory,
            accountId: matchedItem?.isStockItem
              ? (matchedItem.inventoryAccountId ?? '')
              : (existing.accountId || matchedItem?.expenseAccountId || coding?.accountId || ''),
            warehouseId: matchedItem?.isStockItem ? (existing.warehouseId || defaultWarehouseId) : existing.warehouseId,
          };
        });
        return next;
      });
    },
  });

  const bdtToPoishaString = (bdtText: string): string => safeBdtToPoisha(bdtText).toString();

  const payload = useMemo<PurchaseDraftInput>(
    () => ({
      docType: activeDocType,
      partyId,
      branchId: branchId || null,
      poId: poId || null,
      grnId: grnId || null,
      docDate,
      dueDate,
      paymentTermsDays: Number(paymentTermsDays),
      supplierInvoiceNo: isImportBoe && boeNumber.trim() ? boeNumber.trim() : supplierInvoiceNo,
      supplierInvoiceDate: isImportBoe && boeDate ? boeDate : supplierInvoiceDate,
      supplierMushak63Serial: supplierMushak63Serial.trim() || null,
      supplierMushak63Date: supplierMushak63Date || null,
      reverseChargeChallanReference: reverseChargeChallanReference.trim() || null,
      attachmentReference: attachmentReference.trim() || null,
      narrationEn,
      paymentMethod,
      supplierTinMissing,
      supplierPsrMissing,
      vdsApplicable,
      tdsNature,
      ...(isImportBoe
        ? {
            customHouseCode: customHouseCode.trim() || null,
            boeNumber: boeNumber.trim() || null,
            boeDate: boeDate || null,
            cdPoisha: bdtToPoishaString(cdBdt),
            rdPoisha: bdtToPoishaString(rdBdt),
            sdPoisha: bdtToPoishaString(sdBdt),
            importVatPoisha: bdtToPoishaString(importVatBdt),
            aitImportPoisha: bdtToPoishaString(aitImportBdt),
            atImportPoisha: bdtToPoishaString(atImportBdt),
          }
        : {}),
      ...(isDebitNote
        ? {
            originalDocumentId: originalDocumentId || null,
            mushak68Number: mushak68Number.trim() || null,
            debitReason: debitReason.trim() || null,
          }
        : {}),
      lines: lines.map((line) => ({
        itemId: line.itemId || null,
        descriptionEn: line.descriptionEn || null,
        quantity: line.quantity,
        unit: line.unit || null,
        unitPrice: line.unitPrice,
        discount: line.discount,
        taxCategory: line.taxCategory,
        accountId: line.accountId || null,
        warehouseId: line.warehouseId || null,
      })),
    }),
    [
      activeDocType,
      aitImportBdt,
      atImportBdt,
      attachmentReference,
      boeDate,
      boeNumber,
      branchId,
      cdBdt,
      customHouseCode,
      debitReason,
      docDate,
      dueDate,
      grnId,
      importVatBdt,
      isDebitNote,
      isImportBoe,
      lines,
      mushak68Number,
      narrationEn,
      originalDocumentId,
      partyId,
      paymentMethod,
      paymentTermsDays,
      poId,
      rdBdt,
      reverseChargeChallanReference,
      sdBdt,
      supplierInvoiceDate,
      supplierInvoiceNo,
      supplierMushak63Date,
      supplierMushak63Serial,
      supplierPsrMissing,
      supplierTinMissing,
      tdsNature,
      vdsApplicable,
    ],
  );
  const selectedSupplier = useMemo(
    () => refs.suppliers.find((p) => p.id === partyId),
    [refs.suppliers, partyId],
  );
  const supplierComboboxOptions = useMemo(
    () =>
      suppliers.map((s) => ({
        id: s.id,
        code: s.code,
        label: s.nameEn,
        labelBn: s.nameBn,
        bin: s.bin,
        tin: s.tin,
        badge: s.tin ? 'e-TIN OK' : '+50% TDS Risk',
      })),
    [suppliers],
  );

  const statutorySplit = useMemo(() => {
    let basePoisha = 0n;
    let vatPoisha = 0n;

    for (const line of lines) {
      const lineBasePoisha = computeLineBasePoisha(line);
      basePoisha += lineBasePoisha;

      let vatRateBps = 0;
      if (line.taxCategory === 'STANDARD_15') vatRateBps = 1500;
      else if (line.taxCategory === 'TRADING_5') vatRateBps = 500;
      else if (line.taxCategory === 'PROCUREMENT_7_5') vatRateBps = 750;
      if (vatRateBps > 0) vatPoisha += applyRateBps(lineBasePoisha, vatRateBps);
    }

    const cdPoisha = isImportBoe ? safeBdtToPoisha(cdBdt) : 0n;
    const rdPoisha = isImportBoe ? safeBdtToPoisha(rdBdt) : 0n;
    const sdPoisha = isImportBoe ? safeBdtToPoisha(sdBdt) : 0n;
    const importVatPoisha = isImportBoe ? safeBdtToPoisha(importVatBdt) : 0n;
    const aitImportPoisha = isImportBoe ? safeBdtToPoisha(aitImportBdt) : 0n;
    const atImportPoisha = isImportBoe ? safeBdtToPoisha(atImportBdt) : 0n;

    const dutyPoisha = cdPoisha + rdPoisha + sdPoisha;
    const landedCostPoisha = basePoisha + dutyPoisha;
    const effectiveVatPoisha = isImportBoe ? importVatPoisha + atImportPoisha : vatPoisha;

    const sec46 = isImportBoe
      ? {
          status: effectiveVatPoisha > 0n ? ('CLAIMABLE' as const) : ('NONE' as const),
          claimableVat: poishaToBdtNumber(effectiveVatPoisha),
          atRiskVat: 0,
          nonRebateableVat: 0,
          issues: [],
        }
      : isDebitNote
        ? {
            status: 'NONE' as const,
            claimableVat: 0,
            atRiskVat: 0,
            nonRebateableVat: 0,
            issues: [],
          }
        : evaluatePurchaseSec46Status({
            taxCategories: lines.map((line) => line.taxCategory as TaxCategory),
            baseTotal: poishaToBdtNumber(basePoisha),
            vatTotal: poishaToBdtNumber(effectiveVatPoisha),
            paymentMethod,
            supplierBin: selectedSupplier?.bin,
            mushak63Serial: supplierMushak63Serial,
            mushak63Date: supplierMushak63Date,
            reverseChargeChallan: reverseChargeChallanReference,
          });
    const isSec46Eligible = isImportBoe || sec46.status === 'CLAIMABLE';

    const vdsPoisha = !isImportBoe && !isDebitNote && vdsApplicable ? vatPoisha : 0n;

    const hasTin = Boolean(selectedSupplier?.tin && /^\d{12}$/.test(selectedSupplier.tin.trim()));
    const penaltyApplied = supplierTinMissing || supplierPsrMissing || !hasTin;

    let tdsRateBps = 0;
    let sectionLabel = 'None';
    if (tdsNature === 'SUPPLY_OF_GOODS') {
      tdsRateBps = penaltyApplied ? 450 : 300;
      sectionLabel = 'Sec 89 Goods';
    } else if (tdsNature === 'PROFESSIONAL_OR_TECHNICAL_SERVICES') {
      tdsRateBps = penaltyApplied ? 1500 : 1000;
      sectionLabel = 'Sec 90 Service';
    } else if (tdsNature === 'TRANSPORT_OR_LOGISTICS') {
      tdsRateBps = penaltyApplied ? 450 : 300;
      sectionLabel = 'Sec 91 Transport';
    } else if (tdsNature === 'ADVERTISING_OR_MEDIA') {
      tdsRateBps = penaltyApplied ? 750 : 500;
      sectionLabel = 'Sec 92 Media';
    } else if (tdsNature === 'COMMERCIAL_RENT') {
      tdsRateBps = penaltyApplied ? 750 : 500;
      sectionLabel = 'Sec 109 Rent';
    } else if (tdsNature === 'CONTRACTOR_OR_SUBCONTRACTOR') {
      tdsRateBps = penaltyApplied ? 450 : 300;
      sectionLabel = 'Sec 88 Contract';
    }

    const tdsPoisha = !isImportBoe && !isDebitNote && tdsRateBps > 0 ? applyRateBps(basePoisha, tdsRateBps) : 0n;
    const grossPoisha = landedCostPoisha + effectiveVatPoisha + aitImportPoisha;
    const treasuryPoisha = vdsPoisha + tdsPoisha;
    const netPayablePoisha = grossPoisha > treasuryPoisha ? grossPoisha - treasuryPoisha : 0n;

    return {
      sec46,
      isSec46Eligible,
      tdsRateBps,
      sectionLabel,
      penaltyApplied,
      basePoisha,
      vatPoisha,
      dutyPoisha,
      landedCostPoisha,
      effectiveVatPoisha,
      vdsPoisha,
      tdsPoisha,
      aitImportPoisha,
      grossPoisha,
      treasuryPoisha,
      netPayablePoisha,
    };
  }, [
    aitImportBdt,
    atImportBdt,
    cdBdt,
    importVatBdt,
    isDebitNote,
    isImportBoe,
    lines,
    paymentMethod,
    rdBdt,
    reverseChargeChallanReference,
    sdBdt,
    selectedSupplier,
    supplierMushak63Date,
    supplierMushak63Serial,
    supplierPsrMissing,
    supplierTinMissing,
    tdsNature,
    vdsApplicable,
  ]);

  const fingerprint = useMemo(() => JSON.stringify(payload), [payload]);
  const validationErrors = useMemo(() => {
    const next: Array<{ field: string; message: string }> = [];
    if (!partyId) next.push({ field: 'party', message: 'Choose a supplier.' });
    if (!supplierInvoiceNo.trim()) next.push({ field: 'supplierInvoice', message: 'Enter the supplier invoice or receipt number.' });
    if (lines.length === 0) next.push({ field: 'lines', message: 'Add at least one line.' });
    if (!lines.some((line) => line.accountId && Number(line.quantity) > 0)) {
      next.push({ field: 'lines', message: 'Each saved line needs a positive quantity and an inventory or expense account.' });
    }
    return next;
  }, [lines, partyId, supplierInvoiceNo]);
  const canAutosave = validationErrors.length === 0;
  const initialisedRef = useRef(false);
  const autosaveRef = useRef<() => Promise<void>>(async () => undefined);

  const autosave = useCallback(async () => {
    if (savingRef.current || !canAutosave) return;
    savingRef.current = true;
    setSaveState('SAVING');
    setSaveError(null);
    try {
      const result = savedDocumentId
        ? await purchaseApi.updateDocument(companyId, savedDocumentId, payload)
        : await purchaseApi.createDocument(companyId, payload, draftKeyRef.current);
      setSavedDocumentId(result.document.id);
      setSavedFingerprint(fingerprint);
      setSavedAt(new Date());
      setSaveState('SAVED');
    } catch (caught) {
      setSaveState('ERROR');
      const msg = apiErrorMessage(caught, locale);
      setSaveError(msg);
      if (caught instanceof ApiError && caught.code === 'PURCHASE_TAX_POLICY_NOT_APPROVED') {
        setErrorCode(caught.code);
        setError(msg);
      }
    } finally {
      savingRef.current = false;
    }
  }, [canAutosave, companyId, fingerprint, locale, payload, savedDocumentId]);
  autosaveRef.current = autosave;

  useEffect(() => {
    if (initialisedRef.current) return;
    initialisedRef.current = true;
    setSavedFingerprint(fingerprint);
    if (initialDocument) {
      setSaveState('SAVED');
      setSavedAt(new Date(initialDocument.updatedAt));
    }
  }, [fingerprint, initialDocument]);

  useEffect(() => {
    if (!initialisedRef.current || saving || attachment || uploading) return undefined;
    if (fingerprint === savedFingerprint) {
      setSaveState((current) => (current === 'ERROR' ? current : current === 'SAVED' ? 'SAVED' : 'IDLE'));
      return undefined;
    }
    if (!canAutosave) {
      setSaveState('INCOMPLETE');
      return undefined;
    }
    setSaveState('DIRTY');
    const timer = window.setTimeout(() => {
      void autosaveRef.current();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [attachment, canAutosave, fingerprint, saving, savedFingerprint, uploading]);

  useEffect(() => {
    if (validationErrors.length === 0) setSummaryErrors([]);
  }, [validationErrors.length]);

  const unsavedGuardDialog = useUnsavedChangesGuard(
    fingerprint !== savedFingerprint,
    L(
      'This draft has unsaved changes. Leave without saving them?',
      'এই খসড়ায় অসংরক্ষিত পরিবর্তন রয়েছে। সংরক্ষণ না করেই বের হবেন?',
    ),
  );

  const save = async () => {
    if (savingRef.current || uploading) return;
    setError(null);
    setErrorCode(null);
    setNotice(null);
    setSummaryErrors(validationErrors.map((entry) => ({ message: entry.message })));
    if (validationErrors.length > 0) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const result = savedDocumentId
        ? await purchaseApi.updateDocument(companyId, savedDocumentId, payload)
        : await purchaseApi.createDocument(companyId, payload, draftKeyRef.current);
      setSavedDocumentId(result.document.id);
      if (attachment) {
        try {
          await linkBillFile(companyId, attachment.id, result.document.id);
        } catch (caught) {
          setLinkFailed(true);
          throw caught;
        }
      }
      setLinkFailed(false);
      setSavedFingerprint(fingerprint);
      setSavedAt(new Date());
      setNotice(
        initialDocument
          ? L(
              'Draft updated with the latest tax and payable split.',
              'সর্বশেষ কর ও প্রদেয় বিভাজনসহ খসড়া হালনাগাদ হয়েছে।',
            )
          : L(
              'Draft saved. Review your VAT rebate, withholding, and net payable split below.',
              'খসড়া সংরক্ষিত হয়েছে। নিচে ভ্যাট রেয়াত, উৎসে কর ও নিট প্রদেয় পর্যালোচনা করুন।',
            ),
      );
      onSaved(result.document);
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      if (caught instanceof ApiError) {
        setErrorCode(caught.code);
      } else if (caught && typeof (caught as { code?: unknown }).code === 'string') {
        setErrorCode((caught as { code: string }).code);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const isTaxPolicyError =
    errorCode === 'PURCHASE_TAX_POLICY_NOT_APPROVED' ||
    Boolean(error?.includes('PURCHASE_TAX_POLICY_NOT_APPROVED')) ||
    Boolean(saveError?.includes('PURCHASE_TAX_POLICY_NOT_APPROVED')) ||
    Boolean(error && /tax policy approval is required|No reviewer approval is recorded for tax pack/i.test(error));

  const adoptTaxBaseline = async () => {
    setAdoptingTax(true);
    try {
      await setupApi.approveTaxPolicy(companyId, 'purchase', { accounts: refs.accounts });
      setError(null);
      setErrorCode(null);
      setSaveError(null);
      setNotice(
        L(
          'Bangladesh statutory tax baseline (bd-2026-v1) adopted and approved. Resaving draft…',
          'বাংলাদেশ বিধিবদ্ধ কর বেসলাইন (bd-2026-v1) অনুমোদিত হয়েছে। খসড়া পুনরায় সংরক্ষণ হচ্ছে…',
        ),
      );
      await save();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      if (caught instanceof ApiError) {
        setErrorCode(caught.code);
      }
    } finally {
      setAdoptingTax(false);
    }
  };

  const match = threeWayMatchBadge(
    partyPos.find((order) => order.id === poId) ?? null,
    partyGrns.find((receipt) => receipt.id === grnId) ?? null,
    {
      poId: poId || null, grnId: grnId || null, partyId, status: 'DRAFT',
      grossPoisha: statutorySplit.grossPoisha.toString(),
      lines: lines.map((line) => ({
        itemId: line.itemId || null, descriptionEn: line.descriptionEn, quantity: line.quantity,
        unitPricePoisha: safeBdtToPoisha(line.unitPrice).toString(),
      })),
    }, L,
  );
  const previewFile = attachment ?? linkedFiles.data?.attachments[0];
  const coding = (
    <section
      className="ql-card min-w-0 p-3 sm:p-4"
      onKeyDown={(ev) => {
        if (ev.altKey && ev.key === 'Enter') {
          ev.preventDefault();
          addLine();
        } else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
          ev.preventDefault();
          void save();
        }
      }}
    >
      {unsavedGuardDialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ql-ink">
            {initialDocument
              ? L('Edit purchase draft', 'ক্রয় খসড়া সম্পাদনা')
              : isExpense
                ? L('New expense voucher', 'নতুন ব্যয় ভাউচার')
                : isImportBoe
                  ? L('New Import Bill of Entry (BoE)', 'নতুন আমদানি বিল অব এন্ট্রি (BoE)')
                  : isDebitNote
                    ? L('New Debit Note (Mushak 6.8)', 'নতুন ডেবিট নোট (মূসক ৬.৮)')
                    : L('New supplier bill', 'নতুন সরবরাহকারী বিল')}
          </h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Enter a supplier bill, expense, import Bill of Entry, or debit note. Posting updates stock quantities, payables, and statutory VAT/TDS registers together.',
              'সরবরাহকারী বিল, ব্যয়, আমদানি বিল অব এন্ট্রি বা ডেবিট নোট এন্ট্রি করুন। পোস্ট করলে মজুদ, প্রদেয় ও ভ্যাট/টিডিএস রেজিস্টার একসাথে হালনাগাদ হয়।',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <div className="hidden items-center gap-1.5 text-[12px] text-ql-ink-muted sm:flex">
            <span className="ql-kbd">Alt+Enter</span>
            <span>{L('Add line', 'লাইন যোগ')}</span>
            <span className="mx-1">·</span>
            <span className="ql-kbd">Ctrl+Enter</span>
            <span>{L('Save', 'সংরক্ষণ')}</span>
          </div>
          <DraftSaveIndicator
            state={saveState}
            savedAt={savedAt}
            error={saveError}
            onRetry={() => void autosaveRef.current()}
            labels={{
              idle: L('No changes', 'কোনো পরিবর্তন নেই'),
              dirty: L('Unsaved changes', 'অসংরক্ষিত পরিবর্তন'),
              saving: L('Saving draft…', 'খসড়া সংরক্ষণ হচ্ছে…'),
              saved: L('Draft saved', 'খসড়া সংরক্ষিত'),
              error: L('Draft not saved', 'খসড়া সংরক্ষিত হয়নি'),
              incomplete: L('Complete the required fields to autosave', 'স্বয়ংক্রিয় সংরক্ষণের জন্য আবশ্যক ঘর পূরণ করুন'),
              retry: L('Retry', 'আবার চেষ্টা করুন'),
            }}
          />
          <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={onCancel}>
            <X size={15} /> {L('Close', 'বন্ধ করুন')}
          </button>
        </div>
      </div>

      {/* Document Type Segmented Selector */}
      {!initialDocument ? (
        <div
          className="ql-seg mt-4 flex-wrap"
          role="group"
          aria-label={L('Purchase document type', 'ক্রয় ডকুমেন্টের ধরন')}
        >
          {(
            [
              ['PURCHASE_BILL', L('Local Bill (Mushak 6.3)', 'স্থানীয় ক্রয় বিল')],
              ['IMPORT_BOE', L('Import Bill of Entry (BoE)', 'আমদানি বিল অব এন্ট্রি (BoE)')],
              ['DEBIT_NOTE', L('Debit Note (Mushak 6.8 Return)', 'ডেবিট নোট (মূসক ৬.৮ ফেরত)')],
              ['EXPENSE_VOUCHER', L('Expense Voucher', 'ব্যয় ভাউচার')],
            ] as const
          ).map(([typeKey, label]) => {
            const active = activeDocType === typeKey;
            return (
              <button
                key={typeKey}
                type="button"
                onClick={() => setActiveDocType(typeKey)}
                data-active={active}
                className="ql-seg-item"
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 1-Click Bangladesh Business Scenario Picker removed */}

      {isTaxPolicyError ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-ql-warning/35 bg-ql-warning-soft p-4 text-[13px] text-ql-warning"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 shrink-0 text-ql-warning" size={18} />
              <div>
                <p className="font-semibold text-ql-ink">
                  {L(
                    'The Bangladesh statutory tax baseline (bd-2026-v1) is required before posting purchase bills.',
                    'ক্রয় বিল পোস্ট করার আগে বাংলাদেশ বিধিবদ্ধ কর বেসলাইন (bd-2026-v1) প্রয়োজন।',
                  )}
                </p>
                {error && !error.includes('PURCHASE_TAX_POLICY_NOT_APPROVED') ? (
                  <p className="mt-1 text-[12px] opacity-90">{error}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void adoptTaxBaseline()}
              disabled={adoptingTax || saving}
              className="ql-btn ql-btn-primary shrink-0 text-[13px]"
            >
              <ShieldCheck size={15} />
              {adoptingTax
                ? L('Adopting…', 'অনুমোদন হচ্ছে…')
                : L('Adopt & Approve Purchase Tax Baseline (bd-2026-v1)', 'ক্রয় কর বেসলাইন (bd-2026-v1) অনুমোদন করুন')}
            </button>
          </div>
        </div>
      ) : error ? (
        <div className="mt-4"><ErrorBanner message={error} locale={locale} /></div>
      ) : null}
      {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}
      <div className="mt-4">
        <ValidationSummary errors={summaryErrors} title={L('Fix the following before saving', 'সংরক্ষণের আগে নিচের বিষয়গুলো ঠিক করুন')} />
      </div>

      {/* Full-Width Purchase Workbench */}
      <div className="mt-5 min-w-0 space-y-5">
          <div className="ql-sheet-meta sm:grid-cols-2 xl:grid-cols-4">
            <div className="ql-sheet-meta-cell xl:col-span-2">
              <label htmlFor="purchase-party" className="ql-sheet-meta-label">
                {L('Supplier', 'সরবরাহকারী')} *
              </label>
              <EntityCombobox
                id="purchase-party"
                compact
                options={supplierComboboxOptions}
                value={partyId}
                onChange={(nextId) => onSupplierChange(nextId)}
                placeholder={L('Search supplier name, BIN, e-TIN, or code…', 'সরবরাহকারীর নাম, বিআইএন, ই-টিআইএন বা কোড লিখুন…')}
                ariaLabel={L('Supplier', 'সরবরাহকারী')}
              />
              {selectedSupplier ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
                  <span className="ql-badge ql-badge-neutral ql-num">
                    BIN: {selectedSupplier.bin ?? L('Missing', 'অনুপস্থিত')}
                  </span>
                  <span
                    className={`ql-badge ql-num ${
                      selectedSupplier.tin ? 'ql-badge-success' : 'ql-badge-warning'
                    }`}
                  >
                    e-TIN: {selectedSupplier.tin ?? L('Missing (+50% Sec 134 TDS)', 'অনুপস্থিত (+৫০% ধারা ১৩৪ টিডিএস)')}
                  </span>
                </div>
              ) : null}
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-branch" className="ql-sheet-meta-label">
                {L('Branch', 'শাখা')}
              </label>
              <select id="purchase-branch" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                <option value="">{L('No branch', 'শাখা নেই')}</option>
                {refs.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-doc-date" className="ql-sheet-meta-label">
                {L('Accounting date', 'হিসাব তারিখ')} *
              </label>
              <input
                id="purchase-doc-date"
                type="date"
                className="ql-num"
                value={docDate}
                onChange={(event) => {
                  const nextDate = event.target.value;
                  setDocDate(nextDate);
                  if (nextDate) {
                    setDueDate(computeDueDateFromTerms(nextDate, Number(paymentTermsDays) || 0));
                  }
                }}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-due-date" className="ql-sheet-meta-label">
                {L('Due date', 'পরিশোধের শেষ তারিখ')}
              </label>
              <input id="purchase-due-date" type="date" className="ql-num" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-sup-inv-no" className="ql-sheet-meta-label">
                {L('Supplier invoice / receipt no.', 'সরবরাহকারী চালান / রসিদ নম্বর')} *
              </label>
              <input id="purchase-sup-inv-no" value={supplierInvoiceNo} onChange={(event) => setSupplierInvoiceNo(event.target.value)} />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-sup-inv-date" className="ql-sheet-meta-label">
                {L('Supplier invoice date', 'সরবরাহকারী চালান তারিখ')} *
              </label>
              <input
                id="purchase-sup-inv-date"
                type="date"
                className="ql-num"
                value={supplierInvoiceDate}
                onChange={(event) => setSupplierInvoiceDate(event.target.value)}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-terms" className="ql-sheet-meta-label">
                {L('Payment terms (days)', 'পরিশোধ শর্ত (দিন)')}
              </label>
              <input
                id="purchase-terms"
                type="number"
                min={0}
                max={3650}
                className="ql-num"
                value={paymentTermsDays}
                onChange={(event) => {
                  const days = Math.max(0, Math.min(3650, Number(event.target.value) || 0));
                  setPaymentTermsDays(String(days));
                  setDueDate(computeDueDateFromTerms(docDate, days));
                }}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-pay-method" className="ql-sheet-meta-label">
                {L('Declared payment method', 'ঘোষিত পরিশোধ মাধ্যম')}
              </label>
              <select
                id="purchase-pay-method"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value as PurchasePaymentMethod)}
                title={L('Cash above BDT 1,00,000 disallows input VAT under the s.46 guard.', '১,০০,০০০ টাকার বেশি নগদে ধারা ৪৬ অনুযায়ী ইনপুট ভ্যাট অনুমোদিত নয়।')}
              >
                {PAYMENT_METHODS.map(([value, labelEn, labelBn]) => (
                  <option key={value} value={value}>
                    {L(labelEn, labelBn)}
                  </option>
                ))}
              </select>
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-m63-serial" className="ql-sheet-meta-label">
                {L('Supplier Mushak 6.3 serial', 'সরবরাহকারী মূসক ৬.৩ সিরিয়াল')}
              </label>
              <input
                id="purchase-m63-serial"
                ref={mushak63InputRef}
                value={supplierMushak63Serial}
                onChange={(event) => setSupplierMushak63Serial(event.target.value)}
                title={L('Enter the serial from the supplier’s Mushak 6.3 invoice if provided.', 'সরবরাহকারী মূসক ৬.৩ চালান দিলে তার সিরিয়াল লিখুন।')}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-m63-date" className="ql-sheet-meta-label">
                {L('Mushak 6.3 issue date', 'মূসক ৬.৩ ইস্যু তারিখ')}
              </label>
              <input
                id="purchase-m63-date"
                type="date"
                className="ql-num"
                value={supplierMushak63Date}
                onChange={(event) => setSupplierMushak63Date(event.target.value)}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-rc-challan" className="ql-sheet-meta-label">
                {L('Reverse-charge challan ref', 'রিভার্স-চার্জ চালান নম্বর')}
              </label>
              <input
                id="purchase-rc-challan"
                ref={reverseChallanInputRef}
                value={reverseChargeChallanReference}
                onChange={(event) => setReverseChargeChallanReference(event.target.value)}
                title={L('For imported services only; required to claim self-assessed VAT credit.', 'শুধু আমদানিকৃত সেবার ক্ষেত্রে; ভ্যাট রেয়াত পেতে চালান নম্বর আবশ্যক।')}
              />
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-tds-nature" className="ql-sheet-meta-label">
                {L('TDS nature', 'টিডিএস প্রকৃতি')}
              </label>
              <select
                id="purchase-tds-nature"
                value={tdsNature}
                onChange={(event) => setTdsNature(event.target.value as PurchaseTdsNature)}
              >
                {TDS_OPTIONS.map(([value, labelEn, labelBn]) => (
                  <option key={value} value={value}>
                    {L(labelEn, labelBn)}
                  </option>
                ))}
              </select>
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="purchase-attachment" className="ql-sheet-meta-label">
                {L('Attachment reference', 'সংযুক্তি রেফারেন্স')}
              </label>
              <input
                id="purchase-attachment"
                value={attachmentReference}
                onChange={(event) => setAttachmentReference(event.target.value)}
                placeholder={L('Voucher / file ref', 'ভাউচার / ফাইল রেফারেন্স')}
              />
            </div>
            <div className="ql-sheet-meta-cell sm:col-span-2 xl:col-span-2">
              <label htmlFor="purchase-narration" className="ql-sheet-meta-label">
                {L('Narration', 'বিবরণ')} *
              </label>
              <input
                id="purchase-narration"
                value={narrationEn}
                onChange={(event) => setNarrationEn(event.target.value)}
                placeholder={L('Purpose or summary of purchase…', 'ক্রয়ের উদ্দেশ্য বা বিবরণ…')}
              />
            </div>
            {activeDocType === 'PURCHASE_BILL' ? (
              <>
                <div className="ql-sheet-meta-cell">
                  <label htmlFor="purchase-linked-po" className="ql-sheet-meta-label">
                    {L('Linked PO (optional)', 'সংযুক্ত পিও (ঐচ্ছিক)')}
                  </label>
                  <select
                    id="purchase-linked-po"
                    value={poId}
                    disabled={!partyId}
                    onChange={(event) => {
                      const nextPoId = event.target.value;
                      setPoId(nextPoId);
                      if (grnId) {
                        const matchedGrn = partyGrns.find((entry) => entry.id === grnId);
                        if (matchedGrn?.poId && nextPoId && matchedGrn.poId !== nextPoId) {
                          setGrnId('');
                        }
                      }
                    }}
                  >
                    <option value="">{L('None (direct bill)', 'নেই (সরাসরি বিল)')}</option>
                    {partyPos.map((po) => (
                      <option key={po.id} value={po.id}>
                        {po.poNumber} · ৳{po.totalBdt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ql-sheet-meta-cell">
                  <label htmlFor="purchase-linked-grn" className="ql-sheet-meta-label">
                    {L('Linked GRN (optional)', 'সংযুক্ত জিআরএন (ঐচ্ছিক)')}
                  </label>
                  <select
                    id="purchase-linked-grn"
                    value={grnId}
                    disabled={!partyId}
                    onChange={(event) => {
                      const nextId = event.target.value;
                      setGrnId(nextId);
                      const matched = partyGrns.find((entry) => entry.id === nextId);
                      if (matched?.poId && !poId) setPoId(matched.poId);
                    }}
                  >
                    <option value="">{L('None', 'নেই')}</option>
                    {partyGrns
                      .filter((entry) => !poId || !entry.poId || entry.poId === poId)
                      .map((grn) => {
                        const unavailable =
                          (grn.status === 'BILLED' || grn.status === 'CANCELLED') && grn.id !== grnId;
                        const statusSuffix =
                          grn.status === 'BILLED'
                            ? ` · ${L('Already billed', 'ইতিমধ্যে বিলকৃত')}`
                            : grn.status === 'CANCELLED'
                              ? ` · ${L('Cancelled', 'বাতিল')}`
                              : '';
                        return (
                          <option key={grn.id} value={grn.id} disabled={unavailable}>
                            {grn.grnNumber} · {formatDate(grn.receivedDate)}{statusSuffix}
                          </option>
                        );
                      })}
                  </select>
                </div>
              </>
            ) : null}
          </div>

          {activeDocType === 'PURCHASE_BILL' && <div className="flex flex-wrap items-center gap-2" role="status">
            {canLoadMatches && (orders.error || receipts.error)
              ? <PurchaseQueryError error={orders.error ?? receipts.error} locale={locale} retry={() => { void orders.refetch(); void receipts.refetch(); }} />
              : <span className={match.className}>{match.label}</span>}
          </div>}
          {linkFailed && <Notice tone="warning" message={L(
            'The draft was saved. Save again to retry linking its source file.',
            'খসড়া সংরক্ষিত হয়েছে। উৎস ফাইলটি সংযুক্ত করতে আবার সংরক্ষণ করুন।',
          )} />}

          {/* Conditional Import Bill of Entry (IMPORT_BOE) Section */}
          {isImportBoe ? (
            <div
              className="rounded-xl border border-ql-brand/30 bg-ql-brand-soft/40 p-4"
              data-testid="import-boe-section"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-bold text-ql-ink">
                  {L(
                    'Customs Bill of Entry (BoE) Landed Cost & Rebate Assessment',
                    'কাস্টমস বিল অব এন্ট্রি (BoE) ল্যান্ডেড কস্ট ও রেয়াত নির্ধারণ',
                  )}
                </h3>
                <span className="ql-badge ql-badge-brand ql-num text-[12px]">
                  CD + RD + SD → Inventory 1310 · Import VAT + AT → Input Rebate 1140 · AIT → 1150
                </span>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <Field label={L('Custom House Code', 'কাস্টম হাউস কোড')}>
                  <input
                    className={INPUT_CLASS}
                    value={customHouseCode}
                    onChange={(ev) => setCustomHouseCode(ev.target.value)}
                    placeholder="301-CHATTOGRAM"
                  />
                </Field>
                <Field label={L('Bill of Entry (BoE) No.', 'বিল অব এন্ট্রি (BoE) নম্বর')}>
                  <input
                    className={INPUT_CLASS}
                    value={boeNumber}
                    onChange={(ev) => {
                      setBoeNumber(ev.target.value);
                      if (!supplierInvoiceNo) setSupplierInvoiceNo(ev.target.value);
                    }}
                    placeholder="C-2026-88412"
                  />
                </Field>
                <Field label={L('BoE Assessment Date', 'BoE মূল্যায়ন তারিখ')}>
                  <input
                    type="date"
                    className={INPUT_CLASS}
                    value={boeDate}
                    onChange={(ev) => setBoeDate(ev.target.value)}
                  />
                </Field>
                <Field label={L('Customs Duty (CD BDT)', 'কাস্টমস শুল্ক (CD টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={cdBdt}
                    onChange={(ev) => setCdBdt(ev.target.value)}
                  />
                </Field>
                <Field label={L('Regulatory Duty (RD BDT)', 'রেগুলেটরি শুল্ক (RD টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={rdBdt}
                    onChange={(ev) => setRdBdt(ev.target.value)}
                  />
                </Field>
                <Field label={L('Supplementary Duty (SD BDT)', 'সম্পূরক শুল্ক (SD টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={sdBdt}
                    onChange={(ev) => setSdBdt(ev.target.value)}
                  />
                </Field>
                <Field label={L('Import VAT (15% BDT)', 'আমদানি ভ্যাট (১৫% টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={importVatBdt}
                    onChange={(ev) => setImportVatBdt(ev.target.value)}
                  />
                </Field>
                <Field label={L('Advance Tax (AT 5% BDT)', 'অগ্রিম কর (AT ৫% টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={atImportBdt}
                    onChange={(ev) => setAtImportBdt(ev.target.value)}
                  />
                </Field>
                <Field label={L('Import AIT u/s 120 (BDT)', 'আমদানি এআইটি ধারা ১২০ (টাকা)')}>
                  <input
                    inputMode="decimal"
                    className={`${INPUT_CLASS} ql-num`}
                    value={aitImportBdt}
                    onChange={(ev) => setAitImportBdt(ev.target.value)}
                  />
                </Field>
              </div>
            </div>
          ) : null}

          {/* Conditional Debit Note (Mushak 6.8) Section */}
          {isDebitNote ? (
            <div
              className="rounded-xl border border-ql-warning/35 bg-ql-warning-soft/50 p-4"
              data-testid="debit-note-section"
            >
              <h3 className="text-[14px] font-bold text-ql-ink">
                {L(
                  'Mushak 6.8 Purchase Return / Debit Note Linkage',
                  'মূসক ৬.৮ ক্রয় ফেরত / ডেবিট নোট সংযোগ',
                )}
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label={L('Original Posted Purchase Bill', 'মূল পোস্টকৃত ক্রয় বিল')}>
                  <select
                    className={INPUT_CLASS}
                    value={originalDocumentId}
                    onChange={(ev) => setOriginalDocumentId(ev.target.value)}
                  >
                    <option value="">{L('Choose original bill…', 'মূল বিল নির্বাচন করুন…')}</option>
                    {postedBills.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={L('Mushak 6.8 Serial No.', 'মূসক ৬.৮ সিরিয়াল নম্বর')}>
                  <input
                    className={`${INPUT_CLASS} ql-num`}
                    value={mushak68Number}
                    onChange={(ev) => setMushak68Number(ev.target.value)}
                    placeholder="M68-2026-0001"
                  />
                </Field>
                <Field label={L('Debit Note / Return Reason', 'ডেবিট নোট / ফেরতের কারণ')}>
                  <input
                    className={INPUT_CLASS}
                    value={debitReason}
                    onChange={(ev) => setDebitReason(ev.target.value)}
                    placeholder={L('Defective raw material / short delivery', 'ত্রুটিপূর্ণ কাঁচামাল / কম সরবরাহ')}
                  />
                </Field>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ql-ink-muted">
              <input
                type="checkbox"
                checked={supplierTinMissing}
                onChange={(event) => setSupplierTinMissing(event.target.checked)}
              />
              {L('Treat supplier e-TIN as missing (upscales TDS by 50%)', 'সরবরাহকারীর ই-টিআইএন অনুপস্থিত গণ্য করুন (টিডিএস ৫০% বৃদ্ধি পায়)')}
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ql-ink-muted">
              <input
                type="checkbox"
                checked={supplierPsrMissing}
                onChange={(event) => setSupplierPsrMissing(event.target.checked)}
              />
              {L('Treat Proof of Submission of Return (PSR) as missing (ITA 2023 s.264 — +50% TDS)', 'রিটার্ন দাখিলের প্রমাণ (PSR) অনুপস্থিত গণ্য করুন (আয়কর আইন ২০২৩ ধারা ২৬৪ — +৫০% টিডিএস)')}
            </label>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ql-ink-muted">
              <input type="checkbox" checked={vdsApplicable} onChange={(event) => setVdsApplicable(event.target.checked)} />
              {L('Apply VDS on payment', 'পরিশোধে ভিডিএস প্রয়োগ করুন')}
            </label>
          </div>

          <SpreadsheetGrid
            locale={locale}
            containerRef={sheetNav.containerRef}
            title={L('Purchase Line Sheet', 'ক্রয় লাইন শিট')}
            onAddRow={addLine}
            addRowLabel={L('Add Line', 'নতুন সারি')}
            onAddMultipleRows={addMultipleLines}
            pasteHint={L(
              'Paste from Excel: Item/Description | Qty | Unit | Price | Discount | Tax · Alt+D fills down · Enter adds row',
              'এক্সেল পেস্ট: পণ্য/বিবরণ | পরিমাণ | একক | মূল্য | ছাড় | কর · Alt+D নিচে কপি · Enter নতুন সারি',
            )}
          >
            <table className="ql-sheet min-w-[1140px] w-full text-[13px]">
              <caption className="sr-only">{L('Purchase line items', 'ক্রয় আইটেম সারি')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-9 text-center">#</th>
                  <th scope="col" className="w-48 text-left">{L('Item / SKU', 'পণ্য / কোড')}</th>
                  <th scope="col" className="min-w-[200px] text-left">{L('Description', 'বিবরণ')}</th>
                  <th scope="col" className="w-24 text-right">{L('Qty', 'পরিমাণ')}</th>
                  <th scope="col" className="w-20 text-left">{L('Unit', 'একক')}</th>
                  <th scope="col" className="w-28 text-right">{L('Unit price', 'একক মূল্য')}</th>
                  <th scope="col" className="w-24 text-right">{L('Discount', 'ছাড়')}</th>
                  <th scope="col" className="w-40 text-left">{L('Tax category', 'কর শ্রেণি')}</th>
                  <th scope="col" className="w-48 text-left">{L('Inventory / expense GL', 'মজুদ / ব্যয় খাতা')}</th>
                  <th scope="col" className="w-36 text-left">{L('Warehouse', 'গুদাম')}</th>
                  <th scope="col" className="w-28 text-right">{L('Net Total', 'নিট মোট')}</th>
                  <th scope="col" className="w-10 text-center" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const item = refs.items.find((entry) => entry.id === line.itemId);
                  const stock = Boolean(item?.isStockItem);
                  const lineNetPoisha = computeLineBasePoisha(line);
                  const suggestion =
                    line.descriptionEn.trim().length >= 3
                      ? suggestCodingFromDescription(line.descriptionEn, lineAccounts, 'PURCHASE')
                      : null;
                  const showSuggestionChip =
                    !stock &&
                    Boolean(suggestion) &&
                    ((suggestion!.accountId && suggestion!.accountId !== line.accountId) ||
                      (suggestion!.tdsNature && suggestion!.tdsNature !== 'NONE' && tdsNature === 'NONE'));

                  return (
                    <tr key={line.key}>
                      <td className="ql-sheet-rownum">{index + 1}</td>
                      <td>
                        <EntityCombobox
                          id={`purchase-line-item-${index}`}
                          compact
                          options={itemComboboxOptions}
                          value={line.itemId}
                          onChange={(nextItemId) => onItemChange(line.key, nextItemId)}
                          allowClear
                          placeholder={L('SKU / Item…', 'SKU / পণ্য…')}
                          ariaLabel={L('Item', 'পণ্য')}
                          data-sheet-row={index}
                          data-sheet-col="item"
                          onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'item', e)}
                        />
                      </td>
                      <td>
                        <div className="flex items-center gap-1 pr-1">
                          <input
                            className="ql-sheet-input"
                            placeholder={L(`Line ${index + 1} description`, `সারি ${index + 1} বিবরণ`)}
                            aria-label={L(`Line ${index + 1} description`, `সারি ${index + 1} বিবরণ`)}
                            value={line.descriptionEn}
                            onChange={(event) => {
                              const val = event.target.value;
                              const coding = suggestCodingFromDescription(val, lineAccounts, 'PURCHASE');
                              updateLine(line.key, {
                                descriptionEn: val,
                                ...(!stock && !line.accountId && coding?.accountId
                                  ? { accountId: coding.accountId }
                                  : {}),
                              });
                            }}
                            data-sheet-row={index}
                            data-sheet-col="desc"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'desc', e)}
                            onPaste={(e) => sheetNav.handleCellPaste(index, 'desc', e)}
                          />
                          {showSuggestionChip && suggestion ? (
                            <SheetAutoChip
                              label={suggestion.accountCode ?? suggestion.tdsNature ?? 'Auto'}
                              title={L(
                                'Apply suggested Expense GL & TDS/VAT rule',
                                'প্রস্তাবিত ব্যয় খাতা ও টিডিএস/ভ্যাট নিয়ম প্রয়োগ করুন',
                              )}
                              onApply={() => {
                                updateLine(line.key, {
                                  ...(suggestion.accountId ? { accountId: suggestion.accountId } : {}),
                                  ...(suggestion.taxCategory ? { taxCategory: suggestion.taxCategory } : {}),
                                });
                                if (suggestion.tdsNature && suggestion.tdsNature !== 'NONE') {
                                  setTdsNature(suggestion.tdsNature as PurchaseTdsNature);
                                }
                              }}
                            />
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <input
                          className="ql-sheet-input ql-num text-right"
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(event) => updateLine(line.key, { quantity: normalizeNumericPaste(event.target.value) })}
                          data-sheet-row={index}
                          data-sheet-col="qty"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'qty', e)}
                          onPaste={(e) => sheetNav.handleCellPaste(index, 'qty', e)}
                          aria-label={L('Quantity', 'পরিমাণ')}
                        />
                      </td>
                      <td>
                        <input
                          className="ql-sheet-input"
                          value={line.unit}
                          onChange={(event) => updateLine(line.key, { unit: event.target.value })}
                          data-sheet-row={index}
                          data-sheet-col="unit"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unit', e)}
                          aria-label={L('Unit', 'একক')}
                        />
                      </td>
                      <td>
                        <input
                          className="ql-sheet-input ql-num text-right"
                          inputMode="decimal"
                          value={line.unitPrice}
                          onChange={(event) => updateLine(line.key, { unitPrice: normalizeNumericPaste(event.target.value) })}
                          data-sheet-row={index}
                          data-sheet-col="unitPrice"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unitPrice', e)}
                          onPaste={(e) => sheetNav.handleCellPaste(index, 'unitPrice', e)}
                          aria-label={L('Unit price', 'একক মূল্য')}
                        />
                      </td>
                      <td>
                        <input
                          className="ql-sheet-input ql-num text-right"
                          inputMode="decimal"
                          value={line.discount}
                          onChange={(event) => updateLine(line.key, { discount: normalizeNumericPaste(event.target.value) })}
                          data-sheet-row={index}
                          data-sheet-col="discount"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'discount', e)}
                          onPaste={(e) => sheetNav.handleCellPaste(index, 'discount', e)}
                          aria-label={L('Discount', 'ছাড়')}
                        />
                      </td>
                      <td>
                        <select
                          className="ql-sheet-select"
                          value={line.taxCategory}
                          onChange={(event) => updateLine(line.key, { taxCategory: event.target.value })}
                          data-sheet-row={index}
                          data-sheet-col="tax"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'tax', e)}
                          aria-label={L('Tax category', 'কর শ্রেণি')}
                        >
                          {TAX_CATEGORY_OPTIONS.map(([value, labelEn, labelBn]) => (
                            <option key={value} value={value}>
                              {L(labelEn, labelBn)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {stock ? (
                          <div className="ql-sheet-cell-pad text-[12px] text-ql-ink-muted">
                            {item?.inventoryAccountCode ?? L('Missing', 'নেই')} · {item?.inventoryAccountName ?? L('Configure item', 'পণ্য সেটআপ')}
                          </div>
                        ) : (
                          <AccountCombobox
                            compact
                            accounts={lineAccounts}
                            value={line.accountId}
                            onChange={(nextId) => updateLine(line.key, { accountId: nextId })}
                            placeholder={L('Expense / Asset GL…', 'ব্যয় / সম্পদ খাতা…')}
                            ariaLabel={L('Inventory or expense account', 'মজুদ বা ব্যয় হিসাব')}
                            data-sheet-row={index}
                            data-sheet-col="account"
                            onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'account', e)}
                          />
                        )}
                      </td>
                      <td>
                        {stock ? (
                          <select
                            className="ql-sheet-select"
                            value={line.warehouseId}
                            onChange={(event) => updateLine(line.key, { warehouseId: event.target.value })}
                            data-sheet-row={index}
                            data-sheet-col="warehouse"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'warehouse', e)}
                            aria-label={L('Warehouse', 'গুদাম')}
                          >
                            <option value="">{L('Choose warehouse', 'গুদাম নির্বাচন করুন')}</option>
                            {refs.warehouses
                              .filter((warehouse) => warehouse.status === 'ACTIVE')
                              .map((warehouse) => (
                                <option key={warehouse.id} value={warehouse.id}>
                                  {warehouse.code} — {warehouse.nameEn}
                                </option>
                              ))}
                          </select>
                        ) : (
                          <span className="ql-sheet-cell-pad block text-[12px] text-ql-ink-muted">{L('No stock', 'স্টক নেই')}</span>
                        )}
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right font-semibold text-ql-ink">
                        {formatPoishaBdt(lineNetPoisha, locale)}
                      </td>
                      <td className="text-center">
                        <SheetRemoveButton
                          label={L(`Remove line ${index + 1}`, `সারি ${index + 1} মুছুন`)}
                          disabled={lines.length <= 1}
                          onClick={() => setLines((current) => (current.length === 1 ? current : current.filter((entry) => entry.key !== line.key)))}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SpreadsheetGrid>

          <CollapsibleStatutoryGlDrawer
            title={L('Statutory Tax Split, Section 46 Rebate & GL Preview', 'বিধিবদ্ধ কর বিভাজন, ধারা ৪৬ রেয়াত ও জিএল প্রিভিউ')}
            defaultOpen={defaultGlDrawerOpen}
            badge={
              statutorySplit.sec46.status === 'CLAIMABLE' ? (
                <span className="ql-badge ql-badge-success text-[12px]">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  {L('s.46 Claimable', 'ধারা ৪৬ রেয়াতযোগ্য')}
                </span>
              ) : statutorySplit.sec46.status === 'AT_RISK' ? (
                <span className="ql-badge ql-badge-warning text-[12px]">
                  {L('s.46 At Risk', 'ধারা ৪৬ ঝুঁকিতে')}
                </span>
              ) : statutorySplit.sec46.status === 'NON_REBATEABLE' ? (
                <span className="ql-badge ql-badge-neutral text-[12px]">
                  {L('VAT Absorbed', 'ভ্যাট ব্যয়ে যুক্ত')}
                </span>
              ) : (
                <span className="ql-badge ql-badge-neutral text-[12px]">
                  {L('No VAT Credit', 'ভ্যাট ক্রেডিট নেই')}
                </span>
              )
            }
            summary={`${L('Pay Supplier', 'সরবরাহকারীকে')} ${formatPoishaBdt(statutorySplit.netPayablePoisha, locale)} · ${L('Treasury', 'ট্রেজারি')} ${formatPoishaBdt(statutorySplit.treasuryPoisha, locale)} · ${L('VAT', 'ভ্যাট')} ${formatPoishaBdt(statutorySplit.effectiveVatPoisha, locale)}`}
          >
            <div className="space-y-4">
              <div className="ql-card p-4 sm:p-5" data-testid="live-cash-split-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-bold tracking-tight text-ql-ink">
                      {L('Live Cash Split & Section 46 Rebate', 'লাইভ নগদ বিভাজন ও ধারা ৪৬ ভ্যাট রেয়াত')}
                    </span>
                    {statutorySplit.sec46.status === 'CLAIMABLE' ? (
                      <span className="ql-badge ql-badge-success text-[12px]">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        {L('Claimable (Mushak 9.1 s.46)', 'রেয়াতযোগ্য (মূসক ৯.১ ধারা ৪৬)')}
                      </span>
                    ) : statutorySplit.sec46.status === 'AT_RISK' ? (
                      <span className="ql-badge ql-badge-warning text-[12px]">
                        {L('At Risk — Fix in 1 Click', 'ঝুঁকিপূর্ণ — ১ ক্লিকে ঠিক করুন')}
                      </span>
                    ) : statutorySplit.sec46.status === 'NON_REBATEABLE' ? (
                      <span className="ql-badge ql-badge-neutral text-[12px]">
                        {L('Added to Cost (s.46)', 'ব্যয়ের সাথে যুক্ত (ধারা ৪৬)')}
                      </span>
                    ) : (
                      <span className="ql-badge ql-badge-neutral text-[12px]">
                        {L('No VAT Credit Applicable', 'কোনো ভ্যাট রেয়াত প্রযোজ্য নয়')}
                      </span>
                    )}
                    {statutorySplit.penaltyApplied && statutorySplit.tdsRateBps > 0 ? (
                      <span className="ql-badge ql-badge-danger text-[12px]">
                        {L('+50% Sec 120 / 264 No e-TIN / PSR Rate', 'ই-টিআইএন / পিএসআর না থাকায় +৫০% টিডিএস')}
                      </span>
                    ) : null}
                  </div>
                  <span className="ql-num text-[12px] font-medium text-ql-ink-muted">
                    {L('Taxable Base', 'করযোগ্য মূল্য')}: {formatPoishaBdt(statutorySplit.basePoisha, locale)} · {L('Method', 'মাধ্যম')}:{' '}
                    {humanizeEnumLabel(paymentMethod, locale)}
                  </span>
                </div>

                <div className="mt-3.5 grid gap-px overflow-hidden rounded-xl border border-ql-border bg-ql-border sm:grid-cols-3">
                  {/* Pay to Supplier */}
                  <div className="bg-ql-accent-soft/55 px-4 py-3">
                    <p className="text-[12px] font-semibold text-ql-accent">
                      {L('Pay to Supplier', 'সরবরাহকারীকে পরিশোধ')}
                    </p>
                    <p className="ql-num mt-1 text-[18px] font-bold text-ql-accent">
                      {formatPoishaBdt(statutorySplit.netPayablePoisha, locale)}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {L('Gross invoice less VDS & TDS', 'মোট বিল বাদ ভিডিএস ও টিডিএস')}
                    </p>
                  </div>

                  {/* Deposit to Govt Treasury (TDS + VDS) */}
                  <div className="bg-ql-surface px-4 py-3">
                    <p className="text-[12px] font-semibold text-ql-ink-muted">
                      {L('Deposit to Govt Treasury (TDS + VDS)', 'সরকারি ট্রেজারিতে জমা (টিডিএস + ভিডিএস)')}
                    </p>
                    <p className="ql-num mt-1 text-[18px] font-bold text-ql-ink">
                      {formatPoishaBdt(statutorySplit.treasuryPoisha, locale)}
                    </p>
                    <p className="ql-num mt-0.5 text-[12px] text-ql-ink-muted">
                      {L('TDS', 'টিডিএস')} ({statutorySplit.sectionLabel}): {formatPoishaBdt(statutorySplit.tdsPoisha, locale)} · {L('VDS', 'ভিডিএস')}:{' '}
                      {formatPoishaBdt(statutorySplit.vdsPoisha, locale)}
                    </p>
                  </div>

                  {/* Input VAT Rebate (Mushak 9.1 s.46) */}
                  <div
                    className={`px-4 py-3 ${
                      statutorySplit.sec46.status === 'CLAIMABLE'
                        ? 'bg-ql-brand-soft/45'
                        : statutorySplit.sec46.status === 'AT_RISK'
                          ? 'bg-ql-warning-soft/65'
                          : 'bg-ql-surface-muted/70'
                    }`}
                  >
                    <p className="text-[12px] font-semibold text-ql-ink-muted">
                      {L('Input VAT Rebate (Mushak 9.1 s.46)', 'ইনপুট ভ্যাট রেয়াত (মূসক ৯.১ ধারা ৪৬)')}
                    </p>
                    <p
                      className={`ql-num mt-1 text-[18px] font-bold ${
                        statutorySplit.sec46.status === 'CLAIMABLE'
                          ? 'text-ql-brand'
                          : statutorySplit.sec46.status === 'AT_RISK'
                            ? 'text-ql-warning'
                            : 'text-ql-ink-muted'
                      }`}
                    >
                      {formatPoishaBdt(statutorySplit.effectiveVatPoisha, locale)}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {statutorySplit.sec46.status === 'CLAIMABLE'
                        ? L('Claimable in your monthly VAT return', 'মাসিক ভ্যাট রিটার্নে সমন্বয়যোগ্য')
                        : statutorySplit.sec46.status === 'AT_RISK'
                          ? L('At risk until missing compliance checks are resolved', 'প্রয়োজনীয় তথ্য না দিলে রেয়াত ঝুঁকিতে')
                          : statutorySplit.sec46.status === 'NON_REBATEABLE'
                            ? L('Reduced VAT absorbs into inventory / expense cost', 'হ্রাসকৃত ভ্যাট খরচের সাথে যুক্ত হয়')
                            : L('Zero input VAT on this bill', 'এই বিলে কোনো ইনপুট ভ্যাট নেই')}
                    </p>
                  </div>
                </div>

                {statutorySplit.sec46.issues.length > 0 ? (
                  <div className="mt-3 space-y-2 rounded-xl border border-ql-warning/35 bg-ql-warning-soft p-3">
                    {statutorySplit.sec46.issues.map((issue) => (
                      <div key={issue.code} className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="font-medium text-ql-warning">
                          {L(issue.labelEn, issue.labelBn)}
                        </span>
                        {issue.code === 'CASH_OVER_LIMIT' ? (
                          <button
                            type="button"
                            onClick={() => setPaymentMethod('BANK')}
                            className="ql-btn ql-btn-primary min-h-10 px-3 text-[12px]"
                          >
                            {L(issue.actionEn ?? 'Switch to Banking Channel', issue.actionBn ?? 'ব্যাংক চ্যানেলে পরিবর্তন করুন')}
                          </button>
                        ) : issue.code === 'MISSING_MUSHAK_63' ? (
                          <button
                            type="button"
                            onClick={() => mushak63InputRef.current?.focus()}
                            className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
                          >
                            {L('Enter Mushak 6.3 now', 'মূসক ৬.৩ লিখুন')}
                          </button>
                        ) : issue.code === 'MISSING_REVERSE_CHALLAN' ? (
                          <button
                            type="button"
                            onClick={() => reverseChallanInputRef.current?.focus()}
                            className="ql-btn ql-btn-secondary min-h-10 px-3 text-[12px]"
                          >
                            {L('Add Challan Reference', 'চালান নম্বর লিখুন')}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-4">
                  <TaxWaterfallBar
                    netPoisha={statutorySplit.basePoisha}
                    sdPoisha={statutorySplit.dutyPoisha}
                    vatPoisha={statutorySplit.effectiveVatPoisha + statutorySplit.aitImportPoisha}
                    withholdingPoisha={statutorySplit.treasuryPoisha}
                    locale={locale}
                  />
                  <BalanceBeamSvg
                    debitPoisha={statutorySplit.grossPoisha}
                    creditPoisha={statutorySplit.grossPoisha}
                    locale={locale}
                  />
                </div>

                <div className="ql-surface-elevated p-3.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ql-ink">
                      <BookOpen size={14} className="text-ql-brand" />
                      {L('Live GL Posting Preview', 'লাইভ জিএল পোস্টিং প্রিভিউ')}
                    </span>
                    <span className="ql-badge ql-badge-neutral text-[12px]">
                      {isImportBoe
                        ? 'Customs BoE'
                        : isDebitNote
                          ? 'Mushak 6.8'
                          : isExpense
                            ? L('Expense', 'ব্যয়')
                            : 'Mushak 6.1'}
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-1.5 border-t border-ql-border pt-2.5 text-[12px]">
                    {isDebitNote ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-ql-ink"><span className="ql-num font-medium">Dr 2110</span> Accounts Payable</span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(statutorySplit.grossPoisha, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pl-3 text-ql-ink-muted">
                          <span><span className="ql-num">Cr 1310 / 5100</span> Purchase Return</span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(statutorySplit.basePoisha, locale)}
                          </span>
                        </div>
                        {statutorySplit.effectiveVatPoisha > 0n ? (
                          <div className="flex items-center justify-between pl-3 text-ql-ink-muted">
                            <span><span className="ql-num">Cr 1140</span> {L('Input VAT Increasing Adj. (Mushak 6.8)', 'ইনপুট ভ্যাট বৃদ্ধিকারী সমন্বয় (মূসক ৬.৮)')}</span>
                            <span className="ql-num font-semibold text-ql-ink">
                              {formatPoishaBdt(statutorySplit.effectiveVatPoisha, locale)}
                            </span>
                          </div>
                        ) : null}
                      </>
                    ) : isImportBoe ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-ql-ink"><span className="ql-num font-medium">Dr 1310</span> Inventory (Landed Cost)</span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(statutorySplit.landedCostPoisha, locale)}
                          </span>
                        </div>
                        {statutorySplit.effectiveVatPoisha > 0n ? (
                          <div className="flex items-center justify-between">
                            <span className="text-ql-ink"><span className="ql-num font-medium">Dr 1140</span> Input VAT &amp; AT Rebate</span>
                            <span className="ql-num font-semibold text-ql-ink">
                              {formatPoishaBdt(statutorySplit.effectiveVatPoisha, locale)}
                            </span>
                          </div>
                        ) : null}
                        {statutorySplit.aitImportPoisha > 0n ? (
                          <div className="flex items-center justify-between">
                            <span className="text-ql-ink"><span className="ql-num font-medium">Dr 1150</span> Import AIT (u/s 120)</span>
                            <span className="ql-num font-semibold text-ql-ink">
                              {formatPoishaBdt(statutorySplit.aitImportPoisha, locale)}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between pl-3 text-ql-ink-muted">
                          <span><span className="ql-num">Cr 2110</span> Foreign Supplier / Customs</span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(statutorySplit.grossPoisha, locale)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-ql-ink">
                            <span className="ql-num font-medium">Dr {isExpense ? '5200' : '1310'}</span> {isExpense ? 'Expense' : 'Inventory / Cost'}
                          </span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(
                              statutorySplit.isSec46Eligible
                                ? statutorySplit.basePoisha
                                : statutorySplit.grossPoisha,
                              locale,
                            )}
                          </span>
                        </div>
                        {statutorySplit.isSec46Eligible && statutorySplit.effectiveVatPoisha > 0n ? (
                          <div className="flex items-center justify-between">
                            <span className="text-ql-ink"><span className="ql-num font-medium">Dr 1140</span> Input VAT Claimable</span>
                            <span className="ql-num font-semibold text-ql-ink">
                              {formatPoishaBdt(statutorySplit.effectiveVatPoisha, locale)}
                            </span>
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between pl-3 text-ql-ink-muted">
                          <span><span className="ql-num">Cr 2110</span> Accounts Payable</span>
                          <span className="ql-num font-semibold text-ql-ink">
                            {formatPoishaBdt(statutorySplit.grossPoisha, locale)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <p className="mt-2.5 border-t border-ql-border pt-2 text-[12px] text-ql-ink-muted">
                    {poishaToWords(statutorySplit.grossPoisha, locale)}
                  </p>
                </div>
              </div>
            </div>
          </CollapsibleStatutoryGlDrawer>

          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-ql-border bg-ql-surface py-3">
            <button type="button" className="ql-btn ql-btn-secondary min-h-11 text-[13px]" onClick={addLine}>
              <Plus size={15} /> {L('Add line', 'লাইন যোগ করুন')}
            </button>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="ql-btn ql-btn-ghost min-h-11 text-[13px]" onClick={onCancel}>
                {L('Cancel', 'বাতিল')}
              </button>
              <button type="button" className="ql-btn ql-btn-primary min-h-11 text-[13px]" disabled={saving || saveState === 'SAVING' || uploading} onClick={() => void save()}>
                <Save size={15} /> {saving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save draft and review', 'খসড়া সংরক্ষণ ও পর্যালোচনা')}
              </button>
            </div>
          </div>
          {!attachment && <p className="text-[12px] leading-relaxed text-ql-ink-muted">
            {L(
              'Drafts autosave once you choose a supplier, enter the invoice number, and add at least one valid line.',
              'সরবরাহকারী, চালান নম্বর ও অন্তত একটি বৈধ লাইন দিলেই খসড়া স্বয়ংক্রিয়ভাবে সংরক্ষিত হয়।',
            )}
          </p>}
      </div>
    </section>
  );
  if (!attachmentsEnabled) return coding;
  return (
    <SplitPdfCodingPane preview={
      <>
        {previewFile && <BillAttachmentPreview attachment={previewFile} companyId={companyId} />}
        {linkedFiles.isError && <PurchaseQueryError error={linkedFiles.error} locale={locale} retry={() => void linkedFiles.refetch()} />}
        {linkedFiles.fetchStatus === 'fetching' && !previewFile && <div className="ql-skeleton h-44 rounded-ql-card" aria-busy="true" />}
        <BillUploadZone companyId={companyId} disabled={saving || linkFailed} onUploadPending={setUploading} onUploaded={(file) => {
          setAttachment(file);
          void queryClient.invalidateQueries({ queryKey: [...purchaseKey(companyId), 'attachments', 'inbox'] });
        }} />
      </>
    }>{coding}</SplitPdfCodingPane>
  );
}
