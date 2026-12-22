import { type ReactNode } from 'react';
import { humanizeEnumLabel, type WorkstationLocale } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { bdtToPoisha } from '../../core/money';
import type { TreasuryLiability, TreasuryTaxType } from '../../treasury/api';
import { todayIso } from '../purchases/purchasesUi';

export function parseBdtToPoishaSafe(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0n;
  try {
    return bdtToPoisha(trimmed);
  } catch {
    return null;
  }
}

export function TreasurySection({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ql-apple-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ql-ink">{title}</h2>
          {subtitle ? <p className="mt-1 text-[13px] text-ql-ink-muted">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function TableLoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="ql-skeleton h-10 w-full" />
      ))}
    </div>
  );
}

export function statusChip(status: string, locale: WorkstationLocale) {
  const label = humanizeEnumLabel(status, locale);
  if (status === 'PENDING' || status === 'DRAFT') return <span className="ql-badge ql-badge-warn">{label}</span>;
  if (status === 'DEPOSITED' || status === 'POSTED') return <span className="ql-badge ql-badge-success">{label}</span>;
  return <span className="ql-badge ql-badge-danger">{label}</span>;
}

export function taxLabel(taxType: TreasuryTaxType | string, locale: WorkstationLocale = 'en-BD'): string {
  if (taxType === 'REVERSE_CHARGE') return humanizeEnumLabel('REVERSE_CHARGE', locale);
  if (taxType === 'VDS') return localized(locale, 'VDS (Source VAT)', 'ভিডিএস (উৎসে মূসক)');
  if (taxType === 'TDS') return localized(locale, 'TDS (Withholding Tax)', 'টিডিএস (উৎসে কর)');
  return humanizeEnumLabel(taxType, locale);
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function resolveLiabilityYearMonth(entry: TreasuryLiability): string {
  const isoMatch = /^(\d{4})-(\d{2})/.exec(entry.taxPeriod.trim());
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  const textMatch = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]+(\d{4})\b/i.exec(entry.taxPeriod);
  if (textMatch) {
    const m = MONTH_NAME_MAP[textMatch[1].toLowerCase()];
    if (m) return `${textMatch[2]}-${String(m).padStart(2, '0')}`;
  }
  if (/^\d{4}-\d{2}/.test(entry.createdAt)) return entry.createdAt.slice(0, 7);
  return todayIso().slice(0, 7);
}

export type BdFiscalQuarterKey = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export function resolveBdFiscalQuarter(yearMonth: string): {
  fiscalYear: string;
  quarter: BdFiscalQuarterKey;
  quarterLabelEn: string;
  quarterLabelBn: string;
} {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 7;
  if (month >= 7 && month <= 9) {
    return {
      fiscalYear: `${year}-${year + 1}`,
      quarter: 'Q1',
      quarterLabelEn: 'Q1 (Jul–Sep)',
      quarterLabelBn: '১ম ত্রৈমাসিক (জুলাই–সেপ্টেম্বর)',
    };
  }
  if (month >= 10 && month <= 12) {
    return {
      fiscalYear: `${year}-${year + 1}`,
      quarter: 'Q2',
      quarterLabelEn: 'Q2 (Oct–Dec)',
      quarterLabelBn: '২য় ত্রৈমাসিক (অক্টোবর–ডিসেম্বর)',
    };
  }
  if (month >= 1 && month <= 3) {
    return {
      fiscalYear: `${year - 1}-${year}`,
      quarter: 'Q3',
      quarterLabelEn: 'Q3 (Jan–Mar)',
      quarterLabelBn: '৩য় ত্রৈমাসিক (জানুয়ারি–মার্চ)',
    };
  }
  return {
    fiscalYear: `${year - 1}-${year}`,
    quarter: 'Q4',
    quarterLabelEn: 'Q4 (Apr–Jun)',
    quarterLabelBn: '৪র্থ ত্রৈমাসিক (এপ্রিল–জুন)',
  };
}

function csvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function formatPoisha(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  return `${negative ? '-' : ''}${whole.toString()}.${fraction.toString().padStart(2, '0')}`;
}
