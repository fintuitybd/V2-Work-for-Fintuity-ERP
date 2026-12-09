import { useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  FilePlus2,
  FileText,
  Landmark,
  Loader2,
  Package,
  Receipt,
  Search,
  ShieldCheck,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import type { ServerPermission } from '../auth/types';
import { ledgerApi } from '../ledger/api';
import { masterApi } from '../masters/api';
import { usePreferences } from '../preferences/AppPreferences';
import { purchaseApi } from '../purchases/api';
import { queryKeys } from '../query/keys';
import { appQueryClient } from '../query/queryClient';
import { salesApi } from '../sales/api';
import { setupApi } from '../setup/api';
import { visibleNavigationHubs, visibleNavigationSections, type NavigationSection } from './navigation';

export type RowKind = 'NAVIGATION' | 'ACTION' | 'ENTITY';

export interface PaletteRow {
  id: string;
  kind: RowKind;
  label: string;
  detail: string;
  href: string;
  icon?: typeof Search;
}

export function filterPaletteRows<T extends { label: string; detail: string }>(
  rows: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const term = query.trim().toLowerCase();
  if (!term) return rows.slice(0, limit);
  return rows
    .filter((row) => `${row.label} ${row.detail}`.toLowerCase().includes(term))
    .slice(0, limit);
}

export function nextPaletteIndex(current: number, key: string, length: number): number {
  if (length <= 0) return 0;
  const clamped = Math.max(0, Math.min(current, length - 1));
  if (key === 'ArrowDown') return (clamped + 1) % length;
  if (key === 'ArrowUp') return (clamped - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return clamped;
}

interface ActionDefinition {
  id: string;
  labelEn: string;
  labelBn: string;
  detailEn: string;
  detailBn: string;
  href: string;
  icon: typeof Search;
  permissions: ServerPermission[];
  anyPermission?: boolean;
}

const FIXED_ACTIONS: readonly ActionDefinition[] = [
  {
    id: 'new-invoice',
    labelEn: 'New Sales Invoice',
    labelBn: 'নতুন বিক্রয় চালান',
    detailEn: 'Sales → New invoice',
    detailBn: 'বিক্রয় → নতুন চালান',
    href: '/app/sales/new',
    icon: FilePlus2,
    permissions: ['CREATE_COMMERCIAL_DRAFT'],
  },
  {
    id: 'new-bill',
    labelEn: 'New Purchase Bill',
    labelBn: 'নতুন ক্রয় বিল',
    detailEn: 'Purchases → New bill',
    detailBn: 'ক্রয় → নতুন বিল',
    href: '/app/purchases/new',
    icon: ShoppingCart,
    permissions: ['CREATE_COMMERCIAL_DRAFT'],
  },
  {
    id: 'receipt',
    labelEn: 'Record Receipt',
    labelBn: 'প্রাপ্তি লিপিবদ্ধ করুন',
    detailEn: 'Sales → Receipts',
    detailBn: 'বিক্রয় → প্রাপ্তি',
    href: '/app/sales/receipts',
    icon: Receipt,
    permissions: ['POST_TO_GL'],
  },
  {
    id: 'payment',
    labelEn: 'Pay Supplier',
    labelBn: 'সরবরাহকারীকে পরিশোধ',
    detailEn: 'Purchases → Payments',
    detailBn: 'ক্রয় → পরিশোধ',
    href: '/app/purchases/payments',
    icon: Landmark,
    permissions: ['POST_TO_GL'],
  },
  {
    id: 'new-journal',
    labelEn: 'New Journal',
    labelBn: 'নতুন জার্নাল',
    detailEn: 'Accounting → Journals',
    detailBn: 'হিসাবরক্ষণ → জার্নাল',
    href: '/app/accounting/journals',
    icon: BookOpen,
    permissions: ['POST_TO_GL'],
  },
  {
    id: 'reconcile',
    labelEn: 'Reconcile bank or MFS',
    labelBn: 'ব্যাংক বা এমএফএস মিলকরণ',
    detailEn: 'Banking → Reconcile',
    detailBn: 'ব্যাংকিং → মিলকরণ',
    href: '/app/banking/reconcile',
    icon: Landmark,
    permissions: ['VIEW_REPORTS', 'POST_TO_GL'],
    anyPermission: true,
  },
  {
    id: 'reports',
    labelEn: 'Open management reports',
    labelBn: 'ব্যবস্থাপনা রিপোর্ট খুলুন',
    detailEn: 'People & Reports → Statements',
    detailBn: 'কর্মী ও রিপোর্ট → বিবরণী',
    href: '/app/reports',
    icon: FileText,
    permissions: ['VIEW_REPORTS'],
  },
  {
    id: 'close',
    labelEn: 'Prepare the period close',
    labelBn: 'হিসাবকাল সমাপনী প্রস্তুত করুন',
    detailEn: 'Accounting → Close & controls',
    detailBn: 'হিসাবরক্ষণ → সমাপনী ও নিয়ন্ত্রণ',
    href: '/app/accounting/close',
    icon: Building2,
    permissions: ['SUBMIT_CLOSE_MAKER', 'VIEW_REPORTS'],
    anyPermission: true,
  },
  {
    id: 'masters',
    labelEn: 'Open master data',
    labelBn: 'মাস্টার ডেটা খুলুন',
    detailEn: 'Accounting → Master data',
    detailBn: 'হিসাবরক্ষণ → মাস্টার ডেটা',
    href: '/app/accounting/masters',
    icon: Users,
    permissions: ['MANAGE_MASTERS_AND_COA'],
  },
  {
    id: 'audit',
    labelEn: 'Open the audit log',
    labelBn: 'অডিট লগ খুলুন',
    detailEn: 'Accounting → Audit log',
    detailBn: 'হিসাবরক্ষণ → অডিট লগ',
    href: '/app/accounting/audit',
    icon: ShieldCheck,
    permissions: ['VIEW_REPORTS'],
  },
  {
    id: 'setup',
    labelEn: 'Open company settings',
    labelBn: 'কোম্পানি সেটিংস খুলুন',
    detailEn: 'Settings → Company',
    detailBn: 'সেটিংস → কোম্পানি',
    href: '/app/settings/company',
    icon: Building2,
    permissions: ['MANAGE_COMPANY_SETTINGS'],
  },
];

interface RecordSearchResponse {
  rows: PaletteRow[];
  failedSources: string[];
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <CommandPaletteModal onClose={onClose} />;
}

function CommandPaletteModal({ onClose }: { onClose: () => void }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const existingQueryClient = useContext(QueryClientContext);
  const queryClient = existingQueryClient ?? appQueryClient;
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [query, setQuery] = useState('');
  const [entityRows, setEntityRows] = useState<PaletteRow[]>([]);
  const [degradedSources, setDegradedSources] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const tokenRef = useRef(0);
  const companyId = auth.activeCompany?.id ?? '';

  const can = useCallback(
    (permissions: ServerPermission[]) => permissions.some((permission) => auth.hasCompanyPermission(permission)),
    [auth],
  );

  const navigationRows = useMemo<PaletteRow[]>(() => {
    const hubs = visibleNavigationHubs(auth).map((hub) => ({
      id: `hub:${hub.key}`,
      kind: 'NAVIGATION' as const,
      label: L(hub.labelEn, hub.labelBn),
      detail: L('Hub', 'হাব'),
      href: hub.defaultPath,
      icon: Search,
    }));
    const sections = visibleNavigationSections(auth)
      .filter((section) => section.key !== 'HOME')
      .map((section: NavigationSection) => ({
        id: `nav:${section.key}`,
        kind: 'NAVIGATION' as const,
        label: L(section.labelEn, section.labelBn),
        detail: L(section.descriptionEn, section.descriptionBn),
        href: section.path,
        icon: iconFor(section),
      }));
    return [...sections, ...hubs];
  }, [auth, L]);

  const actionRows = useMemo<PaletteRow[]>(
    () =>
      FIXED_ACTIONS.filter(
        (action) =>
          !(auth.excludedSections.includes('PURCHASES') && action.href.startsWith('/app/purchases')) &&
          (action.anyPermission ? can(action.permissions) : action.permissions.every((permission) => can([permission]))),
      ).map((action) => ({
        id: `action:${action.id}`,
        kind: 'ACTION',
        label: L(action.labelEn, action.labelBn),
        detail: L(action.detailEn, action.detailBn),
        href: action.href,
        icon: action.icon,
      })),
    [auth.excludedSections, can, L],
  );

  useEffect(() => {
    setQuery('');
    setEntityRows([]);
    setDegradedSources([]);
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (focusable.length === 0) {
        event.preventDefault();
        inputRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) {
        previous.focus();
      }
    };
  }, [onClose]);

  const searchEntities = useCallback(
    async (term: string): Promise<RecordSearchResponse> => {
      if (!companyId) return { rows: [], failedSources: [] };
      const sources: Array<{ sourceLabel: string; run: Promise<PaletteRow[]> }> = [];
      const canReadSales = can(['CREATE_COMMERCIAL_DRAFT', 'VIEW_REPORTS', 'VIEW_LIMITED_REPORTS']);
      const canReadMasters = can(['MANAGE_MASTERS_AND_COA', 'CREATE_COMMERCIAL_DRAFT', 'VIEW_REPORTS']);

      if (canReadSales) {
        sources.push({
          sourceLabel: L('Sales', 'বিক্রয়'),
          run: salesApi.documents(companyId, { search: term, limit: 5 }).then((response) =>
            response.entries.map((entry) => ({
              id: `sales:${entry.id}`,
              kind: 'ENTITY' as const,
              label: entry.documentNo ?? L('Draft invoice', 'খসড়া চালান'),
              detail: `${L('Sales', 'বিক্রয়')} · ${entry.partyNameEn} · ${entry.status}`,
              href: `/app/sales/invoices/${encodeURIComponent(entry.id)}`,
              icon: Receipt,
            })),
          ),
        });
        if (!auth.excludedSections.includes('PURCHASES')) {
          sources.push({
            sourceLabel: L('Purchases', 'ক্রয়'),
            run: purchaseApi.documents(companyId, { search: term, limit: 5 }).then((response) =>
              response.entries.map((entry) => ({
                id: `purchase:${entry.id}`,
                kind: 'ENTITY' as const,
                label: entry.documentNo ?? entry.supplierInvoiceNo,
                detail: `${L('Purchase', 'ক্রয়')} · ${entry.partyNameEn} · ${entry.status}`,
                href: `/app/purchases/bills/${encodeURIComponent(entry.id)}`,
                icon: ShoppingCart,
              })),
            ),
          });
        }
      }

      if (canReadMasters) {
        if (!auth.excludedSections.includes('MASTERS')) {
          sources.push({
            sourceLabel: L('Parties', 'পক্ষ'),
            run: masterApi.parties(companyId, { search: term, pageSize: 5 }).then((response) =>
              response.parties.map((party) => ({
                id: `party:${party.id}`,
                kind: 'ENTITY' as const,
                label: party.nameEn,
                detail: `${L('Party', 'পক্ষ')} · ${party.code} · ${party.type}`,
                href: `/app/accounting/masters?tab=PARTIES&search=${encodeURIComponent(party.code)}`,
                icon: Users,
              })),
            ),
          });
        }
        if (!auth.excludedSections.includes('INVENTORY')) {
          sources.push({
            sourceLabel: L('Items', 'আইটেম'),
            run: masterApi.items(companyId, { search: term, pageSize: 5 }).then((response) =>
              response.items.map((item) => ({
                id: `item:${item.id}`,
                kind: 'ENTITY' as const,
                label: item.nameEn,
                detail: `${L('Item', 'আইটেম')} · ${item.sku} · ${item.unit}`,
                href: `/app/accounting/inventory?search=${encodeURIComponent(item.sku)}`,
                icon: Package,
              })),
            ),
          });
        }
        if (!auth.excludedSections.includes('SETUP')) {
          sources.push({
            sourceLabel: L('Accounts', 'হিসাব'),
            run: setupApi.accounts(companyId, { search: term }).then((response) =>
              response.accounts.slice(0, 5).map((account) => ({
                id: `account:${account.id}`,
                kind: 'ENTITY' as const,
                label: `${account.code} · ${account.nameEn}`,
                detail: `${L('Account', 'হিসাব')} · ${account.accountType} · ${account.controlSubledger}`,
                href: `/app/accounting/coa?account=${encodeURIComponent(account.code)}`,
                icon: FileText,
              })),
            ),
          });
        }
      }

      if (auth.hasCompanyPermission('VIEW_REPORTS')) {
        sources.push({
          sourceLabel: L('Journals', 'জার্নাল'),
          run: ledgerApi.journals(companyId, { q: term, limit: 5 }).then((response) =>
            response.entries.map((entry) => ({
              id: `journal:${entry.id}`,
              kind: 'ENTITY' as const,
              label: entry.journalNumber ?? L('Draft journal', 'খসড়া জার্নাল'),
              detail: `${L('Journal', 'জার্নাল')} · ${entry.narrationEn} · ${entry.status}`,
              href: `/app/accounting/journals/${encodeURIComponent(entry.id)}`,
              icon: BookOpen,
            })),
          ),
        });
      }

      const settled = await Promise.allSettled(sources.map((source) => source.run));
      const rows: PaletteRow[] = [];
      const failedSources: string[] = [];
      settled.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          rows.push(...result.value);
        } else {
          failedSources.push(sources[index]!.sourceLabel);
        }
      });

      return {
        rows: rows.slice(0, 12),
        failedSources,
      };
    },
    [auth, can, companyId, L],
  );

  useEffect(() => {
    if (!companyId) {
      ++tokenRef.current;
      setEntityRows([]);
      setDegradedSources([]);
      setSearching(false);
      return undefined;
    }
    const term = query.trim();
    if (term.length < 2) {
      ++tokenRef.current;
      setEntityRows([]);
      setDegradedSources([]);
      setSearching(false);
      return undefined;
    }
    const token = ++tokenRef.current;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void queryClient
        .fetchQuery({
          queryKey: queryKeys.search.records(companyId, term),
          queryFn: () => searchEntities(term),
          staleTime: 15_000,
        })
        .then((result) => {
          if (token !== tokenRef.current) return;
          setEntityRows(result.rows);
          setDegradedSources(result.failedSources);
          setActiveIndex(0);
        })
        .catch(() => {
          if (token === tokenRef.current) {
            setEntityRows([]);
            setDegradedSources([L('Record search', 'রেকর্ড অনুসন্ধান')]);
          }
        })
        .finally(() => {
          if (token === tokenRef.current) setSearching(false);
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [companyId, L, query, queryClient, searchEntities]);

  const rows = useMemo(
    () => [
      ...filterPaletteRows(navigationRows, query),
      ...filterPaletteRows(actionRows, query),
      ...entityRows,
    ],
    [actionRows, entityRows, navigationRows, query],
  );

  useEffect(() => {
    setActiveIndex((index) => (rows.length === 0 ? 0 : Math.min(index, rows.length - 1)));
  }, [rows.length]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-palette-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const openRow = (row: PaletteRow | undefined) => {
    if (!row) return;
    onClose();
    navigate(row.href);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActiveIndex((index) => nextPaletteIndex(index, event.key, rows.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openRow(rows[activeIndex]);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex items-start justify-center p-3 pt-[8vh] sm:p-6 sm:pt-[12vh]">
      <div
        className="absolute inset-0 bg-ql-ink/45 backdrop-blur-[2px] [.hc_&]:backdrop-blur-none"
        aria-hidden
        onMouseDown={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={L('Search and commands', 'অনুসন্ধান ও কমান্ড')}
        className="relative w-full max-w-2xl overflow-hidden rounded-ql-modal border border-ql-border bg-ql-surface shadow-ql-popover"
      >
        <div className="flex items-center gap-2.5 border-b border-ql-border px-4 py-1.5">
          <Search size={18} className="shrink-0 text-ql-accent" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder={L(
              'Search invoices, bills, parties, items, accounts, journals, or screens…',
              'চালান, বিল, পক্ষ, আইটেম, হিসাব, জার্নাল বা স্ক্রিন খুঁজুন…',
            )}
            aria-label={L('Search', 'অনুসন্ধান')}
            aria-controls={rows.length > 0 ? 'command-palette-results' : undefined}
            aria-activedescendant={rows.length > 0 ? `palette-row-${activeIndex}` : undefined}
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-autocomplete="list"
            className="min-h-11 w-full bg-transparent text-[14px] font-medium text-ql-ink outline-none placeholder:text-ql-ink-subtle"
          />
          {searching ? (
            <Loader2 size={16} className="animate-spin text-ql-accent" aria-label={L('Searching', 'অনুসন্ধান চলছে')} />
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={L('Close command palette', 'কমান্ড প্যালেট বন্ধ করুন')}
            className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface px-2 text-[12px] font-medium text-ql-ink-muted transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <span className="hidden text-[12px] sm:inline" aria-hidden="true">
              Esc
            </span>
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {degradedSources.length > 0 ? (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-ql-border bg-ql-warning-soft px-4 py-2 text-[12px] font-medium text-ql-warning"
          >
            <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
            <span>
              {L(
                `Some live record sources could not be queried: ${degradedSources.join(', ')}.`,
                `কিছু লাইভ রেকর্ড উৎস অনুসন্ধান করা যায়নি: ${degradedSources.join(', ')}।`,
              )}
            </span>
          </div>
        ) : null}

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {rows.length === 0 ? (
            <div className="px-3 py-8 text-center text-[13px] text-ql-ink-muted">
              {query.trim().length < 2
                ? L('Type at least two characters to search records.', 'রেকর্ড খুঁজতে কমপক্ষে দুটি অক্ষর টাইপ করুন।')
                : searching
                  ? L('Searching…', 'অনুসন্ধান চলছে…')
                  : L('No matching records or screens.', 'মিলে যাওয়া কোনো রেকর্ড বা স্ক্রিন নেই।')}
            </div>
          ) : (
            <ul id="command-palette-results" ref={listRef} role="listbox" aria-label={L('Results', 'ফলাফল')}>
              {rows.map((row, index) => {
                const Icon = row.icon ?? Search;
                const active = index === activeIndex;
                return (
                  <li
                    key={row.id}
                    id={`palette-row-${index}`}
                    data-palette-index={index}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      openRow(row);
                    }}
                    className={`flex cursor-pointer items-center gap-3 rounded-ql-control px-3 py-2 transition-colors ${
                      active
                        ? 'bg-ql-accent-soft font-medium text-ql-ink ring-1 ring-inset ring-ql-accent/30'
                        : 'text-ql-ink hover:bg-ql-surface-muted'
                    }`}
                  >
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-ql-control transition-colors ${
                        active ? 'bg-ql-accent text-ql-ink-inverse' : 'bg-ql-surface-muted text-ql-ink-muted'
                      }`}
                    >
                      <Icon size={15} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 text-start">
                      <span className="block truncate text-[13px] font-semibold">{row.label}</span>
                      <span className="block truncate text-[12px] text-ql-ink-muted">{row.detail}</span>
                    </span>
                    <span className="shrink-0 rounded-ql-control border border-ql-border px-2 py-0.5 text-[12px] font-medium text-ql-ink-subtle">
                      {row.kind === 'ENTITY'
                        ? L('Record', 'রেকর্ড')
                        : row.kind === 'ACTION'
                          ? L('Action', 'কার্যক্রম')
                          : L('Screen', 'স্ক্রিন')}
                    </span>
                    {active ? <ArrowRight size={14} className="shrink-0 text-ql-accent rtl:rotate-180" aria-hidden /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-ql-border px-3 py-2 text-[12px] text-ql-ink-muted">
          <span>{L('↑ ↓ to move', '↑ ↓ চলুন')}</span>
          <span>{L('Enter to open', 'খুলতে Enter')}</span>
          <span>{L('Results are limited to the selected company and your permissions.', 'ফলাফল নির্বাচিত কোম্পানি ও আপনার অনুমতিতে সীমাবদ্ধ।')}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function iconFor(section: NavigationSection): typeof Search {
  switch (section.icon) {
    case 'sales':
      return Receipt;
    case 'purchases':
      return ShoppingCart;
    case 'banking':
    case 'treasury':
      return Landmark;
    case 'ledger':
      return BookOpen;
    case 'inventory':
      return Package;
    case 'masters':
      return Users;
    case 'reports':
      return FileText;
    case 'close':
    case 'audit':
      return Building2;
    default:
      return Search;
  }
}

export default CommandPalette;
