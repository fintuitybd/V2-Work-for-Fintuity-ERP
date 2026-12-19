import { ArrowRight, Bell, CalendarDays, CircleCheck, FileText, Landmark } from 'lucide-react';
import { useId, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatCount } from '../../core/money';
import type { DashboardInboxItem, DashboardSnapshot } from '../../dashboard/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { canAccessSection, SECTION_BY_KEY, type NavigationAccess, type SectionKey } from '../../shell/navigation';

const tabs = [
  {
    id: 'approvals',
    label: ['Needs Approval', 'অনুমোদন প্রয়োজন'],
    count: 'pendingApprovalsCount',
    icon: Bell,
    empty: ['No items awaiting approval.', 'কোনো আইটেম অনুমোদনের অপেক্ষায় নেই।'],
  },
  {
    id: 'banking',
    label: ['Unreconciled Bank', 'ব্যাংক মিলকরণ বাকি'],
    count: 'unmatchedBankLinesCount',
    icon: Landmark,
    empty: ['All bank lines are reconciled.', 'সব ব্যাংক লেনদেন মেলানো হয়েছে।'],
  },
  {
    id: 'receivables',
    label: ['Overdue Invoices', 'মেয়াদোত্তীর্ণ চালান'],
    count: 'overdueInvoicesCount',
    icon: FileText,
    empty: ['No overdue receivables.', 'কোনো মেয়াদোত্তীর্ণ প্রাপ্য নেই।'],
  },
  {
    id: 'compliance',
    label: ['Upcoming Filings', 'আসন্ন দাখিল'],
    count: 'upcomingFilingsCount',
    icon: CalendarDays,
    empty: ['No outstanding filings due in the next 30 days.', 'আগামী ৩০ দিনের মধ্যে কোনো দাখিল বাকি নেই।'],
  },
] as const;

const targets = {
  payment: {
    section: 'PURCHASES',
    path: '/app/purchases/approvals',
    title: ['Payment approval', 'পরিশোধ অনুমোদন'],
    action: ['Review', 'পর্যালোচনা'],
  },
  journal: {
    section: 'LEDGER',
    path: '/app/accounting/journals',
    title: ['Journal approval', 'জার্নাল অনুমোদন'],
    action: ['Review', 'পর্যালোচনা'],
  },
  close: {
    section: 'CLOSE',
    path: '/app/accounting/close',
    title: ['Close approval', 'সমাপনী অনুমোদন'],
    action: ['Review', 'পর্যালোচনা'],
  },
  bank_line: {
    section: 'BANKING',
    path: '/app/banking/reconcile',
    title: ['Bank statement line', 'ব্যাংক বিবরণীর লেনদেন'],
    action: ['Reconcile', 'মিলকরণ'],
  },
  invoice: {
    section: 'SALES',
    path: '/app/sales/invoices',
    title: ['Overdue invoice', 'মেয়াদোত্তীর্ণ চালান'],
    action: ['Open invoice', 'চালান খুলুন'],
  },
  debit_note: {
    section: 'SALES',
    path: '/app/sales/invoices',
    title: ['Overdue debit note', 'মেয়াদোত্তীর্ণ ডেবিট নোট'],
    action: ['Open debit note', 'ডেবিট নোট খুলুন'],
  },
  filing: {
    section: 'COMPLIANCE',
    path: '/app/compliance',
    title: ['Filing', 'দাখিল'],
    action: ['Open calendar', 'ক্যালেন্ডার খুলুন'],
  },
} as const satisfies Record<
  DashboardInboxItem['kind'],
  { section: SectionKey; path: string; title: readonly [string, string]; action: readonly [string, string] }
>;

const queueLinks = {
  approvals: [
    [targets.payment, ['Payment approvals', 'পরিশোধ অনুমোদন']],
    [targets.journal, ['Journals', 'জার্নাল']],
    [targets.close, ['Period close', 'হিসাবকাল সমাপনী']],
  ],
  banking: [[targets.bank_line, ['Open bank reconciliation', 'ব্যাংক মিলকরণ খুলুন']]],
  receivables: [[{ section: 'SALES', path: '/app/sales/ageing' }, ['Open AR ageing', 'প্রাপ্য এজিং খুলুন']]],
  compliance: [[targets.filing, targets.filing.action]],
} as const;

const inlineLinkClass =
  'inline-flex items-center gap-1 rounded-ql-control text-[12px] font-semibold text-ql-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus';

export function inboxItemHref(item: DashboardInboxItem): string {
  const { path } = targets[item.kind];
  const record = encodeURIComponent(item.id);
  switch (item.kind) {
    case 'payment':
    case 'journal':
    case 'invoice':
    case 'debit_note':
      return `${path}/${record}`;
    case 'bank_line':
      return item.bankAccountId ? `${path}/${encodeURIComponent(item.bankAccountId)}/${record}` : path;
    case 'close':
      return item.periodId ? `${path}/${encodeURIComponent(item.periodId)}/${record}` : path;
    default:
      return path;
  }
}

interface ActionInboxProps {
  snapshot?: DashboardSnapshot;
  pending: boolean;
  access: NavigationAccess;
}

