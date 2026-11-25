// Fintuity Accounting Suite — the Lumen control bar.
//
// One floating glass row: collapse the navigation rail, switch organization context, jump into the
// Ctrl+K palette, create a document, flip language or theme, and change the authenticated RBAC role.
// The bar stays single-line at every width — labels retire before controls ever wrap.

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Coins,
  Command,
  Contrast,
  Database,
  Download,
  FileText,
  Gauge,
  Hash,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  Sun,
  Upload,
  Wallet,
  X,
} from 'lucide-react';

import { localized } from '../../core/i18n';
import { tenantByKey } from '../../core/ledger/seedData';
import { useVault } from '../../context/VaultContext';
import { useAuth } from '../../auth/AuthContext';
import { ROLE_LABELS, ROLE_TONE } from '../../auth/roles';
import { useWorkspaceNav } from './WorkspaceNav';
import type { EntityType, TenantEntity } from '../../core/types';
import type { WorkspaceKey } from '../../workspaces/registry';
import { entityTypeLabel } from '../../workspaces/registry';

const PERSONA_META: Array<{
  key: TenantEntity['persona_key'];
  label_en: string;
  label_bn: string;
  note_en: string;
  note_bn: string;
  icon: typeof Gauge;
}> = [
  {
    key: 'APEX',
    label_en: 'Apex Group',
    label_bn: 'অ্যাপেক্স গ্রুপ',
    note_en: 'Distribution, manufacturing & retail',
    note_bn: 'বিতরণ, উৎপাদন ও খুচরা',
    icon: Building2,
  },
  {
    key: 'CLOUDNINE',
    label_en: 'Cloudnine',
    label_bn: 'ক্লাউডনাইন',
    note_en: 'Technology services & export',
    note_bn: 'প্রযুক্তি সেবা ও রপ্তানি',
    icon: Gauge,
  },
  {
    key: 'RAFIQ',
    label_en: 'Rafiq Enterprise',
    label_bn: 'রফিক এন্টারপ্রাইজ',
    note_en: 'Proprietorship & turnover tax',
    note_bn: 'একক প্রতিষ্ঠান ও টার্নওভার কর',
    icon: Wallet,
  },
];

const QUICK_ACTIONS: ReadonlyArray<{
  id: 'INVOICE' | 'BILL' | 'MASTERS';
  key?: WorkspaceKey;
  icon: typeof FileText;
  label_en: string;
  label_bn: string;
  desc_en: string;
  desc_bn: string;
}> = [
  {
    id: 'INVOICE',
    key: 'W02',
    icon: FileText,
    label_en: 'New sales invoice',
    label_bn: 'নতুন বিক্রয় চালান',
    desc_en: 'Mushak 6.3 · VAT & VDS',
    desc_bn: 'মূসক ৬.৩ · ভ্যাট ও ভিডিএস',
  },
  {
    id: 'BILL',
    key: 'W03',
    icon: ShoppingCart,
    label_en: 'New purchase bill',
    label_bn: 'নতুন ক্রয় বিল',
    desc_en: 'Bills · AP · VDS/TDS',
    desc_bn: 'বিল · প্রদেয় · ভিডিএস/টিডিএস',
  },
  {
    id: 'MASTERS',
    icon: Database,
    label_en: 'Master data manager',
    label_bn: 'মাস্টার ডেটা ম্যানেজার',
    desc_en: 'Chart of accounts · parties · items',
    desc_bn: 'হিসাবের চার্ট · পক্ষ · আইটেম',
  },
];

const MENU_TRANSITION = { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const };

type MenuKey = 'org' | 'create' | 'settings' | 'user' | null;

export interface TopBarProps {
  rail: boolean;
  onToggleRail: () => void;
  onOpenMenu: () => void;
  onOpenPalette: () => void;
  onOpenMasters: () => void;
}

