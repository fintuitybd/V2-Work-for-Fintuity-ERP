import { useMemo, useState } from 'react';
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
import { formatCount, formatDate } from '../../core/money';
import type { SalesDocumentSummary } from '../../sales/api';
import type { PurchaseDocumentSummary } from '../../purchases/api';
import type { ExperienceMode } from '../../core/storage/preferences';
import type { TreasuryLiability } from '../../treasury/api';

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
  inflowPoisha: bigint;
  outflowPoisha: bigint;
}

function buildDailyFlowPoints(
  sales: readonly SalesDocumentSummary[],
  purchases: readonly PurchaseDocumentSummary[],
  locale: 'en-BD' | 'bn-BD',
): DayPoint[] {
  const byDate = new Map<string, { inflow: bigint; outflow: bigint }>();

  for (const doc of sales) {
    if (doc.status === 'REVERSED') continue;
    const entry = byDate.get(doc.docDate) ?? { inflow: 0n, outflow: 0n };
    entry.inflow += BigInt(doc.grossPoisha || '0');
    byDate.set(doc.docDate, entry);
  }

  for (const doc of purchases) {
    if (doc.status === 'REVERSED') continue;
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

export function CashFlowActivityCard({
  salesDocs,
  purchaseDocs,
  money,
  locale,
  numeralScript,
  experienceMode,
  L,
}: {
  salesDocs: readonly SalesDocumentSummary[];
  purchaseDocs: readonly PurchaseDocumentSummary[];
  money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  locale: 'en-BD' | 'bn-BD';
  numeralScript: 'latin' | 'bn';
  experienceMode: ExperienceMode;
  L: (en: string, bn: string) => string;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const flowPoints = useMemo(
    () => buildDailyFlowPoints(salesDocs, purchaseDocs, locale),
    [locale, purchaseDocs, salesDocs],
  );

  const totalSales = useMemo(
    () => salesDocs.filter((d) => d.status !== 'REVERSED').reduce((sum, d) => sum + BigInt(d.grossPoisha || '0'), 0n),
    [salesDocs],
  );
  const totalPurchases = useMemo(
    () => purchaseDocs.filter((d) => d.status !== 'REVERSED').reduce((sum, d) => sum + BigInt(d.grossPoisha || '0'), 0n),
    [purchaseDocs],
  );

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
        href: `/app/sales?tab=INVOICES`,
      })),
      ...purchaseDocs.map((doc) => ({
        id: `pur-${doc.id}`,
        kind: 'PURCHASE' as const,
        date: doc.docDate,
        party: locale === 'bn-BD' && doc.partyNameBn ? doc.partyNameBn : doc.partyNameEn,
        ref: doc.documentNo || doc.supplierInvoiceNo || L('Draft bill', 'খসড়া বিল'),
        amountPoisha: BigInt(doc.grossPoisha || '0'),
        status: doc.status,
        href: `/app/purchases?tab=BILLS`,
      })),
    ];
    return combined.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  }, [L, locale, purchaseDocs, salesDocs]);

  const chartGeometry = useMemo(() => {
    const width = 520;
    const height = 160;
    const padX = 18;
    const padY = 18;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    if (flowPoints.length === 0) {
      return { width, height, inflowPath: '', areaPath: '', outflowPath: '', coords: [] as Array<{ x: number; yIn: number; yOut: number; point: DayPoint }> };
    }

    const maxVal = flowPoints.reduce((max, p) => {
      const m = p.inflowPoisha > p.outflowPoisha ? p.inflowPoisha : p.outflowPoisha;
      return m > max ? m : max;
    }, 100n);

    const coords = flowPoints.map((point, idx) => {
      const x = flowPoints.length === 1 ? width / 2 : padX + (idx / (flowPoints.length - 1)) * usableW;
      const inRatio = Number((point.inflowPoisha * 1000n) / maxVal) / 1000;
      const outRatio = Number((point.outflowPoisha * 1000n) / maxVal) / 1000;
      const yIn = padY + usableH - Math.min(1, Math.max(0, inRatio)) * usableH;
      const yOut = padY + usableH - Math.min(1, Math.max(0, outRatio)) * usableH;
      return { x, yIn, yOut, point };
    });

    const inflowPath = smoothSvgPath(coords.map((c) => ({ x: c.x, y: c.yIn })));
    const outflowPath = smoothSvgPath(coords.map((c) => ({ x: c.x, y: c.yOut })));
    const last = coords[coords.length - 1];
    const first = coords[0];
    const areaPath =
      coords.length > 0
        ? `${inflowPath} L ${last.x} ${height - padY} L ${first.x} ${height - padY} Z`
        : '';

    return { width, height, inflowPath, areaPath, outflowPath, coords };
  }, [flowPoints]);

  const activeCoord =
    selectedIndex !== null && chartGeometry.coords[selectedIndex]
      ? chartGeometry.coords[selectedIndex]
      : chartGeometry.coords[chartGeometry.coords.length - 1] ?? null;

  return (
    <section
      aria-labelledby="cashflow-pulse-heading"
      className="ql-apple-card overflow-hidden p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold tracking-tight text-ql-accent">
            {experienceMode === 'guided'
              ? L('Money coming in vs. going out', 'ব্যবসায় আয় বনাম ব্যয়ের প্রবাহ')
              : L('Commercial & cash pulse', 'বাণিজ্যিক ও নগদ প্রবাহ')}
          </p>
          <h2
            id="cashflow-pulse-heading"
            className="mt-0.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
          >
            {L('Recent sales and purchase activity', 'সাম্প্রতিক বিক্রয় ও ক্রয় কার্যক্রম')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-ql-accent" aria-hidden="true" />
            <span className="text-ql-ink-muted">{L('Sales', 'বিক্রয়')}:</span>
            <span className="ql-money font-bold text-ql-ink">{money(totalSales)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-ql-info" aria-hidden="true" />
            <span className="text-ql-ink-muted">{L('Purchases', 'ক্রয়')}:</span>
            <span className="ql-money font-bold text-ql-ink">{money(totalPurchases)}</span>
          </div>
        </div>
      </div>

      {flowPoints.length > 0 ? (
        <div className="mt-4 rounded-2xl border border-ql-border/70 bg-gradient-to-b from-ql-surface-muted/40 to-transparent p-3 sm:p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
            <span>
              {activeCoord
                ? `${activeCoord.point.label} · ${L('Sales', 'বিক্রয়')} ${money(activeCoord.point.inflowPoisha)} · ${L('Bills', 'বিল')} ${money(activeCoord.point.outflowPoisha)}`
                : L('Hover or tap any day', 'যেকোনো দিন নির্বাচন করুন')}
            </span>
            <span className="text-[12px] text-ql-ink-subtle">
              {L(
                `Based on ${formatCount(salesDocs.length + purchaseDocs.length, numeralScript)} recent documents`,
                `সাম্প্রতিক ${formatCount(salesDocs.length + purchaseDocs.length, numeralScript)}টি নথির ভিত্তিতে`,
              )}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
            className="h-[155px] w-full overflow-visible"
            role="img"
            aria-label={L('Sales vs purchases activity chart', 'বিক্রয় বনাম ক্রয় কার্যক্রমের চার্ট')}
          >
            <defs>
              <linearGradient id="fintuityInflowGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(var(--ql-accent))" stopOpacity="0.22" />
                <stop offset="100%" stopColor="rgb(var(--ql-accent))" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1={18}
                y1={18 + ratio * (chartGeometry.height - 36)}
                x2={chartGeometry.width - 18}
                y2={18 + ratio * (chartGeometry.height - 36)}
                stroke="currentColor"
                className="text-ql-border"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
            ))}
            {chartGeometry.areaPath ? (
              <path d={chartGeometry.areaPath} fill="url(#fintuityInflowGrad)" />
            ) : null}
            {chartGeometry.outflowPath ? (
              <path
                d={chartGeometry.outflowPath}
                fill="none"
                stroke="rgb(var(--ql-info))"
                strokeOpacity="0.7"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray="5 4"
              />
            ) : null}
            {chartGeometry.inflowPath ? (
              <path
                d={chartGeometry.inflowPath}
                fill="none"
                stroke="rgb(var(--ql-accent))"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            ) : null}
            {chartGeometry.coords.map((coord, idx) => (
              <g
                key={coord.point.date}
                className="cursor-pointer"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => setSelectedIndex(idx)}
              >
                <circle
                  cx={coord.x}
                  cy={coord.yIn}
                  r={selectedIndex === idx ? 5.5 : 3.5}
                  fill="rgb(var(--ql-accent))"
                  stroke="rgb(var(--ql-surface))"
                  strokeWidth="1.8"
                />
                <circle cx={coord.x} cy={coord.yIn} r={14} fill="transparent" />
              </g>
            ))}
          </svg>
        </div>
      ) : null}

      {recentFeed.length > 0 ? (
        <div className="mt-4">
          <p className="mb-2 text-[12px] font-semibold text-ql-ink-muted">
            {L('Latest invoices & supplier bills', 'সাম্প্রতিক চালান ও সরবরাহকারীর বিল')}
          </p>
          <ul className="divide-y divide-ql-border/70 rounded-xl border border-ql-border/80 bg-ql-surface">
            {recentFeed.map((item) => (
              <li key={item.id}>
                <Link
                  to={item.href}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px] transition-colors hover:bg-ql-surface-muted/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
                        item.kind === 'SALE'
                          ? 'bg-ql-success-soft text-ql-success'
                          : 'bg-ql-info-soft text-ql-info'
                      }`}
                    >
                      {item.kind === 'SALE' ? (
                        <ArrowDownLeft size={14} aria-hidden="true" />
                      ) : (
                        <ArrowUpRight size={14} aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ql-ink">{item.party}</p>
                      <p className="truncate text-[12px] text-ql-ink-muted">
                        {item.ref} · {formatDate(item.date, locale)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`ql-money shrink-0 font-bold ${
                      item.kind === 'SALE' ? 'text-ql-success' : 'text-ql-ink'
                    }`}
                  >
                    {item.kind === 'SALE' ? '+' : '-'}
                    {money(item.amountPoisha)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-ql-border bg-ql-surface-muted/30 px-4 py-5 text-[13px]">
          <div className="flex items-center gap-3">
            <Sparkles size={18} className="shrink-0 text-ql-accent" aria-hidden="true" />
            <p className="text-ql-ink-muted">
              {L(
                'Your live cash flow chart will appear automatically as soon as you create an invoice or supplier bill.',
                'আপনার প্রথম চালান বা ক্রয় বিল তৈরি করার সাথে সাথেই এখানে নগদ প্রবাহের চিত্র দেখা যাবে।',
              )}
            </p>
          </div>
          <Link to="/app/sales?new=1" className="ql-btn ql-btn-sm ql-btn-primary">
            {L('Create first invoice', 'প্রথম চালান তৈরি করুন')}
          </Link>
        </div>
      )}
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
      cta: L('Review Mushak 9.1', 'মূসক ৯.১ দেখুন'),
    },
    {
      key: 'sec-177',
      title: L('ITA 2023 s.177 Withholding Return', 'ধারা ১৭৭ উৎসে কর রিটার্ন'),
      dueText: tdsDeadline.formatted,
      daysLeft: tdsDeadline.daysLeft,
      href: '/app/reports?report=WITHHOLDING_RETURN',
      cta: L('Review TDS Return', 'টিডিএস রিটার্ন দেখুন'),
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

  return (
    <section
      aria-labelledby="bd-tax-radar-heading"
      className="ql-apple-card overflow-hidden p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold tracking-tight text-ql-accent">
            {L('Bangladesh NBR compliance radar', 'বাংলাদেশ এনবিআর কর ও ভ্যাট রাডার')}
          </p>
          <h2
            id="bd-tax-radar-heading"
            className="mt-0.5 text-[18px] font-bold tracking-[-0.025em] text-ql-ink"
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

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Output VAT (Mushak 6.2)', 'আউটপুট ভ্যাট (মূসক ৬.২)')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {vat ? money(vat.outputVatPoisha) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Claimable Input VAT (s.46)', 'দাবিযোগ্য ইনপুট ভ্যাট')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-success">
            {vat ? money(vat.inputVatClaimablePoisha) : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Unsettled VDS + TDS', 'বকেয়া ভিডিএস ও টিডিএস')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-warning">
            {pendingTreasury !== null ? money(totalTreasuryDue) : '—'}
          </p>
          {pendingTreasury !== null ? (
            <p className="mt-1 text-[12px] text-ql-ink-muted">
              {L(`VDS ${money(unsettledVds)} · TDS ${money(unsettledTds)}`, `ভিডিএস ${money(unsettledVds)} · টিডিএস ${money(unsettledTds)}`)}
            </p>
          ) : null}
        </div>
        <div className="rounded-xl border border-ql-border bg-ql-surface-muted/35 p-3.5">
          <p className="text-[12px] font-semibold text-ql-ink-muted">{L('Mushak 9.1 Net Payable', 'মূসক ৯.১ নিট প্রদেয়')}</p>
          <p className="ql-money mt-1.5 text-[19px] font-bold text-ql-ink">
            {vat ? money(vat.netPayablePoisha) : '—'}
          </p>
          {vat ? (
            <p className="mt-1 flex items-center gap-1 text-[12px] text-ql-ink-muted">
              {vat.exceptions === 0 && vat.zeroVariance ? (
                <>
                  <CheckCircle2 size={12} className="text-ql-success" aria-hidden="true" />
                  <span>{L('Ledger agrees cleanly', 'খতিয়ানের সাথে মিলেছে')}</span>
                </>
              ) : (
                <span>
                  {L(`${formatCount(vat.exceptions, numeralScript)} item(s) to review`, `${formatCount(vat.exceptions, numeralScript)}টি বিষয় দেখুন`)}
                </span>
              )}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {deadlines.map((item) => (
          <Link
            key={item.key}
            to={item.href}
            className="group flex items-center justify-between gap-3 rounded-xl border border-ql-border bg-ql-surface px-4 py-3 transition-all hover:border-ql-accent/45 hover:bg-ql-surface-muted/45"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ql-accent/10 text-ql-accent">
                <CalendarClock size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-ql-ink">{item.title}</p>
                <p className="text-[12px] text-ql-ink-muted">
                  {L(`Next statutory date: ${item.dueText}`, `পরবর্তী নির্ধারিত তারিখ: ${item.dueText}`)} ·{' '}
                  <span className="font-semibold text-ql-accent">
                    {item.daysLeft === 0
                      ? L('Due today', 'আজই শেষ দিন')
                      : L(`In ${formatCount(item.daysLeft, numeralScript)} days`, `${formatCount(item.daysLeft, numeralScript)} দিন বাকি`)}
                  </span>
                </p>
              </div>
            </div>
            <ArrowRight size={15} className="shrink-0 text-ql-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-ql-accent" aria-hidden="true" />
          </Link>
        ))}
      </div>

      {pendingTreasury && pendingTreasury.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ql-warning/30 bg-ql-warning-soft px-4 py-2.5 text-[12.5px]">
          <span className="flex items-center gap-2 font-medium text-ql-ink">
            <Landmark size={15} className="text-ql-warning" aria-hidden="true" />
            {L(
              `${formatCount(pendingTreasury.length, numeralScript)} withheld VDS/TDS deduction(s) are ready to deposit via A-Challan / TR-6.`,
              `${formatCount(pendingTreasury.length, numeralScript)}টি উৎসে কর্তন করা ভিডিএস/টিডিএস এ-চালানের মাধ্যমে জমার জন্য প্রস্তুত।`,
            )}
          </span>
          <Link to="/app/treasury" className="inline-flex items-center gap-1 font-bold text-ql-accent hover:underline">
            <Receipt size={13} aria-hidden="true" /> {L('Open Treasury challans', 'ট্রেজারি চালান খুলুন')}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
