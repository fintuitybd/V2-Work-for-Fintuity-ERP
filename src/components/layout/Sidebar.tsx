// Fintuity Accounting Suite — Kimi Architectural Deep Navy Sidebar for Demo & Workspace Shell.
//
// Deep corporate navy (#082a4e) architectural rail with vibrant teal (#00bea9) active indicators,
// crisp Plus Jakarta Sans / Manrope typography, live exception badges, and seamless navigation
// across both the 12 interactive workspaces and the core accounting suite routes.

import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Boxes,
  ChevronDown,
  ClipboardCheck,
  Database,
  FileBarChart,
  Landmark,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings2,
  ShoppingCart,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';

import { localized } from '../../core/i18n';
import { RULE_PACK_VERSION } from '../../core/tax-engine/rulePack';
import { useVault } from '../../context/VaultContext';
import { useAuth } from '../../auth/AuthContext';
import { BrandMark } from '../brand/BrandMark';
import {
  WORKSPACE_GROUPS,
  entityTypeLabel,
  workspacesInGroup,
  type WorkspaceGroupKey,
  type WorkspaceKey,
} from '../../workspaces/registry';

const COLLAPSE_KEY = 'fintuity.v2.nav.collapsed';

interface SidebarBadge {
  count: number;
  tone: 'amber' | 'rose' | 'emerald' | 'neutral';
  label: string;
}

const BADGE_TONE: Record<SidebarBadge['tone'], string> = {
  amber: 'bg-[#d97706]/20 text-[#fbbf24] ring-[#f59e0b]/35',
  rose: 'bg-[#e11d48]/20 text-[#fda4af] ring-[#f43f5e]/35',
  emerald: 'bg-[#00bea9]/20 text-[#22d3bf] ring-[#00bea9]/35',
  neutral: 'bg-white/10 text-white/75 ring-white/15',
};

const RAIL_DOT: Record<SidebarBadge['tone'], string> = {
  amber: 'bg-[#fbbf24]',
  rose: 'bg-[#fda4af]',
  emerald: 'bg-[#26cfb9]',
  neutral: 'bg-white/50',
};

