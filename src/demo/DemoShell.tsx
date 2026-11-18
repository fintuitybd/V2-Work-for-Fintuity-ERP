// Fintuity Accounting Suite — application shell.
//
// A calm operating-system frame around twelve financial workspaces: a persistent (and collapsible)
// navigation rail, a single floating control bar, the onboarding/access modal, the command palette
// and a restrained toast stack. All financial logic remains behind `VaultContext`; this file only
// routes between screens and decides which screens own their masthead.

import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Hash,
  Info,
  Scale,
  ShieldCheck,
  TriangleAlert,
  X,
} from 'lucide-react';

import { localized, monthYearLabel } from '../core/i18n';
import { formatDate } from '../core/money';
import { useVault, VaultProvider } from '../context/VaultContext';
import { AppPreferencesProvider } from '../preferences/AppPreferences';
import { AppToastStack } from '../shell/AppToastStack';
import type { AppSettings, ToastMessage } from '../core/types';
import { CommandPalette } from '../components/layout/CommandPalette';
import { Sidebar } from '../components/layout/Sidebar';
import { TopBar } from '../components/layout/TopBar';
import { WorkspaceNavProvider } from '../components/layout/WorkspaceNav';
import { MasterDataModal } from '../components/modals/MasterDataModal';
import { useAuth } from '../auth/AuthContext';
import {
  WORKSPACE_BY_KEY,
  WORKSPACE_GROUPS,
  WORKSPACES,
  workspaceForShortcut,
  type WorkspaceKey,
} from '../workspaces/registry';
import { WORKSPACE_VIEWS } from '../workspaces/views';

const AccountPage = lazy(() => import('../pages/AccountPage'));
const TeamAccessPage = lazy(() => import('../pages/TeamAccessPage'));
const CompanySetupPage = lazy(() => import('../pages/setup/CompanySetupPage'));
const LedgerPage = lazy(() => import('../pages/ledger/LedgerPage'));
const ReportsPage = lazy(() => import('../pages/reports/ReportsPage'));
const MasterDataPage = lazy(() => import('../pages/masters/MasterDataPage'));
const InventoryPage = lazy(() => import('../pages/inventory/InventoryPage'));
const SalesPage = lazy(() => import('../pages/sales/SalesPage'));
const PurchasesPage = lazy(() => import('../pages/purchases/PurchasesPage'));
const TreasuryPage = lazy(() => import('../pages/treasury/TreasuryPage'));
const BankingPage = lazy(() => import('../pages/banking/BankingPage'));
const ClosePage = lazy(() => import('../pages/close/ClosePage'));
const AuditLogPage = lazy(() => import('../pages/audit/AuditLogPage'));

/** These screens render their own kiosk masthead — the shell must not add a second one. */
const OWNS_MASTHEAD = new Set<WorkspaceKey>(['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W12']);

const BOOK_OPTIONS: Array<{ value: AppSettings['bookFilter']; en: string; bn: string }> = [
  { value: 'STATUTORY_BD', en: 'Statutory BD', bn: 'বিডি সংবিধিবদ্ধ' },
  { value: 'ALL_IFRS_BOOKS', en: 'All IFRS books', bn: 'সব আইএফআরএস বই' },
  { value: 'TAX_COMPUTATION', en: 'Tax computation', bn: 'কর হিসাব' },
];

const RAIL_KEY = 'fintuity.v2.nav.rail';

function readRail(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(RAIL_KEY) === '1';
  } catch {
    return false;
  }
}

export function DemoShell({ initialView = 'W01' }: { initialView?: WorkspaceKey } = {}) {
  // The isolated demo keeps its own vault presentation, but the server-backed pages reachable by
  // URL from the demo still need the lightweight preferences context and toast container.
  return (
    <AppPreferencesProvider applyDocument={false}>
      <VaultProvider demoMode={true}>
        <DemoShellContent initialView={initialView} />
      </VaultProvider>
      <AppToastStack />
    </AppPreferencesProvider>
  );
}

