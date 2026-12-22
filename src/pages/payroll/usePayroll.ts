import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Building2, Smartphone, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { type InstitutionalVoucherData } from '../../components/print/InstitutionalVoucherModal';
import { type DocumentStatusStep } from '../../components/ui/ConnectedDocumentHeader';
import { useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel, poishaToWords } from '../../components/ui/WorkstationVisuals';
import { bdtToPoisha, formatPoisha, safeParseBigInt } from '../../core/money';
import {
  payrollApi,
  type PaymentChannel,
  type PayrollEmployee,
  type PayrollRun,
  type WorkerClassification,
} from '../../payroll/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { reportsApi, type ProfitAndLossReport, type ReportQuery } from '../../reports/api';
import { setupApi, type BankAccount, type FiscalPeriod } from '../../setup/api';
import { apiErrorMessage } from '../setup/setupUi';

export const SRO_REFERENCE = 'SRO 53-Law/2026 · Bangladesh Labour (Amendment) Act 2026';
export const STANDARD_HOURS = 208; // Monthly statutory divisor hours under Section 108

export const WORKER_CLASS_LABELS: Record<WorkerClassification, { en: string; bn: string; badge: string }> = {
  PERMANENT: { en: 'Permanent', bn: 'স্থায়ী', badge: 'ql-badge-success' },
  PROBATIONARY: { en: 'Probationary', bn: 'প্রেষণকালীন', badge: 'ql-badge-warning' },
  CONTRACTUAL: { en: 'Contractual', bn: 'চুক্তিভিত্তিক', badge: 'ql-badge-neutral' },
  PIECE_RATE: { en: 'Piece Rate', bn: 'পিস রেট', badge: 'ql-badge-info' },
  APPRENTICE: { en: 'Apprentice', bn: 'শিক্ষানবিশ', badge: 'ql-badge-brand' },
};

export const CHANNEL_ICONS: Record<PaymentChannel, typeof Banknote> = {
  BANK: Building2,
  BKASH: Smartphone,
  NAGAD: Smartphone,
  CASH: Wallet,
};

export const CHANNEL_LABELS: Record<PaymentChannel, { en: string; bn: string }> = {
  BANK: { en: 'Bank (BEFTN)', bn: 'ব্যাংক (BEFTN)' },
  BKASH: { en: 'bKash', bn: 'বিকাশ' },
  NAGAD: { en: 'Nagad', bn: 'নগদ' },
  CASH: { en: 'Cash', bn: 'নগদ অর্থ' },
};

