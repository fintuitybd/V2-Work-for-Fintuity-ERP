import type { ReactNode } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import type { SalesDocumentStatus, SalesDocumentType } from '../../sales/api';

export const SALES_INPUT = 'ql-input min-h-11 w-full text-[14px]';
export const SALES_SELECT = 'ql-select min-h-11 w-full text-[14px]';
export const TERRA_THEAD_ROW_CLASS =
  'bg-[#FAFBF9] dark:bg-ql-surface-muted/80 [.hc_&]:bg-ql-surface-muted';

export function capsTrackingClass(locale: Locale): string {
  return locale === 'en-BD' ? 'uppercase tracking-[0.06em]' : '';
}

export function thLabelClass(locale: Locale, align: 'left' | 'right' = 'left'): string {
  return `!bg-transparent ${align === 'right' ? 'text-right' : 'text-left'} text-[12px] font-semibold ${capsTrackingClass(locale)}`;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function newIdempotencyKey(prefix: string): string {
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

export function daysOverdueCount(dueDate: string | null | undefined, asOfIso: string = todayIso()): number {
  if (!dueDate) return 0;
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const ref = new Date(`${asOfIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(due.getTime()) || Number.isNaN(ref.getTime())) return 0;
  return Math.max(0, Math.floor((ref.getTime() - due.getTime()) / 86_400_000));
}

export function docTypeLabel(type: SalesDocumentType, locale: Locale = 'en-BD'): string {
  switch (type) {
    case 'SALES_INVOICE':
      return localized(locale, 'Sales invoice', 'বিক্রয় চালান');
    case 'CREDIT_NOTE':
      return localized(locale, 'Credit note (Mushak 6.7)', 'ক্রেডিট নোট (মূসক ৬.৭)');
    case 'DEBIT_NOTE':
      return localized(locale, 'Debit note', 'ডেবিট নোট');
    case 'SALES_QUOTATION':
      return localized(locale, 'Sales quotation', 'বিক্রয় কোটেশন');
    case 'PROFORMA_INVOICE':
      return localized(locale, 'Proforma invoice', 'প্রোফর্মা ইনভয়েস');
  }
}

export function statusTone(status: SalesDocumentStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'ql-badge-neutral';
    case 'APPROVED':
      return 'ql-badge-warn';
    case 'POSTED':
      return 'ql-badge-success';
    case 'REVERSED':
      return 'ql-badge-danger';
  }
}

export function StatusChip({
  status,
  label,
  locale = 'en-BD',
}: {
  status: SalesDocumentStatus | 'POSTED_RECEIPT' | 'REVERSED_RECEIPT';
  label?: string;
  locale?: Locale;
}) {
  const text =
    label ??
    (status === 'POSTED_RECEIPT'
      ? localized(locale, 'Posted receipt', 'পোস্টকৃত রিসিট')
      : status === 'REVERSED_RECEIPT'
        ? localized(locale, 'Reversed receipt', 'রিভার্সকৃত রিসিট')
        : humanizeEnumLabel(status, locale));
  if (status === 'POSTED' || status === 'POSTED_RECEIPT') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-accent/25 bg-ql-accent-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-accent">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-accent" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (status === 'REVERSED' || status === 'REVERSED_RECEIPT') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-danger/25 bg-ql-danger-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-danger">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-danger" aria-hidden="true" />
        {text}
      </span>
    );
  }
  if (status === 'APPROVED') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-warning/25 bg-ql-warning-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-warning">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-warning" aria-hidden="true" />
        {text}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-border-strong/60 bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-ink-muted">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-ink-subtle" aria-hidden="true" />
      {text}
    </span>
  );
}

export function TaxStateChip({ state, locale = 'en-BD' }: { state: string | null; locale?: Locale }) {
  if (!state) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-border-strong/60 bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-ink-muted">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-ink-subtle" aria-hidden="true" />
        {localized(locale, 'Pending review', 'যাচাই অপেক্ষমাণ')}
      </span>
    );
  }
  if (state === 'SUPPORTED') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-accent/25 bg-ql-accent-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-accent">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-accent" aria-hidden="true" />
        {localized(locale, 'Verified', 'যাচাইকৃত')}
      </span>
    );
  }
  if (state === 'SUPPORTED_WITH_CONDITIONS') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-warning/25 bg-ql-warning-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-warning">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-warning" aria-hidden="true" />
        {localized(locale, 'Check conditions', 'শর্ত যাচাই করুন')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-danger/25 bg-ql-danger-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-danger">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-danger" aria-hidden="true" />
      {humanizeEnumLabel(state, locale)}
    </span>
  );
}

export function SectionCard({
  title,
  children,
  action,
}: {
  title: string;
  /** @deprecated Eyebrow kickers are omitted under Operate-mode craft rules. */
  kicker?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="ql-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ql-ink">{title}</h2>
        </div>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-ql-card border border-dashed border-ql-border bg-ql-surface-muted px-4 py-8 text-center">
      <p className="text-[14px] font-semibold text-ql-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-lg text-[12.5px] leading-relaxed text-ql-ink-muted">{hint}</p>
    </div>
  );
}
