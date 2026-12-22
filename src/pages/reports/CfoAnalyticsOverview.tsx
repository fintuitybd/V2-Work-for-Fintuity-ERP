import { useQuery } from '@tanstack/react-query';
import { Layers, RefreshCw } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { localized } from '../../core/i18n';
import {
  reportsApi,
  type AgeingReport,
  type BalanceSheetReport,
  type ProfitAndLossReport,
  type ReportQuery,
  type VatRegisterReport,
} from '../../reports/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { CfoCommonSizeCharts } from './CfoCommonSizeCharts';
import { CfoReturnAndTax } from './CfoReturnAndTax';

function ratioFormat(numerator: number, denominator: number, decimals = 2, suffix = '×'): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const val = numerator / denominator;
  if (!Number.isFinite(val)) return '—';
  return `${val.toFixed(decimals)}${suffix}`;
}

function pctFormat(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const val = (numerator / denominator) * 100;
  if (!Number.isFinite(val)) return '—';
  return `${val.toFixed(1)}%`;
}

export function CfoAnalyticsOverview({
  companyId,
  companyName,
  branchId,
  periodId,
  from,
  to,
  asOf,
  periodLabel,
  periodStart,
  periodEnd,
  locale,
  money,
  onOpenCorporateTax,
}: {
  companyId: string;
  companyName: string;
  branchId: string;
  periodId: string;
  from: string;
  to: string;
  asOf: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  locale: 'en-BD' | 'bn-BD';
  money: (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
  onOpenCorporateTax: () => void;
}) {
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const data = useQuery({
    queryKey: ['reports', companyId, 'analytics', branchId, periodId, from, to, asOf],
    enabled: Boolean(companyId && (periodId || (from && to))),
    queryFn: async () => {
      const flowQuery: ReportQuery = {
        ...(branchId ? { branchId } : {}),
        ...(periodId ? { periodId } : {}),
        ...(from && to ? { from, to } : {}),
      };
      const pointQuery: ReportQuery = {
        ...(branchId ? { branchId } : {}),
        ...(periodId ? { periodId } : {}),
        ...(asOf ? { asOf } : {}),
      };
      const [pnlRes, bsRes, arRes, apRes, vatRes] = await Promise.all([
        reportsApi.run<ProfitAndLossReport>(companyId, 'PROFIT_AND_LOSS', flowQuery),
        reportsApi.run<BalanceSheetReport>(companyId, 'BALANCE_SHEET', pointQuery),
        reportsApi.run<AgeingReport>(companyId, 'AR_AGEING', pointQuery),
        reportsApi.run<AgeingReport>(companyId, 'AP_AGEING', pointQuery),
        reportsApi.run<VatRegisterReport>(companyId, 'VAT_PURCHASE_REGISTER', { ...flowQuery, page: 1, pageSize: 1 }),
      ]);
      return {
        pnl: pnlRes.report,
        bs: bsRes.report,
        arAgeing: arRes.report,
        apAgeing: apRes.report,
        vatPurchaseRegister: vatRes.report,
      };
    },
  });
  const { pnl, bs, arAgeing, apAgeing, vatPurchaseRegister } = data.data ?? {};
  const analytics = useMemo(() => {
    const periodDays = (() => {
      if (periodStart && periodEnd) {
        const ms = Date.parse(periodEnd) - Date.parse(periodStart);
        const days = Math.round(ms / 86400000) + 1;
        if (Number.isFinite(days) && days > 0) return days;
      }
      return 30;
    })();

    const revP = BigInt(pnl?.totals.revenuePoisha ?? '0');
    const gpP = BigInt(pnl?.totals.grossProfitPoisha ?? '0');
    const ebitP = BigInt(pnl?.totals.operatingProfitPoisha ?? '0');
    const pbtP = BigInt(pnl?.totals.profitBeforeTaxPoisha ?? '0');
    const taxP = BigInt(pnl?.totals.taxExpensePoisha ?? '0');
    const niP = BigInt(pnl?.totals.profitForPeriodPoisha ?? '0');

    let cogsP = 0n;
    let opexP = 0n;
    let depAmortP = 0n;
    if (pnl) {
      for (const sec of pnl.sections) {
        const secKey = `${sec.key} ${sec.titleEn}`.toLowerCase();
        if (/cost of sales|cost of goods|cogs|direct cost/.test(secKey)) {
          cogsP += BigInt(sec.totalPoisha);
        } else if (
          /operating|admin|selling|distribution|expense/.test(secKey) &&
          !/tax|revenue|income|sales/.test(secKey)
        ) {
          opexP += BigInt(sec.totalPoisha);
        }
        for (const line of sec.lines) {
          if (/depreciat|amortis/.test(line.accountNameEn.toLowerCase())) {
            depAmortP += BigInt(line.amountPoisha);
          }
        }
      }
    }
    if (cogsP === 0n && revP > gpP && gpP >= 0n) cogsP = revP - gpP;
    if (opexP === 0n && gpP > ebitP) opexP = gpP - ebitP;
    const ebitdaP = ebitP + depAmortP;

    const totalAssetsP = BigInt(bs?.totals.totalAssetsPoisha ?? '0');
    const equityP = BigInt(bs?.totals.equityPoisha ?? '0');
    const currLiabP = BigInt(bs?.totals.liabilitiesCurrentPoisha ?? '0');
    const nonCurrLiabP = BigInt(bs?.totals.liabilitiesNonCurrentPoisha ?? '0');
    const totalLiabP = currLiabP + nonCurrLiabP;

    let cashP = 0n;
    let bsArP = 0n;
    let inventoryP = 0n;
    let currAssetsP = 0n;
    let fixedAssetsP = 0n;
    let bsApP = 0n;

    if (bs) {
      for (const sec of bs.sections) {
        const secText = `${sec.key} ${sec.titleEn}`.toLowerCase();
        const isCurrentAsset = /current asset/.test(secText) && !/non.?current/.test(secText);
        const isNonCurrentAsset = /non.?current asset|fixed asset|property/.test(secText);
        if (isCurrentAsset) currAssetsP += BigInt(sec.totalPoisha);
        if (isNonCurrentAsset) fixedAssetsP += BigInt(sec.totalPoisha);
        for (const line of sec.lines) {
          const name = line.accountNameEn.toLowerCase();
          const code = line.accountCode ?? '';
          const amt = BigInt(line.amountPoisha);
          if (/cash|bank|petty/.test(name) || code.startsWith('10')) cashP += amt;
          else if (/receivable|debtor/.test(name) || code.startsWith('12')) bsArP += amt;
          else if (/inventor|stock/.test(name) || code.startsWith('13')) inventoryP += amt;
          else if (/payable|creditor/.test(name) || code.startsWith('20')) bsApP += amt;
        }
      }
    }
    if (currAssetsP === 0n && totalAssetsP > fixedAssetsP) {
      currAssetsP = cashP + bsArP + inventoryP > 0n ? cashP + bsArP + inventoryP : totalAssetsP - fixedAssetsP;
    }
    if (fixedAssetsP === 0n && totalAssetsP >= currAssetsP) {
      fixedAssetsP = totalAssetsP - currAssetsP;
    }

    const arTotalP = BigInt(arAgeing?.ageing?.totals?.totalOutstandingPoisha ?? '0') || bsArP;
    const apTotalP = BigInt(apAgeing?.ageing?.totals?.totalOutstandingPoisha ?? '0') || bsApP;

    const revN = Number(revP);
    const cogsN = Number(cogsP);
    const niN = Number(niP);
    const assetsN = Number(totalAssetsP);
    const equityN = Number(equityP);
    const caN = Number(currAssetsP);
    const clN = Number(currLiabP);
    const quickAssetsN = Number(cashP + arTotalP);
    const liabN = Number(totalLiabP);
    const arN = Number(arTotalP);
    const apN = Number(apTotalP);
    const invN = Number(inventoryP);

    const dso = revN > 0 ? (arN / revN) * periodDays : null;
    const dpo = cogsN > 0 ? (apN / cogsN) * periodDays : null;
    const dio = cogsN > 0 ? (invN / cogsN) * periodDays : null;
    const ccc = dso !== null && dpo !== null ? dso + (dio ?? 0) - dpo : null;

    // DuPont 3-step: ROE = Net Profit Margin * Asset Turnover * Equity Multiplier
    const npm = revN > 0 ? niN / revN : null;
    const assetTurnover = assetsN > 0 ? revN / assetsN : null;
    const eqMultiplier = equityN > 0 ? assetsN / equityN : null;
    const dupontRoe =
      npm !== null && assetTurnover !== null && eqMultiplier !== null ? npm * assetTurnover * eqMultiplier : null;

    const claimedInputVatP = BigInt(vatPurchaseRegister?.totals.claimablePoisha ?? '0');
    const blockedInputVatP = BigInt(vatPurchaseRegister?.totals.disallowedPoisha ?? '0');
    const totalInputVatP = claimedInputVatP + blockedInputVatP;

    return {
      periodDays,
      revP,
      cogsP,
      gpP,
      opexP,
      ebitP,
      ebitdaP,
      pbtP,
      taxP,
      niP,
      totalAssetsP,
      cashP,
      arTotalP,
      inventoryP,
      currAssetsP,
      fixedAssetsP,
      apTotalP,
      currLiabP,
      nonCurrLiabP,
      totalLiabP,
      equityP,
      revN,
      assetsN,
      caN,
      clN,
      quickAssetsN,
      liabN,
      equityN,
      dso,
      dpo,
      dio,
      ccc,
      npm,
      assetTurnover,
      eqMultiplier,
      dupontRoe,
      claimedInputVatP,
      blockedInputVatP,
      totalInputVatP,
    };
  }, [pnl, bs, arAgeing, apAgeing, vatPurchaseRegister, periodStart, periodEnd]);

  const commonSizePnl = useMemo(
    () => [
      { label: L('Revenue', 'রাজস্ব'), poisha: analytics.revP, barTone: 'bg-ql-brand' },
      {
        label: L('Cost of Goods Sold (COGS)', 'বিক্রিত পণ্যের ব্যয়'),
        poisha: analytics.cogsP,
        barTone: 'bg-ql-warning',
      },
      { label: L('Gross Profit', 'মোট মুনাফা'), poisha: analytics.gpP, barTone: 'bg-ql-success' },
      { label: L('Operating Expenses', 'পরিচালন ব্যয়'), poisha: analytics.opexP, barTone: 'bg-ql-ink-muted' },
      { label: L('Operating Profit (EBIT)', 'পরিচালন মুনাফা (EBIT)'), poisha: analytics.ebitP, barTone: 'bg-ql-info' },
      { label: L('Net Profit for Period', 'নিট মুনাফা'), poisha: analytics.niP, barTone: 'bg-ql-success' },
    ],
    [analytics, L],
  );

  const commonSizeBs = useMemo(
    () => [
      { label: L('Cash & Bank Equivalents', 'নগদ ও ব্যাংক স্থিতি'), poisha: analytics.cashP, barTone: 'bg-ql-success' },
      { label: L('Accounts Receivable', 'প্রাপ্য হিসাব'), poisha: analytics.arTotalP, barTone: 'bg-ql-info' },
      { label: L('Inventory / Stock', 'মজুদ পণ্য'), poisha: analytics.inventoryP, barTone: 'bg-ql-warning' },
      {
        label: L('Fixed / Non-Current Assets', 'স্থায়ী সম্পদ'),
        poisha: analytics.fixedAssetsP,
        barTone: 'bg-ql-brand',
      },
      {
        label: L('Accounts Payable & Current Liab.', 'প্রদেয় ও চলতি দায়'),
        poisha: analytics.currLiabP,
        barTone: 'bg-ql-danger',
      },
      {
        label: L('Non-Current Liabilities', 'দীর্ঘমেয়াদী দায়'),
        poisha: analytics.nonCurrLiabP,
        barTone: 'bg-ql-accent',
      },
      {
        label: L('Shareholders’ Equity', 'মালিকানাস্বত্ব / ইকুইটি'),
        poisha: analytics.equityP,
        barTone: 'bg-ql-brand',
      },
    ],
    [analytics, L],
  );

  if (data.isError) {
    return <ErrorBanner message={apiErrorMessage(data.error, locale)} onRetry={() => void data.refetch()} />;
  }
  if (!data.data) {
    return (
      <div
        className="ql-skeleton h-44 w-full"
        role="status"
        aria-label={L('Loading analytics', 'বিশ্লেষণ লোড হচ্ছে')}
      />
    );
  }
  return (
    <div className="space-y-4">
      <section className="ql-card p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.025em] text-ql-ink">
              {L(
                'Financial Structure, Liquidity, DuPont & Tax Efficiency',
                'আর্থিক কাঠামো, তারল্য, ডুপন্ট আরওই ও কর দক্ষতা',
              )}
            </h2>
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {companyName} · {periodLabel} (<span className="ql-num">{analytics.periodDays}</span>{' '}
              {L('day window', 'দিনের হিসাব')})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="ql-badge ql-badge-neutral">
              <Layers size={12} /> {L('Live 5-Statement Feed', '৫-বিবরণী লাইভ ফিড')}
            </span>
            <button
              type="button"
              className="ql-btn ql-btn-secondary min-h-10 text-[13px]"
              onClick={() => void data.refetch()}
            >
              <RefreshCw size={14} className={data.isFetching ? 'animate-spin' : ''} />{' '}
              {L('Refresh analysis', 'বিশ্লেষণ রিফ্রেশ')}
            </button>
          </div>
        </div>
      </section>

      {/* Ratio & Liquidity KPI Dashboard */}
      <dl className="ql-card grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('Margins (Gross / EBITDA / Net)', 'মুনাফার হার (মোট / EBITDA / নিট)')}
          </dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {pctFormat(Number(analytics.gpP), analytics.revN)} · {pctFormat(Number(analytics.ebitdaP), analytics.revN)}{' '}
            · {pctFormat(Number(analytics.niP), analytics.revN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Operating (EBIT)', 'পরিচালন')}:{' '}
            <span className="ql-num">{pctFormat(Number(analytics.ebitP), analytics.revN)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('Liquidity (Current / Quick)', 'তারল্য (চলতি / দ্রুত অনুপাত)')}
          </dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {ratioFormat(analytics.caN, analytics.clN)} <span className="text-ql-ink-muted">/</span>{' '}
            {ratioFormat(analytics.quickAssetsN, analytics.clN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Working Capital', 'কার্যকরী মূলধন')}:{' '}
            <span className="ql-num">{money(analytics.currAssetsP - analytics.currLiabP)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('Leverage (Debt-to-Equity)', 'ঋণ-ইকুইটি অনুপাত')}
          </dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {ratioFormat(analytics.liabN, analytics.equityN)}
          </dd>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L('Total Liabilities', 'মোট দায়')}: <span className="ql-num">{money(analytics.totalLiabP)}</span>
          </p>
        </div>

        <div className="p-4">
          <dt className="text-[12px] font-medium text-ql-ink-muted">
            {L('Cash Conversion Cycle', 'নগদ রূপান্তর চক্র')}
          </dt>
          <dd className="ql-num mt-1.5 text-[18px] font-semibold text-ql-ink">
            {analytics.ccc !== null ? `${analytics.ccc.toFixed(0)} ${L('days', 'দিন')}` : '—'}
          </dd>
          <p className="ql-num mt-1 text-[12px] text-ql-ink-muted">
            DSO {analytics.dso !== null ? `${analytics.dso.toFixed(0)}d` : '—'} · DIO{' '}
            {analytics.dio !== null ? `${analytics.dio.toFixed(0)}d` : '—'} · DPO{' '}
            {analytics.dpo !== null ? `${analytics.dpo.toFixed(0)}d` : '—'}
          </p>
        </div>
      </dl>

      {/* Common-Size P&L & Balance Sheet */}
      <CfoCommonSizeCharts
        L={L}
        analytics={analytics}
        commonSizeBs={commonSizeBs}
        commonSizePnl={commonSizePnl}
        money={money}
      />

      {/* DuPont 3-Step ROE Decomposition */}
      <CfoReturnAndTax
        L={L}
        analytics={analytics}
        money={money}
        onOpenCorporateTax={onOpenCorporateTax}
        pnl={pnl}
        vatPurchaseRegister={vatPurchaseRegister}
      />
    </div>
  );
}