export function safeBdtToPoisha(value: string | number | bigint, fallback = 0n): bigint {
  try {
    const parsed = bdtToPoisha(value);
    return parsed >= 0n ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function poishaToBdtInput(poisha: bigint): string {
  const abs = poisha < 0n ? -poisha : poisha;
  const taka = abs / 100n;
  const rem = abs % 100n;
  const body = rem === 0n ? taka.toString() : `${taka}.${rem.toString().padStart(2, '0')}`;
  return poisha < 0n ? `-${body}` : body;
}

export function safePercentToBps(value: string): number {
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

export function accountMatchesChannel(acc: BankAccount, channel: PaymentChannel): boolean {
  if (acc.status !== 'ACTIVE') return false;
  const provider = (acc.provider ?? '').trim().toUpperCase();
  if (channel === 'BANK') return acc.kind === 'BANK';
  if (channel === 'CASH') return acc.kind === 'CASH';
  return acc.kind === 'MFS' && (!provider || provider === channel);
}

export function usePayroll() {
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

  const { pathname, state } = useLocation();
  const initialPeriod = (state as { periodId?: string } | null)?.periodId ?? '';
  const { id: runId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activeTab = pathname === '/app/payroll/employees' ? 'EMPLOYEES' : 'RUNS';
  const showComposer = pathname === '/app/payroll/new' || Boolean(runId);
  const setActiveTab = (next: 'RUNS' | 'EMPLOYEES') => {
    navigate(next === 'RUNS' ? '/app/payroll/runs' : '/app/payroll/employees');
  };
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
  const [selectedPeriodId, setSelectedPeriodId] = useState(initialPeriod);
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [includeFestivalBonus, setIncludeFestivalBonus] = useState(false);
  const [otHoursMap, setOtHoursMap] = useState<Record<string, number>>({}); // employeeId -> scaled hundredths (150 = 1.50)
  const [tdsAdjMap, setTdsAdjMap] = useState<Record<string, string>>({}); // employeeId -> poisha string
  const [manualTdsOverrides, setManualTdsOverrides] = useState<Record<string, boolean>>({});
  const [activeVoucher, setActiveVoucher] = useState<InstitutionalVoucherData | null>(null);

  // WPPF (Section 234 of Bangladesh Labour Act 2006: 5% Profit Participation — 80:10:10 Split) & Gratuity state
  const [wppfFiscalYearLabel, setWppfFiscalYearLabel] = useState('');
  const [manualWppfProfitBdt, setWppfNetProfitBdt] = useState<string | null>(null);
  const [wppfReportScope, setWppfReportScope] = useState<ReportQuery>();
  const wppfProfit = useQuery({
    queryKey: ['reports', companyId, 'payroll-provisions', wppfReportScope],
    queryFn:
      companyId && showComposer && canViewReports && wppfReportScope
        ? () => reportsApi.run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', wppfReportScope)
        : skipToken,
  });
  const reportedWppfProfit = wppfProfit.data?.report.totals.profitBeforeTaxPoisha;
  const reportedWppfPoisha = BigInt(reportedWppfProfit ?? '0');
  const wppfNetProfitBdt =
    manualWppfProfitBdt ?? (reportedWppfProfit === undefined
      ? ''
      : poishaToBdtInput(reportedWppfPoisha > 0n ? reportedWppfPoisha : 0n));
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

  const loadSequence = useRef(0);
  const loadData = useCallback(async () => {
    if (!companyId) return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(null);
    try {
      const { periodRes, empRes, runRes, bankRes, fyRes } = await queryClient.fetchQuery({
        queryKey: ['payroll', companyId, canViewPayrollPii, 'references'],
        staleTime: 0,
        queryFn: async () => {
          const [periodRes, empRes, runRes, bankRes, fyRes] = await Promise.all([
            setupApi.periods(companyId),
            payrollApi.listEmployees(companyId),
            payrollApi.listRuns(companyId),
            setupApi.bankAccounts(companyId),
            setupApi.fiscalYears(companyId),
          ]);
          return { periodRes, empRes, runRes, bankRes, fyRes };
        },
      });

      if (loadSequence.current !== sequence) return;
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
        periodRes.periods.find((p) => p.status === 'OPEN') ?? periodRes.periods[periodRes.periods.length - 1];
      if (openPeriod) {
        setSelectedPeriodId((prev) => prev || openPeriod.id);
        const requested = periodRes.periods.find(({ id }) => id === initialPeriod);
        if (requested) setBatchDate(requested.endDate);
      }

      const activeFy = fyRes.fiscalYears.find((fy) => fy.status === 'OPEN') ?? fyRes.fiscalYears[0] ?? null;
      if (activeFy) {
        setWppfFiscalYearLabel((prev) => prev || activeFy.label);
      } else if (openPeriod) {
        setWppfFiscalYearLabel((prev) => prev || openPeriod.code.slice(0, 4));
      }

      setWppfReportScope(
        activeFy ? { from: activeFy.startDate, to: activeFy.endDate } : openPeriod ? { periodId: openPeriod.id } : undefined,
      );

      if (runId) {
        const detailed = await payrollApi.getRun(companyId, runId);
        if (loadSequence.current !== sequence) return;
        setSelectedRun(detailed.run);
        setSelectedPeriodId(detailed.run.periodId);
        setBatchDate(detailed.run.batchDate);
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
      if (loadSequence.current !== sequence) return;
      const msg = apiErrorMessage(err, locale);
      setLoadError(msg);
      publishToast({
        tone: 'error',
        title: L('Failed to load payroll data', 'পে-রোল ডেটা লোড করতে ব্যর্থ'),
        message: msg,
      });
    } finally {
      if (loadSequence.current === sequence) setLoading(false);
    }
  }, [
    companyId,
    canViewPayrollPii,
    publishToast,
    L,
    locale,
    queryClient,
    runId,
    initialPeriod,
  ]);

  useEffect(() => {
    void loadData();
    return () => {
      loadSequence.current += 1;
    };
  }, [loadData]);

  // When period changes, find if there's an existing run for it
  const handlePeriodChange = useCallback(
    async (pId: string) => {
      setSelectedPeriodId(pId);
      const targetPeriod = periods.find((p) => p.id === pId);
      if (targetPeriod) setBatchDate(targetPeriod.endDate);

      const existing = runs.find((r) => r.periodId === pId);
      if (existing) {
        navigate(`/app/payroll/runs/${encodeURIComponent(existing.id)}`);
        return;
      }
      if (runId) {
        navigate('/app/payroll/new', { state: { periodId: pId } });
        return;
      }
      setSelectedRun(null);
      setOtHoursMap({});
      setTdsAdjMap({});
      setManualTdsOverrides({});
    },
    [periods, runs, runId, navigate],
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
    const existing = runs.find((run) => run.periodId === selectedPeriodId);
    if (existing && !runId) {
      navigate(`/app/payroll/runs/${encodeURIComponent(existing.id)}`);
      return;
    }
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
        ...(manualTdsOverrides[empId] && tdsAdjMap[empId] !== undefined ? { tdsPoisha: tdsAdjMap[empId] } : {}),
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
      if (runId !== res.run.id) {
        navigate(`/app/payroll/runs/${encodeURIComponent(res.run.id)}`, { replace: true });
      } else {
        void loadData();
      }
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
        title:
          res.run.status === 'DISBURSED'
            ? L('Marked as Disbursed', 'বিতরণ সম্পন্ন হিসেবে চিহ্নিত')
            : L('Partial Disbursement Recorded', 'আংশিক বেতন পরিশোধ নথিভুক্ত'),
        message:
          res.run.status === 'DISBURSED'
            ? L(
                'All channel settlements completed and cleared 2170 Payable.',
                'সকল মাধ্যমের বেতন পরিশোধ সম্পন্ন ও প্রদেয় ২১৭০ সমন্বয় হয়েছে।',
              )
            : L(
                'Remaining unsettled payout channels remain open in Net Salaries Payable.',
                'বাকি মাধ্যমগুলোর নিট প্রদেয় হিসাব এখনো পরিশোধের অপেক্ষায়।',
              ),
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
        message: L(
          'Payout file exports are now unlocked for this run.',
          'এই রানের পে-আউট ফাইল রপ্তানি এখন আনলক হয়েছে।',
        ),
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
      selectedRun?.periodCode ?? periods.find((p) => p.id === selectedPeriodId)?.code ?? batchDate.slice(0, 7);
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
          : (emp.mfsNumber ?? 'Cash'),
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
                description: 'Gratuity Provision u/s 2(10) Bangladesh Labour Act 2006 (গ্র্যাচুইটি সঞ্চিতি)',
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

  const activeBankAccounts = useMemo(() => bankAccounts.filter((b) => b.status === 'ACTIVE'), [bankAccounts]);

  const payrollRunSteps = useMemo<DocumentStatusStep[]>(() => {
    const status = selectedRun?.status;
    const stageIdx = status === 'DISBURSED' ? 3 : status === 'POSTED' ? 2 : status === 'APPROVED' ? 1 : 0;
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

  return {
    L,
    activeBankAccounts,
    activeTab,
    activeVoucher,
    batchDate,
    canApprovePayroll,
    canExportBankFiles,
    canManagePayroll,
    canPostPayroll,
    channelDatesMap,
    channelFundingMap,
    channelRefsMap,
    channelSelectedMap,
    composerLines,
    composerTotals,
    disburseDialogOpen,
    disburseEvidenceRef,
    disburseSettlementDate,
    editingEmployee,
    empFormAccountNo,
    empFormBankName,
    empFormBasic,
    empFormChannel,
    empFormClass,
    empFormCode,
    empFormConveyance,
    empFormHra,
    empFormJoiningDate,
    empFormMedical,
    empFormMfsNo,
    empFormNameBn,
    empFormNameEn,
    empFormNid,
    empFormPfEnrolled,
    empFormPfRateBps,
    empFormRoutingNo,
    empFormSeparationDate,
    empFormTin,
    employeeModalOpen,
    employees,
    fmtMoney,
    gratuityProvisionBdt,
    handleAcknowledgeHistoric,
    handleApprove,
    handleDisburse,
    handleDownloadBeftn128,
    handleDownloadBeftnCsv,
    handleDownloadMfsCsv,
    handlePeriodChange,
    handlePostGL,
    handleSaveDraft,
    handleSaveEmployee,
    historicAckNote,
    includeFestivalBonus,
    isPiiRedacted,
    loadData,
    loadError,
    loading,
    locale,
    openAddEmployeeModal,
    openDisburseDialog,
    openEditEmployeeModal,
    openPayslipVoucher,
    openWppfScheduleVoucher,
    payrollRunSteps,
    periodOptions,
    runs,
    salarySheetNav,
    selectedBankAccountId,
    selectedPeriodId,
    selectedRun,
    setActiveTab,
    showComposer,
    setActiveVoucher,
    setBatchDate,
    setChannelDatesMap,
    setChannelFundingMap,
    setChannelRefsMap,
    setChannelSelectedMap,
    setDisburseDialogOpen,
    setDisburseEvidenceRef,
    setDisburseSettlementDate,
    setEmpFormAccountNo,
    setEmpFormBankName,
    setEmpFormBasic,
    setEmpFormChannel,
    setEmpFormClass,
    setEmpFormCode,
    setEmpFormConveyance,
    setEmpFormHra,
    setEmpFormJoiningDate,
    setEmpFormMedical,
    setEmpFormMfsNo,
    setEmpFormNameBn,
    setEmpFormNameEn,
    setEmpFormNid,
    setEmpFormPfEnrolled,
    setEmpFormPfRateBps,
    setEmpFormRoutingNo,
    setEmpFormSeparationDate,
    setEmpFormTin,
    setEmployeeModalOpen,
    setGratuityProvisionBdt,
    setHistoricAckNote,
    setIncludeFestivalBonus,
    setManualTdsOverrides,
    setOtHoursMap,
    setSelectedBankAccountId,
    setTdsAdjMap,
    setWppfFiscalYearLabel,
    setWppfNetProfitBdt,
    submitting,
    wppfComputed,
    wppfFiscalYearLabel,
    wppfNetProfitBdt,
    wppfProfit,
  };
}
