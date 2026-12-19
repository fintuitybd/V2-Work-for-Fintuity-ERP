import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BadgeCheck,
  CalendarClock,
  ClipboardList,
  Clock3,
  FilePlus2,
  FileText,
  Landmark,
  PackageCheck,
  Plus,
  ReceiptText,
  Scale,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { applyRateBps, bdtToPoisha, normalizeDigits } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import { setupApi } from '../../setup/api';
import { masterApi } from '../../masters/api';
import {
  purchaseApi,
  type GoodsReceivedNote,
  type GoodsReceivedNoteInput,
  type PurchaseDocument,
  type PurchaseDocumentSummary,
  type PurchaseDocumentType,
  type PurchaseOrder,
  type PurchaseOrderInput,
  type PurchasePaymentSummary,
  type SupplierAdvance,
  type WithholdingLiability,
} from '../../purchases/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { MasterDetailSplitLayout } from '../../components/ui/ConnectedDocumentHeader';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, SELECT_CLASS } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { formatPoishaBdt, humanizeEnumLabel, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import type { PurchaseRefs } from './purchasesRefs';
import {
  EmptyState,
  SectionCard,
  TERRA_THEAD_ROW_CLASS,
  capsTrackingClass,
  docTypeLabel,
  formatDate,
  newKey,
  statusChip,
  thLabelClass,
  todayIso,
} from './purchasesUi';
import { PurchaseListPanel } from './PurchaseListPanel';
import { PurchaseFormPanel } from './PurchaseFormPanel';
import { PurchaseDetailPanel } from './PurchaseDetailPanel';
import { PaymentsPanel } from './PaymentsPanel';
import { SupplierAdvancesPanel } from './SupplierAdvancesPanel';

const AgeingAndStatementPanel = lazy(() =>
  import('./PayablesPanel').then(({ AgeingAndStatementPanel }) => ({ default: AgeingAndStatementPanel })),
);
const WithholdingPanel = lazy(() => import('./PayablesPanel').then(({ WithholdingPanel }) => ({ default: WithholdingPanel })));
const TaxPolicyPanel = lazy(() => import('./TaxPolicyPanel').then(({ TaxPolicyPanel }) => ({ default: TaxPolicyPanel })));

type TabKey = 'BILLS' | 'PO_GRN' | 'PAYMENTS' | 'AGEING' | 'WITHHOLDING' | 'TAX';
type PaymentsSubTab = 'PAYMENTS' | 'ADVANCES';

interface FormModeState {
  docType: PurchaseDocumentType;
  editing: PurchaseDocument | null;
  poId?: string | null;
  grnId?: string | null;
  partyId?: string | null;
}

interface PoFormLine {
  key: string;
  itemId: string;
  descriptionEn: string;
  quantityOrdered: string;
  unitPrice: string;
  vatRateBps: number;
}

interface GrnFormLine {
  key: string;
  poLineId: string;
  itemId: string;
  quantityReceived: string;
  quantityAccepted: string;
  unitCost: string;
}

const WORKSPACE_TABS: readonly TabKey[] = ['BILLS', 'PO_GRN', 'PAYMENTS', 'AGEING', 'WITHHOLDING', 'TAX'];

function parseRouteTarget(searchParams: URLSearchParams, pathname = ''): {
  tab: TabKey;
  paymentsSubTab: PaymentsSubTab;
  formMode: FormModeState | null;
} {
  const requestedNew = searchParams.get('new');
  const requestedTab = searchParams.get('tab');
  if (pathname === '/app/purchases/approvals' || pathname.startsWith('/app/purchases/approvals/') || pathname === '/app/purchases/payments') {
    return { tab: 'PAYMENTS', paymentsSubTab: 'PAYMENTS', formMode: null };
  }
  if (pathname === '/app/purchases/expense/new') {
    return { tab: 'BILLS', paymentsSubTab: 'PAYMENTS', formMode: { docType: 'EXPENSE_VOUCHER', editing: null } };
  }
  if (pathname === '/app/purchases/new') {
    return { tab: 'BILLS', paymentsSubTab: 'PAYMENTS', formMode: { docType: 'PURCHASE_BILL', editing: null } };
  }
  if (requestedNew === 'expense' || requestedTab === 'NEW_EXPENSE') {
    return { tab: 'BILLS', paymentsSubTab: 'PAYMENTS', formMode: { docType: 'EXPENSE_VOUCHER', editing: null } };
  }
  if (requestedNew === '1' || requestedTab === 'NEW_BILL') {
    return { tab: 'BILLS', paymentsSubTab: 'PAYMENTS', formMode: { docType: 'PURCHASE_BILL', editing: null } };
  }
  if (requestedTab === 'ADVANCES') {
    return { tab: 'PAYMENTS', paymentsSubTab: 'ADVANCES', formMode: null };
  }
  if (requestedTab && (WORKSPACE_TABS as readonly string[]).includes(requestedTab)) {
    return { tab: requestedTab as TabKey, paymentsSubTab: 'PAYMENTS', formMode: null };
  }
  return { tab: 'BILLS', paymentsSubTab: 'PAYMENTS', formMode: null };
}

function parseQtyScaled4(raw: string): bigint {
  const cleaned = normalizeDigits(raw).replace(/[,\s]/g, '').trim();
  if (!cleaned || !/^\d*(\.\d*)?$/.test(cleaned) || cleaned === '.') return 0n;
  const [wholeRaw = '0', fracRaw = ''] = cleaned.split('.');
  const whole = wholeRaw === '' ? 0n : BigInt(wholeRaw);
  const frac = BigInt((fracRaw + '0000').slice(0, 4));
  return whole * 10_000n + frac;
}

function formatQtyScaled4(scaled: bigint): string {
  const safe = scaled < 0n ? 0n : scaled;
  const whole = safe / 10_000n;
  const frac = safe % 10_000n;
  if (frac === 0n) return whole.toString();
  return `${whole.toString()}.${frac.toString().padStart(4, '0').replace(/0+$/, '')}`;
}

function safeBdtToPoisha(raw: string): bigint {
  try {
    const val = bdtToPoisha(raw.trim() || '0');
    return val < 0n ? 0n : val;
  } catch {
    return 0n;
  }
}

function computePoLineTotalPoisha(qtyText: string, priceText: string, vatRateBps: number): bigint {
  const base = (parseQtyScaled4(qtyText) * safeBdtToPoisha(priceText) + 5_000n) / 10_000n;
  const vat = vatRateBps > 0 ? applyRateBps(base, vatRateBps) : 0n;
  return base + vat;
}

function blankPoLine(): PoFormLine {
  return { key: newKey('po-line'), itemId: '', descriptionEn: '', quantityOrdered: '1', unitPrice: '', vatRateBps: 1500 };
}

function blankGrnLine(): GrnFormLine {
  return { key: newKey('grn-line'), poLineId: '', itemId: '', quantityReceived: '1', quantityAccepted: '1', unitCost: '' };
}

export function buildGrnLinesFromPo(po: PurchaseOrder, fallbackItemId = ''): {
  lines: GrnFormLine[];
  hasRemainingQuantity: boolean;
} {
  const mapped = po.lines.map((line) => {
    const ord = parseQtyScaled4(line.quantityOrdered);
    const rec = parseQtyScaled4(line.quantityReceived);
    const rem = ord > rec ? ord - rec : 0n;
    const qtyText = formatQtyScaled4(rem);
    return {
      rem,
      line: {
        key: newKey('grn-line'),
        poLineId: line.id,
        itemId: line.itemId ?? fallbackItemId,
        quantityReceived: qtyText,
        quantityAccepted: qtyText,
        unitCost: line.unitPriceBdt,
      },
    };
  });
  const pending = mapped.filter((entry) => entry.rem > 0n).map((entry) => entry.line);
  if (pending.length > 0) {
    return { lines: pending, hasRemainingQuantity: true };
  }
  return {
    lines: mapped.length > 0 ? mapped.map((entry) => entry.line) : [blankGrnLine()],
    hasRemainingQuantity: false,
  };
}

