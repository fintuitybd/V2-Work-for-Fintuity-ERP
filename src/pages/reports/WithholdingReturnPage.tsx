import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Download,
  FileSpreadsheet,
  Filter,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { ApiError } from '../../auth/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { localized } from '../../core/i18n';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel, formatPoishaBdt, toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { reportsApi, type WithholdingAnomaly, type WithholdingReturn, type WithholdingSchedule } from '../../reports/api';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';

export interface WithholdingReturnPageProps {
  initialReturn?: WithholdingReturn | null;
}

export function WithholdingReturnPage({ initialReturn = null }: WithholdingReturnPageProps) {
  const auth = useAuth();
  const { locale } = usePreferences();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);

  const [taxYear, setTaxYear] = useState('2026-2027');
  const [taxPeriod, setTaxPeriod] = useState(new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [returnData, setReturnData] = useState<WithholdingReturn | null>(initialReturn);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'ALL' | WithholdingSchedule>('ALL');
  const [selectedAnomaly, setSelectedAnomaly] = useState<WithholdingAnomaly | 'ALL'>('ALL');

  const canExport = auth.hasCompanyPermission('EXPORT_DATA');
  const canVerify = auth.hasCompanyPermission('VIEW_REPORTS');

  const loadReturn = useCallback(async () => {
    if (!companyId || !taxPeriod) return;
    setLoading(true);
    setError(null);
    try {
      const response = await reportsApi.getSection177(companyId, { period: taxPeriod });
      setReturnData(response.return);
    } catch (caught) {
      setReturnData(null);
      if (!(caught instanceof ApiError && caught.code === 'WITHHOLDING_RETURN_NOT_FOUND')) {
        setError(apiErrorMessage(caught, locale));
      }
    } finally {
      setLoading(false);
    }
  }, [companyId, locale, taxPeriod]);

  useEffect(() => {
    void loadReturn();
  }, [loadReturn]);

  const handleGenerate = async () => {
    if (!companyId || !taxPeriod) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const response = await reportsApi.generateSection177(companyId, { taxYear, taxPeriod });
      setReturnData(response.return);
      setNotice(L('Section 177 Withholding Tax Return generated successfully.', 'সেকশন ১৭৭ উইথহোল্ডিং ট্যাক্স রিটার্ন সফলভাবে তৈরি হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setGenerating(false);
    }
  };

  const handleVerify = async () => {
    if (!companyId || !returnData) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await reportsApi.verifySection177(companyId, returnData.id);
      setReturnData(response.return);
      setNotice(L('Return verified and ready for filing.', 'রিটার্ন যাচাই করা হয়েছে এবং দাখিলের জন্য প্রস্তুত।'));
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async () => {
    if (!companyId || !returnData) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await reportsApi.submitSection177(companyId, returnData.id);
      setReturnData(response.return);
      setNotice(L('Return marked as submitted.', 'রিটার্ন দাখিলকৃত হিসাবে সংরক্ষিত হয়েছে।'));
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = () => {
    if (!companyId || !returnData) return;
    const url = reportsApi.exportSection177Url(companyId, returnData.id);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const filteredLines = useMemo(() => {
    if (!returnData) return [];
    let list = returnData.lines ?? [];
    if (activeTab !== 'ALL') {
      list = list.filter((line) => line.schedule === activeTab);
    }
    if (selectedAnomaly !== 'ALL') {
      list = list.filter((line) => (Array.isArray(line.anomalies) ? line.anomalies : []).includes(selectedAnomaly));
    }
    return list;
  }, [returnData, activeTab, selectedAnomaly]);

  const anomalyCounts = useMemo(() => {
    if (!returnData) return { missingTin: 0, undeposited: 0, late: 0 };
    let missingTin = 0;
    let undeposited = 0;
    let late = 0;
    for (const l of returnData.lines ?? []) {
      const flags = Array.isArray(l.anomalies) ? l.anomalies : [];
      if (flags.includes('MISSING_ETIN')) missingTin += 1;
      if (flags.includes('UNDEPOSITED_TDS')) undeposited += 1;
      if (flags.includes('LATE_CHALLAN_DEPOSIT')) late += 1;
    }
    return { missingTin, undeposited, late };
  }, [returnData]);

  const formatMoneyCell = (bdt: string | null | undefined, poisha: string | null | undefined): string => {
    if (poisha != null && String(poisha).trim() !== '') {
      return formatPoishaBdt(toBigIntSafe(poisha), locale);
    }
    if (bdt != null && String(bdt).trim() !== '') {
      return `৳ ${bdt}`;
    }
    return '—';
  };

  const formatRate = (rateBps: number | null | undefined): string => {
    const numeric = Number(rateBps);
    return Number.isFinite(numeric) ? `${(numeric / 100).toFixed(2)}%` : '0.00%';
  };

  const scheduleShortLabel = (schedule: WithholdingSchedule | string | undefined): string => {
    switch (schedule) {
      case 'SCHEDULE_A':
        return L('Schedule A', 'তফসিল ক');
      case 'SCHEDULE_B':
        return L('Schedule B', 'তফসিল খ');
      case 'SCHEDULE_C':
        return L('Schedule C', 'তফসিল গ');
      case 'SCHEDULE_D':
        return L('Schedule D', 'তফসিল ঘ');
      default:
        return schedule ? String(schedule) : '—';
    }
  };

  const scheduleCount = (schedule: WithholdingSchedule): number =>
    returnData?.schedulesSummary?.[schedule]?.count ??
    (returnData?.lines ?? []).filter((line) => line.schedule === schedule).length;

  const keyedLines = useMemo(() => {
    const seen = new Map<string, number>();
    return filteredLines.map((line) => {
      const baseKey = [
        line.id || 'line',
        line.schedule || 'SCHED',
        line.liabilityId || line.partyId || line.partyName || 'party',
        line.challanNumber ?? 'UNDEPOSITED',
        line.tdsAmountPoisha ?? '0',
      ].join('::');
      const count = seen.get(baseKey) ?? 0;
      seen.set(baseKey, count + 1);
      return {
        line,
        rowKey: count === 0 ? baseKey : `${baseKey}::${count}`,
      };
    });
  }, [filteredLines]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={L('NBR Statutory Filing · ITA 2023 §177', 'এনবিআর সংবিধিবদ্ধ দাখিল · আয়কর আইন ২০২৩ §১৭৭')}
        title={L('Section 177 Withholding Tax Return', 'সেকশন ১৭৭ উইথহোল্ডিং ট্যাক্স রিটার্ন')}
        description={L(
          'NBR Monthly Return of Tax Deducted at Source (TDS) under Income Tax Act 2023 §177. Auto-compiles Schedules A–D, verifies e-TINs, enforces Section 134 (+50%) penalties, and validates Treasury A-Challan deposit timeliness.',
          'আয়কর আইন ২০২৩ এর ধারা ১৭৭ অনুযায়ী উৎসে কর কর্তন (টিডিএস) মাসিক রিটার্ন। তফসিল ক–ঘ স্বয়ংক্রিয়ভাবে সংকলন করে, ই-টিন যাচাই করে, ধারা ১৩৪ (+৫০%) জরিমানা নিশ্চিত করে এবং ট্রেজারি চালানের সময়ানুবর্তিতা মিল করে।',
        )}
      />

      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      {/* Control Strip */}
      <div className="ql-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ql-ink-muted">
            {L('Tax Year', 'কর বর্ষ')}:
            <select
              value={taxYear}
              onChange={(e) => setTaxYear(e.target.value)}
              className="ql-input w-36 text-[13px]"
            >
              <option value="2026-2027">2026-2027</option>
              <option value="2025-2026">2025-2026</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ql-ink-muted">
            {L('Filing Period', 'ফাইলিং মাস')}:
            <input
              type="month"
              value={taxPeriod}
              onChange={(e) => setTaxPeriod(e.target.value)}
              className="ql-input w-40 text-[13px]"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="ql-btn ql-btn-primary min-h-11 text-[13px]"
          >
            <Play size={14} aria-hidden /> {generating ? L('Compiling Return…', 'সংকলন হচ্ছে…') : L('Generate Sec 177 Return', 'রিটার্ন তৈরি করুন')}
          </button>
          <button
            type="button"
            onClick={() => void loadReturn()}
            disabled={loading}
            aria-label={L('Refresh return', 'রিটার্ন রিফ্রেশ করুন')}
            className="ql-btn ql-btn-ghost min-h-11 text-[13px]"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden />
          </button>
        </div>

        {returnData ? (
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`ql-badge ${
                returnData.status === 'SUBMITTED'
                  ? 'ql-badge-success'
                  : returnData.status === 'VERIFIED'
                    ? 'ql-badge-neutral'
                    : 'ql-badge-warn'
              }`}
            >
              {humanizeEnumLabel(returnData.status, locale)}
            </span>
            {returnData.status === 'DRAFT' && canVerify ? (
              <button
                type="button"
                onClick={() => void handleVerify()}
                disabled={submitting}
                className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
              >
                <CheckCircle size={14} aria-hidden /> {L('Verify Return', 'যাচাই করুন')}
              </button>
            ) : null}
            {returnData.status === 'VERIFIED' ? (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={submitting}
                className="ql-btn ql-btn-primary min-h-11 text-[13px]"
              >
                <Send size={14} aria-hidden /> {L('Mark as Submitted', 'দাখিল সম্পন্ন')}
              </button>
            ) : null}
            {canExport ? (
              <button
                type="button"
                onClick={handleExport}
                className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
              >
                <Download size={14} aria-hidden /> {L('Download NBR Excel', 'এনবিআর এক্সেল ডাউনলোড')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {returnData ? (
        <>
          {/* Key Metrics Summary Strip */}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">
                {L('Total TDS Deducted', 'মোট কর্তিত কর')}
              </dt>
              <dd className="ql-num mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-ql-ink">
                {formatMoneyCell(returnData.totalDeductedBdt, returnData.totalDeductedPoisha)}
              </dd>
              <dd className="mt-1 text-[12px] text-ql-ink-muted">
                {returnData.lines.length} {L('transactions', 'লেনদেন')}
              </dd>
            </div>

            <div className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">
                {L('Treasury Deposited', 'ট্রেজারিতে জমাকৃত')}
              </dt>
              <dd className="ql-num mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-ql-success">
                {formatMoneyCell(returnData.totalDepositedBdt, returnData.totalDepositedPoisha)}
              </dd>
              <dd className="mt-1 text-[12px] text-ql-ink-muted">
                {L('A-Challan matched', 'এ-চালান সমন্বিত')}
              </dd>
            </div>

            <div className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">
                {L('Undeposited Obligation', 'বকেয়া ট্রেজারি দায়')}
              </dt>
              <dd className="ql-num mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-ql-warning">
                {formatPoishaBdt(toBigIntSafe(returnData.totalDeductedPoisha) - toBigIntSafe(returnData.totalDepositedPoisha), locale)}
              </dd>
              <dd className="mt-1 text-[12px] text-ql-ink-muted">
                {anomalyCounts.undeposited} {L('unremitted items', 'অজমা আইটেম')}
              </dd>
            </div>

            <div className="ql-card p-4">
              <dt className="text-[12px] font-medium text-ql-ink-muted">
                {L('Compliance Anomalies', 'সংবিধিবদ্ধ অসংগতি')}
              </dt>
              <dd className="ql-num mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-ql-danger">
                {Number.isFinite(Number(returnData.anomalyCount))
                  ? returnData.anomalyCount
                  : anomalyCounts.missingTin + anomalyCounts.undeposited + anomalyCounts.late}
              </dd>
              <dd className="mt-1 text-[12px] text-ql-ink-muted">
                {L('Audit disallowance risk', 'অডিট প্রত্যাখ্যান ঝুঁকি')}
              </dd>
            </div>
          </dl>

          {/* Anomaly Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-ql-border pb-3">
            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ql-ink-muted">
              <Filter size={13} aria-hidden /> {L('Audit Filter', 'অডিট ফিল্টার')}:
            </span>
            <button
              type="button"
              aria-pressed={selectedAnomaly === 'ALL'}
              onClick={() => setSelectedAnomaly('ALL')}
              className={`min-h-9 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                selectedAnomaly === 'ALL'
                  ? 'border-ql-brand bg-ql-brand text-ql-brand-ink font-semibold'
                  : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              {L('All Lines', 'সকল লাইন')} ({returnData.lines.length})
            </button>
            <button
              type="button"
              aria-pressed={selectedAnomaly === 'MISSING_ETIN'}
              onClick={() => setSelectedAnomaly('MISSING_ETIN')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                selectedAnomaly === 'MISSING_ETIN'
                  ? 'border-ql-danger bg-ql-danger-soft text-ql-ink font-semibold ring-1 ring-ql-danger'
                  : 'border-ql-border bg-ql-danger-soft/50 text-ql-danger hover:border-ql-danger'
              }`}
            >
              <AlertTriangle size={12} aria-hidden />
              {L('Missing e-TIN (+50% Penalty)', 'ই-টিন অনুপস্থিত (+৫০% জরিমানা)')} ({anomalyCounts.missingTin})
            </button>
            <button
              type="button"
              aria-pressed={selectedAnomaly === 'UNDEPOSITED_TDS'}
              onClick={() => setSelectedAnomaly('UNDEPOSITED_TDS')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                selectedAnomaly === 'UNDEPOSITED_TDS'
                  ? 'border-ql-warning bg-ql-warning-soft text-ql-ink font-semibold ring-1 ring-ql-warning'
                  : 'border-ql-border bg-ql-warning-soft/50 text-ql-warning hover:border-ql-warning'
              }`}
            >
              <AlertCircle size={12} aria-hidden />
              {L('Undeposited TDS', 'ট্রেজারিতে অজমা')} ({anomalyCounts.undeposited})
            </button>
            <button
              type="button"
              aria-pressed={selectedAnomaly === 'LATE_CHALLAN_DEPOSIT'}
              onClick={() => setSelectedAnomaly('LATE_CHALLAN_DEPOSIT')}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                selectedAnomaly === 'LATE_CHALLAN_DEPOSIT'
                  ? 'border-ql-info bg-ql-info-soft text-ql-ink font-semibold ring-1 ring-ql-info'
                  : 'border-ql-border bg-ql-info-soft/50 text-ql-info hover:border-ql-info'
              }`}
            >
              <ShieldAlert size={12} aria-hidden />
              {L('Late Challan (>15th of next month)', 'বিলম্বিত জমা (>১৫ তারিখ)')} ({anomalyCounts.late})
            </button>
          </div>

          {/* Schedule Navigation Tabs */}
          <div className="flex flex-wrap gap-1 border-b border-ql-border" role="tablist" aria-label={L('Withholding schedules', 'উৎসে কর তফসিল')}>
            {[
              { key: 'ALL', label: L('All Schedules', 'সকল তফসিল') },
              {
                key: 'SCHEDULE_A',
                label: L(
                  `Schedule A — Sec 86 Salaries (${scheduleCount('SCHEDULE_A')})`,
                  `তফসিল ক — ধারা ৮৬ বেতন (${scheduleCount('SCHEDULE_A')})`,
                ),
              },
              {
                key: 'SCHEDULE_B',
                label: L(
                  `Schedule B — Sec 88/89 Goods & Contracts (${scheduleCount('SCHEDULE_B')})`,
                  `তফসিল খ — ধারা ৮৮/৮৯ পণ্য ও চুক্তি (${scheduleCount('SCHEDULE_B')})`,
                ),
              },
              {
                key: 'SCHEDULE_C',
                label: L(
                  `Schedule C — Sec 109 Rent (${scheduleCount('SCHEDULE_C')})`,
                  `তফসিল গ — ধারা ১০৯ ভাড়া (${scheduleCount('SCHEDULE_C')})`,
                ),
              },
              {
                key: 'SCHEDULE_D',
                label: L(
                  `Schedule D — Sec 90/92 Professional & Media (${scheduleCount('SCHEDULE_D')})`,
                  `তফসিল ঘ — ধারা ৯০/৯২ পেশাদার ও মিডিয়া (${scheduleCount('SCHEDULE_D')})`,
                ),
              },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key as 'ALL' | WithholdingSchedule)}
                className={`min-h-10 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors ${
                  activeTab === tab.key
                    ? 'border-ql-brand font-semibold text-ql-brand'
                    : 'border-transparent text-ql-ink-muted hover:text-ql-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Main Return Lines Table */}
          <DataTableContainer>
            <table className="ql-table min-w-[950px] text-[13px]">
              <caption className="sr-only">
                {L('Section 177 withholding tax return lines', 'সেকশন ১৭৭ উৎসে কর রিটার্ন লাইন')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Schedule / Sec', 'তফসিল / ধারা')}</th>
                  <th scope="col">{L('Party / Deductee', 'পক্ষ / প্রাপক')}</th>
                  <th scope="col">{L('12-Digit e-TIN', '১২-অঙ্কের ই-টিন')}</th>
                  <th scope="col" className="text-right">{L('Gross Payment', 'মোট পরিশোধ')}</th>
                  <th scope="col" className="text-right">{L('Taxable Base', 'করযোগ্য ভিত্তি')}</th>
                  <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                  <th scope="col" className="text-right">{L('TDS Deducted', 'কর্তিত টিডিএস')}</th>
                  <th scope="col">{L('A-Challan No / Date', 'এ-চালান নং / তারিখ')}</th>
                  <th scope="col">{L('Economic Code', 'অর্থনৈতিক কোড')}</th>
                  <th scope="col">{L('Compliance Status', 'সম্মতি অবস্থা')}</th>
                </tr>
              </thead>
              <tbody>
                {keyedLines.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-ql-ink-muted">
                      {L('No return lines found matching the active filter.', 'সক্রিয় ফিল্টারের সাথে মিলে এমন কোনো রিটার্ন লাইন পাওয়া যায়নি।')}
                    </td>
                  </tr>
                ) : (
                  keyedLines.map(({ line, rowKey }) => {
                    const lineAnomalies = Array.isArray(line.anomalies) ? line.anomalies : [];
                    return (
                      <tr key={rowKey}>
                        <td className="font-medium text-ql-ink-muted">
                          <span className="ql-num text-[12px] text-ql-ink-muted">{scheduleShortLabel(line.schedule)}</span>
                          <div className="font-semibold text-ql-ink">{line.sectionCode || '—'}</div>
                        </td>
                        <td className="font-medium text-ql-ink">
                          {line.partyName || '—'}
                        </td>
                        <td className="ql-num text-[12px]">
                          {line.partyTin ? (
                            line.partyTin
                          ) : (
                            <span className="ql-badge ql-badge-danger text-[12px]">{L('e-TIN Missing', 'ই-টিন নেই')}</span>
                          )}
                        </td>
                        <td className="ql-num text-right text-ql-ink">
                          {formatMoneyCell(line.grossPaymentBdt, line.grossPaymentPoisha)}
                        </td>
                        <td className="ql-num text-right font-medium text-ql-ink">
                          {formatMoneyCell(line.taxableBaseBdt, line.taxableBasePoisha)}
                        </td>
                        <td className="ql-num text-right text-ql-ink-muted">
                          {formatRate(line.rateBps)}
                        </td>
                        <td className="ql-num text-right font-bold text-ql-ink">
                          {formatMoneyCell(line.tdsAmountBdt, line.tdsAmountPoisha)}
                        </td>
                        <td className="text-[12px]">
                          {line.challanNumber ? (
                            <div>
                              <span className="ql-num font-semibold text-ql-success">{line.challanNumber}</span>
                              <div className="ql-num text-[12px] text-ql-ink-muted">{line.challanDate ?? '—'}</div>
                            </div>
                          ) : (
                            <span className="ql-badge ql-badge-warn text-[12px]">{L('Pending Deposit', 'জমার অপেক্ষায়')}</span>
                          )}
                        </td>
                        <td className="ql-num text-[12px] text-ql-ink-muted">
                          {line.economicCode || (line.schedule === 'SCHEDULE_A' ? '1/1141/0010/0112' : '1/1141/0010/0111')}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {line.penaltyApplied ? (
                              <span className="ql-badge ql-badge-danger text-[12px]">
                                {L('+50% Sec 134 Penalty', '+৫০% ধারা ১৩৪ জরিমানা')}
                              </span>
                            ) : null}
                            {lineAnomalies.includes('MISSING_ETIN') ? (
                              <span className="ql-badge ql-badge-danger text-[12px]">
                                {L('No e-TIN', 'ই-টিন নেই')}
                              </span>
                            ) : null}
                            {lineAnomalies.includes('UNDEPOSITED_TDS') ? (
                              <span className="ql-badge ql-badge-warn text-[12px]">
                                {L('Undeposited', 'অজমা')}
                              </span>
                            ) : null}
                            {lineAnomalies.includes('LATE_CHALLAN_DEPOSIT') ? (
                              <span className="ql-badge ql-badge-warn text-[12px]">
                                {L('Late Challan (>15th)', 'বিলম্বিত চালান (>১৫ তারিখ)')}
                              </span>
                            ) : null}
                            {lineAnomalies.length === 0 ? (
                              <span className="ql-badge ql-badge-success text-[12px]">
                                {L('Compliant', 'সম্মত')}
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </DataTableContainer>
        </>
      ) : (
        <div className="ql-card flex flex-col items-center justify-center p-12 text-center">
          <FileSpreadsheet size={48} className="text-ql-ink-subtle" aria-hidden />
          <h3 className="mt-4 text-[16px] font-semibold text-ql-ink">
            {L('No return generated for this period', 'এই কর মেয়াদের জন্য কোনো রিটার্ন তৈরি করা হয়নি')}
          </h3>
          <p className="mt-1 max-w-md text-[13px] text-ql-ink-muted">
            {L(
              'Click "Generate Sec 177 Return" to extract all posted TDS liabilities for this month, classify into Schedules A–D, and detect missing e-TINs or late challan deposits.',
              '"রিটার্ন তৈরি করুন" বোতামে ক্লিক করে এই মাসের সকল পোস্টকৃত টিডিএস দায় তফসিল ক–ঘ তে সংকলন করুন এবং অনুপস্থিত ই-টিন বা বিলম্বিত জমা চিহ্নিত করুন।',
            )}
          </p>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="ql-btn ql-btn-primary mt-4 min-h-11 text-[13px]"
          >
            <Play size={15} aria-hidden /> {generating ? L('Compiling…', 'সংকলন হচ্ছে…') : L('Generate Sec 177 Return', 'রিটার্ন তৈরি করুন')}
          </button>
        </div>
      )}
    </div>
  );
}
