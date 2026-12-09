// Fintuity Accounting Suite — production authenticated shell.
//
// The shell owns navigation, the role-aware frame and the company context. Every screen is a lazy
// route chunk; the legacy demo workspaces are not imported here at all. Permissions are checked
// again on the server for every read and write; this layer only avoids opening an obviously
// forbidden screen.

import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { QueryClientContext, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { appQueryClient, invalidateCompanyQueries } from '../query/queryClient';
import { Keyboard } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { usePreferences } from '../preferences/AppPreferences';
import { AppPreferencesProvider } from '../preferences/AppPreferences';
import { AppSidebar } from './AppSidebar';
import { AppTopBar } from './AppTopBar';
import { AppToastStack } from './AppToastStack';
import { CommandPalette } from './CommandPalette';
import { ShortcutLegendModal } from '../components/ui/WorkstationVisuals';
import { BRAND_NAME } from '../components/brand/FintuityBrand';
import { NotFoundPage, PermissionDeniedPage, RouteErrorBoundary, RouteLoading } from './RouteStates';
import {
  canAccessSection,
  resolveNavigationPath,
  type SectionKey,
} from './navigation';
import { sanitizeSearchParamsOnCompanySwitch, sectionBoundaryKey } from './clientSwitch';

const DashboardPage = lazy(() => import('../pages/dashboard/DashboardPage'));
const PayrollPage = lazy(() => import('../pages/payroll/PayrollPage'));
const SalesPage = lazy(() => import('../pages/sales/SalesPage'));
const PurchasesPage = lazy(() => import('../pages/purchases/PurchasesPage'));
const BankingPage = lazy(() => import('../pages/banking/BankingPage'));
const TreasuryPage = lazy(() => import('../pages/treasury/TreasuryPage'));
const LedgerPage = lazy(() => import('../pages/ledger/LedgerPage'));
const InventoryPage = lazy(() => import('../pages/inventory/InventoryPage'));
const MasterDataPage = lazy(() => import('../pages/masters/MasterDataPage'));
const ReportsPage = lazy(() => import('../pages/reports/ReportsPage'));
const ClosePage = lazy(() => import('../pages/close/ClosePage'));
const AuditLogPage = lazy(() => import('../pages/audit/AuditLogPage'));
const ComplianceCalendarPage = lazy(() => import('../pages/compliance/ComplianceCalendarPage'));
const CompanySetupPage = lazy(() => import('../pages/setup/CompanySetupPage'));
const TeamAccessPage = lazy(() => import('../pages/TeamAccessPage'));
const AccountPage = lazy(() => import('../pages/AccountPage'));

const PAGES: Record<SectionKey, LazyExoticComponent<ComponentType>> = {
  HOME: DashboardPage,
  PAYROLL: PayrollPage,
  SALES: SalesPage,
  PURCHASES: PurchasesPage,
  BANKING: BankingPage,
  TREASURY: TreasuryPage,
  LEDGER: LedgerPage,
  INVENTORY: InventoryPage,
  MASTERS: MasterDataPage,
  REPORTS: ReportsPage,
  CLOSE: ClosePage,
  AUDIT: AuditLogPage,
  COMPLIANCE: ComplianceCalendarPage,
  SETUP: CompanySetupPage,
  TEAM: TeamAccessPage,
  ACCOUNT: AccountPage,
};

const RAIL_KEY = 'fintuity.v2.nav.rail';

function readRail(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(RAIL_KEY) === '1';
  } catch {
    return false;
  }
}