export function GrnCreateBillAction({
  grn,
  L,
  onCreateBill,
}: {
  grn: GoodsReceivedNote;
  L: (en: string, bn: string) => string;
  onCreateBill: (grn: GoodsReceivedNote) => void;
}) {
  return (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {grn.status === 'BILLED' ? (
        <span
          className="ql-badge ql-badge-neutral"
          title={L(
            'This GRN has already been billed and cannot be billed again.',
            'এই জিআরএন-এর বিপরীতে ইতিমধ্যেই বিল তৈরি হয়েছে; পুনরায় বিল করা যাবে না।',
          )}
        >
          {L('Already billed', 'ইতিমধ্যে বিলকৃত')}
        </span>
      ) : grn.status === 'CANCELLED' ? (
        <span
          className="ql-badge ql-badge-danger"
          title={L(
            'Cancelled GRNs cannot be billed.',
            'বাতিলকৃত জিআরএন থেকে বিল তৈরি করা যাবে না।',
          )}
        >
          {L('Cancelled', 'বাতিল')}
        </span>
      ) : null}
      <button
        type="button"
        disabled={grn.status === 'BILLED' || grn.status === 'CANCELLED'}
        title={
          grn.status === 'BILLED'
            ? L(
                'This GRN has already been billed and cannot be billed again.',
                'এই জিআরএন-এর বিপরীতে ইতিমধ্যেই বিল তৈরি হয়েছে; পুনরায় বিল করা যাবে না।',
              )
            : grn.status === 'CANCELLED'
              ? L(
                  'Cancelled GRNs cannot be billed.',
                  'বাতিলকৃত জিআরএন থেকে বিল তৈরি করা যাবে না।',
                )
              : undefined
        }
        className="ql-btn ql-btn-primary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
        onClick={() => onCreateBill(grn)}
      >
        {L('Create Bill', 'বিল তৈরি')}
      </button>
    </div>
  );
}

function poStatusTone(status: string): string {
  if (status === 'BILLED' || status === 'RECEIVED' || status === 'APPROVED') return 'ql-badge ql-badge-success';
  if (status === 'PARTIALLY_RECEIVED' || status === 'OPEN') return 'ql-badge ql-badge-info';
  if (status === 'CANCELLED') return 'ql-badge ql-badge-danger';
  return 'ql-badge ql-badge-neutral';
}

const EMPTY_REFS: PurchaseRefs = {
  suppliers: [],
  items: [],
  branches: [],
  warehouses: [],
  accounts: [],
  bankAccounts: [],
};

