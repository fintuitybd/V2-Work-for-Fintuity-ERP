import type { ReactNode } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import type { PurchaseDocumentStatus, PurchaseDocumentType } from '../../purchases/api';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';

export function PurchaseQueryError({ error, locale, retry }: { error: unknown; locale: Locale; retry: () => void }) {
  return (
    <div className="space-y-2">
      <ErrorBanner message={locale === 'bn-BD' ? 'তথ্য লোড করা যায়নি।' : apiErrorMessage(error, locale)} locale={locale} />
      <button type="button" className="ql-btn ql-btn-secondary" onClick={retry}>{localized(locale, 'Retry', 'আবার চেষ্টা করুন')}</button>
    </div>
  );
}

export const PURCHASE_INPUT = 'ql-input min-h-11 w-full text-[14px]';
export const PURCHASE_SELECT = 'ql-select min-h-11 w-full text-[14px]';
export const TERRA_THEAD_ROW_CLASS = 'bg-ql-surface-muted';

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

/** Rolling twelve-month default for statement/report filters. Not a statutory period rule. */
export function oneYearAgoIso(date = todayIso()): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCFullYear(value.getUTCFullYear() - 1);
  return value.toISOString().slice(0, 10);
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

export function daysOverdueCount(dueDate: string | null | undefined, asOfIso: string = todayIso()): number {
  if (!dueDate) return 0;
  const due = new Date(`${dueDate.slice(0, 10)}T00:00:00Z`);
  const ref = new Date(`${asOfIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(due.getTime()) || Number.isNaN(ref.getTime())) return 0;
  return Math.max(0, Math.floor((ref.getTime() - due.getTime()) / 86_400_000));
}

export function docTypeLabel(type: PurchaseDocumentType, locale: Locale = 'en-BD'): string {
  switch (type) {
    case 'PURCHASE_BILL':
      return localized(locale, 'Supplier bill', 'সরবরাহকারী বিল');
    case 'EXPENSE_VOUCHER':
      return localized(locale, 'Expense voucher', 'ব্যয় ভাউচার');
    case 'DEBIT_NOTE':
      return localized(locale, 'Debit note (Mushak 6.8)', 'ডেবিট নোট (মূসক ৬.৮)');
    case 'IMPORT_BOE':
      return localized(locale, 'Import Bill of Entry (BoE)', 'আমদানি বিল অব এন্ট্রি (BoE)');
  }
}

export function statusChip(status: PurchaseDocumentStatus, locale: Locale = 'en-BD'): ReactNode {
  if (status === 'POSTED') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-accent/25 bg-ql-accent-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-accent">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-accent" aria-hidden="true" />
        {localized(locale, 'Posted', 'পোস্টকৃত')}
      </span>
    );
  }
  if (status === 'REVERSED') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-danger/25 bg-ql-danger-soft px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-danger">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-danger" aria-hidden="true" />
        {localized(locale, 'Reversed', 'রিভার্সকৃত')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-ql-border-strong/60 bg-ql-surface-muted px-2.5 py-0.5 text-[12px] font-semibold leading-4 text-ql-ink-muted">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ql-ink-subtle" aria-hidden="true" />
      {localized(locale, 'Draft', 'খসড়া')}
    </span>
  );
}

export function taxStateChip(state: string | null, locale: Locale = 'en-BD'): ReactNode {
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

export function ProofRow({
  label,
  gl,
  subledger,
  difference,
  agrees,
  locale = 'en-BD',
}: {
  label: string;
  gl: string;
  subledger: string;
  difference: string;
  agrees: boolean;
  locale?: Locale;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-[13px] ${
        agrees ? 'border-ql-accent/30 bg-ql-accent-soft/45' : 'border-ql-danger/35 bg-ql-danger-soft'
      }`}
    >
      <span className="font-semibold text-ql-ink">{label}</span>
      <span className="ql-num text-[12px] text-ql-ink-muted">
        {localized(
          locale,
          `GL ${gl} · subledger ${subledger} · difference ${difference}`,
          `জিএল ${gl} · সাবলেজার ${subledger} · পার্থক্য ${difference}`,
        )}
      </span>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${
          agrees
            ? 'border-ql-accent/30 bg-ql-surface text-ql-accent'
            : 'border-ql-danger/30 bg-ql-surface text-ql-danger'
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${agrees ? 'bg-ql-accent' : 'bg-ql-danger'}`} aria-hidden="true" />
        {agrees ? localized(locale, 'Agrees', 'সঙ্গতিপূর্ণ') : localized(locale, 'Difference', 'পার্থক্য')}
      </span>
    </div>
  );
}

export function ratePercent(rateBps: number): string {
  return `${(rateBps / 100).toFixed(rateBps % 100 === 0 ? 0 : 2)}%`;
}
