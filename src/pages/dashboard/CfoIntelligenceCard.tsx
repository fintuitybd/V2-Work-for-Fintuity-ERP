import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Scale, TrendingUp } from 'lucide-react';
import type { BalanceSheetReport, ProfitAndLossReport } from '../../reports/api';
import type { OverdueSummary, CashPosition } from './dashboardData';

function toNum(poisha: string | bigint | null | undefined): number {
  if (poisha === null || poisha === undefined) return 0;
  try {
    const val = typeof poisha === 'bigint' ? Number(poisha) : Number(BigInt(poisha));
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function formatPct(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

function formatRatio(numerator: number, denominator: number): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  return `${(numerator / denominator).toFixed(2)}x`;
}

export function CfoIntelligenceCard({
  pnl,
  balanceSheet,
  cash,
  receivables,
  payables,
  money,
  L,
}: {
  pnl: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  cash: CashPosition | null;
  receivables: OverdueSummary | null;
  payables: OverdueSummary | null;
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  L: (en: string, bn: string) => string;
}) {
  const revenue = toNum(pnl?.totals.revenuePoisha);
  const grossProfit = toNum(pnl?.totals.grossProfitPoisha);
  const operatingProfit = toNum(pnl?.totals.operatingProfitPoisha);
  const netProfit = toNum(pnl?.totals.profitForPeriodPoisha ?? pnl?.totals.profitBeforeTaxPoisha);

  const totalAssets = toNum(balanceSheet?.totals.totalAssetsPoisha);
  const totalEquity = toNum(balanceSheet?.totals.equityPoisha);
  const currentLiabilities = toNum(balanceSheet?.totals.liabilitiesCurrentPoisha);
  const nonCurrentLiabilities = toNum(balanceSheet?.totals.liabilitiesNonCurrentPoisha);
  const totalLiabilities = currentLiabilities + nonCurrentLiabilities;

  const cashPoisha = cash ? Number(cash.totalPoisha) : 0;
  const arOpen = receivables ? Number(receivables.openPoisha) : 0;
  const apOpen = payables ? Number(payables.openPoisha) : 0;
  const workingCapitalPoisha = BigInt(Math.round(cashPoisha + arOpen - apOpen));

  const liquidNumerator = cashPoisha + arOpen;
  const liquidDenominator = currentLiabilities > 0 ? currentLiabilities : apOpen;

  const assetTurnover = totalAssets > 0 && revenue > 0 ? (revenue / totalAssets).toFixed(2) : null;
  const equityMultiplier = totalEquity > 0 && totalAssets > 0 ? (totalAssets / totalEquity).toFixed(2) : null;
  const roePct = totalEquity > 0 && netProfit !== 0 ? `${((netProfit / totalEquity) * 100).toFixed(1)}%` : '—';

  // ITA 2023 s.163 minimum gross receipts tax awareness floor (0.60% on gross receipts)
  const sec163FloorPoisha = BigInt(Math.max(0, Math.round(revenue * 0.006)));

  return (
    <section
      aria-labelledby="cfo-intelligence-heading"
      className="ql-apple-card overflow-hidden p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold tracking-tight text-ql-accent">
            <BarChart3 size={13} aria-hidden="true" />
            {L('CFO & CFA Financial Intelligence', 'সিএফও ও সিএফএ আর্থিক বিশ্লেষণ')}
          </p>
          <h2
            id="cfo-intelligence-heading"
            className="mt-0.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
          >
            {L('Profitability margins, DuPont ROE & liquidity ratios', 'মুনাফার হার, ডুপন্ট আরওই এবং তারল্য অনুপাত')}
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to="/app/reports?report=CFO_ANALYTICS" className="ql-btn ql-btn-sm ql-btn-primary">
            {L('Open CFO Studio', 'সিএফও স্টুডিও খুলুন')} <ArrowRight size={13} aria-hidden="true" />
          </Link>
          <Link to="/app/reports?report=CORPORATE_TAX" className="ql-btn ql-btn-sm ql-btn-secondary">
            {L('s.163 Tax Schedule', 'ধারা ১৬৩ কর তফসিল')}
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Gross & Operating Margin', 'মোট ও পরিচালন মার্জিন')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {formatPct(grossProfit, revenue)} <span className="text-[13px] font-medium text-ql-ink-muted">/ {formatPct(operatingProfit, revenue)}</span>
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(`Period revenue: ${money(BigInt(Math.round(revenue)))}`, `মোট রাজস্ব: ${money(BigInt(Math.round(revenue)))}`)}
          </p>
        </div>

        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Net Margin & ROE', 'নিট মার্জিন ও আরওই')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {formatPct(netProfit, revenue)} <span className="text-[13px] font-medium text-ql-ink-muted">/ {roePct}</span>
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {assetTurnover && equityMultiplier
              ? L(`Turnover ${assetTurnover}x · Leverage ${equityMultiplier}x`, `টার্নওভার ${assetTurnover}x · লিভারেজ ${equityMultiplier}x`)
              : L('Post revenue & equity balances for DuPont', 'ডুপন্টের জন্য রাজস্ব ও ইকুইটি পোস্ট করুন')}
          </p>
        </div>

        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Quick Liquidity & Net Working Capital', 'তারল্য ও কার্যকরী মূলধন')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {formatRatio(liquidNumerator, liquidDenominator)}
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(`Net WC (Cash + AR - AP): ${money(workingCapitalPoisha, { sign: true })}`, `কার্যকরী মূলধন: ${money(workingCapitalPoisha, { sign: true })}`)}
          </p>
        </div>

        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Debt / Equity & s.163 Floor', 'ঋণ/ইকুইটি ও ধারা ১৬৩ ফ্লোর')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {formatRatio(totalLiabilities, totalEquity)}
          </p>
          <p className="mt-1 text-[12px] text-ql-ink-muted">
            {L(`0.60% s.163 turnover floor: ${money(sec163FloorPoisha)}`, `ধারা ১৬৩ (০.৬০%) ন্যূনতম কর: ${money(sec163FloorPoisha)}`)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ql-border/70 bg-ql-surface-muted/25 px-4 py-2.5 text-[12px] text-ql-ink-muted">
        <span className="inline-flex items-center gap-2">
          <TrendingUp size={14} className="text-ql-accent" aria-hidden="true" />
          {L(
            'DuPont 3-step breakdown, common-size vertical statements, and working capital days are available inside CFO Studio.',
            'ডুপন্ট ৩-ধাপ বিশ্লেষণ, কমন-সাইজ বিবরণী এবং ক্যাশ সাইকেল বিশ্লেষণ সিএফও স্টুডিওতে পাবেন।',
          )}
        </span>
        <span className="inline-flex items-center gap-1 font-medium text-ql-ink">
          <Scale size={13} aria-hidden="true" /> {L('Management accounts', 'ব্যবস্থাপনা হিসাব')}
        </span>
      </div>
    </section>
  );
}
