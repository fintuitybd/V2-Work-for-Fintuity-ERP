import { API_BASE, apiRequest } from '../auth/api';

export type WorkerClassification =
  | 'PERMANENT'
  | 'PROBATIONARY'
  | 'CONTRACTUAL'
  | 'PIECE_RATE'
  | 'APPRENTICE';

export type PaymentChannel = 'BANK' | 'BKASH' | 'NAGAD' | 'CASH';

export type PayrollRunStatus = 'DRAFT' | 'APPROVED' | 'POSTED' | 'DISBURSED';

export type PayoutSnapshotStatus =
  | 'UNFROZEN'
  | 'FROZEN'
  | 'HISTORIC_UNKNOWN'
  | 'HISTORIC_ACKNOWLEDGED';

export type PayrollLineSnapshotStatus = 'DRAFT_LIVE' | 'FROZEN_AT_APPROVAL' | 'HISTORIC_UNKNOWN';

export interface PayrollEmployee {
  id: string;
  companyId: string;
  branchId: string | null;
  employeeCode: string;
  nameEn: string;
  nameBn: string | null;
  workerClassification: WorkerClassification;
  nidNumber?: string | null;
  etin?: string | null;
  joiningDate: string;
  separationDate?: string | null;
  basicSalaryPoisha?: string;
  basicSalaryBdt?: string;
  hraPoisha?: string;
  hraBdt?: string;
  medicalPoisha?: string;
  medicalBdt?: string;
  conveyancePoisha?: string;
  conveyanceBdt?: string;
  pfEnrolled: boolean;
  pfRateBps: number;
  paymentChannel: PaymentChannel;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankRoutingNumber?: string | null;
  mfsNumber?: string | null;
  piiRedacted?: boolean;
  status: 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
  createdAt: string;
  updatedAt: string;
}

export interface PayrollRunLine {
  id: string;
  runId: string;
  employeeId: string;
  employeeCode: string;
  employeeNameEn: string;
  employeeNameBn: string | null;
  workerClassification: WorkerClassification;
  paymentChannel: PaymentChannel;
  branchNameEn?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankRoutingNumber?: string | null;
  mfsNumber?: string | null;
  etin?: string | null;
  periodDays?: number;
  eligibleDays?: number;
  prorationBasis?: 'CALENDAR_DAYS';
  effectiveStartDate?: string | null;
  effectiveEndDate?: string | null;
  basicPoisha?: string;
  basicBdt?: string;
  hraPoisha?: string;
  hraBdt?: string;
  medicalPoisha?: string;
  medicalBdt?: string;
  conveyancePoisha?: string;
  conveyanceBdt?: string;
  otHoursScaled?: number; // e.g. 150 = 1.50 hrs
  otHoursFormatted?: string;
  otAmountPoisha?: string;
  otAmountBdt?: string;
  festivalBonusPoisha?: string;
  festivalBonusBdt?: string;
  grossPayPoisha?: string;
  grossPayBdt?: string;
  pfEmployeePoisha?: string;
  pfEmployeeBdt?: string;
  pfEmployerPoisha?: string;
  pfEmployerBdt?: string;
  tdsPoisha?: string;
  tdsBdt?: string;
  netPayPoisha?: string;
  netPayBdt?: string;
  snapshotStatus?: PayrollLineSnapshotStatus;
  snapshotFrozenAt?: string | null;
  piiRedacted?: boolean;
}

export interface PayrollDisbursement {
  id: string;
  runId: string;
  paymentChannel: PaymentChannel;
  bankAccountId: string;
  bankAccountName?: string | null;
  bankAccountKind?: string | null;
  bankAccountProvider?: string | null;
  glAccountId: string;
  journalId: string;
  journalNumber?: string | null;
  settlementDate: string;
  amountPoisha: string;
  amountBdt: string;
  lineCount: number;
  evidenceReference: string | null;
  disbursedBy: string | null;
  createdAt: string;
}