function ProductionShellContent() {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const { locale, publishToast } = usePreferences();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const [rail, setRail] = useState<boolean>(readRail);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const skipLinkRef = useRef<HTMLAnchorElement>(null);
  const handledCompanyParamRef = useRef<string | null>(null);
  const previousCompanyIdRef = useRef<string | null>(auth.activeCompany?.id ?? null);
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);

  useEffect(() => {
    const nextCompanyId = auth.activeCompany?.id ?? null;
    const prevCompanyId = previousCompanyIdRef.current;
    if (prevCompanyId === nextCompanyId) return;
    previousCompanyIdRef.current = nextCompanyId;
    void invalidateCompanyQueries(queryClient, prevCompanyId);
  }, [auth.activeCompany?.id, queryClient]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia('(min-width: 1024px)');
    setIsDesktop(mql.matches);
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const mobileModalActive = !isDesktop && navOpen;
    if (contentRef.current) {
      contentRef.current.inert = mobileModalActive;
    }
    if (skipLinkRef.current) {
      skipLinkRef.current.inert = mobileModalActive;
    }
  }, [isDesktop, navOpen]);

  const resolved = resolveNavigationPath(location.pathname);
  const section = resolved?.section ?? null;
  const SectionPage = section ? PAGES[section.key] : null;
  const allowed = section ? canAccessSection(section, auth) : false;

  useEffect(() => {
    setNavOpen(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const title = section ? `${L(section.labelEn, section.labelBn)} · ${BRAND_NAME}` : BRAND_NAME;
    document.title = title;
  }, [location.pathname, section, L]);

  useEffect(() => {
    const requested = searchParams.get('company');
    if (!requested) {
      handledCompanyParamRef.current = null;
      return;
    }
    if (requested === handledCompanyParamRef.current || requested === auth.activeCompany?.id) return;
    if (!auth.companies.some((company) => company.id === requested)) return;
    handledCompanyParamRef.current = requested;
    void auth.selectCompany(requested).catch((error) => {
      handledCompanyParamRef.current = null;
      publishToast({
        tone: 'error',
        title: L('Company could not be opened', 'কোম্পানি খোলা যায়নি'),
        message: error instanceof Error ? error.message : L('The requested company is not available.', 'অনুরোধকৃত কোম্পানি উপলব্ধ নয়।'),
      });
    });
  }, [auth, L, publishToast, searchParams]);

  const handleCompanySwitched = useCallback(() => {
    handledCompanyParamRef.current = null;
    setSearchParams((current) => sanitizeSearchParamsOnCompanySwitch(current), { replace: true });
  }, [setSearchParams]);

  const toggleRail = useCallback(() => {
    setRail((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(RAIL_KEY, next ? '1' : '0');
      } catch {
        // The preference simply resets on the next visit.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.tagName === 'SELECT' ||
          target!.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleRail();
      } else if (!isEditable && !event.metaKey && !event.ctrlKey && !event.altKey && event.key === '?') {
        event.preventDefault();
        setShortcutsOpen((open) => !open);
      } else if (event.key === 'Escape') {
        setNavOpen((wasOpen) => {
          if (wasOpen) {
            window.setTimeout(() => menuTriggerRef.current?.focus(), 0);
          }
          return false;
        });
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleRail]);

  const main = useMemo(() => {
    if (resolved?.redirectTo) {
      return <Navigate to={resolved.redirectTo} replace />;
    }
    if (!section || !SectionPage) {
      return <NotFoundPage pathname={location.pathname} />;
    }
    if (!allowed) {
      return <PermissionDeniedPage sectionLabel={L(section.labelEn, section.labelBn)} />;
    }
    return (
      <RouteErrorBoundary
        key={sectionBoundaryKey(section.key, auth.activeCompany?.id)}
        title={L('Something went wrong loading this view', 'এই অংশটি লোড করতে সমস্যা হয়েছে')}
        message={L(
          'Your saved entries are safe. Reload the page to continue, or reach out to support if it happens again.',
          'আপনার সংরক্ষিত এন্ট্রি নিরাপদ আছে। চালিয়ে যেতে পৃষ্ঠাটি পুনরায় লোড করুন।',
        )}
        reloadLabel={L('Reload page', 'পৃষ্ঠা পুনরায় লোড')}
      >
        <Suspense fallback={<RouteLoading label={L('Loading', 'লোড হচ্ছে')} />}>
          <SectionPage />
        </Suspense>
      </RouteErrorBoundary>
    );
  }, [SectionPage, allowed, auth.activeCompany?.id, L, location.pathname, resolved, section]);

  return (
    <div className="ql-theme ql-app min-h-screen bg-ql-paper text-ql-ink">
      <a ref={skipLinkRef} href="#main-content" className="ql-skip-link">
        {L('Skip to main content', 'মূল বিষয়বস্তুতে যান')}
      </a>
      <div className="flex min-h-screen">
        <AppSidebar
          currentPath={location.pathname}
          mobileOpen={navOpen}
          isDesktop={isDesktop}
          rail={rail}
          onClose={() => setNavOpen(false)}
          onToggleRail={toggleRail}
          onOpenPalette={() => setPaletteOpen(true)}
          onCompanySwitched={handleCompanySwitched}
          menuTriggerRef={menuTriggerRef}
        />
        {navOpen && !isDesktop ? (
          <div
            aria-hidden="true"
            onClick={() => {
              setNavOpen(false);
              window.setTimeout(() => menuTriggerRef.current?.focus(), 0);
            }}
            className="fixed inset-0 z-[45] bg-ql-ink/40 lg:hidden"
          />
        ) : null}
        <div
          ref={contentRef}
          aria-hidden={!isDesktop && navOpen ? true : undefined}
          className="flex min-w-0 flex-1 flex-col"
        >
          <AppTopBar
            currentPath={location.pathname}
            navOpen={navOpen}
            onOpenMenu={() => setNavOpen(true)}
            onOpenPalette={() => setPaletteOpen(true)}
            menuTriggerRef={menuTriggerRef}
          />
          <main id="main-content" className="ql-fluid-enter mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
            {main}
          </main>
          <footer className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 border-t border-ql-border/80 px-4 py-4 text-[12px] text-ql-ink-muted sm:px-6 lg:px-8">
            <span className="flex items-center gap-2">
              <span className="ql-terra-live-dot" aria-hidden="true" />
              {L(
                'Fintuity Accounting Suite · Bangladesh VAT, Tax & IFRS',
                'ফিনটুইটি অ্যাকাউন্টিং স্যুট · বাংলাদেশ ভ্যাট, কর ও আইএফআরএস',
              )}
            </span>
            <span className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1 text-[12px] font-semibold text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
                aria-label={L('Keyboard shortcuts', 'কীবোর্ড শর্টকাট')}
                data-testid="open-shortcut-legend"
              >
                <Keyboard size={13} aria-hidden="true" />
                <span>{L('Shortcuts', 'শর্টকাট')}</span>
                <kbd className="ql-kbd">?</kbd>
              </button>
            </span>
          </footer>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutLegendModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} locale={locale} />
      <AppToastStack />
    </div>
  );
}

export default function ProductionShell() {
  const existingQueryClient = useContext(QueryClientContext);
  const shell = (
    <AppPreferencesProvider>
      <ProductionShellContent />
    </AppPreferencesProvider>
  );
  if (existingQueryClient) {
    return shell;
  }
  return <QueryClientProvider client={appQueryClient}>{shell}</QueryClientProvider>;
}
