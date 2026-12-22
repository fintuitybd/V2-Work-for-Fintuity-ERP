import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SalesDocumentSummary, SalesTaxPolicy } from '../src/sales/api';
import {
  customerStatementOptions,
  customerStatementPath,
  salesDocumentPath,
  salesDocumentRedirect,
} from '../src/pages/sales/salesWorkstation';
import { receiptDestination } from '../src/pages/sales/DocumentDetailPanel';
import { createAppQueryClient } from '../src/query/queryClient';
import { salesCsv, salesSettlementLabel } from '../src/pages/sales/SalesDocumentsView';
import { effectiveSalesVatRate, salesAdjustmentFields } from '../src/pages/sales/InvoiceComposer';
import { postInlineSalesReceipt } from '../src/pages/sales/InlineReceiptDrawer';
import { resolveLegacyQueryRedirect, resolveNavigationPath } from '../src/shell/navigation';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/auth/api';
import { AuthProvider, createDemoMe } from '../src/auth/AuthContext';
import type { MeResponse } from '../src/auth/types';
import { VaultProvider } from '../src/context/VaultContext';
import type { StockMovement } from '../src/inventory/api';
import type { Item, Party, Warehouse } from '../src/masters/api';
import PayrollPage from '../src/pages/payroll/PayrollPage';
import { SalesSummarySection } from '../src/pages/sales/SalesSummarySection';
import type { SalesSummary } from '../src/sales/api';
import { emptyItemForm, ItemPanel } from '../src/pages/masters/ItemPanel';
import {
  PurchaseDetailPanel,
  buildPurchaseVoucherData,
  threeWayMatchBadge,
} from '../src/pages/purchases/PurchaseDetailPanel';
import { PurchaseFormPanel } from '../src/pages/purchases/PurchaseFormPanel';
import PurchasesPage, { GrnCreateBillAction, buildGrnLinesFromPo } from '../src/pages/purchases/PurchasesPage';
import type { PurchaseRefs } from '../src/pages/purchases/purchasesRefs';
import { StockLedgerPanel, commercialReversalOrigin } from '../src/pages/inventory/StockLedgerPanel';
import { apiErrorMessage } from '../src/pages/setup/setupUi';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import type { GoodsReceivedNote, PurchaseDocument, PurchaseOrder } from '../src/purchases/api';
import type { SetupAccount } from '../src/setup/api';

const DemoAuthProvider = AuthProvider as ComponentType<{
  demoModeOverride?: boolean;
  initialMe?: MeResponse;
  children?: ReactNode;
}>;
const DemoVaultProvider = VaultProvider as ComponentType<{
  demoMode: boolean;
  children?: ReactNode;
}>;

const COMPANY_ID = '00000000-0000-4000-8000-000000000001';
const PARTY_ID = '00000000-0000-4000-8000-000000000101';
const ITEM_ID = '00000000-0000-4000-8000-000000000201';
const WAREHOUSE_ID = '00000000-0000-4000-8000-000000000301';
const ACCOUNT_ID = '00000000-0000-4000-8000-000000000401';
const PO_ID = '00000000-0000-4000-8000-000000000501';
const PO_LINE_ID = '00000000-0000-4000-8000-000000000502';
const GRN_ID = '00000000-0000-4000-8000-000000000601';

function Providers({ children }: { children: ReactNode }) {
  return createElement(
    DemoAuthProvider,
    { demoModeOverride: true, initialMe: createDemoMe() },
    createElement(
      DemoVaultProvider,
      { demoMode: true },
      createElement(AppPreferencesProvider, {
        applyDocument: false,
        children: createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, children)),
      }),
    ),
  );
}

