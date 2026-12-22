import { API_BASE, ApiError, apiRequest } from '../auth/api';

export type ReportReviewStatus = 'PENDING_ACCOUNTANT_REVIEW' | 'PENDING_TAX_COUNSEL' | 'APPROVED';

export interface ReportTemplate {
  key: string;
  version: string;
  reviewStatus: ReportReviewStatus;
  source: string;
  labelEn: string;
  labelBn: string;
  filingClaim: false;
}

export interface ReportScope {
  companyId: string;
  companyName: string;
  companyBin: string | null;
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
  branchScope: 'ALL' | 'UNASSIGNED' | 'BRANCH';
  periodId: string | null;
  periodCode: string | null;
  from: string | null;
  to: string | null;
  asOf: string | null;
  comparativeFrom: string | null;
  comparativeTo: string | null;
  comparativeAsOf: string | null;
  labelEn: string;
  labelBn: string;
  comparativeLabelEn: string | null;
  comparativeLabelBn: string | null;
}

export interface ReportCheck {
  key: string;
  labelEn: string;
  labelBn: string;
  passed: boolean;
  blocksExport: boolean;
  differencePoisha: string | null;
  detailEn: string;
  detailBn: string;
}

export interface ReportLine {
  accountId: string | null;
  accountCode: string | null;
  accountNameEn: string;
  accountNameBn: string | null;
  amountPoisha: string;
  comparativePoisha: string;
  kind: 'ACCOUNT' | 'DERIVED';
  note: string | null;
  noteRef?: string | null;
}

export interface StatementDrillDownTarget {
  accountId?: string;
  accountCode?: string;
  accountScope?: 'profit' | 'equity';
  noteRef?: string;
  title?: string;
  evidencePeriod?: 'opening' | 'closing';
  sourceLedger?: boolean;
}

export interface ReportSection {
  key: string;
  titleEn: string;
  titleBn: string;
  lines: ReportLine[];
  totalPoisha: string;
  comparativeTotalPoisha: string;
}

export interface ReportEnvelope {
  reportKey: string;
  titleEn: string;
  titleBn: string;
  scope: ReportScope;
  basis: string;
  reviewStatus: ReportReviewStatus;
  template: ReportTemplate;
  checks: ReportCheck[];
  canExport: boolean;
  generatedAt: string;
}

export interface ProfitAndLossReport extends ReportEnvelope {
  sections: ReportSection[];
  totals: Record<string, string>;
}

export interface BalanceSheetReport extends ReportEnvelope {
  sections: ReportSection[];
  totals: Record<string, string>;
}

export interface CashFlowReport extends ReportEnvelope {
  method: 'DIRECT';
  sections: ReportSection[];
  cashAccountIds: string[];
  cashAccountCodes: string[];
  openingCashPoisha: string;
  closingCashPoisha: string;
  netChangePoisha: string;
  openingCashComparativePoisha: string;
  closingCashComparativePoisha: string;
  netChangeComparativePoisha: string;
}

export interface ChangesInEquityRow {
  key: string;
  labelEn: string;
  labelBn: string;
  shareCapitalPoisha: string;
  retainedEarningsPoisha: string;
  reservesPoisha: string;
  totalPoisha: string;
  comparativeTotalPoisha: string;
  kind: string;
  accountId: string | null;
}

export interface ChangesInEquityReport extends ReportEnvelope {
  rows: ChangesInEquityRow[];
  openingEquityPoisha: string;
  profitForPeriodPoisha: string;
  ownerMovementsPoisha: string;
  closingEquityPoisha: string;
  comparativeClosingEquityPoisha: string;
}

export interface TrialBalanceReport extends ReportEnvelope {
  trialBalance: {
    from: string;
    to: string;
    balanced: boolean;
    rows: Array<{
      accountId: string;
      accountCode: string;
      accountNameEn: string;
      accountNameBn: string | null;
      accountType: string;
      subCategory: string;
      openingDebitPoisha: string;
      openingCreditPoisha: string;
      periodDebitPoisha: string;
      periodCreditPoisha: string;
      closingDebitPoisha: string;
      closingCreditPoisha: string;
    }>;
    totals: Record<string, string>;
  };
}

