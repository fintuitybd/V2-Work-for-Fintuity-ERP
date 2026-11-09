import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  ChevronLeft,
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
  rail: boolean;
  onClose: () => void;
  onToggleRail: () => void;
  onOpenPalette: () => void;
}

export function AppSidebar({
  currentPath,
  mobileOpen,
  rail,
  onClose,
  onToggleRail,
  onOpenPalette,
}: AppSidebarProps) {
  const auth = useAuth();
  const { locale, defaultBranchId, setDefaultBranchId, publishToast } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const [branches, setBranches] = useState<Branch[]>([]);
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

  const changeCompany = async (companyId: string) => {
    if (!companyId || companyId === auth.activeCompany?.id) return;
    try {
      await auth.selectCompany(companyId);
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

  useEffect(() => {
    const companyId = company?.id;
    if (!companyId) {
      setBranches([]);
      return undefined;
    }
    let cancelled = false;
    void masterApi
      .branches(companyId, false)
      .then((response) => {
        if (!cancelled) setBranches(response.branches.filter((branch) => branch.status === 'ACTIVE'));
      })
      .catch(() => {
        // Branch selection is a convenience for new drafts; it never blocks navigation.
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [company?.id]);

  return (
    <aside
      aria-label={L('Main navigation', 'প্রধান নেভিগেশন')}
      className={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col border-r border-[#0f3966] bg-[#082a4e] text-[#9db4c7] shadow-[16px_0_48px_-24px_rgba(4,20,40,0.45)] transition-[width,transform] duration-ql motion-reduce:transition-none lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
        rail ? 'lg:w-[76px]' : 'lg:w-[272px]'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
    >
      <div
        className="h-[3px] w-full shrink-0 bg-gradient-to-r from-[#00b9a8] via-[#17d3c0] to-[#082a4e]"
        aria-hidden="true"
      />
      <div
        className={`flex min-h-[63px] items-center gap-3 border-b border-white/[0.09] px-4 py-3 ${
          rail ? 'lg:justify-center lg:px-0' : ''
        }`}
      >
        {rail ? (
          <FintuityMark size={34} className="fintuity-mark-glow" />
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <FintuityMark size={34} className="shrink-0 shadow-[0_6px_18px_rgba(0,185,168,0.28)]" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-0.5 text-[19px] font-extrabold leading-none tracking-[-0.045em] text-white">
                <span>Fintuity</span>
                <span className="text-[#04c2b1]">.</span>
                <span className="ml-1.5 rounded bg-[#00b9a8]/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.1em] text-[#5eead4]">
                  BD
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] font-medium leading-4 text-[#7da0ba]">
                {L('Accounting & tax workspace', 'হিসাব ও কর কার্যস্থান')}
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
          aria-pressed={rail}
          className={`hidden h-8 w-8 shrink-0 place-items-center rounded-lg text-[#88a8c0] transition-colors hover:bg-white/[0.08] hover:text-white lg:grid ${
            rail ? 'lg:absolute lg:right-2 lg:top-4' : ''
          }`}
        >
          {rail ? <PanelLeftOpen size={16} aria-hidden /> : <PanelLeftClose size={16} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={L('Close navigation', 'নেভিগেশন বন্ধ করুন')}
          className="grid h-8 w-8 place-items-center rounded-lg text-[#88a8c0] transition-colors hover:bg-white/[0.08] hover:text-white lg:hidden"
        >
          <X size={18} aria-hidden />
        </button>
      </div>

      <div className={`border-b border-white/[0.09] px-3.5 py-3 ${rail ? 'lg:hidden' : ''}`}>
        <label className="block">
          <span className="mb-1.5 block text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-[#6f91aa]">
            {L('Active company', 'সক্রিয় কোম্পানি')}
          </span>
          {auth.companies.length > 1 ? (
            <select
              value={company?.id ?? ''}
              onChange={(event) => void changeCompany(event.target.value)}
              className="w-full cursor-pointer rounded-[9px] border border-white/[0.14] bg-white/[0.06] px-2.5 py-2 text-[12.5px] font-bold text-white outline-none transition hover:border-[#00bea9]/60 focus:border-[#00bea9] [&>option]:bg-[#082a4e] [&>option]:text-white"
              aria-label={L('Switch company', 'কোম্পানি পরিবর্তন করুন')}
            >
              {auth.companies.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.legalName}
                </option>
              ))}
            </select>
          ) : (
            <p className="truncate rounded-[9px] border border-white/[0.11] bg-white/[0.05] px-2.5 py-2 text-[12.5px] font-bold text-white">
              {company?.legalName ?? L('No company access', 'কোম্পানি প্রবেশাধিকার নেই')}
            </p>
          )}
        </label>
        {company && branches.length > 0 ? (
          <label className="mt-2.5 block">
            <span className="mb-1 block text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-[#6f91aa]">
              {L('Default branch for new documents', 'নতুন নথির ডিফল্ট শাখা')}
            </span>
            <select
              value={defaultBranchId ?? ''}
              onChange={(event) => setDefaultBranchId(event.target.value || null)}
              className="w-full cursor-pointer rounded-[9px] border border-white/[0.14] bg-white/[0.06] px-2.5 py-1.5 text-[12px] font-semibold text-[#e2f1f8] outline-none transition hover:border-[#00bea9]/60 focus:border-[#00bea9] [&>option]:bg-[#082a4e] [&>option]:text-white"
              aria-label={L('Default branch for new documents', 'নতুন নথির ডিফল্ট শাখা')}
            >
              <option value="">{L('No default branch', 'কোনো ডিফল্ট শাখা নেই')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} · {branch.nameEn}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[10.5px] leading-4 text-[#6f91aa]">
              {L(
                'Prefills drafts only. It does not restrict what you can see.',
                'শুধু খসড়া পূরণ করে। আপনি কী দেখতে পাবেন তা সীমাবদ্ধ করে না।',
              )}
            </span>
          </label>
        ) : null}
        {company && role ? (
          <p className="mt-2.5 flex items-center gap-1.5 text-[11.5px] text-[#88a8c0]">
            <ShieldCheck size={13} aria-hidden className="text-[#04c2b1]" />
            <span className="font-semibold text-[#e6f4f1]">{L(role.label_en, role.label_bn)}</span>
            {company.explicitScope ? (
              <span className="text-[#6f91aa]">· {L('company scope', 'কোম্পানি পরিধি')}</span>
            ) : null}
          </p>
        ) : null}
      </div>

      <div className={`px-3.5 py-2.5 ${rail ? 'lg:px-2' : ''}`}>
        <button
          type="button"
          onClick={onOpenPalette}
          className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-[9px] border border-white/[0.12] bg-white/[0.05] px-3 text-left text-[12.5px] font-medium text-[#b4c8d8] transition-all hover:border-[#00bea9]/55 hover:bg-white/[0.09] hover:text-white ${
            rail ? 'lg:justify-center lg:px-0' : ''
          }`}
        >
          <Search size={14} aria-hidden className="shrink-0 text-[#04c2b1]" />
          <span className="sr-only">{L('Search or jump to', 'খুঁজুন বা যান')}</span>
          <span className={`flex-1 truncate ${rail ? 'lg:hidden' : ''}`} aria-hidden>
            {L('Search or jump to…', 'খুঁজুন বা যান…')}
          </span>
          <kbd
            className={`rounded border border-white/[0.15] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#9db4c7] ${
              rail ? 'lg:hidden' : ''
            }`}
            aria-hidden
          >
            ⌘K
          </kbd>
        </button>
      </div>

      <nav
        className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4"
        aria-label={L('Workspace sections', 'কার্যস্থান বিভাগ')}
      >
        {grouped.map(({ group, items }) => (
          <div key={group.key} className="mb-2.5">
            <p
              className={`px-2.5 pb-1.5 pt-3 text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-[#6f91aa] ${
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
        className={`border-t border-white/[0.11] bg-[#062240]/60 px-4 py-3 text-[11.5px] leading-5 text-[#88a8c0] ${
          rail ? 'lg:hidden' : ''
        }`}
      >
        <p className="flex items-center gap-2 font-bold text-[#eefdfa]">
          <span
            className="h-2 w-2 rounded-full bg-[#00d3bd] shadow-[0_0_10px_#00d3bd]"
            aria-hidden
          />
          {L('Server session active', 'সার্ভার সেশন সক্রিয়')}
        </p>
        <p className="mt-0.5 text-[10.5px] text-[#6f91aa]">
          {L(
            'Company-scoped data · server-enforced permissions',
            'কোম্পানি-সীমাবদ্ধ ডেটা · সার্ভার-প্রয়োগকৃত অনুমতি',
          )}
        </p>
      </div>

      {rail ? (
        <div className="hidden border-t border-white/[0.11] py-3 lg:flex lg:flex-col lg:items-center lg:gap-2">
          <span
            className="h-2 w-2 rounded-full bg-[#00d3bd] shadow-[0_0_10px_#00d3bd]"
            aria-hidden
          />
          <ChevronLeft size={14} className="text-[#6f91aa]" aria-hidden />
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
      className={`relative flex h-[40px] items-center gap-2.5 rounded-[9px] px-3 text-[12.5px] transition-all ${
        active
          ? 'bg-[#00b9a8]/[0.16] font-bold text-[#eefdfa] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
          : 'font-semibold text-[#9db4c7] hover:bg-white/[0.06] hover:text-white'
      } ${rail ? 'lg:justify-center lg:px-0' : ''}`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[#00bea9] shadow-[0_0_10px_#00bea9]"
        />
      )}
      <Icon
        size={17}
        aria-hidden
        className={`shrink-0 transition-colors ${active ? 'text-[#04c2b1]' : 'text-[#7da0ba]'}`}
      />
      <span className={rail ? 'lg:sr-only' : 'truncate tracking-[-0.01em]'}>{label}</span>
    </Link>
  );
}

export default AppSidebar;
