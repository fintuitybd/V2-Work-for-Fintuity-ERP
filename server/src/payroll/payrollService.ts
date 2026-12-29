import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { assertApprovalAmount } from '../auth/customRoles.ts';
import type { RoleScopes } from '../auth/permissions.ts';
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
  exemptionCapPoisha?: bigint;
  categoryThresholds?: Partial<Record<SalaryTaxpayerCategory, bigint>>;
}

export interface PayrollTaxRuleVersionDto {
  versionCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  exemptionCapPoisha: string;
  categoryThresholds: Record<SalaryTaxpayerCategory, string>;
  slabs: Array<{
    slabOrder: number;
    minAnnualPoisha: string;
    maxAnnualPoisha: string | null;
    rateBps: number;
  }>;
  statutoryReference: string;
}

export interface ResolvedPayrollTaxRule {
  versionCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  exemptionCapPoisha: bigint;
  categoryThresholds: Record<SalaryTaxpayerCategory, bigint>;
  slabs: readonly TaxSlab2024[];
  statutoryReference: string;
  rawSnapshotJson: Record<string, unknown>;
}

export type PayoutSnapshotStatus = 'UNFROZEN' | 'FROZEN' | 'HISTORIC_UNKNOWN' | 'HISTORIC_ACKNOWLEDGED';
export type PayrollLineSnapshotStatus = 'DRAFT_LIVE' | 'FROZEN_AT_APPROVAL' | 'HISTORIC_UNKNOWN';