export interface GeneralLedgerReport extends ReportEnvelope {
  accountId: string;
  accountCode: string;
  accountNameEn: string;
  accountNameBn: string | null;
  openingNetPoisha: string;
  closingNetPoisha: string;
  lines: Array<{
    journalId: string;
    journalNumber: string | null;
    postingDate: string;
    status: string;
    sourceModule: string;
    narration: string;
    lineNo: number;
    debitPoisha: string;
    creditPoisha: string;
    runningNetPoisha: string;
    memo: string | null;
    reversalJournalNumber: string | null;
  }>;
}

export interface VatRegisterLine {
  documentId: string;
  documentNo: string | null;
  statutorySerial: string | null;
  documentType: string;
  documentDate: string;
  partyNameEn: string;
  partyBin: string | null;
  description: string;
  lineNo: number;
  quantity?: string;
  unit?: string;
  unitPricePoisha?: string;
  sdRateBps?: number;
  sdPoisha?: string;
  taxCategory: string;
  rateBps: number;
  basePoisha: string;
  vatPoisha: string;
  claimablePoisha: string;
  disallowedPoisha: string;
}

export interface VatRegisterReport extends ReportEnvelope {
  direction: 'SALES' | 'PURCHASES';
  rows: VatRegisterLine[];
  lineCount: number;
  totals: Record<string, string>;
  summaryByCategory: Array<Record<string, string | number>>;
  page: number;
  pageSize: number;
}

export interface Mushak65Transfer {
  id: string;
  mushak65Serial: string;
  transferDate: string;
  sourceWarehouseId: string;
  sourceWarehouseCode: string;
  sourceWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseCode: string;
  destinationWarehouseName: string;
  vehicleNo: string | null;
  notes: string | null;
  totalValuePoisha: string;
  createdAt: string;
}

export interface Mushak65Report extends ReportEnvelope {
  rows: Mushak65Transfer[];
  totalValuePoisha: string;
  lineCount: number;
}

export interface Mushak68Line {
  documentId: string;
  documentNo: string | null;
  debitNoteSerial: string;
  returnDate: string;
  originalInvoiceNo: string;
  originalMushak63Serial: string | null;
  partyId: string;
  partyCode: string;
  partyNameEn: string;
  partyBin: string | null;
  reason: string;
  basePoisha: string;
  vatPoisha: string;
}

export interface Mushak68Report extends ReportEnvelope {
  rows: Mushak68Line[];
  totalBasePoisha: string;
  totalVatPoisha: string;
  lineCount: number;
}

export interface Mushak610Line {
  documentId: string;
  direction: 'PURCHASE' | 'SALE';
  documentNo: string | null;
  challanSerial: string | null;
  issueDate: string;
  valuePoisha: string;
  vatPoisha: string;
  counterpartyName: string;
  counterpartyAddress: string | null;
  counterpartyBin: string | null;
  unregisteredCounterpartyWarning: boolean;
}

export interface Mushak610Report extends ReportEnvelope {
  purchasesOver200k: Mushak610Line[];
  salesOver200k: Mushak610Line[];
  totalPurchaseValuePoisha: string;
  totalSalesValuePoisha: string;
  unregisteredCount: number;
}

export interface Mushak621Line {
  id: string;
  itemId?: string | null;
  sku?: string | null;
  itemNameEn: string;
  description?: string;
  date: string;
  documentDate?: string;
  openingQty: string;
  purchaseQty: string;
  purchaseValuePoisha: string;
  salesQty: string;
  supplyQty?: string;
  salesValuePoisha: string;
  supplyValuePoisha?: string;
  vatPoisha: string;
  closingQty: string;
  counterpartyName?: string | null;
  counterpartyBin?: string | null;
  challanSerial?: string | null;
}

export interface Mushak621Report extends ReportEnvelope {
  rows: Mushak621Line[];
  lineCount: number;
  totalPurchaseValuePoisha: string;
  totalSalesValuePoisha: string;
  totalVatPoisha: string;
}

export type ServerCorporateTaxEntityProfile =
  'NON_PUBLIC_COMPANY' | 'PUBLIC_LISTED' | 'OPC' | 'RMG_EXPORT' | 'BANK_NBFI';

export type CorporateTaxEntityProfile = 'NON_LISTED_27_5' | 'LISTED_20' | 'RMG_12' | ServerCorporateTaxEntityProfile;

