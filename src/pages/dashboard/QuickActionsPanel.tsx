import { ArrowRight, Banknote, BookOpen, FilePlus2, Receipt, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePreferences } from '../../preferences/AppPreferences';
import { getQuickCreateItems, type NavigationAccess } from '../../shell/navigation';

const icons = {
  'new-sales-invoice': FilePlus2,
  'new-purchase-bill': ShoppingBag,
  'record-receipt': Receipt,
  'pay-supplier': Banknote,
  'new-journal': BookOpen,
};

export function QuickActionsPanel({ access }: { access: NavigationAccess }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const items = getQuickCreateItems(access);

  return (
    <section
      aria-labelledby="dashboard-quick-actions"
      className="rounded-ql-card border border-ql-border bg-ql-surface [.hc_&]:border-2"
    >
      <h2
        id="dashboard-quick-actions"
        className="border-b border-ql-border px-4 py-3 text-base font-semibold text-ql-ink"
      >
        {L('Quick actions', 'দ্রুত কাজ')}
      </h2>
      {items.length > 0 ? (
        <ul className="divide-y divide-ql-border">
          {items.map((item) => {
            const Icon = icons[item.id as keyof typeof icons] ?? FilePlus2;
            return (
              <li key={item.id}>
                <Link
                  to={item.id === 'new-journal' ? '/app/ledger/new' : item.href}
                  className="flex min-h-10 items-center gap-2.5 px-4 py-2 text-[13px] font-medium text-ql-ink transition-colors duration-[150ms] hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus"
                >
                  <Icon size={15} className="shrink-0 text-ql-ink-muted" aria-hidden="true" />
                  <span className="flex-1">{L(item.labelEn, item.labelBn)}</span>
                  <ArrowRight size={14} className="shrink-0 text-ql-ink-muted rtl:rotate-180" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-ql-ink-muted">
          {L('No actions available for your role.', 'আপনার ভূমিকার জন্য কোনো দ্রুত কাজ নেই।')}
        </p>
      )}
    </section>
  );
}
