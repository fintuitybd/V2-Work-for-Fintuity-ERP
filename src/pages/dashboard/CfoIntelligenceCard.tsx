import { Link } from 'react-router-dom';
import { ArrowRight, Scale, TrendingUp } from 'lucide-react';
import { applyRateBps, formatCount, toBanglaDigits } from '../../core/money';
import type { BalanceSheetReport, ProfitAndLossReport } from '../../reports/api';
import type { CashPosition, OverdueSummary } from './dashboardData';

function toBigIntPoisha(poisha: string | bigint | null | undefined): bigint {
  if (poisha === null || poisha === undefined) return 0n;
  if (typeof poisha === 'bigint') return poisha;
  const trimmed = poisha.trim();
  if (!/^-?[0-9]+$/.test(trimmed)) return 0n;
  try {
    return BigInt(trimmed);
  } catch {
    return 0n;
  }
}

function toRatioNumber(poisha: bigint): number {
  const val = Number(poisha);
  return Number.isFinite(val) ? val : 0;
}

function formatPct(numerator: number, denominator: number, numeralScript: 'latin' | 'bn'): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const text = `${((numerator / denominator) * 100).toFixed(1)}%`;
  return numeralScript === 'bn' ? toBanglaDigits(text) : text;
}

function formatRatio(numerator: number, denominator: number, numeralScript: 'latin' | 'bn'): string {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—';
  const text = `${(numerator / denominator).toFixed(2)}x`;
  return numeralScript === 'bn' ? toBanglaDigits(text) : text;
}

