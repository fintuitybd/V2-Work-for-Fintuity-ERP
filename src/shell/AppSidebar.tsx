import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote,
  BookOpen,
  Boxes,
  Building2,
  ChevronsUpDown,
  ClipboardCheck,
  Database,
  FileBarChart,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  UserCog,
  Users,
  Wallet,
  CalendarClock,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS } from '../auth/roles';
import { usePreferences } from '../preferences/AppPreferences';
import { masterApi, type Branch } from '../masters/api';
import { FintuityMark } from '../components/brand/FintuityBrand';
import {
  NAVIGATION_GROUPS,
  resolveNavigationPath,
  visibleNavigationSections,
  type NavigationIcon,
  type NavigationSection,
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
  onOpenPalette: () => void;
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
  onOpenPalette,
  onCompanySwitched,
  menuTriggerRef,
}: AppSidebarProps) {
  const auth = useAuth();
  const { locale, defaultBranchId, setDefaultBranchId, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [localIsDesktop, setLocalIsDesktop] = useState(true);
  const isDesktop = isDesktopProp ?? localIsDesktop;
  const asideRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevCompanyIdRef = useRef<string | undefined>(auth.activeCompany?.id);
  const defaultBranchIdRef = useRef<string | null>(defaultBranchId);
  defaultBranchIdRef.current = defaultBranchId;
  const active = resolveNavigationPath(currentPath)?.section.key ?? 'HOME';
  const visible = useMemo(() => visibleNavigationSections(auth), [auth]);
  const grouped = useMemo(
    () =>
      NAVIGATION_GROUPS.map((group) => ({
        group,
        items: visible.filter((item) => item.group === group.key),
      })).filter((entry) => entry.items.length > 0),
    [visible],
  );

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

  const changeCompany = async (companyId: string) => {
    if (!companyId || companyId === auth.activeCompany?.id) return;
    try {
      await auth.selectCompany(companyId);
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

  const company = auth.activeCompany;
  const role = company ? ROLE_LABELS[company.role] : null;
  const companyInitial = (company?.legalName?.trim().charAt(0) || 'F').toUpperCase();

  useEffect(() => {
    const companyId = company?.id;
    if (prevCompanyIdRef.current && prevCompanyIdRef.current !== companyId) {
      setDefaultBranchId(null);
    }
    prevCompanyIdRef.current = companyId;
    if (!companyId) {
      setBranches([]);
      return undefined;
    }
    let cancelled = false;
    void masterApi
      .branches(companyId, false)
      .then((response) => {
        if (cancelled) return;
        const activeBranches = response.branches.filter((branch) => branch.status === 'ACTIVE');
        setBranches(activeBranches);
        if (
          defaultBranchIdRef.current &&
          !activeBranches.some((branch) => branch.id === defaultBranchIdRef.current)
        ) {
          setDefaultBranchId(null);
        }
      })
      .catch(() => {
        // Branch selection is a convenience for new drafts; it never blocks navigation.
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [company?.id, setDefaultBranchId]);

  const isMobileModal = !isDesktop && mobileOpen;

  return (
    <aside
      id="mobile-navigation-drawer"
      ref={asideRef}
      role={isMobileModal ? 'dialog' : undefined}
      aria-modal={isMobileModal ? true : undefined}
      aria-label={isMobileModal ? L('Navigation menu', 'নেভিগেশন মেনু') : L('Main navigation', 'প্রধান নেভিগেশন')}
      className={`ql-terra-sidebar-texture fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-white/[0.08] text-[#b3c4c8] shadow-[16px_0_48px_-24px_rgba(4,20,40,0.45)] transition-[width,transform] duration-ql motion-reduce:transition-none lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
        rail ? 'lg:w-[74px]' : 'lg:w-[264px]'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
    >
      <div
        className={`relative z-10 flex min-h-[64px] items-center gap-2.5 border-b border-white/[0.08] px-4 py-3 ${
          rail ? 'lg:flex-col lg:justify-center lg:gap-2 lg:px-2 lg:py-3' : ''
        }`}
      >
        {rail ? (
          <FintuityMark size={34} title="" className="fintuity-mark-glow" />
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <FintuityMark size={34} title="" className="shrink-0 shadow-[0_6px_18px_rgba(15,174,154,0.22)]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-0.5 text-[18px] font-bold leading-none tracking-[-0.04em] text-white">
                <span>Fintuity</span>
                <span className="text-[#26cfb9]">.</span>
              </div>
              <p className="mt-1 truncate text-[12px] font-medium leading-4 text-[#8aa2a8]">
                {L('Accounting & tax', 'হিসাব ও কর')}
              </p>
            </div>
          </div>
        )}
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
          className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/[0.10] bg-white/[0.04] text-[#b3c4c8] transition-colors hover:border-white/[0.22] hover:bg-white/[0.09] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] lg:grid"
        >
          {rail ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
        </button>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={dismissDrawer}
          aria-label={L('Close navigation', 'নেভিগেশন বন্ধ করুন')}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[#b3c4c8] transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] lg:hidden"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className={`relative z-10 border-b border-white/[0.08] px-3.5 py-3 ${rail ? 'lg:hidden' : ''}`}>
        <div className="mb-1.5 flex items-center justify-between px-0.5 text-[12px] font-semibold tracking-tight text-[#8aa2a8]">
          <span>{L('Workspace', 'কার্যস্থান')}</span>
          {company ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-white/65">
              <span className="ql-terra-live-dot" aria-hidden="true" />
              {L('Active', 'সক্রিয়')}
            </span>
          ) : null}
        </div>
        <div className="rounded-[10px] border border-white/[0.10] bg-white/[0.055] p-2 transition-colors hover:border-white/[0.20] hover:bg-white/[0.085]">
          {auth.companies.length > 1 ? (
            <label className="relative flex cursor-pointer items-center gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border border-[#6aa7a5]/30 bg-[#d9eee7]/10 font-serif text-[16px] text-white">
                {companyInitial}
              </span>
              <span className="relative min-w-0 flex-1">
                <select
                  value={company?.id ?? ''}
                  onChange={(event) => void changeCompany(event.target.value)}
                  className="w-full cursor-pointer appearance-none bg-transparent py-0.5 pr-6 text-[13px] font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] [&>option]:bg-[#071f36] [&>option]:text-white"
                  aria-label={L('Switch company', 'কোম্পানি পরিবর্তন করুন')}
                >
                  {auth.companies.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.legalName}
                    </option>
                  ))}
                </select>
                {role ? (
                  <span className="block truncate text-[12px] leading-4 text-[#8aa2a8]">
                    {L(role.label_en, role.label_bn)}
                  </span>
                ) : null}
              </span>
              <ChevronsUpDown size={14} aria-hidden="true" className="pointer-events-none shrink-0 text-white/45" />
            </label>
          ) : (
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border border-[#6aa7a5]/30 bg-[#d9eee7]/10 font-serif text-[16px] text-white">
                {companyInitial}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-white">
                  {company?.legalName ?? L('No company access', 'কোম্পানি প্রবেশাধিকার নেই')}
                </p>
                {role ? (
                  <p className="truncate text-[12px] leading-4 text-[#8aa2a8]">
                    {L(role.label_en, role.label_bn)}
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>
        {company && branches.length > 0 ? (
          <label className="mt-2.5 block">
            <span className="mb-1 block px-0.5 text-[12px] font-semibold tracking-tight text-[#8aa2a8]">
              {L('Default branch', 'ডিফল্ট শাখা')}
            </span>
            <div className="relative">
              <select
                value={defaultBranchId ?? ''}
                onChange={(event) => setDefaultBranchId(event.target.value || null)}
                className="w-full min-h-9 cursor-pointer appearance-none rounded-[8px] border border-white/[0.10] bg-white/[0.045] py-1.5 pl-2.5 pr-7 text-[12.5px] font-medium text-[#e2f1f8] outline-none transition hover:border-white/[0.22] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] [&>option]:bg-[#071f36] [&>option]:text-white"
                aria-label={L('Default branch for new documents', 'নতুন নথির ডিফল্ট শাখা')}
              >
                <option value="">{L('No default branch', 'কোনো ডিফল্ট শাখা নেই')}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.nameEn}
                  </option>
                ))}
              </select>
              <ChevronsUpDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-white/40" />
            </div>
          </label>
        ) : null}
        {company && role && company.explicitScope ? (
          <p className="mt-2 flex items-center gap-1.5 px-0.5 text-[12px] text-[#8aa2a8]">
            <ShieldCheck size={13} aria-hidden="true" className="shrink-0 text-[#26cfb9]" />
            <span>{L('Scoped workspace active', 'নির্দিষ্ট পরিধি সক্রিয়')}</span>
          </p>
        ) : null}
      </div>

      <div className={`relative z-10 px-3.5 py-2.5 ${rail ? 'lg:px-2' : ''}`}>
        <button
          type="button"
          onClick={onOpenPalette}
          className={`flex min-h-9 w-full items-center gap-2.5 rounded-[8px] border border-white/[0.10] bg-white/[0.045] px-3 py-1.5 text-left text-[12.5px] font-medium text-[#b3c4c8] transition-colors hover:border-white/[0.20] hover:bg-white/[0.085] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] ${
            rail ? 'lg:justify-center lg:px-0' : ''
          }`}
        >
          <Search size={14} aria-hidden="true" className="shrink-0 text-[#26cfb9]" />
          <span className="sr-only">{L('Search or jump to', 'খুঁজুন বা যান')}</span>
          <span className={`flex-1 truncate ${rail ? 'lg:hidden' : ''}`} aria-hidden="true">
            {L('Search or jump to…', 'খুঁজুন বা যান…')}
          </span>
          <kbd
            className={`rounded border border-white/[0.14] bg-white/[0.07] px-1.5 py-0.5 font-sans text-[12px] font-semibold leading-4 text-[#cfe2ef] tabular-nums ${
              rail ? 'lg:hidden' : ''
            }`}
            aria-hidden="true"
          >
            ⌘K
          </kbd>
        </button>
      </div>

      <nav
        className="no-scrollbar relative z-10 min-h-0 flex-1 overflow-y-auto px-3 pb-4"
        aria-label={L('Workspace sections', 'কার্যস্থান বিভাগ')}
      >
        {grouped.map(({ group, items }) => (
          <div key={group.key} className="mb-3.5">
            <p
              className={`px-2.5 pb-1.5 pt-2 text-[12px] font-semibold tracking-[0.04em] text-[#8aa2a8]/80 ${
                rail ? 'lg:sr-only' : ''
              }`}
            >
              {L(group.labelEn, group.labelBn)}
            </p>
            <ul className="space-y-0.5">
              {items.map((item) => (
                <li key={item.key}>
                  <NavLinkItem
                    item={item}
                    active={active === item.key}
                    rail={rail}
                    onNavigate={onClose}
                    label={L(item.labelEn, item.labelBn)}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div
        className={`relative z-10 mt-auto shrink-0 px-3.5 pb-3.5 pt-2 ${
          rail ? 'lg:hidden' : ''
        }`}
      >
        <div className="rounded-[10px] border border-white/[0.10] bg-white/[0.04] px-3 py-2.5 text-[12px] leading-5 text-[#8aa2a8]">
          <p className="flex items-center justify-between gap-2 font-semibold text-white">
            <span className="flex items-center gap-2">
              <span className="ql-terra-live-dot" aria-hidden="true" />
              {L('Live ledger synced', 'লাইভ খতিয়ান সংযুক্ত')}
            </span>
            <span className="text-[12px] font-semibold text-[#54d8c5]">{L('Ready', 'প্রস্তুত')}</span>
          </p>
          <p className="mt-0.5 text-[12px] text-[#8aa2a8]">
            {L('NBR VAT & ITA 2023 rules ready', 'এনবিআর ভ্যাট ও আয়কর ২০২৩ প্রস্তুত')}
          </p>
        </div>
      </div>

      {rail ? (
        <div
          className="relative z-10 hidden border-t border-white/[0.08] py-3 lg:flex lg:justify-center"
          title={L('Live ledger synced · NBR VAT & ITA 2023 rules ready', 'লাইভ খতিয়ান সংযুক্ত')}
        >
          <span className="ql-terra-live-dot" aria-hidden="true" />
        </div>
      ) : null}
    </aside>
  );
}

function NavLinkItem({
  item,
  active,
  rail,
  label,
  onNavigate,
}: {
  item: NavigationSection;
  active: boolean;
  rail: boolean;
  label: string;
  onNavigate: () => void;
}) {
  const Icon = ICONS[item.icon] ?? LayoutDashboard;
  return (
    <Link
      to={item.path}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      title={rail ? label : undefined}
      className={`group relative flex min-h-10 items-center gap-2.5 rounded-[8px] border px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26cfb9] ${
        active
          ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
          : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.045] hover:text-white'
      } ${rail ? 'lg:justify-center lg:px-0' : ''}`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]"
        />
      )}
      <Icon
        size={16}
        strokeWidth={1.85}
        aria-hidden="true"
        className={`shrink-0 transition-colors ${active ? 'text-[#3cddc5]' : 'text-[#88a5ac] group-hover:text-white/80'}`}
      />
      <span className={rail ? 'lg:sr-only' : 'truncate tracking-[-0.01em]'}>{label}</span>
    </Link>
  );
}

export default AppSidebar;
