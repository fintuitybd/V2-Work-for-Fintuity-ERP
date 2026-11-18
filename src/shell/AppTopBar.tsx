import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Contrast,
  Languages,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserRound,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { usePreferences, type ExperienceMode } from '../preferences/AppPreferences';
import { Dialog } from '../components/ui/Dialog';
import { navigationGroup, resolveNavigationPath } from './navigation';
import { complianceApi, type ComplianceCalendarEvent } from '../compliance/api';

const EXPERIENCE_LENSES: Array<{ key: ExperienceMode; en: string; bn: string; hintEn: string; hintBn: string }> = [
  {
    key: 'guided',
    en: 'Guided',
    bn: 'সহজ',
    hintEn: 'Plain language and smart presets for business owners',
    hintBn: 'ব্যবসার মালিকদের জন্য সহজ ভাষা ও প্রস্তুত প্রিসেট',
  },
  {
    key: 'accountant',
    en: 'Accountant',
    bn: 'হিসাবরক্ষক',
    hintEn: 'Daily Bangladesh VAT, VDS/TDS, Mushak and GL tools',
    hintBn: 'দৈনন্দিন ভ্যাট, ভিডিএস/টিডিএস, মূসক ও সাধারণ খতিয়ান',
  },
  {
    key: 'cfo',
    en: 'CFO & CFA',
    bn: 'সিএফও ও সিএফএ',
    hintEn: 'Executive margins, DuPont ROE, ratios and cash runway',
    hintBn: 'নির্বাহী মার্জিন, ডুপন্ট আরওই, অনুপাত ও নগদ প্রবাহ',
  },
];

export interface AppTopBarProps {
  currentPath: string;
  onOpenMenu: () => void;
  onOpenPalette: () => void;
  menuTriggerRef?: RefObject<HTMLButtonElement>;
}