function DemoShellContent({ initialView = 'W01' }: { initialView?: WorkspaceKey } = {}) {
  const vault = useVault();
  const auth = useAuth();
  const location = useLocation();
  const appNavigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialFromUrl = useMemo<WorkspaceKey>(() => {
    const candidate = searchParams.get('view');
    return candidate && WORKSPACE_BY_KEY[candidate as WorkspaceKey] ? (candidate as WorkspaceKey) : initialView;
  }, [initialView, searchParams]);
  const [view, setView] = useState<WorkspaceKey>(initialFromUrl);
  const [navOpen, setNavOpen] = useState(false);
  const [rail, setRail] = useState<boolean>(readRail);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mastersOpen, setMastersOpen] = useState(false);
  const route:
    | 'WORKSPACE'
    | 'TEAM'
    | 'ACCOUNT'
    | 'SETUP'
    | 'LEDGER'
    | 'REPORTS'
    | 'MASTERS'
    | 'INVENTORY'
    | 'SALES'
    | 'PURCHASES'
    | 'TREASURY'
    | 'BANKING'
    | 'CLOSE'
    | 'AUDIT' = location.pathname.startsWith('/app/team')
    ? 'TEAM'
    : location.pathname.startsWith('/app/account')
      ? 'ACCOUNT'
      : location.pathname.startsWith('/app/setup')
        ? 'SETUP'
        : location.pathname.startsWith('/app/ledger')
          ? 'LEDGER'
          : location.pathname.startsWith('/app/reports')
            ? 'REPORTS'
            : location.pathname.startsWith('/app/masters')
            ? 'MASTERS'
            : location.pathname.startsWith('/app/inventory')
              ? 'INVENTORY'
              : location.pathname.startsWith('/app/sales')
                ? 'SALES'
                : location.pathname.startsWith('/app/purchases')
                  ? 'PURCHASES'
                  : location.pathname.startsWith('/app/treasury')
                    ? 'TREASURY'
                    : location.pathname.startsWith('/app/banking')
                      ? 'BANKING'
                      : location.pathname.startsWith('/app/close')
                        ? 'CLOSE'
                        : location.pathname.startsWith('/app/audit')
                          ? 'AUDIT'
                          : 'WORKSPACE';

  const L = useCallback((en: string, bn: string) => localized(vault.locale, en, bn), [vault.locale]);
  const current = WORKSPACE_BY_KEY[view] ?? WORKSPACES[0];
  const group = WORKSPACE_GROUPS.find((entry) => entry.key === current.group);
  const ActiveWorkspace = WORKSPACE_VIEWS[view] ?? WORKSPACE_VIEWS.W01;
  const bookLabel = BOOK_OPTIONS.find((option) => option.value === vault.bookFilter) ?? BOOK_OPTIONS[1];
  const WorkspaceIcon = current.icon;
  const hasOwnMasthead = OWNS_MASTHEAD.has(view);

  useEffect(() => {
    setNavOpen(false);
    // Every workspace opens at its own masthead rather than inheriting the previous scroll depth.
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
  }, [view]);

  // Deep links and back/forward navigation update the active workspace without losing the
  // selected company or demo persona in the query string.
  useEffect(() => {
    const candidate = searchParams.get('view');
    if (candidate && WORKSPACE_BY_KEY[candidate as WorkspaceKey] && candidate !== view) {
      setView(candidate as WorkspaceKey);
    }
  }, [searchParams, view]);

  // A company id in the URL is a request, not an authority: the server re-checks membership before
  // changing the session's active company.
  useEffect(() => {
    if (auth.demoMode) return;
    const requested = searchParams.get('company');
    if (!requested) return;
    const accessible = auth.companies.some((company) => company.id === requested);
    if (accessible && requested !== auth.activeCompany?.id) {
      void auth.selectCompany(requested).catch(() => {
        // The switcher and API surface the actionable error; keep the URL intact for retry.
      });
    }
  }, [auth, searchParams]);

  useEffect(() => {
    if (!auth.demoMode) return;
    const requested = searchParams.get('persona');
    if (requested !== 'APEX' && requested !== 'CLOUDNINE' && requested !== 'RAFIQ') return;
    if (requested !== vault.activePersona) vault.setPersona(requested);
  }, [auth.demoMode, searchParams, vault]);

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        setRail((value) => {
          const next = !value;
          try {
            window.localStorage.setItem(RAIL_KEY, next ? '1' : '0');
          } catch {
            // The choice simply resets next visit.
          }
          return next;
        });
        return;
      }
      const shortcut = workspaceForShortcut(event);
      if (shortcut) {
        event.preventDefault();
        setView(shortcut);
        return;
      }
      if (event.key === 'Escape') {
        setNavOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const toggleRail = useCallback(() => {
    setRail((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(RAIL_KEY, next ? '1' : '0');
      } catch {
        // The choice simply resets next visit.
      }
      return next;
    });
  }, []);

  const navigate = useCallback(
    (key: WorkspaceKey) => {
      setView(key);
      setNavOpen(false);
      const next = new URLSearchParams(searchParams);
      next.set('view', key);
      appNavigate({ pathname: '/app', search: next.toString() });
    },
    [appNavigate, searchParams],
  );
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openCreate = useCallback(() => navigate('W02'), [navigate]);
  const navValue = useMemo(() => ({ navigate, openPalette, openCreate }), [navigate, openPalette, openCreate]);

  const motionDuration = vault.motionTier === 'OFF' ? 0 : vault.motionTier === 'LITE' ? 0.16 : 0.28;

  return (
    <WorkspaceNavProvider value={navValue}>
      <div className="min-h-screen bg-ql-paper text-ql-ink">
        <div className="flex min-h-screen">
          <Sidebar
            active={view}
            mobileOpen={navOpen}
            rail={rail}
            onToggleRail={toggleRail}
            onClose={() => setNavOpen(false)}
            onOpenPalette={openPalette}
            onNavigate={navigate}
          />

          {navOpen && (
            <button
              type="button"
              aria-label={L('Close navigation overlay', 'নেভিগেশন ওভারলে বন্ধ করুন')}
              onClick={() => setNavOpen(false)}
              className="fixed inset-0 z-[45] bg-ql-ink/50 lg:hidden"
            />
          )}

          <div className="min-w-0 flex-1">
            <TopBar
              rail={rail}
              onToggleRail={toggleRail}
              onOpenMenu={() => setNavOpen(true)}
              onOpenPalette={openPalette}
              onOpenMasters={() => setMastersOpen(true)}
            />

            <main className="mx-auto w-full max-w-[1600px] px-3 pb-16 pt-3 sm:px-4 lg:px-6">
              {auth.demoMode ? <DemoBanner /> : null}

              <Suspense
                fallback={
                  <div
                    role="status"
                    className="flex min-h-[240px] items-center justify-center rounded-ql border border-ql-border bg-ql-surface p-6 text-sm text-ql-ink-muted"
                  >
                    <span className="ql-spinner mr-2.5" aria-hidden="true" />
                    {L('Loading workspace…', 'ওয়ার্কস্পেস লোড হচ্ছে…')}
                  </div>
                }
              >
                {route === 'TEAM' ? (
                  <TeamAccessPage />
                ) : route === 'ACCOUNT' ? (
                  <AccountPage />
                ) : route === 'SETUP' ? (
                  <CompanySetupPage />
                ) : route === 'LEDGER' ? (
                  <LedgerPage />
                ) : route === 'REPORTS' ? (
                  <ReportsPage />
                ) : route === 'MASTERS' ? (
                  <MasterDataPage />
                ) : route === 'INVENTORY' ? (
                  <InventoryPage />
                ) : route === 'SALES' ? (
                  <SalesPage />
                ) : route === 'PURCHASES' ? (
                  <PurchasesPage />
                ) : route === 'TREASURY' ? (
                  <TreasuryPage />
                ) : route === 'BANKING' ? (
                  <BankingPage />
                ) : route === 'CLOSE' ? (
                  <ClosePage />
                ) : route === 'AUDIT' ? (
                  <AuditLogPage />
                ) : auth.demoMode ? (
                  <>
                    {vault.mode === 'GUIDED' && (
                      <GuidedBanner
                        textEn={current.guide_en}
                        textBn={current.guide_bn}
                        labelEn={current.label_en}
                        labelBn={current.label_bn}
                        onSwitchPro={() => vault.setMode('PRO')}
                      />
                    )}

                    {!hasOwnMasthead && (
                      <header className="mb-5 flex flex-col gap-3 rounded-ql border border-ql-border bg-ql-surface p-5 shadow-ql-card xl:flex-row xl:items-end xl:justify-between">
                        <div className="flex min-w-0 items-start gap-4">
                          <span className="mt-0.5 hidden h-12 w-12 shrink-0 place-items-center rounded-ql-control bg-ql-brand-soft text-ql-brand sm:grid">
                            <WorkspaceIcon size={20} strokeWidth={2} />
                          </span>
                          <div className="min-w-0">
                            <p className="ql-terra-eyebrow mb-1">
                              <span className="ql-terra-diamond" aria-hidden="true" />
                              <span>{L(group?.label_en ?? '', group?.label_bn ?? '')}</span>
                              <span className="ql-terra-divider" aria-hidden="true" />
                              <span className="font-semibold text-ql-brand dark:text-ql-accent">{current.code}</span>
                            </p>
                            <h1 className="font-display text-[25px] font-semibold leading-[1.15] tracking-[-0.025em] text-ql-ink text-balance sm:text-[28px]">
                              {L(current.label_en, current.label_bn)}
                            </h1>
                            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-medium text-ql-ink-muted">
                              <span>{L(current.hint_en, current.hint_bn)}</span>
                              <span className="mx-1 text-ql-border-strong">·</span>
                              <span>{monthYearLabel(vault.statements.period.start, vault.locale)}</span>
                              <span className="mx-1 text-ql-border-strong">·</span>
                              <span>{L(bookLabel.en, bookLabel.bn)}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`ql-badge ${
                              vault.statements.balance_sheet.balanced ? 'ql-badge-success' : 'ql-badge-danger'
                            }`}
                          >
                            <Scale size={12} />
                            {vault.statements.balance_sheet.balanced
                              ? L('Balanced to 0 poisha', '০ পয়সায় সুষম')
                              : L('Out of balance', 'অসুষম')}
                          </span>
                          <span className="ql-badge ql-badge-neutral">
                            <Hash size={12} />
                            <span className="font-money">
                              {vault.auditChain.checkedCount} {L('journals sealed', 'জার্নাল সিল')}
                            </span>
                          </span>
                          <span className="ql-badge ql-badge-warn">
                            <ShieldCheck size={12} />
                            {vault.tenant.fiscal_year_label}
                          </span>
                          <span className="ql-badge ql-badge-neutral">
                            <span className="font-money tabular-nums">{formatDate('2026-11-02', vault.locale)}</span>
                          </span>
                        </div>
                      </header>
                    )}

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={view}
                        initial={{ opacity: 0, y: vault.motionTier === 'OFF' ? 0 : 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: vault.motionTier === 'OFF' ? 0 : -6 }}
                        transition={{ duration: motionDuration, ease: [0.16, 1, 0.3, 1] }}
                      >
                        <ActiveWorkspace />
                      </motion.div>
                    </AnimatePresence>
                  </>
                ) : view === 'W06' ? (
                  <BankingPage />
                ) : (
                  <ActiveWorkspace />
                )}
              </Suspense>

              <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-ql-border pt-4 text-xs text-ql-ink-muted">
                <span className="flex items-center gap-2">
                  <span className="ql-terra-live-dot" aria-hidden="true" />
                  <ShieldCheck size={13} className={auth.demoMode && !vault.auditChain.valid ? 'text-ql-danger' : 'text-ql-success'} />
                  {auth.demoMode
                    ? L(
                        'Synthetic demo · deterministic ledger · SHA-256 audit chain',
                        'কৃত্রিম ডেমো · নির্ধারিত লেজার · SHA-256 অডিট চেইন',
                      )
                    : L(
                        'Server-backed identity · HTTP-only sessions · CSRF-protected mutations',
                        'সার্ভার-ভিত্তিক পরিচয় · এইচটিটিপি-অনলি সেশন · সিএসআরএফ-সুরক্ষিত পরিবর্তন',
                      )}
                </span>
                <span className="font-money text-xs tabular-nums text-ql-ink-subtle">
                  {auth.demoMode
                    ? L('Demo · synthetic data only', 'ডেমো · শুধু কৃত্রিম ডেটা')
                    : L('Close, approvals & audit log', 'সমাপনী, অনুমোদন ও অডিট লগ')}
                </span>
              </footer>
            </main>
          </div>
        </div>

        <ToastStack />
        {auth.demoMode ? <MasterDataModal open={mastersOpen} onClose={() => setMastersOpen(false)} /> : null}
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={navigate} />
      </div>
    </WorkspaceNavProvider>
  );
}