const SUPPLIER: Party = {
  id: PARTY_ID,
  companyId: COMPANY_ID,
  code: 'SUP-001',
  nameEn: 'Dhaka Cotton Mills Ltd.',
  nameBn: 'ঢাকা কটন মিলস লি.',
  type: 'SUPPLIER',
  bin: '001234567-0101',
  tin: '123456789012',
  addressEn: 'Tejgaon, Dhaka',
  addressBn: null,
  phone: null,
  email: null,
  creditDays: 30,
  creditLimitPoisha: '0',
  creditLimitBdt: '0.00',
  isWithholdingBuyer: false,
  isGovernment: false,
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const ITEM: Item = {
  id: ITEM_ID,
  companyId: COMPANY_ID,
  sku: 'RAW-YARN-01',
  hsCode: '5205.11',
  nameEn: 'Combed Cotton Yarn',
  nameBn: null,
  unit: 'kg',
  unitBn: 'কেজি',
  isStockItem: true,
  defaultTaxCategory: 'STANDARD_15',
  inventoryAccountId: ACCOUNT_ID,
  inventoryAccountCode: '1310',
  inventoryAccountName: 'Inventory',
  expenseAccountId: null,
  expenseAccountCode: null,
  expenseAccountName: null,
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const WAREHOUSE: Warehouse = {
  id: WAREHOUSE_ID,
  companyId: COMPANY_ID,
  branchId: null,
  branchCode: null,
  branchName: null,
  code: 'WH-MAIN',
  nameEn: 'Main Warehouse',
  nameBn: 'মূল গুদাম',
  address: 'Gazipur',
  status: 'ACTIVE',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const INVENTORY_ACCOUNT: SetupAccount = {
  id: ACCOUNT_ID,
  companyId: COMPANY_ID,
  code: '1310',
  nameEn: 'Inventory',
  nameBn: 'মজুদ পণ্য',
  accountType: 'ASSET',
  subCategory: 'CURRENT_ASSET',
  ifrsCategory: 'NA_BALANCE_SHEET',
  parentId: null,
  parentCode: null,
  controlSubledger: 'NONE',
  currency: 'BDT',
  taxMapping: {},
  isActive: true,
  isControl: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const PURCHASE_REFS: PurchaseRefs = {
  suppliers: [SUPPLIER],
  items: [ITEM],
  branches: [],
  warehouses: [WAREHOUSE],
  accounts: [INVENTORY_ACCOUNT],
  bankAccounts: [],
};

function makePo(overrides: Partial<PurchaseOrder> = {}): PurchaseOrder {
  return {
    id: PO_ID,
    companyId: COMPANY_ID,
    branchId: null,
    partyId: PARTY_ID,
    partyNameEn: SUPPLIER.nameEn,
    poNumber: 'PO-2026-0001',
    orderDate: '2026-06-01',
    expectedDeliveryDate: '2026-06-05',
    status: 'RECEIVED',
    subtotalPoisha: '100000',
    subtotalBdt: '1,000.00',
    vatPoisha: '15000',
    vatBdt: '150.00',
    totalPoisha: '115000',
    totalBdt: '1,150.00',
    notes: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    lines: [
      {
        id: PO_LINE_ID,
        lineNo: 1,
        itemId: ITEM_ID,
        descriptionEn: 'Combed Cotton Yarn',
        unit: 'kg',
        quantityOrdered: '10.0000',
        quantityReceived: '10.0000',
        quantityBilled: '0.0000',
        unitPricePoisha: '10000',
        unitPriceBdt: '100.00',
        vatRateBps: 1500,
        lineTotalPoisha: '115000',
        lineTotalBdt: '1,150.00',
      },
    ],
    ...overrides,
  };
}

function makeGrn(overrides: Partial<GoodsReceivedNote> = {}): GoodsReceivedNote {
  return {
    id: GRN_ID,
    companyId: COMPANY_ID,
    poId: PO_ID,
    partyId: PARTY_ID,
    partyNameEn: SUPPLIER.nameEn,
    warehouseId: WAREHOUSE_ID,
    grnNumber: 'GRN-2026-0001',
    receivedDate: '2026-06-03',
    supplierChallanNo: 'CH-100',
    status: 'RECEIVED',
    notes: null,
    createdAt: '2026-06-03T00:00:00.000Z',
    lines: [
      {
        id: '00000000-0000-4000-8000-000000000602',
        poLineId: PO_LINE_ID,
        itemId: ITEM_ID,
        unit: 'kg',
        quantityReceived: '10.0000',
        quantityAccepted: '10.0000',
        quantityRejected: '0.0000',
        unitCostPoisha: '10000',
        unitCostBdt: '100.00',
      },
    ],
    ...overrides,
  };
}

function makePurchaseDoc(overrides: Partial<PurchaseDocument> = {}): PurchaseDocument {
  return {
    id: '00000000-0000-4000-8000-000000000701',
    companyId: COMPANY_ID,
    branchId: null,
    branchCode: null,
    branchName: null,
    docType: 'PURCHASE_BILL',
    status: 'DRAFT',
    documentNo: null,
    poId: PO_ID,
    grnId: GRN_ID,
    supplierInvoiceNo: 'INV-900',
    supplierInvoiceDate: '2026-06-04',
    supplierMushak63Serial: 'M63-2026-01',
    supplierMushak63Date: '2026-06-04',
    reverseChargeChallanReference: null,
    attachmentReference: null,
    partyId: PARTY_ID,
    partyCode: SUPPLIER.code,
    partyNameEn: SUPPLIER.nameEn,
    partyNameBn: SUPPLIER.nameBn,
    supplierBin: SUPPLIER.bin,
    supplierTin: SUPPLIER.tin,
    supplierTinMissing: false,
    docDate: '2026-06-04',
    dueDate: '2026-07-04',
    paymentTermsDays: 30,
    currency: 'BDT',
    narrationEn: 'Yarn purchase against PO/GRN',
    narrationBn: null,
    paymentMethod: 'BANK',
    vdsApplicable: true,
    tdsNature: 'SUPPLY_OF_GOODS',
    withholdingEntity: true,
    subtotalPoisha: '100000',
    subtotalBdt: '1,000.00',
    discountPoisha: '0',
    discountBdt: '0.00',
    vatPoisha: '15000',
    vatBdt: '150.00',
    supplierVatPoisha: '15000',
    supplierVatBdt: '150.00',
    reverseChargeVatPoisha: '0',
    reverseChargeVatBdt: '0.00',
    vatClaimablePoisha: '15000',
    vatClaimableBdt: '150.00',
    vatDisallowedPoisha: '0',
    vatDisallowedBdt: '0.00',
    costPoisha: '100000',
    costBdt: '1,000.00',
    grossPoisha: '115000',
    grossBdt: '1,150.00',
    vdsPoisha: '15000',
    vdsBdt: '150.00',
    tdsPoisha: '3000',
    tdsBdt: '30.00',
    netPayablePoisha: '97000',
    netPayableBdt: '970.00',
    taxPackVersion: 'bd-2026-v1',
    taxDecisionState: 'CLAIMABLE',
    taxSnapshot: {},
    journalId: null,
    journalNumber: null,
    journalStatus: null,
    reversalJournalId: null,
    createdBy: '00000000-0000-4000-8000-000000000099',
    createdByName: 'Officer',
    approvedAt: null,
    approvedBy: null,
    approvedByName: null,
    approvalRequired: false,
    postedAt: null,
    postedBy: null,
    postedByName: null,
    reversedAt: null,
    reversedBy: null,
    reversedByName: null,
    createdAt: '2026-06-04T00:00:00.000Z',
    updatedAt: '2026-06-04T00:00:00.000Z',
    apOutstandingPoisha: '115000',
    apOutstandingBdt: '1,150.00',
    hasMushak63: true,
    lines: [
      {
        id: '00000000-0000-4000-8000-000000000702',
        lineNo: 1,
        itemId: ITEM_ID,
        itemSku: ITEM.sku,
        itemName: ITEM.nameEn,
        descriptionEn: 'Combed Cotton Yarn',
        descriptionBn: null,
        quantity: '10.0000',
        unit: 'kg',
        unitPricePoisha: '10000',
        unitPriceBdt: '100.00',
        discountPoisha: '0',
        discountBdt: '0.00',
        taxCategory: 'STANDARD_15',
        accountId: ACCOUNT_ID,
        accountCode: '1310',
        accountName: 'Inventory',
        warehouseId: WAREHOUSE_ID,
        warehouseCode: WAREHOUSE.code,
        warehouseName: WAREHOUSE.nameEn,
        stockMovementId: null,
        lineBasePoisha: '100000',
        lineBaseBdt: '1,000.00',
        vatPoisha: '15000',
        vatBdt: '150.00',
        vatClaimablePoisha: '15000',
        vatClaimableBdt: '150.00',
        vatDisallowedPoisha: '0',
        vatDisallowedBdt: '0.00',
        costPoisha: '100000',
        costBdt: '1,000.00',
        supplierPayablePoisha: '115000',
        supplierPayableBdt: '1,150.00',
        taxRateBps: 1500,
        vdsRateBps: 1500,
        taxRuleId: null,
        taxDecisionState: 'CLAIMABLE',
      },
    ],
    events: [],
    ...overrides,
  };
}

function makeMovement(
  overrides: Partial<StockMovement> & { sourceDocId?: string | null; journalSourceModule?: string | null } = {},
): StockMovement {
  return {
    id: '00000000-0000-4000-8000-000000000801',
    companyId: COMPANY_ID,
    commandId: '00000000-0000-4000-8000-000000000802',
    movementNo: 1,
    movementType: 'GRN_RECEIPT',
    movementDate: '2026-06-04',
    itemId: ITEM_ID,
    itemSku: ITEM.sku,
    itemName: ITEM.nameEn,
    unit: 'kg',
    warehouseId: WAREHOUSE_ID,
    warehouseCode: WAREHOUSE.code,
    warehouseName: WAREHOUSE.nameEn,
    quantity: '10.0000',
    unitCostPoisha: '10000',
    unitCostBdt: '100.00',
    valuePoisha: '100000',
    valueBdt: '1,000.00',
    balanceAfterQuantity: '10.0000',
    balanceAfterValuePoisha: '100000',
    balanceAfterValueBdt: '1,000.00',
    sourceType: 'GRN',
    sourceRef: 'GRN-MANUAL-1',
    journalId: null,
    journalNumber: 'JV-2026-0001',
    reversalOfMovementId: null,
    reversalReason: null,
    isReversed: false,
    negativeStockOverride: false,
    overrideReason: null,
    createdBy: '00000000-0000-4000-8000-000000000099',
    createdByName: 'Operator',
    createdAt: '2026-06-04T00:00:00.000Z',
    ...overrides,
  };
}

describe('bilingual API error mapping (apiErrorMessage)', () => {
  const domainCodes = [
    'GRN_ALREADY_BILLED',
    'GRN_EXCEEDS_PO_QUANTITY',
    'PURCHASE_THREE_WAY_MATCH_FAILED',
    'STOCK_COMMERCIAL_REVERSAL_FORBIDDEN',
    'BANK_GL_CHANGE_RESTRICTED',
    'INVALID_WEBHOOK_SIGNATURE',
    'WEBHOOK_SECRET_NOT_CONFIGURED',
    'MFS_WEBHOOK_SECRET_NOT_CONFIGURED',
    'IDEMPOTENCY_KEY_REUSED',
  ];

  it.each(domainCodes)('maps %s cleanly in bn-BD while preserving English server details', (code) => {
    const err = new ApiError(409, code, `Server detail for ${code}`);
    expect(apiErrorMessage(err, 'en-BD')).toBe(`Server detail for ${code}`);
    const bn = apiErrorMessage(err, 'bn-BD');
    expect(bn.length).toBeGreaterThan(10);
    expect(bn).not.toBe(`Server detail for ${code}`);
    expect(bn).toMatch(/[\u0980-\u09FF]/);
  });

  it('preserves ApiError and Error fallback behavior for unknown errors', () => {
    const unknownApi = new ApiError(400, 'SOME_OTHER_CODE', 'Custom backend error');
    expect(apiErrorMessage(unknownApi, 'bn-BD')).toBe('Custom backend error');
    expect(apiErrorMessage(new Error('Plain JS error'), 'bn-BD')).toBe('Plain JS error');
    expect(apiErrorMessage('opaque-failure', 'en-BD')).toBe('The request could not be completed.');
    expect(apiErrorMessage('opaque-failure', 'bn-BD')).toBe('অনুরোধটি সম্পন্ন করা যায়নি।');
  });
});

describe('purchases 3-way match, GRN guardrails & Mushak 6.8 parity', () => {
  const L = (en: string) => en;

  it('hardens threeWayMatchBadge across GRN status and line quantity/price variance', () => {
    const po = makePo();
    const receivedGrn = makeGrn({ status: 'RECEIVED' });
    const billedGrn = makeGrn({ status: 'BILLED' });
    const cancelledGrn = makeGrn({ status: 'CANCELLED' });

    expect(threeWayMatchBadge(null, null, makePurchaseDoc({ poId: null, grnId: null }), L).label).toBe(
      'Direct Bill (No PO/GRN)',
    );

    const draftLine = makePurchaseDoc().lines[0]!;
    for (const altered of [{ unit: 'box' }, { itemId: 'unexpected-item' }]) {
      const mismatched = makePurchaseDoc({ lines: [{ ...draftLine, ...altered }] });
      expect(threeWayMatchBadge(po, receivedGrn, mismatched, L).label).toBe('3-Way Variance');
    }

    const matched = threeWayMatchBadge(po, receivedGrn, makePurchaseDoc(), L);
    expect(matched.label).toBe('3-Way Match Preview');
    expect(matched.className).toContain('ql-badge-info');

    const draftOnBilledGrn = threeWayMatchBadge(po, billedGrn, makePurchaseDoc({ status: 'DRAFT' }), L);
    expect(draftOnBilledGrn.label).toContain('GRN Already Billed');
    expect(draftOnBilledGrn.className).toContain('ql-badge-warning');

    const postedOnBilledGrn = threeWayMatchBadge(
      po,
      billedGrn,
      makePurchaseDoc({ status: 'POSTED', documentNo: 'BILL-1' }),
      L,
    );
    expect(postedOnBilledGrn.label).toBe('3-Way Matched');

    const onCancelledGrn = threeWayMatchBadge(po, cancelledGrn, makePurchaseDoc(), L);
    expect(onCancelledGrn.label).toContain('GRN Cancelled');
    expect(onCancelledGrn.className).toContain('ql-badge-danger');

    // Lower total gross than PO total, yet line quantity exceeds GRN accepted quantity (8 vs 10)
    const partialGrn = makeGrn({
      lines: [{ ...makeGrn().lines[0]!, quantityReceived: '8.0000', quantityAccepted: '8.0000' }],
    });
    const lineQtyVariance = threeWayMatchBadge(
      po,
      partialGrn,
      makePurchaseDoc({ grossPoisha: '90000', grossBdt: '900.00' }),
      L,
    );
    expect(lineQtyVariance.label).toBe('3-Way Variance');
    expect(lineQtyVariance.className).toContain('ql-badge-warning');

    // Unit price exceeds PO unit price even with lower quantity
    const baseDoc = makePurchaseDoc();
    const priceVarianceDoc = makePurchaseDoc({
      grossPoisha: '60000',
      lines: [{ ...baseDoc.lines[0]!, quantity: '5.0000', unitPricePoisha: '12000' }],
    });
    expect(threeWayMatchBadge(po, receivedGrn, priceVarianceDoc, L).label).toBe('3-Way Variance');
  });

  it('uses Increasing Adjustment for Mushak 6.8 Debit Note in detail voucher and form GL preview', () => {
    const debitNote = makePurchaseDoc({
      docType: 'DEBIT_NOTE',
      documentNo: 'DN-2026-0001',
      mushak68Number: 'M68-2026-0001',
      debitReason: 'Defective yarn batch',
      poId: null,
      grnId: null,
    });
    const voucher = buildPurchaseVoucherData(debitNote, { legalName: 'Test Co', bin: null, tin: null });
    expect(voucher.kind).toBe('MUSHAK_6_8');
    const vatLine = voucher.glLines?.find((line) => line.accountCode === '1140');
    expect(vatLine?.accountName).toBe('Input VAT Increasing Adjustment (Mushak 6.8)');
    expect(vatLine?.accountName).not.toContain('Decreasing');

    const detailHtml = renderToString(
      createElement(
        Providers,
        null,
        createElement(PurchaseDetailPanel, {
          companyId: COMPANY_ID,
          documentId: debitNote.id,
          canPost: true,
          canReverse: true,
          canApprove: true,
          canEdit: true,
          onEdit: () => undefined,
          onChanged: () => undefined,
          onBack: () => undefined,
          initialDocument: makePurchaseDoc({ status: 'DRAFT' }),
          initialPo: makePo(),
          initialGrn: makeGrn({ status: 'BILLED' }),
        }),
      ),
    );
    expect(detailHtml).toContain('3-Way Variance (GRN Already Billed)');
    expect(detailHtml).toContain('GRN-2026-0001');
    expect(detailHtml).not.toContain('undefined');

    const formHtml = renderToString(
      createElement(
        Providers,
        null,
        createElement(PurchaseFormPanel, {
          companyId: COMPANY_ID,
          refs: PURCHASE_REFS,
          docType: 'DEBIT_NOTE',
          initialDocument: debitNote,
          defaultGlDrawerOpen: true,
          onSaved: () => undefined,
          onCancel: () => undefined,
        }),
      ),
    );
    expect(formHtml).toContain('Mushak 6.8');
    expect(formHtml).toContain('Input VAT Increasing Adj. (Mushak 6.8)');
    expect(formHtml).not.toContain('Input VAT Decreasing Adj.');
  });

  it('caps GRN lines to remaining PO unreceived quantity and disables Create Bill on BILLED GRNs', () => {
    const partialPo = makePo({
      lines: [
        {
          ...makePo().lines[0]!,
          id: 'po-line-1',
          quantityOrdered: '10.0000',
          quantityReceived: '4.0000',
        },
        {
          ...makePo().lines[0]!,
          id: 'po-line-2',
          lineNo: 2,
          quantityOrdered: '5.0000',
          quantityReceived: '5.0000',
        },
      ],
    });
    const partialResult = buildGrnLinesFromPo(partialPo, ITEM_ID);
    expect(partialResult.hasRemainingQuantity).toBe(true);
    expect(partialResult.lines).toHaveLength(1);
    expect(partialResult.lines[0]!.poLineId).toBe('po-line-1');
    expect(partialResult.lines[0]!.quantityReceived).toBe('6');
    expect(partialResult.lines[0]!.quantityAccepted).toBe('6');

    const fullPo = makePo({
      lines: [{ ...makePo().lines[0]!, quantityOrdered: '10.0000', quantityReceived: '10.0000' }],
    });
    const fullResult = buildGrnLinesFromPo(fullPo, ITEM_ID);
    expect(fullResult.hasRemainingQuantity).toBe(false);
    expect(fullResult.lines[0]!.quantityReceived).toBe('0');
    expect(fullResult.lines[0]!.quantityAccepted).toBe('0');

    const billedHtml = renderToString(
      createElement(GrnCreateBillAction, {
        grn: makeGrn({ status: 'BILLED' }),
        L,
        onCreateBill: () => undefined,
      }),
    );
    expect(billedHtml).toContain('Already billed');
    expect(billedHtml).toContain('disabled=""');

    const receivedHtml = renderToString(
      createElement(GrnCreateBillAction, {
        grn: makeGrn({ status: 'RECEIVED' }),
        L,
        onCreateBill: () => undefined,
      }),
    );
    expect(receivedHtml).not.toContain('Already billed');
    expect(receivedHtml).not.toContain('disabled=""');

    const pageHtml = renderToString(createElement(Providers, null, createElement(PurchasesPage)));
    expect(pageHtml).toContain('aria-label="Loading purchases"');
    expect(pageHtml).not.toContain('undefined');
  });
});

describe('inventory commercial-movement reversal UX (StockLedgerPanel)', () => {
  it('flags commercial and manufacturing movements while keeping manual movements reversible', () => {
    const mfg = makeMovement({
      id: 'mov-mfg',
      commandId: 'cmd-mfg',
      sourceType: 'MANUFACTURING',
      sourceRef: 'BATCH-01',
    });
    const commSales = makeMovement({
      id: 'mov-sales-row',
      commandId: 'doc-sales-1',
      sourceType: 'SALES',
      sourceRef: 'INV-2026-0001',
      sourceDocId: 'doc-sales-1',
    });
    const commGrn = makeMovement({
      id: 'mov-grn-row',
      commandId: 'doc-bill-1',
      sourceType: 'GRN',
      sourceRef: 'BILL-2026-0001',
      sourceDocId: 'doc-bill-1',
    });
    const manualIssue = makeMovement({
      id: 'mov-manual-issue',
      commandId: 'cmd-manual-issue',
      movementType: 'ISSUE',
      sourceType: 'SALES',
      sourceRef: 'MANUAL-ISSUE-1',
      sourceDocId: 'mov-manual-issue',
    });
    const manualTransfer = makeMovement({
      id: 'mov-manual-xfer',
      commandId: 'cmd-manual-xfer',
      movementType: 'TRANSFER_OUT',
      sourceType: 'TRANSFER',
      sourceRef: 'XFER-1',
    });

    expect(commercialReversalOrigin(mfg)).toBe('MANUFACTURING');
    expect(commercialReversalOrigin(commSales)).toBe('SALES');
    expect(commercialReversalOrigin(commGrn)).toBe('PURCHASES');
    expect(commercialReversalOrigin(manualIssue)).toBeNull();
    expect(commercialReversalOrigin(manualTransfer)).toBeNull();

    const html = renderToString(
      createElement(
        Providers,
        null,
        createElement(StockLedgerPanel, {
          companyId: COMPANY_ID,
          refs: { accounts: [INVENTORY_ACCOUNT], items: [ITEM], warehouses: [WAREHOUSE] },
          canDispatch: true,
          canOverride: true,
          refreshKey: 0,
          onChanged: () => undefined,
          initialEntries: [mfg, commSales, commGrn, manualIssue],
        }),
      ),
    );
    expect(html).toContain('Reverse in Manufacturing');
    expect(html).toContain('Reverse in Sales');
    expect(html).toContain('Reverse in Purchases');
    // Only the manual movement renders an interactive Reverse button
    const reverseButtonCount = html.match(/<button[^>]*>.*?Reverse<\/button>/g)?.length ?? 0;
    expect(reverseButtonCount).toBe(1);
    expect(html).not.toContain('undefined');
  });
});

describe('payroll Section 86 copy & render smoke (PayrollPage)', () => {
  it('renders Wave 7B Section 86 recurring 12x + marginal OT/bonus guidance without undefined', () => {
    const html = renderToString(createElement(Providers, null, createElement(PayrollPage)));
    expect(html.length).toBeGreaterThan(500);
    expect(html).toContain('Section 86 TDS annualises recurring monthly pay (Basic + allowances) by 12x');
    expect(html).toContain('never 12x annualising overtime');
    expect(html).not.toContain('undefined');
  });
});

describe('service_sme pilot scope UI defaults & retry guards', () => {
  it('defaults ItemPanel new item form isStockItem to false under service_sme and true under full scope', () => {
    expect(emptyItemForm('service_sme').isStockItem).toBe(false);
    expect(emptyItemForm('full').isStockItem).toBe(true);
    expect(emptyItemForm().isStockItem).toBe(true);

    const smeMe: MeResponse = {
      ...createDemoMe(),
      pilotScopeProfile: 'service_sme',
    };
    const html = renderToString(
      createElement(
        DemoAuthProvider,
        { demoModeOverride: true, initialMe: smeMe },
        createElement(
          DemoVaultProvider,
          { demoMode: true },
          createElement(AppPreferencesProvider, {
            applyDocument: false,
            children: createElement(MemoryRouter, null, createElement(ItemPanel)),
          }),
        ),
      ),
    );
    expect(html.length).toBeGreaterThan(200);
    expect(html).not.toContain('undefined');
  });
});

describe('SalesSummarySection degraded error & server KPI rendering', () => {
  it('renders an explicit role="alert" error banner on 500 failure and never renders 0.00 / ৳ 0.00 KPI cards', () => {
    const html = renderToString(
      createElement(
        Providers,
        null,
        createElement(SalesSummarySection, {
          summary: null,
          loading: false,
          error: 'Internal server error (HTTP 500)',
          locale: 'en-BD',
          onRetry: () => undefined,
        }),
      ),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('Internal server error (HTTP 500)');
    expect(html).toContain('Retry');
    expect(html).not.toContain('0.00');
    expect(html).not.toContain('৳ 0.00');
  });

  it('renders 120 open invoices and formatted BDT KPIs directly from server SalesSummary', () => {
    const summary: SalesSummary = {
      overdueAsOf: '2026-12-01',
      openInvoiceCount: 120,
      outstandingPoisha: '12000000',
      outstandingBdt: '120000.00',
      overdueInvoiceCount: 20,
      overduePoisha: '2000000',
      overdueBdt: '20000.00',
      postedReceiptCount: 2,
      collectedPoisha: '100000',
      collectedBdt: '1000.00',
      draftInvoiceCount: 3,
      quotationCount: 4,
      draftAndQuotationPoisha: '150000',
      draftAndQuotationBdt: '1500.00',
      totalDocumentCount: 129,
    };
    const html = renderToString(
      createElement(
        Providers,
        null,
        createElement(SalesSummarySection, {
          summary,
          loading: false,
          error: null,
          locale: 'en-BD',
          onRetry: () => undefined,
        }),
      ),
    );
    expect(html).toContain('120');
    expect(html).toContain('1,20,000.00');
    expect(html).toContain('20,000.00');
    expect(html).toContain('1,000.00');
    expect(html).toContain('1,500.00');
    expect(html).not.toContain('role="alert"');
  });

  it('renders skeleton cards while summary is loading and shows within-terms note when overdueInvoiceCount is 0', () => {
    const loadingHtml = renderToString(
      createElement(
        Providers,
        null,
        createElement(SalesSummarySection, {
          summary: null,
          loading: true,
          error: null,
          locale: 'en-BD',
          onRetry: () => undefined,
        }),
      ),
    );
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('ql-skeleton');
    expect(loadingHtml).not.toContain('0.00');
    expect(loadingHtml).not.toContain('৳ 0.00');

    const zeroOverdueSummary: SalesSummary = {
      overdueAsOf: '2026-12-01',
      openInvoiceCount: 5,
      outstandingPoisha: '500000',
      outstandingBdt: '5000.00',
      overdueInvoiceCount: 0,
      overduePoisha: '0',
      overdueBdt: '0.00',
      postedReceiptCount: 1,
      collectedPoisha: '100000',
      collectedBdt: '1000.00',
      draftInvoiceCount: 0,
      quotationCount: 0,
      draftAndQuotationPoisha: '0',
      draftAndQuotationBdt: '0.00',
      totalDocumentCount: 6,
    };
    const zeroOverdueHtml = renderToString(
      createElement(
        Providers,
        null,
        createElement(SalesSummarySection, {
          summary: zeroOverdueSummary,
          loading: false,
          error: null,
          locale: 'en-BD',
          onRetry: () => undefined,
        }),
      ),
    );
    expect(zeroOverdueHtml).toContain('All open invoices within terms');
  });
});

describe('Sales workstation contracts', () => {
  it('retries an ambiguous partial receipt with the same key and starts a new key after success', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('Connection reset after submitting'))
      .mockResolvedValueOnce(Response.json({ receipt: { id: 'first' }, replayed: true }))
      .mockResolvedValueOnce(Response.json({ receipt: { id: 'second' }, replayed: false }));
    const pending = { current: null };
    const input = {
      receiptDate: '2026-12-15',
      partyId: 'customer',
      bankAccountId: 'bank',
      amount: '10.00',
      allocations: [{ documentId: 'invoice', amount: '10.00' }],
    };
    await expect(postInlineSalesReceipt(pending, 'company', input)).rejects.toThrow();
    expect(pending.current).not.toBeNull();
    expect(await postInlineSalesReceipt(pending, 'company', input)).toEqual({ id: 'first' });
    expect(pending.current).toBeNull();
    expect(await postInlineSalesReceipt(pending, 'company', input)).toEqual({ id: 'second' });
    const keys = fetch.mock.calls.map(([, options]) => new Headers(options?.headers).get('idempotency-key'));
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('preserves original invoice and reason when editing debit-note drafts', () => {
    expect(salesAdjustmentFields('DEBIT_NOTE', 'invoice-1', '  Corrected price  ')).toEqual({
      originalDocumentId: 'invoice-1',
      creditReason: 'Corrected price',
    });
    expect(salesAdjustmentFields('SALES_INVOICE', 'invoice-1', 'ignore')).toEqual({
      originalDocumentId: null,
      creditReason: null,
    });
  });

  it('carries the exact customer into the statement query, even outside the list page', async () => {
    const customer = 'different-customer-101';
    const path = customerStatementPath(customer);
    const customerFromUrl = new URL(path, 'https://example.test').searchParams.get('customer')!;
    const statement = { partyId: customer, partyNameEn: 'Exact customer', lines: [] };
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ statement }));
    const client = createAppQueryClient();
    try {
      expect(
        await client.fetchQuery(customerStatementOptions('company-1', customerFromUrl, '2026-01-01', '2026-12-31')),
      ).toEqual(statement);
      expect(String(fetch.mock.calls[0]?.[0])).toContain(
        '/companies/company-1/sales/customer-statement?partyId=different-customer-101',
      );
      expect(customerStatementOptions('company-1', '', '', '').enabled).toBe(false);
    } finally {
      client.clear();
    }
  });

  it('canonicalizes unmatched document types without moving debit notes out of invoices', () => {
    expect(salesDocumentRedirect({ id: 'credit-1', docType: 'CREDIT_NOTE' }, '/app/sales/invoices/credit-1')).toBe(
      '/app/sales/credit-notes/credit-1',
    );
    expect(salesDocumentRedirect({ id: 'quote-1', docType: 'SALES_QUOTATION' }, '/app/sales/invoices/quote-1')).toBe(
      '/app/sales/quotes/quote-1',
    );
    expect(salesDocumentRedirect({ id: 'debit-1', docType: 'DEBIT_NOTE' }, '/app/sales/invoices/debit-1')).toBeNull();
  });

  it('waits for usable payment-account results before routing receipt entry', () => {
    expect(receiptDestination('pending', [])).toBeNull();
    expect(receiptDestination('error', [{ status: 'ACTIVE' }])).toBeNull();
    expect(receiptDestination('ready', [{ status: 'INACTIVE' }])).toBe('receipts');
    expect(receiptDestination('ready', [{ status: 'ACTIVE' }])).toBe('inline');
  });

  it('keeps debit notes on the canonical invoice detail route and resolves retained Sales routes', () => {
    expect(salesDocumentPath({ docType: 'DEBIT_NOTE', id: 'note-1' })).toBe('/app/sales/invoices/note-1');
    for (const route of [
      '/app/sales/invoices/note-1/edit',
      '/app/sales/orders/order-1',
      '/app/sales/quotes/quote-1',
      '/app/sales/vat-register',
      '/app/sales/tax-policy',
    ]) {
      expect(resolveNavigationPath(route)?.section.key).toBe('SALES');
    }
    expect(resolveLegacyQueryRedirect('/app/sales', '?tab=QUOTATIONS')).toBe('/app/sales/quotes');
    expect(resolveLegacyQueryRedirect('/app/sales', '?tab=VAT')).toBe('/app/sales/vat-register');
    expect(resolveLegacyQueryRedirect('/app/sales/credit-notes', '?document=old-credit&company=alpha')).toBe(
      '/app/sales/credit-notes/old-credit?company=alpha',
    );
    expect(resolveLegacyQueryRedirect('/app/sales', '?document=old-quote&tab=QUOTATIONS')).toBe(
      '/app/sales/quotes/old-quote',
    );
  });

  it('uses current balances and due dates for status rather than treating missing data as paid', () => {
    const row = { status: 'POSTED', dueDate: '2026-12-07', outstandingPoisha: '1' } as SalesDocumentSummary;
    expect(salesSettlementLabel(row, '2026-12-07')).toBe('AWAITING_PAYMENT');
    expect(salesSettlementLabel(row, '2026-12-08')).toBe('OVERDUE');
    expect(salesSettlementLabel({ ...row, outstandingPoisha: '0' }, '2026-12-08')).toBe('PAID');
    expect(salesSettlementLabel({ ...row, outstandingPoisha: null }, '2026-12-08')).toBe('POSTED');
  });

  it('escapes exported cells and uses the configured VAT rate within its effective dates', () => {
    const row = {
      documentNo: 'INV-1',
      partyNameEn: '=customer("name")',
      docDate: '2026-12-08',
      dueDate: '2026-12-15',
      grossBdt: '117.25',
      outstandingBdt: '117.25',
      status: 'POSTED',
    } as SalesDocumentSummary;
    expect(salesCsv([row], ['Doc', 'Party', 'Date', 'Due', 'Total', 'Open', 'Status'])).toContain(
      `"INV-1","'=customer(""name"")","2026-12-08","2026-12-15","117.25"`,
    );
    const policy = {
      pack: {
        effectiveFrom: '2026-12-05',
        categories: { STANDARD_15: { rateBps: 1725, effectiveFrom: '2026-12-07', effectiveTo: '2026-12-12' } },
      },
    } as unknown as SalesTaxPolicy;
    expect(effectiveSalesVatRate(policy, 'STANDARD_15', '2026-12-06')).toBeNull();
    expect(effectiveSalesVatRate(policy, 'STANDARD_15', '2026-12-07')).toBe(1725);
    expect(effectiveSalesVatRate(policy, 'STANDARD_15', '2026-12-12')).toBe(1725);
    expect(effectiveSalesVatRate(policy, 'STANDARD_15', '2026-12-13')).toBeNull();
    expect(effectiveSalesVatRate(policy, 'EXEMPT', '2026-12-07')).toBeNull();
  });
});