function clampPct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export function CfoIntelligenceCard({
  pnl,
  balanceSheet,
  cash,
  receivables,
  payables,
  money,
  L,
  numeralScript = 'latin',
}: {
  pnl: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  cash: CashPosition | null;
  receivables: OverdueSummary | null;
  payables: OverdueSummary | null;
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  L: (en: string, bn: string) => string;
  numeralScript?: 'latin' | 'bn';
}) {
  const revenuePoisha = toBigIntPoisha(pnl?.totals.revenuePoisha);
  const grossProfitPoisha = toBigIntPoisha(pnl?.totals.grossProfitPoisha);
  const operatingProfitPoisha = toBigIntPoisha(pnl?.totals.operatingProfitPoisha);
  const netProfitPoisha = toBigIntPoisha(
    pnl?.totals.profitForPeriodPoisha ?? pnl?.totals.profitBeforeTaxPoisha,
  );

  const totalAssetsPoisha = toBigIntPoisha(balanceSheet?.totals.totalAssetsPoisha);
  const totalEquityPoisha = toBigIntPoisha(balanceSheet?.totals.equityPoisha);
  const currentLiabilitiesPoisha = toBigIntPoisha(balanceSheet?.totals.liabilitiesCurrentPoisha);
  const nonCurrentLiabilitiesPoisha = toBigIntPoisha(balanceSheet?.totals.liabilitiesNonCurrentPoisha);
  const totalLiabilitiesPoisha = currentLiabilitiesPoisha + nonCurrentLiabilitiesPoisha;

  const cashPoisha = cash ? cash.totalPoisha : 0n;
  const arOpenPoisha = receivables ? receivables.openPoisha : 0n;
  const apOpenPoisha = payables ? payables.openPoisha : 0n;
  const workingCapitalPoisha = cashPoisha + arOpenPoisha - apOpenPoisha;

  // ITA 2023 s.163 minimum gross receipts tax awareness floor (0.60% = 60 bps on gross receipts)
  const sec163FloorPoisha = revenuePoisha > 0n ? applyRateBps(revenuePoisha, 60, 'HALF_UP') : 0n;

  const revenue = toRatioNumber(revenuePoisha);
  const grossProfit = toRatioNumber(grossProfitPoisha);
  const operatingProfit = toRatioNumber(operatingProfitPoisha);
  const netProfit = toRatioNumber(netProfitPoisha);
  const totalAssets = toRatioNumber(totalAssetsPoisha);
  const totalEquity = toRatioNumber(totalEquityPoisha);
  const totalLiabilities = toRatioNumber(totalLiabilitiesPoisha);
  const liquidNumerator = toRatioNumber(cashPoisha + arOpenPoisha);
  const liquidDenominator =
    currentLiabilitiesPoisha > 0n ? toRatioNumber(currentLiabilitiesPoisha) : toRatioNumber(apOpenPoisha);

  const assetTurnover =
    totalAssets > 0 && revenue > 0
      ? numeralScript === 'bn'
        ? toBanglaDigits((revenue / totalAssets).toFixed(2))
        : (revenue / totalAssets).toFixed(2)
      : null;
  const equityMultiplier =
    totalEquity > 0 && totalAssets > 0
      ? numeralScript === 'bn'
        ? toBanglaDigits((totalAssets / totalEquity).toFixed(2))
        : (totalAssets / totalEquity).toFixed(2)
      : null;
  const roePct =
    totalEquity > 0 && netProfit !== 0
      ? numeralScript === 'bn'
        ? toBanglaDigits(`${((netProfit / totalEquity) * 100).toFixed(1)}%`)
        : `${((netProfit / totalEquity) * 100).toFixed(1)}%`
      : '—';

  const hasMarginMix = revenue > 0;
  const hasCapitalMix = totalAssets > 0 && (totalEquity > 0 || totalLiabilities > 0);
  const opMarginShare = hasMarginMix ? clampPct(operatingProfit, revenue) : 0;
  const costShare = hasMarginMix ? Math.max(0, 100 - opMarginShare) : 0;

  const capitalBase = totalEquity + totalLiabilities;
  const equityShare = hasCapitalMix ? clampPct(totalEquity, capitalBase) : 0;
  const liabilityShare = hasCapitalMix ? Math.max(0, 100 - equityShare) : 0;

  const netMarginPositive = netProfitPoisha > 0n;
  const workingCapitalPositive = workingCapitalPoisha >= 0n;

  return (
    <section
      aria-labelledby="cfo-intelligence-heading"
      className="ql-apple-card overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="ql-terra-eyebrow">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span>{L('CFO & CFA Financial Intelligence', 'সিএফও ও সিএফএ আর্থিক বিশ্লেষণ')}</span>
          </div>
          <h2
            id="cfo-intelligence-heading"
            className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
          >
            {L('Profitability margins, DuPont ROE & liquidity ratios', 'মুনাফার হার, ডুপন্ট আরওই এবং তারল্য অনুপাত')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/app/reports?report=CORPORATE_TAX" className="ql-btn ql-btn-sm ql-btn-secondary">
            {L('s.163 Tax Schedule', 'ধারা ১৬৩ কর তফসিল')}
          </Link>
          <Link to="/app/reports?report=CFO_ANALYTICS" className="ql-btn ql-btn-sm ql-btn-primary">
            {L('Open CFO Studio', 'সিএফও স্টুডিও খুলুন')} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid border-b border-ql-border sm:grid-cols-2 lg:grid-cols-4">
        <div className="p-5 transition-colors hover:bg-ql-surface-muted/45">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Gross & Operating Margin', 'মোট ও পরিচালন মার্জিন')}
            </p>
            {hasMarginMix ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                  operatingProfitPoisha >= 0n
                    ? 'bg-ql-accent-soft text-ql-accent'
                    : 'bg-ql-danger-soft text-ql-danger'
                }`}
              >
                {operatingProfitPoisha >= 0n ? L('Positive', 'ইতিবাচক') : L('Deficit', 'ঘাটতি')}
              </span>
            ) : null}
          </div>
          <p className="ql-money mt-2.5 text-[22px] font-bold leading-tight text-ql-ink">
            {formatPct(grossProfit, revenue, numeralScript)}{' '}
            <span className="text-[14px] font-semibold text-ql-ink-muted">
              / {formatPct(operatingProfit, revenue, numeralScript)}
            </span>
          </p>
          <p className="mt-2 text-[12px] leading-5 text-ql-ink-muted">
            {L(`Period revenue: ${money(revenuePoisha)}`, `মোট রাজস্ব: ${money(revenuePoisha)}`)}
          </p>
        </div>

        <div className="border-t border-ql-border p-5 transition-colors hover:bg-ql-surface-muted/45 sm:border-t-0 sm:border-l">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Net Margin & ROE', 'নিট মার্জিন ও আরওই')}
            </p>
            {netProfitPoisha !== 0n ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                  netMarginPositive
                    ? 'bg-ql-accent-soft text-ql-accent'
                    : 'bg-ql-warning-soft text-ql-warning'
                }`}
              >
                {netMarginPositive ? L('Profitable', 'লাভজনক') : L('Loss', 'ক্ষতি')}
              </span>
            ) : null}
          </div>
          <p className="ql-money mt-2.5 text-[22px] font-bold leading-tight text-ql-ink">
            {formatPct(netProfit, revenue, numeralScript)}{' '}
            <span className="text-[14px] font-semibold text-ql-ink-muted">/ {roePct}</span>
          </p>
          <p className="mt-2 text-[12px] leading-5 text-ql-ink-muted">
            {assetTurnover && equityMultiplier
              ? L(
                  `Turnover ${assetTurnover}x · Leverage ${equityMultiplier}x`,
                  `টার্নওভার ${assetTurnover}x · লিভারেজ ${equityMultiplier}x`,
                )
              : L('Post revenue & equity balances for DuPont', 'ডুপন্টের জন্য রাজস্ব ও ইকুইটি পোস্ট করুন')}
          </p>
        </div>

        <div className="border-t border-ql-border p-5 transition-colors hover:bg-ql-surface-muted/45 lg:border-t-0 lg:border-l">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Quick Liquidity & Net WC', 'তারল্য ও কার্যকরী মূলধন')}
            </p>
            <span
              className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                workingCapitalPositive
                  ? 'bg-ql-accent-soft text-ql-accent'
                  : 'bg-ql-warning-soft text-ql-warning'
              }`}
            >
              {workingCapitalPositive ? L('Covered', 'সুরক্ষিত') : L('Tight', 'চাপে')}
            </span>
          </div>
          <p className="ql-money mt-2.5 text-[22px] font-bold leading-tight text-ql-ink">
            {formatRatio(liquidNumerator, liquidDenominator, numeralScript)}
          </p>
          <p className="mt-2 text-[12px] leading-5 text-ql-ink-muted">
            {L(
              `Net WC (Cash + AR − AP): ${money(workingCapitalPoisha, { sign: true })}`,
              `কার্যকরী মূলধন: ${money(workingCapitalPoisha, { sign: true })}`,
            )}
          </p>
        </div>

        <div className="border-t border-ql-border p-5 transition-colors hover:bg-ql-surface-muted/45 sm:border-l lg:border-t-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-ql-ink-muted">
              {L('Debt / Equity & s.163 Floor', 'ঋণ/ইকুইটি ও ধারা ১৬৩ ফ্লোর')}
            </p>
            <span className="rounded-full bg-ql-sand px-2 py-0.5 text-[12px] font-semibold text-ql-sand-ink">
              {L('ITA 2023', 'আয়কর ২০২৩')}
            </span>
          </div>
          <p className="ql-money mt-2.5 text-[22px] font-bold leading-tight text-ql-ink">
            {formatRatio(totalLiabilities, totalEquity, numeralScript)}
          </p>
          <p className="mt-2 text-[12px] leading-5 text-ql-ink-muted">
            {L(
              `0.60% s.163 turnover floor: ${money(sec163FloorPoisha)}`,
              `ধারা ১৬৩ (০.৬০%) ন্যূনতম কর: ${money(sec163FloorPoisha)}`,
            )}
          </p>
        </div>
      </div>

      {hasMarginMix || hasCapitalMix ? (
        <div className="grid gap-5 border-b border-ql-border bg-ql-surface-muted/35 px-5 py-4 sm:px-6 md:grid-cols-2">
          <div>
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-ql-ink">
                {L('Operating cost vs. margin mix', 'পরিচালন ব্যয় বনাম মার্জিন')}
              </span>
              <span className="ql-num font-semibold text-ql-ink-muted">
                {hasMarginMix
                  ? `${formatCount(opMarginShare, numeralScript)}% ${L('operating margin', 'পরিচালন মুনাফা')}`
                  : L('No period revenue yet', 'এখনো রাজস্ব পোস্ট হয়নি')}
              </span>
            </div>
            <div
              className="mt-2 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-ql-border/70"
              role="img"
              aria-label={L('Revenue cost and operating margin proportion bar', 'রাজস্ব ব্যয় ও পরিচালন মার্জিন অনুপাত')}
            >
              {hasMarginMix ? (
                <>
                  <div
                    className="h-full bg-ql-brand transition-all duration-300"
                    style={{ width: `${costShare}%` }}
                  />
                  {opMarginShare > 0 ? (
                    <div
                      className="h-full bg-ql-accent transition-all duration-300"
                      style={{ width: `${opMarginShare}%` }}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ql-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ql-brand" aria-hidden="true" />
                {L('Costs & opex', 'ব্যয় ও পরিচালন')}: {hasMarginMix ? `${formatCount(costShare, numeralScript)}%` : '—'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ql-accent" aria-hidden="true" />
                {L('Operating profit', 'পরিচালন মুনাফা')}: {hasMarginMix ? `${formatCount(opMarginShare, numeralScript)}%` : '—'}
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-ql-ink">
                {L('Capital structure (Equity vs. Liabilities)', 'মূলধন কাঠামো (ইকুইটি বনাম দায়)')}
              </span>
              <span className="ql-num font-semibold text-ql-ink-muted">
                {hasCapitalMix
                  ? `${formatCount(equityShare, numeralScript)}% ${L('equity', 'ইকুইটি')}`
                  : L('Balance sheet pending', 'উদ্বৃত্তপত্র অপেক্ষমাণ')}
              </span>
            </div>
            <div
              className="mt-2 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-ql-border/70"
              role="img"
              aria-label={L('Equity vs liabilities proportion bar', 'ইকুইটি বনাম দায় অনুপাত')}
            >
              {hasCapitalMix ? (
                <>
                  {equityShare > 0 ? (
                    <div
                      className="h-full bg-ql-accent transition-all duration-300"
                      style={{ width: `${equityShare}%` }}
                    />
                  ) : null}
                  {liabilityShare > 0 ? (
                    <div
                      className="h-full bg-ql-warning transition-all duration-300"
                      style={{ width: `${liabilityShare}%` }}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ql-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ql-accent" aria-hidden="true" />
                {L('Equity', 'ইকুইটি')}: {hasCapitalMix ? money(totalEquityPoisha) : '—'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-ql-warning" aria-hidden="true" />
                {L('Liabilities', 'দায়')}: {hasCapitalMix ? money(totalLiabilitiesPoisha) : '—'}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[12px] text-ql-ink-muted sm:px-6">
        <span className="inline-flex items-center gap-2">
          <TrendingUp size={14} className="shrink-0 text-ql-accent" aria-hidden="true" />
          {L(
            'DuPont 3-step breakdown, common-size vertical statements, and working capital days are available inside CFO Studio.',
            'ডুপন্ট ৩-ধাপ বিশ্লেষণ, কমন-সাইজ বিবরণী এবং ক্যাশ সাইকেল বিশ্লেষণ সিএফও স্টুডিওতে পাবেন।',
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-ql-sand px-2.5 py-0.5 text-[12px] font-semibold text-ql-sand-ink">
          <Scale size={13} aria-hidden="true" /> {L('Management accounts — unaudited', 'ব্যবস্থাপনা হিসাব · অনিরীক্ষিত')}
        </span>
      </div>
    </section>
  );
}
