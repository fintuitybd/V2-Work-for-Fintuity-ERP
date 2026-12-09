import { useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Banknote,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronsUpDown,
  ClipboardCheck,
  Database,
  FileBarChart,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { FintuityMark } from '../components/brand/FintuityBrand';
import { masterApi } from '../masters/api';
import { usePreferences } from '../preferences/AppPreferences';
import { appQueryClient } from '../query/queryClient';
import {
  resolveNavigationPath,
  visibleNavigationHubs,
  type NavigationHubKey,
  type NavigationIcon,
  type VisibleNavigationHub,
} from './navigation';

const ICONS: Record<NavigationIcon, typeof LayoutDashboard> = {
  home: LayoutDashboard,
  payroll: Wallet,
  sales: Receipt,
  purchases: ShoppingCart,
  banking: Banknote,
  treasury: Building2,
  ledger: BookOpen,
  inventory: Boxes,
  masters: Database,
  reports: FileBarChart,
  close: ClipboardCheck,
  audit: ShieldCheck,
  compliance: CalendarClock,
  setup: Settings2,
  team: UserCog,
  account: Users,
};

export interface AppSidebarProps {
  currentPath: string;
  mobileOpen: boolean;
  isDesktop?: boolean;
  rail: boolean;
  onClose: () => void;
  onToggleRail: () => void;
  onOpenPalette?: () => void;
  onCompanySwitched?: () => void;
  menuTriggerRef?: RefObject<HTMLButtonElement>;
}

const SIDEBAR_FOCUSABLE =
  'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  if (typeof window === 'undefined') return true;
  let current: HTMLElement | null = el;
  while (current) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    current = current.parentElement;
  }
  return true;
}

