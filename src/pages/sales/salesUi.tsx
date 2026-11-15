import type { ReactNode } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import type { SalesDocumentStatus, SalesDocumentType } from '../../sales/api';

export const SALES_INPUT = 'ql-input min-h-11 w-full text-[14px]';
export const SALES_SELECT = 'ql-select min-h-11 w-full text-[14px]';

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
    return <span className="ql-badge ql-badge-success">{text}</span>;
  }
  if (status === 'REVERSED' || status === 'REVERSED_RECEIPT') {
    return <span className="ql-badge ql-badge-danger">{text}</span>;
  }
  if (status === 'APPROVED') return <span className="ql-badge ql-badge-warn">{text}</span>;
  return <span className="ql-badge ql-badge-neutral">{text}</span>;
}

export function TaxStateChip({ state, locale = 'en-BD' }: { state: string | null; locale?: Locale }) {
  if (!state) {
    return (
      <span className="ql-badge ql-badge-neutral">
        {localized(locale, 'Pending review', 'যাচাই অপেক্ষমাণ')}
      </span>
    );
  }
  if (state === 'SUPPORTED') {
    return (
      <span className="ql-badge ql-badge-success">
        {localized(locale, 'Verified', 'যাচাইকৃত')}
      </span>
    );
  }
  if (state === 'SUPPORTED_WITH_CONDITIONS') {
    return (
      <span className="ql-badge ql-badge-warn">
        {localized(locale, 'Check conditions', 'শর্ত যাচাই করুন')}
      </span>
    );
  }
  return <span className="ql-badge ql-badge-danger">{humanizeEnumLabel(state, locale)}</span>;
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
