import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Landmark,
  Lock,
  Network,
  Scale,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { localized } from '../../core/i18n';
import { useAuth } from '../../auth/AuthContext';
import type { ServerPermission } from '../../auth/types';
import { usePreferences } from '../../preferences/AppPreferences';
import { setupApi, type FiscalPeriod, type SetupAccount } from '../../setup/api';
import { masterApi } from '../../masters/api';
import { ledgerApi, type JournalDetail as JournalDetailType, type JournalSummary } from '../../ledger/api';
import { apiErrorMessage, ErrorBanner, INPUT_CLASS, Notice } from '../setup/setupUi';
import { DataTableContainer } from '../../components/ui/DataTable';
import { PageHeader } from '../../shell/PageHeader';
import { JournalComposer } from './JournalComposer';
import { JournalDetail } from './JournalDetail';
import { TrialBalancePanel } from './TrialBalancePanel';
import { PeriodsPanel } from './PeriodsPanel';
import { OpeningBalancesPanel } from './OpeningBalancesPanel';
import { FixedAssetsPanel } from './FixedAssetsPanel';
import { RecurringJournalsPanel } from './RecurringJournalsPanel';
import { GuidedBannerCard } from '../../components/ui/GuidedBannerCard';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { formatDate, LedgerKpiCard, PoishaText, StatusChip } from './ledgerUi';

type TabKey = 'JOURNALS' | 'COA' | 'NEW' | 'TRIAL_BALANCE' | 'RECURRING' | 'FIXED_ASSETS' | 'PERIODS' | 'OPENING';
const TAB_KEYS: readonly TabKey[] = ['JOURNALS', 'COA', 'NEW', 'TRIAL_BALANCE', 'RECURRING', 'FIXED_ASSETS', 'PERIODS', 'OPENING'];

function tabFromQuery(value: string | null): TabKey | null {
  return value && (TAB_KEYS as readonly string[]).includes(value) ? (value as TabKey) : null;
}

const TAB_META: Array<{ key: TabKey; en: string; bn: string; icon: typeof BookOpen; permission?: ServerPermission }> = [
  { key: 'JOURNALS', en: 'Journals', bn: 'জার্নাল', icon: BookOpen, permission: 'VIEW_REPORTS' },
  { key: 'COA', en: 'Chart of accounts', bn: 'হিসাবের তালিকা', icon: Network, permission: 'VIEW_REPORTS' },
  { key: 'NEW', en: 'New journal', bn: 'নতুন জার্নাল', icon: FilePlus2, permission: 'POST_TO_GL' },
  { key: 'TRIAL_BALANCE', en: 'Trial balance', bn: 'রেওয়ামিল', icon: Scale, permission: 'VIEW_REPORTS' },
  { key: 'RECURRING', en: 'Recurring & accruals', bn: 'পৌনঃপুনিক ও বকেয়া', icon: CalendarClock, permission: 'VIEW_REPORTS' },
  { key: 'FIXED_ASSETS', en: 'Fixed assets', bn: 'স্থায়ী সম্পদ', icon: Building2, permission: 'VIEW_REPORTS' },
  { key: 'PERIODS', en: 'Periods', bn: 'হিসাবকাল', icon: CalendarClock },
  { key: 'OPENING', en: 'Opening balances', bn: 'উদ্বোধনী ব্যালেন্স', icon: Landmark },
];

