import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Keyboard,
  Lock,
  Scale,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { localized } from '../../core/i18n';

export function humanizeEnumLabel(raw: string | null | undefined, locale: WorkstationLocale = 'en-BD'): string {
  if (!raw) return '—';
  const map: Record<string, [string, string]> = {
    PENDING_TAX_COUNSEL: ['Ready for review', 'পর্যালোচনার জন্য প্রস্তুত'],
    APPROVED: ['Approved', 'অনুমোদিত'],
    VERIFIED: ['Verified', 'যাচাইকৃত'],
    SUBMITTED: ['Submitted', 'জমাকৃত'],
    DRAFT: ['Draft', 'খসড়া'],
    POSTED: ['Posted', 'পোস্টকৃত'],
    SETTLED: ['Settled', 'নিষ্পত্তিকৃত'],
    RECONCILED: ['Reconciled', 'সমন্বিত'],
    REVERSED: ['Reversed', 'বাতিলকৃত'],
    PENDING: ['Pending deposit', 'জমার অপেক্ষায়'],
    DEPOSITED: ['Deposited', 'জমাকৃত'],
    STANDARD_15: ['Standard 15% VAT', 'সাধারণ ১৫% ভ্যাট'],
    TRADING_5: ['Commercial trading 5%', 'ট্রেডিং ৫% ভ্যাট'],
    PROCUREMENT_7_5: ['Procurement / service 7.5%', 'সংগ্রহ ও সেবা ৭.৫%'],
    TRUNCATED_7_5: ['Truncated 7.5% VAT', 'হ্রাসকৃত ৭.৫% ভ্যাট'],
    EXPORT_ZERO: ['Zero-rated export (0%)', 'শূন্য-হার রপ্তানি (০%)'],
    ZERO_RATED_EXPORT: ['Zero-rated export (0%)', 'শূন্য-হার রপ্তানি (০%)'],
    EXEMPT: ['VAT exempt', 'ভ্যাট অব্যাহতিপ্রাপ্ত'],
    REVERSE_CHARGE: ['Reverse-charge VAT (15%)', 'রিভার্স-চার্জ ভ্যাট (১৫%)'],
    OUT_OF_SCOPE: ['Out of scope', 'ভ্যাটের আওতাবহির্ভূত'],
    NON_LISTED_27_5: ['Private / Non-listed company (27.5%)', 'অতালিকাভুক্ত কোম্পানি (২৭.৫%)'],
    NON_LISTED_25_0_BANK: ['Non-listed company · digital transfer (25%)', 'ব্যাংক ট্রান্সফার শর্তপূরণ (২৫%)'],
    PUBLIC_LISTED_22_5: ['Listed public company (22.5%)', 'তালিকাভুক্ত কোম্পানি (২২.৫%)'],
    PUBLIC_LISTED_20_0: ['Listed (>10% free float · 20%)', 'তালিকাভুক্ত (>১০% শেয়ার · ২০%)'],
    ONE_PERSON_COMPANY_22_5: ['One Person Company (22.5%)', 'একক কোম্পানি (২২.৫%)'],
    SUPPLY_OF_GOODS: ['Goods supply TDS', 'পণ্য সরবরাহ টিডিএস'],
    PROFESSIONAL_OR_TECHNICAL_SERVICES: ['Professional / technical fee TDS', 'পেশাগত / কারিগরি সেবা টিডিএস'],
    COMMERCIAL_RENT: ['Office / commercial rent TDS', 'বাণিজ্যিক ভাড়া টিডিএস'],
    ADVERTISING_OR_MEDIA: ['Advertising / media TDS', 'বিজ্ঞাপন ও মিডিয়া টিডিএস'],
    TRANSPORT_OR_LOGISTICS: ['Transport & logistics TDS', 'পরিবহন টিডিএস'],
    CONTRACTOR_OR_SUBCONTRACTOR: ['Contractor / works TDS', 'ঠিকাদারি টিডিএস'],
    NONE: ['No withholding', 'উৎসে কর নেই'],
  };
  const hit = map[raw];
  if (hit) return localized(locale, hit[0], hit[1]);
  return raw
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export type WorkstationLocale = 'en-BD' | 'bn-BD';

export function toBigIntSafe(value: bigint | string | number | null | undefined): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0n;
    return BigInt(Math.round(value));
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0n;
    try {
      if (trimmed.includes('.')) {
        const num = Number(trimmed);
        return Number.isFinite(num) ? BigInt(Math.round(num)) : 0n;
      }
      return BigInt(trimmed);
    } catch {
      return 0n;
    }
  }
  return 0n;
}

