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
  if (
    status === 'MATCHED' ||
    status === 'POSTED' ||
    status === 'REVIEWED' ||
    status === 'ACTIVE' ||
    status === 'IMPORTED' ||
    status === 'CLEARED' ||
    status === 'SETTLED' ||
    status === 'CLOSED'
  ) {
    return (
      <span className="ql-badge ql-badge-success">
        <CheckCircle2 size={12} aria-hidden="true" /> {label}
      </span>
    );
  }
  if (
    status === 'PARTIALLY_MATCHED' ||
    status === 'PREPARED' ||
    status === 'SUBMITTED' ||
    status === 'UNMATCHED' ||
    status === 'PARTIAL' ||
    status === 'PENDING' ||
    status === 'DEPOSITED'
  ) {
    return (
      <span className="ql-badge ql-badge-warn">
        <Clock3 size={12} aria-hidden="true" /> {label}
      </span>
    );
  }
  if (
    status === 'LOCKED' ||
    status === 'REVERSED' ||
    status === 'REJECTED' ||
    status === 'INACTIVE' ||
    status === 'EXCLUDED' ||
    status === 'BOUNCED' ||
    status === 'VOIDED' ||
    status === 'CANCELLED'
  ) {
    return (
      <span className="ql-badge ql-badge-danger">
        <CircleSlash size={12} aria-hidden="true" /> {label}
      </span>
    );
  }
  if (status === 'CATEGORIZED' || status === 'REPLACED') {
    return (
      <span className="ql-badge ql-badge-brand">
        <FileQuestion size={12} aria-hidden="true" /> {label}
      </span>
    );
  }
  if (status === 'DRAFT') {
    return (
      <span className="ql-badge ql-badge-neutral">
        <AlertTriangle size={12} aria-hidden="true" /> {label}
      </span>
    );
  }
  return (
    <span className="ql-badge ql-badge-neutral">
      <ShieldCheck size={12} aria-hidden="true" /> {label}
    </span>
  );
}

export function boolChip(value: boolean, trueLabel: string, falseLabel: string): ReactNode {
  return (
    <span className={`ql-badge ${value ? 'ql-badge-success' : 'ql-badge-danger'}`}>
      {value ? <CheckCircle2 size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}
      {value ? trueLabel : falseLabel}
    </span>
  );
}

export function TerraProgressBar({
  value,
  max = 100,
  tone = 'accent',
  height = 'md',
}: {
  value: number;
  max?: number;
  tone?: 'accent' | 'brand' | 'warning' | 'danger';
  height?: 'sm' | 'md';
}) {
  const safeMax = max <= 0 ? 100 : max;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));
  const fillClass =
    tone === 'brand'
      ? 'bg-ql-brand'
      : tone === 'warning'
        ? 'bg-ql-warning'
        : tone === 'danger'
          ? 'bg-ql-danger'
          : 'bg-ql-accent';
  return (
    <div
      className={`w-full overflow-hidden rounded-full bg-ql-surface-muted ${height === 'sm' ? 'h-1.5' : 'h-2'}`}
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`h-full rounded-full transition-all duration-300 ${fillClass}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'accent';
  icon?: ReactNode;
}) {
  const toneClass =
    tone === 'positive'
      ? 'text-ql-success'
      : tone === 'negative'
        ? 'text-ql-danger'
        : tone === 'warning'
          ? 'text-ql-warning'
          : tone === 'accent'
            ? 'text-ql-accent'
            : 'text-ql-ink';
  const wellClass =
    tone === 'positive' || tone === 'accent'
      ? 'bg-ql-accent-soft text-ql-accent'
      : tone === 'negative'
        ? 'bg-ql-danger-soft text-ql-danger'
        : tone === 'warning'
          ? 'bg-ql-warning-soft text-ql-warning'
          : 'bg-ql-brand-soft text-ql-brand';
  return (
    <article className="ql-apple-card ql-card-pad">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-ql-ink-muted">{label}</p>
          <p className={`ql-num mt-2 text-[22px] font-semibold tracking-tight ${toneClass}`}>{value}</p>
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