function readCollapsed(): Partial<Record<WorkspaceGroupKey, boolean>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(COLLAPSE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export interface SidebarProps {
  active: WorkspaceKey;
  mobileOpen: boolean;
  rail: boolean;
  onToggleRail: () => void;
  onClose: () => void;
  onOpenPalette: () => void;
  onNavigate: (key: WorkspaceKey) => void;
}

const CORE_MODULE_LINKS = [
  { to: '/app/sales', icon: Receipt, en: 'Sales & receivables', bn: 'বিক্রয় ও প্রাপ্য' },
  { to: '/app/purchases', icon: ShoppingCart, en: 'Purchases & payables', bn: 'ক্রয় ও প্রদেয়' },
  { to: '/app/ledger', icon: BookOpen, en: 'General ledger', bn: 'সাধারণ লেজার' },
  { to: '/app/treasury', icon: Landmark, en: 'Treasury & VAT', bn: 'ট্রেজারি ও ভ্যাট' },
  { to: '/app/banking', icon: Landmark, en: 'Banking & cheques', bn: 'ব্যাংকিং ও চেক' },
  { to: '/app/reports', icon: FileBarChart, en: 'Reports & statements', bn: 'রিপোর্ট ও বিবরণী' },
  { to: '/app/close', icon: ClipboardCheck, en: 'Close & controls', bn: 'সমাপনী ও নিয়ন্ত্রণ' },
  { to: '/app/setup', icon: Settings2, en: 'Company setup', bn: 'কোম্পানি সেটআপ' },
] as const;

export function Sidebar({
  active,
  mobileOpen,
  rail,
  onToggleRail,
  onClose,
  onOpenPalette,
  onNavigate,
}: SidebarProps) {
  const vault = useVault();
  const auth = useAuth();
  const location = useLocation();
  const { tenant, locale, motionTier } = vault;
  const isBn = locale === 'bn-BD';
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const [collapsed, setCollapsed] = useState<Partial<Record<WorkspaceGroupKey, boolean>>>(readCollapsed);

  const badges = useMemo<Partial<Record<WorkspaceKey, SidebarBadge>>>(() => {
    const pendingChallans = vault.challans.filter(
      (challan) => challan.status === 'PENDING' || challan.status === 'BATCHED',
    ).length;
    const unmatchedLines = vault.statementLines.filter((line) => line.status === 'UNMATCHED').length;
    const openInvoices = vault.commercialDocs.filter(
      (doc) => doc.doc_type === 'SALES_INVOICE' && doc.status === 'POSTED',
    ).length;
    const pendingCertificates = vault.vdsCertificates.filter((cert) => cert.status === 'PENDING').length;
    const expiringLicences = vault.statutoryRecords.filter(
      (record) => record.status === 'EXPIRING' || record.status === 'EXPIRED',
    ).length;
    const controlGaps =
      vault.reconciliation.rows.filter((row) => !row.reconciled).length + vault.reconciliation.open_item_count;
    const committedBatches = vault.importBatches.filter((batch) => batch.status === 'COMMITTED').length;

    const result: Partial<Record<WorkspaceKey, SidebarBadge>> = {};
    if (openInvoices > 0) result.W02 = { count: openInvoices, tone: 'emerald', label: L('open invoices', 'খোলা চালান') };
    if (pendingCertificates > 0) result.W03 = { count: pendingCertificates, tone: 'amber', label: L('VDS certificates pending', 'ভিডিএস সনদ বাকি') };
    if (pendingChallans > 0) result.W04 = { count: pendingChallans, tone: 'amber', label: L('challans awaiting deposit', 'চালান জমার অপেক্ষায়') };
    if (unmatchedLines > 0) result.W06 = { count: unmatchedLines, tone: 'rose', label: L('unreconciled bank lines', 'অমিলিত ব্যাংক লাইন') };
    if (committedBatches > 0) result.W07 = { count: committedBatches, tone: 'neutral', label: L('committed batches', 'কমিট ব্যাচ') };
    if (controlGaps > 0) result.W09 = { count: controlGaps, tone: 'rose', label: L('control gaps', 'নিয়ন্ত্রণ ঘাটতি') };
    if (expiringLicences > 0) result.W11 = { count: expiringLicences, tone: 'amber', label: L('licences expiring', 'মেয়াদোত্তীর্ণ লাইসেন্স') };
    if (!vault.auditChain.valid) result.W12 = { count: 1, tone: 'rose', label: L('audit chain broken', 'অডিট চেইন ভাঙা') };
    return result;
  }, [vault, L]);

  const toggleGroup = (key: WorkspaceGroupKey): void => {
    setCollapsed((current) => {
      const next = { ...current, [key]: !current[key] };
      try {
        window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
      } catch {
        // Ignore private mode storage errors
      }
      return next;
    });
  };

  const initials = tenant.name_en
    .replace(/[^A-Za-z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  const pendingChallans = badges.W04?.count ?? 0;
  const navEase: [number, number, number, number] = [0.16, 1, 0.3, 1];
  const duration = motionTier === 'OFF' ? 0 : 0.22;
  const isSubRouteActive = location.pathname !== '/app' && location.pathname !== '/app/';

  return (
    <aside
      aria-label={L('Workspace navigation', 'ওয়ার্কস্পেস নেভিগেশন')}
      className={`bg-slate-900 [.hc_&]:bg-black fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col border-r border-white/[0.08] text-white shadow-[16px_0_48px_-20px_rgba(4,17,34,0.55)] transition-[width,transform] duration-300 ease-out-expo lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
        rail ? 'lg:w-[80px]' : 'lg:w-[272px]'
      } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
    >

      {/* Brand Identity Header */}
      <div
        className={`relative flex items-center gap-3 border-b border-white/[0.08] px-4 py-4 ${
          rail ? 'lg:flex-col lg:gap-2 lg:px-0' : ''
        }`}
      >
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] ring-1 ring-white/[0.16] shadow-inner">
          <BrandMark size={30} />
        </div>
        <div className={`min-w-0 flex-1 ${rail ? 'lg:hidden' : ''}`}>
          <p className="truncate font-display text-[16.5px] font-extrabold leading-tight tracking-[-0.035em] text-white">
            Fintuity<span className="text-[#00bea9]">.</span>
          </p>
          <p className="mt-0.5 truncate text-xs font-semibold tracking-[0.06em] text-[#4DCFC3]">
            {L('Accounting Suite', 'অ্যাকাউন্টিং স্যুট')}
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleRail}
          aria-label={rail ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন') : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')}
          title={rail ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন') : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')}
          aria-pressed={rail}
          className={`hidden h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-white/75 transition hover:bg-white/[0.1] hover:text-white lg:grid ${
            rail ? 'lg:mx-auto' : ''
          }`}
        >
          {rail ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={L('Close navigation', 'নেভিগেশন বন্ধ করুন')}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-white/75 transition hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X size={18} />
        </button>
      </div>

      {/* Tenant Identity Card */}
      <div
        className={`relative mx-3 mt-3 mb-2.5 overflow-hidden rounded-xl border border-white/[0.12] bg-white/[0.06] p-3 text-white ${
          rail ? 'lg:hidden' : ''
        }`}
      >
        <div className="relative flex items-center gap-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#007A70] text-xs font-bold tracking-wide text-white ring-1 ring-inset ring-white/25">
            {initials || 'FT'}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold leading-tight tracking-[-0.015em] text-white">
              {L(tenant.name_en, tenant.name_bn)}
            </p>
            <p className="mt-0.5 truncate text-xs font-medium text-white/70">
              {entityTypeLabel(tenant.entity_type, isBn)}
            </p>
          </div>
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#4DCFC3]" aria-hidden />
        </div>
        <div className="relative mt-2.5 flex items-center justify-between gap-1.5 border-t border-white/[0.08] pt-2">
          <span className="truncate rounded-md bg-white/[0.07] px-2 py-0.5 text-xs font-semibold text-white/85">
            TIN {tenant.tin_number || '—'}
          </span>
          <span className="rounded-md bg-[#007A70]/40 px-2 py-0.5 text-xs font-semibold text-[#9CE5DE] ring-1 ring-inset ring-[#4DCFC3]/30">
            {auth.demoMode ? L('Demo', 'ডেমো') : L('Server', 'সার্ভার')}
          </span>
        </div>
      </div>

      {/* Rail tenant chip */}
      <button
        type="button"
        onClick={onOpenPalette}
        title={`${L(tenant.name_en, tenant.name_bn)} · ${entityTypeLabel(tenant.entity_type, isBn)}`}
        className={`relative mx-auto mt-3 mb-2.5 hidden h-9 w-9 place-items-center rounded-xl border border-white/15 bg-white/[0.06] text-xs font-bold text-white shadow-sm transition hover:bg-white/[0.12] ${
          rail ? 'lg:grid' : ''
        }`}
      >
        {initials || 'FT'}
      </button>

      {/* Search / Command Trigger */}
      <button
        type="button"
        onClick={onOpenPalette}
        className={`group relative mx-3 mb-3 flex items-center gap-2.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-2 text-left transition hover:border-[#4DCFC3]/50 hover:bg-white/[0.09] ${
          rail ? 'lg:mx-auto lg:h-9 lg:w-9 lg:justify-center lg:px-0' : ''
        }`}
        aria-label={L('Search or jump to', 'খুঁজুন বা যান')}
        title={L('Search or jump to (Ctrl+K)', 'খুঁজুন বা যান (Ctrl+K)')}
      >
        <Search size={14} className="shrink-0 text-white/65 transition group-hover:text-[#4DCFC3]" />
        <span className={`min-w-0 flex-1 truncate text-[12.5px] font-medium text-white/75 group-hover:text-white ${rail ? 'lg:hidden' : ''}`}>
          {L('Search or jump to…', 'খুঁজুন বা যান…')}
        </span>
        <kbd className={`shrink-0 rounded-md border border-white/15 bg-white/10 px-1.5 py-0.5 text-xs font-semibold text-white/85 ${rail ? 'lg:hidden' : ''}`}>
          ⌘K
        </kbd>
      </button>

      {/* Navigation */}
      <nav className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-4 no-scrollbar">
        {!auth.demoMode ? (
          <section className="mb-2" aria-label={L('Server workspace', 'সার্ভার ওয়ার্কস্পেস')}>
            <p className="px-2.5 pb-1.5 text-xs font-semibold text-white/60">
              {L('Accounting', 'হিসাবরক্ষণ')}
            </p>
            <div className="space-y-0.5">
              {CORE_MODULE_LINKS.map((item) => {
                const Icon = item.icon;
                const isRouteActive = location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={onClose}
                    aria-current={isRouteActive ? 'page' : undefined}
                    title={L(item.en, item.bn)}
                    className={`relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition ${
                      rail ? 'lg:justify-center lg:px-0' : ''
                    } ${
                      isRouteActive
                        ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                        : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    {isRouteActive ? (
                      <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                    ) : null}
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${isRouteActive ? 'bg-white/[0.08] text-[#3cddc5]' : 'bg-white/[0.05] text-[#88a5ac]'}`}>
                      <Icon size={14} />
                    </span>
                    <span className={rail ? 'lg:hidden' : ''}>{L(item.en, item.bn)}</span>
                  </Link>
                );
              })}
              {auth.hasCompanyPermission('VIEW_REPORTS') ? (
                <Link
                  to="/app/audit"
                  onClick={onClose}
                  aria-current={location.pathname.startsWith('/app/audit') ? 'page' : undefined}
                  title={L('Audit log', 'অডিট লগ')}
                  className={`relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition ${
                    rail ? 'lg:justify-center lg:px-0' : ''
                  } ${
                    location.pathname.startsWith('/app/audit')
                      ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                      : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {location.pathname.startsWith('/app/audit') ? (
                    <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                  ) : null}
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${location.pathname.startsWith('/app/audit') ? 'bg-white/[0.08] text-[#3cddc5]' : 'bg-white/[0.05] text-[#88a5ac]'}`}>
                    <ShieldCheck size={14} />
                  </span>
                  <span className={rail ? 'lg:hidden' : ''}>{L('Audit log', 'অডিট লগ')}</span>
                </Link>
              ) : null}
              <Link
                to="/app/masters"
                onClick={onClose}
                aria-current={location.pathname.startsWith('/app/masters') ? 'page' : undefined}
                title={L('Master data', 'মাস্টার ডেটা')}
                className={`relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition ${
                  rail ? 'lg:justify-center lg:px-0' : ''
                } ${
                  location.pathname.startsWith('/app/masters')
                    ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                    : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                {location.pathname.startsWith('/app/masters') ? (
                  <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                ) : null}
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${location.pathname.startsWith('/app/masters') ? 'bg-white/[0.08] text-[#3cddc5]' : 'bg-white/[0.05] text-[#88a5ac]'}`}>
                  <Database size={14} />
                </span>
                <span className={rail ? 'lg:hidden' : ''}>{L('Master data', 'মাস্টার ডেটা')}</span>
              </Link>
              <Link
                to="/app/inventory"
                onClick={onClose}
                aria-current={location.pathname.startsWith('/app/inventory') ? 'page' : undefined}
                title={L('Inventory', 'ইনভেন্টরি')}
                className={`relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition ${
                  rail ? 'lg:justify-center lg:px-0' : ''
                } ${
                  location.pathname.startsWith('/app/inventory')
                    ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                    : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                {location.pathname.startsWith('/app/inventory') ? (
                  <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                ) : null}
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${location.pathname.startsWith('/app/inventory') ? 'bg-white/[0.08] text-[#3cddc5]' : 'bg-white/[0.05] text-[#88a5ac]'}`}>
                  <Boxes size={14} />
                </span>
                <span className={rail ? 'lg:hidden' : ''}>{L('Inventory', 'ইনভেন্টরি')}</span>
              </Link>
              {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                <Link
                  to="/app/team"
                  onClick={onClose}
                  aria-current={location.pathname.startsWith('/app/team') ? 'page' : undefined}
                  title={L('Team & access', 'টিম ও প্রবেশাধিকার')}
                  className={`relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition ${
                    rail ? 'lg:justify-center lg:px-0' : ''
                  } ${
                    location.pathname.startsWith('/app/team')
                      ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                      : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {location.pathname.startsWith('/app/team') ? (
                    <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                  ) : null}
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg ${location.pathname.startsWith('/app/team') ? 'bg-white/[0.08] text-[#3cddc5]' : 'bg-white/[0.05] text-[#88a5ac]'}`}>
                    <UserCog size={14} />
                  </span>
                  <span className={rail ? 'lg:hidden' : ''}>{L('Team & access', 'টিম ও প্রবেশাধিকার')}</span>
                </Link>
              ) : null}
            </div>
          </section>
        ) : (
          <>
            {WORKSPACE_GROUPS.map((group, groupIndex) => {
              const items = workspacesInGroup(group.key);
              if (items.length === 0) return null;
              const isCollapsed = !rail && Boolean(collapsed[group.key]);
              return (
                <section key={group.key} className="mb-1.5" aria-label={L(group.label_en, group.label_bn)}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.key)}
                    aria-expanded={!isCollapsed}
                    title={L(group.caption_en, group.caption_bn)}
                    className={`group flex w-full items-center gap-2 rounded-lg px-2.5 pb-1.5 pt-2.5 text-left transition hover:bg-white/[0.04] ${
                      rail ? 'lg:hidden' : ''
                    }`}
                  >
                    <span className="flex-1 text-xs font-semibold text-white/65 group-hover:text-white/90">
                      {L(group.label_en, group.label_bn)}
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-white/45">
                      {String(items.length).padStart(2, '0')}
                    </span>
                    <motion.span
                      animate={{ rotate: isCollapsed ? -90 : 0 }}
                      transition={{ duration }}
                      className="text-white/50"
                    >
                      <ChevronDown size={13} />
                    </motion.span>
                  </button>

                  {rail ? (
                    <div
                      className={`mx-auto my-2 hidden h-px w-7 bg-white/10 lg:block ${groupIndex === 0 ? 'lg:!mt-0' : ''}`}
                      aria-hidden
                    />
                  ) : null}

                  <AnimatePresence initial={false}>
                    {!isCollapsed && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration, ease: navEase }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-0.5 pb-1 pt-0.5">
                          {items.map((workspace) => {
                            const isActive = !isSubRouteActive && workspace.key === active;
                            const Icon = workspace.icon;
                            const badge = badges[workspace.key];
                            const label = L(workspace.short_en, workspace.short_bn);
                            return (
                              <button
                                key={workspace.key}
                                type="button"
                                onClick={() => onNavigate(workspace.key)}
                                aria-current={isActive ? 'page' : undefined}
                                title={`${label} · ${workspace.shortcut}`}
                                className={`group relative flex w-full items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-left transition-all duration-150 ${
                                  isActive
                                    ? 'border-white/[0.08] bg-white/[0.09] text-white'
                                    : 'border-transparent text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                                } ${rail ? 'lg:justify-center lg:px-0' : ''}`}
                              >
                                {isActive ? (
                                  <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                                ) : null}
                                <span
                                  className={`relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-lg transition ${
                                    isActive
                                      ? 'bg-white/[0.08] text-[#3cddc5]'
                                      : 'bg-white/[0.05] text-[#88a5ac] group-hover:bg-white/[0.09] group-hover:text-white'
                                  }`}
                                >
                                  <Icon size={14} strokeWidth={isActive ? 2.2 : 1.85} />
                                  {badge ? (
                                    <span
                                      aria-hidden
                                      className={`absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ring-2 ring-[#082a4e] ${
                                        rail ? 'hidden lg:block' : 'hidden'
                                      } ${RAIL_DOT[badge.tone]}`}
                                    />
                                  ) : null}
                                </span>
                                <span className={`relative z-10 min-w-0 flex-1 ${rail ? 'lg:hidden' : ''}`}>
                                  <span
                                    className={`block truncate text-[13px] leading-snug tracking-[-0.015em] ${
                                      isActive ? 'font-bold text-white' : 'font-medium text-white/80 group-hover:text-white'
                                    }`}
                                  >
                                    {label}
                                  </span>
                                </span>
                                <span className={`relative z-10 flex shrink-0 items-center gap-1.5 ${rail ? 'lg:hidden' : ''}`}>
                                  {badge ? (
                                    <span
                                      className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums ring-1 ring-inset ${
                                        isActive ? 'bg-[#007A70]/50 text-white ring-[#4DCFC3]/50' : BADGE_TONE[badge.tone]
                                      }`}
                                      title={badge.label}
                                    >
                                      {badge.count > 99 ? '99+' : badge.count}
                                    </span>
                                  ) : null}
                                  <kbd
                                    className={`hidden text-xs font-semibold tabular-nums transition-opacity sm:inline ${
                                      isActive ? 'text-[#9CE5DE] opacity-100' : 'text-white/45 opacity-0 group-hover:opacity-100'
                                    }`}
                                  >
                                    {workspace.shortcut}
                                  </kbd>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </section>
              );
            })}

            {/* Direct links to Core Accounting Suite Pages */}
            <section className="mt-3 border-t border-white/[0.08] pt-3" aria-label={L('Core accounting modules', 'মূল হিসাবরক্ষণ মডিউল')}>
              <p className={`px-2.5 pb-1.5 text-xs font-semibold text-[#9CE5DE] ${rail ? 'lg:hidden' : ''}`}>
                {L('Core modules', 'মূল মডিউল')}
              </p>
              <div className="space-y-0.5">
                {CORE_MODULE_LINKS.map((item) => {
                  const Icon = item.icon;
                  const isRouteActive = location.pathname.startsWith(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={onClose}
                      aria-current={isRouteActive ? 'page' : undefined}
                      title={L(item.en, item.bn)}
                      className={`group relative flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-[13px] transition-all duration-150 ${
                        rail ? 'lg:justify-center lg:px-0' : ''
                      } ${
                        isRouteActive
                          ? 'border-white/[0.08] bg-white/[0.09] font-semibold text-white'
                          : 'border-transparent font-medium text-[#b3c4c8] hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      {isRouteActive ? (
                        <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[#26cfb9]" />
                      ) : null}
                      <span
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg transition ${
                          isRouteActive
                            ? 'bg-white/[0.08] text-[#3cddc5]'
                            : 'bg-white/[0.05] text-[#88a5ac] group-hover:bg-white/[0.09] group-hover:text-white'
                        }`}
                      >
                        <Icon size={14} />
                      </span>
                      <span className={`truncate tracking-[-0.015em] ${rail ? 'lg:hidden' : ''}`}>
                        {L(item.en, item.bn)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </nav>

      {/* Footer */}
      <div className={`relative border-t border-white/[0.08] bg-black/15 px-3.5 py-3 ${rail ? 'lg:hidden' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-xs font-semibold text-white/85">
            <span
              className={`inline-flex h-2 w-2 rounded-full ${
                auth.demoMode
                  ? vault.auditChain.valid
                    ? 'bg-[#4DCFC3]'
                    : 'bg-[#fda4af]'
                  : 'bg-[#4DCFC3]'
              }`}
            />
            {auth.demoMode
              ? vault.auditChain.valid
                ? L('Audit chain intact', 'অডিট চেইন অটুট')
                : L('Audit chain broken', 'অডিট চেইন ভাঙা')
              : L('Server identity active', 'সার্ভার পরিচয় সক্রিয়')}
          </span>
          <span className="text-xs font-semibold tabular-nums text-white/60">
            {auth.demoMode ? `${vault.auditChain.checkedCount} ${L('sealed', 'সিল')}` : L('Live', 'লাইভ')}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-white/60">
            {auth.demoMode ? `Rule pack ${RULE_PACK_VERSION}` : L('Server session', 'সার্ভার সেশন')}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-xs font-semibold text-[#9CE5DE]">
            <ShieldCheck size={12} className="text-[#4DCFC3]" />
            {auth.demoMode
              ? pendingChallans > 0
                ? L(`${pendingChallans} treasury`, `${pendingChallans} কোষাগার`)
                : L('All clear', 'সব পরিষ্কার')
              : L('CSRF protected', 'সিএসআরএফ সুরক্ষিত')}
          </span>
        </div>
      </div>

      {/* Rail footer */}
      <div className={`relative hidden border-t border-white/[0.08] py-3 ${rail ? 'lg:flex lg:flex-col lg:items-center lg:gap-2' : ''}`}>
        <span
          title={
            auth.demoMode
              ? vault.auditChain.valid
                ? L('Audit chain intact', 'অডিট চেইন অটুট')
                : L('Audit chain broken', 'অডিট চেইন ভাঙা')
              : L('Server identity active', 'সার্ভার পরিচয় সক্রিয়')
          }
          className="inline-flex h-2 w-2 rounded-full bg-[#4DCFC3]"
        />
        <span
          className="grid h-7 w-7 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-white/70"
          title={auth.demoMode ? `Rule pack ${RULE_PACK_VERSION}` : L('Server session', 'সার্ভার সেশন')}
        >
          <ShieldCheck size={13} />
        </span>
      </div>
    </aside>
  );
}

export default Sidebar;
