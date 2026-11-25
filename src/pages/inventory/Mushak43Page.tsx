import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Factory,
  FileText,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { applyRateBps, bdtToPoisha, formatPoisha, normalizeDigits, safeParseBigInt } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import { inventoryApi, type Mushak43Declaration, type ProductionBatch } from '../../inventory/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { Mushak43PrintModal } from './Mushak43PrintModal';
import type { InventoryRefs } from './inventoryUi';

function safeBdtToPoisha(value: string | number | bigint, fallback = 0n): bigint {
  try {
    const parsed = bdtToPoisha(value);
    return parsed >= 0n ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function parseBdtToPoishaStrict(value: string, label: string): bigint {
  try {
    const parsed = bdtToPoisha(value);
    if (parsed < 0n) {
      throw new Error(`Negative amount is not allowed for ${label}.`);
    }
    return parsed;
  } catch {
    throw new Error(`Invalid BDT amount for ${label}: ${value}`);
  }
}

function parseQtyScaled4(value: string): bigint {
  const s = normalizeDigits(String(value ?? '')).replace(/,/g, '').trim();
  if (!s) return 0n;
  if (!/^\d*(\.\d*)?$/.test(s) || s === '.') return 0n;
  const [wholeRaw = '0', fracRaw = ''] = s.split('.');
  const whole = wholeRaw === '' ? 0n : BigInt(wholeRaw);
  const frac = BigInt((fracRaw + '0000').slice(0, 4));
  return whole * 10000n + frac;
}

function formatScaled4(scaled: bigint): string {
  const whole = scaled / 10000n;
  const frac = scaled % 10000n;
  return `${whole}.${frac.toString().padStart(4, '0')}`;
}

function safePercentToBps(value: string): number {
  try {
    const bps = Number(bdtToPoisha(value || '0'));
    return Number.isFinite(bps) ? Math.max(0, Math.min(10000, bps)) : 0;
  } catch {
    return 0;
  }
}

function formatBdtPlain(poisha: bigint, locale: 'en-BD' | 'bn-BD'): string {
  return formatPoisha(poisha, { locale, showSymbol: false });
}

interface Mushak43PageProps {
  companyId: string;
  refs: InventoryRefs;
  canDispatch?: boolean;
  canOverride?: boolean;
  refreshKey?: number;
  onChanged?: () => void;
}

interface NewIngredientState {
  rawItemId: string;
  netQuantity: string;
  wastageBps: number;
  unit: string;
  ratePerUnitBdt: string;
  rebatableInputVat: boolean;
}

const MUSHAK_STATUS_BN: Record<string, string> = {
  DRAFT: 'খসড়া',
  SUBMITTED_TO_NBR: 'এনবিআর-এ দাখিল',
  APPROVED: 'অনুমোদিত',
  SUPERSEDED: 'প্রতিস্থাপিত',
  COMPLETED: 'সম্পন্ন',
  CANCELLED: 'বাতিল',
};

function formatMushakStatus(status: string, locale: 'en-BD' | 'bn-BD'): string {
  if (locale === 'bn-BD' && MUSHAK_STATUS_BN[status]) {
    return MUSHAK_STATUS_BN[status];
  }
  if (status === 'SUBMITTED_TO_NBR') {
    return 'Submitted to NBR';
  }
  return humanizeEnumLabel(status, locale);
}

export function Mushak43Page({
  companyId,
  refs,
  canDispatch = true,
  canOverride = false,
  refreshKey = 0,
  onChanged,
}: Mushak43PageProps) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const [activeSubTab, setActiveSubTab] = useState<'DECLARATIONS' | 'BATCHES'>('DECLARATIONS');
  const [declarations, setDeclarations] = useState<Mushak43Declaration[]>([]);
  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [driftWarning, setDriftWarning] = useState<string | null>(null);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [selectedDeclarationForPrint, setSelectedDeclarationForPrint] = useState<Mushak43Declaration | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // New Declaration Form State
  const [selectedFinishedItemId, setSelectedFinishedItemId] = useState('');
  const [outputQuantity, setOutputQuantity] = useState('1.0000');
  const [outputUnit, setOutputUnit] = useState('Pcs');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [effectiveTo, setEffectiveTo] = useState('');
  const [nbrDivisionOffice, setNbrDivisionOffice] = useState('');
  const [directLaborBdt, setDirectLaborBdt] = useState('0.00');
  const [overheadBdt, setOverheadBdt] = useState('0.00');
  const [packagingBdt, setPackagingBdt] = useState('0.00');
  const [profitMarginBps, setProfitMarginBps] = useState(1500); // 15%
  const [customRetailPriceBdt] = useState('');
  const [ingredients, setIngredients] = useState<NewIngredientState[]>([]);

  // Production Batch Form State
  const [batchDeclarationId, setBatchDeclarationId] = useState('');
  const [batchWarehouseId, setBatchWarehouseId] = useState('');
  const [batchQuantity, setBatchQuantity] = useState('100.0000');
  const [batchDate, setBatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [batchNotes, setBatchNotes] = useState('');
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [submittingBatch, setSubmittingBatch] = useState(false);
  const [batchDraftNonce, setBatchDraftNonce] = useState(() => Math.random().toString(36).slice(2, 10));
  const [submittingDecl, setSubmittingDecl] = useState(false);

  const loadData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [declRes, batchRes] = await Promise.all([
        inventoryApi.mushak43List(companyId, { pageSize: 50 }),
        inventoryApi.productionBatches(companyId, { pageSize: 50 }),
      ]);
      setDeclarations(declRes.declarations);
      setBatches(batchRes.batches);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  // Ingredient Helpers
  const addIngredientRow = () => {
    const defaultRaw = refs.items.find((i) => i.id !== selectedFinishedItemId);
    setIngredients((prev) => [
      ...prev,
      {
        rawItemId: defaultRaw?.id ?? '',
        netQuantity: '1.0000',
        wastageBps: 500, // 5%
        unit: defaultRaw?.unit ?? 'Kg',
        ratePerUnitBdt: '100.00',
        rebatableInputVat: true,
      },
    ]);
  };

  const removeIngredientRow = (index: number) => {
    setIngredients((prev) => prev.filter((_, i) => i !== index));
  };

  const updateIngredientRow = (index: number, patch: Partial<NewIngredientState>) => {
    setIngredients((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const updated = { ...row, ...patch };
        if (patch.rawItemId) {
          const item = refs.items.find((item) => item.id === patch.rawItemId);
          if (item) updated.unit = item.unit;
        }
        return updated;
      }),
    );
  };

  // Calculations for preview in declaration modal (BigInt poisha & 4dp scaled quantity)
  const computedIngredients = ingredients.map((ing) => {
    const netScaled = parseQtyScaled4(ing.netQuantity);
    const grossScaled = netScaled + (netScaled * BigInt(ing.wastageBps)) / 10000n;
    const ratePoisha = safeBdtToPoisha(ing.ratePerUnitBdt);
    const costPoisha = (grossScaled * ratePoisha + 5000n) / 10000n;
    const isAbnormal = ing.wastageBps > 1000; // >10%
    return { grossScaled, costPoisha, isAbnormal };
  });

  const totalRmCostPoisha = computedIngredients.reduce((sum, ing) => sum + ing.costPoisha, 0n);
  const totalLaborPoisha = safeBdtToPoisha(directLaborBdt);
  const totalOverheadPoisha = safeBdtToPoisha(overheadBdt);
  const totalPackagingPoisha = safeBdtToPoisha(packagingBdt);
  const totalProductionCostPoisha =
    totalRmCostPoisha + totalLaborPoisha + totalOverheadPoisha + totalPackagingPoisha;
  const profitPoisha = applyRateBps(totalProductionCostPoisha, profitMarginBps);
  const computedRetailPricePoisha = customRetailPriceBdt
    ? safeBdtToPoisha(customRetailPriceBdt)
    : totalProductionCostPoisha + profitPoisha;
  const hasAbnormalWastageAny = computedIngredients.some((i) => i.isAbnormal);

  // Submit Declaration Handler
  const handleCreateDeclaration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFinishedItemId) {
      setError(L('Please select a finished item.', 'দয়া করে একটি উৎপাদিত পণ্য নির্বাচন করুন।'));
      return;
    }
    if (ingredients.length === 0) {
      setError(L('Please add at least one raw material ingredient.', 'অন্তত একটি কাঁচামাল উপকরণ যোগ করুন।'));
      return;
    }

    setSubmittingDecl(true);
    setError(null);
    try {
      const laborPoisha = parseBdtToPoishaStrict(directLaborBdt, L('Direct Labor', 'প্রত্যক্ষ শ্রম'));
      const overheadPoisha = parseBdtToPoishaStrict(overheadBdt, L('Mfg Overhead', 'কারখানা উপরি ব্যয়'));
      const packagingPoisha = parseBdtToPoishaStrict(packagingBdt, L('Packaging Cost', 'প্যাকিং খরচ'));
      const parsedIngredients = ingredients.map((ing, idx) => ({
        rawItemId: ing.rawItemId,
        netQuantity: ing.netQuantity,
        wastageBps: ing.wastageBps,
        unit: ing.unit,
        ratePerUnitPoisha: parseBdtToPoishaStrict(
          ing.ratePerUnitBdt,
          L(`Ingredient #${idx + 1} Rate`, `উপকরণ #${idx + 1} দর`),
        ).toString(),
        rebatableInputVat: ing.rebatableInputVat,
      }));
      const retailPricePoisha = customRetailPriceBdt
        ? parseBdtToPoishaStrict(customRetailPriceBdt, L('Declared Price', 'ঘোষিত মূল্য'))
        : computedRetailPricePoisha;

      await inventoryApi.mushak43Create(companyId, {
        finishedItemId: selectedFinishedItemId,
        outputQuantity,
        outputUnit,
        effectiveFrom,
        effectiveTo: effectiveTo || null,
        nbrDivisionOffice: nbrDivisionOffice || null,
        directLaborCostPoisha: laborPoisha.toString(),
        manufacturingOverheadPoisha: overheadPoisha.toString(),
        packagingCostPoisha: packagingPoisha.toString(),
        targetProfitMarginBps: profitMarginBps,
        declaredRetailPricePoisha: retailPricePoisha.toString(),
        ingredients: parsedIngredients,
      });

      setShowCreateModal(false);
      setSuccessMsg(L('Mushak 4.3 Declaration created successfully.', 'মূসক ৪.৩ সহগ ঘোষণা সফলভাবে তৈরি হয়েছে।'));
      void loadData();
      if (onChanged) onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmittingDecl(false);
    }
  };

  // Submit NBR Handler
  const handleSubmitNbr = async (declarationId: string, approveImmediately: boolean) => {
    setError(null);
    try {
      await inventoryApi.mushak43SubmitNbr(companyId, declarationId, {
        approveImmediately,
      });
      setSuccessMsg(
        approveImmediately
          ? L('Declaration approved by NBR.', 'ঘোষণা এনবিআর কর্তৃক অনুমোদিত হয়েছে।')
          : L('Declaration submitted to NBR Divisional Office.', 'ঘোষণা এনবিআর দপ্তরে দাখিল করা হয়েছে।'),
      );
      void loadData();
      if (onChanged) onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  // Execute Production Batch Handler
  const handleExecuteBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchDeclarationId || !batchWarehouseId) {
      setError(L('Select declaration and warehouse.', 'ঘোষণা এবং ওয়্যারহাউস নির্বাচন করুন।'));
      return;
    }

    setSubmittingBatch(true);
    setError(null);
    setDriftWarning(null);
    try {
      const idempotencyKey = `batch:${companyId}:${batchDeclarationId}:${batchWarehouseId}:${batchDate}:${batchQuantity.trim()}:${batchDraftNonce}`;
      const result = await inventoryApi.executeBatch(
        companyId,
        {
          declarationId: batchDeclarationId,
          warehouseId: batchWarehouseId,
          batchQuantity,
          batchDate,
          notes: batchNotes || null,
          allowNegativeStock,
          overrideReason: overrideReason || null,
        },
        idempotencyKey,
      );

      setBatchDraftNonce(Math.random().toString(36).slice(2, 10));
      setShowBatchModal(false);
      setSuccessMsg(
        L(
          `Production batch ${result.batch.batchNumber} executed. Balanced GL Journal #${result.journalNumber} posted.`,
          `উৎপাদন ব্যাচ ${result.batch.batchNumber} সম্পন্ন হয়েছে। ব্যালেন্সড জিএল জার্নাল #${result.journalNumber} পোস্ট করা হয়েছে।`,
        ),
      );
      if (result.priceDriftExceeded) {
        const driftPct = (result.priceDriftBps / 100).toFixed(2);
        const thresholdPct = ((result.batch.priceDriftThresholdBps ?? 750) / 100).toFixed(2);
        setDriftWarning(
          L(
            `NBR Rule 21 price drift alert: batch ${result.batch.batchNumber} recorded ${driftPct}% maximum ingredient cost drift (exceeds ${thresholdPct}% statutory threshold; revised Mushak 4.3 filing required).`,
            `এনবিআর বিধি ২১ মূল্য বিচ্যুতি সতর্কতা: ব্যাচ ${result.batch.batchNumber}-এ সর্বোচ্চ উপকরণ ব্যয় বিচ্যুতি ${driftPct}% (বিধিবদ্ধ সীমা ${thresholdPct}% অতিক্রম করেছে; সংশোধিত মূসক ৪.৩ দাখিল প্রয়োজন)।`,
          ),
        );
      }
      void loadData();
      if (onChanged) onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setSubmittingBatch(false);
    }
  };

  const openPrint = (decl: Mushak43Declaration) => {
    setSelectedDeclarationForPrint(decl);
    setShowPrintModal(true);
  };

  const selectedDeclForBatch = declarations.find((d) => d.id === batchDeclarationId);

  return (
    <div className="space-y-6">
      {/* Notifications */}
      {error ? <ErrorBanner message={error} /> : null}
      {driftWarning ? (
        <div role="status" className="ql-alert ql-alert-warning flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0" />
            <span>{driftWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setDriftWarning(null)}
            aria-label={L('Dismiss warning', 'সতর্কতা বন্ধ করুন')}
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg hover:bg-[var(--ql-hover)]"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {successMsg ? (
        <div role="status" className="ql-alert ql-alert-success flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} aria-hidden="true" className="shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            aria-label={L('Dismiss message', 'বার্তা বন্ধ করুন')}
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg hover:bg-black/5"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Control Banner & Actions */}
      <div className="ql-apple-card ql-card-pad flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-ql-control bg-ql-accent-soft text-ql-accent">
            <Factory size={20} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-[16px] font-bold text-ql-ink">
              {L('Manufacturing BOM & Mushak 4.3 Workspace', 'ম্যানুফ্যাকচারিং বিওএম ও মূসক ৪.৩ ওয়ার্কস্পেস')}
            </h2>
            <p className="text-xs text-ql-ink-muted">
              {L(
                'Rule 21 (VAT Rules 2016) Input-Output Coefficients, Section 46(3) wastage checks, and IAS 2 finished goods costing.',
                'বিধি ২১ (মূসক বিধিমালা ২০১৬) ইনপুট-আউটপুট সহগ, ধারা ৪৬(৩) অপচয় যাচাই ও আইএএস ২ সমাপ্ত পণ্য খরচায়ন।',
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="ql-btn ql-btn-secondary inline-flex items-center gap-1.5"
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'animate-spin' : ''} />
            {L('Refresh', 'রিফ্রেশ')}
          </button>

          {canDispatch ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setSelectedFinishedItemId(refs.items[0]?.id ?? '');
                  setOutputQuantity('1.0000');
                  setOutputUnit(refs.items[0]?.unit ?? 'Pcs');
                  setIngredients([
                    {
                      rawItemId: refs.items[1]?.id ?? refs.items[0]?.id ?? '',
                      netQuantity: '1.0000',
                      wastageBps: 500,
                      unit: refs.items[1]?.unit ?? 'Kg',
                      ratePerUnitBdt: '100.00',
                      rebatableInputVat: true,
                    },
                  ]);
                  setShowCreateModal(true);
                }}
                className="ql-btn ql-btn-secondary inline-flex items-center gap-1.5"
              >
                <Plus size={14} aria-hidden="true" />
                {L('New Mushak 4.3', 'নতুন মূসক ৪.৩')}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (declarations.length === 0) {
                    setError(L('Create a Mushak 4.3 declaration first.', 'প্রথমে একটি মূসক ৪.৩ ঘোষণা তৈরি করুন।'));
                    return;
                  }
                  setBatchDeclarationId(declarations[0]?.id ?? '');
                  setBatchWarehouseId(refs.warehouses[0]?.id ?? '');
                  setShowBatchModal(true);
                }}
                className="ql-btn ql-btn-primary inline-flex items-center gap-1.5"
              >
                <Layers size={14} aria-hidden="true" />
                {L('Execute Production Batch', 'উৎপাদন ব্যাচ সম্পাদন')}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-ql-ink-muted">
                {L('Active BOM Declarations', 'সক্রিয় বিওএম ঘোষণাসমূহ')}
              </p>
              <p className="mt-1.5 ql-num text-[22px] font-bold text-ql-ink">
                {declarations.filter((d) => d.status !== 'SUPERSEDED').length}
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ql-control bg-ql-brand-soft text-ql-brand" aria-hidden="true">
              <FileText size={16} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {declarations.filter((d) => d.status === 'APPROVED').length} {L('Approved by NBR', 'এনবিআর অনুমোদিত')}
          </p>
        </div>

        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-ql-ink-muted">
                {L('Production Batches Run', 'সম্পন্ন উৎপাদন ব্যাচ')}
              </p>
              <p className="mt-1.5 ql-num text-[22px] font-bold text-ql-brand">
                {batches.filter((b) => b.status === 'COMPLETED').length}
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <Layers size={16} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Balanced IAS 2 GL Journals Posted', 'ব্যালেন্সড আইএএস ২ জার্নাল পোস্ট')}
          </p>
        </div>

        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-ql-ink-muted">
                {L('Total Manufactured Value', 'মোট উৎপাদিত পণ্যের মূল্য')}
              </p>
              <p className="mt-1.5 ql-num text-[20px] font-bold text-ql-success">
                {formatBdtPlain(
                  batches.reduce((acc, b) => acc + safeParseBigInt(b.totalCostPoisha), 0n),
                  locale,
                )}{' '}
                BDT
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ql-control bg-ql-accent-soft text-ql-accent" aria-hidden="true">
              <CheckCircle2 size={16} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Debited to Finished Goods 1320', 'ফিনিশড গুডস ১৩২০ এ ডেবিট')}
          </p>
        </div>

        <div className="ql-apple-card ql-card-pad">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-ql-ink-muted">
                {L('Wastage Clawback (Note 27)', 'অপচয় ভ্যাট বাতিল (নোট ২৭)')}
              </p>
              <p className="mt-1.5 ql-num text-[20px] font-bold text-ql-warning">
                {formatBdtPlain(
                  batches.reduce((acc, b) => acc + safeParseBigInt(b.vatRebateClawbackPoisha), 0n),
                  locale,
                )}{' '}
                BDT
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ql-control bg-ql-warning-soft text-ql-warning" aria-hidden="true">
              <AlertTriangle size={16} />
            </span>
          </div>
          <p className="mt-2 text-xs text-ql-ink-muted">
            {L('Section 46(3) >10% Abnormal Wastage', 'ধারা ৪৬(৩) ১০% ঊর্ধ্ব অস্বাভাবিক অপচয়')}
          </p>
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div className="flex border-b border-ql-border">
        <button
          type="button"
          onClick={() => setActiveSubTab('DECLARATIONS')}
          className={`flex min-h-10 items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-semibold transition-colors ${
            activeSubTab === 'DECLARATIONS'
              ? 'border-ql-brand text-ql-brand'
              : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
          }`}
        >
          <Boxes size={15} aria-hidden="true" />
          {L('Mushak 4.3 Declarations', 'মূসক ৪.৩ ঘোষণাসমূহ')} ({declarations.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('BATCHES')}
          className={`flex min-h-10 items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-semibold transition-colors ${
            activeSubTab === 'BATCHES'
              ? 'border-ql-brand text-ql-brand'
              : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
          }`}
        >
          <Layers size={15} aria-hidden="true" />
          {L('Production Batches & WIP', 'উৎপাদন ব্যাচ ও মজুদ')} ({batches.length})
        </button>
      </div>

      {/* Declarations Tab */}
      {activeSubTab === 'DECLARATIONS' ? (
        <div>
          {declarations.length === 0 ? (
            <div className="ql-apple-card p-8 text-center text-ql-ink-muted">
              <Boxes size={32} aria-hidden="true" className="mx-auto mb-2 opacity-40" />
              <p className="text-[14px] font-medium">
                {L('No Mushak 4.3 Declarations created yet.', 'এখনো কোনো মূসক ৪.৩ ঘোষণা তৈরি হয়নি।')}
              </p>
              <p className="mt-1 text-xs">
                {L(
                  'Declare input-output coefficients and BOM formulas at least 15 days before supply under Rule 21.',
                  'বিধি ২১ অনুযায়ী পণ্য সরবরাহের অন্তত ১৫ দিন আগে ইনপুট-আউটপুট সহগ ঘোষণা দাখিল করুন।',
                )}
              </p>
            </div>
          ) : (
            <>
              <DataTableContainer className="hidden md:block">
                <table className="ql-table">
                  <caption className="sr-only">
                    {L('Mushak 4.3 input-output coefficient declarations', 'মূসক ৪.৩ ইনপুট-আউটপুট সহগ ঘোষণা তালিকা')}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Declaration No.', 'ঘোষণা নং')}</th>
                      <th scope="col">{L('Finished Item', 'উৎপাদিত পণ্য')}</th>
                      <th scope="col">{L('Output Unit', 'সরবরাহ একক')}</th>
                      <th scope="col" className="text-right">{L('RM Cost (BDT)', 'কাঁচামাল ব্যয়')}</th>
                      <th scope="col" className="text-right">{L('Labor + Overhead', 'শ্রম ও উপরি ব্যয়')}</th>
                      <th scope="col" className="text-right">{L('Total Cost', 'মোট উৎপাদন ব্যয়')}</th>
                      <th scope="col" className="text-right">{L('Declared Price', 'ঘোষিত মূল্য')}</th>
                      <th scope="col">{L('Status', 'অবস্থা')}</th>
                      <th scope="col">{L('Effective From', 'কার্যকর তারিখ')}</th>
                      <th scope="col" className="text-right">{L('Actions', 'পদক্ষেপ')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {declarations.map((decl) => {
                      const laborAndOverhead = formatBdtPlain(
                        safeParseBigInt(decl.directLaborCostPoisha) +
                          safeParseBigInt(decl.manufacturingOverheadPoisha) +
                          safeParseBigInt(decl.packagingCostPoisha),
                        locale,
                      );

                      return (
                        <tr key={decl.id}>
                          <td className="ql-num font-bold text-ql-brand">{decl.declarationNumber}</td>
                          <td>
                            <div className="font-semibold text-ql-ink">{decl.finishedItemName}</div>
                            <div className="ql-num text-xs text-ql-ink-muted">{decl.finishedItemSku}</div>
                          </td>
                          <td className="ql-num">
                            {decl.outputQuantity} {decl.outputUnit}
                          </td>
                          <td className="text-right ql-num font-medium">{decl.totalRawMaterialCostBdt}</td>
                          <td className="text-right ql-num">{laborAndOverhead}</td>
                          <td className="text-right ql-num font-bold text-ql-ink">{decl.totalCostOfProductionBdt}</td>
                          <td className="text-right ql-num font-bold text-ql-success">
                            {decl.declaredRetailPriceBdt}
                          </td>
                          <td>
                            <span
                              className={`ql-badge ${
                                decl.status === 'APPROVED'
                                  ? 'ql-badge-success'
                                  : decl.status === 'SUBMITTED_TO_NBR'
                                    ? 'ql-badge-brand'
                                    : 'ql-badge-neutral'
                              }`}
                            >
                              {formatMushakStatus(decl.status, locale)}
                            </span>
                            {decl.hasAbnormalWastage ? (
                              <span className="ml-1 ql-badge ql-badge-warning ql-num">
                                <AlertTriangle size={12} aria-hidden="true" /> &gt;10%
                              </span>
                            ) : null}
                          </td>
                          <td className="ql-num text-xs">{decl.effectiveFrom}</td>
                          <td className="text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openPrint(decl)}
                                className="ql-btn ql-btn-secondary min-h-9 min-w-9 px-2.5 text-xs"
                                aria-label={L(`Print Mushak 4.3 ${decl.declarationNumber}`, `মূসক ৪.৩ প্রিন্ট করুন ${decl.declarationNumber}`)}
                              >
                                <Printer size={13} aria-hidden="true" />
                                <span>{L('Print', 'প্রিন্ট')}</span>
                              </button>

                              {decl.status === 'DRAFT' && canDispatch ? (
                                <button
                                  type="button"
                                  onClick={() => void handleSubmitNbr(decl.id, true)}
                                  className="ql-btn ql-btn-primary min-h-9 px-2.5 text-xs"
                                >
                                  <Send size={12} aria-hidden="true" className="mr-1" />
                                  {L('Approve', 'অনুমোদন')}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </DataTableContainer>

              <div className="md:hidden space-y-3">
                {declarations.map((decl) => {
                  const laborAndOverhead = formatBdtPlain(
                    safeParseBigInt(decl.directLaborCostPoisha) +
                      safeParseBigInt(decl.manufacturingOverheadPoisha) +
                      safeParseBigInt(decl.packagingCostPoisha),
                    locale,
                  );

                  return (
                    <div key={decl.id} className="ql-apple-card ql-card-pad space-y-2">
                      <div className="flex items-center justify-between border-b border-ql-border pb-2">
                        <div>
                          <span className="ql-num font-bold text-ql-brand">{decl.declarationNumber}</span>
                          <span className="ml-2 ql-num text-xs text-ql-ink-muted">{decl.effectiveFrom}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`ql-badge ${
                              decl.status === 'APPROVED'
                                ? 'ql-badge-success'
                                : decl.status === 'SUBMITTED_TO_NBR'
                                  ? 'ql-badge-brand'
                                  : 'ql-badge-neutral'
                            }`}
                          >
                            {formatMushakStatus(decl.status, locale)}
                          </span>
                          {decl.hasAbnormalWastage ? (
                            <span className="ql-badge ql-badge-warning ql-num">
                              <AlertTriangle size={12} aria-hidden="true" /> &gt;10%
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div>
                        <p className="font-semibold text-ql-ink text-[13px]">{decl.finishedItemName}</p>
                        <p className="text-xs text-ql-ink-muted">
                          <span className="ql-num">{decl.finishedItemSku}</span> ·{' '}
                          <span className="ql-num">{decl.outputQuantity} {decl.outputUnit}</span>
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <div>
                          <span className="text-ql-ink-muted">{L('RM Cost:', 'কাঁচামাল ব্যয়:')} </span>
                          <span className="ql-num font-medium">{decl.totalRawMaterialCostBdt} BDT</span>
                        </div>
                        <div>
                          <span className="text-ql-ink-muted">{L('Labor/OH:', 'শ্রম/উপরি:')} </span>
                          <span className="ql-num">{laborAndOverhead} BDT</span>
                        </div>
                        <div>
                          <span className="text-ql-ink-muted">{L('Total Cost:', 'মোট ব্যয়:')} </span>
                          <span className="ql-num font-bold text-ql-ink">{decl.totalCostOfProductionBdt} BDT</span>
                        </div>
                        <div>
                          <span className="text-ql-ink-muted">{L('Declared:', 'ঘোষিত:')} </span>
                          <span className="ql-num font-bold text-ql-success">{decl.declaredRetailPriceBdt} BDT</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-ql-border">
                        <button
                          type="button"
                          onClick={() => openPrint(decl)}
                          className="ql-btn ql-btn-secondary min-h-9 px-3 text-xs"
                        >
                          <Printer size={13} aria-hidden="true" className="mr-1" />
                          {L('Print', 'প্রিন্ট')}
                        </button>

                        {decl.status === 'DRAFT' && canDispatch ? (
                          <button
                            type="button"
                            onClick={() => void handleSubmitNbr(decl.id, true)}
                            className="ql-btn ql-btn-primary min-h-9 px-3 text-xs"
                          >
                            <Send size={12} aria-hidden="true" className="mr-1" />
                            {L('Approve', 'অনুমোদন')}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Production Batches Tab */}
      {activeSubTab === 'BATCHES' ? (
        <div>
          {batches.length === 0 ? (
            <div className="ql-apple-card p-8 text-center text-ql-ink-muted">
              <Layers size={32} aria-hidden="true" className="mx-auto mb-2 opacity-40" />
              <p className="text-[14px] font-medium">
                {L('No Production Batches executed yet.', 'এখনো কোনো উৎপাদন ব্যাচ সম্পন্ন হয়নি।')}
              </p>
              <p className="mt-1 text-xs">
                {L(
                  'Executing a batch deducts raw materials (1310), adds finished goods (1320), and posts balanced GL journals.',
                  'ব্যাচ সম্পাদন করলে কাঁচামাল (১৩১০) হ্রাস পায়, ফিনিশড গুডস (১৩২০) বৃদ্ধি পায় এবং স্বয়ংক্রিয় জিএল জার্নাল পোস্ট হয়।',
                )}
              </p>
            </div>
          ) : (
            <>
              <DataTableContainer className="hidden md:block">
                <table className="ql-table">
                  <caption className="sr-only">
                    {L('Executed production batches and IAS 2 costing journals', 'সম্পন্ন উৎপাদন ব্যাচ ও আইএএস ২ জার্নাল')}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{L('Batch No.', 'ব্যাচ নং')}</th>
                      <th scope="col">{L('Date', 'তারিখ')}</th>
                      <th scope="col">{L('Finished Item', 'উৎপাদিত পণ্য')}</th>
                      <th scope="col">{L('Warehouse', 'ওয়্যারহাউস')}</th>
                      <th scope="col" className="text-right">{L('Quantity', 'পরিমাণ')}</th>
                      <th scope="col" className="text-right">{L('Total Cost (BDT)', 'মোট খরচ')}</th>
                      <th scope="col" className="text-right">{L('Unit Cost (BDT)', 'একক খরচ')}</th>
                      <th scope="col">{L('Rule 21 drift', 'বিধি ২১ বিচ্যুতি')}</th>
                      <th scope="col">{L('Wastage Clawback', 'অপচয় সমন্বয়')}</th>
                      <th scope="col">{L('GL Journal', 'জিএল জার্নাল')}</th>
                      <th scope="col">{L('Status', 'অবস্থা')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((batch) => {
                      const driftPct = `${((batch.maxPriceDriftBps ?? 0) / 100).toFixed(2)}%`;
                      return (
                      <tr key={batch.id}>
                        <td className="ql-num font-bold text-ql-brand">{batch.batchNumber}</td>
                        <td className="ql-num text-xs">{batch.batchDate}</td>
                        <td>
                          <div className="font-semibold text-ql-ink">{batch.finishedItemName}</div>
                          <div className="ql-num text-xs text-ql-ink-muted">{batch.finishedItemSku}</div>
                        </td>
                        <td>
                          <span className="ql-num">{batch.warehouseCode}</span>
                        </td>
                        <td className="text-right ql-num font-bold">{batch.batchQuantity}</td>
                        <td className="text-right ql-num font-bold text-ql-ink">{batch.totalCostBdt}</td>
                        <td className="text-right ql-num text-ql-ink-muted">{batch.unitCostBdt}</td>
                        <td>
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={
                                batch.priceDriftExceeded
                                  ? 'ql-badge ql-badge-warning ql-num'
                                  : 'ql-badge ql-badge-neutral ql-num'
                              }
                            >
                              {batch.priceDriftExceeded ? <AlertTriangle size={12} aria-hidden="true" /> : null}
                              {driftPct}
                            </span>
                            {batch.varianceSnapshotStatus === 'LEGACY_ESTIMATED' ? (
                              <span className="text-xs text-ql-ink-muted">{L('Legacy estimate', 'পূর্ববর্তী অনুমান')}</span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          {batch.hasAbnormalWastage ? (
                            <span className="ql-badge ql-badge-warning ql-num">
                              <AlertTriangle size={12} aria-hidden="true" />
                              {batch.vatRebateClawbackBdt} BDT
                            </span>
                          ) : (
                            <span className="text-xs text-ql-ink-muted">{L('Normal (≤10%)', 'স্বাভাবিক (≤১০%)')}</span>
                          )}
                        </td>
                        <td>
                          {batch.journalNumber ? (
                            <span className="ql-num text-xs font-semibold text-ql-brand">
                              #{batch.journalNumber}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <span className="ql-badge ql-badge-success">{formatMushakStatus(batch.status, locale)}</span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </DataTableContainer>

              <div className="md:hidden space-y-3">
                {batches.map((batch) => {
                  const driftPct = `${((batch.maxPriceDriftBps ?? 0) / 100).toFixed(2)}%`;
                  return (
                  <div key={batch.id} className="ql-apple-card ql-card-pad space-y-2">
                    <div className="flex items-center justify-between border-b border-ql-border pb-2">
                      <div>
                        <span className="ql-num font-bold text-ql-brand">{batch.batchNumber}</span>
                        <span className="ml-2 ql-num text-xs text-ql-ink-muted">{batch.batchDate}</span>
                      </div>
                      <span className="ql-badge ql-badge-success">{formatMushakStatus(batch.status, locale)}</span>
                    </div>

                    <div>
                      <p className="font-semibold text-ql-ink text-[13px]">{batch.finishedItemName}</p>
                      <p className="text-xs text-ql-ink-muted">
                        <span className="ql-num">{batch.finishedItemSku}</span> · {L('WH:', 'গুদাম:')}{' '}
                        <span className="ql-num">{batch.warehouseCode}</span>
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                      <div>
                        <span className="text-ql-ink-muted">{L('Quantity:', 'পরিমাণ:')} </span>
                        <span className="ql-num font-bold">{batch.batchQuantity}</span>
                      </div>
                      <div>
                        <span className="text-ql-ink-muted">{L('Unit Cost:', 'একক খরচ:')} </span>
                        <span className="ql-num text-ql-ink-muted">{batch.unitCostBdt} BDT</span>
                      </div>
                      <div>
                        <span className="text-ql-ink-muted">{L('Total Cost:', 'মোট খরচ:')} </span>
                        <span className="ql-num font-bold text-ql-ink">{batch.totalCostBdt} BDT</span>
                      </div>
                      <div>
                        <span className="text-ql-ink-muted">{L('Rule 21 drift:', 'বিধি ২১ বিচ্যুতি:')} </span>
                        <span
                          className={
                            batch.priceDriftExceeded
                              ? 'ql-badge ql-badge-warning ql-num'
                              : 'ql-badge ql-badge-neutral ql-num'
                          }
                        >
                          {driftPct}
                        </span>
                        {batch.varianceSnapshotStatus === 'LEGACY_ESTIMATED' ? (
                          <span className="ml-1.5 text-xs text-ql-ink-muted">
                            ({L('Legacy estimate', 'পূর্ববর্তী অনুমান')})
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {batch.hasAbnormalWastage ? (
                      <div className="ql-alert ql-alert-warning text-xs font-semibold flex items-center gap-1.5">
                        <AlertTriangle size={13} aria-hidden="true" className="shrink-0" />
                        <span>{L('Clawback:', 'সমন্বয়:')} <span className="ql-num font-bold">{batch.vatRebateClawbackBdt} BDT</span></span>
                      </div>
                    ) : null}

                    {batch.journalNumber ? (
                      <div className="pt-2 border-t border-ql-border text-xs text-ql-ink-muted flex items-center justify-between">
                        <span>{L('GL Journal', 'জিএল জার্নাল')}:</span>
                        <span className="ql-num font-semibold text-ql-brand">#{batch.journalNumber}</span>
                      </div>
                    ) : null}
                  </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* Modal 1: Create Mushak 4.3 Declaration */}
      <Dialog
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        size="xl"
        title={L('Compose Mushak 4.3 BOM Declaration', 'মূসক ৪.৩ সহগ ঘোষণা প্রণয়ন')}
        description={L('NBR Rule 21, VAT Rules 2016 Specification', 'জাতীয় রাজস্ব বোর্ড বিধি ২১, মূসক বিধিমালা ২০১৬')}
        closeLabel={L('Close', 'বন্ধ করুন')}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              className="ql-btn ql-btn-secondary min-h-9"
              disabled={submittingDecl}
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              form="mushak43-create-form"
              className="ql-btn ql-btn-primary min-h-9"
              disabled={submittingDecl}
            >
              {submittingDecl ? L('Creating BOM…', 'বিওএম তৈরি হচ্ছে…') : L('Create Mushak 4.3 Declaration', 'ঘোষণা সংরক্ষণ করুন')}
            </button>
          </div>
        }
      >
        <form id="mushak43-create-form" onSubmit={handleCreateDeclaration} className="space-y-4">
          {/* Finished Good Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Finished Item', 'উৎপাদিত পণ্য')}
              <select
                value={selectedFinishedItemId}
                onChange={(e) => {
                  setSelectedFinishedItemId(e.target.value);
                  const itm = refs.items.find((i) => i.id === e.target.value);
                  if (itm) setOutputUnit(itm.unit);
                }}
                required
                className="ql-input mt-1 w-full"
              >
                {refs.items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.nameEn} ({i.sku})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-ql-ink">
              {L('Output Quantity', 'ঘোষিত উৎপাদন পরিমাণ')}
              <input
                type="text"
                value={outputQuantity}
                onChange={(e) => setOutputQuantity(e.target.value)}
                required
                className="ql-input ql-num mt-1 w-full"
                placeholder="1.0000"
              />
            </label>

            <label className="block text-xs font-semibold text-ql-ink">
              {L('Output Unit', 'পরিমাপের একক')}
              <input
                type="text"
                value={outputUnit}
                onChange={(e) => setOutputUnit(e.target.value)}
                required
                className="ql-input mt-1 w-full"
                placeholder="Pcs / Kg / Mtr"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Effective From', 'কার্যকর তারিখ')}
              <input
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                required
                className="ql-input ql-num mt-1 w-full"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Effective To (Optional)', 'মেয়াদ উত্তীর্ণের তারিখ (ঐচ্ছিক)')}
              <input
                type="date"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                className="ql-input ql-num mt-1 w-full"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink">
              {L('NBR Division Office', 'এনবিআর বিভাগীয় দপ্তর')}
              <input
                type="text"
                value={nbrDivisionOffice}
                onChange={(e) => setNbrDivisionOffice(e.target.value)}
                className="ql-input mt-1 w-full"
                placeholder="e.g. Customs, Excise & VAT Commissionerate, Dhaka"
              />
            </label>
          </div>

          {/* Dynamic BOM Table */}
          <div className="space-y-2 rounded-ql-card border border-ql-border bg-ql-surface-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[13px] font-bold text-ql-ink">
                {L('Raw Material Ingredients (BOM Lines)', 'কাঁচামাল ও উপকরণের তালিকা (বিওএম)')}
              </h4>
              <button
                type="button"
                onClick={addIngredientRow}
                className="ql-btn ql-btn-secondary min-h-9 px-3 text-xs"
              >
                <Plus size={13} aria-hidden="true" className="mr-1" />
                {L('Add Raw Material', 'উপকরণ যোগ করুন')}
              </button>
            </div>

            {hasAbnormalWastageAny ? (
              <div className="ql-alert ql-alert-warning flex items-center gap-2 text-xs">
                <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {L(
                    'Section 46(3) Wastage Guidance: One or more raw materials have wastage >10.00%. Abnormal wastage triggers an Input VAT rebate adjustment in Mushak 9.1 Part 5 Note 27.',
                    'ধারা ৪৬(৩) অপচয় নির্দেশনা: এক বা একাধিক কাঁচামালে অপচয় ১০% এর বেশি। অস্বাভাবিক অপচয়ের ক্ষেত্রে মূসক ৯.১ এর অংশ ৫ নোট ২৭ অনুযায়ী ভ্যাট রিবেট সমন্বয় প্রযোজ্য হবে।',
                  )}
                </span>
              </div>
            ) : null}

            <DataTableContainer>
              <table className="ql-table w-full text-left text-xs">
                <caption className="sr-only">
                  {L('Raw material bill of materials rows', 'কাঁচামাল ও উপকরণের তালিকা')}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{L('Raw Material', 'কাঁচামাল')}</th>
                    <th scope="col">{L('Net Qty', 'নিট পরিমাণ')}</th>
                    <th scope="col">{L('Wastage %', 'অপচয় %')}</th>
                    <th scope="col">{L('Gross Qty', 'মোট পরিমাণ')}</th>
                    <th scope="col">{L('Rate (BDT)', 'দর')}</th>
                    <th scope="col">{L('Cost (BDT)', 'মোট ব্যয়')}</th>
                    <th scope="col" className="text-center">{L('Rebate', 'রিবেট')}</th>
                    <th scope="col" className="text-right">{L('Remove', 'মুছুন')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ingredients.map((ing, idx) => {
                    const comp = computedIngredients[idx];
                    return (
                      <tr key={idx} className={comp?.isAbnormal ? 'bg-ql-warning-soft/40' : ''}>
                        <td>
                          <select
                            aria-label={L(`Raw material row ${idx + 1}`, `কাঁচামাল সারি ${idx + 1}`)}
                            value={ing.rawItemId}
                            onChange={(e) => updateIngredientRow(idx, { rawItemId: e.target.value })}
                            className="ql-input min-h-9 text-xs"
                          >
                            {refs.items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.nameEn} ({item.sku})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            aria-label={L(`Net quantity row ${idx + 1}`, `নিট পরিমাণ সারি ${idx + 1}`)}
                            value={ing.netQuantity}
                            onChange={(e) => updateIngredientRow(idx, { netQuantity: e.target.value })}
                            className="ql-input ql-num min-h-9 !w-20 text-xs"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            aria-label={L(`Wastage percent row ${idx + 1}`, `অপচয় শতাংশ সারি ${idx + 1}`)}
                            min={0}
                            max={100}
                            step="0.5"
                            value={String(Math.trunc(ing.wastageBps / 100)) + (ing.wastageBps % 100 ? `.${String(ing.wastageBps % 100).padStart(2, '0').replace(/0+$/, '')}` : '')}
                            onChange={(e) =>
                              updateIngredientRow(idx, { wastageBps: safePercentToBps(e.target.value) })
                            }
                            className={`ql-input ql-num min-h-9 !w-16 text-xs ${
                              comp?.isAbnormal ? 'border-ql-warning text-ql-warning' : ''
                            }`}
                          />
                        </td>
                        <td className="ql-num text-xs font-semibold">
                          {comp ? formatScaled4(comp.grossScaled) : '0.0000'} {ing.unit}
                        </td>
                        <td>
                          <input
                            type="text"
                            aria-label={L(`Rate per unit row ${idx + 1}`, `দর সারি ${idx + 1}`)}
                            value={ing.ratePerUnitBdt}
                            onChange={(e) => updateIngredientRow(idx, { ratePerUnitBdt: e.target.value })}
                            className="ql-input ql-num min-h-9 !w-20 text-xs"
                          />
                        </td>
                        <td className="ql-num font-bold text-ql-ink">
                          {comp ? formatBdtPlain(comp.costPoisha, locale) : '0.00'}
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            aria-label={L(`Rebatable input VAT row ${idx + 1}`, `রেয়াতযোগ্য ইনপুট ভ্যাট সারি ${idx + 1}`)}
                            checked={ing.rebatableInputVat}
                            onChange={(e) => updateIngredientRow(idx, { rebatableInputVat: e.target.checked })}
                            className="rounded border-ql-border"
                          />
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => removeIngredientRow(idx)}
                            aria-label={L(`Remove raw material row ${idx + 1}`, `কাঁচামাল সারি ${idx + 1} মুছুন`)}
                            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-ql-danger hover:bg-ql-danger-soft/50"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </DataTableContainer>
          </div>

          {/* Overheads & Profit Margin */}
          <div className="grid grid-cols-2 gap-4 rounded-ql-card border border-ql-border p-3 sm:grid-cols-4">
            <label className="block text-xs font-semibold text-ql-ink-muted">
              {L('Direct Labor (BDT)', 'প্রত্যক্ষ শ্রম (টাকা)')}
              <input
                type="text"
                value={directLaborBdt}
                onChange={(e) => setDirectLaborBdt(e.target.value)}
                className="ql-input ql-num mt-1 w-full text-[13px]"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink-muted">
              {L('Mfg Overhead (BDT)', 'কারখানা উপরি ব্যয়')}
              <input
                type="text"
                value={overheadBdt}
                onChange={(e) => setOverheadBdt(e.target.value)}
                className="ql-input ql-num mt-1 w-full text-[13px]"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink-muted">
              {L('Packaging Cost (BDT)', 'প্যাকিং খরচ')}
              <input
                type="text"
                value={packagingBdt}
                onChange={(e) => setPackagingBdt(e.target.value)}
                className="ql-input ql-num mt-1 w-full text-[13px]"
              />
            </label>
            <label className="block text-xs font-semibold text-ql-ink-muted">
              {L('Target Profit %', 'প্রত্যাশিত মুনাফা %')}
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={String(Math.trunc(profitMarginBps / 100)) + (profitMarginBps % 100 ? `.${String(profitMarginBps % 100).padStart(2, '0').replace(/0+$/, '')}` : '')}
                onChange={(e) => setProfitMarginBps(safePercentToBps(e.target.value))}
                className="ql-input ql-num mt-1 w-full text-[13px]"
              />
            </label>
          </div>

          {/* Cost Summary Preview */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-ql-card border border-ql-border bg-ql-brand/5 p-4">
            <div>
              <span className="text-xs text-ql-ink-muted">{L('Total Production Cost: ', 'মোট উৎপাদন ব্যয়: ')}</span>
              <span className="ql-num text-[16px] font-bold text-ql-ink">
                {formatBdtPlain(totalProductionCostPoisha, locale)} BDT
              </span>
            </div>
            <div>
              <span className="text-xs text-ql-ink-muted">{L('Target Retail Price: ', 'প্রত্যাশিত সরবরাহ মূল্য: ')}</span>
              <span className="ql-num text-[18px] font-bold text-ql-success">
                {formatBdtPlain(computedRetailPricePoisha, locale)} BDT
              </span>
            </div>
          </div>
        </form>
      </Dialog>

      {/* Modal 2: Execute Production Batch */}
      <Dialog
        open={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        size="md"
        title={L('Execute Production Batch (IAS 2 Costing)', 'উৎপাদন ব্যাচ সম্পাদন (আইএএস ২)')}
        description={L(
          'Deducts raw materials (1310), increases finished goods (1320), posts balanced journal.',
          'কাঁচামাল হ্রাস (১৩১০), সমাপ্ত পণ্য বৃদ্ধি (১৩২০) ও স্বয়ংক্রিয় সুষম জার্নাল পোস্ট।',
        )}
        closeLabel={L('Close', 'বন্ধ করুন')}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBatchModal(false)}
              className="ql-btn ql-btn-secondary min-h-9"
              disabled={submittingBatch}
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              form="mushak43-batch-form"
              className="ql-btn ql-btn-primary min-h-9"
              disabled={submittingBatch}
            >
              {submittingBatch ? L('Executing Batch…', 'ব্যাচ সম্পন্ন হচ্ছে…') : L('Execute Batch & Post GL', 'ব্যাচ সম্পাদন ও জিএল পোস্ট')}
            </button>
          </div>
        }
      >
        <form id="mushak43-batch-form" onSubmit={handleExecuteBatch} className="space-y-4">
          <label className="block text-xs font-semibold text-ql-ink">
            {L('Mushak 4.3 Declaration (BOM)', 'মূসক ৪.৩ সহগ ঘোষণা (বিওএম)')}
            <select
              value={batchDeclarationId}
              onChange={(e) => setBatchDeclarationId(e.target.value)}
              required
              className="ql-input mt-1 w-full"
            >
              {declarations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.declarationNumber} — {d.finishedItemName} ({d.finishedItemSku})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-ql-ink">
              {L('Production Warehouse', 'উৎপাদন ওয়্যারহাউস')}
              <select
                value={batchWarehouseId}
                onChange={(e) => setBatchWarehouseId(e.target.value)}
                required
                className="ql-input mt-1 w-full"
              >
                {refs.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nameEn} ({w.code})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-ql-ink">
              {L('Batch Production Date', 'ব্যাচ উৎপাদনের তারিখ')}
              <input
                type="date"
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
                required
                className="ql-input ql-num mt-1 w-full"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-ql-ink">
            {L('Batch Output Quantity', 'উৎপাদন পরিমাণ')} ({selectedDeclForBatch?.outputUnit ?? 'Units'})
            <input
              type="text"
              value={batchQuantity}
              onChange={(e) => setBatchQuantity(e.target.value)}
              required
              className="ql-input ql-num mt-1 w-full text-[14px]"
              placeholder="100.0000"
            />
          </label>

          {selectedDeclForBatch?.hasAbnormalWastage ? (
            <div className="ql-alert ql-alert-warning text-xs">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {L(
                    'Section 46(3) Statutory Notice: Abnormal Wastage Active',
                    'ধারা ৪৬(৩) সংবিধিবদ্ধ বিজ্ঞপ্তি: অস্বাভাবিক অপচয় সক্রিয়',
                  )}
                </span>
              </p>
              <p className="mt-0.5">
                {L(
                  'This BOM contains >10.00% wastage. Executing this batch will calculate and report the required Input VAT rebate clawback under Mushak 9.1 Part 5 Note 27.',
                  'এই বিওএম-এ ১০.০০% এর অধিক অপচয় রয়েছে। ব্যাচ সম্পন্ন হলে মূসক ৯.১ এর অংশ-৫ নোট ২৭ অনুযায়ী রিবেট বাতিল রেকর্ড হবে।',
                )}
              </p>
            </div>
          ) : null}

          {canOverride ? (
            <div className="space-y-2 rounded border border-ql-border p-3 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowNegativeStock}
                  onChange={(e) => setAllowNegativeStock(e.target.checked)}
                  className="rounded border-ql-border"
                />
                <span className="font-semibold text-ql-ink">
                  {L('Allow Negative Stock (Controller Override)', 'নেগেটিভ স্টক অনুমোদন (নিয়ন্ত্রক ব্যতিক্রম)')}
                </span>
              </label>
              {allowNegativeStock ? (
                <input
                  type="text"
                  aria-label={L('Reason for negative stock override', 'নেগেটিভ স্টক অনুমোদনের কারণ')}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  required
                  className="ql-input w-full text-xs"
                  placeholder={L('Reason for negative stock override', 'নেগেটিভ স্টক অনুমোদনের কারণ লিখুন')}
                />
              ) : null}
            </div>
          ) : null}

          <label className="block text-xs font-semibold text-ql-ink-muted">
            {L('Notes / Batch Ref (Optional)', 'মন্তব্য / ব্যাচ নোট (ঐচ্ছিক)')}
            <input
              type="text"
              value={batchNotes}
              onChange={(e) => setBatchNotes(e.target.value)}
              className="ql-input mt-1 w-full"
              placeholder="e.g. Morning Shift Run #4"
            />
          </label>
        </form>
      </Dialog>

      {/* Statutory Print Modal */}
      {showPrintModal && selectedDeclarationForPrint ? (
        <Mushak43PrintModal
          open={showPrintModal}
          onClose={() => {
            setShowPrintModal(false);
            setSelectedDeclarationForPrint(null);
          }}
          mushak43={selectedDeclarationForPrint}
        />
      ) : null}
    </div>
  );
}

export default Mushak43Page;