export function AppSidebar({
  currentPath,
  mobileOpen,
  isDesktop: isDesktopProp,
  rail,
  onClose,
  onToggleRail,
  onCompanySwitched,
  menuTriggerRef,
}: AppSidebarProps) {
  const auth = useAuth();
  const existingQueryClient = useContext(QueryClientContext);
  const queryClient = existingQueryClient ?? appQueryClient;
  const { locale, defaultBranchId, setDefaultBranchId, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [localIsDesktop, setLocalIsDesktop] = useState(true);
  const [toggledHubs, setToggledHubs] = useState<Partial<Record<NavigationHubKey, boolean>>>({});
  const isDesktop = isDesktopProp ?? localIsDesktop;
  const asideRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevCompanyIdRef = useRef<string | undefined>(auth.activeCompany?.id);
  const defaultBranchIdRef = useRef<string | null>(defaultBranchId);
  defaultBranchIdRef.current = defaultBranchId;

  const resolved = resolveNavigationPath(currentPath);
  const activeSectionKey = resolved?.section.key ?? 'HOME';
  const activeHubKey = resolved?.hub.key ?? 'COMMAND_CENTER';

  const hubs = useMemo(() => visibleNavigationHubs(auth), [auth]);
  const primaryHubs = useMemo(() => hubs.filter((hub) => !hub.pinnedBottom), [hubs]);
  const bottomHubs = useMemo(() => hubs.filter((hub) => hub.pinnedBottom), [hubs]);

  useEffect(() => {
    if (isDesktopProp !== undefined) return undefined;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia('(min-width: 1024px)');
    setLocalIsDesktop(mql.matches);
    const onChange = (event: MediaQueryListEvent) => setLocalIsDesktop(event.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [isDesktopProp]);

  const dismissDrawer = useCallback(() => {
    onClose();
    if (!isDesktop) {
      window.setTimeout(() => menuTriggerRef?.current?.focus(), 0);
    }
  }, [isDesktop, menuTriggerRef, onClose]);

  useEffect(() => {
    const asideEl = asideRef.current;
    if (!asideEl) return undefined;
    asideEl.inert = !isDesktop && !mobileOpen;
    if (isDesktop || !mobileOpen) return undefined;

    const previousOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const timer = window.setTimeout(() => closeBtnRef.current?.focus(), 0);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissDrawer();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(asideEl.querySelectorAll<HTMLElement>(SIDEBAR_FOCUSABLE)).filter(isElementVisible);
      if (focusable.length === 0) {
        event.preventDefault();
        closeBtnRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!asideEl.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = previousOverflow;
      }
    };
  }, [dismissDrawer, isDesktop, mobileOpen]);

  const company = auth.activeCompany;
  const companyId = company?.id ?? '';
  const role = company ? ROLE_LABELS[company.role] : null;
  const companyInitial = (company?.legalName?.trim().charAt(0) || 'F').toUpperCase();

  const branchesQuery = useQuery(
    {
      queryKey: ['company', companyId, 'masters', 'branches', 'active'] as const,
      queryFn: async () => {
        const response = await masterApi.branches(companyId, false);
        return response.branches.filter((branch) => branch.status === 'ACTIVE');
      },
      enabled: Boolean(companyId),
      staleTime: 60_000,
    },
    queryClient,
  );
  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  useEffect(() => {
    if (prevCompanyIdRef.current && prevCompanyIdRef.current !== company?.id) {
      setDefaultBranchId(null);
    }
    prevCompanyIdRef.current = company?.id;
  }, [company?.id, setDefaultBranchId]);

  useEffect(() => {
    if (
      branchesQuery.isSuccess &&
      defaultBranchIdRef.current &&
      !branches.some((branch) => branch.id === defaultBranchIdRef.current)
    ) {
      setDefaultBranchId(null);
    }
  }, [branches, branchesQuery.isSuccess, setDefaultBranchId]);

  const changeCompany = async (nextCompanyId: string) => {
    if (!nextCompanyId || nextCompanyId === auth.activeCompany?.id) return;
    try {
      await auth.selectCompany(nextCompanyId);
      setDefaultBranchId(null);
      onCompanySwitched?.();
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Company could not be changed', 'কোম্পানি পরিবর্তন করা যায়নি'),
        message: error instanceof Error ? error.message : L('Try again.', 'আবার চেষ্টা করুন।'),
      });
    }
  };

  const toggleHub = useCallback(
    (hubKey: NavigationHubKey) => {
      setToggledHubs((prev) => ({
        ...prev,
        [hubKey]: !(prev[hubKey] ?? activeHubKey === hubKey),
      }));
    },
    [activeHubKey],
  );

  const isMobileModal = !isDesktop && mobileOpen;

  return (
    <aside
      id="mobile-navigation-drawer"
      ref={asideRef}
      role={isMobileModal ? 'dialog' : undefined}
      aria-modal={isMobileModal ? true : undefined}
      aria-label={isMobileModal ? L('Navigation menu', 'নেভিগেশন মেনু') : L('Main navigation', 'প্রধান নেভিগেশন')}
      className={`fixed inset-y-0 start-0 z-50 flex w-[232px] flex-col border-e border-ql-border bg-ql-paper text-ql-ink transition-[width,transform] duration-ql motion-reduce:transition-none dark:bg-ql-surface-muted [.hc_&]:bg-ql-surface lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
        rail ? 'lg:w-[60px]' : 'lg:w-[232px]'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full lg:translate-x-0 lg:rtl:translate-x-0'}`}
    >
      <div
        className={`flex h-12 shrink-0 items-center gap-2 border-b border-ql-border px-3 ${
          rail ? 'lg:justify-center lg:px-1.5' : ''
        }`}
      >
        {!rail ? (
          <Link
            to="/app"
            onClick={onClose}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-ql-control px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <FintuityMark size={26} title="" className="shrink-0" />
            <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-ql-ink">
              Fintuity
            </span>
          </Link>
        ) : null}
        <button
          type="button"
          onClick={onToggleRail}
          aria-label={
            rail
              ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন')
              : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')
          }
          title={
            rail
              ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন')
              : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')
          }
          aria-pressed={rail}
          className="hidden h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus lg:grid"
        >
          {rail ? <PanelLeftOpen size={15} aria-hidden="true" /> : <PanelLeftClose size={15} aria-hidden="true" />}
        </button>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={dismissDrawer}
          aria-label={L('Close navigation', 'নেভিগেশন বন্ধ করুন')}
          className="ms-auto grid h-9 w-9 shrink-0 place-items-center rounded-ql-control text-ql-ink-muted transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus lg:hidden"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className={`border-b border-ql-border px-2.5 py-2.5 ${rail ? 'lg:hidden' : ''}`}>
        <div className="rounded-ql-control border border-ql-border bg-ql-surface px-2 py-1.5 transition-colors hover:border-ql-border-strong">
          {auth.companies.length > 1 ? (
            <label className="relative flex cursor-pointer items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-ql-control bg-ql-brand text-[12px] font-semibold text-ql-brand-ink">
                {companyInitial}
              </span>
              <span className="relative min-w-0 flex-1">
                <select
                  value={company?.id ?? ''}
                  onChange={(event) => void changeCompany(event.target.value)}
                  className="w-full cursor-pointer appearance-none bg-transparent pe-5 text-start text-[13px] font-semibold text-ql-ink outline-none focus-visible:ring-2 focus-visible:ring-ql-focus [&>option]:bg-ql-surface [&>option]:text-ql-ink"
                  aria-label={L('Switch company', 'কোম্পানি পরিবর্তন করুন')}
                >
                  {auth.companies.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.legalName}
                    </option>
                  ))}
                </select>
                {role ? (
                  <span className="block truncate text-[12px] leading-4 text-ql-ink-subtle">
                    {L(role.label_en, role.label_bn)}
                  </span>
                ) : null}
              </span>
              <ChevronsUpDown size={13} aria-hidden="true" className="pointer-events-none shrink-0 text-ql-ink-subtle" />
            </label>
          ) : (
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-ql-control bg-ql-brand text-[12px] font-semibold text-ql-brand-ink">
                {companyInitial}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-ql-ink">
                  {company?.legalName ?? L('No company access', 'কোম্পানি প্রবেশাধিকার নেই')}
                </p>
                {role ? (
                  <p className="truncate text-[12px] leading-4 text-ql-ink-subtle">
                    {L(role.label_en, role.label_bn)}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {company && branches.length > 0 ? (
          <label className="mt-2 block">
            <span className="sr-only">{L('Default branch', 'ডিফল্ট শাখা')}</span>
            <div className="relative">
              <select
                value={defaultBranchId ?? ''}
                onChange={(event) => setDefaultBranchId(event.target.value || null)}
                className="min-h-8 w-full cursor-pointer appearance-none rounded-ql-control border border-ql-border bg-ql-surface py-1 pe-6 ps-2 text-start text-[12px] font-medium text-ql-ink-muted outline-none transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:ring-2 focus-visible:ring-ql-focus [&>option]:bg-ql-surface [&>option]:text-ql-ink"
                aria-label={L('Default branch for new documents', 'নতুন নথির ডিফল্ট শাখা')}
              >
                <option value="">{L('All branches', 'সব শাখা')}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.nameEn}
                  </option>
                ))}
              </select>
              <ChevronsUpDown
                size={12}
                aria-hidden="true"
                className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-ql-ink-subtle"
              />
            </div>
          </label>
        ) : null}

        {company && role && company.explicitScope ? (
          <p className="mt-1.5 flex items-center gap-1.5 px-0.5 text-[12px] text-ql-ink-subtle">
            <ShieldCheck size={13} aria-hidden="true" className="shrink-0 text-ql-accent" />
            <span>{L('Scoped workspace', 'নির্দিষ্ট পরিধি')}</span>
          </p>
        ) : null}
      </div>

      <nav
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-2.5"
        aria-label={L('Workspace hubs', 'কার্যস্থান হাব')}
      >
        <ul className="space-y-1">
          {primaryHubs.map((hub) => (
            <HubNavItem
              key={hub.key}
              hub={hub}
              isHubActive={activeHubKey === hub.key}
              activeSectionKey={activeSectionKey}
              isExpanded={toggledHubs[hub.key] ?? activeHubKey === hub.key}
              rail={rail}
              locale={locale}
              onToggleExpand={() => toggleHub(hub.key)}
              onNavigate={onClose}
            />
          ))}
        </ul>
      </nav>

      {bottomHubs.length > 0 ? (
        <div className="mt-auto shrink-0 border-t border-ql-border px-2 py-2.5">
          <ul className="space-y-1">
            {bottomHubs.map((hub) => (
              <HubNavItem
                key={hub.key}
                hub={hub}
                isHubActive={activeHubKey === hub.key}
                activeSectionKey={activeSectionKey}
                isExpanded={toggledHubs[hub.key] ?? activeHubKey === hub.key}
                rail={rail}
                locale={locale}
                onToggleExpand={() => toggleHub(hub.key)}
                onNavigate={onClose}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}

function HubNavItem({
  hub,
  isHubActive,
  activeSectionKey,
  isExpanded,
  rail,
  locale,
  onToggleExpand,
  onNavigate,
}: {
  hub: VisibleNavigationHub;
  isHubActive: boolean;
  activeSectionKey: string;
  isExpanded: boolean;
  rail: boolean;
  locale: string;
  onToggleExpand: () => void;
  onNavigate: () => void;
}) {
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const label = L(hub.labelEn, hub.labelBn);
  const Icon = ICONS[hub.icon] ?? LayoutDashboard;
  const hasMultiple = hub.items.length > 1;

  if (rail || !hasMultiple) {
    return (
      <li>
        <Link
          to={hub.defaultPath}
          onClick={onNavigate}
          aria-current={isHubActive ? 'page' : undefined}
          title={rail ? label : undefined}
          className={`group relative flex min-h-9 items-center gap-2.5 rounded-ql-control border px-2.5 text-[13px] transition-colors duration-ql-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
            isHubActive
              ? 'border-ql-border bg-ql-surface font-semibold text-ql-ink'
              : 'border-transparent font-medium text-ql-ink-muted hover:bg-ql-surface/70 hover:text-ql-ink'
          } ${rail ? 'lg:justify-center lg:px-0' : ''}`}
        >
          {isHubActive ? (
            <span
              aria-hidden="true"
              className="absolute bottom-1.5 start-0 top-1.5 w-[3px] rounded-full bg-ql-accent"
            />
          ) : null}
          <Icon
            size={16}
            strokeWidth={1.85}
            aria-hidden="true"
            className={`shrink-0 transition-colors ${isHubActive ? 'text-ql-accent' : 'text-ql-ink-subtle group-hover:text-ql-ink'}`}
          />
          <span className={rail ? 'lg:sr-only' : 'truncate'}>{label}</span>
        </Link>
      </li>
    );
  }

  return (
    <li>
      <div
        className={`group relative flex min-h-9 items-center rounded-ql-control border transition-colors duration-ql-fast ${
          isHubActive
            ? 'border-ql-border bg-ql-surface font-semibold text-ql-ink'
            : 'border-transparent font-medium text-ql-ink-muted hover:bg-ql-surface/70 hover:text-ql-ink'
        }`}
      >
        {isHubActive ? (
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 start-0 top-1.5 w-[3px] rounded-full bg-ql-accent"
          />
        ) : null}
        <Link
          to={hub.defaultPath}
          onClick={onNavigate}
          aria-current={isHubActive ? 'page' : undefined}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2.5 ps-2.5 pe-1 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <Icon
            size={16}
            strokeWidth={1.85}
            aria-hidden="true"
            className={`shrink-0 transition-colors ${isHubActive ? 'text-ql-accent' : 'text-ql-ink-subtle group-hover:text-ql-ink'}`}
          />
          <span className="truncate">{label}</span>
        </Link>
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          aria-label={L(`Toggle ${hub.labelEn} sections`, `${hub.labelBn} বিভাগ খুলুন/বন্ধ করুন`)}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control text-ql-ink-subtle transition-colors hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={`transition-transform duration-ql-fast ${isExpanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {isExpanded ? (
        <ul className="mt-1 space-y-0.5 border-s border-ql-border ms-4 ps-2.5">
          {hub.items.map((item) => {
            const subActive = activeSectionKey === item.key;
            return (
              <li key={item.key}>
                <Link
                  to={item.path}
                  onClick={onNavigate}
                  aria-current={subActive ? 'page' : undefined}
                  className={`flex min-h-8 items-center rounded-ql-control px-2 text-[13px] transition-colors duration-ql-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                    subActive
                      ? 'bg-ql-accent-soft font-semibold text-ql-accent'
                      : 'font-medium text-ql-ink-muted hover:bg-ql-surface/70 hover:text-ql-ink'
                  }`}
                >
                  <span className="truncate">{L(item.labelEn, item.labelBn)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

export default AppSidebar;
