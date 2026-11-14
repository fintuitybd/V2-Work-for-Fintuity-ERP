import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, CircleSlash, Clock3, FileQuestion, ShieldCheck } from 'lucide-react';
import type { Locale } from '../../core/i18n';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';

export const BANK_INPUT = 'ql-input min-h-11 w-full text-[14px]';
export const BANK_SELECT = 'ql-select min-h-11 w-full text-[14px]';

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function newKey(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

export function formatDate(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

export function statusChip(status: string, locale: Locale = 'en-BD'): ReactNode {
  const label = humanizeEnumLabel(status, locale);
  if (status === 'MATCHED' || status === 'POSTED' || status === 'REVIEWED' || status === 'ACTIVE' || status === 'IMPORTED') {
    return (
      <span className="ql-badge ql-badge-success">
        <CheckCircle2 size={12} /> {label}
      </span>
    );
  }
  if (status === 'PARTIALLY_MATCHED' || status === 'PREPARED' || status === 'SUBMITTED') {
    return (
      <span className="ql-badge ql-badge-warn">
        <Clock3 size={12} /> {label}
      </span>
    );
  }
  if (status === 'LOCKED' || status === 'REVERSED' || status === 'REJECTED' || status === 'INACTIVE' || status === 'EXCLUDED') {
    return (
      <span className="ql-badge ql-badge-danger">
        <CircleSlash size={12} /> {label}
      </span>
    );
  }
  if (status === 'CATEGORIZED') {
    return (
      <span className="ql-badge ql-badge-warn">
        <FileQuestion size={12} /> {label}
      </span>
    );
  }
  if (status === 'UNMATCHED' || status === 'DRAFT') {
    return (
      <span className="ql-badge ql-badge-danger">
        <AlertTriangle size={12} /> {label}
      </span>
    );
  }
  if (status === 'PARTIAL') {
    return (
      <span className="ql-badge ql-badge-warn">
        <AlertTriangle size={12} /> {label}
      </span>
    );
  }
  return (
    <span className="ql-badge ql-badge-neutral">
      <ShieldCheck size={12} /> {label}
    </span>
  );
}

export function boolChip(value: boolean, trueLabel: string, falseLabel: string): ReactNode {
  return (
    <span className={`ql-badge ${value ? 'ql-badge-success' : 'ql-badge-danger'}`}>
      {value ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
      {value ? trueLabel : falseLabel}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning';
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-emerald-700 dark:text-emerald-300'
      : tone === 'negative'
        ? 'text-rose-700 dark:text-rose-300'
        : tone === 'warning'
          ? 'text-amber-700 dark:text-amber-300'
          : 'text-ink-900';
  return (
    <article className="ql-card ql-card-pad">
      <p className="ql-kicker">{label}</p>
      <p className={`font-money mt-2 text-[20px] font-semibold ${toneClass}`}>{value}</p>
      {hint ? <p className="mt-1 text-[12px] leading-relaxed text-ink-400">{hint}</p> : null}
    </article>
  );
}
