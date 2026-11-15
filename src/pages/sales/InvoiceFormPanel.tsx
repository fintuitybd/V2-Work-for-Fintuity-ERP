import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Plus, Save, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { ApiError } from '../../auth/api';
import { localized } from '../../core/i18n';
import type { TaxCategory } from '../../core/types';
import { usePreferences } from '../../preferences/AppPreferences';
import type { SalesDocument, SalesDocumentType, SalesDraftInput } from '../../sales/api';
import { salesApi } from '../../sales/api';
import { setupApi } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { DraftSaveIndicator, ValidationSummary, useUnsavedChangesGuard, type DraftSaveState } from '../forms/draftSupport';
import {
  BalanceBeamSvg,
  CreditLimitBar,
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
import {
  SALES_TAX_SCENARIOS,
  estimateSalesCollectionPreview,
  getSalesScenarioNote,
  type SalesAitPreviewNature,
  type SalesScenarioId,
  type SalesTaxScenario,
} from '../shared/bdTaxScenarios';
import { SALES_INPUT, addDaysIso, newIdempotencyKey, todayIso } from './salesUi';
import type { SalesRefs } from './salesRefs';

interface FormLine {
  key: string;
  itemId: string;
  descriptionEn: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discount: string;
  taxCategory: string;
  revenueAccountId: string;
  warehouseId: string;
  originalLineId: string | null;
  originalLabel: string | null;
}

function blankLine(): FormLine {
  return {
    key: newIdempotencyKey('line'),
    itemId: '',
    descriptionEn: '',
    quantity: '1.0000',
    unit: '',
    unitPrice: '',
    discount: '0.00',
    taxCategory: 'STANDARD_15',
    revenueAccountId: '',
    warehouseId: '',
    originalLineId: null,
    originalLabel: null,
  };
}

function fromDocument(document: SalesDocument): FormLine[] {
  return document.lines.map((line) => ({
    key: line.id,
    itemId: line.itemId ?? '',
    descriptionEn: line.descriptionEn,
    quantity: document.docType === 'CREDIT_NOTE' ? '0.0000' : line.quantity,
    unit: line.unit,
    unitPrice: line.unitPriceBdt,
    discount: line.discountBdt,
    taxCategory: line.taxCategory,
    revenueAccountId: line.revenueAccountId,
    warehouseId: line.warehouseId ?? '',
    originalLineId: document.docType === 'CREDIT_NOTE' ? line.originalLineId ?? line.id : null,
    originalLabel: document.docType === 'CREDIT_NOTE' ? `${line.quantity} ${line.unit} originally invoiced` : null,
  }));
}

export function InvoiceFormPanel({
  companyId,
  refs,
  docType,
  initialDocument,
  onSaved,
  onCancel,
}: {
  companyId: string;
  refs: SalesRefs;
  docType: SalesDocumentType;
  initialDocument?: SalesDocument | null;
  onSaved: (document: SalesDocument) => void;
  onCancel: () => void;
}) {
  const { locale, defaultBranchId, experienceMode } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [selectedScenarioId, setSelectedScenarioId] = useState<SalesScenarioId | null>(null);
  const [reducedRate, setReducedRate] = useState<'PROCUREMENT_7_5' | 'TRADING_5'>('PROCUREMENT_7_5');
  const [withholdingPreviewForced, setWithholdingPreviewForced] = useState(false);
  const [aitPreviewNature, setAitPreviewNature] = useState<SalesAitPreviewNature>('NONE');
  const customers = useMemo(
    () => refs.parties.filter((party) => party.type === 'CUSTOMER' || party.type === 'BOTH'),
    [refs.parties],
  );
  const revenueAccounts = useMemo(
    () => refs.accounts.filter((account) => account.isActive && account.accountType === 'REVENUE'),
    [refs.accounts],
  );
  const [activeDocType, setActiveDocType] = useState<SalesDocumentType>(initialDocument?.docType ?? docType);
  useEffect(() => {
    if (!initialDocument) {
      setActiveDocType(docType);
    }
  }, [docType, initialDocument]);
  const isCredit = activeDocType === 'CREDIT_NOTE';
  const [partyId, setPartyId] = useState(initialDocument?.partyId ?? '');
  const [branchId, setBranchId] = useState(initialDocument?.branchId ?? defaultBranchId ?? '');
  const [docDate, setDocDate] = useState(initialDocument?.docDate ?? todayIso());
  const [dueDate, setDueDate] = useState(initialDocument?.dueDate ?? addDaysIso(todayIso(), 30));
  const [paymentTermsDays, setPaymentTermsDays] = useState(String(initialDocument?.paymentTermsDays ?? 30));
  const [narrationEn, setNarrationEn] = useState(initialDocument?.narrationEn ?? '');
  const [attachmentReference, setAttachmentReference] = useState(initialDocument?.attachmentReference ?? '');
  const [creditReason, setCreditReason] = useState(initialDocument?.creditReason ?? '');
  const [originalDocumentId, setOriginalDocumentId] = useState(initialDocument?.originalDocumentId ?? '');
  const [originalInvoices, setOriginalInvoices] = useState<Array<{ id: string; label: string }>>([]);
  const [lines, setLines] = useState<FormLine[]>(initialDocument ? fromDocument(initialDocument) : [blankLine()]);
  const [creditLimitOverride, setCreditLimitOverride] = useState<boolean>(
    Boolean(initialDocument?.creditLimitOverride),
  );
  const [creditLimitOverrideReason, setCreditLimitOverrideReason] = useState<string>(
    initialDocument?.creditLimitOverrideReason ?? '',
  );
  const [customerExposurePoisha, setCustomerExposurePoisha] = useState<bigint>(0n);

  useEffect(() => {
    if (!partyId || !companyId) {
      setCustomerExposurePoisha(0n);
      return undefined;
    }
    let cancelled = false;
    void salesApi
      .openInvoices(companyId, { partyId })
      .then((res) => {
        if (cancelled) return;
        const sum = res.invoices.reduce(
          (acc, inv) => acc + toBigIntSafe(inv.outstandingPoisha),
          0n,
        );
        setCustomerExposurePoisha(sum);
      })
      .catch(() => {
        if (!cancelled) setCustomerExposurePoisha(0n);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, partyId]);

  const addLine = () => {
    if (!isCredit) {
      setLines((current) => [...current, blankLine()]);
    }
  };
  const [loading, setLoading] = useState(false);
  const [loadingOriginal, setLoadingOriginal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [adoptingTax, setAdoptingTax] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedDocumentId, setSavedDocumentId] = useState<string | null>(initialDocument?.id ?? null);
  const [saveState, setSaveState] = useState<DraftSaveState>('IDLE');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedFingerprint, setSavedFingerprint] = useState<string>('');
  const [summaryErrors, setSummaryErrors] = useState<Array<{ message: string; href?: string }>>([]);
  const [showErrors, setShowErrors] = useState(false);
  const draftKeyRef = useRef(newIdempotencyKey('sales-draft'));
  const savingRef = useRef(false);

  useEffect(() => {
    if (!isCredit || initialDocument) return;
    let cancelled = false;
    void salesApi
      .documents(companyId, { type: 'SALES_INVOICE', status: 'POSTED', limit: 100 })
      .then((response) => {
        if (cancelled) return;
        setOriginalInvoices(
          response.entries.map((entry) => ({
            id: entry.id,
            label: `${entry.documentNo ?? entry.id} · ${entry.partyNameEn} · ${entry.grossBdt} BDT`,
          })),
        );
      })
      .catch((caught) => {
        if (!cancelled) setError(apiErrorMessage(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, initialDocument, isCredit]);

  const loadOriginal = useCallback(
    async (id: string) => {
      setLoadingOriginal(true);
      setError(null);
      setErrorCode(null);
      try {
        const response = await salesApi.document(companyId, id);
        const document = response.document;
        setOriginalDocumentId(id);
        setPartyId(document.partyId);
        setBranchId(document.branchId ?? '');
        setNarrationEn(`Credit note for ${document.documentNo ?? 'original invoice'}`);
        setLines(fromDocument(document));
        setNotice(
          L(
            `Loaded ${document.lines.length} line(s) from ${document.documentNo ?? 'the original invoice'}. Enter the returned quantity for each line.`,
            `${document.documentNo ?? 'মূল চালান'} থেকে ${document.lines.length}টি লাইন লোড হয়েছে। প্রতিটি লাইনে ফেরতের পরিমাণ লিখুন।`,
          ),
        );
      } catch (caught) {
        setError(apiErrorMessage(caught));
        if (caught instanceof ApiError) {
          setErrorCode(caught.code);
        }
      } finally {
        setLoadingOriginal(false);
      }
    },
    [L, companyId],
  );

  const updateLine = (index: number, patch: Partial<FormLine>) => {
    setLines((current) => current.map((line, lineIndex) => (lineIndex === index ? { ...line, ...patch } : line)));
  };

  const defaultRevenueAccountId = useMemo(
    () =>
      revenueAccounts.find((a) => a.code === '4110')?.id ??
      revenueAccounts.find((a) => a.code.startsWith('41'))?.id ??
      revenueAccounts[0]?.id ??
      '',
    [revenueAccounts],
  );

  const defaultWarehouseId = useMemo(
    () => refs.warehouses.find((w) => w.status === 'ACTIVE')?.id ?? '',
    [refs.warehouses],
  );

  const chooseItem = (index: number, itemId: string) => {
    const item = refs.items.find((entry) => entry.id === itemId);
    const currentLine = lines[index];
    const autoRevenueAccountId =
      currentLine?.revenueAccountId ||
      (!item?.isStockItem ? revenueAccounts.find((a) => a.code === '4120')?.id : undefined) ||
      defaultRevenueAccountId;
    const autoTaxCategory =
      item?.defaultTaxCategory ||
      suggestTaxCategoryFromHsCode(item?.hsCode) ||
      'STANDARD_15';
    updateLine(index, {
      itemId,
      descriptionEn: item?.nameEn ?? '',
      unit: item?.unit ?? '',
      taxCategory: autoTaxCategory,
      revenueAccountId: item ? autoRevenueAccountId : currentLine?.revenueAccountId ?? '',
      warehouseId: item?.isStockItem ? (currentLine?.warehouseId || defaultWarehouseId) : '',
    });
  };

  const onCustomerChange = (nextPartyId: string) => {
    setPartyId(nextPartyId);
    if (isCredit || initialDocument) return;
    const customer = customers.find((entry) => entry.id === nextPartyId);
    if (customer) {
      setPaymentTermsDays(String(customer.creditDays));
      setDueDate(computeDueDateFromTerms(docDate, customer.creditDays));
    }
  };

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

  const addMultipleLines = useCallback(
    (count: number) => {
      if (isCredit) return;
      setLines((current) => [...current, ...Array.from({ length: count }, () => blankLine())]);
    },
    [isCredit],
  );

  const sheetNav = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: !isCredit ? addLine : undefined,
    onFillDownCell: (fromRow, col) => {
      if (isCredit) return;
      const src = lines[fromRow];
      if (!src) return;
      if (col === 'unit') updateLine(fromRow + 1, { unit: src.unit });
      else if (col === 'unitPrice') updateLine(fromRow + 1, { unitPrice: src.unitPrice });
      else if (col === 'discount') updateLine(fromRow + 1, { discount: src.discount });
      else if (col === 'tax') updateLine(fromRow + 1, { taxCategory: src.taxCategory });
      else if (col === 'revenue') updateLine(fromRow + 1, { revenueAccountId: src.revenueAccountId });
      else if (col === 'warehouse') updateLine(fromRow + 1, { warehouseId: src.warehouseId });
    },
    onPasteRows: (matrix, startRow) => {
      if (isCredit) return;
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
          const coding = suggestCodingFromDescription(descriptionText, revenueAccounts, 'SALES');
          next[targetIdx] = {
            ...existing,
            itemId: matchedItem?.id ?? existing.itemId,
            descriptionEn: descriptionText,
            quantity: col1 ? normalizeNumericPaste(col1) : existing.quantity,
            unit: col2?.trim() || matchedItem?.unit || existing.unit,
            unitPrice: col3 ? normalizeNumericPaste(col3) : existing.unitPrice,
            discount: col4 ? normalizeNumericPaste(col4) : existing.discount,
            taxCategory: col5?.trim().toUpperCase() || matchedItem?.defaultTaxCategory || coding?.taxCategory || existing.taxCategory,
            revenueAccountId: existing.revenueAccountId || coding?.accountId || defaultRevenueAccountId,
            warehouseId: matchedItem?.isStockItem ? (existing.warehouseId || defaultWarehouseId) : existing.warehouseId,
          };
        });
        return next;
      });
    },
  });

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === partyId) ?? null,
    [customers, partyId],
  );
  const customerIsWithholding = Boolean(
    selectedCustomer?.isWithholdingBuyer || selectedCustomer?.isGovernment,
  );
  const selectedScenario = useMemo(
    () => SALES_TAX_SCENARIOS.find((entry) => entry.id === selectedScenarioId) ?? null,
    [selectedScenarioId],
  );
  const applySalesScenario = (scenario: SalesTaxScenario) => {
    setSelectedScenarioId(scenario.id);
    setWithholdingPreviewForced(scenario.withholdingBuyerPreview);
    if (scenario.withholdingBuyerPreview) {
      setAitPreviewNature((current) => (current === 'NONE' ? scenario.defaultAitNature : current));
    } else if (scenario.id !== 'corporate_withholding') {
      setAitPreviewNature('NONE');
    }
    const nextCategory: TaxCategory =
      scenario.id === 'truncated_reduced' ? reducedRate : scenario.taxCategory;
    if (!isCredit) {
      setLines((current) => current.map((line) => ({ ...line, taxCategory: nextCategory })));
    }
  };
  const showWithholdingPreview =
    !isCredit && (withholdingPreviewForced || customerIsWithholding);

  const customerComboboxOptions = useMemo(
    () =>
      customers.map((c) => ({
        id: c.id,
        code: c.code,
        label: c.nameEn,
        labelBn: c.nameBn,
        bin: c.bin,
        tin: c.tin,
        badge: toBigIntSafe(c.creditLimitPoisha) > 0n ? `Cap: ৳${c.creditLimitBdt}` : 'Open Cap',
      })),
    [customers],
  );

  const liveCalculation = useMemo(() => {
    let netPoisha = 0n;
    const sdPoisha = 0n;
    let vatPoisha = 0n;
    for (const line of lines) {
      const qty = Math.max(0, Number(line.quantity) || 0);
      const price = Math.max(0, Number(line.unitPrice) || 0);
      const disc = Math.max(0, Number(line.discount) || 0);
      const baseBdt = Math.max(0, qty * price - disc);
      const lineBaseP = BigInt(Math.round(baseBdt * 100));
      netPoisha += lineBaseP;
      let vatRateBps = 0n;
      if (line.taxCategory === 'STANDARD_15') vatRateBps = 1500n;
      else if (line.taxCategory === 'TRADING_5') vatRateBps = 500n;
      else if (line.taxCategory === 'PROCUREMENT_7_5') vatRateBps = 750n;
      const lineVatP = (lineBaseP * vatRateBps) / 10000n;
      vatPoisha += lineVatP;
    }
    const grossPoisha = netPoisha + sdPoisha + vatPoisha;
    const creditLimitPoisha = toBigIntSafe(selectedCustomer?.creditLimitPoisha ?? 0n);
    const projectedExposurePoisha = isCredit
      ? customerExposurePoisha > grossPoisha
        ? customerExposurePoisha - grossPoisha
        : 0n
      : customerExposurePoisha + grossPoisha;
    const isCreditLimitExceeded =
      !isCredit &&
      activeDocType === 'SALES_INVOICE' &&
      creditLimitPoisha > 0n &&
      projectedExposurePoisha > creditLimitPoisha;

    return {
      netPoisha,
      sdPoisha,
      vatPoisha,
      grossPoisha,
      creditLimitPoisha,
      projectedExposurePoisha,
      isCreditLimitExceeded,
    };
  }, [activeDocType, customerExposurePoisha, isCredit, lines, selectedCustomer]);

  const collectionPreview = useMemo(() => {
    const primaryTaxCategory = (lines[0]?.taxCategory ?? 'STANDARD_15') as TaxCategory;
    return estimateSalesCollectionPreview({
      taxableBase: Number(liveCalculation.netPoisha) / 100,
      vatAmount: Number(liveCalculation.vatPoisha) / 100,
      withholdingApplies: showWithholdingPreview,
      aitNature: aitPreviewNature,
      taxCategory: primaryTaxCategory,
    });
  }, [aitPreviewNature, lines, liveCalculation.netPoisha, liveCalculation.vatPoisha, showWithholdingPreview]);

  const payload = useMemo<SalesDraftInput>(
    () => ({
      docType: activeDocType,
      partyId,
      branchId: branchId || null,
      docDate,
      dueDate: isCredit ? docDate : dueDate,
      paymentTermsDays: isCredit ? 0 : Number(paymentTermsDays) || 0,
      narrationEn: narrationEn.trim(),
      attachmentReference: attachmentReference.trim() || null,
      creditReason: isCredit ? creditReason.trim() : null,
      originalDocumentId: isCredit ? originalDocumentId : null,
      creditLimitOverride: liveCalculation.isCreditLimitExceeded ? creditLimitOverride : undefined,
      creditLimitOverrideReason:
        liveCalculation.isCreditLimitExceeded && creditLimitOverride
          ? creditLimitOverrideReason.trim() || null
          : undefined,
      lines: lines.map((line) =>
        isCredit
          ? { originalLineId: line.originalLineId, quantity: line.quantity }
          : {
              itemId: line.itemId || null,
              descriptionEn: line.descriptionEn.trim() || null,
              quantity: line.quantity,
              unit: line.unit.trim() || null,
              unitPrice: line.unitPrice,
              discount: line.discount || '0.00',
              taxCategory: line.taxCategory,
              revenueAccountId: line.revenueAccountId,
              warehouseId: line.warehouseId || null,
            },
      ),
    }),
    [
      activeDocType,
      attachmentReference,
      branchId,
      creditLimitOverride,
      creditLimitOverrideReason,
      creditReason,
      docDate,
      dueDate,
      isCredit,
      lines,
      liveCalculation.isCreditLimitExceeded,
      narrationEn,
      originalDocumentId,
      partyId,
      paymentTermsDays,
    ],
  );

  const fingerprint = useMemo(() => JSON.stringify(payload), [payload]);
  const validationErrors = useMemo(() => {
    const next: Array<{ field: string; message: string }> = [];
    if (!partyId) {
      next.push({ field: 'party', message: L('Choose a customer.', 'একজন গ্রাহক নির্বাচন করুন।') });
    }
    if (!narrationEn.trim()) {
      next.push({ field: 'narration', message: L('Enter a narration.', 'একটি বিবরণ লিখুন।') });
    }
    if (isCredit && !originalDocumentId) {
      next.push({ field: 'original', message: L('Choose the original posted invoice.', 'মূল পোস্টকৃত চালান নির্বাচন করুন।') });
    }
    if (isCredit && creditReason.trim().length < 3) {
      next.push({
        field: 'creditReason',
        message: L('Enter a credit-note reason of at least 3 characters.', 'অন্তত ৩ অক্ষরের ক্রেডিট নোটের কারণ লিখুন।'),
      });
    }
    if (!isCredit && !lines.some((line) => line.revenueAccountId && Number(line.unitPrice) > 0)) {
      next.push({
        field: 'lines',
        message: L(
          'Add at least one line with a revenue account and a unit price above zero.',
          'রাজস্ব হিসাব ও শূন্যের বেশি একক মূল্যসহ কমপক্ষে একটি লাইন যোগ করুন।',
        ),
      });
    }
    if (isCredit && !lines.some((line) => Number(line.quantity) > 0)) {
      next.push({
        field: 'lines',
        message: L('Enter a returned quantity above zero on at least one line.', 'কমপক্ষে একটি লাইনে শূন্যের বেশি ফেরত পরিমাণ লিখুন।'),
      });
    }
    return next;
  }, [L, creditReason, isCredit, lines, narrationEn, originalDocumentId, partyId]);
  const canAutosave = validationErrors.length === 0;
  const fieldErrors = useMemo(() => {
    const map = new Map<string, string>();
    for (const error of validationErrors) if (!map.has(error.field)) map.set(error.field, error.message);
    return map;
  }, [validationErrors]);

  const initialisedRef = useRef(false);
  const autosaveRef = useRef<() => Promise<void>>(async () => undefined);

  const autosave = useCallback(async () => {
    if (savingRef.current || !canAutosave) return;
    savingRef.current = true;
    setSaveState('SAVING');
    setSaveError(null);
    try {
      const response = savedDocumentId
        ? await salesApi.updateDraft(companyId, savedDocumentId, payload)
        : await salesApi.createDraft(companyId, payload, draftKeyRef.current);
      setSavedDocumentId(response.document.id);
      setSavedFingerprint(fingerprint);
      setSavedAt(new Date());
      setSaveState('SAVED');
    } catch (caught) {
      setSaveState('ERROR');
      const msg = apiErrorMessage(caught);
      setSaveError(msg);
      if (caught instanceof ApiError && caught.code === 'SALES_TAX_POLICY_NOT_APPROVED') {
        setErrorCode(caught.code);
        setError(msg);
      }
    } finally {
      savingRef.current = false;
    }
  }, [canAutosave, companyId, fingerprint, payload, savedDocumentId]);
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
    if (!initialisedRef.current || loading) return undefined;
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
  }, [canAutosave, fingerprint, loading, savedFingerprint]);

  const unsavedGuardDialog = useUnsavedChangesGuard(
    fingerprint !== savedFingerprint,
    L(
      'This draft has unsaved changes. Leave without saving them?',
      'এই খসড়ায় অসংরক্ষিত পরিবর্তন আছে। সংরক্ষণ না করে চলে যাবেন?',
    ),
  );

  useEffect(() => {
    if (validationErrors.length === 0) setSummaryErrors([]);
  }, [validationErrors.length]);

  const save = async () => {
    setError(null);
    setErrorCode(null);
    setNotice(null);
    setShowErrors(true);
    setSummaryErrors(
      validationErrors.map((entry) => ({
        message: entry.message,
        href:
          entry.field === 'party'
            ? '#invoice-party'
            : entry.field === 'narration'
              ? '#invoice-narration'
              : entry.field === 'original'
                ? '#invoice-original'
                : entry.field === 'creditReason'
                  ? '#invoice-credit-reason'
                  : undefined,
      })),
    );
    if (validationErrors.length > 0) return;
    setLoading(true);
    try {
      const response = savedDocumentId
        ? await salesApi.updateDraft(companyId, savedDocumentId, payload)
        : await salesApi.createDraft(companyId, payload, draftKeyRef.current);
      setSavedFingerprint(fingerprint);
      setSavedAt(new Date());
      onSaved(response.document);
    } catch (caught) {
      setError(apiErrorMessage(caught));
      if (caught instanceof ApiError) {
        setErrorCode(caught.code);
      } else if (caught && typeof (caught as { code?: unknown }).code === 'string') {
        setErrorCode((caught as { code: string }).code);
      }
    } finally {
      setLoading(false);
    }
  };

  const isTaxPolicyError =
    errorCode === 'SALES_TAX_POLICY_NOT_APPROVED' ||
    Boolean(error?.includes('SALES_TAX_POLICY_NOT_APPROVED')) ||
    Boolean(saveError?.includes('SALES_TAX_POLICY_NOT_APPROVED')) ||
    Boolean(error && /tax policy approval is required|No reviewer approval is recorded for tax pack/i.test(error));

  const adoptTaxBaseline = async () => {
    setAdoptingTax(true);
    try {
      await setupApi.approveTaxPolicy(companyId, 'sales', { accounts: refs.accounts });
      setError(null);
      setErrorCode(null);
      setSaveError(null);
      setNotice(
        L(
          'Bangladesh statutory tax baseline (bd-2026-v1) adopted and approved. Resaving draft…',
          'বাংলাদেশ সংবিধিবদ্ধ কর বেসলাইন (bd-2026-v1) গৃহীত ও অনুমোদিত হয়েছে। খসড়া পুনরায় সংরক্ষণ হচ্ছে…',
        ),
      );
      await save();
    } catch (caught) {
      setError(apiErrorMessage(caught));
      if (caught instanceof ApiError) {
        setErrorCode(caught.code);
      }
    } finally {
      setAdoptingTax(false);
    }
  };

  return (
    <section
      className="ql-card p-4 sm:p-6"
      onKeyDown={(ev) => {
        if (ev.altKey && ev.key === 'Enter' && !isCredit) {
          ev.preventDefault();
          addLine();
        } else if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
          ev.preventDefault();
          void save();
        }
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.03em] text-ql-ink">
            {initialDocument
              ? L('Edit draft', 'খসড়া সম্পাদনা')
              : isCredit
                ? L('New credit note', 'নতুন ক্রেডিট নোট')
                : activeDocType === 'SALES_QUOTATION'
                  ? L('New sales quotation', 'নতুন বিক্রয় কোটেশন')
                  : activeDocType === 'PROFORMA_INVOICE'
                    ? L('New proforma invoice', 'নতুন প্রোফর্মা চালান')
                    : L('New sales invoice', 'নতুন বিক্রয় চালান')}
          </h2>
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
            {isCredit
              ? L(
                  'A credit note links directly to the original posted invoice. Enter only the returned quantity and the line value and Mushak 6.7 VAT adjustment follow automatically.',
                  'ক্রেডিট নোট মূল পোস্টকৃত চালানের সাথে যুক্ত থাকে। শুধু ফেরতের পরিমাণ লিখুন; মূল্য ও মূসক ৬.৭ ভ্যাট সমন্বয় স্বয়ংক্রিয়ভাবে নির্ধারিত হবে।',
                )
              : L(
                  'Drafts autosave as you work. Posting assigns your Mushak 6.3 serial, updates stock/COGS, and adds the invoice to accounts receivable.',
                  'কাজের সাথে সাথে খসড়া স্বয়ংক্রিয়ভাবে সংরক্ষিত হয়। পোস্ট করলে মূসক ৬.৩ সিরিয়াল, মজুদ/বিক্রিত পণ্যের ব্যয় ও প্রাপ্য হিসাব একসাথে হালনাগাদ হয়।',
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
              saving: L('Saving draft…', 'খসড়া সংরক্ষক্ষণ হচ্ছে…'),
              saved: L('Draft saved', 'খসড়া সংরক্ষিত'),
              error: L('Draft not saved', 'খসড়া সংরক্ষিত হয়নি'),
              incomplete: L('Complete the required fields to autosave', 'স্বয়ংক্রিয় সংরক্ষণের জন্য আবশ্যক ঘরগুলো পূরণ করুন'),
              retry: L('Retry', 'আবার চেষ্টা'),
            }}
          />
          <button type="button" onClick={onCancel} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            <X size={15} /> {L('Cancel', 'বাতিল')}
          </button>
        </div>
      </div>

      {/* Document Type Segmented Selector */}
      {!initialDocument ? (
        <div
          className="mt-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-ql-border bg-ql-surface-muted/60 p-1.5"
          role="group"
          aria-label={L('Sales document type', 'বিক্রয় ডকুমেন্টের ধরন')}
        >
          {(
            [
              ['SALES_INVOICE', L('Sales Invoice (Mushak 6.3)', 'বিক্রয় চালান (মূসক ৬.৩)')],
              ['SALES_QUOTATION', L('Sales Quotation', 'বিক্রয় কোটেশন')],
              ['PROFORMA_INVOICE', L('Proforma Invoice', 'প্রোফর্মা চালান')],
              ['CREDIT_NOTE', L('Credit Note (Mushak 6.7)', 'ক্রেডিট নোট (মূসক ৬.৭)')],
            ] as const
          ).map(([typeKey, label]) => {
            const active = activeDocType === typeKey;
            return (
              <button
                key={typeKey}
                type="button"
                onClick={() => setActiveDocType(typeKey)}
                data-active={active}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-bold transition-all ${
                  active
                    ? 'bg-ql-brand text-ql-brand-ink shadow-xs'
                    : 'text-ql-ink-soft hover:bg-ql-surface hover:text-ql-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 1-Click Sales Tax Scenario Pills */}
      {!isCredit ? (
        <div className="ql-card mt-4 p-3.5 sm:p-4" data-testid="sales-scenario-picker">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ql-accent">
                {L('1-Click Bangladesh Sales VAT Scenario', 'এক ক্লিকে বিক্রয় ভ্যাট ধরন')}
              </p>
              <p className="mt-0.5 text-[12.5px] text-ql-ink-soft">
                {L(
                  'Choose how this sale is taxed to apply the right VAT rate and preview corporate buyer VDS/AIT deductions — lines stay manually editable.',
                  'এই বিক্রয়ের কর ধরন নির্বাচন করলে সঠিক ভ্যাট হার ও কর্পোরেট ক্রেতার ভিডিএস/এআইটি প্রিভিউ দেখাবে—প্রতিটি লাইন পরে সম্পাদনাযোগ্য থাকবে।',
                )}
              </p>
            </div>
            {selectedScenario ? (
              <button
                type="button"
                className="ql-btn ql-btn-ghost min-h-10 px-3 text-[12px]"
                onClick={() => {
                  setSelectedScenarioId(null);
                  setWithholdingPreviewForced(false);
                }}
              >
                {L('Clear guide', 'নির্দেশিকা লুকান')}
              </button>
            ) : null}
          </div>

          <div
            className="mt-3 flex flex-wrap gap-2"
            role="group"
            aria-label={L('Sales VAT scenarios', 'বিক্রয় ভ্যাট ধরন')}
          >
            {SALES_TAX_SCENARIOS.map((scenario) => {
              const active = selectedScenarioId === scenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  aria-pressed={active}
                  data-active={active ? 'true' : undefined}
                  onClick={() => applySalesScenario(scenario)}
                  className="ql-scenario-chip text-left"
                >
                  <span className="font-semibold">{L(scenario.labelEn, scenario.labelBn)}</span>
                  <span className="ml-1.5 text-[12px] opacity-80">
                    · {L(scenario.badgeEn, scenario.badgeBn)}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedScenarioId === 'truncated_reduced' ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-medium text-ql-ink-soft">
                {L('Reduced VAT rate:', 'হ্রাসকৃত ভ্যাট হার:')}
              </span>
              <div className="ql-pill-switch" role="tablist" aria-label={L('Reduced VAT rate', 'হ্রাসকৃত ভ্যাট হার')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reducedRate === 'PROCUREMENT_7_5'}
                  data-active={reducedRate === 'PROCUREMENT_7_5' ? 'true' : undefined}
                  className="ql-pill-option"
                  onClick={() => {
                    setReducedRate('PROCUREMENT_7_5');
                    setLines((current) => current.map((line) => ({ ...line, taxCategory: 'PROCUREMENT_7_5' })));
                  }}
                >
                  {L('7.5% Procurement / Service', '৭.৫% প্রকিউরমেন্ট / সেবা')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reducedRate === 'TRADING_5'}
                  data-active={reducedRate === 'TRADING_5' ? 'true' : undefined}
                  className="ql-pill-option"
                  onClick={() => {
                    setReducedRate('TRADING_5');
                    setLines((current) => current.map((line) => ({ ...line, taxCategory: 'TRADING_5' })));
                  }}
                >
                  {L('5% Commercial Trading', '৫% কমার্শিয়াল ট্রেডিং')}
                </button>
              </div>
            </div>
          ) : null}

          {selectedScenario ? (
            <div className="mt-3 rounded-xl border border-ql-border bg-ql-surface-muted px-3 py-2.5 text-[12.5px] leading-relaxed text-ql-ink-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ql-ink">
                  {L(selectedScenario.labelEn, selectedScenario.labelBn)}
                </span>
                <span className="ql-badge ql-badge-neutral text-[12px]">
                  {L(selectedScenario.statutoryRefEn, selectedScenario.statutoryRefBn)}
                </span>
              </div>
              <p className="mt-1">{getSalesScenarioNote(selectedScenario, experienceMode, locale)}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {isTaxPolicyError ? (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-ql-warning/40 bg-ql-warning-soft p-4 text-[13px] text-ql-ink"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 shrink-0 text-ql-warning" size={18} />
              <div>
                <p className="font-semibold text-ql-ink">
                  {L(
                    'The Bangladesh statutory tax baseline (bd-2026-v1) is required before posting sales invoices.',
                    'বিক্রয় চালান পোস্ট করার আগে বাংলাদেশ সংবিধিবদ্ধ কর বেসলাইন (bd-2026-v1) অনুমোদন আবশ্যক।',
                  )}
                </p>
                {error && !error.includes('SALES_TAX_POLICY_NOT_APPROVED') ? (
                  <p className="mt-1 text-[12px] text-ql-ink-soft">{error}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void adoptTaxBaseline()}
              disabled={adoptingTax || loading}
              className="ql-btn ql-btn-primary shrink-0 text-[13px]"
            >
              <ShieldCheck size={15} />
              {adoptingTax
                ? L('Adopting…', 'অনুমোদন হচ্ছে…')
                : L('Adopt & Approve Tax Baseline (bd-2026-v1)', 'কর বেসলাইন (bd-2026-v1) গ্রহণ ও অনুমোদন করুন')}
            </button>
          </div>
        </div>
      ) : error ? (
        <div className="mt-4"><ErrorBanner message={error} /></div>
      ) : null}
      {notice ? <div className="mt-4"><Notice message={notice} tone="info" /></div> : null}
      <div className="mt-4">
        <ValidationSummary
          errors={summaryErrors}
          title={L('Fix the following before saving', 'সংরক্ষণের আগে নিচের বিষয়গুলো ঠিক করুন')}
        />
      </div>

      {/* 2-Column Split-Pane Workbench */}
      <div className="ql-workbench-split mt-5">
        {/* Left Pane: Form & Line Items Grid */}
        <div className="min-w-0 space-y-5">
          <div className="ql-sheet-meta sm:grid-cols-2 xl:grid-cols-4">
            {isCredit ? (
              <div className="ql-sheet-meta-cell xl:col-span-2">
                <label htmlFor="invoice-original" className="ql-sheet-meta-label">
                  {L('Original posted invoice', 'মূল পোস্টকৃত চালান')} *
                </label>
                <select
                  id="invoice-original"
                  value={originalDocumentId}
                  onChange={(event) => void loadOriginal(event.target.value)}
                  disabled={Boolean(initialDocument) || loadingOriginal}
                  aria-invalid={showErrors && fieldErrors.has('original') || undefined}
                  aria-describedby={showErrors && fieldErrors.has('original') ? 'invoice-original-error' : undefined}
                >
                  <option value="">{L('Choose an invoice', 'চালান নির্বাচন করুন')}</option>
                  {initialDocument?.originalDocumentId ? (
                    <option value={initialDocument.originalDocumentId}>
                      {initialDocument.originalDocumentNo ?? initialDocument.originalDocumentId}
                    </option>
                  ) : null}
                  {originalInvoices.map((entry) => (
                    <option key={entry.id} value={entry.id}>{entry.label}</option>
                  ))}
                </select>
                {showErrors && fieldErrors.has('original') ? (
                  <span id="invoice-original-error" className="ql-field-error">{fieldErrors.get('original')}</span>
                ) : null}
              </div>
            ) : null}
            <div className="ql-sheet-meta-cell xl:col-span-2">
              <label htmlFor="invoice-party" className="ql-sheet-meta-label">
                {L('Customer', 'গ্রাহক')} *
              </label>
              <EntityCombobox
                id="invoice-party"
                compact
                options={customerComboboxOptions}
                value={partyId}
                onChange={onCustomerChange}
                disabled={isCredit}
                placeholder={L('Search customer by BIN / code / name…', 'বিআইএন / কোড / নাম দিয়ে গ্রাহক খুঁজুন…')}
                ariaLabel={L('Customer', 'গ্রাহক')}
              />
              {selectedCustomer ? (
                <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="ql-badge ql-badge-neutral ql-num">
                    BIN: {selectedCustomer.bin ?? L('Unregistered', 'অনিবন্ধিত')}
                  </span>
                  {selectedCustomer.tin ? (
                    <span className="ql-badge ql-badge-neutral ql-num">
                      e-TIN: {selectedCustomer.tin}
                    </span>
                  ) : null}
                  <span className="ql-badge ql-badge-brand ql-num">
                    {L('Credit Limit:', 'ক্রেডিট সীমা:')}{' '}
                    {toBigIntSafe(selectedCustomer.creditLimitPoisha) > 0n
                      ? formatPoishaBdt(selectedCustomer.creditLimitPoisha, locale)
                      : L('Open', 'উন্মুক্ত')}
                  </span>
                </div>
              ) : null}
              {showErrors && fieldErrors.has('party') ? (
                <span id="invoice-party-error" className="ql-field-error">{fieldErrors.get('party')}</span>
              ) : null}
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="invoice-branch" className="ql-sheet-meta-label">
                {L('Branch', 'শাখা')}
              </label>
              <select id="invoice-branch" value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                <option value="">{L('No branch', 'শাখা নেই')}</option>
                {refs.branches.filter((branch) => branch.status === 'ACTIVE').map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.code} · {branch.nameEn}</option>
                ))}
              </select>
            </div>
            <div className="ql-sheet-meta-cell">
              <label htmlFor="invoice-doc-date" className="ql-sheet-meta-label">
                {L('Document date', 'ডকুমেন্ট তারিখ')} *
              </label>
              <input
                id="invoice-doc-date"
                type="date"
                className="ql-num"
                value={docDate}
                onChange={(event) => {
                  const nextDocDate = event.target.value;
                  setDocDate(nextDocDate);
                  if (!isCredit && nextDocDate) {
                    setDueDate(computeDueDateFromTerms(nextDocDate, Number(paymentTermsDays) || 0));
                  }
                }}
              />
            </div>
            {!isCredit ? (
              <>
                <div className="ql-sheet-meta-cell">
                  <label htmlFor="invoice-due-date" className="ql-sheet-meta-label">
                    {L('Due date', 'পরিশোধের তারিখ')}
                  </label>
                  <input id="invoice-due-date" type="date" className="ql-num" value={dueDate} min={docDate} onChange={(event) => setDueDate(event.target.value)} />
                </div>
                <div className="ql-sheet-meta-cell">
                  <label htmlFor="invoice-terms" className="ql-sheet-meta-label">
                    {L('Payment terms (days)', 'পরিশোধের শর্ত (দিন)')}
                  </label>
                  <input
                    id="invoice-terms"
                    type="number"
                    min={0}
                    max={3650}
                    className="ql-num"
                    value={paymentTermsDays}
                    onChange={(event) => {
                      const days = Math.max(0, Math.min(3650, Number(event.target.value) || 0));
                      setPaymentTermsDays(String(days));
                      setDueDate(addDaysIso(docDate, days));
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="ql-sheet-meta-cell xl:col-span-2">
                <label htmlFor="invoice-credit-reason" className="ql-sheet-meta-label">
                  {L('Credit reason', 'ক্রেডিটের কারণ')} *
                </label>
                <input
                  id="invoice-credit-reason"
                  value={creditReason}
                  onChange={(event) => setCreditReason(event.target.value)}
                  maxLength={500}
                  placeholder={L('Damaged goods, price adjustment, return…', 'নষ্ট পণ্য, মূল্য সমন্বয়, ফেরত…')}
                  aria-invalid={showErrors && fieldErrors.has('creditReason') || undefined}
                  aria-describedby={showErrors && fieldErrors.has('creditReason') ? 'invoice-credit-reason-error' : undefined}
                />
                {showErrors && fieldErrors.has('creditReason') ? (
                  <span id="invoice-credit-reason-error" className="ql-field-error">{fieldErrors.get('creditReason')}</span>
                ) : null}
              </div>
            )}
            <div className="ql-sheet-meta-cell xl:col-span-2">
              <label htmlFor="invoice-narration" className="ql-sheet-meta-label">
                {L('Narration', 'বিবরণ')} *
              </label>
              <input
                id="invoice-narration"
                value={narrationEn}
                onChange={(event) => setNarrationEn(event.target.value)}
                maxLength={500}
                placeholder={L('Description of supply or note…', 'সরবরাহের বিবরণ…')}
                aria-invalid={showErrors && fieldErrors.has('narration') || undefined}
                aria-describedby={showErrors && fieldErrors.has('narration') ? 'invoice-narration-error' : undefined}
              />
              {showErrors && fieldErrors.has('narration') ? (
                <span id="invoice-narration-error" className="ql-field-error">{fieldErrors.get('narration')}</span>
              ) : null}
            </div>
            <div className="ql-sheet-meta-cell xl:col-span-2">
              <label htmlFor="invoice-ref" className="ql-sheet-meta-label">
                {L('Attachment / evidence reference', 'সংযুক্তি / প্রমাণের রেফারেন্স')}
              </label>
              <input
                id="invoice-ref"
                value={attachmentReference}
                onChange={(event) => setAttachmentReference(event.target.value)}
                maxLength={500}
                placeholder={L('Delivery note, return slip or file reference', 'ডেলিভারি নোট, ফেরত স্লিপ বা ফাইলের রেফারেন্স')}
              />
            </div>
          </div>

          {/* Credit Limit Override Guard */}
          {liveCalculation.isCreditLimitExceeded ? (
            <div className="rounded-xl border border-ql-danger/35 bg-ql-danger-soft p-3.5 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-bold text-ql-danger">
                  <input
                    type="checkbox"
                    checked={creditLimitOverride}
                    onChange={(ev) => setCreditLimitOverride(ev.target.checked)}
                  />
                  {L(
                    'Authorize Credit Limit Override for this customer',
                    'এই গ্রাহকের জন্য ক্রেডিট সীমা ওভাররাইড অনুমোদন করুন',
                  )}
                </label>
                <span className="ql-badge ql-badge-danger ql-num">
                  {L('Excess:', 'অতিরিক্ত:')}{' '}
                  {formatPoishaBdt(
                    liveCalculation.projectedExposurePoisha - liveCalculation.creditLimitPoisha,
                    locale,
                  )}
                </span>
              </div>
              {creditLimitOverride ? (
                <label className="mt-2.5 block text-[12px] font-semibold text-ql-ink-soft">
                  {L('Controller Override Reason (Audited)', 'কন্ট্রোলার ওভাররাইডের কারণ (নিরীক্ষিত)')}
                  <input
                    value={creditLimitOverrideReason}
                    onChange={(ev) => setCreditLimitOverrideReason(ev.target.value)}
                    placeholder={L(
                      'e.g. Backed by irrevocable LC / MD executive approval',
                      'যেমন: এলসি বা ব্যবস্থাপনা পরিচালকের বিশেষ অনুমোদন',
                    )}
                    className={`${SALES_INPUT} mt-1`}
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          <SpreadsheetGrid
            locale={locale}
            containerRef={sheetNav.containerRef}
            title={L('Sales Line Sheet', 'বিক্রয় লাইন শিট')}
            onAddRow={!isCredit ? addLine : undefined}
            addRowLabel={L('Add Line', 'নতুন সারি')}
            onAddMultipleRows={!isCredit ? addMultipleLines : undefined}
            pasteHint={
              !isCredit
                ? L(
                    'Paste from Excel: Item/Description | Qty | Unit | Price | Discount | Tax · Alt+D fills down · Enter adds row',
                    'এক্সেল পেস্ট: পণ্য/বিবরণ | পরিমাণ | একক | মূল্য | ছাড় | কর · Alt+D নিচে কপি · Enter নতুন সারি',
                  )
                : L('Enter returned quantities per original invoice line.', 'মূল চালান অনুযায়ী ফেরত পরিমাণ লিখুন।')
            }
          >
            <table className="ql-sheet w-full min-w-[1100px] text-[13px]">
              <caption className="sr-only">{L('Sales document lines', 'বিক্রয় ডকুমেন্ট লাইন')}</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-9 text-center">#</th>
                  {!isCredit ? <th scope="col" className="w-48 text-left">{L('Item / SKU', 'আইটেম')}</th> : null}
                  <th scope="col" className="min-w-[200px] text-left">{L('Description', 'বিবরণ')}</th>
                  <th scope="col" className="w-24 text-right">{L('Qty', 'পরিমাণ')}</th>
                  <th scope="col" className="w-20 text-left">{L('Unit', 'একক')}</th>
                  <th scope="col" className="w-28 text-right">{L('Unit Price', 'একক মূল্য')}</th>
                  <th scope="col" className="w-24 text-right">{L('Discount', 'ছাড়')}</th>
                  <th scope="col" className="w-36 text-left">{L('VAT Class', 'ভ্যাট শ্রেণি')}</th>
                  <th scope="col" className="w-48 text-left">{L('Revenue GL', 'রাজস্ব খাতা')}</th>
                  <th scope="col" className="w-36 text-left">{L('Warehouse', 'গুদাম')}</th>
                  <th scope="col" className="w-28 text-right">{L('Net Total', 'নিট মোট')}</th>
                  <th scope="col" className="w-10 text-center" />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const item = refs.items.find((entry) => entry.id === line.itemId);
                  const lineNet = Math.max(
                    0,
                    (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) - (Number(line.discount) || 0),
                  );
                  const suggestion =
                    !isCredit && line.descriptionEn.trim().length >= 3
                      ? suggestCodingFromDescription(line.descriptionEn, revenueAccounts, 'SALES')
                      : null;
                  const showSuggestionChip =
                    Boolean(suggestion) &&
                    ((suggestion!.accountId && suggestion!.accountId !== line.revenueAccountId) ||
                      (suggestion!.taxCategory && suggestion!.taxCategory !== line.taxCategory));

                  return (
                    <tr key={line.key}>
                      <td className="ql-sheet-rownum">{index + 1}</td>
                      {!isCredit ? (
                        <td>
                          <EntityCombobox
                            id={`invoice-line-item-${index}`}
                            compact
                            options={itemComboboxOptions}
                            value={line.itemId}
                            onChange={(nextItemId) => chooseItem(index, nextItemId)}
                            allowClear
                            placeholder={L('SKU / Item…', 'SKU / পণ্য…')}
                            ariaLabel={L('Item', 'আইটেম')}
                            data-sheet-row={index}
                            data-sheet-col="item"
                            onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'item', e)}
                          />
                        </td>
                      ) : null}
                      <td>
                        {isCredit ? (
                          <div className="ql-sheet-cell-pad">
                            <p className="font-semibold text-ql-ink">{line.descriptionEn}</p>
                            <p className="text-[12px] text-ql-ink-muted">{line.originalLabel}</p>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 pr-1">
                            <input
                              value={line.descriptionEn}
                              onChange={(event) => {
                                const val = event.target.value;
                                const coding = suggestCodingFromDescription(val, revenueAccounts, 'SALES');
                                updateLine(index, {
                                  descriptionEn: val,
                                  ...(!line.revenueAccountId && coding?.accountId
                                    ? { revenueAccountId: coding.accountId }
                                    : {}),
                                });
                              }}
                              data-sheet-row={index}
                              data-sheet-col="desc"
                              onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'desc', e)}
                              onPaste={(e) => sheetNav.handleCellPaste(index, 'desc', e)}
                              className="ql-sheet-input"
                              placeholder={L('Item / service description', 'পণ্য / সেবার বিবরণ')}
                              maxLength={500}
                            />
                            {showSuggestionChip && suggestion ? (
                              <SheetAutoChip
                                label={suggestion.accountCode ?? suggestion.taxCategory ?? 'Auto'}
                                title={L('Apply suggested Revenue GL & VAT class', 'প্রস্তাবিত রাজস্ব খাতা ও ভ্যাট শ্রেণি প্রয়োগ করুন')}
                                onApply={() =>
                                  updateLine(index, {
                                    ...(suggestion.accountId ? { revenueAccountId: suggestion.accountId } : {}),
                                    ...(suggestion.taxCategory ? { taxCategory: suggestion.taxCategory } : {}),
                                  })
                                }
                              />
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td>
                        <input
                          value={line.quantity}
                          onChange={(event) => updateLine(index, { quantity: normalizeNumericPaste(event.target.value) })}
                          inputMode="decimal"
                          data-sheet-row={index}
                          data-sheet-col="qty"
                          onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'qty', e)}
                          onPaste={(e) => sheetNav.handleCellPaste(index, 'qty', e)}
                          className="ql-sheet-input ql-num text-right"
                          aria-label={L('Quantity', 'পরিমাণ')}
                        />
                      </td>
                      <td>
                        {isCredit ? (
                          <span className="ql-sheet-cell-pad block text-[13px] text-ql-ink-soft">{line.unit}</span>
                        ) : (
                          <input
                            value={line.unit}
                            onChange={(event) => updateLine(index, { unit: event.target.value })}
                            maxLength={20}
                            data-sheet-row={index}
                            data-sheet-col="unit"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unit', e)}
                            className="ql-sheet-input"
                            aria-label={L('Unit', 'একক')}
                          />
                        )}
                      </td>
                      <td>
                        {isCredit ? (
                          <span className="ql-sheet-cell-pad ql-num block text-right text-[13px] text-ql-ink-soft">{line.unitPrice}</span>
                        ) : (
                          <input
                            value={line.unitPrice}
                            onChange={(event) => updateLine(index, { unitPrice: normalizeNumericPaste(event.target.value) })}
                            inputMode="decimal"
                            data-sheet-row={index}
                            data-sheet-col="unitPrice"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unitPrice', e)}
                            onPaste={(e) => sheetNav.handleCellPaste(index, 'unitPrice', e)}
                            className="ql-sheet-input ql-num text-right"
                            aria-label={L('Unit price', 'একক মূল্য')}
                          />
                        )}
                      </td>
                      <td>
                        {isCredit ? (
                          <span className="ql-sheet-cell-pad block text-right text-[13px] text-ql-ink-muted">—</span>
                        ) : (
                          <input
                            value={line.discount}
                            onChange={(event) => updateLine(index, { discount: normalizeNumericPaste(event.target.value) })}
                            inputMode="decimal"
                            data-sheet-row={index}
                            data-sheet-col="discount"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'discount', e)}
                            onPaste={(e) => sheetNav.handleCellPaste(index, 'discount', e)}
                            className="ql-sheet-input ql-num text-right"
                            aria-label={L('Discount', 'ছাড়')}
                          />
                        )}
                      </td>
                      <td>
                        {isCredit ? (
                          <span className="ql-sheet-cell-pad block text-[13px] text-ql-ink-soft">
                            {humanizeEnumLabel(line.taxCategory, locale)}
                          </span>
                        ) : (
                          <select
                            value={line.taxCategory}
                            onChange={(event) => updateLine(index, { taxCategory: event.target.value })}
                            data-sheet-row={index}
                            data-sheet-col="tax"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'tax', e)}
                            className="ql-sheet-select"
                            aria-label={L('Tax category', 'কর শ্রেণি')}
                          >
                            {['STANDARD_15', 'TRADING_5', 'PROCUREMENT_7_5', 'EXPORT_ZERO', 'EXEMPT', 'OUT_OF_SCOPE'].map((category) => (
                              <option key={category} value={category}>{humanizeEnumLabel(category, locale)}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        {isCredit ? (
                          <span className="ql-sheet-cell-pad block text-[13px] text-ql-ink-soft">
                            {line.revenueAccountId ? revenueAccounts.find((account) => account.id === line.revenueAccountId)?.nameEn ?? 'Original account' : 'Original account'}
                          </span>
                        ) : (
                          <AccountCombobox
                            compact
                            accounts={revenueAccounts}
                            value={line.revenueAccountId}
                            onChange={(nextId) => updateLine(index, { revenueAccountId: nextId })}
                            placeholder={L('Revenue account…', 'রাজস্ব খাতা…')}
                            ariaLabel={L('Revenue account', 'রাজস্ব হিসাব')}
                            data-sheet-row={index}
                            data-sheet-col="revenue"
                            onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'revenue', e)}
                          />
                        )}
                      </td>
                      <td>
                        {item?.isStockItem && !isCredit ? (
                          <select
                            value={line.warehouseId}
                            onChange={(event) => updateLine(index, { warehouseId: event.target.value })}
                            data-sheet-row={index}
                            data-sheet-col="warehouse"
                            onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'warehouse', e)}
                            className="ql-sheet-select"
                            aria-label={L('Warehouse', 'গুদাম')}
                          >
                            <option value="">{L('Choose warehouse', 'গুদাম নির্বাচন করুন')}</option>
                            {refs.warehouses.filter((warehouse) => warehouse.status === 'ACTIVE').map((warehouse) => (
                              <option key={warehouse.id} value={warehouse.id}>{warehouse.code} · {warehouse.nameEn}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="ql-sheet-cell-pad block text-[12px] text-ql-ink-muted">
                            {isCredit ? line.originalLabel ?? '—' : L('No stock', 'স্টক নেই')}
                          </span>
                        )}
                      </td>
                      <td className="ql-sheet-cell-pad ql-num text-right font-semibold text-ql-ink">
                        {lineNet.toFixed(2)}
                      </td>
                      <td className="text-center">
                        <SheetRemoveButton
                          onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}
                          disabled={lines.length <= 1 || isCredit}
                          label={L('Remove line', 'লাইন সরান')}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SpreadsheetGrid>

          {showErrors && fieldErrors.has('lines') ? (
            <p role="alert" className="ql-field-error mt-3">
              {fieldErrors.get('lines')}
            </p>
          ) : null}

          {/* Expected Collection & Withholding Preview for Corporate / Government Buyers */}
          {showWithholdingPreview ? (
            <div className="ql-card mt-4 p-4" data-testid="sales-collection-preview">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-3">
                <div>
                  <p className="text-[12.5px] font-bold tracking-tight text-ql-ink">
                    {L(
                      'Expected Collection & Buyer Withholding Preview',
                      'সম্ভাব্য আদায় ও ক্রেতার উৎসে কর কর্তন প্রিভিউ',
                    )}
                  </p>
                  <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                    {customerIsWithholding
                      ? L(
                          `${selectedCustomer?.nameEn ?? 'This customer'} is marked as a withholding / government buyer in Masters.`,
                          `${selectedCustomer?.nameBn ?? selectedCustomer?.nameEn ?? 'এই গ্রাহক'} মাস্টার্সে উৎসে কর্তনকারী / সরকারি ক্রেতা হিসেবে চিহ্নিত।`,
                        )
                      : L(
                          'Previewing client-side VDS (Mushak 6.6) & AIT deductions expected at customer collection.',
                          'রিসিট আদায়ের সময় কর্পোরেট ক্রেতার সম্ভাব্য ভিডিএস (মূসক ৬.৬) ও এআইটি কর্তন প্রিভিউ।',
                        )}
                  </p>
                </div>
                <div className="ql-pill-switch" role="tablist" aria-label={L('Buyer AIT basis', 'ক্রেতার এআইটি ধরন')}>
                  {(
                    [
                      ['NONE', L('VDS Only (No AIT)', 'শুধু ভিডিএস')],
                      ['GOODS_S89', L('3% Goods AIT (s.89)', '৩% পণ্য এআইটি')],
                      ['SERVICES_S90', L('10% Service AIT (s.90)', '১০% সেবা এআইটি')],
                    ] as const
                  ).map(([natureKey, label]) => {
                    const active = aitPreviewNature === natureKey;
                    return (
                      <button
                        key={natureKey}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-active={active ? 'true' : undefined}
                        className="ql-pill-option"
                        onClick={() => setAitPreviewNature(natureKey)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3.5 grid gap-3 sm:grid-cols-4 text-[12.5px]">
                <div className="rounded-xl border border-ql-border bg-ql-surface-muted p-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-ql-ink-muted">
                    {L('Gross Invoice Total', 'মোট চালান মূল্য')}
                  </p>
                  <p className="ql-num mt-1 text-[16px] font-bold text-ql-ink">
                    ৳{collectionPreview.grossInvoice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>

                <div className="rounded-xl border border-ql-warning/35 bg-ql-warning-soft p-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-ql-warning">
                    {L('Buyer VDS (Mushak 6.6)', 'ক্রেতার ভিডিএস (মূসক ৬.৬)')}
                  </p>
                  <p className="ql-num mt-1 text-[16px] font-bold text-ql-warning">
                    −৳{collectionPreview.vdsDeducted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>

                <div className="rounded-xl border border-ql-info/35 bg-ql-info-soft p-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-ql-info">
                    {L(
                      `Buyer AIT (${collectionPreview.aitRatePercent}%)`,
                      `ক্রেতার এআইটি (${collectionPreview.aitRatePercent}%)`,
                    )}
                  </p>
                  <p className="ql-num mt-1 text-[16px] font-bold text-ql-info">
                    −৳{collectionPreview.aitDeducted.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>

                <div className="rounded-xl border border-ql-success/35 bg-ql-success-soft p-3">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-ql-success">
                    {L('Expected Cash to Bank', 'ব্যাংকে সম্ভাব্য নগদ আদায়')}
                  </p>
                  <p className="ql-num mt-1 text-[17px] font-bold text-ql-success">
                    ৳{collectionPreview.expectedNetCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <p className="mt-2.5 text-[12px] text-ql-ink-soft">
                {experienceMode === 'cfo'
                  ? L(
                      'Note: Buyer-deducted AIT sits as advance tax credit and under ITA 2023 s.163 often sets your minimum corporate income tax liability for those receipts.',
                      'নোট: ক্রেতার কর্তনকৃত এআইটি অগ্রিম কর হিসেবে জমা থাকে এবং আয়কর আইন ২০২৩ ধারা ১৬৩ অনুযায়ী প্রায়ই ন্যূনতম কর ভিত্তি নির্ধারণ করে।',
                    )
                  : L(
                      'Collect the buyer’s Mushak 6.6 certificate and A-Challan / TDS certificate when recording the receipt in Receipts & Advances.',
                      'রিসিট ও অগ্রিম ট্যাবে টাকা আদায় এন্ট্রির সময় ক্রেতার কাছ থেকে মূসক ৬.৬ সনদ ও এ-চালান/টিডিএস প্রমাণ সংগ্রহ করুন।',
                    )}
              </p>
            </div>
          ) : null}

          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-ql-border bg-ql-surface py-3">
            {!isCredit ? (
              <button type="button" onClick={addLine} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                <Plus size={15} /> {L('Add line', 'লাইন যোগ')}
              </button>
            ) : <span />}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={onCancel} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
                {L('Cancel', 'বাতিল')}
              </button>
              <button type="button" onClick={() => void save()} disabled={loading || loadingOriginal} className="ql-btn ql-btn-primary min-h-11 text-[13px]">
                <Save size={15} /> {loading ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save draft and review', 'খসড়া সংরক্ষণ ও পর্যালোচনা')}
              </button>
            </div>
          </div>
          <p className="text-[12px] leading-relaxed text-ql-ink-muted">
            {L(
              'Drafts autosave once required fields are filled in. Review the full VAT and ledger breakdown before posting.',
              'আবশ্যক ঘর পূরণ হলেই খসড়া স্বয়ংক্রিয়ভাবে সংরক্ষিত হয়। পোস্ট করার আগে সম্পূর্ণ ভ্যাট ও লেজার বিভাজন পর্যালোচনা করুন।',
            )}
          </p>
        </div>

        {/* Right Sticky Inspector Rail */}
        <aside className="ql-workbench-rail" aria-label={L('Live financial inspector', 'লাইভ আর্থিক পরিদর্শক')}>
          <CreditLimitBar
            currentExposurePoisha={customerExposurePoisha}
            documentPoisha={isCredit ? 0n : liveCalculation.grossPoisha}
            creditLimitPoisha={liveCalculation.creditLimitPoisha}
            partyName={selectedCustomer?.nameEn}
            locale={locale}
          />

          <TaxWaterfallBar
            netPoisha={liveCalculation.netPoisha}
            sdPoisha={liveCalculation.sdPoisha}
            vatPoisha={liveCalculation.vatPoisha}
            locale={locale}
          />

          <BalanceBeamSvg
            debitPoisha={liveCalculation.grossPoisha}
            creditPoisha={liveCalculation.netPoisha + liveCalculation.sdPoisha + liveCalculation.vatPoisha}
            locale={locale}
          />

          <div className="ql-surface-elevated p-3.5 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-[0.08em] text-ql-ink-muted">
                <BookOpen size={13} className="text-ql-brand" />
                {L('Live GL Posting Preview', 'লাইভ জিএল পোস্টিং প্রিভিউ')}
              </span>
              <span className="ql-badge ql-badge-neutral text-[12px]">
                {activeDocType === 'CREDIT_NOTE'
                  ? 'Mushak 6.7'
                  : activeDocType === 'SALES_QUOTATION' || activeDocType === 'PROFORMA_INVOICE'
                    ? L('Non-posting Quote', 'কোটেশন')
                    : 'Mushak 6.3'}
              </span>
            </div>

            <div className="mt-2.5 space-y-1.5 border-t border-ql-border pt-2.5 text-[12px]">
              {isCredit ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-ql-ink">Dr 4100 Sales Return</span>
                    <span className="ql-num font-bold text-ql-ink">
                      {formatPoishaBdt(liveCalculation.netPoisha, locale)}
                    </span>
                  </div>
                  {liveCalculation.vatPoisha > 0n ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-ql-ink">Dr 2140 Output VAT Adj.</span>
                      <span className="ql-num font-bold text-ql-ink">
                        {formatPoishaBdt(liveCalculation.vatPoisha, locale)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 pl-3 text-ql-ink-muted">
                    <span className="font-mono">Cr 1210 Accounts Receivable</span>
                    <span className="ql-num font-bold text-ql-ink">
                      {formatPoishaBdt(liveCalculation.grossPoisha, locale)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-ql-ink">Dr 1210 Accounts Receivable</span>
                    <span className="ql-num font-bold text-ql-ink">
                      {formatPoishaBdt(liveCalculation.grossPoisha, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-3 text-ql-ink-muted">
                    <span className="font-mono">Cr 4100 Sales Revenue</span>
                    <span className="ql-num font-bold text-ql-ink">
                      {formatPoishaBdt(liveCalculation.netPoisha, locale)}
                    </span>
                  </div>
                  {liveCalculation.vatPoisha > 0n ? (
                    <div className="flex items-center justify-between gap-2 pl-3 text-ql-ink-muted">
                      <span className="font-mono">Cr 2140 Output VAT Payable</span>
                      <span className="ql-num font-bold text-ql-ink">
                        {formatPoishaBdt(liveCalculation.vatPoisha, locale)}
                      </span>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            <p className="mt-2.5 border-t border-ql-border pt-2 text-[12px] italic text-ql-ink-muted">
              {poishaToWords(liveCalculation.grossPoisha, locale)}
            </p>
          </div>
        </aside>
      </div>
      {unsavedGuardDialog}
    </section>
  );
}