function DemoBanner() {
  const vault = useVault();
  const L = (en: string, bn: string): string => localized(vault.locale, en, bn);
  return (
    <div
      role="status"
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-ql border border-ql-border bg-ql-sand px-4 py-3 text-[13px] text-ql-ink shadow-ql-card"
    >
      <span className="ql-badge border border-ql-border-strong/50 bg-ql-surface text-ql-sand-ink text-xs">
        {L('Demo environment', 'ডেমো পরিবেশ')}
      </span>
      <span className="font-medium">
        {L(
          'Synthetic data only. Sign-in and permissions are simulated; never enter real books here.',
          'শুধুমাত্র কৃত্রিম ডেটা। সাইন ইন ও অনুমতি অনুকরণ করা হয়েছে; এখানে কখনও বাস্তব হিসাব লিখবেন না।',
        )}
      </span>
    </div>
  );
}

function GuidedBanner({
  textEn,
  textBn,
  labelEn,
  labelBn,
  onSwitchPro,
}: {
  textEn: string;
  textBn: string;
  labelEn: string;
  labelBn: string;
  onSwitchPro: () => void;
}) {
  const vault = useVault();
  const L = (en: string, bn: string): string => localized(vault.locale, en, bn);
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: vault.motionTier === 'OFF' ? 0 : 0.32, ease: [0.16, 1, 0.3, 1] }}
      className="mb-4 rounded-ql border border-ql-border bg-ql-surface shadow-ql-card"
    >
      <div className="flex flex-wrap items-start gap-3.5 px-5 py-3.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-ql-control bg-ql-accent-soft text-ql-accent">
          <Info size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ql-ink-muted">
            <span>{L('Guided view · plain language', 'নির্দেশিত মোড · সহজ ভাষা')}</span>
            <span className="ql-badge ql-badge-brand text-xs">
              {L(labelEn, labelBn)}
            </span>
          </p>
          <p className="mt-1 max-w-4xl text-[13px] font-medium leading-relaxed text-ql-ink">{L(textEn, textBn)}</p>
        </div>
        <button
          type="button"
          onClick={onSwitchPro}
          className="ql-btn ql-btn-secondary shrink-0 text-xs"
        >
          {L('Try Pro mode', 'প্রো মোড দেখুন')}
          <ArrowRight size={13} />
        </button>
      </div>
    </motion.div>
  );
}

