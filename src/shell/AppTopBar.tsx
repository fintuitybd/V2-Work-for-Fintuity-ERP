import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Keyboard,
  Languages,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { complianceApi } from '../compliance/api';
import { usePreferences } from '../preferences/AppPreferences';
import { queryKeys } from '../query/keys';
import { appQueryClient } from '../query/queryClient';
import {
  SECTION_BY_KEY,
  canAccessSection,
  getQuickCreateItems,
  resolveNavigationPath,
  visibleNavigationHubs,
} from './navigation';

export interface AppTopBarProps {
  currentPath: string;
  navOpen?: boolean;
  onOpenMenu: () => void;
  onOpenPalette: () => void;
  onOpenShortcuts?: () => void;
  menuTriggerRef?: RefObject<HTMLButtonElement>;
}

export function AppTopBar({
  currentPath,
  navOpen = false,
  onOpenMenu,
  onOpenPalette,
  onOpenShortcuts,
  menuTriggerRef,
}: AppTopBarProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const existingQueryClient = useContext(QueryClientContext);
  const queryClient = existingQueryClient ?? appQueryClient;
  const {
    locale,
    setLocale,
    numeralScript,
    setNumeralScript,
    grouping,
    setGrouping,
    theme,
    setTheme,
    publishToast,
  } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const menuTriggerBtnRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const companyId = auth.activeCompany?.id ?? '';
  const complianceEnabled =
    Boolean(companyId) &&
    auth.pilotScopeProfile !== 'service_sme' &&
    canAccessSection(SECTION_BY_KEY.COMPLIANCE, auth);

  const complianceQuery = useQuery(
    {
      queryKey: queryKeys.compliance.summary(companyId),
      queryFn: () => complianceApi.getSummary(companyId),
      enabled: complianceEnabled,
      staleTime: 5 * 60_000,
    },
    queryClient,
  );
  const nextDeadline = complianceQuery.data?.summary?.nextDeadline ?? null;

  const quickCreateItems = useMemo(() => getQuickCreateItems(auth), [auth]);

  const shortObligationLabel = (cat: string) => {
    switch (cat) {
      case 'VAT_91':
        return L('Mushak 9.1', 'মূসক ৯.১');
      case 'VDS_DEPOSIT':
        return L('VDS Deposit', 'ভিডিএস জমা');
      case 'TDS_MONTHLY':
        return L('Monthly TDS', 'মাসিক টিডিএস');
      case 'TDS_177':
        return L('Sec 177', 'ধারা ১৭৭');
      case 'AIT_Q':
        return L('Quarterly AIT', 'ত্রৈমাসিক এআইটি');
      case 'ANNUAL_TAX':
        return L('Tax Day Return', 'বার্ষিক আয়কর');
      case 'RJSC_ANNUAL':
        return L('RJSC Form X', 'আরজেএসসি ফর্ম X');
      default:
        return L('Statutory Return', 'সংবিধিবদ্ধ দাখিল');
    }
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    const focusTimer = window.setTimeout(() => {
      const firstItem = menuPanelRef.current?.querySelector<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]',
      );
      firstItem?.focus();
    }, 0);
    const onPointer = (event: MouseEvent): void => {
      if (!menuContainerRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        menuTriggerBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuPanelRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled]), [role="menuitemcheckbox"]:not([disabled])',
      ) ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const visibleHubs = useMemo(() => visibleNavigationHubs(auth), [auth]);
  const resolved = resolveNavigationPath(currentPath);
  const hub = resolved?.hub ?? null;
  const visibleHub = hub ? visibleHubs.find((item) => item.key === hub.key) : undefined;
  const section = resolved?.section ?? null;
  const subLabel =
    resolved?.subLabelEn && resolved?.subLabelBn ? L(resolved.subLabelEn, resolved.subLabelBn) : null;
  const role = auth.activeCompany ? ROLE_LABELS[auth.activeCompany.role] : null;

  const signOut = async () => {
    setSigningOut(true);
    try {
      await auth.logout();
      navigate('/login', { replace: true });
    } catch (error) {
      publishToast({
        tone: 'error',
        title: L('Sign-out failed', 'সাইন আউট ব্যর্থ'),
        message:
          error instanceof Error
            ? error.message
            : L('Your session was not ended. Try again.', 'আপনার সেশন শেষ হয়নি। আবার চেষ্টা করুন।'),
      });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 h-12 border-b border-ql-border bg-ql-surface/95 backdrop-blur-sm [.hc_&]:bg-ql-surface [.hc_&]:backdrop-blur-none">
      <div className="mx-auto flex h-12 w-full max-w-[1600px] items-center gap-2 px-3 sm:px-5 lg:px-6">
        <button
          ref={menuTriggerRef}
          type="button"
          onClick={onOpenMenu}
          aria-expanded={navOpen}
          aria-controls="mobile-navigation-drawer"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus lg:hidden"
          aria-label={L('Open navigation', 'নেভিগেশন খুলুন')}
        >
          <Menu size={17} aria-hidden="true" />
        </button>

        <nav
          aria-label={L('Breadcrumb', 'ব্রেডক্রাম্ব')}
          className="flex min-w-0 flex-1 items-center gap-1 text-[13px] font-medium text-ql-ink-muted"
        >
          {hub && section && section.key !== 'HOME' ? (
            <>
              {visibleHub ? (
                <Link
                  to={visibleHub.defaultPath}
                  className="hidden shrink-0 truncate rounded-ql-control px-1.5 py-0.5 text-ql-ink-subtle transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus sm:inline"
                >
                  {L(hub.labelEn, hub.labelBn)}
                </Link>
              ) : (
                <span className="hidden shrink-0 truncate px-1.5 py-0.5 text-ql-ink-subtle sm:inline">
                  {L(hub.labelEn, hub.labelBn)}
                </span>
              )}
              <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-ql-ink-subtle rtl:rotate-180 sm:inline" />
              {subLabel ? (
                <>
                  {canAccessSection(section, auth) ? (
                    <Link
                      to={section.path}
                      className="hidden shrink-0 truncate rounded-ql-control px-1.5 py-0.5 text-ql-ink-muted transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus md:inline"
                    >
                      {L(section.labelEn, section.labelBn)}
                    </Link>
                  ) : (
                    <span className="hidden shrink-0 truncate px-1.5 py-0.5 text-ql-ink-muted md:inline">
                      {L(section.labelEn, section.labelBn)}
                    </span>
                  )}
                  <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-ql-ink-subtle rtl:rotate-180 md:inline" />
                  <span className="min-w-0 truncate font-semibold text-ql-ink" aria-current="page">
                    {subLabel}
                  </span>
                </>
              ) : (
                <span className="min-w-0 truncate font-semibold text-ql-ink" aria-current="page">
                  {L(section.labelEn, section.labelBn)}
                </span>
              )}
            </>
          ) : (
            <span className="min-w-0 truncate font-semibold text-ql-ink" aria-current="page">
              {hub ? L(hub.labelEn, hub.labelBn) : L('Not found', 'পাওয়া যায়নি')}
            </span>
          )}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenPalette}
            className="flex h-8 shrink-0 items-center gap-2 rounded-ql-control border border-ql-border bg-ql-surface-muted px-2.5 text-[12.5px] font-medium text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <Search size={13} aria-hidden="true" className="shrink-0 text-ql-ink-subtle" />
            <span className="sr-only">{L('Search records and actions', 'রেকর্ড ও কার্যক্রম খুঁজুন')}</span>
            <span className="hidden whitespace-nowrap md:inline" aria-hidden="true">
              {L('Search records & actions…', 'রেকর্ড ও কার্যক্রম খুঁজুন…')}
            </span>
            <kbd className="ql-kbd hidden sm:inline" aria-hidden="true">
              ⌘K
            </kbd>
          </button>

          {auth.activeCompany ? (
            <div className="hidden items-center gap-1.5 sm:flex">
              <span className="ql-num inline-flex h-8 items-center rounded-ql-control border border-ql-border bg-ql-surface-muted px-2 text-[12px] font-semibold text-ql-ink-muted">
                BDT
              </span>
              {nextDeadline ? (
                <Link
                  to="/app/compliance"
                  className={`inline-flex h-8 items-center gap-1.5 rounded-ql-control border px-2 text-[12px] font-medium transition-colors hover:border-ql-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                    nextDeadline.daysRemaining > 7
                      ? 'border-ql-border bg-ql-surface-muted text-ql-ink-muted'
                      : nextDeadline.daysRemaining >= 0
                        ? 'border-ql-warning/40 bg-ql-warning-soft text-ql-warning'
                        : 'border-ql-danger/40 bg-ql-danger-soft text-[rgb(var(--ql-danger-ink))]'
                  }`}
                  title={L(
                    `Next statutory deadline: ${nextDeadline.titleEn} due on ${nextDeadline.adjustedDeadline}`,
                    `পরবর্তী সংবিধিবদ্ধ সময়সীমা: ${nextDeadline.titleBn} দাখিল ${nextDeadline.adjustedDeadline}`,
                  )}
                >
                  <CalendarClock size={13} aria-hidden="true" />
                  <span className="hidden xl:inline">{shortObligationLabel(nextDeadline.category)}</span>
                  <span className="ql-num font-semibold">
                    {nextDeadline.daysRemaining > 0
                      ? L(`${nextDeadline.daysRemaining}d`, `${nextDeadline.daysRemaining} দিন`)
                      : nextDeadline.daysRemaining === 0
                        ? L('Today', 'আজ')
                        : L(`${Math.abs(nextDeadline.daysRemaining)}d late`, `${Math.abs(nextDeadline.daysRemaining)} দিন বিলম্ব`)}
                  </span>
                </Link>
              ) : null}
            </div>
          ) : null}

          {quickCreateItems.length > 0 ? (
            <Popover.Root open={quickCreateOpen} onOpenChange={setQuickCreateOpen}>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  aria-label={L('New quick create', 'নতুন দ্রুত তৈরি')}
                  title={L('Quick create', 'দ্রুত তৈরি')}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-ql-control bg-ql-brand px-2.5 text-[12.5px] font-semibold text-ql-brand-ink transition-colors hover:bg-ql-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>{L('+ New', '+ নতুন')}</span>
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="end"
                  sideOffset={6}
                  className="z-[90] w-56 rounded-ql-card border border-ql-border bg-ql-surface p-1.5 shadow-ql-popover focus:outline-none"
                >
                  <p className="px-2 py-1 text-[12px] font-medium text-ql-ink-subtle">
                    {L('Quick create', 'দ্রুত তৈরি')}
                  </p>
                  <ul className="space-y-0.5">
                    {quickCreateItems.map((item) => (
                      <li key={item.id}>
                        <Link
                          to={item.href}
                          onClick={() => setQuickCreateOpen(false)}
                          className="flex min-h-8 items-center rounded-ql-control px-2.5 py-1.5 text-[13px] font-medium text-ql-ink transition-colors hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                        >
                          {L(item.labelEn, item.labelBn)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          ) : null}

          <div className="relative" ref={menuContainerRef}>
            <button
              ref={menuTriggerBtnRef}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex h-8 items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface pe-2 ps-1 text-start transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              aria-label={L('Account and display settings', 'অ্যাকাউন্ট ও প্রদর্শন সেটিংস')}
            >
              <span className="grid h-6 w-6 place-items-center rounded-[5px] bg-ql-brand text-[12px] font-semibold text-ql-brand-ink">
                {initials(auth.user?.name ?? auth.user?.email ?? '?')}
              </span>
              <span className="hidden max-w-[120px] truncate text-[12.5px] font-medium text-ql-ink md:block">
                {auth.user?.name ?? L('Signed in', 'সাইন ইন করা')}
              </span>
              <ChevronDown size={13} aria-hidden="true" className="text-ql-ink-subtle" />
            </button>

            {menuOpen ? (
              <div
                id={menuId}
                ref={menuPanelRef}
                role="menu"
                aria-label={L('Account and display settings', 'অ্যাকাউন্ট ও প্রদর্শন সেটিংস')}
                onKeyDown={onMenuKeyDown}
                className="absolute end-0 mt-1.5 w-[288px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface p-2 shadow-ql-popover"
              >
                <div className="border-b border-ql-border px-2.5 py-2">
                  <p className="truncate text-[13px] font-semibold text-ql-ink">{auth.user?.name}</p>
                  <p className="truncate text-[12px] text-ql-ink-muted">{auth.user?.email}</p>
                  {role ? (
                    <p className="mt-1 flex items-center gap-1.5 text-[12px] font-medium text-ql-accent">
                      <ShieldCheck size={13} aria-hidden="true" /> {auth.activeCompany?.customRole?.name ?? L(role.label_en, role.label_bn)}
                    </p>
                  ) : null}
                </div>

                <div className="border-b border-ql-border py-2" role="group" aria-label={L('Display appearance', 'থিম ও সংখ্যা বিন্যাস')}>
                  <p className="px-2.5 pb-1 text-[12px] font-medium text-ql-ink-subtle">
                    {L('Theme', 'থিম')}
                  </p>
                  <div className="grid grid-cols-3 gap-1 px-1.5">
                    {(
                      [
                        { key: 'LIGHT', en: 'Light', bn: 'হালকা' },
                        { key: 'DARK', en: 'Dark', bn: 'গাঢ়' },
                        { key: 'CONTRAST', en: 'Contrast', bn: 'উচ্চ বৈসাদৃশ্য' },
                      ] as const
                    ).map((opt) => {
                      const active = theme === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => setTheme(opt.key)}
                          className={`flex min-h-8 items-center justify-center gap-1 rounded-ql-control border px-1.5 py-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                            active
                              ? 'border-ql-accent bg-ql-accent-soft font-semibold text-ql-accent'
                              : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink'
                          }`}
                        >
                          {active ? <Check size={12} className="shrink-0" aria-hidden="true" /> : null}
                          <span className="min-w-0 whitespace-normal">{L(opt.en, opt.bn)}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-1 px-1.5">
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={locale === 'bn-BD'}
                      onClick={() => setLocale(locale === 'bn-BD' ? 'en-BD' : 'bn-BD')}
                      className="flex min-h-8 items-center justify-center gap-1 rounded-ql-control border border-ql-border bg-ql-surface px-1.5 py-1 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <Languages size={12} aria-hidden="true" className="text-ql-accent" />
                      <span>{locale === 'bn-BD' ? 'বাংলা' : 'EN'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={numeralScript === 'bn'}
                      onClick={() => setNumeralScript(numeralScript === 'bn' ? 'latin' : 'bn')}
                      className="flex min-h-8 items-center justify-center gap-1 rounded-ql-control border border-ql-border bg-ql-surface px-1.5 py-1 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <span className="ql-num font-semibold text-ql-accent">
                        {numeralScript === 'bn' ? '১২৩' : '123'}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={grouping === 'LAKH_CRORE'}
                      onClick={() => setGrouping(grouping === 'LAKH_CRORE' ? 'MILLIONS' : 'LAKH_CRORE')}
                      className="flex min-h-8 items-center justify-center rounded-ql-control border border-ql-border bg-ql-surface px-1.5 py-1 text-[12px] font-semibold text-ql-accent hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <span className="truncate">
                        {grouping === 'LAKH_CRORE' ? L('Lakh/Cr', 'লক্ষ/কোটি') : L('Millions', 'মিলিয়ন')}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="pt-1">
                  <Link
                    to="/app/settings/account"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                  >
                    <UserRound size={15} aria-hidden="true" className="text-ql-ink-muted" />
                    {L('Account & sessions', 'অ্যাকাউন্ট ও সেশন')}
                  </Link>
                  {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                    <Link
                      to="/app/settings/team"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <Users size={15} aria-hidden="true" className="text-ql-ink-muted" />
                      {L('Team & access', 'টিম ও প্রবেশাধিকার')}
                    </Link>
                  ) : null}
                  {onOpenShortcuts ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenShortcuts();
                      }}
                      className="flex min-h-9 w-full items-center justify-between rounded-ql-control px-2.5 text-start text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <span className="flex items-center gap-2">
                        <Keyboard size={15} aria-hidden="true" className="text-ql-ink-muted" />
                        {L('Keyboard shortcuts', 'কীবোর্ড শর্টকাট')}
                      </span>
                      <kbd className="ql-kbd">?</kbd>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void signOut()}
                    disabled={signingOut}
                    className="flex min-h-9 w-full items-center gap-2 rounded-ql-control px-2.5 text-start text-[13px] font-semibold text-[rgb(var(--ql-danger-ink))] hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-60"
                  >
                    <LogOut size={15} aria-hidden="true" />
                    {signingOut ? L('Signing out…', 'সাইন আউট হচ্ছে…') : L('Sign out', 'সাইন আউট')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}

function initials(value: string): string {
  return value
    .replace(/[^A-Za-z0-9\u0980-\u09FF ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export default AppTopBar;
