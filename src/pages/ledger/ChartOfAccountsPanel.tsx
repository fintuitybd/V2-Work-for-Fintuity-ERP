import { ChevronDown, ChevronRight, Lock, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { type SetupAccount } from '../../setup/api';
import { INPUT_CLASS } from '../setup/setupUi';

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

export function ChartOfAccountsPanel({ accounts }: { accounts: SetupAccount[] }) {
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
        (acc.parentCode ? (byCode.get(acc.parentCode) ?? null) : null);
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

  const typeTabs: Array<{
    key: 'ALL' | 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    en: string;
    bn: string;
  }> = [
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
          <button
            type="button"
            onClick={expandAllParents}
            disabled={isFiltered}
            className="ql-btn ql-btn-secondary min-h-10 text-xs"
          >
            {L('Expand all', 'সব খুলুন')}
          </button>
          <button
            type="button"
            onClick={collapseAllParents}
            disabled={isFiltered}
            className="ql-btn ql-btn-ghost min-h-10 text-xs"
          >
            {L('Collapse all', 'সব গুটিয়ে নিন')}
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div
          className="ql-seg flex-wrap"
          role="tablist"
          aria-label={L('Filter accounts by class', 'ধরন অনুযায়ী হিসাব ফিল্টার')}
        >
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
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ql-ink-muted"
            aria-hidden="true"
          />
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
              <th scope="col" className="text-left">
                {L('Code', 'কোড')}
              </th>
              <th scope="col" className="text-left">
                {L('Account hierarchy', 'হিসাব শ্রেণিবিন্যাস')}
              </th>
              <th scope="col" className="text-left">
                {L('Class', 'শ্রেণি')}
              </th>
              <th scope="col" className="text-left">
                {L('Subcategory & control', 'উপ-বিভাগ ও কন্ট্রোল')}
              </th>
              <th scope="col" className="text-left">
                {L('Status', 'অবস্থা')}
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleNodes.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-ql-ink-muted">
                  {L(
                    'No ledger accounts match the current search or class filter.',
                    'বর্তমান ফিল্টারে কোনো হিসাব পাওয়া যায়নি।',
                  )}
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
                            aria-label={
                              isCollapsed
                                ? L('Expand children', 'শাখা খুলুন')
                                : L('Collapse children', 'শাখা বন্ধ করুন')
                            }
                          >
                            {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          </button>
                        ) : (
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-ql-border-strong"
                            aria-hidden="true"
                          >
                            {depth > 0 ? '└' : '•'}
                          </span>
                        )}
                        <div className="min-w-0">
                          <span
                            className={`block truncate ${hasChildren ? 'font-semibold text-ql-ink' : 'font-medium text-ql-ink'}`}
                          >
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
                            {account.controlSubledger
                              ? humanizeEnumLabel(account.controlSubledger, locale)
                              : L('Control', 'কন্ট্রোল')}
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
