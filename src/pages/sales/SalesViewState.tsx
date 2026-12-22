import { usePreferences } from '../../preferences/AppPreferences';
import { localized } from '../../core/i18n';

export function SalesViewState({ error, onRetry }: { error?: boolean; onRetry: () => void }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  return error ? (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-ql-card border border-ql-border bg-ql-surface-muted p-4 text-sm text-ql-ink"
    >
      <span>{L('Could not load this sales view.', 'এই বিক্রয় ভিউ লোড করা যায়নি।')}</span>
      <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" onClick={onRetry}>
        {L('Retry', 'আবার চেষ্টা করুন')}
      </button>
    </div>
  ) : (
    <div
      className="space-y-3 rounded-ql-card border border-ql-border bg-ql-surface p-4"
      aria-busy="true"
      aria-label={L('Loading sales data', 'বিক্রয় তথ্য লোড হচ্ছে')}
    >
      <div className="ql-skeleton h-7 w-48" />
      <div className="ql-skeleton h-20 w-full" />
      <div className="ql-skeleton h-12 w-full" />
    </div>
  );
}