export interface CorporateTaxScheduleDto {
  companyId: string;
  branchScope?: 'ALL';
  scopeLabelEn?: string;
  scopeLabelBn?: string;
  from: string;
  to: string;
  corporateTaxRateBps: number;
  accountingProfitBeforeTaxPoisha: string;
  accountingProfitBeforeTaxBdt: string;
  grossReceiptsPoisha: string;
  grossReceiptsBdt: string;
  section55AddBacks: {
    cashPaymentsOver50kPoisha: string;
    excessPerquisitesPoisha: string;
    excessEntertainmentPoisha: string;
    otherInadmissiblePoisha: string;
    totalAddBacksPoisha: string;
    totalAddBacksBdt: string;
  };
  depreciationTiming: {
    accountingDepreciationPoisha: string;
    thirdScheduleTaxDepreciationPoisha: string;
    netDepreciationAdjustmentPoisha: string;
    accountingPpeCarryingPoisha: string;
    taxBasePpePoisha: string;
    taxableTemporaryDifferencePoisha: string;
    deferredTaxLiabilityPoisha: string;
    deferredTaxLiabilityBdt: string;
  };
  taxableIncomePoisha: string;
  taxableIncomeBdt: string;
  regularCorporateTaxPoisha: string;
  regularCorporateTaxBdt: string;
  section163MinimumTax: {
    turnoverTaxRateBps: number;
    turnoverTaxPoisha: string;
    turnoverTaxBdt: string;
    aitSettledFloorPoisha: string;
    aitSettledFloorBdt: string;
    minimumTaxFloorPoisha: string;
    minimumTaxFloorBdt: string;
    minimumTaxBinding: boolean;
    bindingBasis: 'REGULAR_TAX' | 'SECTION_163_AIT_FLOOR' | 'SECTION_163_TURNOVER_TAX';
  };
  applicableCorporateTaxPoisha: string;
  applicableCorporateTaxBdt: string;
  taxCredits: {
    aitPaidUnderSection154Poisha: string;
    tdsDeductedByCustomersPoisha: string;
    importAitPoisha: string;
    totalAitAndTdsCreditPoisha: string;
    totalAitAndTdsCreditBdt: string;
  };
  netTaxPayablePoisha: string;
  netTaxPayableBdt: string;
}

export interface ItaSection30AuditDto {
  companyId: string;
  branchScope?: 'ALL';
  scopeLabelEn?: string;
  scopeLabelBn?: string;
  from: string;
  to: string;
  cashOver50kPoisha: string;
  unverifiedPsrExpensePoisha: string;
  unverifiedVdsExpensePoisha: string;
  bookDepreciationPoisha: string;
  taxDepreciation3rdSchedulePoisha: string;
  aitSettledPoisha: string;
  violations: {
    cashBillCount: number;
    cashPaymentCount: number;
    pettyCashVoucherCount: number;
    unverifiedPsrBillCount: number;
    unverifiedVdsBillCount: number;
  };
}

export interface CorporateTaxScheduleReport extends ReportEnvelope {
  entityProfile: CorporateTaxEntityProfile;
  taxRateBps: number;
  grossReceiptsPoisha: string;
  accountingProfitPoisha: string;
  cashPaymentsOver50kPoisha: string;
  excessPerquisitesPoisha: string;
  bookDepreciationPoisha: string;
  inadmissibleAdditionsPoisha: string;
  taxDepreciation3rdSchedulePoisha: string;
  admissibleDeductionsPoisha: string;
  taxableIncomePoisha: string;
  regularTaxPoisha: string;
  minimumTaxGrossReceiptsPoisha: string;
  minimumTaxAdvanceAitPoisha: string;
  finalTaxLiabilityPoisha: string;
  effectiveTaxBasis: 'REGULAR_CORPORATE_TAX' | 'SEC_163_TURNOVER_FLOOR' | 'SEC_163_AIT_FLOOR';
}

export interface VatReturnPartRow {
  labelEn: string;
  labelBn: string;
  amountPoisha: string;
  note: string | null;
}

export interface VatReturnPart {
  part: number;
  titleEn: string;
  titleBn: string;
  rows: VatReturnPartRow[];
  totalPoisha: string;
}