export interface PayrollDisbursementDto {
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
  separationDate: string | null;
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
  separationDate: string | null;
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
  periodDays: number;
  eligibleDays: number;
  prorationBasis: 'CALENDAR_DAYS';
  effectiveStartDate: string | null;
  effectiveEndDate: string | null;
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
  snapshotStatus: PayrollLineSnapshotStatus;
  snapshotFrozenAt: string | null;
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
  taxRuleVersion: string;
  taxRuleSnapshotJson?: Record<string, unknown> | null;
  prorationPolicy: 'CALENDAR_DAYS';
  payoutSnapshotStatus: PayoutSnapshotStatus;
  payoutSnapshotFrozenAt: string | null;
  payoutSnapshotHash: string | null;
  historicExportAcknowledgedBy: string | null;
  historicExportAcknowledgedAt: string | null;
  historicExportAcknowledgedNote: string | null;
  journalId: string | null;
  journalNumber?: string | null;
  disbursementJournalId?: string | null;
  disbursedAt?: string | null;
  disbursedBy?: string | null;
  settledPoisha: string;
  settledBdt: string;
  remainingPayablePoisha: string;
  remainingPayableBdt: string;
  disbursements?: PayrollDisbursementDto[];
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
  includeSensitivePii?: boolean;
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
  separationDate?: string | null;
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
  includeSensitivePii?: boolean;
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
  categoryThresholds?: Partial<Record<SalaryTaxpayerCategory, bigint>>,
): readonly TaxSlab2024[] {
  if (!taxpayerCategory || taxpayerCategory === 'GENERAL') {
    if (categoryThresholds?.GENERAL !== undefined && slabs.length > 0 && slabs[0]!.rateBps === 0) {
      return [{ bandPoisha: categoryThresholds.GENERAL, rateBps: 0 }, ...slabs.slice(1)];
    }
    return slabs;
  }
  const zeroSlabBand = categoryThresholds?.[taxpayerCategory] ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA[taxpayerCategory];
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
  const exemptionCapPoisha = options?.exemptionCapPoisha ?? ITA_2023_SALARY_EXEMPTION_CAP_POISHA;
  const exemption = oneThirdExemption < exemptionCapPoisha ? oneThirdExemption : exemptionCapPoisha;
  const taxableAnnual = annualGrossPoisha > exemption ? annualGrossPoisha - exemption : 0n;
  if (taxableAnnual <= 0n) return 0n;

  const effectiveSlabs = resolveSlabsForCategory(slabs, options?.taxpayerCategory, options?.categoryThresholds);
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

function dbDateToIso(value: Date | string): string {
  return typeof value === 'string' ? value.slice(0, 10) : formatDatabaseDate(value);
}

function isoDateToUtcDayNumber(isoDate: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    throw new AppError(400, 'INVALID_DATE_FORMAT', `Expected YYYY-MM-DD date, got "${isoDate}".`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    throw new AppError(400, 'INVALID_DATE_FORMAT', `Invalid calendar date "${isoDate}".`);
  }
  return Math.floor(ms / 86_400_000);
}

function isoDiffDaysInclusive(startIso: string, endIso: string): number {
  return isoDateToUtcDayNumber(endIso) - isoDateToUtcDayNumber(startIso) + 1;
}

export interface EmploymentProrationResult {
  periodDays: number;
  eligibleDays: number;
  effectiveStartDate: string | null;
  effectiveEndDate: string | null;
  isEligible: boolean;
}

/**
 * Calendar-day employment overlap proration for a monthly payroll period [periodStart, periodEnd].
 */
export function computeEmploymentProration(input: {
  joiningDate: string;
  separationDate?: string | null;
  periodStart: string;
  periodEnd: string;
}): EmploymentProrationResult {
  const periodDays = isoDiffDaysInclusive(input.periodStart, input.periodEnd);
  if (periodDays < 1) {
    throw new AppError(
      400,
      'INVALID_PERIOD_RANGE',
      `Period end date ${input.periodEnd} precedes start date ${input.periodStart}.`,
    );
  }
  const effectiveStartDate = input.joiningDate >= input.periodStart ? input.joiningDate : input.periodStart;
  const effectiveEndDate =
    input.separationDate && input.separationDate <= input.periodEnd ? input.separationDate : input.periodEnd;

  if (effectiveStartDate > effectiveEndDate) {
    return {
      periodDays,
      eligibleDays: 0,
      effectiveStartDate: null,
      effectiveEndDate: null,
      isEligible: false,
    };
  }

  const eligibleDays = isoDiffDaysInclusive(effectiveStartDate, effectiveEndDate);
  return {
    periodDays,
    eligibleDays,
    effectiveStartDate,
    effectiveEndDate,
    isEligible: eligibleDays > 0,
  };
}

export function prorateAmountPoisha(fullMonthlyPoisha: bigint, eligibleDays: number, periodDays: number): bigint {
  if (fullMonthlyPoisha <= 0n || eligibleDays <= 0 || periodDays <= 0) return 0n;
  if (eligibleDays >= periodDays) return fullMonthlyPoisha;
  return (fullMonthlyPoisha * BigInt(eligibleDays)) / BigInt(periodDays);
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

function mapEmployee(row: any, includeSensitivePii = false): PayrollEmployeeViewDto {
  const base: Omit<RedactedPayrollEmployeeDto, 'piiRedacted'> = {
    id: row.id,
    companyId: row.company_id,
    branchId: row.branch_id,
    employeeCode: row.employee_code,
    nameEn: row.name_en,
    nameBn: row.name_bn,
    workerClassification: row.worker_classification as WorkerClassification,
    joiningDate: dbDateToIso(row.joining_date),
    separationDate: row.separation_date ? dbDateToIso(row.separation_date) : null,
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

function mapRunLine(row: any, includeSensitivePii: true): PayrollRunLineDto;
function mapRunLine(row: any, includeSensitivePii?: boolean): PayrollRunLineViewDto;
function mapRunLine(row: any, includeSensitivePii = false): PayrollRunLineViewDto {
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
    periodDays: Number(row.period_days ?? 30),
    eligibleDays: Number(row.eligible_days ?? row.period_days ?? 30),
    prorationBasis: (row.proration_basis ?? 'CALENDAR_DAYS') as 'CALENDAR_DAYS',
    effectiveStartDate: row.effective_start_date ? dbDateToIso(row.effective_start_date) : null,
    effectiveEndDate: row.effective_end_date ? dbDateToIso(row.effective_end_date) : null,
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
    snapshotStatus: (row.snapshot_status ?? 'DRAFT_LIVE') as PayrollLineSnapshotStatus,
    snapshotFrozenAt: row.snapshot_frozen_at ? new Date(row.snapshot_frozen_at).toISOString() : null,
    piiRedacted: false,
  };
}

function mapDisbursement(row: any): PayrollDisbursementDto {
  return {
    id: row.id,
    runId: row.run_id,
    paymentChannel: row.payment_channel as PaymentChannel,
    bankAccountId: row.bank_account_id,
    bankAccountName: row.bank_account_name ?? null,
    bankAccountKind: row.bank_account_kind ?? null,
    bankAccountProvider: row.bank_account_provider ?? null,
    glAccountId: row.gl_account_id,
    journalId: row.journal_id,
    journalNumber: row.journal_number ?? null,
    settlementDate: dbDateToIso(row.settlement_date),
    amountPoisha: row.amount_poisha.toString(),
    amountBdt: formatPoishaAsBdt(row.amount_poisha),
    lineCount: Number(row.line_count),
    evidenceReference: row.evidence_reference ?? null,
    disbursedBy: row.disbursed_by ?? null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapRun<TLine = PayrollRunLineDto>(
  row: any,
  lines?: TLine[],
  disbursements?: PayrollDisbursementDto[],
): PayrollRunDto<TLine> {
  const netPayable = BigInt(row.net_payable_poisha ?? 0);
  const settledFromRows =
    disbursements !== undefined
      ? disbursements.reduce((acc, item) => acc + BigInt(item.amountPoisha), 0n)
      : row.settled_poisha !== undefined && row.settled_poisha !== null
        ? BigInt(row.settled_poisha)
        : row.status === 'DISBURSED'
          ? netPayable
          : 0n;
  const remaining = netPayable > settledFromRows ? netPayable - settledFromRows : 0n;
  return {
    id: row.id,
    companyId: row.company_id,
    periodId: row.period_id,
    periodCode: row.period_code,
    batchDate: dbDateToIso(row.batch_date),
    taxRuleVersion: row.tax_rule_version ?? 'bd-ita-2023-fa-2024',
    taxRuleSnapshotJson: row.tax_rule_snapshot_json ?? null,
    prorationPolicy: (row.proration_policy ?? 'CALENDAR_DAYS') as 'CALENDAR_DAYS',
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
    payoutSnapshotStatus: (row.payout_snapshot_status ?? 'UNFROZEN') as PayoutSnapshotStatus,
    payoutSnapshotFrozenAt: row.payout_snapshot_frozen_at
      ? new Date(row.payout_snapshot_frozen_at).toISOString()
      : null,
    payoutSnapshotHash: row.payout_snapshot_hash ?? null,
    historicExportAcknowledgedBy: row.historic_export_acknowledged_by ?? null,
    historicExportAcknowledgedAt: row.historic_export_acknowledged_at
      ? new Date(row.historic_export_acknowledged_at).toISOString()
      : null,
    historicExportAcknowledgedNote: row.historic_export_acknowledged_note ?? null,
    journalId: row.journal_id,
    journalNumber: row.journal_number,
    disbursementJournalId: row.disbursement_journal_id ?? null,
    disbursedAt: row.disbursed_at ? new Date(row.disbursed_at).toISOString() : null,
    disbursedBy: row.disbursed_by ?? null,
    settledPoisha: settledFromRows.toString(),
    settledBdt: formatPoishaAsBdt(settledFromRows),
    remainingPayablePoisha: remaining.toString(),
    remainingPayableBdt: formatPoishaAsBdt(remaining),
    ...(disbursements !== undefined ? { disbursements } : {}),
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

function parseCategoryThresholdsJson(raw: unknown): Record<SalaryTaxpayerCategory, bigint> {
  const rec = (raw && typeof raw === 'object' ? raw : {}) as Record<string, string | number | undefined>;
  return {
    GENERAL: BigInt(rec.GENERAL ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA.GENERAL),
    FEMALE_OR_SENIOR: BigInt(
      rec.FEMALE_OR_SENIOR ?? rec.FEMALE ?? rec.SENIOR_65_PLUS ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FEMALE_OR_SENIOR,
    ),
    DISABLED: BigInt(rec.DISABLED ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA.DISABLED),
    THIRD_GENDER: BigInt(rec.THIRD_GENDER ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA.THIRD_GENDER),
    FREEDOM_FIGHTER: BigInt(
      rec.FREEDOM_FIGHTER ?? rec.GAZETTED_FREEDOM_FIGHTER ?? ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FREEDOM_FIGHTER,
    ),
  };
}

function parseTaxSlabsJson(raw: unknown): TaxSlab2024[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...tax_slabs_2024];
  }
  const sorted = [...raw].sort((a: any, b: any) => Number(a?.slabOrder ?? 0) - Number(b?.slabOrder ?? 0));
  return sorted.map((item: any) => {
    if (item && item.bandPoisha !== undefined) {
      return {
        bandPoisha: item.bandPoisha === null ? null : BigInt(item.bandPoisha),
        rateBps: Number(item.rateBps),
      };
    }
    const minAnnual = BigInt(item?.minAnnualPoisha ?? 0);
    const maxAnnual =
      item?.maxAnnualPoisha === null || item?.maxAnnualPoisha === undefined ? null : BigInt(item.maxAnnualPoisha);
    return {
      bandPoisha: maxAnnual === null ? null : maxAnnual - minAnnual,
      rateBps: Number(item?.rateBps ?? 0),
    };
  });
}

function toDtoSlabs(slabs: readonly TaxSlab2024[], rawJson?: unknown): PayrollTaxRuleVersionDto['slabs'] {
  if (Array.isArray(rawJson) && rawJson.length > 0 && rawJson[0]?.minAnnualPoisha !== undefined) {
    return [...rawJson]
      .sort((a: any, b: any) => Number(a?.slabOrder ?? 0) - Number(b?.slabOrder ?? 0))
      .map((item: any, idx: number) => ({
        slabOrder: Number(item.slabOrder ?? idx + 1),
        minAnnualPoisha: String(item.minAnnualPoisha ?? '0'),
        maxAnnualPoisha:
          item.maxAnnualPoisha === null || item.maxAnnualPoisha === undefined ? null : String(item.maxAnnualPoisha),
        rateBps: Number(item.rateBps ?? 0),
      }));
  }
  let cursor = 0n;
  return slabs.map((s, idx) => {
    const minAnnual = cursor;
    const maxAnnual = s.bandPoisha === null ? null : minAnnual + s.bandPoisha;
    if (maxAnnual !== null) cursor = maxAnnual;
    return {
      slabOrder: idx + 1,
      minAnnualPoisha: minAnnual.toString(),
      maxAnnualPoisha: maxAnnual === null ? null : maxAnnual.toString(),
      rateBps: s.rateBps,
    };
  });
}

export async function listPayrollTaxRuleVersions(
  database: Queryable,
  companyId: string,
): Promise<PayrollTaxRuleVersionDto[]> {
  const reg = await database.query<{ rel: string | null }>(
    `SELECT to_regclass('public.payroll_tax_rule_versions')::text AS rel`,
  );
  if (!reg.rows[0]?.rel) {
    return [
      {
        versionCode: 'bd-ita-2023-fa-2024',
        effectiveFrom: '2024-07-01',
        effectiveTo: null,
        exemptionCapPoisha: ITA_2023_SALARY_EXEMPTION_CAP_POISHA.toString(),
        categoryThresholds: {
          GENERAL: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.GENERAL.toString(),
          FEMALE_OR_SENIOR: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FEMALE_OR_SENIOR.toString(),
          DISABLED: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.DISABLED.toString(),
          THIRD_GENDER: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.THIRD_GENDER.toString(),
          FREEDOM_FIGHTER: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FREEDOM_FIGHTER.toString(),
        },
        slabs: toDtoSlabs(tax_slabs_2024),
        statutoryReference: 'Income Tax Act 2023 s.86 / Finance Act 2024 Sixth Schedule',
      },
    ];
  }
  const res = await database.query(
    `SELECT version_code, effective_from, effective_to, exemption_cap_poisha,
            category_thresholds_json, slabs_json, statutory_reference
       FROM payroll_tax_rule_versions
      WHERE company_id = $1 OR company_id IS NULL
      ORDER BY CASE WHEN company_id = $1 THEN 0 ELSE 1 END ASC, effective_from DESC`,
    [companyId],
  );
  return res.rows.map((row) => {
    const thresholds = parseCategoryThresholdsJson(row.category_thresholds_json);
    const slabs = parseTaxSlabsJson(row.slabs_json);
    return {
      versionCode: row.version_code,
      effectiveFrom: dbDateToIso(row.effective_from),
      effectiveTo: row.effective_to ? dbDateToIso(row.effective_to) : null,
      exemptionCapPoisha: row.exemption_cap_poisha.toString(),
      categoryThresholds: {
        GENERAL: thresholds.GENERAL.toString(),
        FEMALE_OR_SENIOR: thresholds.FEMALE_OR_SENIOR.toString(),
        DISABLED: thresholds.DISABLED.toString(),
        THIRD_GENDER: thresholds.THIRD_GENDER.toString(),
        FREEDOM_FIGHTER: thresholds.FREEDOM_FIGHTER.toString(),
      },
      slabs: toDtoSlabs(slabs, row.slabs_json),
      statutoryReference: row.statutory_reference,
    };
  });
}

async function resolvePayrollTaxRuleVersion(
  client: PoolClient,
  companyId: string,
  effectiveDate: string,
): Promise<ResolvedPayrollTaxRule> {
  const reg = await client.query<{ rel: string | null }>(
    `SELECT to_regclass('public.payroll_tax_rule_versions')::text AS rel`,
  );
  if (reg.rows[0]?.rel) {
    const res = await client.query(
      `SELECT version_code, effective_from, effective_to, exemption_cap_poisha,
              category_thresholds_json, slabs_json, statutory_reference
         FROM payroll_tax_rule_versions
        WHERE (company_id = $1 OR company_id IS NULL)
          AND effective_from <= $2::date
          AND (effective_to IS NULL OR effective_to >= $2::date)
        ORDER BY CASE WHEN company_id = $1 THEN 0 ELSE 1 END ASC, effective_from DESC
        LIMIT 1`,
      [companyId, effectiveDate],
    );
    const row = res.rows[0];
    if (row) {
      const categoryThresholds = parseCategoryThresholdsJson(row.category_thresholds_json);
      const slabs = parseTaxSlabsJson(row.slabs_json);
      const exemptionCapPoisha = BigInt(row.exemption_cap_poisha);
      const effFrom = dbDateToIso(row.effective_from);
      const effTo = row.effective_to ? dbDateToIso(row.effective_to) : null;
      return {
        versionCode: row.version_code,
        effectiveFrom: effFrom,
        effectiveTo: effTo,
        exemptionCapPoisha,
        categoryThresholds,
        slabs,
        statutoryReference: row.statutory_reference,
        rawSnapshotJson: {
          versionCode: row.version_code,
          effectiveFrom: effFrom,
          effectiveTo: effTo,
          exemptionCapPoisha: exemptionCapPoisha.toString(),
          categoryThresholds: row.category_thresholds_json,
          slabs: row.slabs_json,
          statutoryReference: row.statutory_reference,
        },
      };
    }
  }

  const fallbackSlabs = await loadTaxSlabs2024(client);
  return {
    versionCode: 'bd-ita-2023-fa-2024',
    effectiveFrom: '2024-07-01',
    effectiveTo: null,
    exemptionCapPoisha: ITA_2023_SALARY_EXEMPTION_CAP_POISHA,
    categoryThresholds: { ...ITA_2023_CATEGORY_ZERO_SLAB_POISHA },
    slabs: fallbackSlabs,
    statutoryReference: 'Income Tax Act 2023 s.86 / Finance Act 2024 Sixth Schedule',
    rawSnapshotJson: {
      versionCode: 'bd-ita-2023-fa-2024',
      effectiveFrom: '2024-07-01',
      effectiveTo: null,
      exemptionCapPoisha: ITA_2023_SALARY_EXEMPTION_CAP_POISHA.toString(),
      categoryThresholds: {
        GENERAL: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.GENERAL.toString(),
        FEMALE_OR_SENIOR: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FEMALE_OR_SENIOR.toString(),
        DISABLED: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.DISABLED.toString(),
        THIRD_GENDER: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.THIRD_GENDER.toString(),
        FREEDOM_FIGHTER: ITA_2023_CATEGORY_ZERO_SLAB_POISHA.FREEDOM_FIGHTER.toString(),
      },
      slabs: toDtoSlabs(fallbackSlabs),
      statutoryReference: 'Income Tax Act 2023 s.86 / Finance Act 2024 Sixth Schedule',
    },
  };
}

function assertFundingAccountMatchesChannel(
  channel: PaymentChannel,
  account: { name: string; kind: string; provider: string | null },
): void {
  const kind = account.kind.trim().toUpperCase();
  const provider = (account.provider ?? '').trim().toUpperCase();
  if (channel === 'BANK') {
    if (kind !== 'BANK') {
      throw new AppError(
        422,
        'PAYROLL_FUNDING_CHANNEL_MISMATCH',
        `Channel BANK requires a BANK funding account, but selected account "${account.name}" has kind ${account.kind}.`,
      );
    }
    return;
  }
  if (channel === 'BKASH' || channel === 'NAGAD') {
    if (kind !== 'MFS' || (provider && provider !== channel)) {
      throw new AppError(
        422,
        'PAYROLL_FUNDING_CHANNEL_MISMATCH',
        `Channel ${channel} requires an active ${channel} MFS account, but selected account "${account.name}" is ${account.kind}${account.provider ? ` (${account.provider})` : ''}.`,
      );
    }
    return;
  }
  if (channel === 'CASH' && kind !== 'CASH') {
    throw new AppError(
      422,
      'PAYROLL_FUNDING_CHANNEL_MISMATCH',
      `Channel CASH requires a CASH funding account, but selected account "${account.name}" has kind ${account.kind}.`,
    );
  }
}

async function resolvePayrollFundingAccount(
  client: PoolClient,
  companyId: string,
  paymentChannel: PaymentChannel,
  bankAccountId: string,
): Promise<{ bankAccountId: string; glAccountId: string; name: string; kind: string; provider: string | null }> {
  const bankRes = await client.query<{
    id: string;
    name: string;
    kind: string;
    provider: string | null;
    gl_account_id: string | null;
  }>(
    `SELECT id, name, kind, provider, gl_account_id
       FROM bank_accounts
      WHERE company_id = $1 AND id = $2 AND status = 'ACTIVE'`,
    [companyId, bankAccountId],
  );
  const bank = bankRes.rows[0];
  if (!bank?.gl_account_id) {
    throw new AppError(
      400,
      'INVALID_BANK_ACCOUNT',
      'The selected funding account was not found, is inactive, or has no mapped GL account.',
    );
  }
  assertFundingAccountMatchesChannel(paymentChannel, bank);
  return {
    bankAccountId: bank.id,
    glAccountId: bank.gl_account_id,
    name: bank.name,
    kind: bank.kind,
    provider: bank.provider,
  };
}

// -----------------------------------------------------------------------------
// Employee CRUD Service
// -----------------------------------------------------------------------------

export async function listEmployees(
  database: Queryable,
  companyId: string,
  options: { status?: string; branchId?: string; includeSensitivePii?: boolean } = {},
): Promise<PayrollEmployeeViewDto[]> {
  const conditions = ['company_id = $1'];
  const values: any[] = [companyId];
  const includeSensitivePii = options.includeSensitivePii ?? false;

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
           worker_classification, nid_number, etin, joining_date, separation_date,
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
  options: { includeSensitivePii?: boolean } = {},
): Promise<PayrollEmployeeViewDto | null> {
  const result = await database.query(`SELECT * FROM payroll_employees WHERE company_id = $1 AND id = $2`, [
    companyId,
    employeeId,
  ]);
  const includeSensitivePii = options.includeSensitivePii ?? false;
  return result.rows[0] ? mapEmployee(result.rows[0], includeSensitivePii) : null;
}

export async function createEmployee(pool: Pool, input: CreateEmployeeInput): Promise<PayrollEmployeeViewDto> {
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
        const replayed = await getEmployee(client, input.companyId, priorAudit.rows[0].entity_id, {
          includeSensitivePii: input.includeSensitivePii ?? false,
        });
        if (replayed) return replayed;
      }
    }

    const normalisedCode = input.employeeCode.trim().toUpperCase();
    if (input.separationDate && input.separationDate < input.joiningDate) {
      throw new AppError(400, 'INVALID_SEPARATION_DATE', 'Separation date cannot be earlier than joining date.');
    }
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
         worker_classification, nid_number, etin, joining_date, separation_date,
         basic_salary_poisha, hra_poisha, medical_poisha, conveyance_poisha,
         pf_enrolled, pf_rate_bps, payment_channel, bank_name,
         bank_account_number, bank_routing_number, mfs_number, status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'ACTIVE')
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
        input.separationDate ?? null,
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

    const emp = mapEmployee(res.rows[0], input.includeSensitivePii);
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

export async function updateEmployee(pool: Pool, input: UpdateEmployeeInput): Promise<PayrollEmployeeViewDto> {
  return withTransaction(pool, async (client) => {
    const existing = await client.query(
      `SELECT * FROM payroll_employees WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.id],
    );
    if (!existing.rows[0]) {
      throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Employee was not found.');
    }
    const current = existing.rows[0];
    const nextJoiningDate = input.joiningDate !== undefined ? input.joiningDate : dbDateToIso(current.joining_date);
    const nextSeparationDate =
      input.separationDate !== undefined
        ? input.separationDate
        : current.separation_date
          ? dbDateToIso(current.separation_date)
          : null;
    if (nextSeparationDate && nextSeparationDate < nextJoiningDate) {
      throw new AppError(400, 'INVALID_SEPARATION_DATE', 'Separation date cannot be earlier than joining date.');
    }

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
              separation_date = $11,
              basic_salary_poisha = $12,
              hra_poisha = $13,
              medical_poisha = $14,
              conveyance_poisha = $15,
              pf_enrolled = $16,
              pf_rate_bps = $17,
              payment_channel = $18,
              bank_name = $19,
              bank_account_number = $20,
              bank_routing_number = $21,
              mfs_number = $22,
              status = $23,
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
        nextJoiningDate,
        nextSeparationDate,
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

    const emp = mapEmployee(updated.rows[0], input.includeSensitivePii);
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
           (SELECT COUNT(*) FROM payroll_run_lines l WHERE l.company_id = r.company_id AND l.run_id = r.id) AS lines_count,
           (SELECT COALESCE(SUM(pd.amount_poisha), 0)::bigint FROM payroll_disbursements pd WHERE pd.company_id = r.company_id AND pd.run_id = r.id) AS settled_poisha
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
  options: { includeSensitivePii: true },
): Promise<PayrollRunDto<PayrollRunLineDto> | null>;
export async function getPayrollRun(
  database: Queryable,
  companyId: string,
  runId: string,
  options?: { includeSensitivePii?: boolean },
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
    `SELECT l.*,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_employee_code ELSE e.employee_code END AS employee_code,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_name_en ELSE e.name_en END AS employee_name_en,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_name_bn ELSE e.name_bn END AS employee_name_bn,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_worker_classification ELSE e.worker_classification END AS worker_classification,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_payment_channel ELSE e.payment_channel END AS payment_channel,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_bank_name ELSE e.bank_name END AS bank_name,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_bank_account_number ELSE e.bank_account_number END AS bank_account_number,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_bank_routing_number ELSE e.bank_routing_number END AS bank_routing_number,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_mfs_number ELSE e.mfs_number END AS mfs_number,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_etin ELSE e.etin END AS etin,
            CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_branch_name_en ELSE b.name_en END AS branch_name_en
       FROM payroll_run_lines l
       JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
       LEFT JOIN branches b ON b.company_id = e.company_id AND b.id = e.branch_id
      WHERE l.company_id = $1 AND l.run_id = $2
      ORDER BY CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_employee_code ELSE e.employee_code END ASC, l.id ASC`,
    [companyId, runId],
  );

  const disbRes = await database.query(
    `SELECT pd.*, ba.name AS bank_account_name, ba.kind AS bank_account_kind,
            ba.provider AS bank_account_provider, j.journal_number
       FROM payroll_disbursements pd
       LEFT JOIN bank_accounts ba ON ba.company_id = pd.company_id AND ba.id = pd.bank_account_id
       LEFT JOIN journals j ON j.company_id = pd.company_id AND j.id = pd.journal_id
      WHERE pd.company_id = $1 AND pd.run_id = $2
      ORDER BY pd.settlement_date ASC, pd.payment_channel ASC`,
    [companyId, runId],
  );

  const includeSensitivePii = options.includeSensitivePii ?? false;
  const lines = linesRes.rows.map((row) => mapRunLine(row, includeSensitivePii));
  const disbursements = disbRes.rows.map((row) => mapDisbursement(row));
  return mapRun(runRes.rows[0], lines, disbursements);
}

export async function computeOrSavePayrollDraft(
  pool: Pool,
  input: ComputePayrollInput & { includeSensitivePii: true },
): Promise<PayrollRunDto>;
export async function computeOrSavePayrollDraft(
  pool: Pool,
  input: ComputePayrollInput,
): Promise<PayrollRunDto<PayrollRunLineViewDto>>;
export async function computeOrSavePayrollDraft(
  pool: Pool,
  input: ComputePayrollInput,
): Promise<PayrollRunDto<PayrollRunLineViewDto>> {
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
    const periodStart = dbDateToIso(period.start_date);
    const periodEnd = dbDateToIso(period.end_date);
    isoDateToUtcDayNumber(input.batchDate);
    if (input.batchDate < periodStart || input.batchDate > periodEnd) {
      throw new AppError(
        400,
        'PAYROLL_BATCH_DATE_OUTSIDE_PERIOD',
        `Payroll batch date ${input.batchDate} must fall within period ${period.period_code} (${periodStart}..${periodEnd}).`,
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

    // 3. Load employees whose active tenure overlaps [periodStart, periodEnd]
    const employeesRes = await client.query(
      `SELECT *
         FROM payroll_employees
        WHERE company_id = $1
          AND joining_date <= $3::date
          AND (
            (separation_date IS NOT NULL AND separation_date >= $2::date)
            OR (separation_date IS NULL AND status = 'ACTIVE')
          )
        ORDER BY employee_code ASC`,
      [input.companyId, periodStart, periodEnd],
    );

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

    // 5. Resolve effective-dated tax rules as of batchDate and compute each eligible line
    const resolvedTaxRule = await resolvePayrollTaxRuleVersion(client, input.companyId, input.batchDate);
    const bonusRateBps = input.festivalBonusRateBps ?? DEFAULT_FESTIVAL_BONUS_BPS;

    let totalBasic = 0n;
    let totalGross = 0n;
    let totalOt = 0n;
    let totalBonus = 0n;
    let totalTds = 0n;
    let totalPfEmployee = 0n;
    let totalPfEmployer = 0n;
    let netPayable = 0n;

    const computedLines = employeesRes.rows
      .map((emp) => {
        const joiningDate = dbDateToIso(emp.joining_date);
        const separationDate = emp.separation_date ? dbDateToIso(emp.separation_date) : null;
        const proration = computeEmploymentProration({
          joiningDate,
          separationDate,
          periodStart,
          periodEnd,
        });
        if (!proration.isEligible) {
          return null;
        }

        const fullBasic = BigInt(emp.basic_salary_poisha);
        const fullHra = BigInt(emp.hra_poisha);
        const fullMedical = BigInt(emp.medical_poisha);
        const fullConveyance = BigInt(emp.conveyance_poisha);

        const basic = prorateAmountPoisha(fullBasic, proration.eligibleDays, proration.periodDays);
        const hra = prorateAmountPoisha(fullHra, proration.eligibleDays, proration.periodDays);
        const medical = prorateAmountPoisha(fullMedical, proration.eligibleDays, proration.periodDays);
        const conveyance = prorateAmountPoisha(fullConveyance, proration.eligibleDays, proration.periodDays);

        const adj = adjustmentsMap.get(emp.id);
        const otHoursScaled = adj?.otHoursScaled ?? 0;
        const otAmount = calculateOvertimePoisha(fullBasic, otHoursScaled);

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
        const tdsOptions: SalaryTdsOptions = {
          exemptionCapPoisha: resolvedTaxRule.exemptionCapPoisha,
          categoryThresholds: resolvedTaxRule.categoryThresholds,
          ...(taxpayerCategory !== undefined ? { taxpayerCategory } : {}),
          ...(minimumAnnualTaxPoisha !== undefined ? { minimumAnnualTaxPoisha } : {}),
        };

        const tds =
          adj?.tdsPoisha !== undefined
            ? adj.tdsPoisha
            : calculateMonthlySalaryTdsPoisha(monthlyRecurringGross, oneOffPayout, resolvedTaxRule.slabs, tdsOptions);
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
          periodDays: proration.periodDays,
          eligibleDays: proration.eligibleDays,
          effectiveStartDate: proration.effectiveStartDate,
          effectiveEndDate: proration.effectiveEndDate,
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
      })
      .filter((line): line is NonNullable<typeof line> => line !== null);

    if (computedLines.length === 0) {
      throw new AppError(
        400,
        'NO_ELIGIBLE_EMPLOYEES',
        `There are no eligible employees whose employment overlaps period ${period.period_code} (${periodStart}..${periodEnd}).`,
      );
    }

    const runId = existingRun ? existingRun.id : randomUUID();

    if (existingRun) {
      await client.query(
        `UPDATE payroll_runs
            SET batch_date = $3,
                tax_rule_version = $4,
                tax_rule_snapshot_json = $5::jsonb,
                proration_policy = 'CALENDAR_DAYS',
                total_basic_poisha = $6,
                total_gross_poisha = $7,
                total_ot_poisha = $8,
                total_bonus_poisha = $9,
                total_tds_poisha = $10,
                total_pf_employee_poisha = $11,
                total_pf_employer_poisha = $12,
                net_payable_poisha = $13,
                status = 'DRAFT',
                payout_snapshot_status = 'UNFROZEN',
                payout_snapshot_frozen_at = NULL,
                payout_snapshot_hash = NULL,
                historic_export_acknowledged_by = NULL,
                historic_export_acknowledged_at = NULL,
                historic_export_acknowledged_note = NULL,
                created_by = $14,
                approved_by = NULL,
                approved_at = NULL,
                updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [
          input.companyId,
          runId,
          input.batchDate,
          resolvedTaxRule.versionCode,
          JSON.stringify(resolvedTaxRule.rawSnapshotJson),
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
           id, company_id, period_id, batch_date, tax_rule_version, tax_rule_snapshot_json,
           proration_policy, total_basic_poisha, total_gross_poisha,
           total_ot_poisha, total_bonus_poisha, total_tds_poisha, total_pf_employee_poisha,
           total_pf_employer_poisha, net_payable_poisha, status, payout_snapshot_status, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,'CALENDAR_DAYS',$7,$8,$9,$10,$11,$12,$13,$14,'DRAFT','UNFROZEN',$15)`,
        [
          runId,
          input.companyId,
          input.periodId,
          input.batchDate,
          resolvedTaxRule.versionCode,
          JSON.stringify(resolvedTaxRule.rawSnapshotJson),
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
           id, company_id, run_id, employee_id, period_days, eligible_days, proration_basis,
           effective_start_date, effective_end_date, basic_poisha, hra_poisha, medical_poisha,
           conveyance_poisha, ot_hours_scaled, ot_amount_poisha, festival_bonus_poisha,
           gross_pay_poisha, pf_employee_poisha, pf_employer_poisha, tds_poisha, net_pay_poisha,
           snapshot_status
         ) VALUES ($1,$2,$3,$4,$5,$6,'CALENDAR_DAYS',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'DRAFT_LIVE')`,
        [
          randomUUID(),
          input.companyId,
          runId,
          line.employeeId,
          line.periodDays,
          line.eligibleDays,
          line.effectiveStartDate,
          line.effectiveEndDate,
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

    const fullRun = await getPayrollRun(client, input.companyId, runId, {
      includeSensitivePii: input.includeSensitivePii ?? false,
    });
    return fullRun!;
  });
}

export async function approvePayrollRun(
  pool: Pool,
  input: {
    scope?: RoleScopes | undefined;
    companyId: string;
    runId: string;
    userId: string;
    idempotencyKey?: string | null;
    includeSensitivePii?: boolean;
  },
): Promise<PayrollRunDto<PayrollRunLineViewDto>> {
  return withTransaction(pool, async (client) => {
    const runRes = await client.query<{
      id: string;
      status: string;
      created_by: string | null;
      total_gross_poisha: string;
    }>(
      `SELECT id, status, created_by,total_gross_poisha::text FROM payroll_runs WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    const run = runRes.rows[0];
    if (input.scope?.maxApprovalAmountMinor != null) assertApprovalAmount(input.scope, BigInt(run.total_gross_poisha));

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
          const existing = await getPayrollRun(client, input.companyId, input.runId, {
            includeSensitivePii: input.includeSensitivePii ?? false,
          });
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
    const lineSnapshotRes = await client.query<{
      id: string;
      employee_id: string;
      net_pay_poisha: string | bigint;
      employee_code: string;
      name_en: string;
      name_bn: string | null;
      worker_classification: string;
      etin: string | null;
      payment_channel: string;
      bank_name: string | null;
      bank_account_number: string | null;
      bank_routing_number: string | null;
      mfs_number: string | null;
      branch_name_en: string | null;
    }>(
      `SELECT l.id, l.employee_id, l.net_pay_poisha,
              e.employee_code, e.name_en, e.name_bn, e.worker_classification,
              e.etin, e.payment_channel, e.bank_name, e.bank_account_number,
              e.bank_routing_number, e.mfs_number, b.name_en AS branch_name_en
         FROM payroll_run_lines l
         JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
         LEFT JOIN branches b ON b.company_id = e.company_id AND b.id = e.branch_id
        WHERE l.company_id = $1 AND l.run_id = $2
        ORDER BY e.employee_code ASC, l.id ASC`,
      [input.companyId, input.runId],
    );
    if (lineSnapshotRes.rows.length === 0) {
      throw new AppError(400, 'PAYROLL_EMPTY', 'Payroll run contains no lines to approve.');
    }

    const frozenAt = new Date();
    const canonicalSnapshotPayload = lineSnapshotRes.rows.map((row) => ({
      lineId: row.id,
      employeeId: row.employee_id,
      employeeCode: row.employee_code,
      nameEn: row.name_en,
      nameBn: row.name_bn,
      workerClassification: row.worker_classification,
      branchNameEn: row.branch_name_en,
      etin: row.etin,
      paymentChannel: row.payment_channel,
      bankName: row.bank_name,
      bankAccountNumber: row.bank_account_number,
      bankRoutingNumber: row.bank_routing_number,
      mfsNumber: row.mfs_number,
      netPayPoisha: row.net_pay_poisha.toString(),
    }));
    const payoutSnapshotHash = createHash('sha256').update(JSON.stringify(canonicalSnapshotPayload)).digest('hex');

    for (const row of lineSnapshotRes.rows) {
      await client.query(
        `UPDATE payroll_run_lines
            SET snapshot_employee_code = $3,
                snapshot_name_en = $4,
                snapshot_name_bn = $5,
                snapshot_worker_classification = $6,
                snapshot_branch_name_en = $7,
                snapshot_etin = $8,
                snapshot_payment_channel = $9,
                snapshot_bank_name = $10,
                snapshot_bank_account_number = $11,
                snapshot_bank_routing_number = $12,
                snapshot_mfs_number = $13,
                snapshot_status = 'FROZEN_AT_APPROVAL',
                snapshot_frozen_at = $14
          WHERE company_id = $1 AND id = $2`,
        [
          input.companyId,
          row.id,
          row.employee_code,
          row.name_en,
          row.name_bn,
          row.worker_classification,
          row.branch_name_en,
          row.etin,
          row.payment_channel,
          row.bank_name,
          row.bank_account_number,
          row.bank_routing_number,
          row.mfs_number,
          frozenAt,
        ],
      );
    }

    const upd = await client.query(
      `UPDATE payroll_runs
          SET status = 'APPROVED',
              approved_by = $3,
              approved_at = $4,
              payout_snapshot_status = 'FROZEN',
              payout_snapshot_frozen_at = $4,
              payout_snapshot_hash = $5,
              updated_at = now()
        WHERE company_id = $1 AND id = $2 AND status = 'DRAFT'`,
      [input.companyId, input.runId, input.userId, frozenAt, payoutSnapshotHash],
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
        payoutSnapshotStatus: 'FROZEN',
        payoutSnapshotHash,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const updated = await getPayrollRun(client, input.companyId, input.runId, {
      includeSensitivePii: input.includeSensitivePii ?? false,
    });
    return updated!;
  });
}

export async function acknowledgeHistoricPayrollPayout(
  pool: Pool,
  input: { companyId: string; runId: string; userId: string; note: string; includeSensitivePii?: boolean },
): Promise<PayrollRunDto<PayrollRunLineViewDto>> {
  const cleanNote = input.note.trim();
  if (cleanNote.length < 5) {
    throw new AppError(
      400,
      'ACKNOWLEDGEMENT_NOTE_REQUIRED',
      'Provide a verification note (at least 5 characters) explaining how historic payout details were verified.',
    );
  }
  return withTransaction(pool, async (client) => {
    const runRes = await client.query<{
      id: string;
      status: string;
      created_by: string | null;
      payout_snapshot_status: PayoutSnapshotStatus;
      historic_export_acknowledged_note: string | null;
    }>(
      `SELECT id, status, created_by, payout_snapshot_status, historic_export_acknowledged_note
         FROM payroll_runs
        WHERE company_id = $1 AND id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) {
      throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    }
    const run = runRes.rows[0];
    if (run.created_by && run.created_by === input.userId) {
      throw new AppError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'The creator of this payroll run cannot acknowledge its historic payout snapshot.',
      );
    }
    if (run.payout_snapshot_status === 'HISTORIC_ACKNOWLEDGED') {
      if ((run.historic_export_acknowledged_note ?? '').trim() === cleanNote) {
        const existing = await getPayrollRun(client, input.companyId, input.runId, {
          includeSensitivePii: input.includeSensitivePii ?? false,
        });
        return existing!;
      }
      throw new AppError(
        409,
        'PAYROLL_HISTORIC_ALREADY_ACKNOWLEDGED',
        'Historic payout snapshot for this payroll run has already been acknowledged.',
      );
    }
    if (run.payout_snapshot_status !== 'HISTORIC_UNKNOWN') {
      throw new AppError(
        409,
        'PAYROLL_SNAPSHOT_NOT_HISTORIC',
        `Historic payout acknowledgement is only required when snapshot status is HISTORIC_UNKNOWN (current: ${run.payout_snapshot_status}).`,
      );
    }

    await client.query(
      `UPDATE payroll_runs
          SET payout_snapshot_status = 'HISTORIC_ACKNOWLEDGED',
              historic_export_acknowledged_by = $3,
              historic_export_acknowledged_at = now(),
              historic_export_acknowledged_note = $4,
              updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.runId, input.userId, cleanNote],
    );

    const orgId = await getCompanyOrgId(client, input.companyId);
    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.historic_payout_acknowledged',
      entityType: 'payroll_runs',
      entityId: input.runId,
      after: {
        payoutSnapshotStatus: 'HISTORIC_ACKNOWLEDGED',
        note: cleanNote,
      },
    });

    const updated = await getPayrollRun(client, input.companyId, input.runId, {
      includeSensitivePii: input.includeSensitivePii ?? false,
    });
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
    includeSensitivePii?: boolean;
  },
): Promise<{ run: PayrollRunDto<PayrollRunLineViewDto>; journalId: string }> {
  return withTransaction(pool, async (client) => {
    // 1. Lock and load run
    const runRes = await client.query(
      `SELECT r.*, p.code AS period_code, p.start_date AS period_start_date, p.end_date AS period_end_date
         FROM payroll_runs r
         JOIN periods p ON p.company_id = r.company_id AND p.id = r.period_id
        WHERE r.company_id = $1 AND r.id = $2 FOR UPDATE`,
      [input.companyId, input.runId],
    );
    if (!runRes.rows[0]) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run was not found.');
    const run = runRes.rows[0];

    const periodStart = dbDateToIso(run.period_start_date);
    const periodEnd = dbDateToIso(run.period_end_date);
    const batchDateStr = dbDateToIso(run.batch_date);
    if (batchDateStr < periodStart || batchDateStr > periodEnd) {
      throw new AppError(
        400,
        'PAYROLL_BATCH_DATE_OUTSIDE_PERIOD',
        `Payroll batch date ${batchDateStr} must fall within period ${run.period_code} (${periodStart}..${periodEnd}).`,
      );
    }

    if (run.status === 'POSTED' || run.status === 'DISBURSED') {
      if (input.idempotencyKey && run.journal_id) {
        const journalKeyRes = await client.query<{ id: string }>(
          `SELECT id FROM journals WHERE company_id = $1 AND id = $2 AND idempotency_key = $3 LIMIT 1`,
          [input.companyId, run.journal_id, input.idempotencyKey],
        );
        if (journalKeyRes.rows[0]) {
          const existingRun = await getPayrollRun(client, input.companyId, input.runId, {
            includeSensitivePii: input.includeSensitivePii ?? false,
          });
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

    const postingDate = dbDateToIso(run.batch_date);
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
      operation: 'PAYROLL_ACCRUAL',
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

    const updatedRun = await getPayrollRun(client, input.companyId, input.runId, {
      includeSensitivePii: input.includeSensitivePii ?? false,
    });
    return { run: updatedRun!, journalId: journal.id };
  });
}

export interface PayrollChannelSettlementInput {
  paymentChannel: PaymentChannel;
  bankAccountId: string;
  settlementDate: string;
  evidenceReference?: string | null;
}

export interface DisbursePayrollInput {
  companyId: string;
  runId: string;
  userId: string;
  bankAccountId?: string | null;
  settlementDate?: string;
  evidenceReference?: string | null;
  settlements?: PayrollChannelSettlementInput[];
  idempotencyKey?: string | null;
  sessionId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  includeSensitivePii?: boolean;
}

function buildDisburseRequestFingerprint(input: DisbursePayrollInput): string {
  const canonicalSettlements =
    input.settlements && input.settlements.length > 0
      ? [...input.settlements]
          .map((s) => ({
            paymentChannel: s.paymentChannel,
            bankAccountId: s.bankAccountId,
            settlementDate: s.settlementDate,
            evidenceReference: s.evidenceReference?.trim() || null,
          }))
          .sort((a, b) => a.paymentChannel.localeCompare(b.paymentChannel))
      : [
          {
            paymentChannel: null,
            bankAccountId: input.bankAccountId ?? null,
            settlementDate: input.settlementDate ?? null,
            evidenceReference: input.evidenceReference?.trim() || null,
          },
        ];
  return createHash('sha256').update(JSON.stringify(canonicalSettlements)).digest('hex');
}

export async function disbursePayrollRun(
  pool: Pool,
  input: DisbursePayrollInput,
): Promise<PayrollRunDto<PayrollRunLineViewDto>> {
  const requestFingerprint = buildDisburseRequestFingerprint(input);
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
        after_json: {
          disbursementJournalId?: string | null;
          requestFingerprint?: string | null;
        } | null;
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
        if (prior.after_json?.requestFingerprint && prior.after_json.requestFingerprint !== requestFingerprint) {
          throw new AppError(
            409,
            'IDEMPOTENCY_KEY_CONFLICT',
            'That Idempotency-Key was already used with a different payroll disbursement payload.',
          );
        }
        const replayed = await getPayrollRun(client, input.companyId, input.runId, {
          includeSensitivePii: input.includeSensitivePii ?? false,
        });
        return {
          ...replayed!,
          disbursementJournalId:
            prior.after_json && 'disbursementJournalId' in prior.after_json
              ? (prior.after_json.disbursementJournalId ?? null)
              : (replayed?.disbursementJournalId ?? null),
        };
      }
    }

    if (run.status !== 'POSTED') {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', 'Only posted payroll runs can be marked as disbursed.');
    }

    const batchDate = dbDateToIso(run.batch_date);
    const orgId = await getCompanyOrgId(client, input.companyId);

    const linesRes = await client.query<{
      payment_channel: string;
      net_pay_poisha: string | bigint;
    }>(
      `SELECT CASE WHEN l.snapshot_status = 'FROZEN_AT_APPROVAL' THEN l.snapshot_payment_channel ELSE e.payment_channel END AS payment_channel,
              l.net_pay_poisha
         FROM payroll_run_lines l
         JOIN payroll_employees e ON e.company_id = l.company_id AND e.id = l.employee_id
        WHERE l.company_id = $1 AND l.run_id = $2`,
      [input.companyId, input.runId],
    );

    const channelTotals = new Map<PaymentChannel, { amountPoisha: bigint; lineCount: number }>();
    for (const row of linesRes.rows) {
      const amt = BigInt(row.net_pay_poisha);
      if (amt <= 0n) continue;
      const channel = row.payment_channel as PaymentChannel;
      const cur = channelTotals.get(channel) ?? { amountPoisha: 0n, lineCount: 0 };
      channelTotals.set(channel, {
        amountPoisha: cur.amountPoisha + amt,
        lineCount: cur.lineCount + 1,
      });
    }

    // Zero-net-pay edge case (all deductions equal gross pay)
    if (channelTotals.size === 0) {
      const zeroDate = input.settlementDate ?? input.settlements?.[0]?.settlementDate;
      if (!zeroDate) {
        throw new AppError(
          400,
          'PAYROLL_SETTLEMENT_DATE_REQUIRED',
          'Explicit settlementDate is required to mark payroll as disbursed.',
        );
      }
      isoDateToUtcDayNumber(zeroDate);
      if (zeroDate < batchDate) {
        throw new AppError(
          400,
          'PAYROLL_SETTLEMENT_BEFORE_ACCRUAL',
          `Settlement date ${zeroDate} cannot precede payroll accrual batch date ${batchDate}.`,
        );
      }
      const upd = await client.query(
        `UPDATE payroll_runs
            SET status = 'DISBURSED',
                disbursed_at = now(),
                disbursed_by = $3,
                updated_at = now()
          WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
        [input.companyId, input.runId, input.userId],
      );
      if (upd.rowCount !== 1) {
        throw new AppError(
          409,
          'INVALID_PAYROLL_STATUS',
          'Payroll run status changed concurrently during disbursement.',
        );
      }
      await writeAuditEvent(client, {
        organisationId: orgId,
        companyId: input.companyId,
        actorUserId: input.userId,
        action: 'payroll.run_disbursed',
        entityType: 'payroll_runs',
        entityId: input.runId,
        after: {
          bankAccountId: input.bankAccountId ?? null,
          bankGlAccountId: null,
          disbursementJournalId: null,
          settlementDate: zeroDate,
          netPayablePoisha: '0',
          requestFingerprint,
          ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        },
      });
      const updated = await getPayrollRun(client, input.companyId, input.runId, {
        includeSensitivePii: input.includeSensitivePii ?? false,
      });
      return { ...updated!, disbursementJournalId: null };
    }

    const existingDisbRes = await client.query<{
      payment_channel: string;
      amount_poisha: string | bigint;
      journal_id: string;
    }>(
      `SELECT payment_channel, amount_poisha, journal_id
         FROM payroll_disbursements
        WHERE company_id = $1 AND run_id = $2`,
      [input.companyId, input.runId],
    );
    const alreadySettled = new Map<PaymentChannel, { amountPoisha: bigint; journalId: string }>();
    for (const row of existingDisbRes.rows) {
      alreadySettled.set(row.payment_channel as PaymentChannel, {
        amountPoisha: BigInt(row.amount_poisha),
        journalId: row.journal_id,
      });
    }

    const unsettledChannels = Array.from(channelTotals.entries())
      .filter(([channel]) => !alreadySettled.has(channel))
      .map(([channel, totals]) => ({ channel, ...totals }));

    if (unsettledChannels.length === 0) {
      throw new AppError(409, 'INVALID_PAYROLL_STATUS', 'All positive payroll channels have already been settled.');
    }

    let requestedItems: PayrollChannelSettlementInput[];
    if (input.settlements && input.settlements.length > 0) {
      const seenChannels = new Set<PaymentChannel>();
      for (const item of input.settlements) {
        if (seenChannels.has(item.paymentChannel)) {
          throw new AppError(
            400,
            'DUPLICATE_SETTLEMENT_CHANNEL',
            `Channel ${item.paymentChannel} cannot appear more than once in a disbursement request.`,
          );
        }
        seenChannels.add(item.paymentChannel);
      }
      requestedItems = input.settlements;
    } else {
      if (!input.settlementDate) {
        throw new AppError(
          400,
          'PAYROLL_SETTLEMENT_DATE_REQUIRED',
          'Explicit settlementDate is required to disburse payroll.',
        );
      }
      if (!input.bankAccountId) {
        throw new AppError(
          400,
          'BANK_ACCOUNT_REQUIRED',
          'An active explicit funding account or per-channel settlements list is required to disburse payroll.',
        );
      }
      if (unsettledChannels.length > 1) {
        throw new AppError(
          422,
          'PAYROLL_CHANNEL_SETTLEMENTS_REQUIRED',
          `Payroll run has ${unsettledChannels.length} unsettled payout channels (${unsettledChannels
            .map((c) => c.channel)
            .join(', ')}). Specify explicit per-channel settlements.`,
        );
      }
      requestedItems = [
        {
          paymentChannel: unsettledChannels[0]!.channel,
          bankAccountId: input.bankAccountId,
          settlementDate: input.settlementDate,
          evidenceReference: input.evidenceReference ?? null,
        },
      ];
    }

    interface ResolvedChannelSettlement {
      paymentChannel: PaymentChannel;
      bankAccountId: string;
      bankAccountName: string;
      glAccountId: string;
      settlementDate: string;
      amountPoisha: bigint;
      lineCount: number;
      evidenceReference: string | null;
    }

    const resolvedSettlements: ResolvedChannelSettlement[] = [];
    for (const item of requestedItems) {
      const channelSummary = channelTotals.get(item.paymentChannel);
      if (!channelSummary) {
        throw new AppError(
          400,
          'PAYROLL_CHANNEL_NOT_IN_RUN',
          `Payroll run has no positive net payout lines on channel ${item.paymentChannel}.`,
        );
      }
      if (alreadySettled.has(item.paymentChannel)) {
        throw new AppError(
          409,
          'PAYROLL_CHANNEL_ALREADY_SETTLED',
          `Payroll payout channel ${item.paymentChannel} has already been settled.`,
        );
      }
      isoDateToUtcDayNumber(item.settlementDate);
      if (item.settlementDate < batchDate) {
        throw new AppError(
          400,
          'PAYROLL_SETTLEMENT_BEFORE_ACCRUAL',
          `Settlement date ${item.settlementDate} for ${item.paymentChannel} cannot precede payroll accrual batch date ${batchDate}.`,
        );
      }
      const account = await resolvePayrollFundingAccount(
        client,
        input.companyId,
        item.paymentChannel,
        item.bankAccountId,
      );
      resolvedSettlements.push({
        paymentChannel: item.paymentChannel,
        bankAccountId: account.bankAccountId,
        bankAccountName: account.name,
        glAccountId: account.glAccountId,
        settlementDate: item.settlementDate,
        amountPoisha: channelSummary.amountPoisha,
        lineCount: channelSummary.lineCount,
        evidenceReference: item.evidenceReference?.trim() || null,
      });
    }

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

    const dateGroups = new Map<string, ResolvedChannelSettlement[]>();
    for (const item of resolvedSettlements) {
      const bucket = dateGroups.get(item.settlementDate) ?? [];
      bucket.push(item);
      dateGroups.set(item.settlementDate, bucket);
    }

    const sortedDates = Array.from(dateGroups.keys()).sort();
    const disbursementJournalIds: string[] = [];
    let batchSettledPoisha = 0n;

    for (const settlementDate of sortedDates) {
      const items = dateGroups.get(settlementDate)!;
      const dateTotalPoisha = items.reduce((acc, item) => acc + item.amountPoisha, 0n);
      batchSettledPoisha += dateTotalPoisha;
      const channelsTag = items
        .map((i) => i.paymentChannel)
        .sort()
        .join(',');

      const journalLines: Array<{ accountId: string; debit: string; credit: string; memo: string }> = [
        {
          accountId: accountMap['2170']!,
          debit: formatPoishaAsBdt(dateTotalPoisha),
          credit: '0.00',
          memo: `Clear Net Salaries Payable (${channelsTag}) settled ${settlementDate}`,
        },
        ...items.map((item) => ({
          accountId: item.glAccountId,
          debit: '0.00',
          credit: formatPoishaAsBdt(item.amountPoisha),
          memo: `Payroll ${item.paymentChannel} settlement (${item.bankAccountName}${
            item.evidenceReference ? ` · Ref: ${item.evidenceReference}` : ''
          })`,
        })),
      ];

      const journal = await postSystemJournalWithinTransaction(client, {
        organisationId: orgId,
        actorUserId: input.userId,
        sessionId: (resolvedSessionId ?? null) as unknown as string,
        ip: input.ip ?? '127.0.0.1',
        userAgent: input.userAgent ?? null,
        requestId: input.requestId ?? `req-payroll-disburse-${randomUUID()}`,
        companyId: input.companyId,
        date: settlementDate,
        narration: `Payroll ${channelsTag} settlement for period ${run.period_code} on ${settlementDate}`,
        sourceModule: 'PAYROLL',
        operation: 'PAYROLL_DISBURSEMENT',
        sourceDocId: run.id,
        sourceDocRef: `PAYROLL-DISB-${run.period_code}-${settlementDate}`,
        idempotencyKey: `PAYROLL-DISBURSE:${input.runId}:${settlementDate}:${channelsTag}`,
        lines: journalLines,
      });

      disbursementJournalIds.push(journal.id);

      for (const item of items) {
        await client.query(
          `INSERT INTO payroll_disbursements (
             id, company_id, run_id, payment_channel, bank_account_id, gl_account_id,
             journal_id, settlement_date, amount_poisha, line_count, evidence_reference,
             idempotency_key, request_fingerprint, disbursed_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            randomUUID(),
            input.companyId,
            input.runId,
            item.paymentChannel,
            item.bankAccountId,
            item.glAccountId,
            journal.id,
            settlementDate,
            item.amountPoisha.toString(),
            item.lineCount,
            item.evidenceReference,
            input.idempotencyKey ?? null,
            requestFingerprint,
            input.userId,
          ],
        );
      }
    }

    const totalChannelsNowSettled = alreadySettled.size + resolvedSettlements.length;
    const isFullyDisbursed = totalChannelsNowSettled >= channelTotals.size;
    const primaryJournalId = disbursementJournalIds[disbursementJournalIds.length - 1] ?? null;

    if (isFullyDisbursed) {
      const upd = await client.query(
        `UPDATE payroll_runs
            SET status = 'DISBURSED',
                disbursement_journal_id = COALESCE($3, disbursement_journal_id),
                disbursed_at = now(),
                disbursed_by = $4,
                updated_at = now()
          WHERE company_id = $1 AND id = $2 AND status = 'POSTED'`,
        [input.companyId, input.runId, primaryJournalId, input.userId],
      );
      if (upd.rowCount !== 1) {
        throw new AppError(
          409,
          'INVALID_PAYROLL_STATUS',
          'Payroll run status changed concurrently during disbursement.',
        );
      }
    } else {
      await client.query(
        `UPDATE payroll_runs
            SET disbursement_journal_id = COALESCE(disbursement_journal_id, $3),
                updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, input.runId, primaryJournalId],
      );
    }

    await writeAuditEvent(client, {
      organisationId: orgId,
      companyId: input.companyId,
      actorUserId: input.userId,
      action: 'payroll.run_disbursed',
      entityType: 'payroll_runs',
      entityId: input.runId,
      after: {
        bankAccountId: resolvedSettlements[0]?.bankAccountId ?? null,
        bankGlAccountId: resolvedSettlements[0]?.glAccountId ?? null,
        disbursementJournalId: primaryJournalId,
        disbursementJournalIds,
        settledChannels: resolvedSettlements.map((s) => ({
          paymentChannel: s.paymentChannel,
          bankAccountId: s.bankAccountId,
          glAccountId: s.glAccountId,
          settlementDate: s.settlementDate,
          amountPoisha: s.amountPoisha.toString(),
          evidenceReference: s.evidenceReference,
        })),
        batchSettledPoisha: batchSettledPoisha.toString(),
        fullyDisbursed: isFullyDisbursed,
        requestFingerprint,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
    });

    const updated = await getPayrollRun(client, input.companyId, input.runId, {
      includeSensitivePii: input.includeSensitivePii ?? false,
    });
    return { ...updated!, disbursementJournalId: primaryJournalId ?? updated!.disbursementJournalId ?? null };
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
  if (run.payoutSnapshotStatus === 'HISTORIC_UNKNOWN') {
    throw new AppError(
      409,
      'PAYROLL_HISTORIC_SNAPSHOT_UNVERIFIED',
      'This payroll run was approved before immutable payout snapshots were captured. Acknowledge historic payout verification before exporting payout files.',
    );
  }
}

export async function exportBeftn128(
  database: Queryable,
  companyId: string,
  runId: string,
): Promise<{ filename: string; content: string }> {
  const run = await getPayrollRun(database, companyId, runId, { includeSensitivePii: true });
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
  const run = await getPayrollRun(database, companyId, runId, { includeSensitivePii: true });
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
  const run = await getPayrollRun(database, companyId, runId, { includeSensitivePii: true });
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
