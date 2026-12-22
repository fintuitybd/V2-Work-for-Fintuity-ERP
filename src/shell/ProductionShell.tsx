// Fintuity Accounting Suite — Precision OS V3 authenticated shell.
//
// The shell owns navigation, the role-aware frame, nested routing, and the company context.
// Every screen is a lazy route chunk; the legacy demo workspaces are not imported here at all.
// Permissions are checked again on the server for every read and write; this layer only avoids
// opening an obviously forbidden screen.

import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import { QueryClientContext, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useParams,
  useLocation,
  useResolvedPath,
  useSearchParams,
} from 'react-router-dom';
import { Keyboard } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { BRAND_NAME } from '../components/brand/FintuityBrand';
import { AppPreferencesProvider, usePreferences } from '../preferences/AppPreferences';
import { appQueryClient, invalidateCompanyQueries } from '../query/queryClient';
import { AppSidebar } from './AppSidebar';
import { AppToastStack } from './AppToastStack';
import { AppTopBar } from './AppTopBar';
import { sectionBoundaryKey, sanitizeSearchParamsOnCompanySwitch } from './clientSwitch';
import {
  SECTION_BY_KEY,
  canAccessSection,
  resolveLegacyQueryRedirect,
  resolveNavigationPath,
  type SectionKey,
} from './navigation';
import { NotFoundPage, PermissionDeniedPage, RouteErrorBoundary, RouteLoading } from './RouteStates';

const CommandPalette = lazy(() => import('./CommandPalette'));
const ShortcutLegendModal = lazy(() =>
  import('../components/ui/WorkstationVisuals').then((m) => ({ default: m.ShortcutLegendModal })),
);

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

function SectionRoute({ sectionKey }: { sectionKey: SectionKey }) {
  const auth = useAuth();
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => (locale === 'bn-BD' ? bn : en), [locale]);
  const section = SECTION_BY_KEY[sectionKey];
  const SectionPage = PAGES[sectionKey];
  const { bankAccountId, lineId, periodId, runId } = useParams();
  const bankTarget = bankAccountId && lineId ? { bankAccountId, lineId } : undefined;
  const closeTarget = periodId && runId ? { periodId, runId } : undefined;

  if (!canAccessSection(section, auth)) {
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
        {sectionKey === 'BANKING' && bankTarget ? (
          <BankingPage key={bankTarget.lineId} initialTarget={bankTarget} />
        ) : sectionKey === 'CLOSE' && closeTarget ? (
          <ClosePage key={closeTarget.runId} initialTarget={closeTarget} />
        ) : (
          <SectionPage />
        )}
      </Suspense>
    </RouteErrorBoundary>
  );
}

function NotFoundRoute() {
  const location = useLocation();
  return <NotFoundPage pathname={location.pathname} />;
}

function ShellLayout() {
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

  const legacyRedirect = resolveLegacyQueryRedirect(location.pathname, location.search);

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
            onOpenShortcuts={() => setShortcutsOpen(true)}
            menuTriggerRef={menuTriggerRef}
          />
          <main
            id="main-content"
            className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6"
          >
            {legacyRedirect ? <Navigate to={legacyRedirect} replace /> : <Outlet />}
          </main>
          <footer className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-2 border-t border-ql-border px-4 py-3 text-[12px] text-ql-ink-muted sm:px-6 lg:px-8">
            <span>
              {L(
                'Fintuity Precision OS · Bangladesh VAT, Tax & IFRS',
                'ফিনটুইটি প্রিসিশন ওএস · বাংলাদেশ ভ্যাট, কর ও আইএফআরএস',
              )}
            </span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface px-2.5 py-1 text-[12px] font-medium text-ql-ink-muted transition-colors hover:border-ql-border-strong hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              aria-label={L('Keyboard shortcuts', 'কীবোর্ড শর্টকাট')}
              data-testid="open-shortcut-legend"
            >
              <Keyboard size={13} aria-hidden="true" />
              <span>{L('Shortcuts', 'শর্টকাট')}</span>
              <kbd className="ql-kbd">?</kbd>
            </button>
          </footer>
        </div>
      </div>

      {paletteOpen ? (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      ) : null}

      {shortcutsOpen ? (
        <Suspense fallback={null}>
          <ShortcutLegendModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} locale={locale} />
        </Suspense>
      ) : null}

      <AppToastStack />
    </div>
  );
}