export default function PurchasesPage() {
  const { locale } = usePreferences();
  const auth = useAuth();
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const { pathname } = useLocation();
  const { approvalRequestId } = useParams<{ approvalRequestId: string }>();
  const previousPathname = useRef(pathname);
  const [searchParams, setSearchParams] = useSearchParams();
  const initialRoute = useMemo(() => parseRouteTarget(searchParams, pathname), [searchParams, pathname]);
  const requestedNew = searchParams.get('new');
  const requestedTab = searchParams.get('tab');
  const requestedDocument = searchParams.get('document');

  const [tab, setTab] = useState<TabKey>(initialRoute.tab);
  const [paymentsSubTab, setPaymentsSubTab] = useState<PaymentsSubTab>(initialRoute.paymentsSubTab);
  const [formMode, setFormMode] = useState<FormModeState | null>(initialRoute.formMode);
  const [refs, setRefs] = useState<PurchaseRefs>(EMPTY_REFS);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(requestedDocument);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pipelineDocs, setPipelineDocs] = useState<PurchaseDocumentSummary[]>([]);
  const [pipelinePayments, setPipelinePayments] = useState<PurchasePaymentSummary[]>([]);
  const [pipelineWithholdings, setPipelineWithholdings] = useState<WithholdingLiability[]>([]);
  const [pipelineAdvances, setPipelineAdvances] = useState<SupplierAdvance[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceivedNote[]>([]);

  // Master rail filtering
  const [railType, setRailType] = useState<'ALL' | PurchaseDocumentType>('ALL');
  const [railSearch, setRailSearch] = useState('');

  // PO & GRN creation state
  const [poFormOpen, setPoFormOpen] = useState(false);
  const [grnFormOpen, setGrnFormOpen] = useState(false);
  const [poGrnError, setPoGrnError] = useState<string | null>(null);
  const [poGrnNotice, setPoGrnNotice] = useState<string | null>(null);
  const [poSaving, setPoSaving] = useState(false);
  const [grnSaving, setGrnSaving] = useState(false);

  const [poPartyId, setPoPartyId] = useState('');
  const [poOrderDate, setPoOrderDate] = useState(todayIso());
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poNumberInput, setPoNumberInput] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<PoFormLine[]>([blankPoLine()]);

  const [grnPoId, setGrnPoId] = useState('');
  const [grnPartyId, setGrnPartyId] = useState('');
  const [grnWarehouseId, setGrnWarehouseId] = useState('');
  const [grnReceivedDate, setGrnReceivedDate] = useState(todayIso());
  const [grnChallanNo, setGrnChallanNo] = useState('');
  const [grnNumberInput, setGrnNumberInput] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnLines, setGrnLines] = useState<GrnFormLine[]>([blankGrnLine()]);

  useEffect(() => {
    if (!companyId) return;
    let cancelled = false;
    void Promise.all([
      purchaseApi.documents(companyId, { limit: 100 }).catch(() => ({ entries: [] as PurchaseDocumentSummary[] })),
      purchaseApi.payments(companyId, { limit: 100 }).catch(() => ({ entries: [] as PurchasePaymentSummary[] })),
      purchaseApi.withholdingLiabilities(companyId, { limit: 100 }).catch(() => ({ entries: [] as WithholdingLiability[] })),
      purchaseApi.advances(companyId).catch(() => ({ advances: [] as SupplierAdvance[] })),
      purchaseApi.listPurchaseOrders(companyId).catch(() => ({ entries: [] as PurchaseOrder[] })),
      purchaseApi.listGoodsReceivedNotes(companyId).catch(() => ({ entries: [] as GoodsReceivedNote[] })),
    ]).then(([docsRes, payRes, whtRes, advRes, poRes, grnRes]) => {
      if (cancelled) return;
      setPipelineDocs(docsRes.entries);
      setPipelinePayments(payRes.entries);
      setPipelineWithholdings(whtRes.entries);
      setPipelineAdvances(advRes.advances);
      setPurchaseOrders(poRes.entries);
      setGrns(grnRes.entries);
    });
    return () => {
      cancelled = true;
    };
  }, [companyId, refreshKey]);

  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const activeItems = useMemo(() => refs.items.filter((it) => it.status === 'ACTIVE'), [refs.items]);
  const activeWarehouses = useMemo(() => refs.warehouses.filter((w) => w.status === 'ACTIVE'), [refs.warehouses]);

  const poById = useMemo(() => new Map(purchaseOrders.map((po) => [po.id, po])), [purchaseOrders]);
  const warehouseById = useMemo(() => new Map(refs.warehouses.map((w) => [w.id, w])), [refs.warehouses]);

  const filteredRailDocs = useMemo(() => {
    const q = railSearch.trim().toLowerCase();
    return pipelineDocs.filter((doc) => {
      if (railType !== 'ALL' && doc.docType !== railType) return false;
      if (!q) return true;
      return (
        (doc.documentNo ?? '').toLowerCase().includes(q) ||
        doc.supplierInvoiceNo.toLowerCase().includes(q) ||
        doc.partyNameEn.toLowerCase().includes(q) ||
        doc.partyCode.toLowerCase().includes(q)
      );
    });
  }, [pipelineDocs, railSearch, railType]);

  const { summaryMetrics, tabCounts } = useMemo(() => {
    const today = todayIso();
    const activeDocs = pipelineDocs.filter((d) => d.status !== 'REVERSED');
    const openBills = activeDocs.filter(
      (d) => d.docType !== 'DEBIT_NOTE' && toBigIntSafe(d.outstandingPoisha) > 0n,
    );
    const overdueBills = openBills.filter((d) => Boolean(d.dueDate) && d.dueDate.slice(0, 10) < today);
    const activePayments = pipelinePayments.filter((p) => p.status === 'POSTED');
    const pendingWithholding = pipelineWithholdings.filter((w) => w.status === 'PENDING');
    const openAdvances = pipelineAdvances.filter((a) => a.status === 'OPEN');

    const openPayablesPoisha = openBills.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const overduePoisha = overdueBills.reduce((sum, d) => sum + toBigIntSafe(d.outstandingPoisha), 0n);
    const paidPoisha = activePayments.reduce((sum, p) => sum + toBigIntSafe(p.amountPoisha), 0n);
    const pendingWhtPoisha = pendingWithholding.reduce((sum, w) => sum + toBigIntSafe(w.amountPoisha), 0n);

    return {
      summaryMetrics: [
        {
          id: 'open-payables',
          targetTab: 'BILLS' as TabKey,
          label: L('Open payables', 'বকেয়া প্রদেয়'),
          value: formatPoishaBdt(openPayablesPoisha, locale),
          note: `${openBills.length} ${L('bills awaiting settlement', 'বিল পরিশোধের অপেক্ষায়')}`,
          icon: FileText,
          tintClass: 'bg-ql-brand-soft text-ql-brand',
        },
        {
          id: 'overdue-payables',
          targetTab: 'AGEING' as TabKey,
          label: L('Overdue payables', 'মেয়াদোত্তীর্ণ বিল'),
          value: formatPoishaBdt(overduePoisha, locale),
          note:
            overdueBills.length > 0
              ? `${overdueBills.length} ${L('bills past due', 'মেয়াদোত্তীর্ণ বিল')}`
              : L('All supplier bills within terms', 'সব বিল সময়সীমার মধ্যে'),
          icon: Clock3,
          tintClass: 'bg-ql-danger-soft text-ql-danger',
        },
        {
          id: 'paid',
          targetTab: 'PAYMENTS' as TabKey,
          label: L('Paid to suppliers', 'সরবরাহকারী পরিশোধ'),
          value: formatPoishaBdt(paidPoisha, locale),
          note: `${activePayments.length} ${L('posted payments', 'পোস্টকৃত পরিশোধ')}`,
          icon: BadgeCheck,
          tintClass: 'bg-ql-accent-soft text-ql-accent',
        },
        {
          id: 'withholding',
          targetTab: 'WITHHOLDING' as TabKey,
          label: L('VDS / TDS & advances', 'ভিডিএস / টিডিএস ও অগ্রিম'),
          value: formatPoishaBdt(pendingWhtPoisha, locale),
          note: `${pendingWithholding.length} ${L('challans due', 'চালান বকেয়া')} · ${openAdvances.length} ${L('advances', 'অগ্রিম')}`,
          icon: Scale,
          tintClass: 'bg-ql-sand text-ql-sand-ink',
        },
      ],
      tabCounts: {
        BILLS: activeDocs.length,
        PO_GRN: purchaseOrders.length + grns.length,
        PAYMENTS: activePayments.length + openAdvances.length,
        WITHHOLDING: pendingWithholding.length,
      } as Partial<Record<TabKey, number>>,
    };
  }, [L, grns.length, locale, pipelineAdvances, pipelineDocs, pipelinePayments, pipelineWithholdings, purchaseOrders.length]);

  useEffect(() => {
    if (!requestedTab) return;
    if (requestedTab === 'NEW_BILL' || requestedTab === 'NEW_EXPENSE') {
      setTab('BILLS');
      setSelectedDocumentId(null);
      setFormMode({
        docType: requestedTab === 'NEW_EXPENSE' ? 'EXPENSE_VOUCHER' : 'PURCHASE_BILL',
        editing: null,
      });
    } else if (requestedTab === 'ADVANCES') {
      setTab('PAYMENTS');
      setPaymentsSubTab('ADVANCES');
      setSelectedDocumentId(null);
      setFormMode(null);
    } else if ((WORKSPACE_TABS as readonly string[]).includes(requestedTab)) {
      setTab(requestedTab as TabKey);
      setSelectedDocumentId(null);
      setFormMode(null);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    setTab(initialRoute.tab);
    setPaymentsSubTab(initialRoute.paymentsSubTab);
    setFormMode(initialRoute.formMode);
  }, [initialRoute, pathname]);

  useEffect(() => {
    if (!companyId || !requestedDocument) return;
    setTab('BILLS');
    setSelectedDocumentId(requestedDocument);
    setFormMode(null);
  }, [companyId, requestedDocument]);

  useEffect(() => {
    if (!requestedNew) return;
    setTab('BILLS');
    setSelectedDocumentId(null);
    setFormMode({
      docType: requestedNew === 'expense' ? 'EXPENSE_VOUCHER' : 'PURCHASE_BILL',
      editing: null,
    });
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [requestedNew, searchParams, setSearchParams]);

  const canCreateDraft = auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');
  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canManageSettings = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');

  const loadRefs = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [parties, items, branches, warehouses, accounts, bankAccounts] = await Promise.all([
        masterApi.parties(companyId, { pageSize: 100 }),
        masterApi.items(companyId, { includeInactive: false, pageSize: 100 }),
        masterApi.branches(companyId, false),
        masterApi.warehouses(companyId, { includeInactive: false }),
        setupApi.accounts(companyId),
        setupApi.bankAccounts(companyId),
      ]);
      setRefs({
        suppliers: parties.parties,
        items: items.items,
        branches: branches.branches,
        warehouses: warehouses.warehouses,
        accounts: accounts.accounts,
        bankAccounts: bankAccounts.bankAccounts,
      });
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setLoading(false);
    }
  }, [companyId, locale]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const selectTab = (key: TabKey) => {
    setTab(key);
    setSelectedDocumentId(null);
    setFormMode(null);
    setSearchParams({ tab: key });
  };

  const openDocument = (documentId: string) => {
    setTab('BILLS');
    setFormMode(null);
    setSelectedDocumentId(documentId);
    setSearchParams({ document: documentId });
  };

  const closeDocument = () => {
    setSelectedDocumentId(null);
    const next = new URLSearchParams(searchParams);
    next.delete('document');
    setSearchParams(next);
  };

  const openNewForm = (
    docType: PurchaseDocumentType,
    seed?: { poId?: string | null; grnId?: string | null; partyId?: string | null },
  ) => {
    setTab('BILLS');
    setSelectedDocumentId(null);
    setFormMode({
      docType,
      editing: null,
      poId: seed?.poId ?? null,
      grnId: seed?.grnId ?? null,
      partyId: seed?.partyId ?? null,
    });
  };

  const onSaved = (document: PurchaseDocument) => {
    setFormMode(null);
    setSelectedDocumentId(document.id);
    setTab('BILLS');
    setSearchParams({ document: document.id });
    setRefreshKey((value) => value + 1);
  };

  const onChanged = () => {
    setRefreshKey((value) => value + 1);
  };

  // PO & GRN handlers
  const openNewPoForm = () => {
    setPoGrnError(null);
    setPoGrnNotice(null);
    setGrnFormOpen(false);
    setPoPartyId(suppliers[0]?.id ?? '');
    setPoOrderDate(todayIso());
    setPoExpectedDate('');
    setPoNumberInput('');
    setPoNotes('');
    setPoLines([blankPoLine()]);
    setPoFormOpen((prev) => !prev);
  };

  const populateGrnFromPo = (po: PurchaseOrder | undefined) => {
    if (!po) return;
    setGrnPartyId(po.partyId);
    const { lines, hasRemainingQuantity } = buildGrnLinesFromPo(po, activeItems[0]?.id ?? '');
    setGrnLines(lines);
    if (po.lines.length > 0 && !hasRemainingQuantity) {
      setPoGrnError(
        L(
          'All ordered quantities on this Purchase Order have already been received (remaining unreceived quantity is 0).',
          'এই ক্রয় আদেশের (পিও) অর্ডারকৃত সব পরিমাণ ইতিমধ্যেই গৃহীত হয়েছে (অবশিষ্ট পরিমাণ ০)।',
        ),
      );
    } else {
      setPoGrnError(null);
    }
  };

  const openGrnForm = (po?: PurchaseOrder) => {
    setPoGrnError(null);
    setPoGrnNotice(null);
    setPoFormOpen(false);
    setGrnPoId(po?.id ?? '');
    setGrnPartyId(po?.partyId ?? suppliers[0]?.id ?? '');
    setGrnWarehouseId(activeWarehouses[0]?.id ?? '');
    setGrnReceivedDate(todayIso());
    setGrnChallanNo('');
    setGrnNumberInput('');
    setGrnNotes('');
    if (po) {
      populateGrnFromPo(po);
    } else {
      setGrnLines([blankGrnLine()]);
      setGrnFormOpen((prev) => !prev);
      return;
    }
    setGrnFormOpen(true);
  };

  const submitPo = async () => {
    if (!poPartyId) return setPoGrnError(L('Select a supplier for the purchase order.', 'ক্রয় আদেশের জন্য সরবরাহকারী নির্বাচন করুন।'));
    if (poLines.some((l) => !l.descriptionEn.trim() || parseQtyScaled4(l.quantityOrdered) <= 0n || safeBdtToPoisha(l.unitPrice) <= 0n)) {
      return setPoGrnError(L('Each PO line requires a description, positive quantity, and positive unit price.', 'প্রতিটি পিও সারিতে বিবরণ, ধনাত্মক পরিমাণ ও একক মূল্য আবশ্যক।'));
    }
    setPoSaving(true);
    setPoGrnError(null);
    setPoGrnNotice(null);
    try {
      const input: PurchaseOrderInput = {
        partyId: poPartyId,
        poNumber: poNumberInput.trim() || null,
        orderDate: poOrderDate,
        expectedDeliveryDate: poExpectedDate || null,
        notes: poNotes.trim() || null,
        lines: poLines.map((line) => ({
          itemId: line.itemId || null,
          descriptionEn: line.descriptionEn.trim(),
          quantityOrdered: line.quantityOrdered.trim(),
          unitPrice: line.unitPrice.trim(),
          vatRateBps: line.vatRateBps,
        })),
      };
      const res = await purchaseApi.createPurchaseOrder(companyId, input);
      setPoFormOpen(false);
      setPoGrnNotice(L(`Purchase Order ${res.order.poNumber} created.`, `ক্রয় আদেশ ${res.order.poNumber} তৈরি হয়েছে।`));
      setRefreshKey((v) => v + 1);
    } catch (caught) {
      setPoGrnError(apiErrorMessage(caught, locale));
    } finally {
      setPoSaving(false);
    }
  };

  const submitGrn = async () => {
    if (!grnPartyId) return setPoGrnError(L('Select a supplier for the GRN.', 'জিআরএন-এর জন্য সরবরাহকারী নির্বাচন করুন।'));
    if (!grnWarehouseId) return setPoGrnError(L('Select a receiving warehouse.', 'গ্রহণকারী গুদাম নির্বাচন করুন।'));
    if (grnLines.some((l) => !l.itemId || parseQtyScaled4(l.quantityReceived) <= 0n)) {
      return setPoGrnError(L('Each GRN line requires an item and positive received quantity.', 'প্রতিটি জিআরএন সারিতে পণ্য ও ধনাত্মক প্রাপ্ত পরিমাণ আবশ্যক।'));
    }
    if (grnLines.some((l) => parseQtyScaled4(l.quantityAccepted.trim() || l.quantityReceived.trim()) > parseQtyScaled4(l.quantityReceived))) {
      return setPoGrnError(L('Accepted quantity cannot exceed received quantity.', 'গৃহীত পরিমাণ প্রাপ্ত পরিমাণের চেয়ে বেশি হতে পারবে না।'));
    }
    if (grnPoId) {
      const linkedPo = poById.get(grnPoId);
      if (linkedPo) {
        const pendingByPoLine = new Map<string, bigint>();
        for (const line of grnLines) {
          const poLine = line.poLineId
            ? linkedPo.lines.find((pl) => pl.id === line.poLineId)
            : linkedPo.lines.find((pl) => pl.itemId && pl.itemId === line.itemId);
          if (!poLine) continue;
          const ord = parseQtyScaled4(poLine.quantityOrdered);
          const alreadyRec = parseQtyScaled4(poLine.quantityReceived);
          const accepted = parseQtyScaled4(line.quantityAccepted.trim() || line.quantityReceived.trim());
          const priorPending = pendingByPoLine.get(poLine.id) ?? 0n;
          if (alreadyRec + priorPending + accepted > ord) {
            const remaining = ord > alreadyRec ? ord - alreadyRec : 0n;
            return setPoGrnError(
              L(
                `GRN accepted quantity exceeds remaining PO quantity (${formatQtyScaled4(remaining)}) for ${poLine.descriptionEn}.`,
                `${poLine.descriptionEn}-এর জন্য জিআরএন গৃহীত পরিমাণ অবশিষ্ট পিও পরিমাণ (${formatQtyScaled4(remaining)}) অতিক্রম করেছে।`,
              ),
            );
          }
          pendingByPoLine.set(poLine.id, priorPending + accepted);
        }
      }
    }
    setGrnSaving(true);
    setPoGrnError(null);
    setPoGrnNotice(null);
    try {
      const input: GoodsReceivedNoteInput = {
        poId: grnPoId || null,
        partyId: grnPartyId,
        warehouseId: grnWarehouseId,
        grnNumber: grnNumberInput.trim() || null,
        receivedDate: grnReceivedDate,
        supplierChallanNo: grnChallanNo.trim() || null,
        notes: grnNotes.trim() || null,
        lines: grnLines.map((line) => ({
          poLineId: line.poLineId || null,
          itemId: line.itemId,
          quantityReceived: line.quantityReceived.trim(),
          quantityAccepted: line.quantityAccepted.trim() || line.quantityReceived.trim(),
          unitCost: line.unitCost.trim() || '0.00',
        })),
      };
      const res = await purchaseApi.createGoodsReceivedNote(companyId, input);
      setGrnFormOpen(false);
      setPoGrnNotice(L(`Goods Received Note ${res.grn.grnNumber} recorded.`, `মালামাল গ্রহণ নোট ${res.grn.grnNumber} রেকর্ড হয়েছে।`));
      setRefreshKey((v) => v + 1);
    } catch (caught) {
      setPoGrnError(apiErrorMessage(caught, locale));
    } finally {
      setGrnSaving(false);
    }
  };

  const tabs: Array<{ key: TabKey; en: string; bn: string; icon: typeof FileText; permission?: boolean }> = [
    { key: 'BILLS', en: 'Bills & AP', bn: 'বিল ও প্রদেয়', icon: FileText },
    { key: 'PO_GRN', en: 'PO & GRN', bn: 'পিও ও জিআরএন', icon: ClipboardList },
    { key: 'PAYMENTS', en: 'Payments & Advances', bn: 'পরিশোধ ও অগ্রিম', icon: Landmark },
    { key: 'AGEING', en: 'Ageing & statement', bn: 'প্রদেয় বয়স ও বিবরণী', icon: CalendarClock, permission: canViewReports },
    { key: 'WITHHOLDING', en: 'Withholding queue', bn: 'উৎসে কর দায়', icon: ShieldCheck, permission: canViewReports },
    { key: 'TAX', en: 'Tax policy', bn: 'ক্রয় কর নীতি', icon: ShieldCheck, permission: canManageSettings },
  ];

  if (!companyId) {
    return (
      <section className="ql-card mx-auto mt-6 max-w-3xl p-6">
        <h2 className="text-[22px] font-semibold text-ql-ink">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নেই')}</h2>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before recording purchases.', 'ক্রয় লিপিবদ্ধ করার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Purchases & payables', 'ক্রয় ও প্রদেয়')}
        title={L('Purchases, bills & payables', 'ক্রয়, বিল ও প্রদেয়')}
        description={L(
          'Manage purchase orders, goods receipts, supplier bills, and payments with Bangladesh VAT rebate checks and TDS/VDS withholding.',
          'ক্রয় আদেশ, মালামাল গ্রহণ, সরবরাহকারী বিল ও পরিশোধ পরিচালনা করুন—বাংলাদেশ ভ্যাট রেয়াত ও টিডিএস/ভিডিএস কর্তনসহ।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company?.legalName}</span>
            <span className="ql-badge ql-badge-neutral">{L('Currency', 'মুদ্রা')}: BDT · {L('poisha precision', 'পয়সা নির্ভুলতা')}</span>
            {canPost ? <span className="ql-badge ql-badge-success">{L('Posting enabled', 'পোস্টিং সক্রিয়')}</span> : <span className="ql-badge ql-badge-warning">{L('Read-only', 'শুধু পাঠযোগ্য')}</span>}
          </>
        }
        actions={
          <>
            {canCreateDraft ? (
              <button
                type="button"
                className="ql-btn ql-btn-secondary"
                onClick={() => openNewForm('EXPENSE_VOUCHER')}
              >
                <ReceiptText size={16} aria-hidden /> {L('Expense voucher', 'ব্যয় ভাউচার')}
              </button>
            ) : null}
            {canCreateDraft ? (
              <button
                type="button"
                className="ql-btn ql-btn-primary"
                onClick={() => openNewForm('PURCHASE_BILL')}
              >
                <FilePlus2 size={16} aria-hidden /> {L('New bill', 'নতুন বিল')}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <ErrorBanner message={error} locale={locale} /> : null}

      <section
        aria-label={L('Purchases & payables snapshot', 'ক্রয় ও প্রদেয় সংক্ষেপ')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {summaryMetrics.map((metric) => {
          const Icon = metric.icon;
          const resolvedTab =
            (metric.targetTab === 'AGEING' || metric.targetTab === 'WITHHOLDING') && !canViewReports
              ? metric.targetTab === 'WITHHOLDING'
                ? 'PAYMENTS'
                : 'BILLS'
              : metric.targetTab;
          const active = tab === resolvedTab;
          return (
            <button
              key={metric.id}
              type="button"
              onClick={() => selectTab(resolvedTab)}
              aria-pressed={active}
              className={`ql-apple-card group flex flex-col justify-between p-4 text-left ${
                active ? 'border-ql-accent/55 ring-1 ring-ql-accent/25' : ''
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className={`text-[12px] font-semibold text-ql-ink-muted ${capsTrackingClass(locale)}`}>
                  {metric.label}
                </span>
                <span className="flex items-center gap-1.5">
                  <ArrowUpRight
                    size={13}
                    aria-hidden="true"
                    className="text-ql-ink-subtle opacity-0 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                  />
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-[7px] ${metric.tintClass}`}>
                    <Icon size={15} strokeWidth={1.85} aria-hidden="true" />
                  </span>
                </span>
              </div>
              <p className="ql-num mt-2.5 text-[22px] font-semibold leading-none tracking-[-0.03em] text-ql-ink">
                {metric.value}
              </p>
              <div className="mt-2.5 flex w-full items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                <span className="truncate">{metric.note}</span>
                {active ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-accent" aria-hidden="true" /> : null}
              </div>
            </button>
          );
        })}
      </section>

      <nav className="ql-tab-bar" aria-label={L('Purchases sections', 'ক্রয় বিভাগসমূহ')}>
        {tabs
          .filter((entry) => entry.permission !== false)
          .map((entry) => {
            const Icon = entry.icon;
            const active = tab === entry.key;
            const count = tabCounts[entry.key];
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => selectTab(entry.key)}
                aria-current={active ? 'page' : undefined}
                data-active={active}
                className="ql-tab-item"
              >
                <Icon size={15} className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} />
                <span>{L(entry.en, entry.bn)}</span>
                {count !== undefined && count > 0 ? (
                  <span className="ql-num rounded-[5px] bg-ql-surface-muted px-1.5 py-0.5 text-[12px] font-semibold leading-none text-ql-ink-muted">
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
      </nav>

      {loading ? (
        <div className="space-y-2.5 py-2" aria-busy="true" aria-label={L('Loading purchase references', 'ক্রয় তথ্য লোড হচ্ছে')}>
          <div className="ql-skeleton h-14 w-full rounded-ql-card" />
          <div className="ql-skeleton h-20 w-full rounded-ql-card" />
        </div>
      ) : null}

      {tab === 'BILLS' && formMode ? (
        <PurchaseFormPanel
          companyId={companyId}
          refs={refs}
          docType={formMode.editing?.docType ?? formMode.docType}
          initialDocument={formMode.editing}
          initialPoId={formMode.poId}
          initialGrnId={formMode.grnId}
          initialPartyId={formMode.partyId}
          onSaved={onSaved}
          onCancel={() => {
            if (formMode.editing) {
              setSelectedDocumentId(formMode.editing.id);
              setFormMode(null);
            } else {
              setFormMode(null);
            }
          }}
        />
      ) : tab === 'BILLS' ? (
        <MasterDetailSplitLayout
          masterAriaLabel={L('Purchase documents rail', 'ক্রয় ডকুমেন্ট তালিকা')}
          master={
            <aside className="ql-card rounded-ql-card space-y-3 p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-ql-ink">{L('Documents', 'ডকুমেন্ট তালিকা')}</h2>
                {canCreateDraft ? (
                  <button
                    type="button"
                    className="ql-btn ql-btn-primary min-h-9 px-3 text-[12px]"
                    onClick={() => openNewForm('PURCHASE_BILL')}
                  >
                    <Plus size={14} aria-hidden="true" /> {L('Bill', 'বিল')}
                  </button>
                ) : null}
              </div>

              <label className="relative block">
                <span className="sr-only">{L('Search documents', 'ডকুমেন্ট খুঁজুন')}</span>
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted" />
                <input
                  className={`${INPUT_CLASS} min-h-9 pl-8 text-[12.5px]`}
                  placeholder={L('No, invoice or supplier…', 'নম্বর, চালান বা সরবরাহকারী…')}
                  value={railSearch}
                  onChange={(e) => setRailSearch(e.target.value)}
                />
              </label>

              <div className="flex flex-wrap gap-1" role="group" aria-label={L('Quick filter by type', 'ধরন ফিল্টার')}>
                {(
                  [
                    ['ALL', L('All', 'সব')],
                    ['PURCHASE_BILL', L('Bill', 'বিল')],
                    ['EXPENSE_VOUCHER', L('Exp', 'ব্যয়')],
                    ['IMPORT_BOE', 'BoE'],
                    ['DEBIT_NOTE', '6.8'],
                  ] as const
                ).map(([typeKey, label]) => (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => setRailType(typeKey)}
                    className={`rounded-ql-control border px-2 py-1 text-[12px] font-semibold transition-colors ${
                      railType === typeKey
                        ? 'border-ql-brand bg-ql-brand-soft text-ql-brand'
                        : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:bg-ql-surface-muted'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="max-h-[580px] space-y-1.5 overflow-y-auto pr-0.5">
                {filteredRailDocs.length === 0 ? (
                  <p className="py-6 text-center text-[12.5px] text-ql-ink-muted">
                    {L('No matching documents.', 'কোনো ডকুমেন্ট পাওয়া যায়নি।')}
                  </p>
                ) : (
                  filteredRailDocs.map((doc) => {
                    const active = selectedDocumentId === doc.id;
                    const openPoisha = toBigIntSafe(doc.outstandingPoisha);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => openDocument(doc.id)}
                        className={`w-full rounded-ql-control border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-ql-brand bg-ql-brand-soft/45'
                            : 'border-ql-border bg-ql-surface hover:bg-ql-surface-muted/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="ql-num truncate text-[13px] font-semibold text-ql-ink">
                            {doc.documentNo ?? doc.supplierInvoiceNo}
                          </span>
                          {statusChip(doc.status, locale)}
                        </div>
                        <p className="mt-1 truncate text-[12.5px] font-medium text-ql-ink">{doc.partyNameEn}</p>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
                          <span className="truncate">{docTypeLabel(doc.docType, locale)} · {formatDate(doc.docDate)}</span>
                          <span className="ql-num shrink-0 font-semibold text-ql-ink">
                            {formatPoishaBdt(doc.grossPoisha, locale)}
                          </span>
                        </div>
                        {openPoisha > 0n && doc.docType !== 'DEBIT_NOTE' ? (
                          <p className="ql-num mt-0.5 text-right text-[12px] text-ql-brand">
                            {L('Open', 'বকেয়া')}: {formatPoishaBdt(openPoisha, locale)}
                          </p>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          }
          detail={
            selectedDocumentId ? (
              <PurchaseDetailPanel
                companyId={companyId}
                documentId={selectedDocumentId}
                canPost={canPost}
                canReverse={canReverse}
                canApprove={canApprove}
                canEdit={canCreateDraft}
                bankAccounts={refs.bankAccounts}
                onEdit={(document) => setFormMode({ docType: document.docType, editing: document })}
                onChanged={onChanged}
                onBack={closeDocument}
              />
            ) : (
              <PurchaseListPanel
                companyId={companyId}
                refreshKey={refreshKey}
                onSelect={openDocument}
                onCreate={(docType: PurchaseDocumentType) => openNewForm(docType)}
              />
            )
          }
        />
      ) : null}

      {tab === 'PO_GRN' ? (
        <div className="space-y-4">
          {poGrnError ? <ErrorBanner message={poGrnError} locale={locale} /> : null}
          {poGrnNotice ? <Notice message={poGrnNotice} tone="success" /> : null}

          <SectionCard
            title={L('Purchase Orders (PO)', 'ক্রয় আদেশ (PO)')}
            action={
              canCreateDraft ? (
                <button type="button" className="ql-btn ql-btn-primary" onClick={openNewPoForm}>
                  <Plus size={15} aria-hidden="true" /> {poFormOpen ? L('Close PO form', 'ফর্ম বন্ধ করুন') : L('New Purchase Order', 'নতুন ক্রয় আদেশ')}
                </button>
              ) : null
            }
          >
            {poFormOpen ? (
              <div className="mb-5 space-y-4 rounded-ql-card border border-ql-border bg-ql-surface-muted/40 p-4">
                <h3 className="text-[15px] font-semibold text-ql-ink">{L('Create Purchase Order', 'নতুন ক্রয় আদেশ তৈরি')}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={L('Supplier', 'সরবরাহকারী')} required>
                    <select className={SELECT_CLASS} value={poPartyId} onChange={(e) => setPoPartyId(e.target.value)}>
                      <option value="">{L('Select supplier', 'সরবরাহকারী নির্বাচন')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Order date', 'আদেশের তারিখ')} required>
                    <input type="date" className={INPUT_CLASS} value={poOrderDate} onChange={(e) => setPoOrderDate(e.target.value)} />
                  </Field>
                  <Field label={L('Expected delivery', 'সম্ভাব্য ডেলিভারি')}>
                    <input type="date" className={INPUT_CLASS} value={poExpectedDate} onChange={(e) => setPoExpectedDate(e.target.value)} />
                  </Field>
                  <Field label={L('PO number (optional)', 'পিও নম্বর (ঐচ্ছিক)')}>
                    <input className={INPUT_CLASS} value={poNumberInput} onChange={(e) => setPoNumberInput(e.target.value)} placeholder={L('Auto if blank', 'ফাঁকা রাখলে স্বয়ংক্রিয়')} />
                  </Field>
                </div>
                <Field label={L('Notes', 'নোট')}>
                  <input className={INPUT_CLASS} value={poNotes} onChange={(e) => setPoNotes(e.target.value)} />
                </Field>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-ql-ink">{L('PO Lines', 'পিও সারি')}</span>
                    <button type="button" className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]" onClick={() => setPoLines((cur) => [...cur, blankPoLine()])}>
                      <Plus size={14} aria-hidden="true" /> {L('Add line', 'সারি যোগ')}
                    </button>
                  </div>
                  {poLines.map((line, idx) => (
                    <div key={line.key} className="grid gap-2 rounded-ql-control border border-ql-border bg-ql-surface p-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L(`PO line ${idx + 1} item`, `পিও সারি ${idx + 1} পণ্য`)}
                          value={line.itemId}
                          onChange={(e) => {
                            const item = activeItems.find((it) => it.id === e.target.value);
                            setPoLines((cur) =>
                              cur.map((entry) =>
                                entry.key === line.key
                                  ? { ...entry, itemId: e.target.value, descriptionEn: item ? item.nameEn : entry.descriptionEn }
                                  : entry,
                              ),
                            );
                          }}
                        >
                          <option value="">{L('Item (optional)', 'পণ্য (ঐচ্ছিক)')}</option>
                          {activeItems.map((it) => (
                            <option key={it.id} value={it.id}>{it.sku} — {it.nameEn}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          className={INPUT_CLASS}
                          placeholder={L('Description *', 'বিবরণ *')}
                          value={line.descriptionEn}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, descriptionEn: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Qty *', 'পরিমাণ *')}
                          value={line.quantityOrdered}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityOrdered: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Unit price *', 'একক মূল্য *')}
                          value={line.unitPrice}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, unitPrice: e.target.value } : x)))}
                        />
                      </div>
                      <div className="flex items-center gap-1 sm:col-span-2">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L('VAT rate', 'ভ্যাট হার')}
                          value={line.vatRateBps}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, vatRateBps: Number(e.target.value) } : x)))}
                        >
                          <option value={1500}>15%</option>
                          <option value={750}>7.5%</option>
                          <option value={500}>5%</option>
                          <option value={0}>0%</option>
                        </select>
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2 text-ql-danger"
                          disabled={poLines.length <= 1}
                          aria-label={L('Remove line', 'সারি মুছুন')}
                          onClick={() => setPoLines((cur) => (cur.length <= 1 ? cur : cur.filter((x) => x.key !== line.key)))}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ql-border pt-3">
                  <span className="ql-num text-[13px] font-semibold text-ql-ink">
                    {L('Estimated PO Total', 'আনুমানিক পিও মোট')}:{' '}
                    {formatPoishaBdt(
                      poLines.reduce((acc, l) => acc + computePoLineTotalPoisha(l.quantityOrdered, l.unitPrice, l.vatRateBps), 0n),
                      locale,
                    )}
                  </span>
                  <div className="flex gap-2">
                    <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setPoFormOpen(false)} disabled={poSaving}>
                      {L('Cancel', 'বাতিল')}
                    </button>
                    <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submitPo()} disabled={poSaving}>
                      {poSaving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Purchase Order', 'পিও সংরক্ষণ করুন')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {purchaseOrders.length === 0 ? (
              <EmptyState title={L('No purchase orders yet', 'এখনো কোনো ক্রয় আদেশ নেই')} hint={L('Create a PO to track ordered vs. received vs. billed quantities.', 'অর্ডার, গ্রহণ ও বিল পরিমাণ ট্র্যাক করতে একটি পিও তৈরি করুন।')} />
            ) : (
              <DataTableContainer>
                <table className="ql-table w-full min-w-[820px] text-left text-[13px]">
                  <thead>
                    <tr className={TERRA_THEAD_ROW_CLASS}>
                      <th scope="col" className={thLabelClass(locale)}>{L('PO #', 'পিও নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Order Date', 'আদেশ তারিখ')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Status', 'অবস্থা')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Total', 'মোট')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Rec / Ord / Billed', 'প্রাপ্ত / অর্ডার / বিল')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Actions', 'কার্যক্রম')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchaseOrders.map((po) => {
                      const ord = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityOrdered), 0n);
                      const rec = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityReceived), 0n);
                      const billed = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityBilled), 0n);
                      return (
                        <tr key={po.id} className="hover:bg-ql-surface-muted/50">
                          <td className="ql-num font-semibold text-ql-ink">{po.poNumber}</td>
                          <td className="text-ql-ink">{po.partyNameEn}</td>
                          <td className="ql-num text-ql-ink-muted">{formatDate(po.orderDate)}</td>
                          <td><span className={poStatusTone(po.status)}>{humanizeEnumLabel(po.status, locale)}</span></td>
                          <td className="ql-num text-right font-semibold text-ql-ink">{formatPoishaBdt(po.totalPoisha, locale)}</td>
                          <td className="ql-num text-[12.5px] text-ql-ink-muted">
                            {formatQtyScaled4(rec)} / {formatQtyScaled4(ord)} / {formatQtyScaled4(billed)}
                          </td>
                          <td className="text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canCreateDraft ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={po.status === 'CANCELLED' || po.status === 'BILLED' || (ord > 0n && rec >= ord)}
                                    title={
                                      po.status === 'CANCELLED'
                                        ? L('Cancelled POs cannot receive goods.', 'বাতিলকৃত পিও-তে মালামাল গ্রহণ করা যাবে না।')
                                        : po.status === 'BILLED' || (ord > 0n && rec >= ord)
                                          ? L('All ordered quantities on this PO have already been received.', 'এই পিও-এর অর্ডারকৃত সব পরিমাণ ইতিমধ্যেই গৃহীত হয়েছে।')
                                          : undefined
                                    }
                                    className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                                    onClick={() => openGrnForm(po)}
                                  >
                                    {L('Record GRN', 'জিআরএন রেকর্ড')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={po.status === 'CANCELLED' || po.status === 'BILLED'}
                                    title={
                                      po.status === 'CANCELLED'
                                        ? L('Cancelled POs cannot be billed.', 'বাতিলকৃত পিও থেকে বিল তৈরি করা যাবে না।')
                                        : po.status === 'BILLED'
                                          ? L('This PO is already fully billed.', 'এই পিও-এর সম্পূর্ণ বিল ইতিমধ্যেই তৈরি হয়েছে।')
                                          : undefined
                                    }
                                    className="ql-btn ql-btn-primary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                                    onClick={() => openNewForm('PURCHASE_BILL', { poId: po.id, partyId: po.partyId })}
                                  >
                                    {L('Create Bill', 'বিল তৈরি')}
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </DataTableContainer>
            )}
          </SectionCard>

          <SectionCard
            title={L('Goods Received Notes (GRN)', 'মালামাল গ্রহণ নোট (GRN)')}
            action={
              canCreateDraft ? (
                <button type="button" className="ql-btn ql-btn-secondary" onClick={() => openGrnForm()}>
                  <PackageCheck size={15} aria-hidden="true" /> {grnFormOpen ? L('Close GRN form', 'ফর্ম বন্ধ করুন') : L('Record GRN', 'জিআরএন রেকর্ড করুন')}
                </button>
              ) : null
            }
          >
            {grnFormOpen ? (
              <div className="mb-5 space-y-4 rounded-ql-card border border-ql-border bg-ql-surface-muted/40 p-4">
                <h3 className="text-[15px] font-semibold text-ql-ink">{L('Record Goods Received Note', 'মালামাল গ্রহণ নোট রেকর্ড')}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label={L('Linked PO (optional)', 'সংযুক্ত পিও (ঐচ্ছিক)')}>
                    <select
                      className={SELECT_CLASS}
                      value={grnPoId}
                      onChange={(e) => {
                        const nextPoId = e.target.value;
                        setGrnPoId(nextPoId);
                        populateGrnFromPo(poById.get(nextPoId));
                      }}
                    >
                      <option value="">{L('Direct receipt (no PO)', 'সরাসরি গ্রহণ (পিও নেই)')}</option>
                      {purchaseOrders.map((po) => (
                        <option key={po.id} value={po.id}>{po.poNumber} · {po.partyNameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Supplier', 'সরবরাহকারী')} required>
                    <select className={SELECT_CLASS} value={grnPartyId} onChange={(e) => setGrnPartyId(e.target.value)}>
                      <option value="">{L('Select supplier', 'সরবরাহকারী নির্বাচন')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Warehouse', 'গুদাম')} required>
                    <select className={SELECT_CLASS} value={grnWarehouseId} onChange={(e) => setGrnWarehouseId(e.target.value)}>
                      <option value="">{L('Select warehouse', 'গুদাম নির্বাচন')}</option>
                      {activeWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>{w.code} — {w.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Received date', 'গ্রহণের তারিখ')} required>
                    <input type="date" className={INPUT_CLASS} value={grnReceivedDate} onChange={(e) => setGrnReceivedDate(e.target.value)} />
                  </Field>
                  <Field label={L('Supplier challan no.', 'সরবরাহকারী চালান নং')}>
                    <input className={INPUT_CLASS} value={grnChallanNo} onChange={(e) => setGrnChallanNo(e.target.value)} />
                  </Field>
                  <Field label={L('GRN number (optional)', 'জিআরএন নম্বর (ঐচ্ছিক)')}>
                    <input className={INPUT_CLASS} value={grnNumberInput} onChange={(e) => setGrnNumberInput(e.target.value)} placeholder={L('Auto if blank', 'ফাঁকা রাখলে স্বয়ংক্রিয়')} />
                  </Field>
                </div>
                <Field label={L('Notes', 'নোট')}>
                  <input className={INPUT_CLASS} value={grnNotes} onChange={(e) => setGrnNotes(e.target.value)} />
                </Field>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-ql-ink">{L('Received Items', 'গৃহীত পণ্য')}</span>
                    <button type="button" className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]" onClick={() => setGrnLines((cur) => [...cur, blankGrnLine()])}>
                      <Plus size={14} aria-hidden="true" /> {L('Add line', 'সারি যোগ')}
                    </button>
                  </div>
                  {grnLines.map((line, idx) => (
                    <div key={line.key} className="grid gap-2 rounded-ql-control border border-ql-border bg-ql-surface p-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L(`GRN line ${idx + 1} item`, `জিআরএন সারি ${idx + 1} পণ্য`)}
                          value={line.itemId}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, itemId: e.target.value } : x)))}
                        >
                          <option value="">{L('Select item *', 'পণ্য নির্বাচন *')}</option>
                          {activeItems.map((it) => (
                            <option key={it.id} value={it.id}>{it.sku} — {it.nameEn}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Qty rec *', 'প্রাপ্ত *')}
                          value={line.quantityReceived}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityReceived: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Accepted', 'গৃহীত')}
                          value={line.quantityAccepted}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityAccepted: e.target.value } : x)))}
                        />
                      </div>
                      <div className="flex items-center gap-1 sm:col-span-3">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Unit cost', 'একক খরচ')}
                          value={line.unitCost}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, unitCost: e.target.value } : x)))}
                        />
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2 text-ql-danger"
                          disabled={grnLines.length <= 1}
                          aria-label={L('Remove line', 'সারি মুছুন')}
                          onClick={() => setGrnLines((cur) => (cur.length <= 1 ? cur : cur.filter((x) => x.key !== line.key)))}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2 border-t border-ql-border pt-3">
                  <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setGrnFormOpen(false)} disabled={grnSaving}>
                    {L('Cancel', 'বাতিল')}
                  </button>
                  <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submitGrn()} disabled={grnSaving}>
                    {grnSaving ? L('Recording…', 'রেকর্ড হচ্ছে…') : L('Save GRN', 'জিআরএন সংরক্ষণ')}
                  </button>
                </div>
              </div>
            ) : null}

            {grns.length === 0 ? (
              <EmptyState title={L('No GRNs recorded yet', 'এখনো কোনো জিআরএন নেই')} hint={L('Record a goods receipt from a PO or directly into a warehouse.', 'পিও থেকে বা সরাসরি গুদামে মালামাল গ্রহণ রেকর্ড করুন।')} />
            ) : (
              <DataTableContainer>
                <table className="ql-table w-full min-w-[820px] text-left text-[13px]">
                  <thead>
                    <tr className={TERRA_THEAD_ROW_CLASS}>
                      <th scope="col" className={thLabelClass(locale)}>{L('GRN #', 'জিআরএন নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('PO #', 'পিও নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Warehouse', 'গুদাম')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Received Date', 'গ্রহণের তারিখ')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Challan', 'চালান')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Status', 'অবস্থা')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Lines', 'সারি')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Actions', 'কার্যক্রম')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grns.map((grn) => {
                      const po = grn.poId ? poById.get(grn.poId) : undefined;
                      const wh = warehouseById.get(grn.warehouseId);
                      return (
                        <tr key={grn.id} className="hover:bg-ql-surface-muted/50">
                          <td className="ql-num font-semibold text-ql-ink">{grn.grnNumber}</td>
                          <td className="ql-num text-ql-ink-muted">{po?.poNumber ?? '—'}</td>
                          <td className="text-ql-ink">{grn.partyNameEn}</td>
                          <td className="text-ql-ink-muted">{wh?.nameEn ?? grn.warehouseId}</td>
                          <td className="ql-num text-ql-ink-muted">{formatDate(grn.receivedDate)}</td>
                          <td className="ql-num text-ql-ink-muted">{grn.supplierChallanNo ?? '—'}</td>
                          <td><span className={poStatusTone(grn.status)}>{humanizeEnumLabel(grn.status, locale)}</span></td>
                          <td className="ql-num text-right text-ql-ink">{grn.lines.length}</td>
                          <td className="text-right">
                            {canCreateDraft ? (
                              <GrnCreateBillAction
                                grn={grn}
                                L={L}
                                onCreateBill={(entry) =>
                                  openNewForm('PURCHASE_BILL', {
                                    poId: entry.poId ?? null,
                                    grnId: entry.id,
                                    partyId: entry.partyId,
                                  })
                                }
                              />
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </DataTableContainer>
            )}
          </SectionCard>
        </div>
      ) : null}

      {tab === 'PAYMENTS' ? (
        <div className="space-y-4">
          <div className="ql-seg inline-flex" role="group" aria-label={L('Payments workspace mode', 'পরিশোধ ও অগ্রিম বিভাগ')}>
            <button
              type="button"
              data-active={paymentsSubTab === 'PAYMENTS'}
              onClick={() => setPaymentsSubTab('PAYMENTS')}
              className="ql-seg-item"
            >
              {L('Supplier Payments', 'সরবরাহকারী পরিশোধ')}
            </button>
            <button
              type="button"
              data-active={paymentsSubTab === 'ADVANCES'}
              onClick={() => setPaymentsSubTab('ADVANCES')}
              className="ql-seg-item"
            >
              {L('Advances & Knock-Off', 'অগ্রিম ও বিল সমন্বয়')}
            </button>
          </div>
          {paymentsSubTab === 'PAYMENTS' ? (
            <PaymentsPanel
              key={approvalRequestId ?? 'supplier-payments'}
              approvalRequestId={approvalRequestId}
              companyId={companyId}
              refs={refs}
              seed={null}
              canPost={canPost}
              canReverse={canReverse}
              canApprove={canApprove}
              canViewReports={canViewReports}
              onChanged={onChanged}
            />
          ) : (
            <SupplierAdvancesPanel
              companyId={companyId}
              refs={refs}
              canPost={canPost}
              onChanged={onChanged}
            />
          )}
        </div>
      ) : null}

      <Suspense fallback={<Notice message={L('Loading purchase workspace…', 'ক্রয় কর্মক্ষেত্র লোড হচ্ছে…')} />}>
        {tab === 'AGEING' ? <AgeingAndStatementPanel companyId={companyId} refs={refs} /> : null}
        {tab === 'WITHHOLDING' ? <WithholdingPanel companyId={companyId} /> : null}
        {tab === 'TAX' ? <TaxPolicyPanel companyId={companyId} refs={refs} canManage={canManageSettings} /> : null}
      </Suspense>
    </div>
  );
}
