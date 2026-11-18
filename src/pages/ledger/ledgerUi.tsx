import type { ReactNode } from 'react';
import { localized, type Locale } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { JournalStatus } from '../../ledger/api';

const STATUS_META: Record<
  JournalStatus,
  { en: string; bn: string; tone: 'neutral' | 'amber' | 'emerald' | 'gold' | 'rose' }
> = {
  DRAFT: { en: 'Draft', bn: 'খসড়া', tone: 'neutral' },
  SUBMITTED: { en: 'Submitted', bn: 'জমা দেওয়া', tone: 'amber' },
  APPROVED: { en: 'Approved', bn: 'অনুমোদিত', tone: 'gold' },
  POSTED: { en: 'Posted', bn: 'পোস্টেড', tone: 'emerald' },
  REVERSED: { en: 'Reversed', bn: 'বাতিল', tone: 'rose' },
};

const TONE_CLASS: Record<string, string> = {
  neutral: 'ql-badge-neutral',
  amber: 'ql-badge-warn',
  emerald: 'ql-badge-success',
  gold: 'ql-badge-warn',
  rose: 'ql-badge-danger',
};

export function statusLabel(status: JournalStatus, locale: Locale): string {
  const meta = STATUS_META[status];
  return localized(locale, meta.en, meta.bn);
}

export function StatusChip({ status }: { status: JournalStatus }) {
  const { locale } = usePreferences();
  const meta = STATUS_META[status];
  return (
    <span className={`ql-badge ${TONE_CLASS[meta.tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {localized(locale, meta.en, meta.bn)}
    </span>
  );
}

export function poishaToBdtString(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function PoishaText({ value }: { value: string }) {
  const poisha = BigInt(value);
  if (poisha === 0n) return <span className="text-ql-ink-subtle">—</span>;
  return <span className="ql-num">{poishaToBdtString(poisha)}</span>;
}

export function parseBdt(value: string): bigint | null {
  const text = value.trim();
  if (!text) return 0n;
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function dateToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Browser-safe idempotency key; randomUUID is preferred but falls back outside a secure context. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function dateWithin(period: { startDate: string; endDate: string }, date: string): boolean {
  return date >= period.startDate && date <= period.endDate;
}

export function formatDateTime(value: string | null, locale: Locale): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === 'bn-BD' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatDate(value: string | null, locale: Locale): string {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === 'bn-BD' ? 'bn-BD' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export function LedgerKpiCard({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'neutral' | 'accent' | 'positive' | 'warning' | 'negative';
  icon?: ReactNode;
}) {
  const valueClass =
    tone === 'positive'
      ? 'text-ql-success'
      : tone === 'accent'
        ? 'text-ql-accent'
        : tone === 'warning'
          ? 'text-ql-warning'
          : tone === 'negative'
            ? 'text-ql-danger'
            : 'text-ql-ink';
  const wellClass =
    tone === 'positive' || tone === 'accent'
      ? 'bg-ql-accent-soft text-ql-accent'
      : tone === 'warning'
        ? 'bg-ql-warning-soft text-ql-warning'
        : tone === 'negative'
          ? 'bg-ql-danger-soft text-ql-danger'
          : 'bg-ql-brand-soft text-ql-brand';
  return (
    <article className="ql-apple-card ql-card-pad">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ql-ink-muted">{label}</p>
          <p className={`ql-num mt-1.5 text-[21px] font-semibold tracking-tight ${valueClass}`}>{value}</p>
        </div>
        {icon ? (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-ql-control ${wellClass}`} aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-2 text-xs leading-relaxed text-ql-ink-muted">{hint}</p> : null}
    </article>
  );
}