const NESTED_SECTION_ROUTES = (
  <>
    <Route index element={<SectionRoute sectionKey="HOME" />} />
    <Route path="home" element={<Navigate to="/app" replace />} />

    {/* Sales */}
    <Route path="sales" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/new" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/invoices" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/invoices/new" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/invoices/:id/edit" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/invoices/:id" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/orders" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/orders/new" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/orders/:id/edit" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/orders/:id" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/quotes" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/quotes/new" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/quotes/:id/edit" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/quotes/:id" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/credit-notes" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/credit-notes/new" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/credit-notes/:id" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/receipts" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/receipts/:id" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/customers" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/ageing" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/credit-notes/:id/edit" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/vat-register" element={<SectionRoute sectionKey="SALES" />} />
    <Route path="sales/tax-policy" element={<SectionRoute sectionKey="SALES" />} />

    {/* Purchases */}
    <Route path="purchases" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/new" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/expense/new" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/inbox" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/bills" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/bills/:id" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/orders" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/grn" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/payments" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/payments/:id" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/vendors" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/approvals" element={<SectionRoute sectionKey="PURCHASES" />} />
    <Route path="purchases/approvals/:approvalRequestId" element={<SectionRoute sectionKey="PURCHASES" />} />

    {/* Banking & Treasury */}
    <Route path="banking" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/accounts" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/reconcile" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/reconcile/:bankAccountId/:lineId" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/transfers" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/cheques" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/petty-cash" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/forecast" element={<SectionRoute sectionKey="BANKING" />} />
    <Route path="banking/treasury" element={<SectionRoute sectionKey="TREASURY" />} />
    <Route path="treasury" element={<SectionRoute sectionKey="TREASURY" />} />

    {/* Accounting */}
    <Route path="accounting" element={<Navigate to="/app/accounting/journals" replace />} />
    <Route path="accounting/journals" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="accounting/journals/:id" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="accounting/coa" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="accounting/trial-balance" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="accounting/fixed-assets" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="accounting/inventory" element={<SectionRoute sectionKey="INVENTORY" />} />
    <Route path="accounting/masters" element={<SectionRoute sectionKey="MASTERS" />} />
    <Route path="accounting/close" element={<SectionRoute sectionKey="CLOSE" />} />
    <Route path="accounting/close/:periodId/:runId" element={<SectionRoute sectionKey="CLOSE" />} />
    <Route path="accounting/audit" element={<SectionRoute sectionKey="AUDIT" />} />
    <Route path="ledger" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="ledger/new" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="ledger/trial-balance" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="ledger/periods" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="ledger/journals/:id" element={<SectionRoute sectionKey="LEDGER" />} />
    <Route path="inventory" element={<SectionRoute sectionKey="INVENTORY" />} />
    <Route path="masters" element={<SectionRoute sectionKey="MASTERS" />} />
    <Route path="close" element={<SectionRoute sectionKey="CLOSE" />} />
    <Route path="audit" element={<SectionRoute sectionKey="AUDIT" />} />

    {/* People & Reports */}
    <Route path="payroll" element={<SectionRoute sectionKey="PAYROLL" />} />
    <Route path="payroll/new" element={<SectionRoute sectionKey="PAYROLL" />} />
    <Route path="payroll/runs" element={<SectionRoute sectionKey="PAYROLL" />} />
    <Route path="payroll/runs/:id" element={<SectionRoute sectionKey="PAYROLL" />} />
    <Route path="payroll/employees" element={<SectionRoute sectionKey="PAYROLL" />} />
    <Route path="reports" element={<SectionRoute sectionKey="REPORTS" />} />
    <Route path="reports/vat-return" element={<SectionRoute sectionKey="REPORTS" />} />
    <Route path="reports/trial-balance" element={<SectionRoute sectionKey="REPORTS" />} />
    <Route path="reports/ar-ageing" element={<SectionRoute sectionKey="REPORTS" />} />
    <Route path="reports/ap-ageing" element={<SectionRoute sectionKey="REPORTS" />} />
    <Route path="compliance" element={<SectionRoute sectionKey="COMPLIANCE" />} />

    {/* Settings */}
    <Route path="settings" element={<Navigate to="/app/settings/company" replace />} />
    <Route path="settings/company" element={<SectionRoute sectionKey="SETUP" />} />
    <Route path="settings/tax" element={<SectionRoute sectionKey="SETUP" />} />
    <Route path="settings/team" element={<SectionRoute sectionKey="TEAM" />} />
    <Route path="settings/security" element={<SectionRoute sectionKey="ACCOUNT" />} />
    <Route path="settings/integrations" element={<SectionRoute sectionKey="SETUP" />} />
    <Route path="settings/account" element={<SectionRoute sectionKey="ACCOUNT" />} />
    <Route path="setup" element={<SectionRoute sectionKey="SETUP" />} />
    <Route path="team" element={<SectionRoute sectionKey="TEAM" />} />
    <Route path="account" element={<SectionRoute sectionKey="ACCOUNT" />} />

    <Route path="*" element={<NotFoundRoute />} />
  </>
);

function ProductionShellRoutes() {
  const basePath = useResolvedPath('.').pathname;
  const mountedUnderAppPrefix = basePath === '/app' || basePath.startsWith('/app/');

  if (mountedUnderAppPrefix) {
    return (
      <Routes>
        <Route element={<ShellLayout />}>{NESTED_SECTION_ROUTES}</Route>
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/app" element={<ShellLayout />}>
        {NESTED_SECTION_ROUTES}
      </Route>
      <Route path="*" element={<ShellLayout />}>
        <Route path="*" element={<NotFoundRoute />} />
      </Route>
    </Routes>
  );
}

export default function ProductionShell() {
  const existingQueryClient = useContext(QueryClientContext);
  const shell = (
    <AppPreferencesProvider>
      <ProductionShellRoutes />
    </AppPreferencesProvider>
  );
  if (existingQueryClient) {
    return shell;
  }
  return <QueryClientProvider client={appQueryClient}>{shell}</QueryClientProvider>;
}