export interface PayrollTaxRuleVersion {
  versionCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  exemptionCapPoisha: string;
  categoryThresholds: Record<string, string>;
  slabs: Array<{
    slabOrder: number;
    minAnnualPoisha: string;
    maxAnnualPoisha: string | null;
    rateBps: number;
  }>;
  statutoryReference: string;
}

export interface PayrollRun {
  id: string;
  companyId: string;
  periodId: string;
  periodCode?: string;
  batchDate: string;
  totalBasicPoisha: string;
  totalBasicBdt: string;
  totalGrossPoisha: string;
  totalGrossBdt: string;
  totalOtPoisha: string;
  totalOtBdt: string;
  totalBonusPoisha: string;
  totalBonusBdt: string;
  totalTdsPoisha: string;
  totalTdsBdt: string;
  totalPfEmployeePoisha: string;
  totalPfEmployeeBdt: string;
  totalPfEmployerPoisha: string;
  totalPfEmployerBdt: string;
  netPayablePoisha: string;
  netPayableBdt: string;
  status: PayrollRunStatus;
  taxRuleVersion?: string;
  prorationPolicy?: 'CALENDAR_DAYS';
  payoutSnapshotStatus?: PayoutSnapshotStatus;
  payoutSnapshotFrozenAt?: string | null;
  payoutSnapshotHash?: string | null;
  historicExportAcknowledgedBy?: string | null;
  historicExportAcknowledgedAt?: string | null;
  historicExportAcknowledgedNote?: string | null;
  journalId: string | null;
  journalNumber?: string | null;
  disbursementJournalId?: string | null;
  disbursedAt?: string | null;
  disbursedBy?: string | null;
  settledPoisha?: string;
  settledBdt?: string;
  remainingPayablePoisha?: string;
  remainingPayableBdt?: string;
  disbursements?: PayrollDisbursement[];
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  postedBy: string | null;
  postedByName?: string | null;
  postedAt: string | null;
  linesCount: number;
  lines?: PayrollRunLine[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateEmployeePayload {
  branchId?: string | null;
  employeeCode: string;
  nameEn: string;
  nameBn?: string | null;
  workerClassification: WorkerClassification;
  nidNumber?: string | null;
  etin?: string | null;
  joiningDate: string;
  separationDate?: string | null;
  basicSalaryPoisha: string;
  hraPoisha: string;
  medicalPoisha: string;
  conveyancePoisha: string;
  pfEnrolled?: boolean;
  pfRateBps?: number;
  paymentChannel?: PaymentChannel;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankRoutingNumber?: string | null;
  mfsNumber?: string | null;
}

export interface UpdateEmployeePayload extends Partial<CreateEmployeePayload> {
  status?: 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
}

export interface ComputePayrollPayload {
  periodId: string;
  batchDate: string;
  includeFestivalBonus?: boolean;
  festivalBonusRateBps?: number;
  adjustments?: Array<{
    employeeId: string;
    otHoursScaled?: number;
    festivalBonusPoisha?: string;
    tdsPoisha?: string;
  }>;
}

export interface PayrollChannelSettlementPayload {
  paymentChannel: PaymentChannel;
  bankAccountId: string;
  settlementDate: string;
  evidenceReference?: string | null;
}

export interface DisbursePayrollPayload {
  bankAccountId?: string;
  settlementDate?: string;
  evidenceReference?: string | null;
  settlements?: PayrollChannelSettlementPayload[];
}

export interface WppfAllocation {
  id: string;
  companyId: string;
  fiscalYearLabel: string;
  allocationDate: string;
  netProfitBeforeTaxPoisha: string;
  totalWppf5PctPoisha: string;
  participatoryFund80PctPoisha: string;
  welfareFund10PctPoisha: string;
  govtWorkersWelfareFoundation10PctPoisha: string;
  gratuityProvisionPoisha?: string;
  status: 'DRAFT' | 'POSTED';
  journalId?: string | null;
  journalNumber?: string | null;
  createdAt: string;
}

export interface CreateWppfAllocationPayload {
  fiscalYearLabel: string;
  allocationDate: string;
  netProfitBeforeTaxPoisha: string;
  gratuityProvisionPoisha?: string;
  postToGl?: boolean;
}

function queryString(query: Record<string, string | number | boolean | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      params.set(key, String(value));
    }
  }
  const suffix = params.toString();
  return suffix ? `?${suffix}` : '';
}