export function TopBar({ rail, onToggleRail, onOpenMenu, onOpenPalette, onOpenMasters }: TopBarProps) {
  const vault = useVault();
  const auth = useAuth();
  const { navigate } = useWorkspaceNav();
  const appNavigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { locale, currentUser, tenant, theme, mode, numeralScript, grouping } = vault;
  const isBn = locale === 'bn-BD';
  const L = (en: string, bn: string): string => localized(locale, en, bn);
  const [menu, setMenu] = useState<MenuKey>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const displayName = auth.user?.name ?? currentUser.full_name;
  const displayEmail = auth.user?.email ?? currentUser.email;
  const authRole = auth.activeCompany?.role ?? auth.activeMembership?.role ?? currentUser.role;
  const companyName = auth.demoMode ? tenant.name_en : (auth.activeCompany?.legalName ?? tenant.name_en);
  const companyNameBn = auth.demoMode ? tenant.name_bn : companyName;
  const companyBin = auth.demoMode ? (tenant.bin_units[0]?.bin_number ?? '—') : (auth.activeCompany?.bin ?? '—');
  const companyEntityType = auth.demoMode ? tenant.entity_type : auth.activeCompany?.entityType;

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: MouseEvent): void => {
      const target = event.target as Element | null;
      if (!target) return;
      if (target.closest('[data-topmenu]')) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const activePersona = useMemo(
    () => PERSONA_META.find((persona) => persona.key === vault.activePersona) ?? PERSONA_META[0],
    [vault.activePersona],
  );
  const tenantInitials = initialsOf(companyName);
  const isDark = theme === 'DARK';

  const closeMenu = (): void => setMenu(null);
  const toggleMenu = (key: Exclude<MenuKey, null>): void => {
    setMenu((current) => (current === key ? null : key));
  };

  const choosePersona = (persona: TenantEntity['persona_key']): void => {
    if (!auth.demoMode) return;
    vault.setPersona(persona);
    const next = new URLSearchParams(searchParams);
    next.set('persona', persona);
    setSearchParams(next, { replace: true });
    closeMenu();
  };

  const chooseCompany = async (companyId: string): Promise<void> => {
    closeMenu();
    try {
      await auth.selectCompany(companyId);
      const next = new URLSearchParams(searchParams);
      next.set('company', companyId);
      setSearchParams(next, { replace: true });
    } catch (error) {
      vault.publishToast({
        tone: 'error',
        title: L('Company unchanged', 'কোম্পানি অপরিবর্তিত'),
        message: error instanceof Error ? error.message : L('The company could not be selected.', 'কোম্পানি নির্বাচন করা যায়নি।'),
      });
    }
  };

  const runQuickAction = (id: (typeof QUICK_ACTIONS)[number]['id'], key?: WorkspaceKey): void => {
    closeMenu();
    if (id === 'MASTERS') {
      if (auth.demoMode) onOpenMasters();
      else appNavigate('/app/masters');
      return;
    }
    if (id === 'INVOICE' && !auth.demoMode) {
      appNavigate('/app/sales?new=1');
      return;
    }
    if (id === 'BILL' && !auth.demoMode) {
      appNavigate('/app/purchases?new=1');
      return;
    }
    if (!auth.demoMode) {
      vault.publishToast({
        tone: 'info',
        title: L('Open a server accounting module', 'সার্ভার হিসাবরক্ষণ মডিউল খুলুন'),
        message: L(
          'Use Sales, Purchases, Ledger, Treasury, Banking, Close, Masters or Setup from the navigation rail for server-backed entries.',
          'সার্ভার-ভিত্তিক কাজের জন্য নেভিগেশন থেকে বিক্রয়, ক্রয়, লেজার, ট্রেজারি, ব্যাংকিং, সমাপনী, মাস্টার বা সেটআপ খুলুন।',
        ),
      });
      return;
    }
    if (key) navigate(key);
  };

  const handleLogout = async (): Promise<void> => {
    closeMenu();
    try {
      await auth.logout();
      appNavigate('/login', { replace: true });
    } catch {
      vault.publishToast({
        tone: 'error',
        title: L('Sign-out failed', 'সাইন আউট ব্যর্থ'),
        message: L(
          'The server session could not be revoked. Check the connection and try again; do not leave this device unattended.',
          'সার্ভার সেশন বাতিল করা যায়নি। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন; এই ডিভাইসটি অরক্ষিত রেখে যাবেন না।',
        ),
      });
    }
  };

  const canCreate = auth.demoMode
    ? vault.hasPermission('CREATE_COMMERCIAL_DRAFT')
    : auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT');

  const handleExport = (): void => {
    closeMenu();
    vault.exportVaultFile();
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    closeMenu();
    const result = await vault.importVaultFile(file);
    if (!result.ok) {
      vault.publishToast({
        tone: 'error',
        title: L('Restore failed', 'পুনরুদ্ধার ব্যর্থ'),
        message: result.error ?? L('That file could not be restored.', 'ফাইলটি পুনরুদ্ধার করা যায়নি।'),
      });
    }
  };

  return (
    <div className="sticky top-0 z-40 border-b border-ql-border/80 bg-ql-paper/90 px-3 py-2 backdrop-blur-md dark:bg-ql-surface/85 [.hc_&]:bg-ql-surface [.hc_&]:backdrop-blur-none sm:px-5 lg:px-7">
      <header className="relative mx-auto flex max-w-[1600px] items-center gap-2 sm:gap-3">
        {/* Navigation controls */}
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={L('Open navigation', 'নেভিগেশন খুলুন')}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink lg:hidden"
        >
          <Menu size={18} />
        </button>
        <button
          type="button"
          onClick={onToggleRail}
          aria-label={rail ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন') : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')}
          title={rail ? L('Expand navigation', 'নেভিগেশন প্রসারিত করুন') : L('Collapse navigation', 'নেভিগেশন সংকুচিত করুন')}
          className="hidden h-9 w-9 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface text-ql-ink-muted transition hover:border-ql-border-strong hover:text-ql-ink lg:grid"
        >
          {rail ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>

        {/* Organization switcher */}
        <div className="relative min-w-0 shrink" data-topmenu>
          <button
            type="button"
            onClick={() => toggleMenu('org')}
            aria-haspopup="dialog"
            aria-expanded={menu === 'org'}
            className="group flex min-h-[44px] max-w-full items-center gap-2.5 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1.5 transition hover:border-ql-border-strong hover:bg-ql-surface-muted/60 lg:min-h-0"
          >
            <span className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-ql-control bg-ql-brand text-xs font-bold tracking-wide text-ql-brand-ink">
              {tenantInitials}
            </span>
            <span className="hidden min-w-0 max-w-[210px] text-left lg:block">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-bold leading-tight tracking-[-0.015em] text-ql-ink">
                  {auth.demoMode ? L(companyName, companyNameBn) : companyName}
                </span>
                <span className="rounded-md bg-ql-brand-soft px-1.5 py-0.5 text-xs font-semibold text-ql-brand dark:text-ql-accent">
                  {auth.demoMode ? activePersona.key.slice(0, 4) : 'LIVE'}
                </span>
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs font-medium leading-tight text-ql-ink-muted">
                <span className="truncate">
                  {companyEntityType ? entityTypeLabel(companyEntityType as EntityType, isBn) : L('Not configured', 'নির্ধারিত নয়')}
                </span>
                <span className="text-ql-border-strong">·</span>
                <span className="truncate tabular-nums">BIN {companyBin}</span>
              </span>
            </span>
            <ChevronsUpDown size={14} className="hidden shrink-0 text-ql-ink-muted transition group-hover:text-ql-ink lg:block" />
          </button>

          <Popover open={menu === 'org'} align="left" width="w-[min(92vw,380px)]" label={L('Organization', 'প্রতিষ্ঠান')}>
            <div className="flex items-start justify-between gap-3 border-b border-ql-border px-4 py-3.5">
              <div>
                <p className="text-[13px] font-semibold text-ql-ink">
                  {auth.demoMode ? L('Demo companies', 'ডেমো কোম্পানি') : L('Your companies', 'আপনার কোম্পানি')}
                </p>
                <p className="mt-0.5 text-xs text-ql-ink-muted">
                  {L('Organization context', 'প্রতিষ্ঠানের প্রেক্ষাপট')}
                </p>
              </div>
              <button
                type="button"
                onClick={closeMenu}
                className="rounded-ql-control p-1.5 text-ql-ink-subtle transition hover:bg-ql-surface-muted hover:text-ql-ink"
                aria-label={L('Close', 'বন্ধ')}
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-1.5">
              {auth.demoMode
                ? PERSONA_META.map((persona) => {
                    const entity = tenantByKey(persona.key);
                    const Icon = persona.icon;
                    const active = vault.activePersona === persona.key && tenant.id === entity.id;
                    return (
                      <button
                        key={persona.key}
                        type="button"
                        onClick={() => choosePersona(persona.key)}
                        className={`flex w-full items-start gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition ${
                          active
                            ? 'bg-ql-brand-soft/65 ring-1 ring-inset ring-ql-brand/25'
                            : 'hover:bg-ql-surface-muted'
                        }`}
                      >
                        <span
                          className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-ql-control ${
                            active ? 'bg-ql-brand text-ql-brand-ink' : 'bg-ql-surface-muted text-ql-ink-muted'
                          }`}
                        >
                          <Icon size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-semibold text-ql-ink">{L(persona.label_en, persona.label_bn)}</span>
                            <span className={`rounded px-1.5 py-0.5 ql-num text-xs font-semibold ${active ? 'bg-ql-brand-soft text-ql-brand' : 'bg-ql-surface-muted text-ql-ink-muted'}`}>
                              DEMO
                            </span>
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-ql-ink-muted">{L(persona.note_en, persona.note_bn)}</span>
                          <span className="mt-1 flex items-center gap-1.5 ql-num text-xs text-ql-ink-subtle">
                            <span>{entity.fiscal_year_label}</span>
                            <span className="text-ql-border-strong">·</span>
                            <span>BIN {entity.bin_units[0]?.bin_number ?? '—'}</span>
                          </span>
                        </span>
                        {active ? <Check size={15} className="mt-1 shrink-0 text-ql-brand" /> : null}
                      </button>
                    );
                  })
                : auth.companies.map((company) => {
                    const active = auth.activeCompany?.id === company.id;
                    return (
                      <button
                        key={company.id}
                        type="button"
                        onClick={() => void chooseCompany(company.id)}
                        className={`flex w-full items-start gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition ${
                          active
                            ? 'bg-ql-brand-soft/65 ring-1 ring-inset ring-ql-brand/25'
                            : 'hover:bg-ql-surface-muted'
                        }`}
                      >
                        <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-ql-control ${active ? 'bg-ql-brand text-ql-brand-ink' : 'bg-ql-surface-muted text-ql-ink-muted'}`}>
                          <Building2 size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-ql-ink">{company.legalName}</span>
                          <span className="mt-0.5 block text-xs leading-snug text-ql-ink-muted">{company.organisationName}</span>
                          <span className="mt-1 flex items-center gap-1.5 ql-num text-xs text-ql-ink-subtle">
                            <span>{L(ROLE_LABELS[company.role].label_en, ROLE_LABELS[company.role].label_bn)}</span>
                            <span className="text-ql-border-strong">·</span>
                            <span>BIN {company.bin ?? '—'}</span>
                          </span>
                        </span>
                        {active ? <Check size={15} className="mt-1 shrink-0 text-ql-brand" /> : null}
                      </button>
                    );
                  })}
              {!auth.demoMode && auth.companies.length === 0 ? (
                <p className="px-3 py-4 text-xs leading-relaxed text-ql-ink-muted">
                  {L(
                    'No company is assigned to this account yet. An owner or administrator must grant company access.',
                    'এই অ্যাকাউন্টে এখনও কোনো কোম্পানি নির্ধারিত নেই। মালিক বা প্রশাসককে কোম্পানি প্রবেশাধিকার দিতে হবে।',
                  )}
                </p>
              ) : null}
            </div>
            {!auth.demoMode ? (
              <div className="border-t border-ql-border p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    appNavigate('/app/setup');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition hover:bg-ql-surface-muted"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface-muted text-ql-ink-muted"><Settings2 size={14} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-ql-ink">{L('Company setup & settings', 'কোম্পানি সেটআপ ও সেটিংস')}</span>
                    <span className="block text-xs text-ql-ink-muted">{L('Profile, periods, chart of accounts, opening balances, banks', 'প্রোফাইল, সময়কাল, হিসাবের চার্ট, উদ্বোধনী ব্যালেন্স, ব্যাংক')}</span>
                  </span>
                </button>
                {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeMenu();
                      appNavigate('/app/setup?new=1');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition hover:bg-ql-surface-muted"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface-muted text-ql-ink-muted"><Plus size={14} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ql-ink">{L('Create another company', 'আরেকটি কোম্পানি তৈরি করুন')}</span>
                      <span className="block text-xs text-ql-ink-muted">{L('The existing company and its setup stay untouched', 'বিদ্যমান কোম্পানি ও তার সেটআপ অপরিবর্তিত থাকবে')}</span>
                    </span>
                  </button>
                ) : null}
              </div>
            ) : null}
            {auth.demoMode ? (
              <div className="border-t border-ql-border px-3 py-2.5 text-xs leading-relaxed text-ql-ink-muted">
                {L(
                  'Synthetic demo data. It never shares the real identity service or real books.',
                  'কৃত্রিম ডেমো ডেটা। এটি বাস্তব পরিচয় সেবা বা বাস্তব হিসাবের সাথে যুক্ত নয়।',
                )}
              </div>
            ) : null}
          </Popover>
        </div>

        {/* Command bar */}
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label={L('Open command palette (Ctrl+K)', 'কমান্ড প্যালেট খুলুন (Ctrl+K)')}
          className="group mx-1 hidden min-w-0 max-w-[460px] flex-1 items-center gap-2 rounded-ql-control border border-ql-border bg-ql-surface-muted/70 px-3 py-2 text-left transition hover:border-ql-border-strong hover:bg-ql-surface md:flex"
        >
          <Search size={14} className="shrink-0 text-ql-ink-subtle transition group-hover:text-ql-brand" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-ql-ink-muted">
            {L('Search workspaces, actions, accounts…', 'ওয়ার্কস্পেস, কাজ, হিসাব খুঁজুন…')}
          </span>
          <span className="hidden items-center gap-0.5 lg:flex">
            <kbd className="ql-kbd !px-1.5 !py-0.5 !text-xs">⌘</kbd>
            <kbd className="ql-kbd !px-1.5 !py-0.5 !text-xs">K</kbd>
          </span>
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label={L('Search', 'খুঁজুন')}
            className="grid h-11 w-11 place-items-center rounded-ql-control text-ql-ink-muted transition hover:bg-ql-surface-muted hover:text-ql-ink md:hidden"
          >
            <Search size={17} />
          </button>

          {/* Quick create */}
          <div className="relative" data-topmenu>
            <button
              type="button"
              onClick={() => toggleMenu('create')}
              aria-haspopup="menu"
              aria-expanded={menu === 'create'}
              disabled={!canCreate}
              title={!canCreate ? L('Financial workspaces are not available in this build.', 'এই বিল্ডে আর্থিক ওয়ার্কস্পেস নেই।') : undefined}
              className="ql-btn ql-btn-primary h-11 !gap-1.5 !rounded-ql-control !px-3 !py-0 !text-xs sm:h-9"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span className="hidden sm:inline">{L('Create', 'তৈরি')}</span>
              <ChevronDown size={12} className="hidden opacity-80 sm:block" />
            </button>
            <Popover open={menu === 'create'} align="right" width="w-[min(92vw,350px)]" label={L('Quick create', 'দ্রুত তৈরি')}>
              <div className="border-b border-ql-border px-4 py-3.5">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <Command size={13} className="text-ql-ink-muted" />
                  {L('Quick create', 'দ্রুত তৈরি')}
                </p>
                <p className="mt-0.5 text-xs text-ql-ink-muted">
                  {L('Open the right workflow in one click.', 'এক ক্লিকে সঠিক ওয়ার্কফ্লো খুলুন।')}
                </p>
              </div>
              <div className="p-1.5">
                {QUICK_ACTIONS.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      role="menuitem"
                      onClick={() => runQuickAction(action.id, action.key)}
                      className="group flex w-full items-center gap-2.5 rounded-ql-control px-2.5 py-2 text-left transition hover:bg-ql-surface-muted"
                    >
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface-muted text-ql-ink-muted transition group-hover:bg-ql-brand-soft group-hover:text-ql-brand">
                        <Icon size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-ql-ink">
                          {L(action.label_en, action.label_bn)}
                        </span>
                        <span className="block text-xs text-ql-ink-muted">{L(action.desc_en, action.desc_bn)}</span>
                      </span>
                      {action.key ? <span className="ql-num text-xs text-ql-ink-subtle">{action.key}</span> : null}
                    </button>
                  );
                })}
              </div>
              {auth.demoMode ? (
                <div className="border-t border-ql-border bg-ql-surface-muted/50 px-3 py-2.5">
                  <p className="ql-label flex items-center gap-1.5">
                    <Database size={12} className="text-ql-ink-subtle" />
                    {L('Demo vault backup & restore', 'ডেমো ভল্ট ব্যাকআপ ও পুনরুদ্ধার')}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleExport}
                      className="ql-btn ql-btn-secondary !py-1.5 text-xs"
                    >
                      <Download size={13} /> {L('Backup', 'ব্যাকআপ')}
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="ql-btn ql-btn-secondary !py-1.5 text-xs"
                    >
                      <Upload size={13} /> {L('Restore', 'পুনরুদ্ধার')}
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ql-ink-subtle">
                    {L(
                      'Synthetic demo snapshot only. Never restore a demo vault into production.',
                      'শুধুমাত্র কৃত্রিম ডেমো স্ন্যাপশট। ডেমো ভল্ট কখনও উৎপাদনে পুনরুদ্ধার করবেন না।',
                    )}
                  </p>
                </div>
              ) : null}
            </Popover>
          </div>

          {/* Language */}
          <div className="ql-seg hidden !gap-0 !p-[3px] sm:inline-flex" role="group" aria-label={L('Language', 'ভাষা')}>
            {(
              [
                { value: 'en-BD' as const, label: 'EN' },
                { value: 'bn-BD' as const, label: 'বাংলা' },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={locale === option.value}
                onClick={() => vault.setLocale(option.value)}
                className="ql-seg-item !rounded-lg !px-2.5 !py-1.5 !text-xs"
                data-active={locale === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>

          {/* Theme quick toggle */}
          <button
            type="button"
            onClick={() => vault.setTheme(isDark ? 'LIGHT' : 'DARK')}
            aria-label={isDark ? L('Switch to light theme', 'লাইট থিমে যান') : L('Switch to dark theme', 'ডার্ক থিমে যান')}
            title={isDark ? L('Light theme', 'লাইট থিম') : L('Dark theme', 'ডার্ক থিম')}
            className="grid h-11 w-11 place-items-center rounded-ql-control text-ql-ink-muted transition hover:bg-ql-surface-muted hover:text-ql-ink lg:h-9 lg:w-9"
          >
            {isDark ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {/* Display settings */}
          <div className="relative" data-topmenu>
            <button
              type="button"
              onClick={() => toggleMenu('settings')}
              aria-label={L('Display settings', 'প্রদর্শন সেটিংস')}
              title={L('Display settings', 'প্রদর্শন সেটিংস')}
              aria-haspopup="dialog"
              aria-expanded={menu === 'settings'}
              className={`grid h-11 w-11 place-items-center rounded-ql-control transition lg:h-9 lg:w-9 ${
                menu === 'settings'
                  ? 'bg-ql-surface-muted text-ql-ink'
                  : 'text-ql-ink-muted hover:bg-ql-surface-muted hover:text-ql-ink'
              }`}
            >
              <Settings2 size={16} />
            </button>
            <Popover open={menu === 'settings'} align="right" width="w-[min(92vw,340px)]" label={L('Display settings', 'প্রদর্শন সেটিংস')}>
              <div className="border-b border-ql-border px-4 py-3.5">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ql-ink">
                  <Settings2 size={14} className="text-ql-ink-muted" />
                  {L('Display settings', 'প্রদর্শন সেটিংস')}
                </p>
                <p className="mt-0.5 text-xs text-ql-ink-muted">
                  {L('Applies instantly and is saved with the vault.', 'সাথে সাথে প্রযোজ্য এবং ভল্টে সংরক্ষিত।')}
                </p>
              </div>
              <div className="divide-y divide-ql-border">
                <ChoiceRow
                  label={L('Mode', 'মোড')}
                  hint={L('Guided labels for juniors, dense tables for Pro.', 'জুনিয়রের জন্য নির্দেশিত লেবেল, প্রো-এর জন্য ঘন টেবিল।')}
                  value={mode}
                  onChange={vault.setMode}
                  options={[
                    { value: 'GUIDED', label: L('Guided', 'নির্দেশিত') },
                    { value: 'PRO', label: L('Pro', 'প্রো') },
                  ]}
                />
                <ChoiceRow
                  label={L('Numeral script', 'অঙ্ক লিপি')}
                  value={numeralScript}
                  onChange={vault.setNumeralScript}
                  options={[
                    { value: 'latin', label: '1,234', icon: <Hash size={11} /> },
                    { value: 'bn', label: '১,২৩৪', icon: <Hash size={11} /> },
                  ]}
                />
                <ChoiceRow
                  label={L('Number grouping', 'সংখ্যা গ্রুপিং')}
                  value={grouping}
                  onChange={vault.setGrouping}
                  options={[
                    { value: 'LAKH_CRORE', label: L('Lakh / Cr', 'লাখ / কোটি'), icon: <Coins size={11} /> },
                    { value: 'MILLIONS', label: L('Millions', 'মিলিয়ন'), icon: <Coins size={11} /> },
                  ]}
                />
                <ChoiceRow
                  label={L('Theme', 'থিম')}
                  value={theme}
                  onChange={vault.setTheme}
                  options={[
                    { value: 'LIGHT', label: L('Light', 'লাইট'), icon: <Sun size={11} /> },
                    { value: 'DARK', label: L('Dark', 'ডার্ক'), icon: <Moon size={11} /> },
                    { value: 'CONTRAST', label: L('Contrast', 'কনট্রাস্ট'), icon: <Contrast size={11} /> },
                  ]}
                />
              </div>
            </Popover>
          </div>

          {/* User & role */}
          <div className="relative" data-topmenu>
            <button
              type="button"
              onClick={() => toggleMenu('user')}
              aria-haspopup="dialog"
              aria-expanded={menu === 'user'}
              className={`ml-0.5 flex h-11 items-center gap-1.5 rounded-ql-control border py-1 pl-1.5 pr-2 text-left transition lg:h-9 ${
                menu === 'user'
                  ? 'border-ql-border-strong bg-ql-surface-muted'
                  : 'border-ql-border bg-ql-surface hover:border-ql-border-strong'
              }`}
            >
              <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-ql-control bg-ql-brand text-xs font-bold text-ql-brand-ink">
                {initialsOf(displayName)}
              </span>
              <span className="hidden min-w-0 md:block">
                <span className="block max-w-[112px] truncate text-xs font-semibold leading-tight text-ql-ink">
                  {displayName.split(' ')[0]}
                </span>
                <span className="block text-xs font-medium text-ql-ink-muted">
                  {L(ROLE_LABELS[authRole].label_en, ROLE_LABELS[authRole].label_bn)}
                </span>
              </span>
              <span className={`hidden rounded px-1.5 py-0.5 ql-num text-xs font-semibold xl:inline ${ROLE_TONE[authRole]}`}>
                {authRole}
              </span>
              <ChevronDown size={12} className="hidden shrink-0 text-ql-ink-muted sm:block" />
            </button>

            <Popover open={menu === 'user'} align="right" width="w-[min(92vw,340px)]" label={L('User menu', 'ব্যবহারকারী মেনু')}>
              <div className="flex items-start gap-2.5 border-b border-ql-border px-4 py-3.5">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-ql-control bg-ql-brand text-xs font-bold text-ql-brand-ink">
                  {initialsOf(displayName)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ql-ink">{displayName}</p>
                  <p className="truncate text-xs text-ql-ink-muted">{displayEmail}</p>
                  <p className="mt-1 flex items-center gap-1 text-xs font-semibold">
                    <ShieldCheck size={12} className="text-ql-success" />
                    <span className="text-ql-success">
                      {auth.demoMode ? L('Synthetic demo session', 'কৃত্রিম ডেমো সেশন') : L('Authenticated server session', 'সার্ভার-প্রমাণিত সেশন')}
                    </span>
                  </p>
                  {!auth.user?.emailVerified && !auth.demoMode ? (
                    <p className="mt-1 text-xs font-semibold text-ql-warning">
                      {L('Email not verified', 'ইমেইল যাচাই হয়নি')}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    appNavigate('/app/account');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition hover:bg-ql-surface-muted"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface-muted text-ql-ink-muted"><ShieldCheck size={14} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-ql-ink">{L('Account settings', 'অ্যাকাউন্ট সেটিংস')}</span>
                    <span className="block text-xs text-ql-ink-muted">{L('Password, sessions, email verification', 'পাসওয়ার্ড, সেশন, ইমেইল যাচাই')}</span>
                  </span>
                </button>
                {auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG') ? (
                  <button
                    type="button"
                    onClick={() => {
                      closeMenu();
                      appNavigate('/app/team');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-ql-control px-2.5 py-2.5 text-left transition hover:bg-ql-surface-muted"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-ql-control border border-ql-border bg-ql-surface-muted text-ql-ink-muted"><Building2 size={14} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ql-ink">{L('Team & access', 'টিম ও প্রবেশাধিকার')}</span>
                      <span className="block text-xs text-ql-ink-muted">{L('Invitations, roles and company scope', 'আমন্ত্রণ, ভূমিকা ও কোম্পানির পরিধি')}</span>
                    </span>
                  </button>
                ) : null}
              </div>
              <div className="border-t border-ql-border px-2 py-2">
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="ql-btn ql-btn-secondary w-full !py-1.5 text-xs"
                >
                  <LogOut size={13} /> {L('Sign out', 'সাইন আউট')}
                </button>
              </div>
            </Popover>
          </div>
        </div>
      </header>

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.vault.json,application/json"
        onChange={handleImport}
        className="hidden"
        aria-label={L('Restore vault file', 'ভল্ট ফাইল পুনরুদ্ধার')}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Small control primitives
// ---------------------------------------------------------------------------------------------

function Popover({
  open,
  align,
  width,
  label,
  children,
}: {
  open: boolean;
  align: 'left' | 'right';
  width: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.99 }}
          transition={MENU_TRANSITION}
          className={`absolute top-full z-50 mt-2 overflow-hidden rounded-ql border border-ql-border bg-ql-surface shadow-ql-popover ${width} ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          role="dialog"
          aria-label={label}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function ChoiceRow<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-xs font-semibold text-ql-ink">{label}</span>
        <div className="ql-seg shrink-0 !p-[3px]" role="group" aria-label={label}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={value === option.value}
              onClick={() => onChange(option.value)}
              data-active={value === option.value}
              className="ql-seg-item !rounded-lg !px-2 !py-1 !text-xs"
            >
              {option.icon}
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {hint ? <p className="mt-1 text-xs leading-relaxed text-ql-ink-muted">{hint}</p> : null}
    </div>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .replace(/[^A-Za-z0-9 ]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase() || 'LV'
  );
}

export default TopBar;