const TOAST_TONE: Record<
  ToastMessage['tone'],
  { icon: typeof CheckCircle2; ring: string; iconColor: string; title: string }
> = {
  success: {
    icon: CheckCircle2,
    ring: 'border-ql-border',
    iconColor: 'text-ql-success',
    title: 'text-ql-ink',
  },
  warning: {
    icon: TriangleAlert,
    ring: 'border-ql-border',
    iconColor: 'text-ql-warning',
    title: 'text-ql-ink',
  },
  error: {
    icon: CircleAlert,
    ring: 'border-ql-border',
    iconColor: 'text-ql-danger',
    title: 'text-ql-ink',
  },
  info: {
    icon: Info,
    ring: 'border-ql-border',
    iconColor: 'text-ql-info',
    title: 'text-ql-ink',
  },
};

function ToastStack() {
  const { toasts, dismissToast, locale } = useVault();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(92vw,380px)] flex-col gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const tone = TOAST_TONE[toast.tone] ?? TOAST_TONE.info;
          const Icon = tone.icon;
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 14, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 30, scale: 0.97 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-ql border bg-ql-surface px-3.5 py-3 shadow-ql-popover ${tone.ring}`}
              role="status"
            >
              <Icon size={16} className={`mt-0.5 shrink-0 ${tone.iconColor}`} />
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] font-semibold leading-snug ${tone.title}`}>{toast.title}</p>
                {toast.message && (
                  <p className="mt-0.5 text-xs leading-relaxed text-ql-ink-muted">{toast.message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 rounded-ql-control p-1 text-ql-ink-subtle transition hover:text-ql-ink"
                aria-label={localized(locale, 'Dismiss notification', 'বিজ্ঞপ্তি বন্ধ করুন')}
              >
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export default DemoShell;
