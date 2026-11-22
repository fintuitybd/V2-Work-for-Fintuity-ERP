import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../errors.ts';
import { writeAuditEvent } from '../auth/audit.ts';
import { withTransaction } from '../db/transaction.ts';
import { escapeCsvCell } from '../company/csv.ts';
import { formatDatabaseDate } from '../company/dates.ts';
import { formatPoishaAsBdt } from '../company/money.ts';
import { postSystemJournalWithinTransaction } from '../ledger/ledgerService.ts';

type Queryable = Pick<Pool | PoolClient, 'query'>;

export const WORKER_CLASSIFICATIONS = ['PERMANENT', 'PROBATIONARY', 'CONTRACTUAL', 'PIECE_RATE', 'APPRENTICE'] as const;
export type WorkerClassification = (typeof WORKER_CLASSIFICATIONS)[number];

export const PAYMENT_CHANNELS = ['BANK', 'BKASH', 'NAGAD', 'CASH'] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export const PAYROLL_RUN_STATUSES = ['DRAFT', 'APPROVED', 'POSTED', 'DISBURSED'] as const;
export type PayrollRunStatus = (typeof PAYROLL_RUN_STATUSES)[number];

export const STATUTORY_DIVISOR_HOURS = 208; // Monthly statutory hours under Bangladesh Labour Act 2026 Section 108
export const DEFAULT_PF_RATE_BPS = 1000; // 10.00% Provident Fund rate under Section 264
export const DEFAULT_FESTIVAL_BONUS_BPS = 10000; // 100.00% of basic under Labour Rules 2015 Rule 111(5)

export interface TaxSlab2024 {
  bandPoisha: bigint | null;
  rateBps: number;
}

/**
 * Bangladesh Income Tax Act 2023 (Finance Act 2024) progressive individual income tax slabs
 * in poisha (1 BDT = 100 poisha):
 * - First BDT 350,000: 0%
 * - Next BDT 100,000: 5%
 * - Next BDT 400,000: 10%
 * - Next BDT 500,000: 15%
 * - Next BDT 500,000: 20%
 * - Next BDT 2,000,000: 25%
 * - Remainder above BDT 3,850,000: 30%
 */
export const tax_slabs_2024: readonly TaxSlab2024[] = [
  { bandPoisha: 35_000_000n, rateBps: 0 },
  { bandPoisha: 10_000_000n, rateBps: 500 },
  { bandPoisha: 40_000_000n, rateBps: 1000 },
  { bandPoisha: 50_000_000n, rateBps: 1500 },
  { bandPoisha: 50_000_000n, rateBps: 2000 },
  { bandPoisha: 200_000_000n, rateBps: 2500 },
  { bandPoisha: null, rateBps: 3000 },
] as const;
export const TAX_SLABS_2024 = tax_slabs_2024;
export const ITA_2023_SALARY_EXEMPTION_CAP_POISHA = 45_000_000n; // BDT 450,000 Sixth Schedule Part 1 cap

export const SALARY_TAXPAYER_CATEGORIES = [
  'GENERAL',
  'FEMALE_OR_SENIOR',
  'DISABLED',
  'THIRD_GENDER',
  'FREEDOM_FIGHTER',
] as const;
export type SalaryTaxpayerCategory = (typeof SALARY_TAXPAYER_CATEGORIES)[number];

export const ITA_2023_CATEGORY_ZERO_SLAB_POISHA: Record<SalaryTaxpayerCategory, bigint> = {
  GENERAL: 35_000_000n, // BDT 350,000 general individual threshold
  FEMALE_OR_SENIOR: 40_000_000n, // BDT 400,000 female & senior citizen (65+) threshold
  DISABLED: 47_500_000n, // BDT 475,000 persons with disability threshold
  THIRD_GENDER: 47_500_000n, // BDT 475,000 third-gender taxpayer threshold
  FREEDOM_FIGHTER: 50_000_000n, // BDT 500,000 gazetted war-wounded freedom fighter threshold
};

export interface SalaryTdsOptions {
  taxpayerCategory?: SalaryTaxpayerCategory;
  minimumAnnualTaxPoisha?: bigint;
}

const BEFTN_128_MAX_POISHA = 9_999_999_999n; // 99,999,999.99 BDT (10-digit fixed poisha field)

function safeCsvCell(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  const sanitized = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return escapeCsvCell(sanitized);
}

export interface RedactedPayrollEmployeeDto {
  id: string;
  companyId: string;
  branchId: string | null;
  employeeCode: string;
  nameEn: string;
  nameBn: string | null;
  workerClassification: WorkerClassification;
  joiningDate: string;
  pfEnrolled: boolean;
  pfRateBps: number;
  paymentChannel: PaymentChannel;
  branchNameEn?: string | null;
  piiRedacted: true;
  status: 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
  createdAt: string;
  updatedAt: string;
}

export interface PayrollEmployeeDto {
  id: string;
  companyId: string;
  branchId: string | null;
  employeeCode: string;
  nameEn: string;
  nameBn: string | null;
  workerClassification: WorkerClassification;
  nidNumber: string | null;
  etin: string | null;
  joiningDate: string;
  basicSalaryPoisha: string;
  basicSalaryBdt: string;
  hraPoisha: string;
  hraBdt: string;
  medicalPoisha: string;
  medicalBdt: string;
  conveyancePoisha: string;
  conveyanceBdt: string;
  pfEnrolled: boolean;
  pfRateBps: number;
  paymentChannel: PaymentChannel;
  branchNameEn?: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankRoutingNumber: string | null;
  mfsNumber: string | null;
  piiRedacted?: false;
  status: 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
  createdAt: string;
  updatedAt: string;
}

export type PayrollEmployeeViewDto = PayrollEmployeeDto | RedactedPayrollEmployeeDto;

export interface RedactedPayrollRunLineDto {
  id: string;
  runId: string;
  employeeId: string;
  employeeCode: string;
  employeeNameEn: string;
  employeeNameBn: string | null;
  workerClassification: WorkerClassification;
  paymentChannel: PaymentChannel;
  branchNameEn?: string | null;
  piiRedacted: true;
}

export interface PayrollRunLineDto {
  id: string;
  runId: string;
  employeeId: string;
  employeeCode: string;
  employeeNameEn: string;
  employeeNameBn: string | null;
  workerClassification: WorkerClassification;
  paymentChannel: PaymentChannel;
  branchNameEn?: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankRoutingNumber: string | null;
  mfsNumber: string | null;
  etin: string | null;
  basicPoisha: string;
  basicBdt: string;
  hraPoisha: string;
  hraBdt: string;
  medicalPoisha: string;
  medicalBdt: string;
  conveyancePoisha: string;
  conveyanceBdt: string;
  otHoursScaled: number; // e.g. 150 = 1.50 hrs
  otHoursFormatted: string;
  otAmountPoisha: string;
  otAmountBdt: string;
  festivalBonusPoisha: string;
  festivalBonusBdt: string;
  grossPayPoisha: string;
  grossPayBdt: string;
  pfEmployeePoisha: string;
  pfEmployeeBdt: string;
  pfEmployerPoisha: string;
  pfEmployerBdt: string;
  tdsPoisha: string;
  tdsBdt: string;
  netPayPoisha: string;
  netPayBdt: string;
  piiRedacted?: false;
}

export type PayrollRunLineViewDto = PayrollRunLineDto | RedactedPayrollRunLineDto;

