import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Landmark,
  Receipt,
  Sparkles,
} from 'lucide-react';
import { formatCount, formatDate, formatPoishaCompact, toBanglaDigits } from '../../core/money';
import type { SalesDocumentSummary } from '../../sales/api';
import type { PurchaseDocumentSummary } from '../../purchases/api';
import type { ExperienceMode } from '../../core/storage/preferences';
import type { TreasuryLiability } from '../../treasury/api';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';

export interface DashboardVatSummary {
  outputVatPoisha: bigint;
  inputVatClaimablePoisha: bigint;
  netPayablePoisha: bigint;
  excessInputPoisha: bigint;
  exceptions: number;
  zeroVariance: boolean;
  reviewStatus: string;
}

interface DayPoint {
  date: string;
  label: string;
  shortLabel: string;
  inflowPoisha: bigint;
  outflowPoisha: bigint;
}

function shortChartDate(date: string, locale: 'en-BD' | 'bn-BD', numeralScript: 'latin' | 'bn'): string {
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  if (locale === 'bn-BD') {
    const monthsBn = ['জানু', 'ফেব', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুল', 'আগ', 'সেপ', 'অক্টো', 'নভে', 'ডিসে'];
    return `${toBanglaDigits(String(d.getDate()))} ${monthsBn[d.getMonth()]}`;
  }
  const text = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return numeralScript === 'bn' ? toBanglaDigits(text) : text;
}

function buildDailyFlowPoints(
  sales: readonly SalesDocumentSummary[],
  purchases: readonly PurchaseDocumentSummary[],
  locale: 'en-BD' | 'bn-BD',
  numeralScript: 'latin' | 'bn',
): DayPoint[] {
  const byDate = new Map<string, { inflow: bigint; outflow: bigint }>();

  for (const doc of sales) {
    const entry = byDate.get(doc.docDate) ?? { inflow: 0n, outflow: 0n };
    entry.inflow += BigInt(doc.grossPoisha || '0');
    byDate.set(doc.docDate, entry);
  }

  for (const doc of purchases) {
    const entry = byDate.get(doc.docDate) ?? { inflow: 0n, outflow: 0n };
    entry.outflow += BigInt(doc.grossPoisha || '0');
    byDate.set(doc.docDate, entry);
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8)
    .map(([date, sums]) => ({
      date,
      label: formatDate(date, locale),
      shortLabel: shortChartDate(date, locale, numeralScript),
      inflowPoisha: sums.inflow,
      outflowPoisha: sums.outflow,
    }));
}

function smoothSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.x + next.x) / 2;
    path += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
  }
  return path;
}

function formatAxisCompact(poisha: bigint, locale: 'en-BD' | 'bn-BD', numeralScript: 'latin' | 'bn'): string {
  const raw = formatPoishaCompact(poisha, locale);
  return numeralScript === 'bn' && locale !== 'bn-BD' ? toBanglaDigits(raw) : raw;
}