export interface ReportException {
  code: string;
  severity: 'INFO' | 'WARNING' | 'BLOCKER';
  messageEn: string;
  messageBn: string;
  amountPoisha: string | null;
  documentCount: number | null;
}

export interface VatReturnDraft extends ReportEnvelope {
  filing: {
    status: 'DRAFT';
    canFile: false;
    watermark: 'DRAFT — NOT FILED';
    filingClaim: 'NONE';
  };
  parts: VatReturnPart[];
  totals: Record<string, string>;
  glProof: Record<string, string | null>;
  zeroVariance: boolean;
  exceptions: ReportException[];
}

export interface WithholdingRegister extends ReportEnvelope {
  rows: Array<Record<string, string | number | null>>;
  lineCount: number;
  totals: Array<{ taxType: string; status: string; amountPoisha: string; count: number }>;
  deposits: Array<{
    challanId: string;
    challanNumber: string;
    depositDate: string;
    status: string;
    totalPoisha: string;
  }>;
}

export interface StockValuation extends ReportEnvelope {
  rows: Array<Record<string, string>>;
  lineCount: number;
  totals: Array<{ warehouseId: string; warehouseCode: string; valuePoisha: string; itemCount: number }>;
  totalValuePoisha: string;
  glProof: Record<string, string | string[]>;
}

export interface AgeingReport extends ReportEnvelope {
  ageing: {
    asOf: string;
    rows: Array<Record<string, unknown>>;
    credits: Array<Record<string, unknown>>;
    totals: Record<string, string>;
    proof: {
      controlAccountCode: string;
      controlAccountName: string;
      glBalancePoisha: string;
      glBalanceBdt: string;
      subledgerPoisha: string;
      subledgerBdt: string;
      differencePoisha: string;
      differenceBdt: string;
      agrees: boolean;
    };
  };
}

export interface JournalListingReport extends ReportEnvelope {
  entries: Array<{
    id: string;
    journalNumber: string | null;
    postingDate: string;
    documentDate: string;
    periodCode: string;
    branchCode: string | null;
    branchName: string | null;
    sourceModule: string;
    sourceDocId: string | null;
    sourceDocRef: string | null;
    narrationEn: string;
    status: string;
    reversalJournalNumber: string | null;
    originalJournalNumber: string | null;
    totalDebitPoisha: string;
    totalCreditPoisha: string;
    createdByName: string;
  }>;
  total: number;
  limit: number;
  offset: number;
}

export interface ReportCatalog {
  company: { id: string; legalName: string; bin: string | null };
  periods: Array<{
    id: string;
    code: string;
    label: string;
    startDate: string;
    endDate: string;
    status: string;
    fiscalYearId: string;
  }>;
  fiscalYears: Array<{ id: string; label: string; startDate: string; endDate: string; status: string }>;
  branches: Array<{
    id: string;
    code: string;
    nameEn: string;
    nameBn: string | null;
    isPrincipal: boolean;
    status: string;
  }>;
  templates: ReportTemplate[];
  definitions: Array<{
    key: string;
    titleEn: string;
    titleBn: string;
    periodSemantics: 'RANGE' | 'AS_OF' | 'BOTH';
    comparativeDefault: string;
    reviewStatus: ReportReviewStatus;
  }>;
}

export type ReportKey =
  | 'TRIAL_BALANCE'
  | 'GENERAL_LEDGER'
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'CASH_FLOW'
  | 'CHANGES_IN_EQUITY'
  | 'AR_AGEING'
  | 'AP_AGEING'
  | 'STOCK_VALUATION'
  | 'VAT_SALES_REGISTER'
  | 'VAT_PURCHASE_REGISTER'
  | 'MUSHAK_6_2_1'
  | 'VAT_RETURN_DRAFT'
  | 'MUSHAK_6_5'
  | 'MUSHAK_6_8'
  | 'MUSHAK_6_10'
  | 'WITHHOLDING_REGISTER'
  | 'CORPORATE_TAX'
  | 'JOURNAL_LISTING';

export type ReportCode = ReportKey;

