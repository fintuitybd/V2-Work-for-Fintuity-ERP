import type { ReactNode } from 'react';

export type StatusPillTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';
export type StatusPillSize = 'sm' | 'md';

export interface StatusPillProps {
  tone?: StatusPillTone;
  status?: string;
  size?: StatusPillSize;
  dot?: boolean;
  children?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<StatusPillTone, string> = {
  success: 'bg-ql-success-soft text-[rgb(var(--ql-success-ink))]',
  warning: 'bg-ql-warning-soft text-ql-warning',
  danger: 'bg-ql-danger-soft text-[rgb(var(--ql-danger-ink))]',
  info: 'bg-ql-info-soft text-ql-info',
  neutral: 'bg-ql-surface-muted text-ql-ink-muted',
};

const SIZE_CLASSES: Record<StatusPillSize, string> = {
  sm: 'px-2 py-0.5',
  md: 'px-2.5 py-1',
};

const STATUS_TONE_MAP: Record<string, StatusPillTone> = {
  POSTED: 'success',
  PAID: 'success',
  ACTIVE: 'success',
  APPROVED: 'success',
  RECONCILED: 'success',
  COMPLETED: 'success',
  VERIFIED: 'success',
  BALANCED: 'success',
  PENDING: 'warning',
  SUBMITTED: 'warning',
  PARTIAL: 'warning',
  DUE_SOON: 'warning',
  UNMATCHED: 'warning',
  IN_PROGRESS: 'warning',
  OVERDUE: 'danger',
  FAILED: 'danger',
  REJECTED: 'danger',
  ERROR: 'danger',
  VOID: 'danger',
  REVERSED: 'danger',
  CANCELLED: 'danger',
  UNBALANCED: 'danger',
  OPEN: 'info',
  INFO: 'info',
  LOCKED: 'info',
  DRAFT: 'neutral',
  NOT_STARTED: 'neutral',
};

/**
 * Maps canonical ERP workflow and ledger status codes to semantic StatusPill tones.
 */
export function statusToneFor(status: string): StatusPillTone {
  const normalized = status.trim().toUpperCase();
  return STATUS_TONE_MAP[normalized] ?? 'neutral';
}

/**
 * Standardized semantic status badge for Precision OS V3.
 * Enforces >=12px text, tabular numerals, WCAG 2.2 AA contrast, and Bangla-safe casing.
 */
export function StatusPill({
  tone,
  status,
  size = 'md',
  dot = false,
  children,
  className = '',
}: StatusPillProps) {
  const resolvedTone = tone ?? (status ? statusToneFor(status) : 'neutral');

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-transparent text-[12px] font-semibold leading-4 tabular-nums [.hc_&]:border-[1.5px] [.hc_&]:border-current ${TONE_CLASSES[resolvedTone]} ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      {dot ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" /> : null}
      <span>{children ?? status}</span>
    </span>
  );
}

export default StatusPill;