export function CashFlowActivityCard({
  salesDocs,
  purchaseDocs,
  money,
  locale,
  numeralScript,
  experienceMode,
  L,
  canCreate = true,
  canViewReports = true,
}: {
  salesDocs: readonly SalesDocumentSummary[];
  purchaseDocs: readonly PurchaseDocumentSummary[];
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  locale: 'en-BD' | 'bn-BD';
  numeralScript: 'latin' | 'bn';
  experienceMode: ExperienceMode;
  L: (en: string, bn: string) => string;
  canCreate?: boolean;
  canViewReports?: boolean;
}) {
  const chartId = useId().replace(/:/g, '');
  const [scope, setScope] = useState<'ALL' | 'POSTED'>('ALL');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const filteredSales = useMemo(
    () =>
      salesDocs.filter((doc) =>
        scope === 'POSTED' ? doc.status === 'POSTED' : doc.status !== 'REVERSED',
      ),
    [salesDocs, scope],
  );

  const filteredPurchases = useMemo(
    () =>
      purchaseDocs.filter((doc) =>
        scope === 'POSTED' ? doc.status === 'POSTED' : doc.status !== 'REVERSED',
      ),
    [purchaseDocs, scope],
  );

  const flowPoints = useMemo(
    () => buildDailyFlowPoints(filteredSales, filteredPurchases, locale, numeralScript),
    [filteredPurchases, filteredSales, locale, numeralScript],
  );

  const totalSales = useMemo(
    () => filteredSales.reduce((sum, d) => sum + BigInt(d.grossPoisha || '0'), 0n),
    [filteredSales],
  );
  const totalPurchases = useMemo(
    () => filteredPurchases.reduce((sum, d) => sum + BigInt(d.grossPoisha || '0'), 0n),
    [filteredPurchases],
  );
  const netMovement = totalSales - totalPurchases;
  const docCount = filteredSales.length + filteredPurchases.length;

  const chartGeometry = useMemo(() => {
    const width = 680;
    const height = 212;
    const inset = { top: 18, right: 20, bottom: 32, left: 76 };
    const plotWidth = width - inset.left - inset.right;
    const plotHeight = height - inset.top - inset.bottom;

    if (flowPoints.length === 0) {
      return {
        width,
        height,
        inset,
        plotWidth,
        plotHeight,
        maxVal: 0n,
        inflowPath: '',
        areaPath: '',
        outflowPath: '',
        coords: [] as Array<{ x: number; yIn: number; yOut: number; point: DayPoint }>,
      };
    }

    const rawMax = flowPoints.reduce((max, p) => {
      const m = p.inflowPoisha > p.outflowPoisha ? p.inflowPoisha : p.outflowPoisha;
      return m > max ? m : max;
    }, 100n);
    const maxVal = rawMax > 0n ? rawMax : 100n;

    const coords = flowPoints.map((point, idx) => {
      const x =
        flowPoints.length === 1
          ? inset.left + plotWidth / 2
          : inset.left + (idx * plotWidth) / (flowPoints.length - 1);
      const inRatio = Number((point.inflowPoisha * 1000n) / maxVal) / 1000;
      const outRatio = Number((point.outflowPoisha * 1000n) / maxVal) / 1000;
      const yIn = inset.top + plotHeight - Math.min(1, Math.max(0, inRatio)) * plotHeight;
      const yOut = inset.top + plotHeight - Math.min(1, Math.max(0, outRatio)) * plotHeight;
      return { x, yIn, yOut, point };
    });

    const inflowPath = smoothSvgPath(coords.map((c) => ({ x: c.x, y: c.yIn })));
    const outflowPath = smoothSvgPath(coords.map((c) => ({ x: c.x, y: c.yOut })));
    const last = coords[coords.length - 1];
    const first = coords[0];
    const baseline = inset.top + plotHeight;
    const areaPath =
      coords.length > 1
        ? `${inflowPath} L ${last.x} ${baseline} L ${first.x} ${baseline} Z`
        : '';

    return {
      width,
      height,
      inset,
      plotWidth,
      plotHeight,
      maxVal,
      inflowPath,
      areaPath,
      outflowPath,
      coords,
    };
  }, [flowPoints]);

  const activeIdx =
    selectedIndex !== null && chartGeometry.coords[selectedIndex] ? selectedIndex : null;
  const activeCoord = activeIdx !== null ? chartGeometry.coords[activeIdx] : null;
  const latestCoord =
    chartGeometry.coords.length > 0 ? chartGeometry.coords[chartGeometry.coords.length - 1] : null;

  return (
    <section
      aria-labelledby="cashflow-pulse-heading"
      className="ql-terra-cash-panel flex h-full flex-col justify-between overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6 sm:pt-6">
        <div className="min-w-0">
          <p
            className={`inline-flex items-center gap-2 text-[12px] font-bold text-[#9fc3c8] [.hc_&]:text-ql-ink-muted ${
              locale === 'bn-BD' ? '' : 'uppercase tracking-[0.11em]'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#4ad8c5] [.hc_&]:bg-ql-accent" aria-hidden="true" />
            <span>
              {experienceMode === 'guided'
                ? L('Money coming in vs. going out', 'ব্যবসায় আয় বনাম ব্যয়ের প্রবাহ')
                : L('Commercial & cash pulse', 'বাণিজ্যিক ও নগদ প্রবাহ')}
            </span>
          </p>
          <h2
            id="cashflow-pulse-heading"
            className={`mt-1.5 text-[25px] leading-[1.08] text-white [.hc_&]:text-ql-ink sm:text-[29px] ${
              locale === 'bn-BD'
                ? 'font-bangla font-bold tracking-normal'
                : 'font-serif font-normal tracking-[-0.015em]'
            }`}
          >
            {L('Cash & commercial pulse', 'নগদ ও বাণিজ্যিক প্রবাহ')}
          </h2>
          <p className="mt-1.5 text-[12.5px] text-[#a7c0c8] [.hc_&]:text-ql-ink-muted">
            {L(
              'Sales inflow and supplier outflow across recent documents.',
              'সাম্প্রতিক বিক্রয় চালান ও সরবরাহকারী বিলের তুলনামূলক প্রবাহ।',
            )}
          </p>
        </div>

        <div
          role="group"
          aria-label={L('Document status scope', 'নথির অবস্থা')}
          className="inline-flex items-center gap-0.5 rounded-[8px] border border-white/15 bg-black/15 p-[3px] [.hc_&]:border-ql-border-strong [.hc_&]:bg-ql-surface-muted"
        >
          {(
            [
              { key: 'ALL', en: 'All active', bn: 'সব সক্রিয়' },
              { key: 'POSTED', en: 'Posted', bn: 'পোস্টকৃত' },
            ] as const
          ).map((opt) => {
            const active = scope === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setScope(opt.key);
                  setSelectedIndex(null);
                }}
                className={`min-h-8 rounded-[5px] px-2.5 py-1 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ad8c5] ${
                  active
                    ? 'border border-white/15 bg-white/15 text-white [.hc_&]:border-ql-border-strong [.hc_&]:bg-ql-surface [.hc_&]:text-ql-ink'
                    : 'text-[#a1bac3] hover:text-white [.hc_&]:text-ql-ink-muted [.hc_&]:hover:text-ql-ink'
                }`}
              >
                {L(opt.en, opt.bn)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-3 px-5 sm:px-6">
        <div>
          <p
            className={`text-[12px] font-bold text-[#89a9b2] [.hc_&]:text-ql-ink-muted ${
              locale === 'bn-BD' ? '' : 'uppercase tracking-[0.1em]'
            }`}
          >
            {L('Net commercial movement', 'নিট বাণিজ্যিক প্রবাহ')}
          </p>
          <p className="ql-num ql-money mt-1 text-[27px] font-bold leading-none tracking-[-0.03em] text-white [.hc_&]:text-ql-ink sm:text-[31px]">
            {netMovement === 0n ? money(0n) : money(netMovement, { sign: true })}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 pb-0.5 text-[12px] text-[#adc4c9] [.hc_&]:text-ql-ink-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4ad8c5] [.hc_&]:bg-ql-accent" aria-hidden="true" />
          <span>
            {L(
              `Based on ${formatCount(docCount, numeralScript)} document(s)`,
              `সাম্প্রতিক ${formatCount(docCount, numeralScript)}টি নথির ভিত্তিতে`,
            )}
          </span>
        </div>
      </div>

      <div className="mt-4 flex-1 px-4 sm:px-5">
        {flowPoints.length > 0 ? (
          <div className="relative select-none">
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="block h-auto w-full overflow-visible focus-visible:outline-none"
              role="img"
              tabIndex={0}
              aria-label={L(
                'Sales inflow and supplier outflow chart. Use left and right arrow keys to inspect a date.',
                'বিক্রয় আয় ও ক্রয় ব্যয়ের চার্ট। তারিখ দেখতে বাম ও ডান তীর কী ব্যবহার করুন।',
              )}
              onPointerMove={(event) => {
                if (chartGeometry.coords.length === 0) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const svgX = ((event.clientX - rect.left) / rect.width) * chartGeometry.width;
                const ratio = Math.max(
                  0,
                  Math.min(1, (svgX - chartGeometry.inset.left) / chartGeometry.plotWidth),
                );
                setSelectedIndex(Math.round(ratio * (chartGeometry.coords.length - 1)));
              }}
              onPointerLeave={() => setSelectedIndex(null)}
              onFocus={() => {
                if (chartGeometry.coords.length > 0) {
                  setSelectedIndex(chartGeometry.coords.length - 1);
                }
              }}
              onBlur={() => setSelectedIndex(null)}
              onKeyDown={(event) => {
                if (chartGeometry.coords.length === 0) return;
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  const dir = event.key === 'ArrowRight' ? 1 : -1;
                  setSelectedIndex((curr) =>
                    Math.max(0, Math.min(chartGeometry.coords.length - 1, (curr ?? 0) + dir)),
                  );
                } else if (event.key === 'Escape') {
                  setSelectedIndex(null);
                }
              }}
            >
              <defs>
                <linearGradient id={`cashflow-area-${chartId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#43d6c1" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="#43d6c1" stopOpacity="0" />
                </linearGradient>
              </defs>

              {[0, 1, 2, 3, 4].map((step) => {
                const tickVal = (chartGeometry.maxVal * BigInt(4 - step)) / 4n;
                const yPos = chartGeometry.inset.top + (chartGeometry.plotHeight / 4) * step;
                return (
                  <g key={step}>
                    <line
                      x1={chartGeometry.inset.left}
                      x2={chartGeometry.width - chartGeometry.inset.right}
                      y1={yPos}
                      y2={yPos}
                      stroke="currentColor"
                      className="text-white/15 [.hc_&]:text-ql-border"
                      strokeWidth="1"
                    />
                    <text
                      x={chartGeometry.inset.left - 10}
                      y={yPos + 4}
                      textAnchor="end"
                      fill="currentColor"
                      fontSize="12"
                      className="ql-num text-[#a0b8c0] [.hc_&]:text-ql-ink-muted"
                    >
                      {formatAxisCompact(tickVal, locale, numeralScript)}
                    </text>
                  </g>
                );
              })}

              {chartGeometry.coords.map((coord, idx) => {
                const total = chartGeometry.coords.length;
                const showLabel =
                  total <= 5 || idx === 0 || idx === total - 1 || idx % 2 === 0;
                if (!showLabel) return null;
                return (
                  <text
                    key={coord.point.date}
                    x={coord.x}
                    y={chartGeometry.height - 6}
                    textAnchor={
                      total > 1 && idx === 0
                        ? 'start'
                        : total > 1 && idx === total - 1
                          ? 'end'
                          : 'middle'
                    }
                    fill="currentColor"
                    fontSize="12"
                    className={
                      activeIdx === idx
                        ? 'font-semibold text-white [.hc_&]:text-ql-ink'
                        : 'text-[#a0b8c0] [.hc_&]:text-ql-ink-muted'
                    }
                  >
                    {coord.point.shortLabel}
                  </text>
                );
              })}

              {chartGeometry.areaPath ? (
                <path d={chartGeometry.areaPath} fill={`url(#cashflow-area-${chartId})`} />
              ) : null}

              {chartGeometry.outflowPath ? (
                <path
                  d={chartGeometry.outflowPath}
                  fill="none"
                  stroke="#a4bdc9"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray="5 4"
                  className="[.hc_&]:stroke-ql-ink-muted"
                />
              ) : null}

              {chartGeometry.inflowPath ? (
                <>
                  <path
                    d={chartGeometry.inflowPath}
                    fill="none"
                    stroke="#4ad8c5"
                    strokeOpacity="0.2"
                    strokeWidth="6"
                    strokeLinecap="round"
                    className="[.hc_&]:hidden"
                  />
                  <path
                    d={chartGeometry.inflowPath}
                    fill="none"
                    stroke="#4ad8c5"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    className="[.hc_&]:stroke-ql-accent"
                  />
                </>
              ) : null}

              {activeCoord ? (
                <g>
                  <line
                    x1={activeCoord.x}
                    x2={activeCoord.x}
                    y1={chartGeometry.inset.top}
                    y2={chartGeometry.inset.top + chartGeometry.plotHeight}
                    stroke="#b8d7d7"
                    strokeOpacity="0.5"
                    strokeDasharray="3 4"
                    className="[.hc_&]:stroke-ql-border-strong"
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.yOut}
                    r="4.5"
                    fill="#0b2d45"
                    stroke="#b4cbd2"
                    strokeWidth="2"
                    className="[.hc_&]:fill-ql-surface [.hc_&]:stroke-ql-ink-muted"
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.yIn}
                    r="5.5"
                    fill="#0b2d45"
                    stroke="#4ad8c5"
                    strokeWidth="2.5"
                    className="[.hc_&]:fill-ql-surface [.hc_&]:stroke-ql-accent"
                  />
                </g>
              ) : latestCoord ? (
                <g>
                  <circle
                    cx={latestCoord.x}
                    cy={latestCoord.yOut}
                    r="3.5"
                    fill="#0b2d45"
                    stroke="#a4bdc9"
                    strokeWidth="2"
                    className="[.hc_&]:fill-ql-surface [.hc_&]:stroke-ql-ink-muted"
                  />
                  <circle
                    cx={latestCoord.x}
                    cy={latestCoord.yIn}
                    r="4.5"
                    fill="#4ad8c5"
                    stroke="#0b2d45"
                    strokeWidth="2"
                    className="[.hc_&]:fill-ql-accent [.hc_&]:stroke-ql-surface"
                  />
                </g>
              ) : null}
            </svg>

            {activeCoord ? (
              <div
                className="pointer-events-none absolute top-0 z-10 w-[196px] max-w-[calc(100%-8px)] -translate-x-1/2 rounded-ql-control border border-white/15 bg-[#0f364e] px-3 py-2.5 shadow-lg [.hc_&]:border-ql-border-strong [.hc_&]:bg-ql-surface [.hc_&]:text-ql-ink"
                style={{
                  left: `clamp(102px, ${(activeCoord.x / chartGeometry.width) * 100}%, calc(100% - 102px))`,
                }}
              >
                <p className="mb-1.5 text-[12px] font-bold text-[#a1c2c5] [.hc_&]:text-ql-ink-muted">
                  {activeCoord.point.label}
                </p>
                <div className="flex items-center justify-between gap-4 text-[12px] text-white/80 [.hc_&]:text-ql-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#4ad8c5] [.hc_&]:bg-ql-accent" />
                    {L('Sales', 'বিক্রয়')}
                  </span>
                  <span className="ql-money font-bold text-white [.hc_&]:text-ql-ink">
                    {money(activeCoord.point.inflowPoisha)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-4 text-[12px] text-white/80 [.hc_&]:text-ql-ink-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#a4bdc9] [.hc_&]:bg-ql-ink-muted" />
                    {L('Bills', 'ক্রয় বিল')}
                  </span>
                  <span className="ql-money font-bold text-white [.hc_&]:text-ql-ink">
                    {money(activeCoord.point.outflowPoisha)}
                  </span>
                </div>
              </div>
            ) : null}

            {activeCoord ? (
              <span className="sr-only" aria-live="polite">
                {`${activeCoord.point.label}: ${L('Sales', 'বিক্রয়')} ${money(activeCoord.point.inflowPoisha)}, ${L('Bills', 'ক্রয় বিল')} ${money(activeCoord.point.outflowPoisha)}`}
              </span>
            ) : null}
          </div>
        ) : (
          <div className="flex min-h-[175px] flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-white/15 bg-white/[0.04] px-5 py-6 text-[13px] [.hc_&]:border-ql-border-strong [.hc_&]:bg-ql-surface-muted">
            <div className="flex items-center gap-3">
              <Sparkles size={18} className="shrink-0 text-[#4ad8c5] [.hc_&]:text-ql-accent" aria-hidden="true" />
              <p className="max-w-md text-[#b8cfd5] [.hc_&]:text-ql-ink-muted">
                {scope === 'POSTED'
                  ? L(
                      'No posted sales or purchase documents yet. Switch to "All active" to preview draft commercial flow.',
                      'এখনো কোনো পোস্টকৃত বিক্রয় বা ক্রয় নথি নেই। খসড়া প্রবাহ দেখতে "সব সক্রিয়" নির্বাচন করুন।',
                    )
                  : L(
                      'Your live cash flow curve will appear automatically as soon as you record an invoice or supplier bill.',
                      'আপনার প্রথম চালান বা ক্রয় বিল তৈরি করার সাথে সাথেই এখানে নগদ প্রবাহের চিত্র দেখা যাবে।',
                    )}
              </p>
            </div>
            {canCreate && scope === 'ALL' ? (
              <Link
                to="/app/sales?new=1"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-ql-control bg-[#4ad8c5] px-3.5 py-1.5 text-[12.5px] font-bold text-[#042222] transition-colors hover:bg-[#6ae5d4] [.hc_&]:bg-ql-brand [.hc_&]:text-ql-brand-ink"
              >
                {L('Create first invoice', 'প্রথম চালান তৈরি করুন')}
              </Link>
            ) : null}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-4 text-[12.5px] [.hc_&]:border-ql-border sm:px-6">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-2 text-[#aac1c6] [.hc_&]:text-ql-ink-muted">
            <span className="h-0.5 w-4 rounded-full bg-[#4ad8c5] [.hc_&]:bg-ql-accent" aria-hidden="true" />
            <span>{L('Sales in', 'বিক্রয় আয়')}</span>
            <strong className="ql-money font-semibold text-[#edf6f4] [.hc_&]:text-ql-ink">
              {money(totalSales)}
            </strong>
          </div>
          <div className="flex items-center gap-2 text-[#aac1c6] [.hc_&]:text-ql-ink-muted">
            <span
              className="h-0.5 w-4 border-t-2 border-dashed border-[#a4bdc9] [.hc_&]:border-ql-ink-muted"
              aria-hidden="true"
            />
            <span>{L('Purchases out', 'ক্রয় ব্যয়')}</span>
            <strong className="ql-money font-semibold text-[#edf6f4] [.hc_&]:text-ql-ink">
              {money(totalPurchases)}
            </strong>
          </div>
        </div>
        <Link
          to={canViewReports ? '/app/reports' : '/app/sales'}
          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#d1e5e2] transition-colors hover:text-[#6de7d3] [.hc_&]:text-ql-brand [.hc_&]:hover:underline"
        >
          <span>{canViewReports ? L('View reports', 'রিপোর্ট দেখুন') : L('Open sales', 'বিক্রয় খুলুন')}</span>
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export function RecentCommercialActivityCard({
  salesDocs,
  purchaseDocs,
  money,
  locale,
  numeralScript,
  L,
  canCreate = true,
}: {
  salesDocs: readonly SalesDocumentSummary[];
  purchaseDocs: readonly PurchaseDocumentSummary[];
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  locale: 'en-BD' | 'bn-BD';
  numeralScript: 'latin' | 'bn';
  L: (en: string, bn: string) => string;
  canCreate?: boolean;
}) {
  const [filter, setFilter] = useState<'ALL' | 'SALE' | 'PURCHASE'>('ALL');

  const recentFeed = useMemo(() => {
    const combined = [
      ...salesDocs.map((doc) => ({
        id: `sale-${doc.id}`,
        kind: 'SALE' as const,
        date: doc.docDate,
        party: locale === 'bn-BD' && doc.partyNameBn ? doc.partyNameBn : doc.partyNameEn,
        ref: doc.documentNo || L('Draft invoice', 'খসড়া চালান'),
        amountPoisha: BigInt(doc.grossPoisha || '0'),
        status: doc.status,
        href: '/app/sales?tab=INVOICES',
      })),
      ...purchaseDocs.map((doc) => ({
        id: `pur-${doc.id}`,
        kind: 'PURCHASE' as const,
        date: doc.docDate,
        party: locale === 'bn-BD' && doc.partyNameBn ? doc.partyNameBn : doc.partyNameEn,
        ref: doc.documentNo || doc.supplierInvoiceNo || L('Draft bill', 'খসড়া বিল'),
        amountPoisha: BigInt(doc.grossPoisha || '0'),
        status: doc.status,
        href: '/app/purchases?tab=BILLS',
      })),
    ];
    const sorted = combined.sort((a, b) => b.date.localeCompare(a.date));
    if (filter === 'SALE') return sorted.filter((item) => item.kind === 'SALE').slice(0, 5);
    if (filter === 'PURCHASE') return sorted.filter((item) => item.kind === 'PURCHASE').slice(0, 5);
    return sorted.slice(0, 5);
  }, [L, filter, locale, purchaseDocs, salesDocs]);

  const statusToneClass = (status: string): string => {
    if (status === 'POSTED') return 'ql-badge-success';
    if (status === 'APPROVED') return 'ql-badge-brand';
    if (status === 'REVERSED') return 'ql-badge-danger';
    return 'bg-ql-sand text-ql-sand-ink';
  };

  return (
    <section
      aria-labelledby="recent-commercial-heading"
      className="ql-apple-card flex h-full flex-col overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <div className="ql-terra-eyebrow">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span>{L('Commercial ledger', 'বাণিজ্যিক খতিয়ান')}</span>
          </div>
          <h2
            id="recent-commercial-heading"
            className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
          >
            {L('Latest invoices & supplier bills', 'সাম্প্রতিক চালান ও সরবরাহকারীর বিল')}
          </h2>
        </div>
        <Link
          to={filter === 'PURCHASE' ? '/app/purchases?tab=BILLS' : '/app/sales?tab=INVOICES'}
          className="inline-flex items-center gap-1 pt-1 text-[12.5px] font-semibold text-ql-brand transition-colors hover:text-ql-accent"
        >
          <span>{filter === 'PURCHASE' ? L('View all bills', 'সব বিল দেখুন') : L('View all sales', 'সব চালান দেখুন')}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      <div
        role="tablist"
        aria-label={L('Filter recent commercial activity', 'সাম্প্রতিক লেনদেন ফিল্টার')}
        className="mt-4 flex gap-6 border-b border-ql-border px-5 sm:px-6"
      >
        {(
          [
            { key: 'ALL', en: 'All activity', bn: 'সব লেনদেন' },
            { key: 'SALE', en: 'Sales invoices', bn: 'বিক্রয় চালান' },
            { key: 'PURCHASE', en: 'Supplier bills', bn: 'ক্রয় বিল' },
          ] as const
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.key)}
              className={`relative pb-3 text-[12.5px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                active ? 'text-ql-ink' : 'text-ql-ink-muted hover:text-ql-ink'
              }`}
            >
              {L(tab.en, tab.bn)}
              {active ? (
                <span className="absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-t bg-ql-accent" />
              ) : null}
            </button>
          );
        })}
      </div>

      {recentFeed.length > 0 ? (
        <div className="flex-1 overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="bg-ql-surface-muted/70">
              <tr className="border-b border-ql-border text-[12px] font-semibold text-ql-ink-muted">
                <th className="py-2.5 pl-5 pr-3 sm:pl-6">{L('Counterparty', 'গ্রাহক / সরবরাহকারী')}</th>
                <th className="hidden py-2.5 px-3 sm:table-cell">{L('Reference', 'সূত্র নং')}</th>
                <th className="hidden py-2.5 px-3 md:table-cell">{L('Date', 'তারিখ')}</th>
                <th className="py-2.5 px-3 text-right">{L('Amount', 'পরিমাণ')}</th>
                <th className="py-2.5 px-3">{L('Status', 'অবস্থা')}</th>
                <th className="w-8 py-2.5 pr-5 sm:pr-6" aria-label={L('Open', 'খুলুন')} />
              </tr>
            </thead>
            <tbody className="divide-y divide-ql-border/80">
              {recentFeed.map((item) => (
                <tr key={item.id} className="group transition-colors hover:bg-ql-surface-muted/55">
                  <td className="py-3 pl-5 pr-3 sm:pl-6">
                    <Link to={item.href} className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-[8px] ${
                          item.kind === 'SALE'
                            ? 'bg-ql-accent-soft text-ql-accent'
                            : 'bg-ql-sand text-ql-sand-ink'
                        }`}
                      >
                        {item.kind === 'SALE' ? (
                          <ArrowDownLeft size={14} aria-hidden="true" />
                        ) : (
                          <ArrowUpRight size={14} aria-hidden="true" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-ql-ink group-hover:text-ql-brand">
                          {item.party}
                        </span>
                        <span className="block truncate text-[12px] text-ql-ink-muted sm:hidden">
                          {item.ref} · {formatDate(item.date, locale)}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden py-3 px-3 text-[12.5px] font-medium text-ql-ink-muted sm:table-cell ql-num">
                    {item.ref}
                  </td>
                  <td className="hidden py-3 px-3 text-[12.5px] text-ql-ink-muted md:table-cell ql-num">
                    {formatDate(item.date, locale)}
                  </td>
                  <td
                    className={`ql-money py-3 px-3 text-right text-[13px] font-bold whitespace-nowrap ${
                      item.kind === 'SALE' ? 'text-ql-accent' : 'text-ql-ink'
                    }`}
                  >
                    {item.kind === 'SALE' ? '+' : '−'}
                    {money(item.amountPoisha)}
                  </td>
                  <td className="py-3 px-3">
                    <span className={`ql-badge ${statusToneClass(item.status)}`}>
                      {humanizeEnumLabel(item.status, locale)}
                    </span>
                  </td>
                  <td className="py-3 pr-5 text-right sm:pr-6">
                    <Link
                      to={item.href}
                      aria-label={`${item.ref} · ${item.party}`}
                      className="inline-flex text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-ql-accent"
                    >
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-5 py-10 text-center">
          <CheckCircle2 size={20} className="text-ql-accent" aria-hidden="true" />
          <p className="text-[13.5px] font-semibold text-ql-ink">
            {L('No commercial documents in this view yet', 'এই তালিকায় এখনো কোনো নথি নেই')}
          </p>
          <p className="max-w-sm text-[12.5px] text-ql-ink-muted">
            {L(
              'Invoices and supplier bills posted to your ledger appear here in chronological order.',
              'খতিয়ানে তৈরি হওয়া চালান ও সরবরাহকারীর বিল এখানে কালানুক্রমিকভাবে দেখা যাবে।',
            )}
          </p>
          {canCreate ? (
            <Link to="/app/sales?new=1" className="ql-btn ql-btn-sm ql-btn-secondary mt-2">
              {L('New sales invoice', 'নতুন বিক্রয় চালান')}
            </Link>
          ) : null}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-ql-border px-5 py-3 text-[12px] text-ql-ink-muted sm:px-6">
        <span>
          {L(
            `Showing ${formatCount(recentFeed.length, numeralScript)} recent ledger record(s)`,
            `সাম্প্রতিক ${formatCount(recentFeed.length, numeralScript)}টি লেনদেন প্রদর্শিত`,
          )}
        </span>
        <div className="flex items-center gap-3 font-semibold text-ql-brand">
          <Link to="/app/sales?tab=INVOICES" className="hover:text-ql-accent">
            {L('Sales', 'বিক্রয়')}
          </Link>
          <span className="text-ql-border-strong" aria-hidden="true">·</span>
          <Link to="/app/purchases?tab=BILLS" className="hover:text-ql-accent">
            {L('Purchases', 'ক্রয়')}
          </Link>
        </div>
      </div>
    </section>
  );
}

function nextStatutoryDeadlines(locale: 'en-BD' | 'bn-BD', L: (en: string, bn: string) => string) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  const makeNextDay = (targetDay: number) => {
    const targetMonth = day <= targetDay ? month : month + 1;
    const target = new Date(year, targetMonth, targetDay);
    const diffMs = target.getTime() - new Date(year, month, day).getTime();
    const daysLeft = Math.max(0, Math.round(diffMs / 86400000));
    const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
    return { daysLeft, formatted: formatDate(iso, locale) };
  };

  const vatDeadline = makeNextDay(15);
  const tdsDeadline = makeNextDay(20);

  return [
    {
      key: 'mushak-91',
      title: L('Mushak 9.1 Monthly VAT Return', 'মূসক ৯.১ মাসিক ভ্যাট রিটার্ন'),
      dueText: vatDeadline.formatted,
      daysLeft: vatDeadline.daysLeft,
      href: '/app/reports?report=VAT_RETURN_DRAFT',
    },
    {
      key: 'sec-177',
      title: L('ITA 2023 s.177 Withholding Return', 'ধারা ১৭৭ উৎসে কর রিটার্ন'),
      dueText: tdsDeadline.formatted,
      daysLeft: tdsDeadline.daysLeft,
      href: '/app/reports?report=WITHHOLDING_RETURN',
    },
  ];
}

export function BangladeshTaxRadarCard({
  vat,
  pendingTreasury,
  money,
  locale,
  numeralScript,
  experienceMode,
  L,
}: {
  vat: DashboardVatSummary | null;
  pendingTreasury: readonly TreasuryLiability[] | null;
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  locale: 'en-BD' | 'bn-BD';
  numeralScript: 'latin' | 'bn';
  experienceMode: ExperienceMode;
  L: (en: string, bn: string) => string;
}) {
  const unsettledVds = useMemo(
    () => (pendingTreasury ?? []).filter((e) => e.taxType === 'VDS').reduce((s, e) => s + BigInt(e.amountPoisha || '0'), 0n),
    [pendingTreasury],
  );
  const unsettledTds = useMemo(
    () => (pendingTreasury ?? []).filter((e) => e.taxType === 'TDS').reduce((s, e) => s + BigInt(e.amountPoisha || '0'), 0n),
    [pendingTreasury],
  );
  const totalTreasuryDue = useMemo(
    () => (pendingTreasury ?? []).reduce((s, e) => s + BigInt(e.amountPoisha || '0'), 0n),
    [pendingTreasury],
  );

  const deadlines = useMemo(() => nextStatutoryDeadlines(locale, L), [L, locale]);

  const outputVat = vat ? (vat.outputVatPoisha > 0n ? vat.outputVatPoisha : 0n) : 0n;
  const inputVat = vat ? (vat.inputVatClaimablePoisha > 0n ? vat.inputVatClaimablePoisha : 0n) : 0n;
  const treasuryDuePos = totalTreasuryDue > 0n ? totalTreasuryDue : 0n;
  const totalObligationScale = outputVat + inputVat + treasuryDuePos;

  const pctOf = (part: bigint) =>
    totalObligationScale > 0n ? Number((part * 1000n) / totalObligationScale) / 10 : 0;

  return (
    <section
      aria-labelledby="bd-tax-radar-heading"
      className="ql-apple-card flex h-full flex-col overflow-hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ql-border px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="ql-terra-eyebrow">
            <span className="ql-terra-diamond" aria-hidden="true" />
            <span>{L('Bangladesh NBR compliance radar', 'বাংলাদেশ এনবিআর কর ও ভ্যাট রাডার')}</span>
          </div>
          <h2
            id="bd-tax-radar-heading"
            className="mt-1.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
          >
            {L('VAT position, VDS/TDS treasury & due dates', 'ভ্যাট অবস্থা, উৎসে কর জমা ও আসন্ন তারিখ')}
          </h2>
          {experienceMode === 'guided' ? (
            <p className="mt-1 text-[12.5px] text-ql-ink-muted">
              {L(
                'See VAT collected from customers, input VAT you can reclaim, and tax waiting to be deposited to the government treasury.',
                'গ্রাহক থেকে সংগৃহীত ভ্যাট, ফেরতযোগ্য ইনপুট ভ্যাট এবং সরকারি কোষাগারে জমার অপেক্ষায় থাকা কর একসাথে দেখুন।',
              )}
            </p>
          ) : null}
        </div>
        <Link to="/app/compliance" className="ql-btn ql-btn-sm ql-btn-secondary">
          {L('Compliance calendar', 'কমপ্লায়েন্স ক্যালেন্ডার')} <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>

      <div className="grid border-b border-ql-border sm:grid-cols-2 lg:grid-cols-4">
        <div className="p-4 transition-colors hover:bg-ql-surface-muted/40 sm:p-5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">
            {L('Output VAT (Mushak 6.2)', 'আউটপুট ভ্যাট (মূসক ৬.২)')}
          </p>
          <p className="ql-money mt-2 text-[20px] font-bold leading-tight text-ql-ink">
            {vat ? money(vat.outputVatPoisha) : '—'}
          </p>
        </div>

        <div className="border-t border-ql-border p-4 transition-colors hover:bg-ql-surface-muted/40 sm:border-t-0 sm:border-l sm:p-5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">
            {L('Claimable Input VAT (s.46)', 'দাবিযোগ্য ইনপুট ভ্যাট')}
          </p>
          <p className="ql-money mt-2 text-[20px] font-bold leading-tight text-ql-accent">
            {vat ? money(vat.inputVatClaimablePoisha) : '—'}
          </p>
        </div>

        <div className="border-t border-ql-border p-4 transition-colors hover:bg-ql-surface-muted/40 sm:p-5 lg:border-t-0 lg:border-l">
          <p className="text-[12px] font-semibold text-ql-ink-muted">
            {L('Unsettled VDS + TDS', 'বকেয়া ভিডিএস ও টিডিএস')}
          </p>
          <p className="ql-money mt-2 text-[20px] font-bold leading-tight text-ql-warning">
            {pendingTreasury !== null ? money(totalTreasuryDue) : '—'}
          </p>
          {pendingTreasury !== null ? (
            <p className="mt-1.5 text-[12px] text-ql-ink-muted">
              {L(`VDS ${money(unsettledVds)} · TDS ${money(unsettledTds)}`, `ভিডিএস ${money(unsettledVds)} · টিডিএস ${money(unsettledTds)}`)}
            </p>
          ) : null}
        </div>

        <div className="border-t border-ql-border p-4 transition-colors hover:bg-ql-surface-muted/40 sm:border-l sm:p-5 lg:border-t-0">
          <p className="text-[12px] font-semibold text-ql-ink-muted">
            {L('Mushak 9.1 Net Payable', 'মূসক ৯.১ নিট প্রদেয়')}
          </p>
          <p className="ql-money mt-2 text-[20px] font-bold leading-tight text-ql-ink">
            {vat ? money(vat.netPayablePoisha) : '—'}
          </p>
          {vat ? (
            <p className="mt-1.5 flex items-center gap-1.5 text-[12px]">
              {vat.exceptions === 0 && vat.zeroVariance ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-ql-accent-soft px-2 py-0.5 font-semibold text-ql-accent">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  {L('Ledger agrees', 'খতিয়ানের সাথে মিলেছে')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-ql-warning-soft px-2 py-0.5 font-semibold text-ql-warning">
                  {L(`${formatCount(vat.exceptions, numeralScript)} item(s) to review`, `${formatCount(vat.exceptions, numeralScript)}টি বিষয় দেখুন`)}
                </span>
              )}
            </p>
          ) : null}
        </div>
      </div>

      {totalObligationScale > 0n ? (
        <div className="border-b border-ql-border bg-ql-surface-muted/35 px-5 py-3.5 sm:px-6">
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-ql-ink">
              {L('Tax exposure composition', 'কর ও ভ্যাট অনুপাত')}
            </span>
            <span className="ql-money font-semibold text-ql-ink-muted">
              {money(totalObligationScale)}
            </span>
          </div>
          <div
            className="mt-2 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-ql-border/70"
            role="img"
            aria-label={L('Tax obligation breakdown bar', 'কর ও ভ্যাট বিভাজন বার')}
          >
            {outputVat > 0n ? (
              <div
                className="h-full min-w-[4px] bg-ql-brand transition-all duration-300"
                style={{ width: `${pctOf(outputVat)}%` }}
              />
            ) : null}
            {inputVat > 0n ? (
              <div
                className="h-full min-w-[4px] bg-ql-accent transition-all duration-300"
                style={{ width: `${pctOf(inputVat)}%` }}
              />
            ) : null}
            {treasuryDuePos > 0n ? (
              <div
                className="h-full min-w-[4px] bg-ql-warning transition-all duration-300"
                style={{ width: `${pctOf(treasuryDuePos)}%` }}
              />
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-ql-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-ql-brand" aria-hidden="true" />
              {L('Output VAT', 'আউটপুট ভ্যাট')}: {formatCount(Math.round(pctOf(outputVat)), numeralScript)}%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-ql-accent" aria-hidden="true" />
              {L('Claimable input', 'দাবিযোগ্য ইনপুট')}: {formatCount(Math.round(pctOf(inputVat)), numeralScript)}%
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-ql-warning" aria-hidden="true" />
              {L('VDS & TDS due', 'বকেয়া ভিডিএস/টিডিএস')}: {formatCount(Math.round(pctOf(treasuryDuePos)), numeralScript)}%
            </span>
          </div>
        </div>
      ) : null}

      <div className="grid divide-y divide-ql-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
        {deadlines.map((item) => (
          <Link
            key={item.key}
            to={item.href}
            className="group flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-ql-surface-muted/55 sm:px-6"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-ql-accent-soft text-ql-accent">
                <CalendarClock size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-ql-ink group-hover:text-ql-brand">
                  {item.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-ql-ink-muted">
                  <span>{item.dueText}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${
                      item.daysLeft <= 3
                        ? 'bg-ql-danger-soft text-ql-danger'
                        : item.daysLeft <= 7
                          ? 'bg-ql-warning-soft text-ql-warning'
                          : 'bg-ql-accent-soft text-ql-accent'
                    }`}
                  >
                    {item.daysLeft === 0
                      ? L('Due today', 'আজই শেষ দিন')
                      : L(`In ${formatCount(item.daysLeft, numeralScript)} days`, `${formatCount(item.daysLeft, numeralScript)} দিন বাকি`)}
                  </span>
                </div>
              </div>
            </div>
            <ArrowRight
              size={15}
              className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent"
              aria-hidden="true"
            />
          </Link>
        ))}
      </div>

      {pendingTreasury && pendingTreasury.length > 0 ? (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-ql-border bg-ql-warning-soft/75 px-5 py-3 text-[12.5px] sm:px-6">
          <span className="flex items-center gap-2 font-medium text-ql-ink">
            <Landmark size={15} className="shrink-0 text-ql-warning" aria-hidden="true" />
            {L(
              `${formatCount(pendingTreasury.length, numeralScript)} withheld VDS/TDS deduction(s) ready to deposit via A-Challan / TR-6.`,
              `${formatCount(pendingTreasury.length, numeralScript)}টি উৎসে কর্তন করা ভিডিএস/টিডিএস এ-চালানের মাধ্যমে জমার জন্য প্রস্তুত।`,
            )}
          </span>
          <Link to="/app/treasury" className="inline-flex items-center gap-1 font-bold text-ql-brand hover:text-ql-accent hover:underline">
            <Receipt size={13} aria-hidden="true" /> {L('Open Treasury challans', 'ট্রেজারি চালান খুলুন')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