export type WithholdingSchedule = 'SCHEDULE_A' | 'SCHEDULE_B' | 'SCHEDULE_C' | 'SCHEDULE_D';
export type WithholdingReturnStatus = 'DRAFT' | 'VERIFIED' | 'SUBMITTED';
export type WithholdingAnomaly = 'MISSING_ETIN' | 'UNDEPOSITED_TDS' | 'LATE_CHALLAN_DEPOSIT';

export interface WithholdingReturnLine {
  id: string;
  schedule: WithholdingSchedule;
  sectionCode: string;
  partyId: string | null;
  partyName: string;
  partyTin: string | null;
  grossPaymentPoisha: string;
  grossPaymentBdt: string;
  taxableBasePoisha: string;
  taxableBaseBdt: string;
  rateBps: number;
  tdsAmountPoisha: string;
  tdsAmountBdt: string;
  penaltyApplied: boolean;
  challanNumber: string | null;
  challanDate: string | null;
  economicCode: string | null;
  anomalies: WithholdingAnomaly[];
  liabilityId: string | null;
}

export interface WithholdingReturn {
  id: string;
  companyId: string;
  taxYear: string;
  taxPeriod: string;
  status: WithholdingReturnStatus;
  totalDeductedPoisha: string;
  totalDeductedBdt: string;
  totalDepositedPoisha: string;
  totalDepositedBdt: string;
  anomalyCount: number;
  schedulesSummary: Record<
    WithholdingSchedule,
    {
      count: number;
      basePoisha: string;
      baseBdt: string;
      tdsPoisha: string;
      tdsBdt: string;
      anomalyCount: number;
    }
  >;
  lines: WithholdingReturnLine[];
  submittedAt: string | null;
  submittedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatementDrillDownLevel1Account {
  accountId: string;
  accountCode: string;
  accountName: string;
  subCategory: string;
  ifrsCategory: string;
  openingPoisha: string;
  openingBdt: string;
  debitPoisha: string;
  debitBdt: string;
  creditPoisha: string;
  creditBdt: string;
  closingPoisha: string;
  closingBdt: string;
}

export interface StatementDrillDownLevel2Journal {
  journalId: string;
  lineId: string;
  sourceDocumentId?: string | null;
  sourceDocumentType?: 'sales_document' | 'purchase_document';
  journalNumber: string;
  postingDate: string;
  sourceModule: string;
  narration: string;
  accountCode: string;
  debitPoisha: string;
  debitBdt: string;
  creditPoisha: string;
  creditBdt: string;
  partyReference: string | null;
  partyName: string | null;
  chainHash: string;
  verifiedChain: boolean;
}

export interface StatementDrillDownLevel3SourceDoc {
  journalId: string;
  sourceDocId: string | null;
  sourceDocRef: string | null;
  sourceModule: string;
  documentType: string;
  documentNo: string | null;
  documentDate: string | null;
  mushak63Serial: string | null;
  mushak66Certificate: string | null;
  challanNumber: string | null;
  economicCode: string | null;
  basePoisha: string | null;
  baseBdt: string | null;
  taxPoisha: string | null;
  taxBdt: string | null;
}

export interface StatementDrillDown {
  target: {
    noteRef?: string;
    accountCode?: string;
    accountId?: string;
  };
  period: {
    fromDate: string;
    toDate: string;
  };
  level1: {
    accounts: StatementDrillDownLevel1Account[];
    totalOpeningPoisha: string;
    totalDebitPoisha: string;
    totalCreditPoisha: string;
    totalClosingPoisha: string;
  };
  level2: {
    journals: StatementDrillDownLevel2Journal[];
    count: number;
    total: number;
    tamperEvidentChainVerified: boolean;
  };
  level3: {
    sourceDocuments: StatementDrillDownLevel3SourceDoc[];
    count: number;
  };
}

export interface ReportQuery {
  periodId?: string;
  from?: string;
  to?: string;
  asOf?: string;
  comparativePeriodId?: string;
  comparativeFrom?: string;
  comparativeTo?: string;
  comparativeAsOf?: string;
  branchId?: string;
  partyId?: string;
  accountId?: string;
  page?: number;
  pageSize?: number;
  status?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

function queryString(query: Record<string, unknown> | ReportQuery | Record<string, any>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query as Record<string, unknown>)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

const PATHS: Record<ReportKey, string> = {
  TRIAL_BALANCE: 'trial-balance',
  GENERAL_LEDGER: 'general-ledger',
  PROFIT_AND_LOSS: 'profit-and-loss',
  BALANCE_SHEET: 'balance-sheet',
  CASH_FLOW: 'cash-flow',
  CHANGES_IN_EQUITY: 'changes-in-equity',
  AR_AGEING: 'ar-ageing',
  AP_AGEING: 'ap-ageing',
  STOCK_VALUATION: 'stock-valuation',
  VAT_SALES_REGISTER: 'vat-sales-register',
  VAT_PURCHASE_REGISTER: 'vat-purchase-register',
  MUSHAK_6_2_1: 'mushak-6-2-1',
  VAT_RETURN_DRAFT: 'vat-return',
  MUSHAK_6_5: 'mushak-6-5',
  MUSHAK_6_8: 'mushak-6-8',
  MUSHAK_6_10: 'mushak-6-10',
  WITHHOLDING_REGISTER: 'withholding-register',
  CORPORATE_TAX: 'corporate-tax',
  JOURNAL_LISTING: 'journal-listing',
};

export interface CorporateTaxScheduleParams extends ReportQuery {
  entityProfile?: CorporateTaxEntityProfile;
  corporateTaxRateBps?: number;
  minimumTurnoverTaxRateBps?: number;
  cashPaymentsOver50kPoisha?: string;
  excessPerquisitesPoisha?: string;
  excessEntertainmentPoisha?: string;
  otherInadmissiblePoisha?: string;
  bookDepreciationPoisha?: string;
  taxDepreciation3rdSchedulePoisha?: string;
  advanceAitSettledPoisha?: string;
  minimumTaxSettledFloorPoisha?: string;
}

const LEGACY_CORPORATE_TAX_PROFILE_ALIASES: Record<
  'NON_LISTED_27_5' | 'LISTED_20' | 'RMG_12',
  ServerCorporateTaxEntityProfile
> = {
  NON_LISTED_27_5: 'NON_PUBLIC_COMPANY',
  LISTED_20: 'PUBLIC_LISTED',
  RMG_12: 'RMG_EXPORT',
};

function mapCorporateTaxProfile(profile?: CorporateTaxEntityProfile): ServerCorporateTaxEntityProfile | undefined {
  if (!profile) return undefined;
  if (profile in LEGACY_CORPORATE_TAX_PROFILE_ALIASES) {
    return LEGACY_CORPORATE_TAX_PROFILE_ALIASES[profile as keyof typeof LEGACY_CORPORATE_TAX_PROFILE_ALIASES];
  }
  return profile as ServerCorporateTaxEntityProfile;
}

function adaptCorporateTaxScheduleToReport(
  schedule: CorporateTaxScheduleDto,
  entityProfile: CorporateTaxEntityProfile,
  params: CorporateTaxScheduleParams,
): CorporateTaxScheduleReport {
  const inadmissibleAdditionsPoisha = (
    BigInt(schedule.section55AddBacks.totalAddBacksPoisha) +
    BigInt(schedule.depreciationTiming.accountingDepreciationPoisha)
  ).toString();
  const effectiveTaxBasis: CorporateTaxScheduleReport['effectiveTaxBasis'] =
    schedule.section163MinimumTax.bindingBasis === 'SECTION_163_AIT_FLOOR'
      ? 'SEC_163_AIT_FLOOR'
      : schedule.section163MinimumTax.bindingBasis === 'SECTION_163_TURNOVER_TAX'
        ? 'SEC_163_TURNOVER_FLOOR'
        : 'REGULAR_CORPORATE_TAX';

  return {
    reportKey: 'CORPORATE_TAX',
    titleEn: 'ITA 2023 Corporate Tax & Section 163 Minimum Tax Schedule (Company-Wide)',
    titleBn: 'আয়কর আইন ২০২৩ কর্পোরেট কর ও ধারা ১৬৩ ন্যূনতম কর তফসিল (কোম্পানি-ব্যাপী)',
    scope: {
      companyId: schedule.companyId,
      companyName: '',
      companyBin: null,
      branchId: null,
      branchCode: null,
      branchName: null,
      branchScope: 'ALL',
      periodId: params.periodId ?? null,
      periodCode: null,
      from: schedule.from,
      to: schedule.to,
      asOf: null,
      comparativeFrom: null,
      comparativeTo: null,
      comparativeAsOf: null,
      labelEn: `${schedule.from} to ${schedule.to}`,
      labelBn: `${schedule.from} থেকে ${schedule.to}`,
      comparativeLabelEn: null,
      comparativeLabelBn: null,
    },
    basis: 'ACCRUAL',
    reviewStatus: 'PENDING_TAX_COUNSEL',
    template: {
      key: 'CORPORATE_TAX',
      version: 'bd-2026-v1',
      reviewStatus: 'PENDING_TAX_COUNSEL',
      source: 'ITA 2023',
      labelEn: 'ITA 2023 Corporate Tax Schedule',
      labelBn: 'আয়কর আইন ২০২৩ কর্পোরেট কর তফসিল',
      filingClaim: false,
    },
    checks: [],
    canExport: true,
    generatedAt: /^\d{4}-\d{2}-\d{2}$/.test(schedule.to) ? `${schedule.to}T00:00:00.000Z` : new Date().toISOString(),
    entityProfile,
    taxRateBps: schedule.corporateTaxRateBps,
    grossReceiptsPoisha: schedule.grossReceiptsPoisha,
    accountingProfitPoisha: schedule.accountingProfitBeforeTaxPoisha,
    cashPaymentsOver50kPoisha: schedule.section55AddBacks.cashPaymentsOver50kPoisha,
    excessPerquisitesPoisha: schedule.section55AddBacks.excessPerquisitesPoisha,
    bookDepreciationPoisha: schedule.depreciationTiming.accountingDepreciationPoisha,
    inadmissibleAdditionsPoisha,
    taxDepreciation3rdSchedulePoisha: schedule.depreciationTiming.thirdScheduleTaxDepreciationPoisha,
    admissibleDeductionsPoisha: schedule.depreciationTiming.thirdScheduleTaxDepreciationPoisha,
    taxableIncomePoisha: schedule.taxableIncomePoisha,
    regularTaxPoisha: schedule.regularCorporateTaxPoisha,
    minimumTaxGrossReceiptsPoisha: schedule.section163MinimumTax.turnoverTaxPoisha,
    minimumTaxAdvanceAitPoisha: schedule.section163MinimumTax.aitSettledFloorPoisha,
    finalTaxLiabilityPoisha: schedule.applicableCorporateTaxPoisha,
    effectiveTaxBasis,
  };
}

export async function getCorporateTaxSchedule(
  companyId: string,
  params: CorporateTaxScheduleParams = {},
): Promise<{ schedule: CorporateTaxScheduleDto; report: CorporateTaxScheduleReport }> {
  const mappedProfile = mapCorporateTaxProfile(params.entityProfile);
  const resolvedFloor = params.minimumTaxSettledFloorPoisha ?? params.advanceAitSettledPoisha;
  const serverQuery: Record<string, unknown> = { ...params };
  delete serverQuery.entityProfile;
  delete serverQuery.advanceAitSettledPoisha;
  delete serverQuery.bookDepreciationPoisha;
  delete serverQuery.taxDepreciation3rdSchedulePoisha;
  delete serverQuery.minimumTaxSettledFloorPoisha;
  if (mappedProfile) serverQuery.entityProfile = mappedProfile;
  if (resolvedFloor !== undefined) serverQuery.minimumTaxSettledFloorPoisha = resolvedFloor;

  const { schedule } = await apiRequest<{ schedule: CorporateTaxScheduleDto }>(
    `/companies/${companyId}/reports/corporate-tax${queryString(serverQuery)}`,
  );
  return {
    schedule,
    report: adaptCorporateTaxScheduleToReport(schedule, mappedProfile ?? 'NON_PUBLIC_COMPANY', params),
  };
}

export function getItaSection30Audit(
  companyId: string,
  query: ReportQuery = {},
): Promise<{ audit: ItaSection30AuditDto }> {
  return apiRequest<{ audit: ItaSection30AuditDto }>(
    `/companies/${companyId}/reports/ita-section30-audit${queryString(query)}`,
  );
}

export const reportsApi = {
  catalog: (companyId: string) => apiRequest<{ catalog: ReportCatalog }>(`/companies/${companyId}/reports/catalog`),

  run: <T extends ReportEnvelope>(companyId: string, key: ReportKey, query: ReportQuery, accountId?: string) => {
    const path =
      key === 'GENERAL_LEDGER' && accountId
        ? `/companies/${companyId}/reports/general-ledger/${accountId}${queryString(query)}`
        : `/companies/${companyId}/reports/${PATHS[key]}${queryString(query)}`;
    return apiRequest<{ report: T }>(path);
  },

  createMushak65Transfer: (
    companyId: string,
    input: {
      mushak65Serial: string;
      transferDate: string;
      sourceWarehouseId: string;
      destinationWarehouseId: string;
      vehicleNo?: string | null;
      notes?: string | null;
      totalValuePoisha: string;
    },
  ) =>
    apiRequest<{ transfer: Mushak65Transfer }>(`/companies/${companyId}/reports/mushak-6-5`, {
      method: 'POST',
      body: input,
    }),

  exportCsv: async (
    companyId: string,
    key: ReportKey,
    query: ReportQuery,
  ): Promise<{ text: string; filename: string | null }> => {
    const response = await fetch(`${API_BASE}/companies/${companyId}/reports/export/${key}${queryString(query)}`, {
      credentials: 'include',
      headers: { accept: 'text/csv' },
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new ApiError(
        response.status,
        typeof payload?.code === 'string' ? payload.code : 'REPORT_EXPORT_FAILED',
        typeof payload?.message === 'string' ? payload.message : 'The report export could not be generated.',
        { details: payload?.details },
      );
    }
    return {
      text: await response.text(),
      filename: response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? null,
    };
  },

  auditExport: (
    companyId: string,
    input: {
      reportKey: ReportKey;
      format: 'XLSX' | 'PDF' | 'PRINT';
      periodId?: string;
      from?: string;
      to?: string;
      asOf?: string;
      comparativePeriodId?: string;
      comparativeFrom?: string;
      comparativeTo?: string;
      comparativeAsOf?: string;
      branchId?: string;
      accountId?: string;
      rowCount?: number;
    },
  ) =>
    apiRequest<{ audited: boolean }>(`/companies/${companyId}/reports/export-audit`, {
      method: 'POST',
      body: input,
    }),

  generateSection177: (companyId: string, input: { taxYear: string; taxPeriod: string }) =>
    apiRequest<{ return: WithholdingReturn }>(`/companies/${companyId}/reports/withholding/section177/generate`, {
      method: 'POST',
      body: input,
    }),

  getSection177: (companyId: string, query: { period?: string; returnId?: string }) =>
    apiRequest<{ return: WithholdingReturn }>(
      `/companies/${companyId}/reports/withholding/section177${queryString(query)}`,
    ),

  verifySection177: (companyId: string, returnId: string) =>
    apiRequest<{ return: WithholdingReturn }>(
      `/companies/${companyId}/reports/withholding/section177/${returnId}/verify`,
      { method: 'POST' },
    ),

  submitSection177: (
    companyId: string,
    returnId: string,
    input?: { submissionAckNumber?: string; challanReference?: string },
  ) =>
    apiRequest<{ return: WithholdingReturn }>(
      `/companies/${companyId}/reports/withholding/section177/${returnId}/submit`,
      { method: 'POST', ...(input ? { body: input } : {}) },
    ),

  exportSection177Url: (companyId: string, returnId: string) =>
    `${API_BASE}/companies/${companyId}/reports/withholding/section177/${returnId}/export`,

  auditPackUrl: (companyId: string, fiscalYearId: string) =>
    `${API_BASE}/companies/${companyId}/reports/audit-pack/${encodeURIComponent(fiscalYearId)}`,

  statementDrillDown: (
    companyId: string,
    query: Omit<StatementDrillDownTarget, 'title' | 'evidencePeriod' | 'sourceLedger'> & {
      branchId?: string;
      from: string;
      to: string;
      limit?: number;
      offset?: number;
    },
  ) =>
    apiRequest<{ drillDown: StatementDrillDown }>(
      `/companies/${companyId}/reports/statements/drill-down${queryString(query)}`,
    ),

  getCorporateTaxSchedule,

  getItaSection30Audit,
};
