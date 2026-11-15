import type { ReactNode } from 'react';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import type { PurchaseDocumentStatus, PurchaseDocumentType } from '../../purchases/api';

export const PURCHASE_INPUT = 'ql-input min-h-11 w-full text-[14px]';
export const PURCHASE_SELECT = 'ql-select min-h-11 w-full text-[14px]';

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
    return <span className="ql-badge ql-badge-success">{localized(locale, 'Posted', 'পোস্টকৃত')}</span>;
  }
  if (status === 'REVERSED') {
    return <span className="ql-badge ql-badge-danger">{localized(locale, 'Reversed', 'রিভার্সকৃত')}</span>;
  }
  return <span className="ql-badge ql-badge-neutral">{localized(locale, 'Draft', 'খসড়া')}</span>;
}

export function taxStateChip(state: string | null, locale: Locale = 'en-BD'): ReactNode {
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
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-ql-control border border-ql-border bg-ql-surface-muted px-3 py-2 text-[13px]">
      <span className="font-semibold text-ql-ink">{label}</span>
      <span className="ql-num text-ql-ink-muted">
        {localized(
          locale,
          `GL ${gl} · subledger ${subledger} · difference ${difference}`,
          `জিএল ${gl} · সাবলেজার ${subledger} · পার্থক্য ${difference}`,
        )}
      </span>
      <span className={`ql-badge ${agrees ? 'ql-badge-success' : 'ql-badge-danger'}`}>
        {agrees ? localized(locale, 'Agrees', 'সঙ্গতিপূর্ণ') : localized(locale, 'Difference', 'পার্থক্য')}
      </span>
    </div>
  );
}

export function ratePercent(rateBps: number): string {
  return `${(rateBps / 100).toFixed(rateBps % 100 === 0 ? 0 : 2)}%`;
}
