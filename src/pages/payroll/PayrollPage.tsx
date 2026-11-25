import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi, type BankAccount, type FiscalPeriod } from '../../setup/api';
import {
  payrollApi,
  type PayrollEmployee,
  type PayrollRun,
  type WorkerClassification,
  type PaymentChannel,
} from '../../payroll/api';
import { reportsApi, type ProfitAndLossReport } from '../../reports/api';
import { bdtToPoisha, formatPoisha, safeParseBigInt } from '../../core/money';
import { Dialog } from '../../components/ui/Dialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import {
  StatusStepperRibbon,
  type DocumentStatusStep,
} from '../../components/ui/ConnectedDocumentHeader';
import { useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { PageHeader } from '../../shell/PageHeader';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import {
  InstitutionalVoucherModal,
  type InstitutionalVoucherData,
} from '../../components/print/InstitutionalVoucherModal';
import { humanizeEnumLabel, poishaToWords } from '../../components/ui/WorkstationVisuals';

const SRO_REFERENCE = 'SRO 53-Law/2026 · Bangladesh Labour (Amendment) Act 2026';
const STANDARD_HOURS = 208; // Monthly statutory divisor hours under Section 108

const WORKER_CLASS_LABELS: Record<WorkerClassification, { en: string; bn: string; badge: string }> = {
  PERMANENT: { en: 'Permanent', bn: 'স্থায়ী', badge: 'ql-badge-success' },
  PROBATIONARY: { en: 'Probationary', bn: 'প্রেষণকালীন', badge: 'ql-badge-warning' },
  CONTRACTUAL: { en: 'Contractual', bn: 'চুক্তিভিত্তিক', badge: 'ql-badge-neutral' },
  PIECE_RATE: { en: 'Piece Rate', bn: 'পিস রেট', badge: 'ql-badge-info' },
  APPRENTICE: { en: 'Apprentice', bn: 'শিক্ষানবিশ', badge: 'ql-badge-brand' },
};

const CHANNEL_ICONS: Record<PaymentChannel, typeof Banknote> = {
  BANK: Building2,
  BKASH: Smartphone,
  NAGAD: Smartphone,
  CASH: Wallet,
};

const CHANNEL_LABELS: Record<PaymentChannel, { en: string; bn: string }> = {
  BANK: { en: 'Bank (BEFTN)', bn: 'ব্যাংক (BEFTN)' },
  BKASH: { en: 'bKash', bn: 'বিকাশ' },
  NAGAD: { en: 'Nagad', bn: 'নগদ' },
  CASH: { en: 'Cash', bn: 'নগদ অর্থ' },
};

function safeBdtToPoisha(value: string | number | bigint, fallback = 0n): bigint {
  try {
    const parsed = bdtToPoisha(value);
    return parsed >= 0n ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function poishaToBdtInput(poisha: bigint): string {
  const abs = poisha < 0n ? -poisha : poisha;
  const taka = abs / 100n;
  const rem = abs % 100n;
  const body = rem === 0n ? taka.toString() : `${taka}.${rem.toString().padStart(2, '0')}`;
  return poisha < 0n ? `-${body}` : body;
}

function safePercentToBps(value: string): number {
  try {
    const bps = Number(bdtToPoisha(value || '0'));
    return Number.isFinite(bps) ? Math.max(0, Math.min(10000, bps)) : 0;
  } catch {
    return 0;
  }
}

function isoUtcDayNumber(isoDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const chk = new Date(ms);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() + 1 !== mo || chk.getUTCDate() !== d) return null;
  return Math.floor(ms / 86_400_000);
}

function clientProrationOverlap(
  joiningDate: string,
  separationDate: string | null | undefined,
  periodStart: string,
  periodEnd: string,
): { periodDays: number; eligibleDays: number; isEligible: boolean } | null {
  const ps = isoUtcDayNumber(periodStart);
  const pe = isoUtcDayNumber(periodEnd);
  if (ps === null || pe === null || pe < ps) return null;
  const periodDays = pe - ps + 1;
  const effStart = joiningDate >= periodStart ? joiningDate : periodStart;
  const effEnd = separationDate && separationDate <= periodEnd ? separationDate : periodEnd;
  if (effStart > effEnd) return { periodDays, eligibleDays: 0, isEligible: false };
  const es = isoUtcDayNumber(effStart);
  const ee = isoUtcDayNumber(effEnd);
  if (es === null || ee === null || ee < es) return { periodDays, eligibleDays: 0, isEligible: false };
  const eligibleDays = ee - es + 1;
  return { periodDays, eligibleDays, isEligible: eligibleDays > 0 };
}

function accountMatchesChannel(acc: BankAccount, channel: PaymentChannel): boolean {
  if (acc.status !== 'ACTIVE') return false;
  const provider = (acc.provider ?? '').trim().toUpperCase();
  if (channel === 'BANK') return acc.kind === 'BANK';
  if (channel === 'CASH') return acc.kind === 'CASH';
  return acc.kind === 'MFS' && (!provider || provider === channel);
}

export default function PayrollPage() {
  const auth = useAuth();
  const { locale, numeralScript, grouping, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const fmtMoney = useCallback(
    (poisha: bigint) => formatPoisha(poisha, { locale, numeral: numeralScript, grouping }),
    [locale, numeralScript, grouping],
  );

  const companyId = auth.activeCompany?.id;
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const canViewPayrollPii = auth.hasCompanyPermission('VIEW_PAYROLL_PII');
  const canManagePayroll = auth.hasCompanyPermission('MANAGE_PAYROLL');
  const canApprovePayroll = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canPostPayroll = auth.hasCompanyPermission('POST_TO_GL');
  const canExportBankFiles = auth.hasCompanyPermission('EXPORT_PAYROLL_BANK_FILES');
  const isPiiRedacted = !canViewPayrollPii;

  const [activeTab, setActiveTab] = useState<'RUNS' | 'EMPLOYEES'>('RUNS');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const actionInFlightRef = useRef(false);

  // Data
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [employees, setEmployees] = useState<PayrollEmployee[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<PayrollRun | null>(null);
  const [disburseDialogOpen, setDisburseDialogOpen] = useState(false);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [disburseSettlementDate, setDisburseSettlementDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [disburseEvidenceRef, setDisburseEvidenceRef] = useState('');
  const [channelFundingMap, setChannelFundingMap] = useState<Partial<Record<PaymentChannel, string>>>({});
  const [channelSelectedMap, setChannelSelectedMap] = useState<Partial<Record<PaymentChannel, boolean>>>({});
  const [channelDatesMap, setChannelDatesMap] = useState<Partial<Record<PaymentChannel, string>>>({});
  const [channelRefsMap, setChannelRefsMap] = useState<Partial<Record<PaymentChannel, string>>>({});
  const [historicAckNote, setHistoricAckNote] = useState('');

  // Composer state
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [includeFestivalBonus, setIncludeFestivalBonus] = useState(false);
  const [otHoursMap, setOtHoursMap] = useState<Record<string, number>>({}); // employeeId -> scaled hundredths (150 = 1.50)
  const [tdsAdjMap, setTdsAdjMap] = useState<Record<string, string>>({}); // employeeId -> poisha string
  const [manualTdsOverrides, setManualTdsOverrides] = useState<Record<string, boolean>>({});
  const [activeVoucher, setActiveVoucher] = useState<InstitutionalVoucherData | null>(null);

  // WPPF (Section 234 of Bangladesh Labour Act 2006: 5% Profit Participation — 80:10:10 Split) & Gratuity state
  const [wppfFiscalYearLabel, setWppfFiscalYearLabel] = useState('');
  const [wppfNetProfitBdt, setWppfNetProfitBdt] = useState('0');
  const [gratuityProvisionBdt, setGratuityProvisionBdt] = useState('0');

  // Employee modal
  const [employeeModalOpen, setEmployeeModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<PayrollEmployee | null>(null);
  const [empFormCode, setEmpFormCode] = useState('');
  const [empFormNameEn, setEmpFormNameEn] = useState('');
  const [empFormNameBn, setEmpFormNameBn] = useState('');
  const [empFormClass, setEmpFormClass] = useState<WorkerClassification>('PERMANENT');
  const [empFormNid, setEmpFormNid] = useState('');
  const [empFormTin, setEmpFormTin] = useState('');
  const [empFormJoiningDate, setEmpFormJoiningDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [empFormSeparationDate, setEmpFormSeparationDate] = useState('');
  const [empFormBasic, setEmpFormBasic] = useState('50000');
  const [empFormHra, setEmpFormHra] = useState('25000');
  const [empFormMedical, setEmpFormMedical] = useState('5000');
  const [empFormConveyance, setEmpFormConveyance] = useState('5000');
  const [empFormPfEnrolled, setEmpFormPfEnrolled] = useState(true);
  const [empFormPfRateBps, setEmpFormPfRateBps] = useState('1000');
  const [empFormChannel, setEmpFormChannel] = useState<PaymentChannel>('BANK');
  const [empFormBankName, setEmpFormBankName] = useState('BRAC Bank Ltd.');
  const [empFormAccountNo, setEmpFormAccountNo] = useState('');
  const [empFormRoutingNo, setEmpFormRoutingNo] = useState('');
  const [empFormMfsNo, setEmpFormMfsNo] = useState('');

  const loadData = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [periodRes, empRes, runRes, bankRes, fyRes] = await Promise.all([
        setupApi.periods(companyId).catch(() => ({ periods: [] })),
        payrollApi.listEmployees(companyId).catch(() => ({ employees: [] })),
        payrollApi.listRuns(companyId).catch(() => ({ runs: [] })),
        setupApi.bankAccounts(companyId).catch(() => ({ bankAccounts: [] as BankAccount[] })),
        setupApi.fiscalYears(companyId).catch(() => ({ fiscalYears: [] })),
      ]);

      setPeriods(periodRes.periods);
      setEmployees(empRes.employees);
      setRuns(runRes.runs);
      setBankAccounts(bankRes.bankAccounts);

      const activeBanks = bankRes.bankAccounts.filter((b) => b.status === 'ACTIVE');
      const defaultBank = activeBanks.find((b) => b.isPrincipal) ?? activeBanks[0] ?? null;
      setSelectedBankAccountId((prev) =>
        prev && activeBanks.some((b) => b.id === prev) ? prev : (defaultBank?.id ?? ''),
      );

      const openPeriod =
        periodRes.periods.find((p) => p.status === 'OPEN') ??
        periodRes.periods[periodRes.periods.length - 1];
      if (openPeriod) {
        setSelectedPeriodId((prev) => prev || openPeriod.id);
        setBatchDate((prev) => prev || openPeriod.endDate);
      }

      const activeFy =
        fyRes.fiscalYears.find((fy) => fy.status === 'OPEN') ?? fyRes.fiscalYears[0] ?? null;
      if (activeFy) {
        setWppfFiscalYearLabel((prev) => prev || activeFy.label);
      } else if (openPeriod) {
        setWppfFiscalYearLabel((prev) => prev || openPeriod.code.slice(0, 4));
      }

      if (canViewReports && (activeFy || openPeriod)) {
        const pnlQuery = activeFy
          ? { from: activeFy.startDate, to: activeFy.endDate }
          : { periodId: openPeriod!.id };
        const pnlRes = await reportsApi
          .run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', pnlQuery)
          .catch(() => null);
        if (pnlRes?.report?.totals) {
          const profitBeforeTaxPoisha = safeParseBigInt(
            pnlRes.report.totals.profitBeforeTaxPoisha ?? '0',
          );
          setWppfNetProfitBdt(
            profitBeforeTaxPoisha > 0n ? poishaToBdtInput(profitBeforeTaxPoisha) : '0',
          );
        }
      }

      if (runRes.runs.length > 0) {
        // Load the full details of the latest run
        const latest = runRes.runs[0]!;
        const detailed = await payrollApi.getRun(companyId, latest.id);
        setSelectedRun(detailed.run);
        if (detailed.run.lines) {
          const otMap: Record<string, number> = {};
          const tdsMap: Record<string, string> = {};
          for (const line of detailed.run.lines) {
            otMap[line.employeeId] = line.otHoursScaled ?? 0;
            tdsMap[line.employeeId] = line.tdsPoisha ?? '0';
          }
          setOtHoursMap(otMap);
          setTdsAdjMap(tdsMap);
          setManualTdsOverrides({});
        }
      }
    } catch (err: unknown) {
      const msg = apiErrorMessage(err, locale);
      setLoadError(msg);
      publishToast({
        tone: 'error',
        title: L('Failed to load payroll data', 'পে-রোল ডেটা লোড করতে ব্যর্থ'),
        message: msg,
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, canViewReports, publishToast, L, locale]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // When period changes, find if there's an existing run for it
  const handlePeriodChange = useCallback(
    async (pId: string) => {
      setSelectedPeriodId(pId);
      const targetPeriod = periods.find((p) => p.id === pId);
      if (targetPeriod) setBatchDate(targetPeriod.endDate);

      const existing = runs.find((r) => r.periodId === pId);
      if (existing && companyId) {
        const full = await payrollApi.getRun(companyId, existing.id);
        setSelectedRun(full.run);
        // hydrate adjustments from existing lines
        if (full.run.lines) {
          const otMap: Record<string, number> = {};
          const tdsMap: Record<string, string> = {};
          for (const line of full.run.lines) {
            otMap[line.employeeId] = line.otHoursScaled ?? 0;
            tdsMap[line.employeeId] = line.tdsPoisha ?? '0';
          }
          setOtHoursMap(otMap);
          setTdsAdjMap(tdsMap);
          setManualTdsOverrides({});
        }
      } else {
        setSelectedRun(null);
        setOtHoursMap({});
        setTdsAdjMap({});
        setManualTdsOverrides({});
      }
    },
    [periods, runs, companyId],
  );

  // Live calculation for draft preview vs frozen/server-backed lines once APPROVED / POSTED / DISBURSED
  const composerLines = useMemo(() => {
    if (selectedRun && selectedRun.status !== 'DRAFT' && selectedRun.lines && selectedRun.lines.length > 0) {
      return selectedRun.lines.map((line) => {
        const basic = safeParseBigInt(line.basicPoisha);
        const hra = safeParseBigInt(line.hraPoisha);
        const med = safeParseBigInt(line.medicalPoisha);
        const conv = safeParseBigInt(line.conveyancePoisha);
        const otHoursScaled = line.otHoursScaled ?? 0;
        const otPoisha = safeParseBigInt(line.otAmountPoisha);
        const bonusPoisha = safeParseBigInt(line.festivalBonusPoisha);
        const grossPoisha = safeParseBigInt(line.grossPayPoisha);
        const pfEmployeePoisha = safeParseBigInt(line.pfEmployeePoisha);
        const pfEmployerPoisha = safeParseBigInt(line.pfEmployerPoisha);
        const tdsPoisha = safeParseBigInt(line.tdsPoisha);
        const netPoisha = safeParseBigInt(line.netPayPoisha);

        const employeeView: PayrollEmployee = {
          id: line.employeeId,
          companyId: selectedRun.companyId,
          branchId: null,
          employeeCode: line.employeeCode,
          nameEn: line.employeeNameEn,
          nameBn: line.employeeNameBn,
          workerClassification: line.workerClassification,
          etin: line.etin ?? null,
          joiningDate: line.effectiveStartDate ?? selectedRun.batchDate,
          separationDate: line.effectiveEndDate ?? null,
          pfEnrolled: pfEmployeePoisha > 0n,
          pfRateBps: 1000,
          paymentChannel: line.paymentChannel,
          bankName: line.bankName ?? null,
          bankAccountNumber: line.bankAccountNumber ?? null,
          bankRoutingNumber: line.bankRoutingNumber ?? null,
          mfsNumber: line.mfsNumber ?? null,
          piiRedacted: Boolean(line.piiRedacted),
          status: 'ACTIVE',
          createdAt: selectedRun.createdAt,
          updatedAt: selectedRun.updatedAt,
        };

        return {
          employee: employeeView,
          basic,
          hra,
          med,
          conv,
          otHoursScaled,
          otPoisha,
          bonusPoisha,
          grossPoisha,
          pfEmployeePoisha,
          pfEmployerPoisha,
          tdsPoisha,
          netPoisha,
          periodDays: line.periodDays,
          eligibleDays: line.eligibleDays,
        };
      });
    }

    const activePeriod = periods.find((p) => p.id === selectedPeriodId) ?? null;
    const savedLineMap = new Map((selectedRun?.lines ?? []).map((l) => [l.employeeId, l]));

    return employees
      .map((emp) => {
        const overlap = activePeriod
          ? clientProrationOverlap(emp.joiningDate, emp.separationDate, activePeriod.startDate, activePeriod.endDate)
          : null;
        const hasOverlap = activePeriod
          ? emp.joiningDate <= activePeriod.endDate &&
            (emp.separationDate ? emp.separationDate >= activePeriod.startDate : emp.status === 'ACTIVE') &&
            (overlap?.isEligible ?? true)
          : emp.status === 'ACTIVE';
        if (!hasOverlap) return null;

        const periodDays = savedLineMap.get(emp.id)?.periodDays ?? overlap?.periodDays;
        const eligibleDays = savedLineMap.get(emp.id)?.eligibleDays ?? overlap?.eligibleDays;
        const prorate = (fullVal: bigint): bigint => {
          if (!periodDays || eligibleDays === undefined || eligibleDays >= periodDays) return fullVal;
          if (eligibleDays <= 0) return 0n;
          return (fullVal * BigInt(eligibleDays)) / BigInt(periodDays);
        };

        const fullBasic = safeParseBigInt(emp.basicSalaryPoisha);
        const basic = prorate(fullBasic);
        const hra = prorate(safeParseBigInt(emp.hraPoisha));
        const med = prorate(safeParseBigInt(emp.medicalPoisha));
        const conv = prorate(safeParseBigInt(emp.conveyancePoisha));

        const otHoursScaled = otHoursMap[emp.id] ?? 0;
        // Section 108 Overtime rate remains anchored to full monthly basic: (fullBasic * otHoursScaled) / 10400n
        const otPoisha = fullBasic > 0n && otHoursScaled > 0 ? (fullBasic * BigInt(otHoursScaled)) / 10400n : 0n;

        // Section 264 PF: (basic * pfRateBps) / 10000n
        const pfRate = emp.pfRateBps ?? 1000;
        const pfPoisha = emp.pfEnrolled && basic > 0n ? (basic * BigInt(pfRate)) / 10000n : 0n;

        const bonusPoisha = includeFestivalBonus && basic > 0n ? (basic * 1000n) / 10000n : 0n;
        const grossPoisha = basic + hra + med + conv + otPoisha + bonusPoisha;

        const customTds = tdsAdjMap[emp.id];
        const tdsPoisha = customTds ? safeParseBigInt(customTds) : 0n;
        const netPoisha = grossPoisha - pfPoisha - tdsPoisha > 0n ? grossPoisha - pfPoisha - tdsPoisha : 0n;

        return {
          employee: emp,
          basic,
          hra,
          med,
          conv,
          otHoursScaled,
          otPoisha,
          bonusPoisha,
          grossPoisha,
          pfEmployeePoisha: pfPoisha,
          pfEmployerPoisha: pfPoisha,
          tdsPoisha,
          netPoisha,
          periodDays,
          eligibleDays,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [employees, periods, selectedPeriodId, selectedRun, otHoursMap, tdsAdjMap, includeFestivalBonus]);

  // Aggregate totals (authoritative server totals when PII redacted or run status is APPROVED / POSTED / DISBURSED)
  const composerTotals = useMemo(() => {
    if (selectedRun && (isPiiRedacted || selectedRun.status !== 'DRAFT')) {
      const basic = safeParseBigInt(selectedRun.totalBasicPoisha);
      const ot = safeParseBigInt(selectedRun.totalOtPoisha);
      const bonus = safeParseBigInt(selectedRun.totalBonusPoisha);
      const gross = safeParseBigInt(selectedRun.totalGrossPoisha);
      const pfEmp = safeParseBigInt(selectedRun.totalPfEmployeePoisha);
      const pfEmpr = safeParseBigInt(selectedRun.totalPfEmployerPoisha);
      const tds = safeParseBigInt(selectedRun.totalTdsPoisha);
      const net = safeParseBigInt(selectedRun.netPayablePoisha);
      const standardSalary = gross - ot - bonus;
      const totalDebits = standardSalary + ot + bonus + pfEmpr;
      const totalCredits = tds + pfEmp + pfEmpr + net;
      const isBalanced = totalDebits === totalCredits && totalDebits > 0n;
      return {
        basic,
        ot,
        bonus,
        gross,
        pfEmp,
        pfEmpr,
        tds,
        net,
        standardSalary,
        totalDebits,
        totalCredits,
        isBalanced,
      };
    }

    let basic = 0n;
    let ot = 0n;
    let bonus = 0n;
    let gross = 0n;
    let pfEmp = 0n;
    let pfEmpr = 0n;
    let tds = 0n;
    let net = 0n;

    for (const l of composerLines) {
      basic += l.basic;
      ot += l.otPoisha;
      bonus += l.bonusPoisha;
      gross += l.grossPoisha;
      pfEmp += l.pfEmployeePoisha;
      pfEmpr += l.pfEmployerPoisha;
      tds += l.tdsPoisha;
      net += l.netPoisha;
    }

    const standardSalary = gross - ot - bonus;
    const totalDebits = standardSalary + ot + bonus + pfEmpr;
    const totalCredits = tds + pfEmp + pfEmpr + net;
    const isBalanced = totalDebits === totalCredits && totalDebits > 0n;

    return {
      basic,
      ot,
      bonus,
      gross,
      pfEmp,
      pfEmpr,
      tds,
      net,
      standardSalary,
      totalDebits,
      totalCredits,
      isBalanced,
    };
  }, [composerLines, isPiiRedacted, selectedRun]);

  const salarySheetNav = useSpreadsheetNavigation({
    rowCount: composerLines.length,
  });

  // Handlers
  const handleSaveDraft = async () => {
    if (!companyId || !selectedPeriodId || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const adjustedEmpIds = new Set([
        ...Object.keys(otHoursMap),
        ...Object.keys(manualTdsOverrides).filter((id) => manualTdsOverrides[id]),
      ]);
      const adjustments = Array.from(adjustedEmpIds).map((empId) => ({
        employeeId: empId,
        ...(otHoursMap[empId] !== undefined ? { otHoursScaled: otHoursMap[empId] } : {}),
        ...(manualTdsOverrides[empId] && tdsAdjMap[empId] !== undefined
          ? { tdsPoisha: tdsAdjMap[empId] }
          : {}),
      }));

      const res = await payrollApi.computeOrSaveDraft(companyId, {
        periodId: selectedPeriodId,
        batchDate,
        includeFestivalBonus,
        adjustments,
      });

      setSelectedRun(res.run);
      if (res.run.lines) {
        const otMap: Record<string, number> = {};
        const tdsMap: Record<string, string> = {};
        for (const line of res.run.lines) {
          otMap[line.employeeId] = line.otHoursScaled ?? 0;
          tdsMap[line.employeeId] = line.tdsPoisha ?? '0';
        }
        setOtHoursMap(otMap);
        setTdsAdjMap(tdsMap);
        setManualTdsOverrides({});
      }
      publishToast({
        tone: 'success',
        title: L('Payroll draft saved', 'পে-রোল খসড়া সংরক্ষিত'),
        message: `${res.run.linesCount} ${L('employees calculated', 'জন কর্মীর বেতন গণনা সম্পন্ন')}`,
      });
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Failed to save draft', 'খসড়া সংরক্ষণ ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleApprove = async () => {
    if (!companyId || !selectedRun || selectedRun.status !== 'DRAFT' || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const res = await payrollApi.approveRun(companyId, selectedRun.id);
      setSelectedRun(res.run);
      publishToast({
        tone: 'success',
        title: L('Payroll approved', 'পে-রোল অনুমোদিত'),
        message: L('Ready to post straight to the General Ledger.', 'সাধারণ খতিয়ানে সরাসরি পোস্ট করার জন্য প্রস্তুত।'),
      });
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Approval failed', 'অনুমোদন ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handlePostGL = async () => {
    if (!companyId || !selectedRun || selectedRun.status !== 'APPROVED' || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const res = await payrollApi.postRun(companyId, selectedRun.id);
      setSelectedRun(res.run);
      publishToast({
        tone: 'success',
        title: L('Posted to General Ledger', 'সাধারণ খতিয়ানে পোস্ট সম্পন্ন'),
        message: `${L('Balanced journal posted with ID', 'সুষম জার্নাল পোস্ট হয়েছে')}: ${res.journalId.slice(0, 8)}`,
      });
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Posting failed', 'পোস্টিং ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const openDisburseDialog = () => {
    if (!selectedRun) return;
    const today = new Date().toISOString().slice(0, 10);
    const defaultDate = selectedRun.batchDate > today ? selectedRun.batchDate : today;
    setDisburseSettlementDate(defaultDate);
    setDisburseEvidenceRef('');

    const active = bankAccounts.filter((b) => b.status === 'ACTIVE');
    const defaults: Partial<Record<PaymentChannel, string>> = {};
    const selectedInit: Partial<Record<PaymentChannel, boolean>> = {};
    const datesInit: Partial<Record<PaymentChannel, string>> = {};
    const refsInit: Partial<Record<PaymentChannel, string>> = {};
    const settledSet = new Set((selectedRun.disbursements ?? []).map((d) => d.paymentChannel));
    const channels = new Set<PaymentChannel>();
    for (const line of selectedRun.lines ?? []) {
      const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 1n;
      if (net > 0n && !settledSet.has(line.paymentChannel)) {
        channels.add(line.paymentChannel);
      }
    }
    for (const channel of channels) {
      const candidates = active.filter((acc) => accountMatchesChannel(acc, channel));
      const preferred = candidates.find((c) => c.isPrincipal) ?? candidates[0];
      if (preferred) {
        defaults[channel] = preferred.id;
      }
      selectedInit[channel] = true;
      datesInit[channel] = defaultDate;
      refsInit[channel] = '';
    }
    setChannelFundingMap(defaults);
    setChannelSelectedMap(selectedInit);
    setChannelDatesMap(datesInit);
    setChannelRefsMap(refsInit);
    setDisburseDialogOpen(true);
  };

  const handleDisburse = async () => {
    if (!companyId || !selectedRun || selectedRun.status !== 'POSTED' || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const settledSet = new Set((selectedRun.disbursements ?? []).map((d) => d.paymentChannel));
      const unsettledChannels = Array.from(
        new Set(
          (selectedRun.lines ?? [])
            .filter((line) => {
              const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 1n;
              return net > 0n && !settledSet.has(line.paymentChannel);
            })
            .map((line) => line.paymentChannel),
        ),
      );
      const selectedChannels = unsettledChannels.filter((ch) => channelSelectedMap[ch] !== false);
      const fallbackEvidence = disburseEvidenceRef.trim() || null;

      let payload: Parameters<typeof payrollApi.disburseRun>[2];
      if (unsettledChannels.length > 0) {
        const settlements = selectedChannels.map((channel) => ({
          paymentChannel: channel,
          bankAccountId: channelFundingMap[channel] || selectedBankAccountId,
          settlementDate: channelDatesMap[channel] || disburseSettlementDate,
          evidenceReference: channelRefsMap[channel]?.trim() || fallbackEvidence,
        }));
        payload = { settlements };
      } else {
        payload = {
          ...(selectedBankAccountId ? { bankAccountId: selectedBankAccountId } : {}),
          settlementDate: disburseSettlementDate,
          ...(fallbackEvidence ? { evidenceReference: fallbackEvidence } : {}),
        };
      }

      const res = await payrollApi.disburseRun(companyId, selectedRun.id, payload);
      setSelectedRun(res.run);
      setDisburseDialogOpen(false);
      publishToast({
        tone: 'success',
        title: res.run.status === 'DISBURSED' ? L('Marked as Disbursed', 'বিতরণ সম্পন্ন হিসেবে চিহ্নিত') : L('Partial Disbursement Recorded', 'আংশিক বেতন পরিশোধ নথিভুক্ত'),
        message:
          res.run.status === 'DISBURSED'
            ? L('All channel settlements completed and cleared 2170 Payable.', 'সকল মাধ্যমের বেতন পরিশোধ সম্পন্ন ও প্রদেয় ২১৭০ সমন্বয় হয়েছে।')
            : L('Remaining unsettled payout channels remain open in Net Salaries Payable.', 'বাকি মাধ্যমগুলোর নিট প্রদেয় হিসাব এখনো পরিশোধের অপেক্ষায়।'),
      });
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Disbursement update failed', 'বিতরণ হালনাগাদ ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleAcknowledgeHistoric = async () => {
    if (!companyId || !selectedRun || actionInFlightRef.current) return;
    if (historicAckNote.trim().length < 5) {
      publishToast({
        tone: 'error',
        title: L('Verification note required', 'যাচাই নোট প্রয়োজন'),
        message: L(
          'Enter at least 5 characters confirming historic payout instructions were verified.',
          'পূর্বের পে-আউট তথ্য যাচাইয়ের কমপক্ষে ৫ অক্ষরের নোট লিখুন।',
        ),
      });
      return;
    }
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const res = await payrollApi.acknowledgeHistoricPayout(companyId, selectedRun.id, historicAckNote.trim());
      setSelectedRun(res.run);
      setHistoricAckNote('');
      publishToast({
        tone: 'success',
        title: L('Historic snapshot acknowledged', 'ঐতিহাসিক পে-আউট স্ন্যাপশট নিশ্চিত'),
        message: L('Payout file exports are now unlocked for this run.', 'এই রানের পে-আউট ফাইল রপ্তানি এখন আনলক হয়েছে।'),
      });
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Acknowledgement failed', 'অনুমোদন ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDownloadBeftn128 = () => {
    if (!companyId || !selectedRun) return;
    const url = payrollApi.getBeftn128Url(companyId, selectedRun.id);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadBeftnCsv = () => {
    if (!companyId || !selectedRun) return;
    const url = payrollApi.getBeftnCsvUrl(companyId, selectedRun.id);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleDownloadMfsCsv = (provider: 'BKASH' | 'NAGAD') => {
    if (!companyId || !selectedRun) return;
    const url = payrollApi.getMfsCsvUrl(companyId, selectedRun.id, provider);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const wppfComputed = useMemo(() => {
    const profitPoisha = safeBdtToPoisha(wppfNetProfitBdt);
    const gratuityPoisha = safeBdtToPoisha(gratuityProvisionBdt);
    // 5% of Net Profit before tax under Section 234 of Bangladesh Labour Act 2006
    const totalWppf5Pct = (profitPoisha * 500n) / 10000n;
    // 80 : 10 : 10 statutory split
    const participatory80Pct = (totalWppf5Pct * 8000n) / 10000n;
    const welfare10Pct = (totalWppf5Pct * 1000n) / 10000n;
    const govtFoundation10Pct = totalWppf5Pct - participatory80Pct - welfare10Pct;
    return {
      profitPoisha,
      gratuityPoisha,
      totalWppf5Pct,
      participatory80Pct,
      welfare10Pct,
      govtFoundation10Pct,
    };
  }, [wppfNetProfitBdt, gratuityProvisionBdt]);

  const openPayslipVoucher = (line: (typeof composerLines)[number]) => {
    const emp = line.employee;
    const periodCode =
      selectedRun?.periodCode ??
      periods.find((p) => p.id === selectedPeriodId)?.code ??
      batchDate.slice(0, 7);
    setActiveVoucher({
      kind: 'PAYSLIP',
      companyName: auth.activeCompany?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: auth.activeCompany?.bin ?? null,
      companyTin: auth.activeCompany?.tin ?? null,
      voucherNo: `PAY-${periodCode}-${emp.employeeCode}`,
      date: batchDate,
      status: selectedRun?.status ?? 'DRAFT',
      counterpartyName: `${emp.nameEn}${emp.nameBn ? ` (${emp.nameBn})` : ''} [${emp.employeeCode}]`,
      counterpartyTin: emp.etin,
      paymentMethod: emp.paymentChannel,
      bankReference:
        emp.paymentChannel === 'BANK'
          ? `${emp.bankName ?? ''} · A/C ${emp.bankAccountNumber ?? '—'}`
          : emp.mfsNumber ?? 'Cash',
      narration: `Monthly Statutory Payslip for ${periodCode} · Net Pay in words: ${poishaToWords(line.netPoisha, locale)}`,
      metadata: [
        { labelEn: 'Employee Code', labelBn: 'কর্মী কোড', value: emp.employeeCode },
        {
          labelEn: 'Classification',
          labelBn: 'শ্রেণি',
          value: WORKER_CLASS_LABELS[emp.workerClassification].en,
        },
        { labelEn: 'Payroll Period', labelBn: 'বেতন মাস', value: periodCode },
      ],
      lines: [
        {
          lineNo: 1,
          description: 'Basic Salary (মূল বেতন)',
          unit: 'EARN',
          quantity: '1',
          basePoisha: line.basic,
          vatPoisha: 0n,
          totalPoisha: line.basic,
        },
        {
          lineNo: 2,
          description: 'House Rent Allowance — HRA (বাড়ি ভাড়া ভাতা)',
          unit: 'EARN',
          quantity: '1',
          basePoisha: line.hra,
          vatPoisha: 0n,
          totalPoisha: line.hra,
        },
        {
          lineNo: 3,
          description: 'Medical Allowance (চিকিৎসা ভাতা)',
          unit: 'EARN',
          quantity: '1',
          basePoisha: line.med,
          vatPoisha: 0n,
          totalPoisha: line.med,
        },
        {
          lineNo: 4,
          description: 'Conveyance Allowance (যাতায়াত ভাতা)',
          unit: 'EARN',
          quantity: '1',
          basePoisha: line.conv,
          vatPoisha: 0n,
          totalPoisha: line.conv,
        },
        ...(line.otPoisha > 0n
          ? [
              {
                lineNo: 5,
                description: `Overtime Allowance u/s 108 (${(line.otHoursScaled / 100).toFixed(1)} hrs @ 2x Basic)`,
                unit: 'EARN',
                quantity: (line.otHoursScaled / 100).toFixed(1),
                basePoisha: line.otPoisha,
                vatPoisha: 0n,
                totalPoisha: line.otPoisha,
              },
            ]
          : []),
        ...(line.bonusPoisha > 0n
          ? [
              {
                lineNo: 6,
                description: 'Festival Bonus (উৎসব ভাতা)',
                unit: 'EARN',
                quantity: '1',
                basePoisha: line.bonusPoisha,
                vatPoisha: 0n,
                totalPoisha: line.bonusPoisha,
              },
            ]
          : []),
        {
          lineNo: 7,
          description: 'Less: Employee Provident Fund Deduction u/s 264 (পিএফ কর্তন)',
          unit: 'DED',
          quantity: '1',
          basePoisha: -line.pfEmployeePoisha,
          vatPoisha: 0n,
          totalPoisha: -line.pfEmployeePoisha,
        },
        {
          lineNo: 8,
          description: 'Less: Salary Income Tax Withholding (TDS u/s 86 ITA 2023)',
          unit: 'TDS',
          quantity: '1',
          basePoisha: -line.tdsPoisha,
          vatPoisha: 0n,
          totalPoisha: -line.tdsPoisha,
        },
      ],
      totals: {
        subtotalPoisha: line.grossPoisha,
        sdPoisha: 0n,
        vatPoisha: 0n,
        withholdingPoisha: line.pfEmployeePoisha + line.tdsPoisha,
        netPayablePoisha: line.netPoisha,
        totalPoisha: line.netPoisha,
      },
      totalPoisha: line.netPoisha,
      preparedBy: auth.user?.name ?? 'HR & Payroll Officer',
      checkedBy: selectedRun?.approvedByName ?? 'Finance Controller',
      approvedBy: selectedRun?.postedByName ?? 'Authorised Signatory',
    });
  };

  const openWppfScheduleVoucher = () => {
    setActiveVoucher({
      kind: 'WPPF_SCHEDULE',
      companyName: auth.activeCompany?.legalName ?? 'Bangladesh Statutory Entity',
      companyBin: auth.activeCompany?.bin ?? null,
      companyTin: auth.activeCompany?.tin ?? null,
      voucherNo: `WPPF-${wppfFiscalYearLabel.replace(/\s+/g, '-')}`,
      date: batchDate,
      status: 'STATUTORY_80_10_10',
      narration: `Section 234 of Bangladesh Labour Act 2006 — 5% Workers Profit Participation Fund (80:10:10 Split) & Gratuity Provision for ${wppfFiscalYearLabel}`,
      metadata: [
        { labelEn: 'Fiscal Year', labelBn: 'অর্থবছর', value: wppfFiscalYearLabel },
        {
          labelEn: 'Net Profit Before Tax',
          labelBn: 'করপূর্ব নিট মুনাফা',
          value: fmtMoney(wppfComputed.profitPoisha),
        },
        {
          labelEn: 'Statutory Split',
          labelBn: 'সংবিধিবদ্ধ অনুপাত',
          value: '80% : 10% : 10% (Sec 234 BLA 2006)',
        },
      ],
      lines: [
        {
          lineNo: 1,
          description: '80% Workers Participatory Fund (শ্রমিক অংশগ্রহণ তহবিল — ৮০%)',
          unit: '80%',
          quantity: '1',
          basePoisha: wppfComputed.participatory80Pct,
          vatPoisha: 0n,
          totalPoisha: wppfComputed.participatory80Pct,
        },
        {
          lineNo: 2,
          description: '10% Employee Welfare Fund (শ্রমিক কল্যাণ তহবিল — ১০%)',
          unit: '10%',
          quantity: '1',
          basePoisha: wppfComputed.welfare10Pct,
          vatPoisha: 0n,
          totalPoisha: wppfComputed.welfare10Pct,
        },
        {
          lineNo: 3,
          description:
            "10% Bangladesh Workers' Welfare Foundation Fund — Govt (সরকারি শ্রমিক কল্যাণ ফাউন্ডেশন তহবিল — ১০%)",
          unit: '10%',
          quantity: '1',
          basePoisha: wppfComputed.govtFoundation10Pct,
          vatPoisha: 0n,
          totalPoisha: wppfComputed.govtFoundation10Pct,
        },
        ...(wppfComputed.gratuityPoisha > 0n
          ? [
              {
                lineNo: 4,
                description:
                  'Gratuity Provision u/s 2(10) Bangladesh Labour Act 2006 (গ্র্যাচুইটি সঞ্চিতি)',
                unit: 'GRAT',
                quantity: '1',
                basePoisha: wppfComputed.gratuityPoisha,
                vatPoisha: 0n,
                totalPoisha: wppfComputed.gratuityPoisha,
              },
            ]
          : []),
      ],
      glLines: [
        {
          accountCode: '5360',
          accountName: 'WPPF Expense (5% Statutory Allocation u/s 234)',
          memo: wppfFiscalYearLabel,
          debitPoisha: wppfComputed.totalWppf5Pct,
          creditPoisha: 0n,
        },
        {
          accountCode: '2171',
          accountName: 'WPPF Participatory Fund Payable (80%)',
          memo: '2/3 Equal Cash Distribution + 1/3 Invested',
          debitPoisha: 0n,
          creditPoisha: wppfComputed.participatory80Pct,
        },
        {
          accountCode: '2172',
          accountName: 'WPPF Employee Welfare Fund Payable (10%)',
          memo: 'Company Welfare Trust',
          debitPoisha: 0n,
          creditPoisha: wppfComputed.welfare10Pct,
        },
        {
          accountCode: '2173',
          accountName: "Govt Workers' Welfare Foundation Fund Payable (10%)",
          memo: 'Ministry of Labour & Employment',
          debitPoisha: 0n,
          creditPoisha: wppfComputed.govtFoundation10Pct,
        },
      ],
      totalPoisha: wppfComputed.totalWppf5Pct + wppfComputed.gratuityPoisha,
      preparedBy: auth.user?.name ?? 'Payroll & Compliance Lead',
      checkedBy: 'Board of Trustees (WPPF)',
      approvedBy: 'Managing Director / CFO',
    });
  };

  const openAddEmployeeModal = () => {
    setEditingEmployee(null);
    setEmpFormCode(`EMP-${String(employees.length + 1).padStart(3, '0')}`);
    setEmpFormNameEn('');
    setEmpFormNameBn('');
    setEmpFormClass('PERMANENT');
    setEmpFormJoiningDate(new Date().toISOString().slice(0, 10));
    setEmpFormSeparationDate('');
    setEmpFormNid('');
    setEmpFormTin('');
    setEmpFormBasic('50000');
    setEmpFormHra('25000');
    setEmpFormMedical('5000');
    setEmpFormConveyance('5000');
    setEmpFormPfEnrolled(true);
    setEmpFormPfRateBps('1000');
    setEmpFormChannel('BANK');
    setEmpFormBankName('BRAC Bank Ltd.');
    setEmpFormAccountNo('');
    setEmpFormRoutingNo('060261726');
    setEmpFormMfsNo('');
    setEmployeeModalOpen(true);
  };

  const openEditEmployeeModal = (emp: PayrollEmployee) => {
    setEditingEmployee(emp);
    setEmpFormCode(emp.employeeCode);
    setEmpFormNameEn(emp.nameEn);
    setEmpFormNameBn(emp.nameBn ?? '');
    setEmpFormClass(emp.workerClassification);
    setEmpFormNid(emp.nidNumber ?? '');
    setEmpFormTin(emp.etin ?? '');
    setEmpFormJoiningDate(emp.joiningDate);
    setEmpFormSeparationDate(emp.separationDate ?? '');
    setEmpFormBasic(poishaToBdtInput(safeParseBigInt(emp.basicSalaryPoisha)));
    setEmpFormHra(poishaToBdtInput(safeParseBigInt(emp.hraPoisha)));
    setEmpFormMedical(poishaToBdtInput(safeParseBigInt(emp.medicalPoisha)));
    setEmpFormConveyance(poishaToBdtInput(safeParseBigInt(emp.conveyancePoisha)));
    setEmpFormPfEnrolled(emp.pfEnrolled);
    setEmpFormPfRateBps(emp.pfRateBps.toString());
    setEmpFormChannel(emp.paymentChannel);
    setEmpFormBankName(emp.bankName ?? '');
    setEmpFormAccountNo(emp.bankAccountNumber ?? '');
    setEmpFormRoutingNo(emp.bankRoutingNumber ?? '');
    setEmpFormMfsNo(emp.mfsNumber ?? '');
    setEmployeeModalOpen(true);
  };

  const handleSaveEmployee = async (e: FormEvent) => {
    e.preventDefault();
    if (!companyId || actionInFlightRef.current) return;
    actionInFlightRef.current = true;
    setSubmitting(true);
    try {
      const basicPoisha = bdtToPoisha(empFormBasic || '0');
      const hraValPoisha = bdtToPoisha(empFormHra || '0');
      const medValPoisha = bdtToPoisha(empFormMedical || '0');
      const convValPoisha = bdtToPoisha(empFormConveyance || '0');
      if (basicPoisha < 0n || hraValPoisha < 0n || medValPoisha < 0n || convValPoisha < 0n) {
        throw new Error(L('Salary amounts cannot be negative.', 'বেতনের পরিমাণ ঋণাত্মক হতে পারবে না।'));
      }
      const basicSalaryPoisha = basicPoisha.toString();
      const hraPoisha = hraValPoisha.toString();
      const medicalPoisha = medValPoisha.toString();
      const conveyancePoisha = convValPoisha.toString();

      if (editingEmployee) {
        await payrollApi.updateEmployee(companyId, editingEmployee.id, {
          employeeCode: empFormCode,
          nameEn: empFormNameEn,
          nameBn: empFormNameBn || null,
          workerClassification: empFormClass,
          nidNumber: empFormNid || null,
          etin: empFormTin || null,
          joiningDate: empFormJoiningDate,
          separationDate: empFormSeparationDate || null,
          basicSalaryPoisha,
          hraPoisha,
          medicalPoisha,
          conveyancePoisha,
          pfEnrolled: empFormPfEnrolled,
          pfRateBps: parseInt(empFormPfRateBps, 10) || 1000,
          paymentChannel: empFormChannel,
          bankName: empFormBankName || null,
          bankAccountNumber: empFormAccountNo || null,
          bankRoutingNumber: empFormRoutingNo || null,
          mfsNumber: empFormMfsNo || null,
        });
        publishToast({ tone: 'success', title: L('Employee updated', 'কর্মী তথ্য হালনাগাদ হয়েছে') });
      } else {
        await payrollApi.createEmployee(companyId, {
          employeeCode: empFormCode,
          nameEn: empFormNameEn,
          nameBn: empFormNameBn || null,
          workerClassification: empFormClass,
          nidNumber: empFormNid || null,
          etin: empFormTin || null,
          joiningDate: empFormJoiningDate,
          separationDate: empFormSeparationDate || null,
          basicSalaryPoisha,
          hraPoisha,
          medicalPoisha,
          conveyancePoisha,
          pfEnrolled: empFormPfEnrolled,
          pfRateBps: parseInt(empFormPfRateBps, 10) || 1000,
          paymentChannel: empFormChannel,
          bankName: empFormBankName || null,
          bankAccountNumber: empFormAccountNo || null,
          bankRoutingNumber: empFormRoutingNo || null,
          mfsNumber: empFormMfsNo || null,
        });
        publishToast({ tone: 'success', title: L('Employee added', 'নতুন কর্মী যুক্ত হয়েছে') });
      }
      setEmployeeModalOpen(false);
      void loadData();
    } catch (err: unknown) {
      publishToast({
        tone: 'error',
        title: L('Error saving employee', 'কর্মী তথ্য সংরক্ষণ ব্যর্থ'),
        message: apiErrorMessage(err, locale),
      });
    } finally {
      actionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const periodOptions = useMemo(() => {
    return periods.map((p) => ({
      id: p.id,
      label: `${p.code} (${p.startDate} - ${p.endDate}) · ${humanizeEnumLabel(p.status, locale)}`,
    }));
  }, [periods, locale]);

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((b) => b.status === 'ACTIVE'),
    [bankAccounts],
  );

  const payrollRunSteps = useMemo<DocumentStatusStep[]>(() => {
    const status = selectedRun?.status;
    const stageIdx =
      status === 'DISBURSED'
        ? 3
        : status === 'POSTED'
          ? 2
          : status === 'APPROVED'
            ? 1
            : 0;
    return [
      {
        id: 'DRAFT',
        label: L('Draft', 'খসড়া'),
        state: !selectedRun ? 'current' : stageIdx > 0 ? 'complete' : 'current',
      },
      {
        id: 'APPROVED',
        label: L('Approved', 'অনুমোদিত'),
        state: !selectedRun ? 'upcoming' : stageIdx > 1 ? 'complete' : stageIdx === 1 ? 'current' : 'upcoming',
      },
      {
        id: 'POSTED',
        label: L('Posted', 'পোস্টকৃত'),
        state: !selectedRun ? 'upcoming' : stageIdx > 2 ? 'complete' : stageIdx === 2 ? 'current' : 'upcoming',
      },
      {
        id: 'DISBURSED',
        label: L('Disbursed', 'বিতরণ সম্পন্ন'),
        state: !selectedRun ? 'upcoming' : stageIdx >= 3 ? 'complete' : 'upcoming',
      },
    ];
  }, [L, selectedRun]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={L('People & Statutory Compensation', 'কর্মী ও সংবিধিবদ্ধ বেতন-ভাতা')}
        title={L('Labour Act 2026 Payroll & Payouts', 'শ্রম আইন ২০২৬ পে-রোল ও বিতরণ')}
        description={L(
          'Prepare monthly salary runs with automatic Section 108 overtime, Section 264 provident fund matching, Section 86 salary TDS withholding, and ready-to-upload BEFTN, bKash, and Nagad payout sheets.',
          'মাসিক বেতন-ভাতা পরিচালনা করুন—স্বয়ংক্রিয় ধারা ১০৮ ওভারটাইম, ধারা ২৬৪ প্রভিডেন্ট ফান্ড, ধারা ৮৬ বেতন টিডিএস কর্তন এবং বিইএফটিএন, বিকাশ ও নগদ পে-আউট ফাইলসহ।',
        )}
        meta={
          <span className="ql-badge ql-badge-success">
            <ShieldCheck size={13} aria-hidden /> {SRO_REFERENCE}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="ql-seg" role="tablist" aria-label={L('Payroll workspace views', 'পে-রোল বিভাগ')}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'RUNS'}
                data-active={activeTab === 'RUNS' ? 'true' : undefined}
                onClick={() => setActiveTab('RUNS')}
                className="ql-seg-item"
              >
                <Calculator size={14} aria-hidden /> {L('Payroll Runs', 'বেতন প্রক্রিয়াকরণ')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'EMPLOYEES'}
                data-active={activeTab === 'EMPLOYEES' ? 'true' : undefined}
                onClick={() => setActiveTab('EMPLOYEES')}
                className="ql-seg-item"
              >
                <Users size={14} aria-hidden /> {L('Employee Roster', 'কর্মী রেজিস্টার')} ({employees.length})
              </button>
            </div>

            {canManagePayroll && (
              <button
                type="button"
                onClick={openAddEmployeeModal}
                className="ql-btn ql-btn-primary ql-btn-sm"
              >
                <UserPlus size={14} aria-hidden /> {L('Add Employee', 'কর্মী যুক্ত করুন')}
              </button>
            )}
          </div>
        }
      />

      {isPiiRedacted && (
        <div
          className="flex items-start gap-2.5 rounded-ql-control border border-ql-border bg-ql-surface-muted px-4 py-3 text-[13px] text-ql-ink-muted"
          role="note"
        >
          <ShieldCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-ql-info" />
          <p className="leading-[1.6]">
            {L(
              'Individual salary breakdowns, NID, e-TIN, and bank/MFS account numbers are redacted for your role. Only Owners, Admins, Controllers, and Payroll Operators with statutory payroll access can view or export employee payout details.',
              'আপনার ভূমিকার জন্য কর্মীদের ব্যক্তিগত বেতন বিভাজন, এনআইডি, ই-টিআইএন এবং ব্যাংক/এমএফএস হিসাব নম্বর গোপন রাখা হয়েছে। শুধুমাত্র মালিক, প্রশাসক, নিয়ন্ত্রক এবং পে-রোল অপারেটররা কর্মীদের পে-আউট বিস্তারিত দেখতে ও রপ্তানি করতে পারবেন।',
            )}
          </p>
        </div>
      )}

      {loadError ? <ErrorBanner message={loadError} locale={locale} /> : null}

      {loading && employees.length === 0 && runs.length === 0 ? (
        <div className="space-y-4" role="status" aria-live="polite" aria-label={L('Loading payroll data', 'পে-রোল তথ্য লোড হচ্ছে')}>
          <div className="ql-card ql-card-pad space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
              <div className="ql-skeleton h-10 w-full" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="ql-skeleton h-16 w-full" />
              ))}
            </div>
          </div>
          <div className="ql-card ql-card-pad space-y-3">
            <div className="ql-skeleton h-6 w-64" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="ql-skeleton h-10 w-full" />
            ))}
          </div>
        </div>
      ) : null}

      {/* 2. TAB: PAYROLL RUNS */}
      {activeTab === 'RUNS' && (
        <div className="space-y-6">
          {/* Controls Bar: Period Selector, Date, Eid Bonus toggle, and Run Status */}
          <div className="ql-card ql-card-pad">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ql-border pb-4">
              <div className="flex flex-wrap items-end gap-4">
                <label className="block">
                  <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Accounting Period', 'হিসাবকাল')}
                  </span>
                  <select
                    value={selectedPeriodId}
                    onChange={(e) => void handlePeriodChange(e.target.value)}
                    className="ql-select min-h-9 py-1.5 text-[13px]"
                  >
                    {periodOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Payout Date', 'প্রদানের তারিখ')}
                  </span>
                  <input
                    type="date"
                    value={batchDate}
                    onChange={(e) => setBatchDate(e.target.value)}
                    className="ql-input min-h-9 py-1.5 text-[13px]"
                  />
                </label>

                <div className="flex items-center pb-1.5">
                  <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] font-medium text-ql-ink">
                    <input
                      type="checkbox"
                      checked={includeFestivalBonus}
                      onChange={(e) => setIncludeFestivalBonus(e.target.checked)}
                      className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                    />
                    <span>{L('Include Eid Festival Bonus (10% Basic)', 'ঈদ উৎসব ভাতা (১০% মূল বেতন) অন্তর্ভুক্ত')}</span>
                  </label>
                </div>
              </div>

              {/* Status and Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {selectedRun ? (
                  <>
                    <span
                      className={`ql-badge ${
                        selectedRun.status === 'POSTED' || selectedRun.status === 'DISBURSED'
                          ? 'ql-badge-success'
                          : selectedRun.status === 'APPROVED'
                            ? 'ql-badge-info'
                            : 'ql-badge-warning'
                      }`}
                    >
                      {selectedRun.status === 'POSTED' && <CheckCircle2 size={12} aria-hidden />}
                      {selectedRun.status === 'APPROVED' && <UserCheck size={12} aria-hidden />}
                      {selectedRun.status === 'DRAFT' && <Clock size={12} aria-hidden />}
                      {humanizeEnumLabel(selectedRun.status, locale)}
                    </span>
                    {selectedRun.payoutSnapshotStatus === 'FROZEN' && (
                      <span className="ql-badge ql-badge-neutral" title={selectedRun.payoutSnapshotHash ?? undefined}>
                        <ShieldCheck size={12} aria-hidden />
                        {L('Snapshot Frozen', 'স্ন্যাপশট সংরক্ষিত')}
                      </span>
                    )}
                    {selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN' && (
                      <span className="ql-badge ql-badge-warning">
                        <AlertCircle size={12} aria-hidden />
                        {L('Historic Snapshot Unverified', 'পূর্বের স্ন্যাপশট যাচাই প্রয়োজন')}
                      </span>
                    )}
                    {selectedRun.payoutSnapshotStatus === 'HISTORIC_ACKNOWLEDGED' && (
                      <span className="ql-badge ql-badge-info">
                        <CheckCircle2 size={12} aria-hidden />
                        {L('Historic Verified', 'পূর্বের স্ন্যাপশট যাচাইকৃত')}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="ql-badge ql-badge-neutral">
                    {L('Unsaved Draft', 'অসংরক্ষিত খসড়া')}
                  </span>
                )}

                {/* Maker-Checker Workflow Buttons */}
                {canManagePayroll && (
                  <button
                    type="button"
                    disabled={submitting || (selectedRun?.status === 'POSTED' || selectedRun?.status === 'DISBURSED')}
                    onClick={handleSaveDraft}
                    className="ql-btn ql-btn-secondary ql-btn-sm"
                  >
                    <RefreshCw size={13} aria-hidden className={submitting ? 'animate-spin' : ''} />
                    {L('Save / Recalculate Draft', 'খসড়া সংরক্ষণ / পুনঃগণনা')}
                  </button>
                )}

                {canApprovePayroll && selectedRun?.status === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleApprove}
                    className="ql-btn ql-btn-secondary ql-btn-sm"
                  >
                    <UserCheck size={13} aria-hidden /> {L('Approve Run', 'অনুমোদন করুন')}
                  </button>
                )}

                {canPostPayroll && (selectedRun?.status === 'APPROVED' || selectedRun?.status === 'DRAFT') && (
                  <button
                    type="button"
                    disabled={submitting || selectedRun?.status !== 'APPROVED' || !composerTotals.isBalanced}
                    title={
                      selectedRun?.status !== 'APPROVED'
                        ? L('Approve the payroll run before posting to the General Ledger.', 'সাধারণ খতিয়ানে পোস্ট করার আগে পে-রোল রান অনুমোদন করুন।')
                        : undefined
                    }
                    onClick={handlePostGL}
                    className="ql-btn ql-btn-accent ql-btn-sm disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Scale size={13} aria-hidden /> {L('Post Balanced GL Journal', 'সুষম খতিয়ান জার্নাল পোস্ট')}
                  </button>
                )}

                {canPostPayroll && selectedRun?.status === 'POSTED' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={openDisburseDialog}
                    className="ql-btn ql-btn-primary ql-btn-sm"
                  >
                    <Send size={13} aria-hidden /> {L('Mark Disbursed', 'বিতরণ সম্পন্ন চিহ্নিত')}
                  </button>
                )}
              </div>
            </div>

            {/* Statutory Key Indicators & 4-Stage Cycle Progress */}
            <StatusStepperRibbon
              steps={payrollRunSteps}
              ariaLabel={L('Payroll run lifecycle', 'পে-রোল রানের ধাপ')}
              className="mt-4 border-b border-ql-border pb-4"
            />

            <div className="grid grid-cols-2 gap-3 pt-4 sm:grid-cols-3 lg:grid-cols-6">
              <div className="ql-card p-3.5">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Gross Payroll', 'মোট বেতন')}</span>
                <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-ink">
                  {fmtMoney(composerTotals.gross)}
                </p>
              </div>
              <div className="ql-card p-3.5">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Overtime (Sec 108)', 'ওভারটাইম (ধারা ১০৮)')}</span>
                <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-warning">
                  {fmtMoney(composerTotals.ot)}
                </p>
              </div>
              <div className="ql-card p-3.5">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Employee PF (10%)', 'কর্মী ভবিষ্য তহবিল (১০%)')}</span>
                <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-info">
                  {fmtMoney(composerTotals.pfEmp)}
                </p>
              </div>
              <div className="ql-card p-3.5">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Employer PF Match', 'নিয়োগকর্তার সমান অনুদান')}</span>
                <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-info">
                  {fmtMoney(composerTotals.pfEmpr)}
                </p>
              </div>
              <div className="ql-card p-3.5">
                <span className="text-[12px] font-medium text-ql-ink-muted">{L('Salary TDS (Sec 86)', 'বেতন টিডিএস (ধারা ৮৬)')}</span>
                <p className="ql-num mt-1 text-[17px] font-semibold tracking-[-0.02em] text-ql-danger">
                  {fmtMoney(composerTotals.tds)}
                </p>
              </div>
              <div className="ql-card border-ql-accent/40 bg-ql-accent-soft/40 p-3.5">
                <span className="text-[12px] font-semibold text-ql-accent">{L('Net Disbursement', 'নিট প্রদেয়')}</span>
                <p className="ql-num mt-1 text-[17px] font-bold tracking-[-0.02em] text-ql-ink">
                  {fmtMoney(composerTotals.net)}
                </p>
              </div>
            </div>

            {selectedRun && (
              <div className="mt-4 space-y-2 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[12.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-ql-ink-muted">
                  <span>
                    {L('Tax Rule Version', 'কর বিধি সংস্করণ')}:{' '}
                    <strong className="font-semibold text-ql-ink">
                      {selectedRun.taxRuleVersion ?? 'bd-ita-2023-fa-2024'}
                    </strong>
                    {' · '}
                    {L('Proration', 'আনুপাতিক হিসাব')}:{' '}
                    <strong className="font-semibold text-ql-ink">
                      {L('Calendar Days', 'পঞ্জিকা দিন')}
                    </strong>
                  </span>
                  <span className="ql-num">
                    {L('Settled', 'পরিশোধিত')}:{' '}
                    <strong className="font-semibold text-ql-ink">
                      {fmtMoney(safeParseBigInt(selectedRun.settledPoisha))}
                    </strong>
                    {' · '}
                    {L('Remaining', 'বাকি')}:{' '}
                    <strong className="font-semibold text-ql-accent">
                      {fmtMoney(
                        selectedRun.remainingPayablePoisha !== undefined
                          ? safeParseBigInt(selectedRun.remainingPayablePoisha)
                          : composerTotals.net,
                      )}
                    </strong>
                  </span>
                </div>
                {selectedRun.disbursements && selectedRun.disbursements.length > 0 && (
                  <div className="border-t border-ql-border pt-2">
                    <p className="mb-1.5 text-[12px] font-semibold text-ql-ink">
                      {L('Channel Settlement Ledger', 'মাধ্যমভিত্তিক বেতন পরিশোধ বিবরণী')}
                    </p>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {selectedRun.disbursements.map((disb) => (
                        <div
                          key={disb.id}
                          className="flex items-center justify-between gap-2 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1.5 text-[12px]"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-ql-ink">
                              {CHANNEL_LABELS[disb.paymentChannel]
                                ? L(CHANNEL_LABELS[disb.paymentChannel].en, CHANNEL_LABELS[disb.paymentChannel].bn)
                                : disb.paymentChannel}
                            </span>{' '}
                            <span className="text-ql-ink-muted">
                              · {disb.bankAccountName ?? disb.bankAccountId.slice(0, 8)} ·{' '}
                              <span className="ql-num">{disb.settlementDate}</span>
                              {disb.evidenceReference ? ` · ${disb.evidenceReference}` : ''}
                            </span>
                          </div>
                          <span className="ql-num shrink-0 font-semibold text-ql-ink">
                            {fmtMoney(safeParseBigInt(disb.amountPoisha))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. High-Density Monthly Payroll Register Table */}
          <div ref={salarySheetNav.containerRef}>
          <DataTableContainer
            header={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-ql-ink">
                  {L('Monthly Salary Register & Adjustments', 'মাসিক বেতন রেজিস্টার ও সমন্বয়')}
                </h2>
                <span className="ql-num text-[12px] text-ql-ink-muted">
                  {composerLines.length} {L('Workers Registered', 'জন কর্মী')} · {STANDARD_HOURS} {L('Monthly Statutory Hours', 'বিধিবদ্ধ ঘণ্টা')} · {L('Arrow Up/Down navigates OT & TDS', 'Arrow Up/Down দিয়ে ওটি ও টিডিএস সম্পাদনা করুন')}
                </span>
              </div>
            }
          >
            <table className="ql-table">
              <caption className="sr-only">
                {L('Monthly Salary Register & Adjustments', 'মাসিক বেতন রেজিস্টার ও সমন্বয়')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Employee', 'কর্মী')}</th>
                  <th scope="col">{L('Class', 'শ্রেণি')}</th>
                  <th scope="col" className="text-right">{L('Basic (BDT)', 'মূল বেতন')}</th>
                  <th scope="col" className="text-right">{L('Allowances', 'ভাতা')}</th>
                  <th scope="col" className="text-right">{L('OT Hours (2x)', 'ওভারটাইম')}</th>
                  <th scope="col" className="text-right">{L('OT Amount', 'ওটি টাকা')}</th>
                  {includeFestivalBonus && <th scope="col" className="text-right">{L('Bonus', 'বোনাস')}</th>}
                  <th scope="col" className="text-right">{L('Gross Pay', 'মোট বেতন')}</th>
                  <th scope="col" className="text-right">{L('PF (10%)', 'পিএফ')}</th>
                  <th scope="col" className="text-right">{L('TDS (Sec 86)', 'টিডিএস')}</th>
                  <th scope="col" className="text-right">{L('Net Pay (BDT)', 'নিট প্রদেয়')}</th>
                  <th scope="col" className="text-center">{L('Channel', 'মাধ্যম')}</th>
                  <th scope="col" className="text-right">{L('Payslip', 'বেতন স্লিপ')}</th>
                </tr>
              </thead>
              <tbody>
                {composerLines.length === 0 ? (
                  <tr>
                    <td colSpan={includeFestivalBonus ? 13 : 12} className="py-10 text-center text-[13px] text-ql-ink-muted">
                      {L('No active employees registered for payroll yet.', 'বেতন হিসাবের জন্য এখনো কোনো সক্রিয় কর্মী নিবন্ধিত হয়নি।')}
                    </td>
                  </tr>
                ) : (
                  composerLines.map((line, empIdx) => {
                    const emp = line.employee;
                    const rowRedacted = isPiiRedacted || Boolean(emp.piiRedacted);
                    const classInfo = WORKER_CLASS_LABELS[emp.workerClassification];
                    const ChannelIcon = CHANNEL_ICONS[emp.paymentChannel];
                    const redactedLabel = L('Redacted', 'গোপনীয়');

                    return (
                      <tr key={emp.id}>
                        <td>
                          <div className="font-semibold text-ql-ink">{emp.nameEn}</div>
                          <div className="ql-num text-[12px] text-ql-ink-muted">
                            {emp.employeeCode}{' '}
                            {rowRedacted ? `· ${redactedLabel}` : emp.etin ? `· TIN: ${emp.etin}` : ''}
                            {line.eligibleDays !== undefined &&
                            line.periodDays !== undefined &&
                            line.eligibleDays < line.periodDays
                              ? ` · ${line.eligibleDays}/${line.periodDays} ${L('days', 'দিন')}`
                              : ''}
                          </div>
                        </td>
                        <td>
                          <span className={`ql-badge ${classInfo.badge}`}>
                            {L(classInfo.en, classInfo.bn)}
                          </span>
                        </td>
                        <td className="ql-num font-medium text-ql-ink">
                          {rowRedacted ? redactedLabel : fmtMoney(line.basic)}
                        </td>
                        <td className="ql-num text-ql-ink-muted">
                          {rowRedacted ? redactedLabel : fmtMoney(line.hra + line.med + line.conv)}
                        </td>

                        {/* Inline Overtime Hours Input */}
                        <td className="text-right">
                          {rowRedacted ? (
                            <span className="ql-num text-[12px] text-ql-ink-muted">{redactedLabel}</span>
                          ) : (
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              aria-label={`${L('Overtime hours for', 'ওভারটাইম ঘণ্টা')} ${emp.nameEn}`}
                              disabled={
                                !canManagePayroll ||
                                (selectedRun !== null && selectedRun.status !== 'DRAFT')
                              }
                              value={poishaToBdtInput(BigInt(line.otHoursScaled))}
                              onChange={(e) => {
                                const scaled = Number(safeBdtToPoisha(e.target.value || '0'));
                                setOtHoursMap((prev) => ({ ...prev, [emp.id]: scaled }));
                              }}
                              data-sheet-row={empIdx}
                              data-sheet-col="ot"
                              onKeyDown={(e) => salarySheetNav.handleCellKeyDown(empIdx, 'ot', e)}
                              className="ql-input ql-num w-20 py-1 px-2 text-right text-[13px]"
                            />
                          )}
                        </td>

                        <td className="ql-num text-ql-warning">
                          {rowRedacted ? redactedLabel : fmtMoney(line.otPoisha)}
                        </td>

                        {includeFestivalBonus && (
                          <td className="ql-num text-ql-brand">
                            {rowRedacted ? redactedLabel : fmtMoney(line.bonusPoisha)}
                          </td>
                        )}

                        <td className="ql-num font-medium text-ql-ink">
                          {rowRedacted ? redactedLabel : fmtMoney(line.grossPoisha)}
                        </td>

                        <td className="ql-num text-ql-info">
                          {rowRedacted ? redactedLabel : fmtMoney(line.pfEmployeePoisha)}
                        </td>

                        {/* Inline TDS Adjustment */}
                        <td className="text-right">
                          {rowRedacted ? (
                            <span className="ql-num text-[12px] text-ql-ink-muted">{redactedLabel}</span>
                          ) : (
                            <input
                              type="number"
                              step="100"
                              min="0"
                              aria-label={`${L('Salary TDS for', 'বেতন টিডিএস')} ${emp.nameEn}`}
                              disabled={
                                !canManagePayroll ||
                                (selectedRun !== null && selectedRun.status !== 'DRAFT')
                              }
                              value={poishaToBdtInput(line.tdsPoisha)}
                              onChange={(e) => {
                                const poisha = safeBdtToPoisha(e.target.value || '0').toString();
                                setTdsAdjMap((prev) => ({ ...prev, [emp.id]: poisha }));
                                setManualTdsOverrides((prev) => ({ ...prev, [emp.id]: true }));
                              }}
                              data-sheet-row={empIdx}
                              data-sheet-col="tds"
                              onKeyDown={(e) => salarySheetNav.handleCellKeyDown(empIdx, 'tds', e)}
                              className="ql-input ql-num w-24 py-1 px-2 text-right text-[13px] text-ql-danger"
                            />
                          )}
                        </td>

                        <td className="ql-num font-bold text-ql-success">
                          {rowRedacted ? redactedLabel : fmtMoney(line.netPoisha)}
                        </td>

                        <td className="text-center">
                          <span
                            className="ql-badge ql-badge-neutral"
                            title={
                              rowRedacted
                                ? redactedLabel
                                : emp.paymentChannel === 'BANK'
                                  ? `${emp.bankName ?? '—'} · ${emp.bankAccountNumber ?? '—'}`
                                  : emp.mfsNumber ?? ''
                            }
                          >
                            <ChannelIcon size={12} aria-hidden />{' '}
                            {CHANNEL_LABELS[emp.paymentChannel]
                              ? L(CHANNEL_LABELS[emp.paymentChannel].en, CHANNEL_LABELS[emp.paymentChannel].bn)
                              : humanizeEnumLabel(emp.paymentChannel, locale)}
                          </span>
                        </td>
                        <td className="text-right">
                          {!rowRedacted ? (
                            <button
                              type="button"
                              onClick={() => openPayslipVoucher(line)}
                              className="ql-btn ql-btn-secondary ql-btn-sm"
                              data-testid={`print-payslip-btn-${emp.employeeCode}`}
                            >
                              <Printer size={13} aria-hidden /> {L('Print Payslip', 'বেতন স্লিপ প্রিন্ট')}
                            </button>
                          ) : (
                            <span className="text-[12px] text-ql-ink-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="border-t-2 border-ql-border bg-ql-surface-muted font-bold text-ql-ink">
                <tr>
                  <td colSpan={2} className="px-3.5 py-3 text-[12.5px]">
                    {L('Register Totals', 'রেজিস্টার মোট')}
                  </td>
                  <td className="ql-num px-3.5 py-3 text-right">{fmtMoney(composerTotals.basic)}</td>
                  <td className="ql-num px-3.5 py-3 text-right">
                    {fmtMoney(
                      isPiiRedacted
                        ? composerTotals.standardSalary > composerTotals.basic
                          ? composerTotals.standardSalary - composerTotals.basic
                          : 0n
                        : composerLines.reduce((acc, l) => acc + l.hra + l.med + l.conv, 0n),
                    )}
                  </td>
                  <td className="ql-num px-3.5 py-3 text-right">
                    {isPiiRedacted
                      ? L('Redacted', 'গোপনীয়')
                      : `${(composerLines.reduce((acc, l) => acc + l.otHoursScaled, 0) / 100).toFixed(1)} ${L('hrs', 'ঘণ্টা')}`}
                  </td>
                  <td className="ql-num px-3.5 py-3 text-right text-ql-warning">{fmtMoney(composerTotals.ot)}</td>
                  {includeFestivalBonus && (
                    <td className="ql-num px-3.5 py-3 text-right text-ql-brand">{fmtMoney(composerTotals.bonus)}</td>
                  )}
                  <td className="ql-num px-3.5 py-3 text-right">{fmtMoney(composerTotals.gross)}</td>
                  <td className="ql-num px-3.5 py-3 text-right text-ql-info">{fmtMoney(composerTotals.pfEmp)}</td>
                  <td className="ql-num px-3.5 py-3 text-right text-ql-danger">{fmtMoney(composerTotals.tds)}</td>
                  <td className="ql-num px-3.5 py-3 text-right text-ql-success">{fmtMoney(composerTotals.net)}</td>
                  <td className="px-3.5 py-3"></td>
                  <td className="px-3.5 py-3"></td>
                </tr>
              </tfoot>
            </table>
          </DataTableContainer>
          </div>
          <div className="ql-card ql-card-pad grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <h3 className="text-[13px] font-semibold text-ql-ink">
                {L('bKash, Nagad & Bank Batches', 'বিকাশ, নগদ ও ব্যাংক ব্যাচ')}
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
                {L(
                  'Staff with bank details are packaged for Bangladesh Bank BEFTN clearing, while mobile-wallet staff export straight into bKash and Nagad bulk disbursement sheets.',
                  'ব্যাংক হিসাবধারী কর্মীদের জন্য বাংলাদেশ ব্যাংক বিইএফটিএন ফাইল এবং মোবাইল ওয়ালেটধারীদের জন্য বিকাশ ও নগদ বাল্ক পে-আউট শিট তৈরি হয়।',
                )}
              </p>
            </div>
            <div>
              <h3 className="text-[13px] font-semibold text-ql-ink">
                {L('Section 86 TDS & Section 264 PF', 'ধারা ৮৬ টিডিএস ও ধারা ২৬৪ পিএফ')}
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
                {L(
                  'Section 86 TDS annualises recurring monthly pay (Basic + allowances) by 12x and adds marginal incremental tax on one-off overtime and festival bonus—never 12x annualising overtime. Withheld TDS posts to Salary TDS Payable (2141 · Challan 1/1141/0010/0112) alongside PF matching.',
                  'ধারা ৮৬ টিডিএস নিয়মিত মাসিক বেতন-ভাতা ১২ গুণ বার্ষিকীকরণ করে এবং এককালীন ওভারটাইম ও উৎসব বোনাসের উপর কেবল প্রান্তিক অতিরিক্ত কর যোগ করে (ওভারটাইম কখনোই ১২ গুণ করা হয় না)। কর্তিত কর টিডিএস প্রদেয় (২১৪১ · চালান ১/১১৪১/০০১০/০১১২)-এ পোস্ট হয়।',
                )}
              </p>
            </div>
            <div>
              <h3 className="text-[13px] font-semibold text-ql-ink">
                {L('WPPF 5% (80 : 10 : 10 Split)', 'ডব্লিউপিপিএফ ৫% (৮০ : ১০ : ১০ বিভাজন)')}
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ql-ink-muted">
                {L(
                  'Under Section 234 of the Bangladesh Labour Act, 5% of pre-tax net profit splits cleanly into 80% Participatory Fund, 10% Employee Welfare, and 10% Govt Foundation.',
                  'বাংলাদেশ শ্রম আইনের ধারা ২৩৪ অনুযায়ী করপূর্ব নিট মুনাফার ৫% স্বয়ংক্রিয়ভাবে ৮০% অংশগ্রহণ, ১০% কল্যাণ ও ১০% সরকারি ফাউন্ডেশনে বিভক্ত হয়।',
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Live GL Journal Waterfall Card */}
            <div className="ql-card ql-card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border pb-3">
                <div className="flex items-center gap-2">
                  <Scale size={16} aria-hidden className="text-ql-ink-muted" />
                  <h3 className="text-[14px] font-semibold text-ql-ink">
                    {L('Balanced General Ledger Preview', 'সুষম সাধারণ খতিয়ান জার্নাল প্রিভিউ')}
                  </h3>
                </div>
                {composerTotals.isBalanced ? (
                  <span className="ql-badge ql-badge-success">
                    <CheckCircle2 size={12} aria-hidden /> {L('Balanced Down to Poisha', 'পয়সা পর্যন্ত সুষম')}
                  </span>
                ) : (
                  <span className="ql-badge ql-badge-danger">
                    <AlertCircle size={12} aria-hidden /> {L('Unbalanced Legs', 'জার্নাল অসামঞ্জস্য')}
                  </span>
                )}
              </div>

              <div className="mt-4 space-y-2 text-[13px]">
                {/* Debits */}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2 text-ql-ink">
                  <span>
                    <strong className="ql-num">DR 5205</strong> {L('Salaries & Wages Expense', 'বেতন ও মজুরি ব্যয়')}
                  </span>
                  <span className="ql-num font-semibold">{fmtMoney(composerTotals.standardSalary)}</span>
                </div>
                {composerTotals.ot > 0n && (
                  <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-warning/25 bg-ql-warning-soft px-3 py-2 text-ql-ink">
                    <span>
                      <strong className="ql-num">DR 5205</strong> {L('Overtime Allowance (Sec 108)', 'ওভারটাইম ভাতা (ধারা ১০৮)')}
                    </span>
                    <span className="ql-num font-semibold">{fmtMoney(composerTotals.ot)}</span>
                  </div>
                )}
                {composerTotals.bonus > 0n && (
                  <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-brand/25 bg-ql-brand-soft px-3 py-2 text-ql-ink">
                    <span>
                      <strong className="ql-num">DR 5205</strong> {L('Festival Bonus Expense', 'উৎসব ভাতা ব্যয়')}
                    </span>
                    <span className="ql-num font-semibold">{fmtMoney(composerTotals.bonus)}</span>
                  </div>
                )}
                {composerTotals.pfEmpr > 0n && (
                  <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-info/25 bg-ql-info-soft px-3 py-2 text-ql-ink">
                    <span>
                      <strong className="ql-num">DR 5205</strong> {L('Employer PF Contribution (Sec 264)', 'নিয়োগকর্তার পিএফ অনুদান (ধারা ২৬৪)')}
                    </span>
                    <span className="ql-num font-semibold">{fmtMoney(composerTotals.pfEmpr)}</span>
                  </div>
                )}

                {/* Credits */}
                <div className="border-t border-ql-border pt-2" />

                {composerTotals.tds > 0n && (
                  <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-danger/25 bg-ql-danger-soft px-3 py-2 text-ql-ink">
                    <span>
                      <strong className="ql-num">CR 2141</strong> {L('Salary TDS Payable (Code 1/1141/0010/0112)', 'বেতন টিডিএস প্রদেয় (কোড ১/১১৪১/০০১০/০১১২)')}
                    </span>
                    <span className="ql-num font-semibold">{fmtMoney(composerTotals.tds)}</span>
                  </div>
                )}
                {(composerTotals.pfEmp + composerTotals.pfEmpr) > 0n && (
                  <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-info/25 bg-ql-info-soft px-3 py-2 text-ql-ink">
                    <span>
                      <strong className="ql-num">CR 2142</strong> {L('Provident Fund Payable (10% + 10%)', 'ভবিষ্য তহবিল প্রদেয় (১০% + ১০%)')}
                    </span>
                    <span className="ql-num font-semibold">{fmtMoney(composerTotals.pfEmp + composerTotals.pfEmpr)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-success/25 bg-ql-success-soft px-3 py-2 text-ql-ink">
                  <span>
                    <strong className="ql-num">CR 2170</strong> {L('Net Salaries Payable', 'নিট বেতন প্রদেয়')}
                  </span>
                  <span className="ql-num font-semibold">{fmtMoney(composerTotals.net)}</span>
                </div>

                {/* Proof Sums */}
                <div className="mt-3 flex items-center justify-between gap-3 border-t-2 border-ql-border pt-2.5 font-bold text-ql-ink">
                  <span>{L('Total Debits == Credits Proof', 'মোট ডেবিট == ক্রেডিট প্রমাণ')}</span>
                  <span className="ql-num">
                    {fmtMoney(composerTotals.totalDebits)} == {fmtMoney(composerTotals.totalCredits)}
                  </span>
                </div>
              </div>
            </div>

            {/* 1-Click Payout Downloads Card */}
            <div className="ql-card ql-card-pad">
              <div className="flex items-center justify-between border-b border-ql-border pb-3">
                <div className="flex items-center gap-2">
                  <Download size={16} aria-hidden className="text-ql-ink-muted" />
                  <h3 className="text-[14px] font-semibold text-ql-ink">
                    {L('1-Click Statutory Payout Exports', '১-ক্লিকে সংবিধিবদ্ধ পে-আউট ফাইল')}
                  </h3>
                </div>
                <span className="ql-num text-[12px] text-ql-ink-muted">
                  {selectedRun ? `${selectedRun.periodCode ?? selectedRun.batchDate}` : L('Draft', 'খসড়া')}
                </span>
              </div>

              <p className="mt-2.5 text-[13px] text-ql-ink-muted">
                {L(
                  'Download ready-to-upload Bangladesh Bank BEFTN clearing files and bKash/Nagad bulk salary disbursement sheets.',
                  'বাংলাদেশ ব্যাংক বিইএফটিএন ক্লিয়ারিং ফাইল এবং বিকাশ/নগদ বাল্ক স্যালারি বিতরণ শিট সরাসরি ডাউনলোড করুন।',
                )}
              </p>

              <div className="mt-4 space-y-3">
                {!canExportBankFiles && (
                  <p className="text-[12px] font-medium text-ql-ink-muted">
                    {L(
                      'Bank clearing and MFS payout exports are restricted to Payroll Operators, Controllers, Admins, and Owners.',
                      'ব্যাংক ক্লিয়ারিং ও এমএফএস পে-আউট ফাইল রপ্তানি শুধুমাত্র পে-রোল অপারেটর, নিয়ন্ত্রক, প্রশাসক ও মালিকদের জন্য অনুমোদিত।',
                    )}
                  </p>
                )}
                {selectedRun?.payoutSnapshotStatus === 'HISTORIC_UNKNOWN' && (
                  <div className="space-y-2 rounded-ql-control border border-ql-warning/40 bg-ql-warning-soft p-3 text-[12.5px] text-ql-ink">
                    <p className="font-semibold">
                      {L(
                        'Historic payout instructions unverified — exports paused',
                        'পূর্বের পে-আউট তথ্য অযাচাইকৃত — ফাইল রপ্তানি স্থগিত',
                      )}
                    </p>
                    <p className="text-[12px] text-ql-ink-muted">
                      {L(
                        'This run was approved prior to immutable payout snapshots. Confirm beneficiary details and record a verification note to unlock export.',
                        'এই রানটি অপরিবর্তনীয় পে-আউট স্ন্যাপশট চালুর আগে অনুমোদিত হয়েছিল। ফাইল রপ্তানি আনলক করতে প্রাপকের তথ্য যাচাই করে নোট দিন।',
                      )}
                    </p>
                    {canApprovePayroll && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={historicAckNote}
                          onChange={(e) => setHistoricAckNote(e.target.value)}
                          placeholder={L('Verification note (min 5 chars)', 'যাচাই নোট (কমপক্ষে ৫ অক্ষর)')}
                          className="ql-input min-h-8 flex-1 py-1 text-[12.5px]"
                        />
                        <button
                          type="button"
                          disabled={submitting || historicAckNote.trim().length < 5}
                          onClick={() => void handleAcknowledgeHistoric()}
                          className="ql-btn ql-btn-primary ql-btn-sm shrink-0"
                        >
                          <ShieldCheck size={13} aria-hidden />
                          {L('Verify & Unlock', 'যাচাই ও আনলক')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {/* BEFTN 128-column */}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                      <FileText size={14} aria-hidden className="text-ql-info" />{' '}
                      {L('Bangladesh Bank BEFTN 128-Column Text File', 'বাংলাদেশ ব্যাংক BEFTN ১২৮-কলাম টেক্সট ফাইল')}
                    </h4>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {L(
                        'Standard fixed-width BEFTN layout ready for corporate internet banking upload.',
                        'কর্পোরেট অনলাইন ব্যাংকিংয়ে সরাসরি আপলোডের জন্য স্ট্যান্ডার্ড BEFTN ফরম্যাট।',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !selectedRun ||
                      !canExportBankFiles ||
                      selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                    }
                    onClick={handleDownloadBeftn128}
                    className="ql-btn ql-btn-primary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Download size={13} aria-hidden /> .txt
                  </button>
                </div>

                {/* BEFTN CSV */}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                      <FileSpreadsheet size={14} aria-hidden className="text-ql-success" />{' '}
                      {L('BEFTN Salary Payout CSV', 'BEFTN বেতন বিতরণ CSV')}
                    </h4>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {L(
                        'Bank routing numbers, employee accounts, net BDT salaries, and batch payment references.',
                        'ব্যাংক রাউটিং কোড, কর্মীর হিসাব নম্বর, নিট বেতন (টাকা) ও ব্যাচ রেফারেন্সসহ।',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !selectedRun ||
                      !canExportBankFiles ||
                      selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                    }
                    onClick={handleDownloadBeftnCsv}
                    className="ql-btn ql-btn-primary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Download size={13} aria-hidden /> .csv
                  </button>
                </div>

                {/* bKash MFS */}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                      <Smartphone size={14} aria-hidden className="text-ql-danger" />{' '}
                      {L('bKash Bulk Payroll Disbursement Sheet', 'বিকাশ বাল্ক বেতন বিতরণ শিট')}
                    </h4>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {L(
                        'Corporate bKash wallet numbers, net salary amounts, and payroll disbursement references.',
                        'কর্পোরেট বিকাশ ওয়ালেট নম্বর, নিট বেতন ও পে-রোল রেফারেন্সসহ।',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !selectedRun ||
                      !canExportBankFiles ||
                      selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                    }
                    onClick={() => handleDownloadMfsCsv('BKASH')}
                    className="ql-btn ql-btn-secondary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Download size={13} aria-hidden /> {L('bKash', 'বিকাশ')}
                  </button>
                </div>

                {/* Nagad MFS */}
                <div className="flex items-center justify-between gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
                  <div>
                    <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                      <Smartphone size={14} aria-hidden className="text-ql-warning" />{' '}
                      {L('Nagad Corporate Disbursement Sheet', 'নগদ কর্পোরেট বিতরণ শিট')}
                    </h4>
                    <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                      {L(
                        'Nagad wallet batch payout sheet for staff receiving salaries on mobile money.',
                        'মোবাইল ওয়ালেটে বেতন গ্রহণকারী কর্মীদের জন্য নগদ ব্যাচ পে-আউট শিট।',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={
                      !selectedRun ||
                      !canExportBankFiles ||
                      selectedRun.payoutSnapshotStatus === 'HISTORIC_UNKNOWN'
                    }
                    onClick={() => handleDownloadMfsCsv('NAGAD')}
                    className="ql-btn ql-btn-secondary ql-btn-sm shrink-0 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Download size={13} aria-hidden /> {L('Nagad', 'নগদ')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 4B. Bangladesh Labour Act 2006 — WPPF (5% Profit Participation: 80:10:10 Split) & Gratuity Panel */}
          <div
            className="ql-card ql-card-pad"
            data-testid="wppf-allocation-panel"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border pb-3">
              <div>
                <h3 className="text-[16px] font-bold text-ql-ink">
                  {L(
                    'Bangladesh Labour Act 2006 — WPPF (5% Profit Participation: 80:10:10 Split) & Gratuity',
                    'বাংলাদেশ শ্রম আইন ২০০৬ — ডব্লিউপিপিএফ (৫% মুনাফা অংশগ্রহণ: ৮০:১০:১০ বিভাজন) ও গ্র্যাচুইটি',
                  )}
                </h3>
                <p className="mt-1 text-[13px] text-ql-ink-muted">
                  {L(
                    'Chapter XV, Section 234: computes the mandatory 5% net profit allocation distributed 80% to Participatory Fund, 10% to Employee Welfare Fund, and 10% to Bangladesh Workers Welfare Foundation Fund.',
                    'অধ্যায় ১৫, ধারা ২৩৪: করপূর্ব নিট মুনাফার ৫% বাধ্যতামূলক বরাদ্দ—৮০% অংশগ্রহণ তহবিল, ১০% কল্যাণ তহবিল এবং ১০% সরকারি শ্রমিক কল্যাণ ফাউন্ডেশন তহবিল।',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openWppfScheduleVoucher}
                  className="ql-btn ql-btn-secondary ql-btn-sm"
                  data-testid="print-wppf-schedule-btn"
                >
                  <Printer size={13} aria-hidden />{' '}
                  {L('Print WPPF 80:10:10 Schedule', 'ডব্লিউপিপিএফ তফসিল প্রিন্ট')}
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Fiscal Year Label', 'অর্থবছর')}
                </span>
                <input
                  type="text"
                  value={wppfFiscalYearLabel}
                  onChange={(e) => setWppfFiscalYearLabel(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Accounting Net Profit Before Tax (BDT)', 'করপূর্ব নিট মুনাফা (টাকা)')}
                </span>
                <input
                  type="number"
                  min="0"
                  step="10000"
                  value={wppfNetProfitBdt}
                  onChange={(e) => setWppfNetProfitBdt(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                  data-testid="wppf-net-profit-input"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                  {L('Gratuity Provision u/s 2(10) (BDT)', 'গ্র্যাচুইটি সঞ্চিতি ধারা ২(১০) (টাকা)')}
                </span>
                <input
                  type="number"
                  min="0"
                  step="5000"
                  value={gratuityProvisionBdt}
                  onChange={(e) => setGratuityProvisionBdt(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                  data-testid="wppf-gratuity-input"
                />
              </label>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3">
                <span className="text-[12px] font-semibold text-ql-ink-muted">
                  {L('Total 5% WPPF Pool', 'মোট ৫% ডব্লিউপিপিএফ তহবিল')}
                </span>
                <p className="ql-num mt-1 text-base font-bold text-ql-ink">
                  {fmtMoney(wppfComputed.totalWppf5Pct)}
                </p>
              </div>
              <div className="rounded-ql-control border border-ql-success/30 bg-ql-success-soft p-3">
                <span className="text-[12px] font-semibold text-ql-success">
                  {L('80% Participatory Fund', '৮০% অংশগ্রহণ তহবিল')}
                </span>
                <p className="ql-num mt-1 text-base font-bold text-ql-ink">
                  {fmtMoney(wppfComputed.participatory80Pct)}
                </p>
              </div>
              <div className="rounded-ql-control border border-ql-info/30 bg-ql-info-soft p-3">
                <span className="text-[12px] font-semibold text-ql-info">
                  {L('10% Employee Welfare Fund', '১০% কর্মী কল্যাণ তহবিল')}
                </span>
                <p className="ql-num mt-1 text-base font-bold text-ql-ink">
                  {fmtMoney(wppfComputed.welfare10Pct)}
                </p>
              </div>
              <div className="rounded-ql-control border border-ql-warning/30 bg-ql-warning-soft p-3">
                <span className="text-[12px] font-semibold text-ql-warning">
                  {L("10% Govt Workers' Welfare Fund", '১০% সরকারি শ্রমিক কল্যাণ তহবিল')}
                </span>
                <p className="ql-num mt-1 text-base font-bold text-ql-ink">
                  {fmtMoney(wppfComputed.govtFoundation10Pct)}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. TAB: EMPLOYEE ROSTER */}
      {activeTab === 'EMPLOYEES' && (
        <DataTableContainer
          header={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold text-ql-ink">
                  {L('Employee Roster & Statutory Classifications', 'কর্মী রেজিস্টার ও সংবিধিবদ্ধ শ্রেণিবিন্যাস')}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-ql-ink-muted">
                  {L(
                    'Permanent, probationary, contractual and apprentice worker profiles with Labour Act 2026 provident fund and salary compensation.',
                    'শ্রম আইন ২০২৬ অনুযায়ী শ্রমিক শ্রেণিবিন্যাস, পিএফ অংশগ্রহণ ও বেতন কাঠামো।',
                  )}
                </p>
              </div>
              {canManagePayroll && (
                <button
                  type="button"
                  onClick={openAddEmployeeModal}
                  className="ql-btn ql-btn-primary ql-btn-sm"
                >
                  <UserPlus size={14} aria-hidden /> {L('Add Employee', 'কর্মী যুক্ত করুন')}
                </button>
              )}
            </div>
          }
        >
          <table className="ql-table">
            <caption className="sr-only">
              {L('Employee Roster & Statutory Classifications', 'কর্মী রেজিস্টার ও সংবিধিবদ্ধ শ্রেণিবিন্যাস')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{L('Code', 'কোড')}</th>
                <th scope="col">{L('Name & Identifiers', 'নাম ও পরিচিতি')}</th>
                <th scope="col">{L('Classification', 'শ্রেণি')}</th>
                <th scope="col" className="text-right">{L('Basic Salary', 'মূল বেতন')}</th>
                <th scope="col" className="text-right">{L('HRA', 'বাড়ি ভাড়া')}</th>
                <th scope="col" className="text-right">{L('Medical', 'চিকিৎসা')}</th>
                <th scope="col" className="text-right">{L('Conveyance', 'যাতায়াত')}</th>
                <th scope="col" className="text-center">{L('PF Enrolled', 'পিএফ')}</th>
                <th scope="col">{L('Payout Channel', 'বিতরণ মাধ্যম')}</th>
                <th scope="col" className="text-center">{L('Status', 'অবস্থা')}</th>
                <th scope="col" className="text-right">{L('Actions', 'পদক্ষেপ')}</th>
              </tr>
            </thead>
            <tbody>
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-[13px] text-ql-ink-muted">
                    {L('No employees found. Add your first worker profile to begin.', 'কোনো কর্মী পাওয়া যায়নি। শুরু করতে প্রথম কর্মী প্রোফাইল যুক্ত করুন।')}
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const rowRedacted = isPiiRedacted || Boolean(emp.piiRedacted);
                  const classInfo = WORKER_CLASS_LABELS[emp.workerClassification];
                  const ChannelIcon = CHANNEL_ICONS[emp.paymentChannel];
                  const redactedLabel = L('Redacted', 'গোপনীয়');

                  return (
                    <tr key={emp.id}>
                      <td className="ql-num font-semibold text-ql-ink">{emp.employeeCode}</td>
                      <td>
                        <div className="font-medium text-ql-ink">{emp.nameEn}</div>
                        <div className="text-[12px] text-ql-ink-muted">
                          {emp.nameBn ? `${emp.nameBn} · ` : ''}
                          <span className="ql-num">
                            {rowRedacted
                              ? redactedLabel
                              : emp.etin
                                ? `TIN: ${emp.etin}`
                                : L('No e-TIN', 'ই-টিআইএন নেই')}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`ql-badge ${classInfo.badge}`}>
                          {L(classInfo.en, classInfo.bn)}
                        </span>
                      </td>
                      <td className="ql-num font-medium text-ql-ink">
                        {rowRedacted ? redactedLabel : emp.basicSalaryBdt ?? redactedLabel}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : emp.hraBdt ?? redactedLabel}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : emp.medicalBdt ?? redactedLabel}
                      </td>
                      <td className="ql-num text-ql-ink-muted">
                        {rowRedacted ? redactedLabel : emp.conveyanceBdt ?? redactedLabel}
                      </td>
                      <td className="text-center">
                        {emp.pfEnrolled ? (
                          <span className="ql-num inline-flex items-center gap-1 text-[12px] font-medium text-ql-info">
                            <CheckCircle2 size={13} aria-hidden /> {(emp.pfRateBps / 100).toFixed(0)}%
                          </span>
                        ) : (
                          <span className="text-[12px] text-ql-ink-subtle">—</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5 text-ql-ink">
                          <ChannelIcon size={13} aria-hidden className="text-ql-ink-muted" />
                          <span className="font-medium">
                            {CHANNEL_LABELS[emp.paymentChannel]
                              ? L(CHANNEL_LABELS[emp.paymentChannel].en, CHANNEL_LABELS[emp.paymentChannel].bn)
                              : humanizeEnumLabel(emp.paymentChannel, locale)}
                          </span>
                        </div>
                        <div className="ql-num text-[12px] text-ql-ink-muted">
                          {rowRedacted
                            ? redactedLabel
                            : emp.paymentChannel === 'BANK'
                              ? `${emp.bankName ?? '—'} · ${emp.bankAccountNumber ?? '—'}`
                              : emp.mfsNumber ?? '—'}
                        </div>
                      </td>
                      <td className="text-center">
                        <span
                          className={`ql-badge ${
                            emp.status === 'ACTIVE' ? 'ql-badge-success' : 'ql-badge-neutral'
                          }`}
                        >
                          {humanizeEnumLabel(emp.status, locale)}
                        </span>
                      </td>
                      <td className="text-right">
                        {canManagePayroll && !rowRedacted ? (
                          <button
                            type="button"
                            onClick={() => openEditEmployeeModal(emp)}
                            className="ql-btn ql-btn-secondary ql-btn-sm"
                          >
                            {L('Edit', 'সম্পাদনা')}
                          </button>
                        ) : (
                          <span className="text-[12px] text-ql-ink-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </DataTableContainer>
      )}

      {/* 6. Employee Modal (Add / Edit) */}
      <Dialog
        open={employeeModalOpen}
        onClose={() => setEmployeeModalOpen(false)}
        size="lg"
        title={editingEmployee ? L('Edit Employee Profile', 'কর্মী তথ্য সম্পাদন') : L('Add New Employee', 'নতুন কর্মী নিবন্ধন')}
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="ql-label">{L('Employee Code', 'কর্মী কোড')} *</span>
              <input
                type="text"
                required
                value={empFormCode}
                onChange={(e) => setEmpFormCode(e.target.value.toUpperCase())}
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Worker Classification', 'শ্রমিক শ্রেণিবিন্যাস')} *</span>
              <select
                value={empFormClass}
                onChange={(e) => setEmpFormClass(e.target.value as WorkerClassification)}
                className="ql-select min-h-9 py-1.5 text-[13px]"
              >
                {Object.entries(WORKER_CLASS_LABELS).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.en} ({val.bn})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="ql-label">{L('Name (English)', 'নাম (ইংরেজি)')} *</span>
              <input
                type="text"
                required
                value={empFormNameEn}
                onChange={(e) => setEmpFormNameEn(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Name (Bengali)', 'নাম (বাংলা)')}</span>
              <input
                type="text"
                value={empFormNameBn}
                onChange={(e) => setEmpFormNameBn(e.target.value)}
                className="ql-input min-h-9 py-1.5 font-ql-bangla text-[13px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="ql-label">{L('National ID (NID)', 'এনআইডি')}</span>
              <input
                type="text"
                value={empFormNid}
                onChange={(e) => setEmpFormNid(e.target.value)}
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('12-Digit e-TIN', '১২ সংখ্যার ই-টিআইএন')}</span>
              <input
                type="text"
                value={empFormTin}
                onChange={(e) => setEmpFormTin(e.target.value)}
                placeholder="123456789012"
                className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Joining Date', 'যোগদানের তারিখ')} *</span>
              <input
                type="date"
                required
                value={empFormJoiningDate}
                onChange={(e) => setEmpFormJoiningDate(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="ql-label">{L('Separation Date', 'অব্যাহতির তারিখ')}</span>
              <input
                type="date"
                min={empFormJoiningDate || undefined}
                value={empFormSeparationDate}
                onChange={(e) => setEmpFormSeparationDate(e.target.value)}
                className="ql-input min-h-9 py-1.5 text-[13px]"
              />
            </label>
          </div>

          {/* Salary Breakdown */}
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
            <h4 className="mb-2.5 text-[13px] font-semibold text-ql-ink">
              {L('Monthly Compensation Structure (BDT)', 'মাসিক বেতন কাঠামো (টাকা)')}
            </h4>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Basic', 'মূল')} *</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormBasic}
                  onChange={(e) => setEmpFormBasic(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('HRA (50% max)', 'বাড়ি ভাড়া')} *</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormHra}
                  onChange={(e) => setEmpFormHra(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Medical', 'চিকিৎসা')} *</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormMedical}
                  onChange={(e) => setEmpFormMedical(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Conveyance', 'যাতায়াত')} *</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={empFormConveyance}
                  onChange={(e) => setEmpFormConveyance(e.target.value)}
                  className="ql-input ql-num min-h-9 py-1.5 text-right text-[13px]"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ql-ink">
                <input
                  type="checkbox"
                  checked={empFormPfEnrolled}
                  onChange={(e) => setEmpFormPfEnrolled(e.target.checked)}
                  className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                />
                <span>{L('Enrolled in Recognised Provident Fund (Sec 264)', 'ভবিষ্য তহবিল অংশগ্রহণ (ধারা ২৬৪)')}</span>
              </label>
              {empFormPfEnrolled && (
                <label className="flex items-center gap-1.5 text-[12px] font-medium text-ql-ink-muted">
                  <span>{L('Rate:', 'হার:')}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={poishaToBdtInput(safeParseBigInt(empFormPfRateBps))}
                    onChange={(e) => setEmpFormPfRateBps(safePercentToBps(e.target.value).toString())}
                    className="ql-input ql-num min-h-8 w-16 px-2 py-1 text-center text-[13px]"
                  />
                  <span>%</span>
                </label>
              )}
            </div>
          </div>

          {/* Payment Routing */}
          <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3.5">
            <h4 className="mb-2.5 text-[13px] font-semibold text-ql-ink">
              {L('Disbursement & Payout Routing', 'পরিশোধ ও ব্যাংকিং মাধ্যম')}
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <label className="block">
                <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Channel', 'মাধ্যম')} *</span>
                <select
                  value={empFormChannel}
                  onChange={(e) => setEmpFormChannel(e.target.value as PaymentChannel)}
                  className="ql-select min-h-9 py-1.5 text-[13px]"
                >
                  <option value="BANK">{L('Bank Account (BEFTN)', 'ব্যাংক হিসাব (BEFTN)')}</option>
                  <option value="BKASH">{L('bKash MFS', 'বিকাশ এমএফএস')}</option>
                  <option value="NAGAD">{L('Nagad MFS', 'নগদ এমএফএস')}</option>
                  <option value="CASH">{L('Cash in Hand', 'নগদ অর্থ')}</option>
                </select>
              </label>

              {empFormChannel === 'BANK' ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Bank Name', 'ব্যাংকের নাম')}</span>
                    <input
                      type="text"
                      value={empFormBankName}
                      onChange={(e) => setEmpFormBankName(e.target.value)}
                      className="ql-input min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('Account Number', 'হিসাব নম্বর')}</span>
                    <input
                      type="text"
                      value={empFormAccountNo}
                      onChange={(e) => setEmpFormAccountNo(e.target.value)}
                      className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">{L('9-Digit Routing No.', 'রাউটিং নম্বর')}</span>
                    <input
                      type="text"
                      value={empFormRoutingNo}
                      onChange={(e) => setEmpFormRoutingNo(e.target.value)}
                      placeholder="060261726"
                      className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                    />
                  </label>
                </>
              ) : (
                <label className="block sm:col-span-3">
                  <span className="mb-1 block text-[12px] font-semibold text-ql-ink-muted">
                    {L('Mobile Wallet Number (MSISDN)', 'মোবাইল ওয়ালেট নম্বর')}
                  </span>
                  <input
                    type="text"
                    value={empFormMfsNo}
                    onChange={(e) => setEmpFormMfsNo(e.target.value)}
                    placeholder="01700000000"
                    className="ql-input ql-num min-h-9 py-1.5 text-[13px]"
                  />
                </label>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-ql-border pt-3">
            <button
              type="button"
              onClick={() => setEmployeeModalOpen(false)}
              className="ql-btn ql-btn-secondary ql-btn-sm"
            >
              {L('Cancel', 'বাতিল')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="ql-btn ql-btn-primary ql-btn-sm"
            >
              {submitting ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Employee', 'কর্মী সংরক্ষণ')}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={disburseDialogOpen}
        onClose={() => setDisburseDialogOpen(false)}
        size="md"
        title={L('Confirm Payroll Disbursement', 'বেতন বিতরণ নিশ্চিত করুন')}
        description={L(
          'Records actual-date payroll settlement against channel-matched Bank, bKash, Nagad, or Cash accounts.',
          'ব্যাংক, বিকাশ, নগদ বা নগদ অর্থ হিসাবের বিপরীতে প্রকৃত তারিখে বেতন পরিশোধ নথিভুক্ত করবে।',
        )}
        footer={(() => {
          const settledSet = new Set((selectedRun?.disbursements ?? []).map((d) => d.paymentChannel));
          const pendingChannels = Array.from(
            new Set(
              (selectedRun?.lines ?? [])
                .filter((line) => {
                  const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 1n;
                  return net > 0n && !settledSet.has(line.paymentChannel);
                })
                .map((line) => line.paymentChannel),
            ),
          );
          const selectedChannels = pendingChannels.filter((ch) => channelSelectedMap[ch] !== false);
          const remainingNet = selectedRun?.remainingPayablePoisha
            ? safeParseBigInt(selectedRun.remainingPayablePoisha)
            : selectedRun
              ? safeParseBigInt(selectedRun.netPayablePoisha)
              : composerTotals.net;
          const noChannelPicked = remainingNet > 0n && pendingChannels.length > 0 && selectedChannels.length === 0;
          const missingAccount =
            remainingNet > 0n &&
            (pendingChannels.length > 0
              ? selectedChannels.some(
                  (ch) => !activeBankAccounts.some((acc) => acc.id === (channelFundingMap[ch] || '')),
                )
              : !selectedBankAccountId);
          const badDate =
            pendingChannels.length > 0
              ? selectedChannels.some((ch) => {
                  const d = channelDatesMap[ch] || disburseSettlementDate;
                  return !d || (selectedRun?.batchDate ? d < selectedRun.batchDate : false);
                })
              : !disburseSettlementDate ||
                Boolean(selectedRun?.batchDate && disburseSettlementDate < selectedRun.batchDate);
          return (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisburseDialogOpen(false)}
                disabled={submitting}
                className="ql-btn ql-btn-secondary ql-btn-sm"
              >
                {L('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                onClick={() => void handleDisburse()}
                disabled={submitting || badDate || missingAccount || noChannelPicked}
                className="ql-btn ql-btn-primary ql-btn-sm disabled:cursor-not-allowed disabled:opacity-45"
                data-testid="confirm-disburse-btn"
              >
                <Send size={13} aria-hidden />
                {submitting
                  ? L('Disbursing…', 'বিতরণ হচ্ছে…')
                  : pendingChannels.length > 0 && selectedChannels.length < pendingChannels.length
                    ? L('Record Partial Settlement', 'আংশিক পরিশোধ নথিভুক্ত করুন')
                    : L('Confirm & Mark Disbursed', 'বিতরণ নিশ্চিত করুন')}
              </button>
            </div>
          );
        })()}
      >
        {(() => {
          const settledList = selectedRun?.disbursements ?? [];
          const settledSet = new Set(settledList.map((d) => d.paymentChannel));
          const channelBuckets = new Map<PaymentChannel, bigint>();
          for (const line of selectedRun?.lines ?? []) {
            const net = line.netPayPoisha !== undefined ? safeParseBigInt(line.netPayPoisha) : 0n;
            const visible = line.netPayPoisha === undefined || net > 0n;
            if (visible && !settledSet.has(line.paymentChannel)) {
              channelBuckets.set(
                line.paymentChannel,
                (channelBuckets.get(line.paymentChannel) ?? 0n) + net,
              );
            }
          }
          const pendingChannels = Array.from(channelBuckets.entries());
          const remainingNet = selectedRun?.remainingPayablePoisha
            ? safeParseBigInt(selectedRun.remainingPayablePoisha)
            : selectedRun
              ? safeParseBigInt(selectedRun.netPayablePoisha)
              : composerTotals.net;

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[13px]">
                <div>
                  <span className="block text-[12px] font-medium text-ql-ink-muted">
                    {L('Payroll Period', 'হিসাবকাল')}
                  </span>
                  <span className="ql-num font-semibold text-ql-ink">
                    {selectedRun?.periodCode ?? selectedRun?.batchDate ?? '—'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="block text-[12px] font-medium text-ql-ink-muted">
                    {L('Remaining Net Payable', 'বাকি নিট প্রদেয়')}
                  </span>
                  <span className="ql-num font-bold text-ql-accent">
                    {fmtMoney(remainingNet)}
                  </span>
                </div>
              </div>

              {pendingChannels.length === 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Actual Settlement Date', 'প্রকৃত পরিশোধের তারিখ')} *
                    </span>
                    <input
                      type="date"
                      required
                      min={selectedRun?.batchDate}
                      value={disburseSettlementDate}
                      onChange={(e) => setDisburseSettlementDate(e.target.value)}
                      className="ql-input min-h-9 w-full py-1.5 text-[13px]"
                      data-testid="disburse-settlement-date-input"
                    />
                    {selectedRun?.batchDate &&
                      disburseSettlementDate &&
                      disburseSettlementDate < selectedRun.batchDate && (
                        <span className="mt-1 block text-[12px] text-ql-danger">
                          {L(
                            `Settlement date cannot precede payroll accrual date (${selectedRun.batchDate}).`,
                            `পরিশোধের তারিখ বকেয়া হিসাবের তারিখ (${selectedRun.batchDate})-এর আগে হতে পারবে না।`,
                          )}
                        </span>
                      )}
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Bank / Wallet Reference', 'ব্যাংক / ওয়ালেট রেফারেন্স')}
                    </span>
                    <input
                      type="text"
                      value={disburseEvidenceRef}
                      onChange={(e) => setDisburseEvidenceRef(e.target.value)}
                      placeholder={L('e.g. BEFTN-BATCH-001', 'যেমন: BEFTN-BATCH-001')}
                      className="ql-input ql-num min-h-9 w-full py-1.5 text-[13px]"
                    />
                  </label>
                </div>
              )}

              {settledList.length > 0 && (
                <div className="rounded-ql-control border border-ql-border bg-ql-surface-muted p-3 text-[12.5px]">
                  <p className="mb-1.5 font-semibold text-ql-ink">
                    {L('Previously Settled Channels', 'পূর্বে পরিশোধিত মাধ্যমসমূহ')}
                  </p>
                  <div className="space-y-1">
                    {settledList.map((item) => (
                      <div key={item.id} className="flex items-center justify-between text-ql-ink-muted">
                        <span>
                          {CHANNEL_LABELS[item.paymentChannel]
                            ? L(CHANNEL_LABELS[item.paymentChannel].en, CHANNEL_LABELS[item.paymentChannel].bn)
                            : item.paymentChannel}{' '}
                          · {item.settlementDate}
                        </span>
                        <span className="ql-num font-medium text-ql-ink">
                          {fmtMoney(safeParseBigInt(item.amountPoisha))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {remainingNet > 0n && pendingChannels.length > 0 ? (
                <div className="space-y-3">
                  {pendingChannels.map(([channel, channelAmount], idx) => {
                    const compatibleAccounts = activeBankAccounts.filter((acc) =>
                      accountMatchesChannel(acc, channel),
                    );
                    const isIncluded = channelSelectedMap[channel] !== false;
                    const chosenId = channelFundingMap[channel] ?? '';
                    const channelDate = channelDatesMap[channel] ?? disburseSettlementDate;
                    const channelRef = channelRefsMap[channel] ?? '';
                    const channelLabel = L(CHANNEL_LABELS[channel].en, CHANNEL_LABELS[channel].bn);
                    const dateBeforeAccrual = Boolean(
                      selectedRun?.batchDate && channelDate && channelDate < selectedRun.batchDate,
                    );
                    return (
                      <div
                        key={channel}
                        className="space-y-2.5 rounded-ql-control border border-ql-border bg-ql-surface p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12.5px]">
                          <label className="flex cursor-pointer items-center gap-2 font-semibold text-ql-ink">
                            <input
                              type="checkbox"
                              checked={isIncluded}
                              onChange={(e) =>
                                setChannelSelectedMap((prev) => ({
                                  ...prev,
                                  [channel]: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand focus-visible:ring-2 focus-visible:ring-ql-focus"
                            />
                            <span>
                              {channelLabel} {L('Settlement', 'পরিশোধ')}
                            </span>
                          </label>
                          {channelAmount > 0n && (
                            <span className="ql-num font-semibold text-ql-ink">
                              {fmtMoney(channelAmount)}
                            </span>
                          )}
                        </div>
                        {isIncluded && (
                          <div className="space-y-2.5 pt-0.5">
                            {compatibleAccounts.length > 0 ? (
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Funding Account', 'পরিশোধ হিসাব')} *
                                </span>
                                <select
                                  value={chosenId}
                                  onChange={(e) =>
                                    setChannelFundingMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  className="ql-select min-h-9 w-full py-1.5 text-[13px]"
                                  data-testid={
                                    idx === 0
                                      ? 'disburse-bank-account-select'
                                      : `disburse-bank-account-select-${channel.toLowerCase()}`
                                  }
                                >
                                  {compatibleAccounts.map((acc) => (
                                    <option key={acc.id} value={acc.id}>
                                      {acc.name} ({acc.glAccountCode})
                                      {acc.maskedNumber ? ` · ${acc.maskedNumber}` : ''}
                                      {acc.isPrincipal ? ` · ${L('Principal', 'প্রধান')}` : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <div className="rounded-ql-control border border-ql-danger/35 bg-ql-danger-soft px-3 py-2 text-[12.5px] text-ql-ink">
                                {L(
                                  `No active ${channelLabel} funding account is configured. Add one under Banking & MFS before settling this channel.`,
                                  `এই মাধ্যমের (${channelLabel}) জন্য কোনো সক্রিয় হিসাব নির্ধারিত নেই। পরিশোধের আগে ব্যাংকিং ও এমএফএস সেটআপে একটি হিসাব যোগ করুন।`,
                                )}
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Settlement Date', 'পরিশোধের তারিখ')} *
                                </span>
                                <input
                                  type="date"
                                  required
                                  min={selectedRun?.batchDate}
                                  value={channelDate}
                                  onChange={(e) =>
                                    setChannelDatesMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  className="ql-input min-h-9 w-full py-1.5 text-[13px]"
                                  data-testid={
                                    idx === 0
                                      ? 'disburse-settlement-date-input'
                                      : `disburse-settlement-date-input-${channel.toLowerCase()}`
                                  }
                                />
                                {dateBeforeAccrual && (
                                  <span className="mt-1 block text-[12px] text-ql-danger">
                                    {L(
                                      `Cannot precede accrual date (${selectedRun?.batchDate}).`,
                                      `বকেয়া তারিখ (${selectedRun?.batchDate})-এর আগে হতে পারবে না।`,
                                    )}
                                  </span>
                                )}
                              </label>
                              <label className="block">
                                <span className="mb-1 block text-[12px] font-medium text-ql-ink-muted">
                                  {L('Payment Reference', 'পরিশোধ রেফারেন্স')}
                                </span>
                                <input
                                  type="text"
                                  value={channelRef}
                                  onChange={(e) =>
                                    setChannelRefsMap((prev) => ({
                                      ...prev,
                                      [channel]: e.target.value,
                                    }))
                                  }
                                  placeholder={L('e.g. BEFTN-BATCH-001', 'যেমন: BEFTN-BATCH-001')}
                                  className="ql-input ql-num min-h-9 w-full py-1.5 text-[13px]"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : remainingNet > 0n ? (
                activeBankAccounts.length > 0 ? (
                  <label className="block">
                    <span className="mb-1.5 block text-[12px] font-semibold text-ql-ink-muted">
                      {L('Funding Bank / MFS Account', 'পরিশোধ ব্যাংক / এমএফএস হিসাব')}
                    </span>
                    <select
                      value={selectedBankAccountId}
                      onChange={(e) => setSelectedBankAccountId(e.target.value)}
                      className="ql-select min-h-9 w-full py-1.5 text-[13px]"
                      data-testid="disburse-bank-account-select"
                    >
                      {activeBankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.glAccountCode})
                          {acc.maskedNumber ? ` · ${acc.maskedNumber}` : ''}
                          {acc.isPrincipal ? ` · ${L('Principal', 'প্রধান')}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="rounded-ql-control border border-ql-danger/35 bg-ql-danger-soft px-3 py-2 text-[12.5px] text-ql-ink">
                    {L(
                      'No active Bank, MFS wallet, or Cash account is configured. Add one in Company Setup before recording payroll disbursement.',
                      'কোনো সক্রিয় ব্যাংক, এমএফএস ওয়ালেট বা নগদ হিসাব নেই। বেতন পরিশোধ নথিভুক্ত করার আগে কোম্পানি সেটআপে হিসাব যুক্ত করুন।',
                    )}
                  </div>
                )
              ) : null}
            </div>
          );
        })()}
      </Dialog>

      <InstitutionalVoucherModal
        open={activeVoucher !== null}
        onClose={() => setActiveVoucher(null)}
        locale={locale}
        voucher={activeVoucher}
      />
    </div>
  );
}