export function AppTopBar({ currentPath, onOpenMenu, onOpenPalette, menuTriggerRef }: AppTopBarProps) {
  const auth = useAuth();
  const navigate = useNavigate();
  const {
    locale,
    setLocale,
    numeralScript,
    setNumeralScript,
    grouping,
    setGrouping,
    experienceMode,
    setExperienceMode,
    theme,
    setTheme,
    toggleTheme,
    publishToast,
  } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [nextDeadline, setNextDeadline] = useState<ComplianceCalendarEvent | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const menuTriggerBtnRef = useRef<HTMLButtonElement>(null);
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!auth.activeCompany?.id) return;
    let mounted = true;
    complianceApi
      .getSummary(auth.activeCompany.id)
      .then((res) => {
        if (mounted && res.summary?.nextDeadline) {
          setNextDeadline(res.summary.nextDeadline);
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      mounted = false;
    };
  }, [auth.activeCompany?.id]);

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
      const firstItem = menuPanelRef.current?.querySelector<HTMLElement>('[role="menuitem"], [role="menuitemradio"]');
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
      menuPanelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])') ?? [],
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

  const resolved = resolveNavigationPath(currentPath);
  const section = resolved?.section;
  const group = section ? navigationGroup(section.group) : null;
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
    <header className="sticky top-0 z-40 border-b border-ql-border/80 bg-ql-paper/90 backdrop-blur-md dark:bg-ql-surface/85 [.hc_&]:bg-ql-surface [.hc_&]:backdrop-blur-none">
      <div className="mx-auto flex min-h-[64px] w-full max-w-[1600px] items-center gap-2.5 px-3 sm:px-6 lg:px-8">
        <button
          ref={menuTriggerRef}
          type="button"
          onClick={onOpenMenu}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus lg:hidden"
          aria-label={L('Open navigation', 'নেভিগেশন খুলুন')}
        >
          <Menu size={19} aria-hidden="true" />
        </button>

        <nav aria-label={L('Breadcrumb', 'ব্রেডক্রাম্ব')} className="hidden min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-medium text-ql-ink-muted sm:flex">
          <Link
            to="/app"
            className="hidden min-w-0 max-w-[180px] items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 text-ql-ink-subtle transition-colors hover:bg-ql-surface hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus lg:inline-flex"
          >
            <Building2 size={14} aria-hidden="true" className="shrink-0 text-ql-accent" />
            <span className="truncate">{auth.activeCompany?.legalName ? auth.activeCompany.legalName : L('Workspace', 'কার্যস্থান')}</span>
          </Link>
          {group && section && section.key !== 'HOME' ? (
            <>
              <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-ql-border-strong lg:inline" />
              <span className="hidden shrink-0 whitespace-nowrap text-ql-ink-subtle 2xl:inline-flex">
                {L(group.labelEn, group.labelBn)}
              </span>
              <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-ql-border-strong 2xl:inline" />
              <span
                className="min-w-0 truncate font-semibold tracking-[-0.015em] text-ql-ink"
                aria-current="page"
              >
                {L(section.labelEn, section.labelBn)}
              </span>
            </>
          ) : (
            <>
              <ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-ql-border-strong lg:inline" />
              <span
                className="min-w-0 truncate font-semibold tracking-[-0.015em] text-ql-ink"
                aria-current="page"
              >
                {L('Executive Overview', 'নির্বাহী সারসংক্ষেপ')}
              </span>
            </>
          )}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div
            role="group"
            aria-label={L('Experience view', 'কাজের ধরন')}
            className="hidden xl:inline-flex items-center rounded-[9px] border border-ql-border bg-ql-surface-muted/85 p-0.5"
          >
            {EXPERIENCE_LENSES.map((lens) => {
              const active = experienceMode === lens.key;
              return (
                <button
                  key={lens.key}
                  type="button"
                  onClick={() => setExperienceMode(lens.key)}
                  title={L(lens.hintEn, lens.hintBn)}
                  aria-pressed={active}
                  className={`min-h-8 rounded-[7px] px-2.5 py-1 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                    active
                      ? 'border border-ql-border/70 bg-ql-surface text-ql-ink shadow-sm'
                      : 'border border-transparent text-ql-ink-muted hover:text-ql-ink'
                  }`}
                >
                  {L(lens.en, lens.bn)}
                </button>
              );
            })}
          </div>

          {nextDeadline ? (
            <Link
              to="/app/compliance"
              className={`hidden sm:inline-flex min-h-9 items-center gap-1.5 rounded-ql-control border px-2.5 py-1 text-[12px] font-semibold transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                nextDeadline.daysRemaining > 7
                  ? 'border-ql-accent/35 bg-ql-accent-soft text-ql-ink'
                  : nextDeadline.daysRemaining >= 0
                    ? 'border-ql-warning/40 bg-ql-warning-soft text-ql-ink'
                    : 'border-ql-danger/40 bg-ql-danger-soft text-ql-ink'
              }`}
              title={L(
                `Next statutory deadline: ${nextDeadline.titleEn} due on ${nextDeadline.adjustedDeadline}`,
                `পরবর্তী সংবিধিবদ্ধ সময়সীমা: ${nextDeadline.titleBn} দাখিল ${nextDeadline.adjustedDeadline}`,
              )}
            >
              <CalendarClock size={14} aria-hidden="true" className="text-ql-accent" />
              <span>{shortObligationLabel(nextDeadline.category)}</span>
              <span className="opacity-45" aria-hidden="true">·</span>
              <span className="tabular-nums text-[12px]">
                {nextDeadline.daysRemaining > 0
                  ? L(`${nextDeadline.daysRemaining}d`, `${nextDeadline.daysRemaining} দিন`)
                  : nextDeadline.daysRemaining === 0
                    ? L('Today', 'আজ')
                    : L(`${Math.abs(nextDeadline.daysRemaining)}d late`, `${Math.abs(nextDeadline.daysRemaining)} দিন বিলম্বিত`)}
              </span>
            </Link>
          ) : null}

          <button
            type="button"
            onClick={onOpenPalette}
            className="flex h-9 shrink-0 items-center gap-2 rounded-ql-control border border-ql-border bg-ql-surface px-3 text-[12.5px] font-medium text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
          >
            <Search size={14} aria-hidden="true" className="shrink-0 text-ql-accent" />
            <span className="sr-only">{L('Search or jump to', 'খুঁজুন বা যান')}</span>
            <span className="hidden whitespace-nowrap md:inline 2xl:hidden" aria-hidden="true">
              {L('Search…', 'খুঁজুন…')}
            </span>
            <span className="hidden whitespace-nowrap 2xl:inline" aria-hidden="true">
              {L('Search your workspace…', 'কার্যস্থান খুঁজুন…')}
            </span>
            <kbd className="ql-kbd hidden sm:inline" aria-hidden="true">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setLocale(locale === 'bn-BD' ? 'en-BD' : 'bn-BD')}
            className="flex h-9 items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 text-[12.5px] font-semibold text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            aria-label={
              locale === 'bn-BD' ? 'বাংলা — ইংরেজিতে পরিবর্তন করুন' : 'English — switch to Bangla'
            }
          >
            <Languages size={14} aria-hidden="true" className="text-ql-accent" />
            <span className="hidden sm:inline">{locale === 'bn-BD' ? 'বাংলা' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="grid h-9 w-9 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            aria-label={
              theme === 'DARK'
                ? L('Use light theme', 'হালকা থিম ব্যবহার করুন')
                : theme === 'CONTRAST'
                  ? L('High contrast active — switch to light theme', 'উচ্চ বৈসাদৃশ্য সক্রিয় — হালকা থিমে যান')
                  : L('Use dark theme', 'গাঢ় থিম ব্যবহার করুন')
            }
          >
            {theme === 'DARK' ? (
              <Sun size={15} aria-hidden="true" />
            ) : theme === 'CONTRAST' ? (
              <Contrast size={15} aria-hidden="true" />
            ) : (
              <Moon size={15} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            aria-label={L('Help and keyboard shortcuts', 'সহায়তা ও কীবোর্ড শর্টকাট')}
          >
            <CircleHelp size={15} aria-hidden="true" />
          </button>

          <div className="relative" ref={menuContainerRef}>
            <button
              ref={menuTriggerBtnRef}
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex h-9 items-center gap-2 rounded-ql-control border border-ql-border bg-ql-surface pl-1.5 pr-2.5 text-left transition-colors hover:border-ql-border-strong hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              aria-label={L('Account and display settings', 'অ্যাকাউন্ট ও প্রদর্শন সেটিংস')}
            >
              <span className="relative grid h-6 w-6 place-items-center rounded-md bg-ql-brand text-[12px] font-bold text-ql-brand-ink">
                {initials(auth.user?.name ?? auth.user?.email ?? '?')}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block max-w-[136px] truncate text-[12.5px] font-semibold leading-tight text-ql-ink">
                  {auth.user?.name ?? L('Signed in', 'সাইন ইন করা')}
                </span>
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
                className="absolute right-0 mt-1.5 w-[292px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-ql-card border border-ql-border bg-ql-surface p-2 shadow-ql-popover"
              >
                <div className="border-b border-ql-border px-2.5 py-2">
                  <p className="truncate text-[13.5px] font-bold text-ql-ink">
                    {auth.user?.name}
                  </p>
                  <p className="truncate text-[12px] text-ql-ink-muted">{auth.user?.email}</p>
                  {role ? (
                    <p className="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-ql-accent">
                      <ShieldCheck size={13} aria-hidden="true" /> {L(role.label_en, role.label_bn)}
                    </p>
                  ) : null}
                </div>

                <div className="border-b border-ql-border py-2" role="group" aria-label={L('Workspace lens', 'কাজের ধরন')}>
                  <p className="px-2.5 pb-1 text-[12px] font-semibold text-ql-ink-muted">
                    {L('Experience view', 'কাজের ধরন')}
                  </p>
                  <div className="grid grid-cols-3 gap-1 px-1.5">
                    {EXPERIENCE_LENSES.map((lens) => {
                      const active = experienceMode === lens.key;
                      return (
                        <button
                          key={lens.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => setExperienceMode(lens.key)}
                          className={`min-h-8 rounded-ql-control border px-1.5 py-1 text-center text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
                            active
                              ? 'border-ql-brand bg-ql-brand-soft font-semibold text-ql-brand'
                              : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink'
                          }`}
                        >
                          {L(lens.en, lens.bn)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-b border-ql-border py-2" role="group" aria-label={L('Display appearance', 'থিম ও সংখ্যা বিন্যাস')}>
                  <p className="px-2.5 pb-1 text-[12px] font-semibold text-ql-ink-muted">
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
                              ? 'border-ql-brand bg-ql-brand-soft font-semibold text-ql-brand'
                              : 'border-ql-border bg-ql-surface text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink'
                          }`}
                        >
                          {active ? <Check size={12} aria-hidden="true" /> : null}
                          <span className="truncate">{L(opt.en, opt.bn)}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-1 px-1.5">
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={numeralScript === 'bn'}
                      onClick={() => setNumeralScript(numeralScript === 'bn' ? 'latin' : 'bn')}
                      className="flex min-h-8 items-center justify-between rounded-ql-control border border-ql-border bg-ql-surface px-2 py-1 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <span>{L('Digits', 'সংখ্যা')}</span>
                      <span className="font-semibold text-ql-brand">{numeralScript === 'bn' ? '১২৩' : '123'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={grouping === 'LAKH_CRORE'}
                      onClick={() => setGrouping(grouping === 'LAKH_CRORE' ? 'MILLIONS' : 'LAKH_CRORE')}
                      className="flex min-h-8 items-center justify-between rounded-ql-control border border-ql-border bg-ql-surface px-2 py-1 text-[12px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <span>{L('Scale', 'একক')}</span>
                      <span className="font-semibold text-ql-brand">
                        {grouping === 'LAKH_CRORE' ? L('Lakh/Cr', 'লক্ষ/কোটি') : L('Millions', 'মিলিয়ন')}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="pt-1">
                  <Link
                    to="/app/account"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                  >
                    <UserRound size={15} aria-hidden="true" className="text-ql-ink-muted" />{' '}
                    {L('Account & sessions', 'অ্যাকাউন্ট ও সেশন')}
                  </Link>
                  {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                    <Link
                      to="/app/team"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-9 items-center gap-2 rounded-ql-control px-2.5 text-[13px] font-medium text-ql-ink hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                    >
                      <Users size={15} aria-hidden="true" className="text-ql-ink-muted" />{' '}
                      {L('Team & access', 'টিম ও প্রবেশাধিকার')}
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void signOut()}
                    disabled={signingOut}
                    className="flex min-h-9 w-full items-center gap-2 rounded-ql-control px-2.5 text-left text-[13px] font-semibold text-ql-danger hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-60"
                  >
                    <LogOut size={15} aria-hidden="true" />{' '}
                    {signingOut ? L('Signing out…', 'সাইন আউট হচ্ছে…') : L('Sign out', 'সাইন আউট')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <Dialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        size="md"
        title={L('Quick tips & keyboard shortcuts', 'দ্রুত নির্দেশিকা ও শর্টকাট')}
        description={L(
          'Navigate swiftly using keyboard shortcuts, switch between Guided, Accountant, and CFO & CFA views at any time, or search anything with Cmd/Ctrl+K.',
          'কীবোর্ড শর্টকাট ব্যবহার করে দ্রুত কাজ করুন, যেকোনো সময় সহজ, হিসাবরক্ষক ও সিএফও মোডের মধ্যে পরিবর্তন করুন।',
        )}
      >
        <dl className="space-y-3 text-[13.5px] leading-6 text-ql-ink-muted">
          <div>
            <dt className="font-semibold text-ql-ink">Ctrl / ⌘ + K · ?</dt>
            <dd>
              {L(
                'Jump straight to invoices, bills, customers, suppliers, Mushak registers, or press ? to open the full shortcut legend.',
                'সরাসরি চালান, বিল, গ্রাহক, সরবরাহকারী, মূসক রেজিস্টারে যান অথবা পূর্ণ শর্টকাট তালিকা দেখতে ? চাপুন।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">Ctrl / ⌘ + B</dt>
            <dd>
              {L(
                'Collapse or expand the sidebar navigation.',
                'সাইডবার নেভিগেশন সংকুচিত বা প্রসারিত করুন।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">
              {L('Clean audit corrections', 'পরিচ্ছন্ন অডিট সংশোধন')}
            </dt>
            <dd>
              {L(
                'Preview tax and ledger impact before posting. If anything needs fixing later, create a linked reversal or credit/debit note to keep your audit trail spotless.',
                'পোস্ট করার আগে কর ও খতিয়ানের প্রভাব দেখুন। পরে সংশোধনের প্রয়োজন হলে সংযুক্ত রিভার্সাল বা ক্রেডিট/ডেবিট নোট তৈরি করুন।',
              )}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ql-ink">
              {L('Prepared for statutory filing', 'সংবিধিবদ্ধ দাখিলের প্রস্তুতি')}
            </dt>
            <dd>
              {L(
                'Mushak 9.1, Section 177 returns, quarterly AIT schedules, and financial statements stay continuously balanced from your daily entries so your team and tax advisor can review and export in minutes.',
                'মূসক ৯.১, ধারা ১৭৭ রিটার্ন, ত্রৈমাসিক এআইটি ও আর্থিক বিবরণী আপনার দৈনন্দিন এন্ট্রি থেকে স্বয়ংক্রিয়ভাবে প্রস্তুত থাকে যাতে দ্রুত পর্যালোচনা ও এক্সপোর্ট করা যায়।',
              )}
            </dd>
          </div>
        </dl>
      </Dialog>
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
