import { AlertCircle } from 'lucide-react';
import { KpiStrip, type KpiMetricItem } from '../../components/precision';
import { localized, type Locale } from '../../core/i18n';
import { formatPoishaBdt } from '../../components/ui/WorkstationVisuals';
import type { SalesSummary } from '../../sales/api';

interface SalesSummarySectionProps {
  summary: SalesSummary | null;
  loading: boolean;
  error: string | null;
  locale: Locale;
  onRetry: () => void;
}

export function SalesSummarySection({ summary, loading, error, locale, onRetry }: SalesSummarySectionProps) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const count = new Intl.NumberFormat(locale);
  const money = (amount?: string) => (amount == null ? null : formatPoishaBdt(BigInt(amount), locale));
  const heading = L('Sales and receivables summary', 'বিক্রয় ও প্রাপ্য সারসংক্ষেপ');

  if (error) {
    return (
      <section
        role="alert"
        aria-label={heading}
        className="flex flex-wrap items-center justify-between gap-2 rounded-ql-card border border-ql-border bg-ql-surface-muted px-3 py-2.5 text-sm text-ql-ink"
      >
        <span className="flex items-start gap-2">
          <AlertCircle size={16} className="mt-0.5 shrink-0 text-[rgb(var(--ql-danger-ink))]" aria-hidden="true" />
          {error}
        </span>
        <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" onClick={onRetry}>
          {L('Retry', 'আবার চেষ্টা করুন')}
        </button>
      </section>
    );
  }

  if (!loading && !summary) return null;

  const status = loading && !summary ? 'loading' : 'ok';
  const items: KpiMetricItem[] = [
    {
      id: 'outstanding',
      label: L('Outstanding receivables', 'বকেয়া প্রাপ্য'),
      value: money(summary?.outstandingPoisha),
      status,
      sublabel: summary
        ? L(
            `${count.format(summary.openInvoiceCount)} open invoices`,
            `${count.format(summary.openInvoiceCount)}টি খোলা চালান`,
          )
        : undefined,
    },
    {
      id: 'overdue',
      label: L('Overdue receivables', 'মেয়াদোত্তীর্ণ প্রাপ্য'),
      value: money(summary?.overduePoisha),
      status,
      sublabel:
        summary?.overdueInvoiceCount === 0
          ? L('All open invoices within terms', 'সব খোলা চালান সময়সীমার মধ্যে')
          : undefined,
    },
    {
      id: 'received',
      label: L('Collected receipts', 'আদায়কৃত প্রাপ্তি'),
      value: money(summary?.collectedPoisha),
      status,
    },
    {
      id: 'pipeline',
      label: L('Drafts and quotations', 'খসড়া ও কোটেশন'),
      value: money(summary?.draftAndQuotationPoisha),
      status,
    },
  ];
  return (
    <div role={status === 'loading' ? 'status' : undefined}>
      <KpiStrip items={items} ariaLabel={heading} />
    </div>
  );
}