export const payrollApi = {
  listEmployees: (companyId: string, query: { status?: string; branchId?: string } = {}) =>
    apiRequest<{ employees: PayrollEmployee[] }>(
      `/companies/${companyId}/payroll/employees${queryString(query)}`,
    ),

  getEmployee: (companyId: string, employeeId: string) =>
    apiRequest<{ employee: PayrollEmployee }>(
      `/companies/${companyId}/payroll/employees/${employeeId}`,
    ),

  createEmployee: (companyId: string, payload: CreateEmployeePayload) =>
    apiRequest<{ employee: PayrollEmployee }>(`/companies/${companyId}/payroll/employees`, {
      method: 'POST',
      body: payload,
    }),

  updateEmployee: (companyId: string, employeeId: string, payload: UpdateEmployeePayload) =>
    apiRequest<{ employee: PayrollEmployee }>(
      `/companies/${companyId}/payroll/employees/${employeeId}`,
      {
        method: 'PUT',
        body: payload,
      },
    ),

  listRuns: (companyId: string) =>
    apiRequest<{ runs: PayrollRun[] }>(`/companies/${companyId}/payroll/runs`),

  getRun: (companyId: string, runId: string) =>
    apiRequest<{ run: PayrollRun }>(`/companies/${companyId}/payroll/runs/${runId}`),

  computeOrSaveDraft: (companyId: string, payload: ComputePayrollPayload) =>
    apiRequest<{ run: PayrollRun }>(`/companies/${companyId}/payroll/runs`, {
      method: 'POST',
      body: payload,
    }),

  approveRun: (companyId: string, runId: string) =>
    apiRequest<{ run: PayrollRun }>(`/companies/${companyId}/payroll/runs/${runId}/approve`, {
      method: 'POST',
    }),

  postRun: (companyId: string, runId: string) =>
    apiRequest<{ run: PayrollRun; journalId: string }>(
      `/companies/${companyId}/payroll/runs/${runId}/post`,
      {
        method: 'POST',
      },
    ),

  disburseRun: (companyId: string, runId: string, payload: DisbursePayrollPayload) =>
    apiRequest<{ run: PayrollRun }>(`/companies/${companyId}/payroll/runs/${runId}/disburse`, {
      method: 'POST',
      body: payload,
    }),

  acknowledgeHistoricPayout: (companyId: string, runId: string, note: string) =>
    apiRequest<{ run: PayrollRun }>(`/companies/${companyId}/payroll/runs/${runId}/acknowledge-historic-payout`, {
      method: 'POST',
      body: { note },
    }),

  listTaxRules: (companyId: string) =>
    apiRequest<{ taxRules: PayrollTaxRuleVersion[] }>(`/companies/${companyId}/payroll/tax-rules`),

  getBeftn128Url: (companyId: string, runId: string) =>
    `${API_BASE}/companies/${companyId}/payroll/runs/${runId}/export/beftn-128`,

  getBeftnCsvUrl: (companyId: string, runId: string) =>
    `${API_BASE}/companies/${companyId}/payroll/runs/${runId}/export/beftn-csv`,

  getMfsCsvUrl: (companyId: string, runId: string, provider: 'BKASH' | 'NAGAD' = 'BKASH') =>
    `${API_BASE}/companies/${companyId}/payroll/runs/${runId}/export/mfs-csv?provider=${provider}`,

  listWppfAllocations: (companyId: string) =>
    apiRequest<{ allocations: WppfAllocation[] }>(`/companies/${companyId}/payroll/wppf`),

  createWppfAllocation: (companyId: string, payload: CreateWppfAllocationPayload) =>
    apiRequest<{ allocation: WppfAllocation }>(`/companies/${companyId}/payroll/wppf`, {
      method: 'POST',
      body: payload,
    }),
};