function sourceText(source: string): string {
  return source
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

type CoaTreeNode = {
  account: SetupAccount;
  depth: number;
  hasChildren: boolean;
  childrenCount: number;
};

function accountTypeBadgeClass(accountType: string): string {
  switch (accountType) {
    case 'ASSET':
      return 'ql-badge-success';
    case 'LIABILITY':
      return 'ql-badge-warn';
    case 'EQUITY':
      return 'ql-badge-brand';
    case 'REVENUE':
      return 'ql-badge-info';
    case 'EXPENSE':
      return 'ql-badge-danger';
    default:
      return 'ql-badge-neutral';
  }
}

function ChartOfAccountsPanel({ accounts }: { accounts: SetupAccount[] }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'>('ALL');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const { childrenByParent, hasParentSet } = useMemo(() => {
    const idSet = new Set(accounts.map((a) => a.id));
    const byCode = new Map(accounts.map((a) => [a.code, a.id]));
    const childMap = new Map<string, SetupAccount[]>();
    const hasParent = new Set<string>();

    const sorted = [...accounts].sort((a, b) => a.code.localeCompare(b.code));
    for (const acc of sorted) {
      const resolvedParentId =
        (acc.parentId && idSet.has(acc.parentId) ? acc.parentId : null) ??
        (acc.parentCode ? byCode.get(acc.parentCode) ?? null : null);
      if (resolvedParentId && resolvedParentId !== acc.id) {
        hasParent.add(acc.id);
        const list = childMap.get(resolvedParentId) ?? [];
        list.push(acc);
        childMap.set(resolvedParentId, list);
      }
    }
    return { childrenByParent: childMap, hasParentSet: hasParent };
  }, [accounts]);

  const isFiltered = search.trim().length > 0 || typeFilter !== 'ALL';

  const visibleNodes = useMemo((): CoaTreeNode[] => {
    const query = search.trim().toLowerCase();
    if (isFiltered) {
      return [...accounts]
        .sort((a, b) => a.code.localeCompare(b.code))
        .filter((acc) => {
          if (typeFilter !== 'ALL' && acc.accountType !== typeFilter) return false;
          if (!query) return true;
          return (
            acc.code.toLowerCase().includes(query) ||
            acc.nameEn.toLowerCase().includes(query) ||
            (acc.nameBn?.toLowerCase().includes(query) ?? false) ||
            acc.subCategory.toLowerCase().includes(query)
          );
        })
        .map((acc) => ({
          account: acc,
          depth: 0,
          hasChildren: (childrenByParent.get(acc.id)?.length ?? 0) > 0,
          childrenCount: childrenByParent.get(acc.id)?.length ?? 0,
        }));
    }

    const rows: CoaTreeNode[] = [];
    const visited = new Set<string>();
    const roots = [...accounts].filter((a) => !hasParentSet.has(a.id)).sort((a, b) => a.code.localeCompare(b.code));

    const walk = (acc: SetupAccount, depth: number) => {
      if (visited.has(acc.id)) return;
      visited.add(acc.id);
      const children = childrenByParent.get(acc.id) ?? [];
      rows.push({
        account: acc,
        depth,
        hasChildren: children.length > 0,
        childrenCount: children.length,
      });
      if (children.length > 0 && !collapsedIds.has(acc.id)) {
        for (const child of children) {
          walk(child, Math.min(depth + 1, 6));
        }
      }
    };

    for (const root of roots) walk(root, 0);
    return rows;
  }, [accounts, childrenByParent, collapsedIds, hasParentSet, isFiltered, search, typeFilter]);

  const toggleNode = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const collapseAllParents = () => {
    setCollapsedIds(new Set(Array.from(childrenByParent.keys())));
  };

  const expandAllParents = () => {
    setCollapsedIds(new Set());
  };

  const typeTabs: Array<{ key: 'ALL' | 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'; en: string; bn: string }> = [
    { key: 'ALL', en: 'All', bn: 'সকল' },
    { key: 'ASSET', en: 'Asset', bn: 'সম্পদ' },
    { key: 'LIABILITY', en: 'Liability', bn: 'দায়' },
    { key: 'EQUITY', en: 'Equity', bn: 'ইকুইটি' },
    { key: 'REVENUE', en: 'Revenue', bn: 'আয়' },
    { key: 'EXPENSE', en: 'Expense', bn: 'ব্যয়' },
  ];

  return (
    <section className="ql-apple-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ql-ink">
            {L('Chart of Accounts hierarchy', 'হিসাবের তালিকা (শ্রেণিবিন্যাস)')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'IFRS-mapped ledger tree with control subledger locks, VAT/TDS tax tags, and active posting state.',
              'আইএফআরএস-ম্যাপকৃত লেজার শ্রেণিবিন্যাস, কন্ট্রোল সাবলেজার লক এবং সক্রিয় পোস্টিং অবস্থা।',
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={expandAllParents} disabled={isFiltered} className="ql-btn ql-btn-secondary min-h-10 text-xs">
            {L('Expand all', 'সব খুলুন')}
          </button>
          <button type="button" onClick={collapseAllParents} disabled={isFiltered} className="ql-btn ql-btn-ghost min-h-10 text-xs">
            {L('Collapse all', 'সব গুটিয়ে নিন')}
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="ql-seg flex-wrap" role="tablist" aria-label={L('Filter accounts by class', 'ধরন অনুযায়ী হিসাব ফিল্টার')}>
          {typeTabs.map((item) => {
            const active = typeFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active}
                onClick={() => setTypeFilter(item.key)}
                className="ql-seg-item text-xs"
              >
                {L(item.en, item.bn)}
              </button>
            );
          })}
        </div>

        <label className="relative min-w-[240px] flex-1 max-w-sm">
          <span className="sr-only">{L('Search accounts', 'হিসাব খুঁজুন')}</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={L('Search code, account name or category…', 'কোড, নাম বা বিভাগ খুঁজুন…')}
            className={`${INPUT_CLASS} pl-9`}
          />
        </label>
      </div>

      <DataTableContainer className="mt-4" maxHeightClassName="max-h-[640px]">
        <table className="ql-table w-full min-w-[820px] text-[13px]">
          <caption className="sr-only">{L('Chart of accounts', 'হিসাবের তালিকা')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">{L('Code', 'কোড')}</th>
              <th scope="col" className="text-left">{L('Account hierarchy', 'হিসাব শ্রেণিবিন্যাস')}</th>
              <th scope="col" className="text-left">{L('Class', 'শ্রেণি')}</th>
              <th scope="col" className="text-left">{L('Subcategory & control', 'উপ-বিভাগ ও কন্ট্রোল')}</th>
              <th scope="col" className="text-left">{L('Status', 'অবস্থা')}</th>
            </tr>
          </thead>
          <tbody>
            {visibleNodes.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-ql-ink-muted">
                  {L('No ledger accounts match the current search or class filter.', 'বর্তমান ফিল্টারে কোনো হিসাব পাওয়া যায়নি।')}
                </td>
              </tr>
            ) : (
              visibleNodes.map(({ account, depth, hasChildren, childrenCount }) => {
                const isCollapsed = collapsedIds.has(account.id);
                return (
                  <tr key={account.id} className={!account.isActive ? 'bg-ql-surface-muted/30 text-ql-ink-muted' : ''}>
                    <td className="ql-num whitespace-nowrap font-semibold text-ql-ink">{account.code}</td>
                    <td>
                      <div className="flex items-center gap-2" style={{ paddingLeft: `${depth * 22}px` }}>
                        {!isFiltered && hasChildren ? (
                          <button
                            type="button"
                            onClick={() => toggleNode(account.id)}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-ql-border bg-ql-surface text-ql-ink-muted hover:border-ql-border-strong hover:text-ql-ink"
                            aria-label={isCollapsed ? L('Expand children', 'শাখা খুলুন') : L('Collapse children', 'শাখা বন্ধ করুন')}
                          >
                            {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          </button>
                        ) : (
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-ql-border-strong" aria-hidden="true">
                            {depth > 0 ? '└' : '•'}
                          </span>
                        )}
                        <div className="min-w-0">
                          <span className={`block truncate ${hasChildren ? 'font-semibold text-ql-ink' : 'font-medium text-ql-ink'}`}>
                            {locale === 'bn-BD' && account.nameBn ? account.nameBn : account.nameEn}
                          </span>
                          {locale !== 'bn-BD' && account.nameBn ? (
                            <span className="block truncate text-xs text-ql-ink-muted">{account.nameBn}</span>
                          ) : null}
                        </div>
                        {!isFiltered && hasChildren ? (
                          <span className="ql-num rounded-full bg-ql-surface-muted px-2 py-0.5 text-xs text-ql-ink-muted">
                            {childrenCount}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className={`ql-badge ${accountTypeBadgeClass(account.accountType)}`}>
                        {humanizeEnumLabel(account.accountType, locale)}
                      </span>
                    </td>
                    <td className="text-xs text-ql-ink-muted">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{humanizeEnumLabel(account.subCategory, locale)}</span>
                        {account.isControl ? (
                          <span className="ql-badge ql-badge-neutral">
                            <Lock size={11} aria-hidden="true" />{' '}
                            {account.controlSubledger ? humanizeEnumLabel(account.controlSubledger, locale) : L('Control', 'কন্ট্রোল')}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className={`ql-badge ${account.isActive ? 'ql-badge-success' : 'ql-badge-danger'}`}>
                        {account.isActive ? L('Active', 'সক্রিয়') : L('Inactive', 'নিষ্ক্রিয়')}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </DataTableContainer>
    </section>
  );
}

function JournalListPanel({
  companyId,
  refreshToken,
  canCreate,
  selectedJournalId,
  compact,
  onOpen,
  onNew,
}: {
  companyId: string;
  refreshToken: number;
  canCreate: boolean;
  selectedJournalId: string | null;
  compact: boolean;
  onOpen: (journalId: string) => void;
  onNew: () => void;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const [entries, setEntries] = useState<JournalSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await ledgerApi.journals(companyId, {
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(status ? { status: status as JournalSummary['status'] } : {}),
        limit,
        offset,
      });
      setEntries(response.entries);
      setTotal(response.total);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, from, offset, status, to]);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  return (
    <section className="ql-apple-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ql-ink">
            {L('Journal listing', 'জার্নাল তালিকা')}
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L(
              'Select a journal row to inspect lines, approval status, and audit trail.',
              'লাইন, অনুমোদন অবস্থা এবং অডিট ট্রেইল দেখতে একটি জার্নাল সারি নির্বাচন করুন।',
            )}
          </p>
        </div>
        {canCreate ? (
          <button type="button" onClick={onNew} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
            <FilePlus2 size={15} aria-hidden="true" /> {L('New journal', 'নতুন জার্নাল')}
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('Status', 'স্ট্যাটাস')}
          <select value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }} className="ql-select mt-1 min-h-10 w-full text-[13px]">
            <option value="">{L('All statuses', 'সব স্ট্যাটাস')}</option>
            <option value="DRAFT">{L('Draft', 'খসড়া')}</option>
            <option value="SUBMITTED">{L('Submitted', 'জমা দেওয়া')}</option>
            <option value="APPROVED">{L('Approved', 'অনুমোদিত')}</option>
            <option value="POSTED">{L('Posted', 'পোস্টেড')}</option>
            <option value="REVERSED">{L('Reversed', 'বাতিল')}</option>
          </select>
        </label>
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('From', 'থেকে')}
          <input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setOffset(0); }} className={`${INPUT_CLASS} mt-1 min-h-10`} />
        </label>
        <label className="block text-[12px] font-semibold text-ql-ink-muted">
          {L('To', 'পর্যন্ত')}
          <input type="date" value={to} onChange={(event) => { setTo(event.target.value); setOffset(0); }} className={`${INPUT_CLASS} mt-1 min-h-10`} />
        </label>
        <div className="flex items-end">
          <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-10 w-full text-[13px]">
            {loading ? L('Loading…', 'লোড হচ্ছে…') : L('Apply filters', 'ফিল্টার প্রয়োগ')}
          </button>
        </div>
      </div>

      {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}

      <DataTableContainer className="mt-4">
        <table className={`ql-table w-full text-[13px] ${compact ? 'min-w-[600px]' : 'min-w-[900px]'}`}>
          <caption className="sr-only">{L('Journal entries', 'জার্নাল এন্ট্রি')}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left">{L('Number', 'নম্বর')}</th>
              <th scope="col" className="text-left">{L('Date', 'তারিখ')}</th>
              <th scope="col" className="text-left">{L('Narration', 'বিবরণ')}</th>
              {!compact ? <th scope="col" className="text-left">{L('Source', 'উৎস')}</th> : null}
              <th scope="col" className="text-left">{L('Status', 'স্ট্যাটাস')}</th>
              <th scope="col" className="text-right">{L('Debit', 'ডেবিট')}</th>
              {!compact ? <th scope="col" className="text-right">{L('Credit', 'ক্রেডিট')}</th> : null}
              {!compact ? <th scope="col" className="text-left">{L('Created by', 'তৈরি করেছেন')}</th> : null}
            </tr>
          </thead>
          <tbody>
            {loading && entries.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  <td colSpan={compact ? 5 : 8} className="py-3">
                    <div className="ql-skeleton h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={compact ? 5 : 8} className="text-center text-ql-ink-muted">
                  {L('No journals match these filters.', 'এই ফিল্টারে কোনো জার্নাল নেই।')}
                </td>
              </tr>
            ) : (
              entries.map((journal) => {
                const isSelected = selectedJournalId === journal.id;
                return (
                  <tr
                    key={journal.id}
                    onClick={() => onOpen(journal.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-ql-accent-soft/35 ring-1 ring-inset ring-ql-accent/40' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpen(journal.id);
                        }}
                        className="ql-num font-bold text-ql-accent hover:underline"
                      >
                        {journal.journalNumber ?? L('Draft', 'খসড়া')}
                      </button>
                      {journal.reversalJournalNumber ? (
                        <span className="ql-num ml-1 text-[12px] text-ql-danger">→ {journal.reversalJournalNumber}</span>
                      ) : null}
                    </td>
                    <td className="ql-num whitespace-nowrap">{formatDate(journal.postingDate, locale)}</td>
                    <td className="max-w-[240px]">
                      <p className="truncate font-medium text-ql-ink">{journal.narrationEn}</p>
                      {journal.sourceDocRef ? <span className="ql-num block truncate text-[12px] text-ql-ink-subtle">{journal.sourceDocRef}</span> : null}
                    </td>
                    {!compact ? <td className="text-ql-ink-muted">{sourceText(journal.sourceModule)}</td> : null}
                    <td><StatusChip status={journal.status} /></td>
                    <td className="text-right"><PoishaText value={journal.totalDebitPoisha} /></td>
                    {!compact ? <td className="text-right"><PoishaText value={journal.totalCreditPoisha} /></td> : null}
                    {!compact ? <td className="text-ql-ink-muted">{journal.createdByName}</td> : null}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </DataTableContainer>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-ql-ink-muted">
        <span className="ql-num">
          {L('Showing', 'দেখানো হচ্ছে')} {entries.length === 0 ? 0 : offset + 1}–{offset + entries.length} {L('of', 'এর মধ্যে')} {total}
        </span>
        <div className="flex gap-2">
          <button type="button" onClick={() => setOffset((value) => Math.max(0, value - limit))} disabled={offset === 0 || loading} className="ql-btn ql-btn-ghost min-h-9 text-[12px]">
            <ChevronLeft size={13} aria-hidden="true" /> {L('Previous', 'পূর্ববর্তী')}
          </button>
          <button type="button" onClick={() => setOffset((value) => value + limit)} disabled={offset + entries.length >= total || loading} className="ql-btn ql-btn-ghost min-h-9 text-[12px]">
            {L('Next', 'পরবর্তী')} <ChevronRight size={13} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

export default function LedgerPage() {
  const auth = useAuth();
  const vault = usePreferences();
  const { locale } = vault;
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const [searchParams] = useSearchParams();
  const requestedTab = tabFromQuery(searchParams.get('tab'));
  const requestedJournal = searchParams.get('journal');
  const [tab, setTab] = useState<TabKey>(requestedTab ?? 'JOURNALS');
  const [accounts, setAccounts] = useState<SetupAccount[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; code: string; nameEn: string }>>([]);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [selectedJournalId, setSelectedJournalId] = useState<string | null>(null);
  const [selectedJournal, setSelectedJournal] = useState<JournalDetailType | null>(null);
  const [editingJournal, setEditingJournal] = useState<JournalDetailType | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    if (!requestedTab) return;
    setTab(requestedTab);
    setSelectedJournalId(null);
    setEditingJournal(null);
  }, [requestedTab]);

  useEffect(() => {
    if (!requestedJournal) return;
    setSelectedJournalId(requestedJournal);
    setTab('JOURNALS');
  }, [requestedJournal]);

  const canPost = auth.hasCompanyPermission('POST_TO_GL');
  const canApprove = auth.hasCompanyPermission('APPROVE_HIGH_VALUE');
  const canReverse = auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL');
  const canManagePeriods = auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS');

  const loadReferences = useCallback(async () => {
    if (!companyId) return;
    setReferenceError(null);
    try {
      const [accountResponse, periodResponse, branchResponse] = await Promise.all([
        setupApi.accounts(companyId),
        setupApi.periods(companyId),
        masterApi.branches(companyId, false),
      ]);
      setAccounts(accountResponse.accounts);
      setPeriods(periodResponse.periods);
      setBranches(branchResponse.branches.map((branch) => ({ id: branch.id, code: branch.code, nameEn: branch.nameEn })));
    } catch (caught) {
      setReferenceError(apiErrorMessage(caught));
    }
  }, [companyId]);

  useEffect(() => {
    void loadReferences();
  }, [loadReferences]);

  useEffect(() => {
    if (!companyId || !selectedJournalId) {
      setSelectedJournal(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    ledgerApi
      .journal(companyId, selectedJournalId)
      .then((response) => {
        if (!cancelled) setSelectedJournal(response.journal);
      })
      .catch((caught) => {
        if (!cancelled) setDetailError(apiErrorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, selectedJournalId, refreshToken]);

  const notify = useCallback(
    (message: string, tone: 'success' | 'warning' | 'error' = 'success') => {
      vault.publishToast({
        tone,
        title: tone === 'success' ? L('Ledger updated', 'লেজার হালনাগাদ') : L('Ledger action', 'লেজার কার্যক্রম'),
        message,
      });
    },
    [L, vault],
  );

  const refresh = useCallback(
    async (message?: string) => {
      setRefreshToken((value) => value + 1);
      if (message) notify(message);
    },
    [notify],
  );

  const openJournal = useCallback((journalId: string) => {
    setSelectedJournalId(journalId);
    setTab('JOURNALS');
  }, []);

  const visibleTabs = useMemo(
    () => TAB_META.filter((meta) => !meta.permission || auth.hasCompanyPermission(meta.permission)),
    [auth],
  );

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((meta) => meta.key === tab)) {
      setTab(visibleTabs[0]!.key);
      setSelectedJournalId(null);
      setEditingJournal(null);
    }
  }, [tab, visibleTabs]);

  const openPeriods = useMemo(() => periods.filter((p) => p.status === 'OPEN'), [periods]);
  const currentOpenPeriod = openPeriods[0] ?? periods[0] ?? null;
  const activeAccountsCount = useMemo(() => accounts.filter((a) => a.isActive).length, [accounts]);
  const controlAccountsCount = useMemo(() => accounts.filter((a) => a.isControl).length, [accounts]);

  if (!company) {
    return (
      <section className="ql-apple-card p-6">
        <h1 className="text-[22px] font-semibold text-ql-ink">{L('No company selected', 'কোনো কোম্পানি নির্বাচিত নয়')}</h1>
        <p className="mt-2 text-[14px] text-ql-ink-muted">
          {L('Choose a company before opening the ledger.', 'লেজার খোলার আগে একটি কোম্পানি নির্বাচন করুন।')}
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('General ledger', 'সাধারণ লেজার')}
        description={L(
          'Journals, chart of accounts hierarchy, reversals, opening balances, and your trial balance stay synchronized together. Posted entries remain safely preserved in history and can be corrected cleanly with a linked reversal.',
          'জার্নাল, হিসাবের তালিকা, রিভার্সাল, উদ্বোধনী ব্যালেন্স ও রেওয়ামিল একত্রে সমন্বিত থাকে। পোস্ট করা এন্ট্রি ইতিহাসে সুরক্ষিত থাকে এবং প্রয়োজন হলে লিংকড রিভার্সালের মাধ্যমে সংশোধন করা যায়।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company.legalName}</span>
            <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(company.role, locale)}</span>
            {!canPost ? <span className="ql-badge ql-badge-warning">{L('Read-only', 'শুধু পাঠযোগ্য')}</span> : null}
          </>
        }
      />

      {referenceError ? <ErrorBanner message={referenceError} /> : null}
      {periods.length === 0 ? (
        <Notice
          message={L(
            'No accounting periods are configured. Create a fiscal year in company setup before posting.',
            'কোনো হিসাবকাল নির্ধারিত নেই। পোস্ট করার আগে কোম্পানি সেটআপে অর্থবছর তৈরি করুন।',
          )}
          tone="warning"
        />
      ) : null}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <LedgerKpiCard
          label={L('Active posting period', 'সক্রিয় হিসাবকাল')}
          value={currentOpenPeriod ? currentOpenPeriod.code : '—'}
          hint={
            currentOpenPeriod
              ? `${formatDate(currentOpenPeriod.startDate, locale)} → ${formatDate(currentOpenPeriod.endDate, locale)}`
              : L('No fiscal calendar loaded', 'কোনো অর্থবছর পাওয়া যায়নি')
          }
          tone={currentOpenPeriod ? 'accent' : 'warning'}
          icon={<CalendarClock size={17} />}
        />
        <LedgerKpiCard
          label={L('Chart of accounts', 'হিসাবের তালিকা')}
          value={activeAccountsCount}
          hint={L(`${controlAccountsCount} locked control account(s)`, `${controlAccountsCount}টি লককৃত কন্ট্রোল হিসাব`)}
          icon={<Network size={17} />}
        />
        <LedgerKpiCard
          label={L('Open periods', 'খোলা হিসাবকাল')}
          value={`${openPeriods.length} / ${periods.length}`}
          hint={L('Period locks protect posted trial balances', 'হিসাবকাল লক পোস্টকৃত রেওয়ামিল সুরক্ষিত রাখে')}
          tone={openPeriods.length > 0 ? 'positive' : 'warning'}
          icon={<BookOpen size={17} />}
        />
        <LedgerKpiCard
          label={L('Posting authority', 'পোস্টিং ক্ষমতা')}
          value={canPost ? (canApprove ? L('Maker & Checker', 'প্রস্তুত ও অনুমোদক') : L('Preparer', 'প্রস্তুতকারী')) : L('Viewer', 'দর্শক')}
          hint={L('Immutable hash-chained journal control', 'অপরিবর্তনীয় হ্যাশ-চেইনড জার্নাল নিয়ন্ত্রণ')}
          icon={<ShieldCheck size={17} />}
        />
      </div>

      <div role="tablist" aria-label={L('Ledger sections', 'লেজার বিভাগ')} className="ql-tab-bar">
        {visibleTabs.map((meta) => {
          const Icon = meta.icon;
          const active = tab === meta.key;
          return (
            <button
              key={meta.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-active={active}
              onClick={() => {
                setTab(meta.key);
                if (meta.key !== 'NEW') setEditingJournal(null);
                if (meta.key === 'JOURNALS') setSelectedJournalId(null);
              }}
              className="ql-tab-item"
            >
              <Icon size={15} className={active ? 'text-ql-accent' : 'text-ql-ink-muted'} /> {L(meta.en, meta.bn)}
            </button>
          );
        })}
      </div>

      <GuidedBannerCard
        kicker={L('Double-entry & NBR audit workflow', 'ডাবল-এন্ট্রি ও এনবিআর অডিট ওয়ার্কফ্লো')}
        title={L(
          'How the General Ledger stays balanced and audit-ready',
          'সাধারণ লেজার কীভাবে সুষম ও অডিট-প্রস্তুত থাকে',
        )}
        description={L(
          'Draft journals can be saved while in progress. Once posted, every entry is sealed into the SHA-256 hash chain and feeds the Trial Balance, Fixed Asset Schedule, and 9-Tab Audit Pack automatically.',
          'খসড়া জার্নাল কাজ চলাকালীন সংরক্ষণ করা যায়। পোস্ট করার পর প্রতিটি এন্ট্রি SHA-256 হ্যাশ চেইনে সিল করা হয় এবং রেওয়ামিল, স্থায়ী সম্পদ তফসিল ও ৯-ট্যাব অডিট প্যাকে যুক্ত হয়।',
        )}
        steps={[
          { label: L('Open accounting period', 'হিসাবকাল খুলুন'), done: periods.some((p) => p.status === 'OPEN') },
          { label: L('Chart of accounts ready', 'হিসাবের তালিকা প্রস্তুত'), done: accounts.length > 0 },
          { label: L('Record or post balanced journals', 'সুষম জার্নাল রেকর্ড বা পোস্ট করুন'), done: true },
        ]}
        actionLabel={canPost && tab !== 'NEW' ? L('Compose manual journal', 'ম্যানুয়াল জার্নাল লিখুন') : undefined}
        onAction={
          canPost && tab !== 'NEW'
            ? () => {
                setEditingJournal(null);
                setTab('NEW');
              }
            : undefined
        }
      />

      {tab === 'JOURNALS' ? (
        selectedJournalId ? (
          <div className="grid gap-4 xl:grid-cols-12">
            <div className="xl:col-span-6">
              <JournalListPanel
                companyId={companyId}
                refreshToken={refreshToken}
                canCreate={canPost}
                selectedJournalId={selectedJournalId}
                compact
                onOpen={openJournal}
                onNew={() => {
                  setEditingJournal(null);
                  setTab('NEW');
                }}
              />
            </div>
            <div className="xl:col-span-6 xl:sticky xl:top-24 xl:self-start">
              {detailLoading ? (
                <section className="ql-apple-card space-y-3 p-6" role="status" aria-label={L('Loading journal…', 'জার্নাল লোড হচ্ছে…')}>
                  <div className="ql-skeleton h-6 w-48" />
                  <div className="ql-skeleton h-4 w-full" />
                  <div className="ql-skeleton h-24 w-full" />
                </section>
              ) : detailError ? (
                <ErrorBanner message={detailError} />
              ) : selectedJournal ? (
                <JournalDetail
                  companyId={companyId}
                  journal={selectedJournal}
                  periods={periods}
                  canPost={canPost}
                  canApprove={canApprove}
                  canReverse={canReverse}
                  onUpdated={(message) => refresh(message)}
                  onEdit={() => {
                    setEditingJournal(selectedJournal);
                    setSelectedJournalId(null);
                    setTab('NEW');
                  }}
                  onBack={() => setSelectedJournalId(null)}
                  onOpenJournal={openJournal}
                />
              ) : null}
            </div>
          </div>
        ) : (
          <JournalListPanel
            companyId={companyId}
            refreshToken={refreshToken}
            canCreate={canPost}
            selectedJournalId={null}
            compact={false}
            onOpen={openJournal}
            onNew={() => {
              setEditingJournal(null);
              setTab('NEW');
            }}
          />
        )
      ) : null}

      {tab === 'COA' ? <ChartOfAccountsPanel accounts={accounts} /> : null}

      {tab === 'NEW' ? (
        <JournalComposer
          key={editingJournal?.id ?? 'new'}
          companyId={companyId}
          accounts={accounts}
          periods={periods}
          branches={branches}
          initial={editingJournal}
          canPost={canPost}
          onSaved={(journal, message) => {
            setEditingJournal(null);
            setSelectedJournalId(journal.id);
            setTab('JOURNALS');
            notify(message);
          }}
          onCancel={() => {
            setEditingJournal(null);
            setTab('JOURNALS');
          }}
        />
      ) : null}

      {tab === 'TRIAL_BALANCE' ? (
        <TrialBalancePanel
          companyId={companyId}
          periods={periods}
          refreshToken={refreshToken}
          onOpenJournal={openJournal}
        />
      ) : null}

      {tab === 'PERIODS' ? (
        <PeriodsPanel
          companyId={companyId}
          periods={periods}
          canManage={canManagePeriods}
          onChanged={async (message) => {
            await loadReferences();
            await refresh(message);
          }}
        />
      ) : null}

      {tab === 'OPENING' ? (
        <OpeningBalancesPanel
          companyId={companyId}
          canSubmit={canPost}
          canApprove={canApprove}
          canPost={canPost}
          refreshToken={refreshToken}
          onChanged={(message) => refresh(message)}
          onOpenJournal={openJournal}
        />
      ) : null}

      {tab === 'FIXED_ASSETS' ? (
        <FixedAssetsPanel
          companyId={companyId}
          accounts={accounts}
          periods={periods}
          canPost={canPost}
          refreshToken={refreshToken}
          onOpenJournal={openJournal}
          onChanged={(message) => refresh(message)}
        />
      ) : null}

      {tab === 'RECURRING' ? (
        <RecurringJournalsPanel
          companyId={companyId}
          accounts={accounts}
          canPost={canPost}
          refreshToken={refreshToken}
          onOpenJournal={openJournal}
          onChanged={(message) => refresh(message)}
        />
      ) : null}
    </div>
  );
}