export interface PayrollRunDto<TLine = PayrollRunLineDto> {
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
  journalId: string | null;
  journalNumber?: string | null;
  disbursementJournalId?: string | null;
  createdBy?: string | null;
  approvedBy: string | null;
  approvedByName?: string | null;
  approvedAt: string | null;
  postedBy: string | null;
  postedByName?: string | null;
  postedAt: string | null;
  linesCount: number;
  lines?: TLine[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateEmployeeInput {
  companyId: string;
  userId: string;
  branchId?: string | null;
  employeeCode: string;
  nameEn: string;
  nameBn?: string | null;
  workerClassification: WorkerClassification;
  nidNumber?: string | null;
  etin?: string | null;
  joiningDate: string;
  basicSalaryPoisha: bigint;
  hraPoisha: bigint;
  medicalPoisha: bigint;
  conveyancePoisha: bigint;
  pfEnrolled?: boolean;
  pfRateBps?: number;
  paymentChannel?: PaymentChannel;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankRoutingNumber?: string | null;
  mfsNumber?: string | null;
  idempotencyKey?: string | null;
}

export interface UpdateEmployeeInput extends Partial<CreateEmployeeInput> {
  id: string;
  companyId: string;
  userId: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'TERMINATED';
}

export interface ComputePayrollInput {
  companyId: string;
  userId: string;
  periodId: string;
  batchDate: string;
  includeFestivalBonus?: boolean;
  festivalBonusRateBps?: number;
  taxpayerCategory?: SalaryTaxpayerCategory;
  minimumAnnualTaxPoisha?: bigint;
  idempotencyKey?: string | null;
  adjustments?: Array<{
    employeeId: string;
    otHoursScaled?: number;
    festivalBonusPoisha?: bigint;
    tdsPoisha?: bigint;
    taxpayerCategory?: SalaryTaxpayerCategory;
    minimumAnnualTaxPoisha?: bigint;
  }>;
}

function resolveSlabsForCategory(
  slabs: readonly TaxSlab2024[],
  taxpayerCategory?: SalaryTaxpayerCategory,
): readonly TaxSlab2024[] {
  if (!taxpayerCategory || taxpayerCategory === 'GENERAL') {
    return slabs;
  }
  const zeroSlabBand = ITA_2023_CATEGORY_ZERO_SLAB_POISHA[taxpayerCategory];
  if (slabs.length > 0 && slabs[0]!.rateBps === 0) {
    return [{ bandPoisha: zeroSlabBand, rateBps: 0 }, ...slabs.slice(1)];
  }
  return slabs;
}

/**
 * Evaluates annual income tax under ITA 2023 Sixth Schedule Part 1 exemption + progressive slabs,
 * applying optional taxpayer-category 0% threshold and minimum annual tax floor when taxable.
 */
export function calculateAnnualSalaryTaxPoisha(
  annualGrossPoisha: bigint,
  slabs: readonly TaxSlab2024[] = tax_slabs_2024,
  options?: SalaryTdsOptions,
): bigint {
  if (annualGrossPoisha <= 0n) return 0n;
  const oneThirdExemption = annualGrossPoisha / 3n;
  const exemption =
    oneThirdExemption < ITA_2023_SALARY_EXEMPTION_CAP_POISHA ? oneThirdExemption : ITA_2023_SALARY_EXEMPTION_CAP_POISHA;
  const taxableAnnual = annualGrossPoisha > exemption ? annualGrossPoisha - exemption : 0n;
  if (taxableAnnual <= 0n) return 0n;

  const effectiveSlabs = resolveSlabsForCategory(slabs, options?.taxpayerCategory);
  let remaining = taxableAnnual;
  let annualTax = 0n;
  for (const slab of effectiveSlabs) {
    if (remaining <= 0n) break;
    const slice = slab.bandPoisha === null || remaining < slab.bandPoisha ? remaining : slab.bandPoisha;
    if (slab.rateBps > 0) {
      annualTax += (slice * BigInt(slab.rateBps)) / 10000n;
    }
    remaining -= slice;
  }
  const minimumAnnualTaxPoisha = options?.minimumAnnualTaxPoisha ?? 0n;
  if (minimumAnnualTaxPoisha > 0n && annualTax > 0n && annualTax < minimumAnnualTaxPoisha) {
    annualTax = minimumAnnualTaxPoisha;
  }
  return annualTax;
}

/**
 * ITA 2023 Section 86 Progressive Monthly Salary AIT (TDS) Calculation:
 * Annualises recurring monthly pay (basic + allowances) by 12, computes base monthly TDS
 * (annualBaseTax / 12), and adds the incremental annual marginal tax on any one-off payout
 * (overtime + festival bonus) so bonus/OT months neither under-withhold by 1/12 nor over-withhold by 12x.
 */
export function calculateMonthlySalaryTdsPoisha(
  monthlyRecurringGrossPoisha: bigint,
  oneOffPayoutPoisha: bigint = 0n,
  slabs: readonly TaxSlab2024[] = tax_slabs_2024,
  options?: SalaryTdsOptions,
): bigint {
  const recurringMonthly = monthlyRecurringGrossPoisha > 0n ? monthlyRecurringGrossPoisha : 0n;
  const oneOff = oneOffPayoutPoisha > 0n ? oneOffPayoutPoisha : 0n;
  if (recurringMonthly <= 0n && oneOff <= 0n) return 0n;

  const annualBaseGross = recurringMonthly * 12n;
  const annualBaseTax = calculateAnnualSalaryTaxPoisha(annualBaseGross, slabs, options);
  const baseMonthlyTds = annualBaseTax / 12n;

  if (oneOff <= 0n) {
    return baseMonthlyTds;
  }

  const annualWithOneOffTax = calculateAnnualSalaryTaxPoisha(annualBaseGross + oneOff, slabs, options);
  const marginalOneOffTax = annualWithOneOffTax > annualBaseTax ? annualWithOneOffTax - annualBaseTax : 0n;
  return baseMonthlyTds + marginalOneOffTax;
}

/**
 * Section 108 Overtime Formula (208 Statutory Hours Divisor, 2x Basic Rate):
 * For basicSalaryPoisha (B) and otHoursScaled (H_scaled, where 100 = 1.00 hr):
 * otAmountPoisha = floor((B * H_scaled) / 10400n)
 */
export function calculateOvertimePoisha(basicSalaryPoisha: bigint, otHoursScaled: number): bigint {
  if (basicSalaryPoisha <= 0n || otHoursScaled <= 0) return 0n;
  const hScaled = BigInt(Math.max(0, Math.floor(otHoursScaled)));
  return (basicSalaryPoisha * hScaled) / 10400n;
}

/**
 * Section 264 Provident Fund (10% Employee + 10% Employer Match):
 * pfEmployeePoisha = floor((B * pfRateBps) / 10000n)
 * pfEmployerPoisha = pfEmployeePoisha
 */
export function calculatePfPoisha(
  basicSalaryPoisha: bigint,
  pfRateBps: number = DEFAULT_PF_RATE_BPS,
  pfEnrolled: boolean = true,
): { pfEmployeePoisha: bigint; pfEmployerPoisha: bigint } {
  if (!pfEnrolled || basicSalaryPoisha <= 0n || pfRateBps <= 0) {
    return { pfEmployeePoisha: 0n, pfEmployerPoisha: 0n };
  }
  const match = (basicSalaryPoisha * BigInt(pfRateBps)) / 10000n;
  return { pfEmployeePoisha: match, pfEmployerPoisha: match };
}

export function formatBeftn128Record(line: {
  employeeCode: string;
  beneficiaryName: string;
  routingNumber: string;
  accountNumber: string;
  amountPoisha: bigint;
  traceNumber: number;
}): string {
  if (line.amountPoisha <= 0n) {
    throw new AppError(400, 'BEFTN_AMOUNT_INVALID', 'BEFTN 128-column record amount must be positive.');
  }
  if (line.amountPoisha > BEFTN_128_MAX_POISHA) {
    throw new AppError(
      400,
      'BEFTN_AMOUNT_OVERFLOW',
      `BEFTN 128-column record for ${line.employeeCode} exceeds maximum 99,999,999.99 BDT (10-digit poisha field). Split payout or use RTGS.`,
    );
  }
  const cleanRouting = (line.routingNumber || '').replace(/\D/g, '');
  if (cleanRouting.length !== 9) {
    throw new AppError(
      400,
      'BEFTN_ROUTING_INVALID',
      `BEFTN 128-column record for ${line.employeeCode} requires a valid 9-digit bank routing number.`,
    );
  }
  const rawAccount = (line.accountNumber || '').replace(/[\r\n]/g, '').trim();
  if (!rawAccount) {
    throw new AppError(
      400,
      'BEFTN_ACCOUNT_REQUIRED',
      `BEFTN 128-column record for ${line.employeeCode} requires a beneficiary bank account number.`,
    );
  }
  const traceStr = String(line.traceNumber);
  if (!Number.isInteger(line.traceNumber) || line.traceNumber < 1 || traceStr.length > 15) {
    throw new AppError(
      400,
      'BEFTN_TRACE_INVALID',
      'BEFTN trace number must be a positive integer of at most 15 digits.',
    );
  }

  const recordType = '6';
  const txCode = '22'; // Demand Credit
  const cleanAccount = rawAccount.slice(0, 17).padEnd(17, ' ');
  const amountStr = line.amountPoisha.toString().padStart(10, '0');
  const empId = (line.employeeCode || '')
    .replace(/[\r\n]/g, '')
    .trim()
    .slice(0, 15)
    .padEnd(15, ' ');
  const cleanName = (line.beneficiaryName || '')
    .replace(/[\r\n]/g, '')
    .trim()
    .slice(0, 22)
    .padEnd(22, ' ');
  const discData = '01';
  const addendaInd = '0';
  const trace = traceStr.padStart(15, '0');

  const baseRecord = `${recordType}${txCode}${cleanRouting}${cleanAccount}${amountStr}${empId}${cleanName}${discData}${addendaInd}${trace}`;
  return baseRecord.padEnd(128, ' ');
}

// -----------------------------------------------------------------------------
// Database Mapping Helpers
// -----------------------------------------------------------------------------

function mapEmployee(row: any): PayrollEmployeeDto;
function mapEmployee(row: any, includeSensitivePii: boolean): PayrollEmployeeViewDto;
function mapEmployee(row: any, includeSensitivePii = true): PayrollEmployeeViewDto {
  const base: Omit<RedactedPayrollEmployeeDto, 'piiRedacted'> = {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    employeeCode: row.employee_code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    workerClassification: row.worker_classification as WorkerClassification,
    joiningDate: formatDatabaseDate(row.joining_date),
    pfEnrolled: Boolean(row.pf_enrolled),
    pfRateBps: row.pf_rate_bps,
    paymentChannel: row.payment_channel as PaymentChannel,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };

  if (!includeSensitivePii) {
    return { ...base, piiRedacted: true };
  }

  return {
    ...base,
    nidNumber: row.nid_number,
    etin: row.etin,
    basicSalaryPoisha: row.basic_salary_poisha.toString(),
    basicSalaryBdt: formatPoishaAsBdt(row.basic_salary_poisha),
    hraPoisha: row.hra_poisha.toString(),
    hraBdt: formatPoishaAsBdt(row.hra_poisha),
    medicalPoisha: row.medical_poisha.toString(),
    medicalBdt: formatPoishaAsBdt(row.medical_poisha),
    conveyancePoisha: row.conveyance_poisha.toString(),
    conveyanceBdt: formatPoishaAsBdt(row.conveyance_poisha),
    bankName: row.bank_name,
    bankAccountNumber: row.bank_account_number,
    bankRoutingNumber: row.bank_routing_number,
    mfsNumber: row.mfs_number,
    piiRedacted: false,
  };
}

function mapRunLine(row: any): PayrollRunLineDto;
function mapRunLine(row: any, includeSensitivePii: boolean): PayrollRunLineViewDto;
function mapRunLine(row: any, includeSensitivePii = true): PayrollRunLineViewDto {
  const base: Omit<RedactedPayrollRunLineDto, 'piiRedacted'> = {
    id: row.id,
    runId: row.run_id,
    employeeId: row.employee_id,
    employeeCode: row.employee_code,
    employeeNameEn: row.employee_name_en ?? row.name_en,
    employeeNameBn: row.employee_name_bn ?? row.name_bn,
    workerClassification: (row.worker_classification ?? 'PERMANENT') as WorkerClassification,
    paymentChannel: (row.payment_channel ?? 'BANK') as PaymentChannel,
    branchNameEn: row.branch_name_en ?? null,
  };

  if (!includeSensitivePii) {
    return { ...base, piiRedacted: true };
  }

  const otScaled = row.ot_hours_scaled ?? 0;
  return {
    ...base,
    bankName: row.bank_name,
    bankAccountNumber: row.bank_account_number,
    bankRoutingNumber: row.bank_routing_number,
    mfsNumber: row.mfs_number,
    etin: row.etin,
    basicPoisha: row.basic_poisha.toString(),
    basicBdt: formatPoishaAsBdt(row.basic_poisha),
    hraPoisha: row.hra_poisha.toString(),
    hraBdt: formatPoishaAsBdt(row.hra_poisha),
    medicalPoisha: row.medical_poisha.toString(),
    medicalBdt: formatPoishaAsBdt(row.medical_poisha),
    conveyancePoisha: row.conveyance_poisha.toString(),
    conveyanceBdt: formatPoishaAsBdt(row.conveyance_poisha),
    otHoursScaled: otScaled,
    otHoursFormatted: (otScaled / 100).toFixed(2),
    otAmountPoisha: row.ot_amount_poisha.toString(),
    otAmountBdt: formatPoishaAsBdt(row.ot_amount_poisha),
    festivalBonusPoisha: row.festival_bonus_poisha.toString(),
    festivalBonusBdt: formatPoishaAsBdt(row.festival_bonus_poisha),
    grossPayPoisha: row.gross_pay_poisha.toString(),
    grossPayBdt: formatPoishaAsBdt(row.gross_pay_poisha),
    pfEmployeePoisha: row.pf_employee_poisha.toString(),
    pfEmployeeBdt: formatPoishaAsBdt(row.pf_employee_poisha),
    pfEmployerPoisha: row.pf_employer_poisha.toString(),
    pfEmployerBdt: formatPoishaAsBdt(row.pf_employer_poisha),
    tdsPoisha: row.tds_poisha.toString(),
    tdsBdt: formatPoishaAsBdt(row.tds_poisha),
    netPayPoisha: row.net_pay_poisha.toString(),
    netPayBdt: formatPoishaAsBdt(row.net_pay_poisha),
    piiRedacted: false,
  };
}

function mapRun<TLine = PayrollRunLineDto>(row: any, lines?: TLine[]): PayrollRunDto<TLine> {
  return {
    id: row.id,
    companyId: row.company_id,
    periodId: row.period_id,
    periodCode: row.period_code,
    batchDate: formatDatabaseDate(row.batch_date),
    totalBasicPoisha: row.total_basic_poisha.toString(),
    totalBasicBdt: formatPoishaAsBdt(row.total_basic_poisha),
    totalGrossPoisha: row.total_gross_poisha.toString(),
    totalGrossBdt: formatPoishaAsBdt(row.total_gross_poisha),
    totalOtPoisha: row.total_ot_poisha.toString(),
    totalOtBdt: formatPoishaAsBdt(row.total_ot_poisha),
    totalBonusPoisha: row.total_bonus_poisha.toString(),
    totalBonusBdt: formatPoishaAsBdt(row.total_bonus_poisha),
    totalTdsPoisha: row.total_tds_poisha.toString(),
    totalTdsBdt: formatPoishaAsBdt(row.total_tds_poisha),
    totalPfEmployeePoisha: row.total_pf_employee_poisha.toString(),
    totalPfEmployeeBdt: formatPoishaAsBdt(row.total_pf_employee_poisha),
    totalPfEmployerPoisha: row.total_pf_employer_poisha.toString(),
    totalPfEmployerBdt: formatPoishaAsBdt(row.total_pf_employer_poisha),
    netPayablePoisha: row.net_payable_poisha.toString(),
    netPayableBdt: formatPoishaAsBdt(row.net_payable_poisha),
    status: row.status as PayrollRunStatus,
    journalId: row.journal_id,
    journalNumber: row.journal_number,
    createdBy: row.created_by ?? null,
    approvedBy: row.approved_by,
    approvedByName: row.approved_by_name,
    approvedAt: row.approved_at ? row.approved_at.toISOString() : null,
    postedBy: row.posted_by,
    postedByName: row.posted_by_name,
    postedAt: row.posted_at ? row.posted_at.toISOString() : null,
    linesCount: Number(row.lines_count ?? lines?.length ?? 0),
    lines,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// -----------------------------------------------------------------------------
// Chart of Accounts Payroll Auto-Resolution & Helpers
// -----------------------------------------------------------------------------

async function getCompanyOrgId(client: Queryable, companyId: string): Promise<string> {
  const res = await client.query<{ organisation_id: string }>(`SELECT organisation_id FROM companies WHERE id = $1`, [
    companyId,
  ]);
  if (!res.rows[0]) throw new AppError(404, 'COMPANY_NOT_FOUND', 'Company not found.');
  return res.rows[0].organisation_id;
}

async function ensurePayrollAccounts(client: PoolClient, companyId: string): Promise<Record<string, string>> {
  const accountDefs = [
    {
      code: '5205',
      nameEn: 'Salaries, Wages & Staff Benefits',
      nameBn: 'বেতন, মজুরি ও কর্মচারী ভাতা',
      accountType: 'EXPENSE',
      subCategory: 'OPERATING_EXPENSE',
      ifrsCategory: 'OPERATING',
      controlSubledger: 'NONE',
    },
    {
      code: '2141',
      nameEn: 'Salary TDS Withheld Payable',
      nameBn: 'বেতন উৎসে আয়কর প্রদেয়',
      accountType: 'LIABILITY',
      subCategory: 'CURRENT_LIABILITY',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'TDS_PAYABLE',
    },
    {
      code: '2142',
      nameEn: 'Employee & Employer Provident Fund Payable',
      nameBn: 'কর্মচারী ও নিয়োগকর্তার প্রভিডেন্ট ফান্ড প্রদেয়',
      accountType: 'LIABILITY',
      subCategory: 'CURRENT_LIABILITY',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
    },
    {
      code: '2170',
      nameEn: 'Net Salaries & Wages Payable',
      nameBn: 'নিট বেতন ও মজুরি প্রদেয়',
      accountType: 'LIABILITY',
      subCategory: 'CURRENT_LIABILITY',
      ifrsCategory: 'NA_BALANCE_SHEET',
      controlSubledger: 'NONE',
    },
  ];

  const existing = await client.query<{ id: string; code: string }>(
    `SELECT id, code FROM accounts WHERE company_id = $1 AND code = ANY($2)`,
    [companyId, accountDefs.map((a) => a.code)],
  );

  const accountMap: Record<string, string> = {};
  for (const row of existing.rows) {
    accountMap[row.code] = row.id;
  }

  for (const def of accountDefs) {
    if (!accountMap[def.code]) {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO accounts (
           company_id, code, name_en, name_bn, account_type, sub_category,
           ifrs_category, control_subledger, currency, tax_mapping_json, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'BDT', '{}', true)
         ON CONFLICT (company_id, code) DO UPDATE SET is_active = true
         RETURNING id`,
        [
          companyId,
          def.code,
          def.nameEn,
          def.nameBn,
          def.accountType,
          def.subCategory,
          def.ifrsCategory,
          def.controlSubledger,
        ],
      );
      accountMap[def.code] = ins.rows[0]!.id;
    }
  }

  return accountMap;
}

async function loadTaxSlabs2024(client: PoolClient): Promise<readonly TaxSlab2024[]> {
  const reg = await client.query<{ rel: string | null }>(`SELECT to_regclass('public.tax_slabs_2024')::text AS rel`);
  if (!reg.rows[0]?.rel) return tax_slabs_2024;
  await client.query('SAVEPOINT load_tax_slabs_2024');
  try {
    const res = await client.query<{ band_poisha: string | null; rate_bps: number }>(
      `SELECT band_poisha, rate_bps FROM tax_slabs_2024 ORDER BY slab_order ASC`,
    );
    await client.query('RELEASE SAVEPOINT load_tax_slabs_2024');
    if (res.rows.length > 0) {
      return res.rows.map((r) => ({
        bandPoisha: r.band_poisha === null ? null : BigInt(r.band_poisha),
        rateBps: Number(r.rate_bps),
      }));
    }
  } catch {
    await client.query('ROLLBACK TO SAVEPOINT load_tax_slabs_2024');
    await client.query('RELEASE SAVEPOINT load_tax_slabs_2024');
  }
  return tax_slabs_2024;
}

async function resolvePayrollDisbursementBankGlAccount(
  client: PoolClient,
  companyId: string,
  bankAccountId: string | null | undefined,
): Promise<{ bankAccountId: string | null; glAccountId: string }> {
  if (bankAccountId !== undefined) {
    if (!bankAccountId) {
      throw new AppError(
        400,
        'BANK_ACCOUNT_REQUIRED',
        'A valid active bank account is required to disburse a payroll run.',
      );
    }
    const bankRes = await client.query<{ id: string; gl_account_id: string | null }>(
      `SELECT id, gl_account_id
         FROM bank_accounts
        WHERE company_id = $1 AND id = $2 AND status = 'ACTIVE'`,
      [companyId, bankAccountId],
    );
    const bank = bankRes.rows[0];
    if (!bank?.gl_account_id) {
      throw new AppError(
        400,
        'INVALID_BANK_ACCOUNT',
        'The selected bank account was not found, is inactive, or has no mapped GL account.',
      );
    }
    return { bankAccountId: bank.id, glAccountId: bank.gl_account_id };
  }

  const defaultBankRes = await client.query<{ id: string; gl_account_id: string | null }>(
    `SELECT id, gl_account_id
       FROM bank_accounts
      WHERE company_id = $1 AND status = 'ACTIVE' AND gl_account_id IS NOT NULL
      ORDER BY created_at ASC
      LIMIT 1`,
    [companyId],
  );
  if (defaultBankRes.rows[0]?.gl_account_id) {
    return {
      bankAccountId: defaultBankRes.rows[0].id,
      glAccountId: defaultBankRes.rows[0].gl_account_id,
    };
  }

  const existingGl = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE company_id = $1 AND code = '1111' LIMIT 1`,
    [companyId],
  );
  if (existingGl.rows[0]) {
    return { bankAccountId: null, glAccountId: existingGl.rows[0].id };
  }

  const insGl = await client.query<{ id: string }>(
    `INSERT INTO accounts (
       company_id, code, name_en, name_bn, account_type, sub_category,
       ifrs_category, control_subledger, currency, tax_mapping_json, is_active
     ) VALUES ($1, '1111', 'Bank Current Account (Primary)', 'ব্যাংক চলতি হিসাব (প্রধান)',
               'ASSET', 'CURRENT_ASSET', 'NA_BALANCE_SHEET', 'BANK_MFS', 'BDT', '{}', true)
     ON CONFLICT (company_id, code) DO UPDATE SET is_active = true
     RETURNING id`,
    [companyId],
  );
  return { bankAccountId: null, glAccountId: insGl.rows[0]!.id };
}

// -----------------------------------------------------------------------------
// Employee CRUD Service
// -----------------------------------------------------------------------------

export async function listEmployees(
  database: Queryable,
  companyId: string,
  options?: { status?: string; branchId?: string },
): Promise<PayrollEmployeeDto[]>;
export async function listEmployees(
  database: Queryable,
  companyId: string,
  options: { status?: string; branchId?: string; includeSensitivePii: boolean },
): Promise<PayrollEmployeeViewDto[]>;
export async function listEmployees(
  database: Queryable,
  companyId: string,
  options: { status?: string; branchId?: string; includeSensitivePii?: boolean } = {},
): Promise<PayrollEmployeeViewDto[]> {
  const conditions = ['company_id = $1'];
  const values: any[] = [companyId];
  const includeSensitivePii = options.includeSensitivePii ?? true;

  if (options.status) {
    values.push(options.status);
    conditions.push(`status = $${values.length}`);
  }
  if (options.branchId) {
    values.push(options.branchId);
    conditions.push(`branch_id = $${values.length}`);
  }

  const query = `
    SELECT id, company_id, branch_id, employee_code, name_en, name_bn,
           worker_classification, nid_number, etin, joining_date,
           basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha,
           pf_enrolled, pf_rate_bps, payment_channel, bank_name,
           bank_account_number, bank_routing_number, mfs_number, status,
           created_at, updated_at
      FROM payroll_employees
     WHERE ${conditions.join(' AND ')}
     ORDER BY employee_code ASC
  `;

  const result = await database.query(query, values);
  return result.rows.map((row) => mapEmployee(row, includeSensitivePii));
}

export async function getEmployee(
  database: Queryable,
  companyId: string,
  employeeId: string,
): Promise<PayrollEmployeeDto | null>;
export async function getEmployee(
  database: Queryable,
  companyId: string,
  employeeId: string,
  options: { includeSensitivePii: boolean },
): Promise<PayrollEmployeeViewDto | null>;
export async function getEmployee(
  database: Queryable,
  companyId: string,
  employeeId: string,
  options: { includeSensitivePii?: boolean } = {},
): Promise<PayrollEmployeeViewDto | null> {
  const result = await database.query(`SELECT * FROM payroll_employees WHERE company_id = $1 AND id = $2`, [
    companyId,
    employeeId,
  ]);
  const includeSensitivePii = options.includeSensitivePii ?? true;
  return result.rows[0] ? mapEmployee(result.rows[0], includeSensitivePii) : null;
}

export async function createEmployee(pool: Pool, input: CreateEmployeeInput): Promise<PayrollEmployeeDto> {
  return withTransaction(pool, async (client) => {
    if (input.idempotencyKey) {
      const priorAudit = await client.query<{ entity_id: string }>(
        `SELECT entity_id
           FROM audit_events
          WHERE company_id = $1
            AND action = 'payroll.employee_created'
            AND after_json->>'idempotencyKey' = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [input.companyId, input.idempotencyKey],
      );
      if (priorAudit.rows[0]?.entity_id) {
        const replayed = await getEmployee(client, input.companyId, priorAudit.rows[0].entity_id);
        if (replayed) return replayed;
      }
    }

    const normalisedCode = input.employeeCode.trim().toUpperCase();
    const existing = await client.query(
      `SELECT id FROM payroll_employees WHERE company_id = $1 AND employee_code = $2`,
      [input.companyId, normalisedCode],
    );
    if (existing.rows[0]) {
      throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', `Employee code ${normalisedCode} already exists.`);
    }

    const res = await client.query(
      `INSERT INTO payroll_employees (
         company_id, branch_id, employee_code, name_en, name_bn,
         worker_classification, nid_number, etin, joining_date,
         basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha,
         pf_enrolled, pf_rate_bps, payment_channel, bank_name,
         bank_account_number, bank_routing_number, mfs_number, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'ACTIVE')
       RETURNING *`,
      [
        input.companyId,
        input.branchId ?? null,
        normalisedCode,
        input.nameEn.trim(),
        input.nameBn?.trim() ?? null,
        input.workerClassification,
        input.nidNumber?.trim() ?? null,
        input.etin?.trim() ?? null,
        input.joiningDate,
        input.basicSalaryPoisha.toString(),
        input.hraPoisha.toString(),
        input.medicalPoisha.toString(),
        input.conveyancePoisha.toString(),
        input.pfEnrolled ?? true,
        input.pfRateBps ?? DEFAULT_PF_RATE_BPS,
        input.paymentChannel ?? 'BANK',
        input.bankName?.trim() ?? null,
        input.bankAccountNumber?.trim() ?? null,
        input.bankRoutingNumber?.trim() ?? null,
        input.mfsNumber?.trim() ?? null,
      ],
    );

    const emp = mapEmployee(res.rows[0]);
    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.employee_created',
      entityType: 'payroll_employees',
      entityId: emp.id,
      after: {
        employeeCode: emp.employeeCode,
        nameEn: emp.nameEn,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });
    return emp;
  });
}

export async function updateEmployee(pool: Pool, input: UpdateEmployeeInput): Promise<PayrollEmployeeDto> {
  return withTransaction(pool, async (client) => {
    const existing = await client.query(
      `SELECT * FROM payroll_employees WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.id],
    );
    if (!existing.rows[0]) {
      throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee was not found.');
    }
    const current = existing.rows[0];

    const updated = await client.query(
      `UPDATE payroll_employees
          SET branch_id = $3,
              employee_code = $4,
              name_en = $5,
              name_bn = $6,
              worker_classification = $7,
              nid_number = $8,
              etin = $9,
              joining_date = $10,
              basic_salary_poisha = $11,
              hra_poisha = $12,
              medical_poisha = $13,
              conveyance_poisha = $14,
              pf_enrolled = $15,
              pf_rate_bps = $16,
              payment_channel = $17,
              bank_name = $18,
              bank_account_number = $19,
              bank_routing_number = $20,
              mfs_number = $21,
              status = $22,
              updated_at = now()
        WHERE company_id = $1 AND id = $2
        RETURNING *`,
      [
        input.companyId,
        input.id,
        input.branchId !== undefined ? input.branchId : current.branch_id,
        input.employeeCode !== undefined ? input.employeeCode.trim().toUpperCase() : current.employee_code,
        input.nameEn !== undefined ? input.nameEn.trim() : current.name_en,
        input.nameBn !== undefined ? (input.nameBn?.trim() ?? null) : current.name_bn,
        input.workerClassification !== undefined ? input.workerClassification : current.worker_classification,
        input.nidNumber !== undefined ? (input.nidNumber?.trim() ?? null) : current.nid_number,
        input.etin !== undefined ? (input.etin?.trim() ?? null) : current.etin,
        input.joiningDate !== undefined ? input.joiningDate : current.joining_date,
        input.basicSalaryPoisha !== undefined ? input.basicSalaryPoisha.toString() : current.basic_salary_poisha,
        input.hraPoisha !== undefined ? input.hraPoisha.toString() : current.hra_poisha,
        input.medicalPoisha !== undefined ? input.medicalPoisha.toString() : current.medical_poisha,
        input.conveyancePoisha !== undefined ? input.conveyancePoisha.toString() : current.conveyance_poisha,
        input.pfEnrolled !== undefined ? input.pfEnrolled : current.pf_enrolled,
        input.pfRateBps !== undefined ? input.pfRateBps : current.pf_rate_bps,
        input.paymentChannel !== undefined ? input.paymentChannel : current.payment_channel,
        input.bankName !== undefined ? (input.bankName?.trim() ?? null) : current.bank_name,
        input.bankAccountNumber !== undefined ? (input.bankAccountNumber?.trim() ?? null) : current.bank_account_number,
        input.bankRoutingNumber !== undefined ? (input.bankRoutingNumber?.trim() ?? null) : current.bank_routing_number,
        input.mfsNumber !== undefined ? (input.mfsNumber?.trim() ?? null) : current.mfs_number,
        input.status !== undefined ? input.status : current.status,
      ],
    );

    const emp = mapEmployee(updated.rows[0]);
    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.employee_updated',
      entityType: 'payroll_employees',
      entityId: emp.id,
      after: { employeeCode: emp.employeeCode },
    });
    return emp;
  });
}

// -----------------------------------------------------------------------------
// Payroll Runs & Calculations
// -----------------------------------------------------------------------------

export async function listPayrollRuns(database: Queryable, companyId: string): Promise<PayrollRunDto[]> {
  const query = `
    SELECT r.*, p.code AS period_code, j.journal_number,
           u_app.name AS approved_by_name, u_pos.name AS posted_by_name,
           (SELECT COUNT(*) FROM payroll_run_lines l WHERE l.company_id = r.company_id AND l.run_id = r.id) AS lines_count
      FROM payroll_runs r
      JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
      LEFT JOIN journals j ON j.company_id = r.company_id AND j.id = r.journal_id
      LEFT JOIN users u_app ON u_app.id = r.approved_by
      LEFT JOIN users u_pos ON u_pos.id = r.posted_by
     WHERE r.company_id = $1
     ORDER BY r.batch_date DESC, r.created_at DESC
  `;
  const result = await database.query(query, [companyId]);
  return result.rows.map((row) => mapRun(row));
}

export async function getPayrollRun(
  database: Queryable,
  companyId: string,
  runId: string,
): Promise<PayrollRunDto<PayrollRunLineDto> | null>;
export async function getPayrollRun(
  database: Queryable,
  companyId: string,
  runId: string,
  options: { includeSensitivePii: boolean },
): Promise<PayrollRunDto<PayrollRunLineViewDto> | null>;
export async function getPayrollRun(
  database: Queryable,
  companyId: string,
  runId: string,
  options: { includeSensitivePii?: boolean } = {},
): Promise<PayrollRunDto<PayrollRunLineViewDto> | null> {
  const runRes = await database.query(
    `SELECT r.*, p.code AS period_code, j.journal_number,
            u_app.name AS approved_by_name, u_pos.name AS posted_by_name
       FROM payroll_runs r
       JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
       LEFT JOIN journals j ON j.company_id = r.company_id AND j.id = r.journal_id
       LEFT JOIN users u_app ON u_app.id = r.approved_by
       LEFT JOIN users u_pos ON u_pos.id = r.posted_by
      WHERE r.company_id = $1 AND r.id = $2`,
    [companyId, runId],
  );
  if (!runRes.rows[0]) return null;

  const linesRes = await database.query(
    `SELECT l.*, e.employee_code, e.name_en AS employee_name_en, e.name_bn AS employee_name_bn,
            e.worker_classification, e.payment_channel, e.bank_name, e.bank_account_number,
            e.bank_routing_number, e.mfs_number, e.etin,
            b.name_en AS branch_name_en
       FROM payroll_run_lines l
       JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
       LEFT JOIN branches b ON b.company_id = e.company_id AND b.id = e.branch_id
      WHERE l.company_id = $1 AND l.run_id = $2
      ORDER BY e.employee_code ASC`,
    [companyId, runId],
  );

  const includeSensitivePii = options.includeSensitivePii ?? true;
  const lines = linesRes.rows.map((row) => mapRunLine(row, includeSensitivePii));
  return mapRun(runRes.rows[0], lines);
}

export async function computeOrSavePayrollDraft(pool: Pool, input: ComputePayrollInput): Promise<PayrollRunDto> {
  return withTransaction(pool, async (client) => {
    // 1. Period verification
    const periodRes = await client.query(
      `SELECT id, code AS period_code, status, start_date, end_date FROM periods WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.periodId],
    );
    if (!periodRes.rows[0]) {
      throw new AppError(404, 'PERIOD_NOT_FOUND', 'Fiscal period was not found.');
    }
    const period = periodRes.rows[0];
    if (period.status !== 'OPEN') {
      throw new AppError(
        409,
        'PERIOD_LOCKED',
        `Cannot create or edit payroll for locked period ${period.period_code}.`,
      );
    }

    // 2. Existing run check
    const existingRunRes = await client.query(
      `SELECT id, status FROM payroll_runs WHERE company_id = $1 AND period_id = $2 FOR UPDATE`,
      [input.companyId, input.periodId],
    );
    const existingRun = existingRunRes.rows[0];
    if (existingRun && (existingRun.status === 'POSTED' || existingRun.status === 'DISBURSED')) {
      throw new AppError(
        409,
        'PAYROLL_ALREADY_POSTED',
        'Payroll for this period has already been posted to the General Ledger.',
      );
    }

    // 3. Load active employees
    const employeesRes = await client.query(
      `SELECT * FROM payroll_employees WHERE company_id = $1 AND status = 'ACTIVE' ORDER BY employee_code ASC`,
      [input.companyId],
    );
    if (employeesRes.rows.length === 0) {
      throw new AppError(400, 'NO_ACTIVE_EMPLOYEES', 'There are no active employees on the register.');
    }

    // 4. Index adjustments by employeeId
    const adjustmentsMap = new Map<
      string,
      {
        otHoursScaled?: number;
        festivalBonusPoisha?: bigint;
        tdsPoisha?: bigint;
        taxpayerCategory?: SalaryTaxpayerCategory;
        minimumAnnualTaxPoisha?: bigint;
      }
    >();
    if (input.adjustments) {
      for (const adj of input.adjustments) {
        adjustmentsMap.set(adj.employeeId, adj);
      }
    }

    // 5. Compute each employee line (including ITA 2023 s.86 progressive monthly AIT when not overridden)
    const activeTaxSlabs = await loadTaxSlabs2024(client);
    const bonusRateBps = input.festivalBonusRateBps ?? DEFAULT_FESTIVAL_BONUS_BPS;

    let totalBasic = 0n;
    let totalGross = 0n;
    let totalOt = 0n;
    let totalBonus = 0n;
    let totalTds = 0n;
    let totalPfEmployee = 0n;
    let totalPfEmployer = 0n;
    let netPayable = 0n;

    const computedLines = employeesRes.rows.map((emp) => {
      const basic = BigInt(emp.basic_salary_poisha);
      const hra = BigInt(emp.hra_poisha);
      const medical = BigInt(emp.medical_poisha);
      const conveyance = BigInt(emp.conveyance_poisha);

      const adj = adjustmentsMap.get(emp.id);
      const otHoursScaled = adj?.otHoursScaled ?? 0;
      const otAmount = calculateOvertimePoisha(basic, otHoursScaled);

      let festivalBonus = 0n;
      if (adj?.festivalBonusPoisha !== undefined) {
        festivalBonus = adj.festivalBonusPoisha;
      } else if (input.includeFestivalBonus) {
        festivalBonus = (basic * BigInt(bonusRateBps)) / 10000n;
      }

      const monthlyRecurringGross = basic + hra + medical + conveyance;
      const oneOffPayout = otAmount + festivalBonus;
      const gross = monthlyRecurringGross + oneOffPayout;

      const { pfEmployeePoisha, pfEmployerPoisha } = calculatePfPoisha(
        basic,
        emp.pf_rate_bps ?? DEFAULT_PF_RATE_BPS,
        Boolean(emp.pf_enrolled),
      );

      const taxpayerCategory = adj?.taxpayerCategory ?? input.taxpayerCategory;
      const minimumAnnualTaxPoisha = adj?.minimumAnnualTaxPoisha ?? input.minimumAnnualTaxPoisha;
      const tdsOptions: SalaryTdsOptions | undefined =
        taxpayerCategory !== undefined || minimumAnnualTaxPoisha !== undefined
          ? {
              ...(taxpayerCategory !== undefined ? { taxpayerCategory } : {}),
              ...(minimumAnnualTaxPoisha !== undefined ? { minimumAnnualTaxPoisha } : {}),
            }
          : undefined;

      const tds =
        adj?.tdsPoisha !== undefined
          ? adj.tdsPoisha
          : calculateMonthlySalaryTdsPoisha(monthlyRecurringGross, oneOffPayout, activeTaxSlabs, tdsOptions);
      const net = gross - pfEmployeePoisha - tds;
      if (net < 0n) {
        throw new AppError(400, 'NEGATIVE_NET_PAY', `Net pay for employee ${emp.employee_code} cannot be negative.`);
      }

      totalBasic += basic;
      totalGross += gross;
      totalOt += otAmount;
      totalBonus += festivalBonus;
      totalPfEmployee += pfEmployeePoisha;
      totalPfEmployer += pfEmployerPoisha;
      totalTds += tds;
      netPayable += net;

      return {
        employeeId: emp.id,
        basic,
        hra,
        medical,
        conveyance,
        otHoursScaled,
        otAmount,
        festivalBonus,
        gross,
        pfEmployeePoisha,
        pfEmployerPoisha,
        tds,
        net,
      };
    });

    const runId = existingRun ? existingRun.id : randomUUID();

    if (existingRun) {
      await client.query(
        `UPDATE payroll_runs
            SET batch_date = $3,
                total_basic_poisha = $4,
                total_gross_poisha = $5,
                total_ot_poisha = $6,
                total_bonus_poisha = $7,
                total_tds_poisha = $8,
                total_pf_employee_poisha = $9,
                total_pf_employer_poisha = $10,
                net_payable_poisha = $11,
                status = 'DRAFT',
                created_by = $12,
                approved_by = NULL,
                approved_at = NULL,
                updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [
          input.companyId,
          runId,
          input.batchDate,
          totalBasic.toString(),
          totalGross.toString(),
          totalOt.toString(),
          totalBonus.toString(),
          totalTds.toString(),
          totalPfEmployee.toString(),
          totalPfEmployer.toString(),
          netPayable.toString(),
          input.userId,
        ],
      );
      await client.query(`DELETE FROM payroll_run_lines WHERE company_id = $1 AND run_id = $2`, [
        input.companyId,
        runId,
      ]);
    } else {
      await client.query(
        `INSERT INTO payroll_runs (
           id, company_id, period_id, batch_date, total_basic_poisha, total_gross_poisha,
           total_ot_poisha, total_bonus_poisha, total_tds_poisha, total_pf_employee_poisha,
           total_pf_employer_poisha, net_payable_poisha, status, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'DRAFT',$13)`,
        [
          runId,
          input.companyId,
          input.periodId,
          input.batchDate,
          totalBasic.toString(),
          totalGross.toString(),
          totalOt.toString(),
          totalBonus.toString(),
          totalTds.toString(),
          totalPfEmployee.toString(),
          totalPfEmployer.toString(),
          netPayable.toString(),
          input.userId,
        ],
      );
    }

    for (const line of computedLines) {
      await client.query(
        `INSERT INTO payroll_run_lines (
           id, company_id, run_id, employee_id, basic_poisha, hra_poisha, medical_poisha,
           conveyance_poisha, ot_hours_scaled, ot_amount_poisha, festival_bonus_poisha,
           gross_pay_poisha, pf_employee_poisha, pf_employer_poisha, tds_poisha, net_pay_poisha
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          randomUUID(),
          input.companyId,
          runId,
          line.employeeId,
          line.basic.toString(),
          line.hra.toString(),
          line.medical.toString(),
          line.conveyance.toString(),
          line.otHoursScaled,
          line.otAmount.toString(),
          line.festivalBonus.toString(),
          line.gross.toString(),
          line.pfEmployeePoisha.toString(),
          line.pfEmployerPoisha.toString(),
          line.tds.toString(),
          line.net.toString(),
        ],
      );
    }

    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.draft_saved',
      entityType: 'payroll_runs',
      entityId: runId,
      after: {
        periodCode: period.period_code,
        employeesCount: computedLines.length,
        netPayablePoisha: netPayable.toString(),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const fullRun = await getPayrollRun(client, input.companyId, runId);
    return fullRun!;
  });
}

export async function approvePayrollRun(
  pool: Pool,
  input: { companyId: string; runId: string; userId: string; idempotencyKey?: string | null },
): Promise<PayrollRunDto> {
  return withTransaction(pool, async (client) => {
    const runRes = await client.query<{ id: string; status: string; created_by: string | null }>(
      `SELECT id, status, created_by FROM payroll_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    const run = runRes.rows[0];

    if (input.idempotencyKey) {
      const priorAudit = await client.query<{
        id: string;
        entity_id: string | null;
        actor_user_id: string | null;
      }>(
        `SELECT id, entity_id, actor_user_id
           FROM audit_events
          WHERE company_id = $1
            AND action = 'payroll.run_approved'
            AND after_json->>'idempotencyKey' = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [input.companyId, input.idempotencyKey],
      );
      const prior = priorAudit.rows[0];
      if (prior) {
        if (prior.entity_id !== input.runId) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'That Idempotency-Key was already used for another payroll approval.',
          );
        }
        if (prior.actor_user_id && prior.actor_user_id !== input.userId) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'That Idempotency-Key was already used by another approver.',
          );
        }
        if (run.status === 'APPROVED' || run.status === 'POSTED' || run.status === 'DISBURSED') {
          const existing = await getPayrollRun(client, input.companyId, input.runId);
          return existing!;
        }
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'That Idempotency-Key was already consumed for an earlier approval of this payroll run.',
        );
      }
    }

    if (run.status !== 'DRAFT') {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', `Cannot approve payroll in ${run.status} status.`);
    }
    if (run.created_by && run.created_by === input.userId) {
      throw new AppError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'The user who prepared this payroll draft cannot approve it (maker-checker segregation).',
      );
    }
    const lineCheck = await client.query<{ id: string }>(
      `SELECT id FROM payroll_run_lines WHERE company_id = $1 AND run_id = $2 LIMIT 1`,
      [input.companyId, input.runId],
    );
    if (!lineCheck.rows[0]) {
      throw new AppError(400, 'PAYROLL_EMPTY', 'Payroll run contains no lines to approve.');
    }

    const upd = await client.query(
      `UPDATE payroll_runs
          SET status = 'APPROVED',
              approved_by = $3,
              approved_at = now(),
              updated_at = now()
        WHERE company_id = $1 AND id = $2 AND status = 'DRAFT'`,
      [input.companyId, input.runId, input.userId],
    );
    if (upd.rowCount !== 1) {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', 'Payroll run status changed concurrently during approval.');
    }

    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.run_approved',
      entityType: 'payroll_runs',
      entityId: input.runId,
      after: {
        approvedBy: input.userId,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const updated = await getPayrollRun(client, input.companyId, input.runId);
    return updated!;
  });
}

/**
 * Atomic Payroll GL Journal Posting (aligned with canonical defaultCoa.ts):
 * DR 5205 Salaries, Wages & Staff Benefits: Basic + Allowances + Overtime + Festival Bonus + Employer PF
 * CR 2141 Salary TDS Withheld Payable (Economic Code 1/1141/0010/0112): sum(tdsPoisha)
 * CR 2142 Employee & Employer Provident Fund Payable: sum(pfEmployeePoisha + pfEmployerPoisha)
 * CR 2170 Net Salaries & Wages Payable: sum(netPayPoisha)
 */
export async function postPayrollRun(
  pool: Pool,
  input: {
    companyId: string;
    runId: string;
    userId: string;
    idempotencyKey?: string | null;
    sessionId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  },
): Promise<{ run: PayrollRunDto; journalId: string }> {
  return withTransaction(pool, async (client) => {
    // 1. Lock and load run
    const runRes = await client.query(
      `SELECT r.*, p.code AS period_code, p.end_date AS period_end_date
         FROM payroll_runs r
         JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
        WHERE r.company_id = $1 AND r.id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    const run = runRes.rows[0];

    if (run.status === 'POSTED' || run.status === 'DISBURSED') {
      if (input.idempotencyKey && run.journal_id) {
        const journalKeyRes = await client.query<{ id: string }>(
          `SELECT id FROM journals WHERE company_id = $1 AND id = $2 AND idempotency_key = $3 LIMIT 1`,
          [input.companyId, run.journal_id, input.idempotencyKey],
        );
        if (journalKeyRes.rows[0]) {
          const existingRun = await getPayrollRun(client, input.companyId, input.runId);
          return { run: existingRun!, journalId: run.journal_id as string };
        }
      }
      throw new AppError(409, 'PAYROLL_ALREADY_POSTED', 'This payroll run is already posted to the General Ledger.');
    }
    if (run.status !== 'APPROVED') {
      throw new AppError(
        409,
        'PAYROLL_NOT_APPROVED',
        'Payroll run must be APPROVED before posting to the General Ledger.',
      );
    }

    // 2. Load lines
    const linesRes = await client.query(`SELECT * FROM payroll_run_lines WHERE company_id = $1 AND run_id = $2`, [
      input.companyId,
      input.runId,
    ]);
    if (linesRes.rows.length === 0) {
      throw new AppError(400, 'PAYROLL_EMPTY', 'Payroll run contains no lines to post.');
    }

    // 3. Resolve canonical COA accounts (5205, 2141, 2142, 2170)
    const accountMap = await ensurePayrollAccounts(client, input.companyId);

    // 4. Calculate journal legs
    let drSalaries = 0n; // Basic + HRA + Medical + Conveyance
    let drOvertime = 0n; // Overtime
    let drBonus = 0n; // Festival bonus
    let drEmployerPf = 0n; // Employer PF
    let cr2141 = 0n; // Salary TDS
    let cr2142 = 0n; // Employee PF + Employer PF
    let cr2170 = 0n; // Net Salaries Payable

    for (const line of linesRes.rows) {
      const basic = BigInt(line.basic_poisha);
      const hra = BigInt(line.hra_poisha);
      const medical = BigInt(line.medical_poisha);
      const conveyance = BigInt(line.conveyance_poisha);
      const ot = BigInt(line.ot_amount_poisha);
      const bonus = BigInt(line.festival_bonus_poisha);
      const pfEmp = BigInt(line.pf_employee_poisha);
      const pfEmpr = BigInt(line.pf_employer_poisha);
      const tds = BigInt(line.tds_poisha);
      const net = BigInt(line.net_pay_poisha);

      drSalaries += basic + hra + medical + conveyance;
      drOvertime += ot;
      drBonus += bonus;
      drEmployerPf += pfEmpr;

      cr2141 += tds;
      cr2142 += pfEmp + pfEmpr;
      cr2170 += net;
    }

    const totalDebits = drSalaries + drOvertime + drBonus + drEmployerPf;
    const totalCredits = cr2141 + cr2142 + cr2170;

    if (totalDebits !== totalCredits) {
      throw new AppError(
        500,
        'PAYROLL_JOURNAL_UNBALANCED',
        `Payroll journal debits (${totalDebits}) do not equal credits (${totalCredits}).`,
      );
    }

    const journalLines: Array<{ accountId: string; debit: string; credit: string; memo?: string }> = [];

    if (drSalaries > 0n) {
      journalLines.push({
        accountId: accountMap['5205']!,
        debit: formatPoishaAsBdt(drSalaries),
        credit: '0.00',
        memo: 'Salaries & Wages Expense (Basic & Standard Allowances)',
      });
    }
    if (drOvertime > 0n) {
      journalLines.push({
        accountId: accountMap['5205']!,
        debit: formatPoishaAsBdt(drOvertime),
        credit: '0.00',
        memo: 'Overtime Allowance Expense (Section 108 double-rate)',
      });
    }
    if (drBonus > 0n) {
      journalLines.push({
        accountId: accountMap['5205']!,
        debit: formatPoishaAsBdt(drBonus),
        credit: '0.00',
        memo: 'Festival Bonus Expense (Labour Rules 2015 Rule 111(5))',
      });
    }
    if (drEmployerPf > 0n) {
      journalLines.push({
        accountId: accountMap['5205']!,
        debit: formatPoishaAsBdt(drEmployerPf),
        credit: '0.00',
        memo: 'Employer PF Contribution Expense (Section 264)',
      });
    }
    if (cr2141 > 0n) {
      journalLines.push({
        accountId: accountMap['2141']!,
        debit: '0.00',
        credit: formatPoishaAsBdt(cr2141),
        memo: 'Salary TDS Payable (Section 86 / 1/1141/0010/0112)',
      });
    }
    if (cr2142 > 0n) {
      journalLines.push({
        accountId: accountMap['2142']!,
        debit: '0.00',
        credit: formatPoishaAsBdt(cr2142),
        memo: 'Provident Fund Payable (Employee + Employer Match)',
      });
    }
    if (cr2170 > 0n) {
      journalLines.push({
        accountId: accountMap['2170']!,
        debit: '0.00',
        credit: formatPoishaAsBdt(cr2170),
        memo: 'Net Salaries Payable (Bank & MFS Disbursement Queue)',
      });
    }

    const postingDate = formatDatabaseDate(run.batch_date);
    const orgId = await getCompanyOrgId(client, input.companyId);

    let resolvedSessionId = input.sessionId ?? null;
    if (!resolvedSessionId) {
      const sessRes = await client.query<{ id: string }>(
        `SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
        [input.userId],
      );
      if (sessRes.rows[0]) {
        resolvedSessionId = sessRes.rows[0].id;
      }
    }

    const journal = await postSystemJournalWithinTransaction(client, {
      organisationId: orgId,
      actorUserId: input.userId,
      sessionId: (resolvedSessionId ?? null) as unknown as string,
      ip: input.ip ?? '127.0.0.1',
      userAgent: input.userAgent ?? null,
      requestId: input.requestId ?? `req-payroll-${randomUUID()}`,
      companyId: input.companyId,
      date: postingDate,
      narration: `Payroll accrual for period ${run.period_code} — ${linesRes.rows.length} employees (Labour Act 2026 & ITA 2023 s.86)`,
      sourceModule: 'PAYROLL',
      sourceDocId: run.id,
      sourceDocRef: `PAYROLL-${run.period_code}`,
      idempotencyKey: input.idempotencyKey ?? null,
      lines: journalLines,
    });

    await client.query(
      `UPDATE payroll_runs
          SET status = 'POSTED',
              journal_id = $3,
              posted_by = $4,
              posted_at = now(),
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.runId, journal.id, input.userId],
    );

    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.run_posted',
      entityType: 'payroll_runs',
      entityId: input.runId,
      after: {
        periodCode: run.period_code,
        journalId: journal.id,
        journalNumber: journal.journalNumber,
        totalDebitsPoisha: totalDebits.toString(),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const updatedRun = await getPayrollRun(client, input.companyId, input.runId);
    return { run: updatedRun!, journalId: journal.id };
  });
}

export async function disbursePayrollRun(
  pool: Pool,
  input: {
    companyId: string;
    runId: string;
    userId: string;
    bankAccountId?: string | null;
    idempotencyKey?: string | null;
    sessionId?: string | null;
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  },
): Promise<PayrollRunDto> {
  return withTransaction(pool, async (client) => {
    const runRes = await client.query(
      `SELECT r.*, p.code AS period_code
         FROM payroll_runs r
         JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
        WHERE r.company_id = $1 AND r.id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    const run = runRes.rows[0];

    if (input.idempotencyKey) {
      const priorAudit = await client.query<{
        id: string;
        entity_id: string | null;
        after_json: { disbursementJournalId?: string | null } | null;
      }>(
        `SELECT id, entity_id, after_json
           FROM audit_events
          WHERE company_id = $1
            AND action = 'payroll.run_disbursed'
            AND after_json->>'idempotencyKey' = $2
          ORDER BY created_at DESC
          LIMIT 1`,
        [input.companyId, input.idempotencyKey],
      );
      const prior = priorAudit.rows[0];
      if (prior) {
        if (prior.entity_id !== input.runId) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'That Idempotency-Key was already used for another payroll disbursement.',
          );
        }
        if (run.status === 'DISBURSED') {
          const replayed = await getPayrollRun(client, input.companyId, input.runId);
          return { ...replayed!, disbursementJournalId: prior.after_json?.disbursementJournalId ?? null };
        }
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'That Idempotency-Key was already consumed for another payroll operation.',
        );
      }
      if (run.status === 'DISBURSED') {
        const priorJournal = await client.query<{ id: string }>(
          `SELECT id
             FROM journals
            WHERE company_id = $1
              AND source_module = 'PAYROLL'
              AND source_doc_id = $2
              AND source_doc_ref LIKE 'PAYROLL-DISB-%'
              AND idempotency_key = $3
            LIMIT 1`,
          [input.companyId, input.runId, input.idempotencyKey],
        );
        if (priorJournal.rows[0]) {
          const replayed = await getPayrollRun(client, input.companyId, input.runId);
          return { ...replayed!, disbursementJournalId: priorJournal.rows[0].id };
        }
      }
    }

    if (run.status !== 'POSTED') {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', 'Only posted payroll runs can be marked as disbursed.');
    }

    const { bankAccountId, glAccountId } = await resolvePayrollDisbursementBankGlAccount(
      client,
      input.companyId,
      input.bankAccountId,
    );
    const netPayablePoisha = BigInt(run.net_payable_poisha);
    const orgId = await getCompanyOrgId(client, input.companyId);

    let disbursementJournalId: string | null = null;
    if (netPayablePoisha > 0n) {
      const accountMap = await ensurePayrollAccounts(client, input.companyId);
      let resolvedSessionId = input.sessionId ?? null;
      if (!resolvedSessionId) {
        const sessRes = await client.query<{ id: string }>(
          `SELECT id FROM sessions WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
          [input.userId],
        );
        if (sessRes.rows[0]) {
          resolvedSessionId = sessRes.rows[0].id;
        }
      }

      const disbursementJournal = await postSystemJournalWithinTransaction(client, {
        organisationId: orgId,
        actorUserId: input.userId,
        sessionId: (resolvedSessionId ?? null) as unknown as string,
        ip: input.ip ?? '127.0.0.1',
        userAgent: input.userAgent ?? null,
        requestId: input.requestId ?? `req-payroll-disburse-${randomUUID()}`,
        companyId: input.companyId,
        date: formatDatabaseDate(run.batch_date),
        narration: `Payroll net salary disbursement for period ${run.period_code}`,
        sourceModule: 'PAYROLL',
        sourceDocId: run.id,
        sourceDocRef: `PAYROLL-DISB-${run.period_code}`,
        idempotencyKey: `PAYROLL-DISBURSE:${input.runId}`,
        lines: [
          {
            accountId: accountMap['2170']!,
            debit: formatPoishaAsBdt(netPayablePoisha),
            credit: '0.00',
            memo: 'Clear Net Salaries & Wages Payable on disbursement',
          },
          {
            accountId: glAccountId,
            debit: '0.00',
            credit: formatPoishaAsBdt(netPayablePoisha),
            memo: 'Payroll bank/MFS disbursement settlement',
          },
        ],
      });
      disbursementJournalId = disbursementJournal.id;
    }

    const upd = await client.query(
      `UPDATE payroll_runs
          SET status = 'DISBURSED',
              updated_at = now()
        WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
      [input.companyId, input.runId],
    );
    if (upd.rowCount !== 1) {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', 'Payroll run status changed concurrently during disbursement.');
    }

    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.run_disbursed',
      entityType: 'payroll_runs',
      entityId: input.runId,
      after: {
        bankAccountId,
        bankGlAccountId: glAccountId,
        disbursementJournalId,
        netPayablePoisha: netPayablePoisha.toString(),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const updated = await getPayrollRun(client, input.companyId, input.runId);
    return { ...updated!, disbursementJournalId };
  });
}

// -----------------------------------------------------------------------------
// Payout File Exports (BEFTN 128, BEFTN CSV, MFS CSV)
// -----------------------------------------------------------------------------

function assertExportablePayrollRun(run: PayrollRunDto): void {
  if (run.status === 'DRAFT') {
    throw new AppError(
      409,
      'PAYROLL_RUN_NOT_APPROVED',
      'Cannot export payout files for a DRAFT payroll run. Approve or post the payroll run first.',
    );
  }
}

export async function exportBeftn128(
  database: Queryable,
  companyId: string,
  runId: string,
): Promise<{ filename: string; content: string }> {
  const run = await getPayrollRun(database, companyId, runId);
  if (!run || !run.lines) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
  assertExportablePayrollRun(run);

  const bankLines = run.lines.filter((l) => l.paymentChannel === 'BANK' && BigInt(l.netPayPoisha) > 0n);
  const rows: string[] = [];

  let traceNumber = 1;
  for (const line of bankLines) {
    const routing = (line.bankRoutingNumber ?? '').trim();
    const account = (line.bankAccountNumber ?? '').trim();
    if (!routing || !account) {
      throw new AppError(
        400,
        'EMPLOYEE_BANK_DETAILS_MISSING',
        `Bank routing number and account number are required for employee ${line.employeeCode} before BEFTN export.`,
      );
    }
    const record = formatBeftn128Record({
      employeeCode: line.employeeCode,
      beneficiaryName: line.employeeNameEn,
      routingNumber: routing,
      accountNumber: account,
      amountPoisha: BigInt(line.netPayPoisha),
      traceNumber,
    });
    rows.push(record);
    traceNumber++;
  }

  const content = rows.join('\r\n') + (rows.length > 0 ? '\r\n' : '');
  const filename = `BEFTN_128_${run.periodCode ?? run.batchDate}.txt`;
  return { filename, content };
}

export async function exportBeftnCsv(
  database: Queryable,
  companyId: string,
  runId: string,
): Promise<{ filename: string; content: string }> {
  const run = await getPayrollRun(database, companyId, runId);
  if (!run || !run.lines) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
  assertExportablePayrollRun(run);

  const bankLines = run.lines.filter((l) => l.paymentChannel === 'BANK' && BigInt(l.netPayPoisha) > 0n);
  const header =
    'Sl No,Employee Code,Beneficiary Name,Bank Name,Branch Name,Routing Number,Account Number,Amount (BDT),Payment Reference';
  const csvRows: string[] = [header];

  let sl = 1;
  for (const line of bankLines) {
    const bankName = (line.bankName ?? '').trim();
    const routing = (line.bankRoutingNumber ?? '').trim();
    const account = (line.bankAccountNumber ?? '').trim();
    if (!bankName || !routing || !account) {
      throw new AppError(
        400,
        'EMPLOYEE_BANK_DETAILS_MISSING',
        `Bank name, routing number, and account number are required for employee ${line.employeeCode} before BEFTN CSV export.`,
      );
    }
    const branchName = (line.branchNameEn ?? '').trim() || `Routing ${routing}`;
    const bdtAmount = formatPoishaAsBdt(BigInt(line.netPayPoisha));
    const ref = `Salary ${run.periodCode ?? run.batchDate}`;
    csvRows.push(
      [
        String(sl),
        safeCsvCell(line.employeeCode),
        safeCsvCell(line.employeeNameEn),
        safeCsvCell(bankName),
        safeCsvCell(branchName),
        safeCsvCell(routing),
        safeCsvCell(account),
        bdtAmount,
        safeCsvCell(ref),
      ].join(','),
    );
    sl++;
  }

  const content = csvRows.join('\r\n');
  const filename = `BEFTN_PAYROLL_${run.periodCode ?? run.batchDate}.csv`;
  return { filename, content };
}

export async function exportMfsCsv(
  database: Queryable,
  companyId: string,
  runId: string,
  provider: 'BKASH' | 'NAGAD' = 'BKASH',
): Promise<{ filename: string; content: string }> {
  const run = await getPayrollRun(database, companyId, runId);
  if (!run || !run.lines) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
  assertExportablePayrollRun(run);

  const mfsLines = run.lines.filter((l) => l.paymentChannel === provider && BigInt(l.netPayPoisha) > 0n);

  const header = 'MSISDN,Beneficiary Name,Amount (BDT),Reference,Purpose,Wallet Type';
  const csvRows: string[] = [header];

  for (const line of mfsLines) {
    const msisdn = (line.mfsNumber ?? '').replace(/\D/g, '');
    if (!msisdn) {
      throw new AppError(
        400,
        'EMPLOYEE_MFS_NUMBER_MISSING',
        `MFS wallet number is required for employee ${line.employeeCode} before ${provider} CSV export.`,
      );
    }
    const bdtAmount = formatPoishaAsBdt(BigInt(line.netPayPoisha));
    const ref = `PAY-${run.periodCode ?? run.batchDate}-${line.employeeCode}`;
    csvRows.push(
      [
        safeCsvCell(msisdn),
        safeCsvCell(line.employeeNameEn),
        bdtAmount,
        safeCsvCell(ref),
        safeCsvCell('Salary disbursement'),
        safeCsvCell(provider),
      ].join(','),
    );
  }

  const content = csvRows.join('\r\n');
  const filename = `${provider}_PAYROLL_${run.periodCode ?? run.batchDate}.csv`;
  return { filename, content };
}