export function ActionInbox({ snapshot, pending, access }: ActionInboxProps) {
  const { locale, numeralScript, money } = usePreferences();
  const [selected, setSelected] = useState(0);
  const id = useId();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const localized = ([en, bn]: readonly [string, string]) => L(en, bn);
  const tab = tabs[selected]!;
  const count = snapshot?.inbox[tab.count];
  const status = snapshot?.sourceStatus[tab.id].state;
  const items = snapshot?.inboxItems?.[tab.id] ?? [];
  const dateFormat = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    numberingSystem: numeralScript === 'bn' ? 'beng' : 'latn',
  });
  const canOpen = (section: SectionKey) => canAccessSection(SECTION_BY_KEY[section], access);

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = (selected + (rtl ? 1 : tabs.length - 1)) % tabs.length;
        break;
      case 'ArrowRight':
        next = (selected + (rtl ? tabs.length - 1 : 1)) % tabs.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setSelected(next);
    document.getElementById(`${id}-tab-${tabs[next]!.id}`)?.focus();
  };

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="min-w-0 rounded-ql-card border border-ql-border bg-ql-surface [.hc_&]:border-2"
    >
      <h2 id={`${id}-heading`} className="px-4 py-3 text-base font-semibold text-ql-ink">
        {L('Action inbox', 'করণীয় ইনবক্স')}
      </h2>
      <div
        role="tablist"
        aria-labelledby={`${id}-heading`}
        className="grid grid-cols-2 gap-1 border-y border-ql-border bg-ql-surface-muted p-1.5 xl:grid-cols-4"
      >
        {tabs.map(({ id: tabId, label, count: countKey, icon: Icon }, index) => {
          const total = snapshot?.inbox[countKey];
          const active = index === selected;
          return (
            <button
              key={tabId}
              type="button"
              id={`${id}-tab-${tabId}`}
              role="tab"
              aria-selected={active}
              aria-controls={`${id}-panel`}
              tabIndex={active ? 0 : -1}
              onClick={() => setSelected(index)}
              onKeyDown={onTabKeyDown}
              className={`flex min-h-10 min-w-0 flex-wrap items-center gap-1 rounded-ql-control border px-2 py-1.5 text-start text-[12px] font-medium leading-4 transition-colors duration-[150ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus ${active ? 'border-ql-border-strong bg-ql-surface text-ql-ink' : 'border-transparent text-ql-ink-muted hover:bg-ql-surface hover:text-ql-ink'}`}
            >
              <Icon size={13} className="shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{localized(label)}</span>
              {total != null ? (
                <span className="ql-num text-[12px] text-ql-ink-muted">{formatCount(total, numeralScript)}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab.id}`}
        tabIndex={0}
        className="min-h-36 rounded-b-ql-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus"
      >
        {pending ? (
          <div className="space-y-3 p-4" aria-busy="true">
            <div className="ql-skeleton h-4 w-2/3" aria-hidden="true" />
            <div className="ql-skeleton h-4 w-1/2" aria-hidden="true" />
            <div className="ql-skeleton h-4 w-3/5" aria-hidden="true" />
          </div>
        ) : status === 'inaccessible' ? (
          <p className="p-4 text-sm text-ql-ink-muted">
            {L('Your role cannot view this queue.', 'আপনার ভূমিকা থেকে এই তালিকা দেখা যায় না।')}
          </p>
        ) : status === 'not_applicable' ? (
          <p className="p-4 text-sm text-ql-ink-muted">
            {L('This queue does not apply to this company.', 'এই তালিকা এই কোম্পানির জন্য প্রযোজ্য নয়।')}
          </p>
        ) : status !== 'ok' || count == null ? (
          <p className="p-4 text-sm text-ql-ink-muted">{L('This queue is unavailable.', 'এই তালিকা উপলব্ধ নয়।')}</p>
        ) : count === 0 ? (
          <p className="flex items-center gap-2 p-4 text-sm text-ql-ink-muted">
            <CircleCheck size={16} className="shrink-0 text-[rgb(var(--ql-success-ink))]" aria-hidden="true" />
            {localized(tab.empty)}
          </p>
        ) : (
          <>
            {items.length ? (
              <ul className="divide-y divide-ql-border">
                {items.map((item) => {
                  const target = targets[item.kind];
                  const title =
                    (locale === 'bn-BD' ? item.labelBn || item.label : item.label) || localized(target.title);
                  const href = inboxItemHref(item);
                  return (
                    <li
                      key={`${item.kind}:${item.id}`}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]"
                    >
                      <div className="min-w-0 flex-1 basis-28">
                        <p className="ql-num break-words font-medium text-ql-ink">{title}</p>
                        <p className="ql-num flex flex-wrap items-center gap-x-2 text-[12px] text-ql-ink-muted">
                          {item.date ? (
                            <time dateTime={item.date}>{dateFormat.format(new Date(`${item.date}T00:00:00Z`))}</time>
                          ) : null}
                          {item.amountMinor != null ? <span>{money(BigInt(item.amountMinor))}</span> : null}
                        </p>
                      </div>
                      {canOpen(target.section) ? (
                        <Link
                          to={href}
                          aria-label={`${localized(target.action)} · ${title}`}
                          className={inlineLinkClass}
                        >
                          {localized(target.action)}{' '}
                          <ArrowRight size={13} className="rtl:rotate-180" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ql-border px-4 py-2.5">
              {count > items.length ? (
                <span className="ql-num text-[12px] text-ql-ink-muted">
                  {L(`${formatCount(count, numeralScript)} total`, `মোট ${formatCount(count, numeralScript)}`)}
                </span>
              ) : null}
              {queueLinks[tab.id].map(([target, label]) =>
                canOpen(target.section) ? (
                  <Link key={target.path} to={target.path} className={inlineLinkClass}>
                    {localized(label)} <ArrowRight size={13} className="rtl:rotate-180" aria-hidden="true" />
                  </Link>
                ) : null,
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