export function formatPoishaBdt(
  poisha: bigint | string | number | null | undefined,
  locale: WorkstationLocale = 'en-BD',
  options?: { symbol?: boolean; sign?: boolean },
): string {
  const raw = toBigIntSafe(poisha);
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const formattedWhole = Number(whole).toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-IN');
  const formattedFrac = Number(frac)
    .toLocaleString(locale === 'bn-BD' ? 'bn-BD' : 'en-IN', { minimumIntegerDigits: 2 })
    .padStart(2, locale === 'bn-BD' ? '০' : '0');
  const symbol = options?.symbol === false ? '' : '৳';
  const signPrefix = negative ? '-' : options?.sign && raw > 0n ? '+' : '';
  return `${signPrefix}${symbol}${formattedWhole}.${formattedFrac}`;
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const EN_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

const BN_UP_TO_99: string[] = [
  'শূন্য',
  'এক',
  'দুই',
  'তিন',
  'চার',
  'পাঁচ',
  'ছয়',
  'সাত',
  'আট',
  'নয়',
  'দশ',
  'এগারো',
  'বারো',
  'তেরো',
  'চৌদ্দ',
  'পনেরো',
  'ষোলো',
  'সতেরো',
  'আঠারো',
  'উনিশ',
  'বিশ',
  'একুশ',
  'বাইশ',
  'তেইশ',
  'চব্বিশ',
  'পঁচিশ',
  'ছাব্বিশ',
  'সাতাশ',
  'আটাশ',
  'ঊনত্রিশ',
  'ত্রিশ',
  'একত্রিশ',
  'বত্রিশ',
  'তেত্রিশ',
  'চৌত্রিশ',
  'পঁয়ত্রিশ',
  'ছত্রিশ',
  'সাঁইত্রিশ',
  'আটত্রিশ',
  'ঊনচল্লিশ',
  'চল্লিশ',
  'একচল্লিশ',
  'বিয়াল্লিশ',
  'তেতাল্লিশ',
  'চুয়াল্লিশ',
  'পঁয়তাল্লিশ',
  'ছেচল্লিশ',
  'সাতচল্লিশ',
  'আটচল্লিশ',
  'ঊনপঞ্চাশ',
  'পঞ্চাশ',
  'একান্ন',
  'বায়ান্ন',
  'তিপ্পান্ন',
  'চুয়ান্ন',
  'পঞ্চান্ন',
  'ছাপ্পান্ন',
  'সাতান্ন',
  'আটান্ন',
  'ঊনষাট',
  'ষাট',
  'একষট্টি',
  'বাষট্টি',
  'তেষট্টি',
  'চৌষট্টি',
  'পঁয়ষট্টি',
  'ছেষট্টি',
  'সাতষট্টি',
  'আটষট্টি',
  'ঊনসত্তর',
  'সত্তর',
  'একাত্তর',
  'বাহাত্তর',
  'তেহাত্তর',
  'চৌহাত্তর',
  'পঁচাত্তর',
  'ছিয়াত্তর',
  'সাতাত্তর',
  'আটাত্তর',
  'ঊনআশি',
  'আশি',
  'একাশি',
  'বিরাশি',
  'তিরাশি',
  'চুরাশি',
  'পঁচাশি',
  'ছিয়াশি',
  'সাতাশি',
  'আটাশি',
  'ঊননব্বই',
  'নব্বই',
  'একানব্বই',
  'বিরানব্বই',
  'তিরানব্বই',
  'চুরানব্বই',
  'পঁচানব্বই',
  'ছিয়ানব্বই',
  'সাতানব্বই',
  'আটানব্বই',
  'নিরানব্বই',
];

function twoDigitsEn(n: number): string {
  if (n === 0) return '';
  if (n < 20) return EN_ONES[n] ?? '';
  const ten = Math.floor(n / 10);
  const rem = n % 10;
  return rem === 0 ? (EN_TENS[ten] ?? '') : `${EN_TENS[ten]}-${EN_ONES[rem]}`;
}

function integerToWordsEn(amount: bigint): string {
  if (amount === 0n) return 'Zero';
  const parts: string[] = [];
  const crore = amount / 10000000n;
  const remAfterCrore = amount % 10000000n;
  if (crore > 0n) {
    parts.push(`${integerToWordsEn(crore)} Crore`);
  }
  const lakh = Number(remAfterCrore / 100000n);
  const remAfterLakh = remAfterCrore % 100000n;
  if (lakh > 0) {
    parts.push(`${twoDigitsEn(lakh)} Lakh`);
  }
  const thousand = Number(remAfterLakh / 1000n);
  const remAfterThousand = remAfterLakh % 1000n;
  if (thousand > 0) {
    parts.push(`${twoDigitsEn(thousand)} Thousand`);
  }
  const hundred = Number(remAfterThousand / 100n);
  const lastTwo = Number(remAfterThousand % 100n);
  if (hundred > 0) {
    parts.push(`${EN_ONES[hundred]} Hundred`);
  }
  if (lastTwo > 0) {
    parts.push(twoDigitsEn(lastTwo));
  }
  return parts.join(' ');
}

function integerToWordsBn(amount: bigint): string {
  if (amount === 0n) return 'শূন্য';
  const parts: string[] = [];
  const crore = amount / 10000000n;
  const remAfterCrore = amount % 10000000n;
  if (crore > 0n) {
    parts.push(`${integerToWordsBn(crore)} কোটি`);
  }
  const lakh = Number(remAfterCrore / 100000n);
  const remAfterLakh = remAfterCrore % 100000n;
  if (lakh > 0) {
    parts.push(`${BN_UP_TO_99[lakh] ?? String(lakh)} লক্ষ`);
  }
  const thousand = Number(remAfterLakh / 1000n);
  const remAfterThousand = remAfterLakh % 1000n;
  if (thousand > 0) {
    parts.push(`${BN_UP_TO_99[thousand] ?? String(thousand)} হাজার`);
  }
  const hundred = Number(remAfterThousand / 100n);
  const lastTwo = Number(remAfterThousand % 100n);
  if (hundred > 0) {
    parts.push(`${BN_UP_TO_99[hundred] ?? String(hundred)}শত`);
  }
  if (lastTwo > 0) {
    parts.push(BN_UP_TO_99[lastTwo] ?? String(lastTwo));
  }
  return parts.join(' ');
}

/**
 * Converts Poisha into Bangladeshi Taka and Poisha in words (Lakh/Crore system in English & বাংলা).
 */
export function poishaToWords(
  poisha: bigint | string | number,
  locale: WorkstationLocale = 'en-BD',
): string {
  const raw = toBigIntSafe(poisha);
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const taka = abs / 100n;
  const remPoisha = Number(abs % 100n);

  if (locale === 'bn-BD') {
    const prefix = negative ? 'ঋণাত্মক ' : '';
    const takaWords = integerToWordsBn(taka);
    if (remPoisha === 0) {
      return `${prefix}${takaWords} টাকা মাত্র`;
    }
    const poishaWords = BN_UP_TO_99[remPoisha] ?? String(remPoisha);
    return `${prefix}${takaWords} টাকা ও ${poishaWords} পয়সা মাত্র`;
  }

  const prefix = negative ? 'Minus ' : '';
  const takaWords = integerToWordsEn(taka);
  if (remPoisha === 0) {
    return `${prefix}Taka ${takaWords} Only`;
  }
  const poishaWords = twoDigitsEn(remPoisha);
  return `${prefix}Taka ${takaWords} and ${poishaWords} Poisha Only`;
}

export interface BalanceBeamSvgProps {
  debitPoisha: bigint | string | number;
  creditPoisha: bigint | string | number;
  locale?: WorkstationLocale;
  className?: string;
}

export function BalanceBeamSvg({
  debitPoisha,
  creditPoisha,
  locale = 'en-BD',
  className = '',
}: BalanceBeamSvgProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const debit = toBigIntSafe(debitPoisha);
  const credit = toBigIntSafe(creditPoisha);
  const diff = debit - credit;
  const absDiff = diff < 0n ? -diff : diff;
  const isEmpty = debit === 0n && credit === 0n;
  const isBalanced = !isEmpty && diff === 0n;

  const angle = isEmpty ? 0 : isBalanced ? 0 : diff > 0n ? -8 : 8;
  const strokeColor = isEmpty
    ? '#64748b'
    : isBalanced
      ? '#10b981'
      : absDiff > 100000n
        ? '#e11d48'
        : '#d97706';

  return (
    <div
      className={`ql-surface-elevated p-3.5 ${className}`}
      data-testid="workstation-balance-beam"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Scale size={14} className="text-ql-brand" />
          <span className="text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-ql-ink-muted">
            {L('Double-Entry Equilibrium', 'ডাবল-এন্ট্রি ভারসাম্য')}
          </span>
        </div>
        {isEmpty ? (
          <span className="ql-badge ql-badge-neutral text-[11px]">
            {L('Draft · 0.00', 'খসড়া · ০.০০')}
          </span>
        ) : isBalanced ? (
          <span className="ql-badge ql-badge-success text-[11px]">
            <CheckCircle2 size={12} />
            {L('Balanced', 'ভারসাম্যপূর্ণ')}
          </span>
        ) : (
          <span className="ql-badge ql-badge-danger text-[11px]">
            <AlertTriangle size={12} />
            {L('Out of balance', 'ভারসাম্যহীন')}
          </span>
        )}
      </div>

      <div className="my-2.5 flex justify-center">
        <svg
          width="240"
          height="66"
          viewBox="0 0 240 66"
          role="img"
          aria-label={L('Double-entry balance beam', 'ডাবল-এন্ট্রি ভারসাম্য রশ্মি')}
          className="overflow-visible"
        >
          {/* Base pedestal */}
          <path
            d="M104 58 L136 58 L120 36 Z"
            fill="currentColor"
            className="text-ql-border-strong"
          />
          <line
            x1="84"
            y1="58"
            x2="156"
            y2="58"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="text-ql-ink-subtle"
          />

          {/* Tilted beam group */}
          <g
            transform={`rotate(${angle} 120 34)`}
            style={{ transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          >
            <line
              x1="34"
              y1="34"
              x2="206"
              y2="34"
              stroke={strokeColor}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            {/* Left pan (Debit) */}
            <line x1="42" y1="34" x2="42" y2="48" stroke={strokeColor} strokeWidth="1.75" />
            <path
              d="M20 48 Q42 55 64 48"
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <text
              x="42"
              y="26"
              textAnchor="middle"
              fill={strokeColor}
              fontSize="10"
              fontWeight="700"
            >
              DR
            </text>

            {/* Right pan (Credit) */}
            <line x1="198" y1="34" x2="198" y2="48" stroke={strokeColor} strokeWidth="1.75" />
            <path
              d="M176 48 Q198 55 220 48"
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <text
              x="198"
              y="26"
              textAnchor="middle"
              fill={strokeColor}
              fontSize="10"
              fontWeight="700"
            >
              CR
            </text>

            {/* Fulcrum pivot */}
            <circle cx="120" cy="34" r="4.5" fill={strokeColor} />
          </g>
        </svg>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-ql-border pt-2.5 text-[12px]">
        <div>
          <span className="block text-[11px] font-semibold text-ql-ink-muted">
            {L('Total Debit (Dr)', 'মোট ডেবিট')}
          </span>
          <span className="ql-mono font-bold text-ql-ink">{formatPoishaBdt(debit, locale)}</span>
        </div>
        <div className="text-right">
          <span className="block text-[11px] font-semibold text-ql-ink-muted">
            {L('Total Credit (Cr)', 'মোট ক্রেডিট')}
          </span>
          <span className="ql-mono font-bold text-ql-ink">{formatPoishaBdt(credit, locale)}</span>
        </div>
      </div>

      {!isEmpty && !isBalanced ? (
        <div className="mt-2 flex items-center justify-between rounded-lg bg-ql-danger-soft px-2.5 py-1.5 text-[11.5px] font-semibold text-ql-danger">
          <span>
            {diff > 0n
              ? L('Variance (Debit heavy)', 'পার্থক্য (ডেবিট বেশি)')
              : L('Variance (Credit heavy)', 'পার্থক্য (ক্রেডিট বেশি)')}
          </span>
          <span className="ql-mono font-extrabold">{formatPoishaBdt(absDiff, locale)}</span>
        </div>
      ) : null}
    </div>
  );
}

export interface TaxWaterfallBarProps {
  netPoisha: bigint | string | number;
  sdPoisha?: bigint | string | number;
  vatPoisha: bigint | string | number;
  withholdingPoisha?: bigint | string | number;
  locale?: WorkstationLocale;
  className?: string;
}

export function TaxWaterfallBar({
  netPoisha,
  sdPoisha = 0n,
  vatPoisha,
  withholdingPoisha = 0n,
  locale = 'en-BD',
  className = '',
}: TaxWaterfallBarProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const net = toBigIntSafe(netPoisha);
  const sd = toBigIntSafe(sdPoisha);
  const vat = toBigIntSafe(vatPoisha);
  const wht = toBigIntSafe(withholdingPoisha);

  const gross = net + sd + vat;
  const netSettlement = gross > wht ? gross - wht : 0n;
  const denom = gross > 0n ? Number(gross) : 1;

  const netPct = gross > 0n ? Math.max(4, Math.round((Number(net) / denom) * 100)) : 100;
  const sdPct = sd > 0n ? Math.max(3, Math.round((Number(sd) / denom) * 100)) : 0;
  const vatPct = vat > 0n ? Math.max(4, Math.round((Number(vat) / denom) * 100)) : 0;

  return (
    <div
      className={`ql-surface-elevated p-3.5 ${className}`}
      data-testid="workstation-tax-waterfall"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-ql-ink-muted">
          {L('NBR Tax Waterfall', 'এনবিআর কর বিভাজন')}
        </span>
        <span className="ql-mono text-[13px] font-extrabold text-ql-ink">
          {formatPoishaBdt(gross, locale)}
        </span>
      </div>

      {/* Horizontal stacked bar */}
      <div
        className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-ql-surface-muted"
        role="img"
        aria-label={L('Proportional tax breakdown bar', 'আনুপাতিক কর বিভাজন বার')}
      >
        <div
          className="h-full bg-[#082d58] transition-all duration-300"
          style={{ width: `${netPct}%` }}
          title={L('Assessable Base', 'করযোগ্য ভিত্তি')}
        />
        {sd > 0n ? (
          <div
            className="h-full bg-amber-500 transition-all duration-300"
            style={{ width: `${sdPct}%` }}
            title={L('Supplementary Duty (SD)', 'সম্পূরক শুল্ক')}
          />
        ) : null}
        {vat > 0n ? (
          <div
            className="h-full bg-[#00b9a8] transition-all duration-300"
            style={{ width: `${vatPct}%` }}
            title={L('VAT (Mushak)', 'মূসক / ভ্যাট')}
          />
        ) : null}
      </div>

      <dl className="mt-3 space-y-1.5 text-[12px]">
        <div className="flex items-center justify-between">
          <dt className="flex items-center gap-2 text-ql-ink-muted">
            <span className="h-2 w-2 rounded-full bg-[#082d58]" />
            {L('Assessable Base', 'করযোগ্য মূল্য')}
          </dt>
          <dd className="ql-mono font-semibold text-ql-ink">{formatPoishaBdt(net, locale)}</dd>
        </div>
        {sd > 0n ? (
          <div className="flex items-center justify-between">
            <dt className="flex items-center gap-2 text-ql-ink-muted">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              {L('Supplementary Duty (SD)', 'সম্পূরক শুল্ক (SD)')}
            </dt>
            <dd className="ql-mono font-semibold text-ql-ink">{formatPoishaBdt(sd, locale)}</dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between">
          <dt className="flex items-center gap-2 text-ql-ink-muted">
            <span className="h-2 w-2 rounded-full bg-[#00b9a8]" />
            {L('Output / Input VAT', 'ভ্যাট (মূসক)')}
          </dt>
          <dd className="ql-mono font-semibold text-ql-ink">{formatPoishaBdt(vat, locale)}</dd>
        </div>
        {wht > 0n ? (
          <div className="flex items-center justify-between text-amber-700 dark:text-amber-300">
            <dt className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              {L('Less: VDS / TDS Withholding', 'বাদ: উৎস কর (VDS / TDS)')}
            </dt>
            <dd className="ql-mono font-semibold">-{formatPoishaBdt(wht, locale)}</dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between border-t border-ql-border pt-1.5 font-bold text-ql-ink">
          <dt>{L('Net Settlement', 'নিট নিষ্পত্তি')}</dt>
          <dd className="ql-mono text-[13px]">{formatPoishaBdt(netSettlement, locale)}</dd>
        </div>
      </dl>
    </div>
  );
}

export interface CreditLimitBarProps {
  currentExposurePoisha: bigint | string | number;
  documentPoisha: bigint | string | number;
  creditLimitPoisha: bigint | string | number;
  partyName?: string;
  locale?: WorkstationLocale;
  className?: string;
}

export function CreditLimitBar({
  currentExposurePoisha,
  documentPoisha,
  creditLimitPoisha,
  partyName,
  locale = 'en-BD',
  className = '',
}: CreditLimitBarProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const current = toBigIntSafe(currentExposurePoisha);
  const doc = toBigIntSafe(documentPoisha);
  const limit = toBigIntSafe(creditLimitPoisha);
  const projected = current + doc;

  const hasLimit = limit > 0n;
  const utilizationPct = hasLimit
    ? Math.min(999, Math.round((Number(projected) / Number(limit)) * 100))
    : 0;
  const currentBarPct = hasLimit
    ? Math.min(100, Math.max(0, Math.round((Number(current) / Number(limit)) * 100)))
    : 0;
  const docBarPct = hasLimit
    ? Math.min(100 - currentBarPct, Math.max(0, Math.round((Number(doc) / Number(limit)) * 100)))
    : 0;

  const isBreached = hasLimit && projected > limit;
  const isWarning = hasLimit && !isBreached && utilizationPct >= 80;

  return (
    <div
      className={`ql-surface-elevated p-3.5 ${className}`}
      data-testid="workstation-credit-limit"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-ql-ink-muted">
          {partyName
            ? `${L('Credit Exposure', 'ক্রেডিট ঝুঁকি')} · ${partyName}`
            : L('Counterparty Credit Limit', 'গ্রাহক ক্রেডিট সীমা')}
        </span>
        {hasLimit ? (
          <span
            className={`ql-badge text-[11px] ${
              isBreached
                ? 'ql-badge-danger'
                : isWarning
                  ? 'ql-badge-warning'
                  : 'ql-badge-success'
            }`}
          >
            {utilizationPct}%
          </span>
        ) : (
          <span className="ql-badge ql-badge-neutral text-[11px]">
            {L('No limit cap', 'সীমা নির্ধারিত নয়')}
          </span>
        )}
      </div>

      {hasLimit ? (
        <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-ql-surface-muted">
          <div
            className={`h-full transition-all duration-300 ${
              isBreached ? 'bg-rose-600' : isWarning ? 'bg-amber-500' : 'bg-[#082d58]'
            }`}
            style={{ width: `${currentBarPct}%` }}
            title={L('Existing Exposure', 'বর্তমান বকেয়া')}
          />
          <div
            className={`h-full transition-all duration-300 ${
              isBreached ? 'bg-rose-400' : 'bg-[#00b9a8]'
            }`}
            style={{ width: `${docBarPct}%` }}
            title={L('This Document', 'চলতি ডকুমেন্ট')}
          />
        </div>
      ) : null}

      <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11.5px]">
        <div>
          <span className="block text-ql-ink-muted">{L('Current AR', 'বর্তমান বকেয়া')}</span>
          <span className="ql-mono font-semibold text-ql-ink">{formatPoishaBdt(current, locale)}</span>
        </div>
        <div>
          <span className="block text-ql-ink-muted">{L('+ Document', '+ চলতি বিল')}</span>
          <span className="ql-mono font-semibold text-ql-ink">{formatPoishaBdt(doc, locale)}</span>
        </div>
        <div className="text-right">
          <span className="block text-ql-ink-muted">{L('Credit Cap', 'ক্রেডিট সীমা')}</span>
          <span className="ql-mono font-bold text-ql-ink">
            {hasLimit ? formatPoishaBdt(limit, locale) : L('Open', 'উন্মুক্ত')}
          </span>
        </div>
      </div>

      {isBreached ? (
        <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-ql-danger-soft px-2.5 py-1.5 text-[11.5px] font-semibold text-ql-danger">
          <AlertTriangle size={13} className="shrink-0" />
          <span>
            {L('Exceeds credit limit by ', 'ক্রেডিট সীমা অতিক্রম: ')}
            <strong className="ql-mono">{formatPoishaBdt(projected - limit, locale)}</strong>
          </span>
        </p>
      ) : null}
    </div>
  );
}

export interface PipelineStageItem {
  key: string;
  labelEn: string;
  labelBn?: string;
  count: number;
  totalPoisha?: bigint | string | number;
  tone?: 'neutral' | 'brand' | 'emerald' | 'amber' | 'rose';
}

export interface StagePipelineBarProps {
  stages: PipelineStageItem[];
  activeStage?: string;
  onSelectStage?: (key: string) => void;
  locale?: WorkstationLocale;
  className?: string;
}

export function StagePipelineBar({
  stages,
  activeStage,
  onSelectStage,
  locale = 'en-BD',
  className = '',
}: StagePipelineBarProps) {
  return (
    <div
      className={`ql-surface-elevated flex flex-wrap items-center gap-1.5 p-2 ${className}`}
      data-testid="workstation-stage-pipeline"
    >
      {stages.map((stage) => {
        const isActive = activeStage === stage.key;
        const label = localized(locale, stage.labelEn, stage.labelBn ?? stage.labelEn);
        return (
          <button
            key={stage.key}
            type="button"
            onClick={() => onSelectStage?.(stage.key)}
            data-active={isActive ? 'true' : 'false'}
            className={`group flex min-h-9 flex-1 min-w-[140px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left transition-all ${
              isActive
                ? 'border-ql-brand bg-ql-brand text-white shadow-sm'
                : 'border-transparent bg-ql-surface-muted/60 text-ql-ink hover:border-ql-border-strong hover:bg-ql-surface'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-semibold leading-tight">{label}</span>
              </div>
              {stage.totalPoisha !== undefined ? (
                <span
                  className={`ql-mono mt-0.5 block text-[11.5px] font-medium ${
                    isActive ? 'text-white/85' : 'text-ql-ink-muted'
                  }`}
                >
                  {formatPoishaBdt(stage.totalPoisha, locale)}
                </span>
              ) : null}
            </div>
            <span
              className={`ql-mono shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold leading-none ${
                isActive
                  ? 'bg-white/20 text-white'
                  : 'bg-ql-surface text-ql-ink-muted border border-ql-border'
              }`}
            >
              {stage.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface AuditTimelineEvent {
  id: string;
  actionEn: string;
  actionBn?: string;
  actorName: string;
  actorRole?: string;
  timestamp: string;
  hash?: string | null;
  prevHash?: string | null;
  detailEn?: string;
  detailBn?: string;
  tone?: 'emerald' | 'brand' | 'amber' | 'rose' | 'neutral';
}

export interface AuditTimelineProps {
  events: AuditTimelineEvent[];
  locale?: WorkstationLocale;
  className?: string;
}

export function AuditTimeline({
  events,
  locale = 'en-BD',
  className = '',
}: AuditTimelineProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  if (events.length === 0) {
    return (
      <div className={`ql-surface-elevated p-4 text-[12.5px] text-ql-ink-muted ${className}`}>
        {L('No audit events recorded yet.', 'এখনও কোনো অডিট ইভেন্ট রেকর্ড করা হয়নি।')}
      </div>
    );
  }

  return (
    <div
      className={`ql-surface-elevated p-4 ${className}`}
      data-testid="workstation-audit-timeline"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-[0.12em] text-ql-ink-muted">
          <ShieldCheck size={14} className="text-ql-accent" />
          {L('Tamper-Evident Audit Chain', 'অপরিবর্তনীয় অডিট চেইন')}
        </span>
        <span className="ql-badge ql-badge-brand text-[11px]">
          <Lock size={11} /> SHA-256
        </span>
      </div>

      <ol className="relative ml-2.5 space-y-3 border-l border-ql-border-strong pl-4">
        {events.map((ev) => {
          const action = localized(locale, ev.actionEn, ev.actionBn ?? ev.actionEn);
          const detail = ev.detailEn
            ? localized(locale, ev.detailEn, ev.detailBn ?? ev.detailEn)
            : null;
          return (
            <li key={ev.id} className="relative text-[12.5px]">
              <span
                className={`absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-ql-surface ${
                  ev.tone === 'emerald'
                    ? 'bg-emerald-500'
                    : ev.tone === 'rose'
                      ? 'bg-rose-500'
                      : ev.tone === 'amber'
                        ? 'bg-amber-500'
                        : 'bg-ql-brand'
                }`}
              />
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-bold text-ql-ink">{action}</span>
                <span className="ql-mono flex items-center gap-1 text-[11px] text-ql-ink-muted">
                  <Clock size={11} />
                  {ev.timestamp}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-ql-ink-muted">
                <span className="inline-flex items-center gap-1 font-medium text-ql-ink">
                  <UserCheck size={12} className="text-ql-accent" />
                  {ev.actorName}
                </span>
                {ev.actorRole ? (
                  <span className="rounded bg-ql-surface-muted px-1.5 py-0.5 text-[10.5px] font-semibold">
                    {ev.actorRole}
                  </span>
                ) : null}
                {ev.hash ? (
                  <code className="rounded border border-ql-border bg-ql-surface-muted px-1.5 py-0.5 font-mono text-[10.5px] text-ql-ink-muted">
                    #{ev.hash.slice(0, 10)}
                  </code>
                ) : null}
              </div>
              {detail ? <p className="mt-1 text-[12px] text-ql-ink-muted">{detail}</p> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export interface QrStampSvgProps {
  value: string;
  size?: number;
  label?: string;
  className?: string;
}

function hashSeed(input: string, idx: number): number {
  let h = 2166136261 ^ idx;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 21x21 QR-style SVG verification stamp for statutory Mushak and accounting vouchers.
 */
export function QrStampSvg({ value, size = 76, label, className = '' }: QrStampSvgProps) {
  const grid = 21;
  const cells: Array<{ r: number; c: number }> = [];

  const isFinder = (r: number, c: number, topR: number, leftC: number): boolean => {
    const dr = r - topR;
    const dc = c - leftC;
    if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return false;
    if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
    if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
    return false;
  };

  const inFinderZone = (r: number, c: number): boolean =>
    (r <= 7 && c <= 7) || (r <= 7 && c >= grid - 8) || (r >= grid - 8 && c <= 7);

  for (let r = 0; r < grid; r += 1) {
    for (let c = 0; c < grid; c += 1) {
      if (inFinderZone(r, c)) {
        if (
          isFinder(r, c, 0, 0) ||
          isFinder(r, c, 0, grid - 7) ||
          isFinder(r, c, grid - 7, 0)
        ) {
          cells.push({ r, c });
        }
      } else if (r === 6 || c === 6) {
        if ((r + c) % 2 === 0) cells.push({ r, c });
      } else {
        const bit = hashSeed(value || 'FINTUITY-ERP', r * grid + c) & 1;
        if (bit === 1) cells.push({ r, c });
      }
    }
  }

  return (
    <div
      className={`inline-flex flex-col items-center gap-1 ${className}`}
      data-testid="workstation-qr-stamp"
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${grid + 2} ${grid + 2}`}
        role="img"
        aria-label={label ?? 'Verification QR stamp'}
        className="rounded border border-black/25 bg-white p-0.5"
      >
        <rect width={grid + 2} height={grid + 2} fill="#ffffff" />
        {cells.map(({ r, c }) => (
          <rect key={`${r}-${c}`} x={c + 1} y={r + 1} width={1} height={1} fill="#082d58" />
        ))}
      </svg>
      {label ? (
        <span className="font-mono text-[9pt] font-semibold tracking-tight text-black/80">
          {label}
        </span>
      ) : null}
    </div>
  );
}

export interface ShortcutLegendModalProps {
  open: boolean;
  onClose: () => void;
  locale?: WorkstationLocale;
}

export function ShortcutLegendModal({
  open,
  onClose,
  locale = 'en-BD',
}: ShortcutLegendModalProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const shortcuts = [
    {
      keys: ['Ctrl', 'K'],
      en: 'Open Global Command Palette (search accounts, parties, journals, Mushak)',
      bn: 'গ্লোবাল কমান্ড প্যালেট খুলুন (হিসাব, পক্ষ, জার্নাল, মূসক অনুসন্ধান)',
    },
    {
      keys: ['?'],
      en: 'Open Workstation Keyboard Shortcut Legend',
      bn: 'ওয়ার্কস্টেশন কীবোর্ড শর্টকাট তালিকা খুলুন',
    },
    {
      keys: ['Ctrl', 'B'],
      en: 'Collapse or expand desktop navigation rail',
      bn: 'ডেস্কটপ নেভিগেশন রেল সংকুচিত বা প্রসারিত করুন',
    },
    {
      keys: ['Alt', 'N'],
      en: 'Start a new document, invoice, bill, or journal draft in active workspace',
      bn: 'সক্রিয় ওয়ার্কস্পেসে নতুন ইনভয়েস, বিল বা জার্নাল খসড়া শুরু করুন',
    },
    {
      keys: ['Alt', 'Enter'],
      en: 'Insert a new line item or journal distribution row',
      bn: 'নতুন লাইন আইটেম বা জার্নাল সারি যোগ করুন',
    },
    {
      keys: ['Ctrl', 'Enter'],
      en: 'Save draft or submit balanced entry in active workbench',
      bn: 'খসড়া সংরক্ষণ বা সুষম এন্ট্রি জমা দিন',
    },
    {
      keys: ['Esc'],
      en: 'Close active modal, drawer, or combobox popover',
      bn: 'সক্রিয় মডাল, ড্রয়ার বা পপওভার বন্ধ করুন',
    },
  ];

  const modal = (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-ql-ink/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ql-shortcut-legend-title"
      data-testid="shortcut-legend-modal"
      onClick={onClose}
    >
      <div
        className="ql-card w-full max-w-lg overflow-hidden border border-ql-border bg-ql-surface shadow-ql-popover"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ql-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-ql-brand-soft text-ql-brand">
              <Keyboard size={18} />
            </span>
            <div>
              <h2 id="ql-shortcut-legend-title" className="text-[16px] font-bold text-ql-ink">
                {L('Workstation Keyboard Shortcuts', 'ওয়ার্কস্টেশন কীবোর্ড শর্টকাট')}
              </h2>
              <p className="text-[12px] text-ql-ink-muted">
                {L(
                  'Move faster across bills, invoices, journals, and tax returns',
                  'বিল, চালান, জার্নাল ও কর রিটার্নে দ্রুত কাজ করুন',
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink"
            aria-label={L('Close', 'বন্ধ করুন')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="divide-y divide-ql-border px-5 py-2">
          {shortcuts.map((item) => (
            <div
              key={item.keys.join('+')}
              className="flex items-center justify-between gap-4 py-2.5 text-[13px]"
            >
              <span className="text-ql-ink">{L(item.en, item.bn)}</span>
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((k) => (
                  <kbd key={k} className="ql-kbd">
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-ql-border bg-ql-surface-muted/60 px-5 py-3 text-[12px] text-ql-ink-muted">
          <span>
            {L(
              'Press ? anywhere to open or close this guide.',
              'যেকোনো সময় ? চেপে এই নির্দেশিকা দেখুন।',
            )}
          </span>
          <button type="button" onClick={onClose} className="ql-btn ql-btn-secondary ql-btn-sm">
            {L('Done', 'ঠিক আছে')}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
