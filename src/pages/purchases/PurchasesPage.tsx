import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { Notice } from '../setup/setupUi';
import { GrnView } from './GrnView';
import { PaymentsView } from './PaymentsView';
import { PurchaseOrdersView } from './PurchaseOrdersView';
import { PurchaseWorkspaceContext, refsOptions, usePurchaseWorkspace } from './purchaseWorkspace';
import { PurchaseQueryError } from './purchasesUi';
import { SpendInboxView } from './SpendInboxView';
import { VendorsView } from './VendorsView';

export { GrnCreateBillAction } from './GrnView';
export { buildGrnLinesFromPo } from './purchaseOrderMatching';

const BillsView = lazy(() => import('./BillsView').then(({ BillsView }) => ({ default: BillsView })));
const BillComposer = lazy(() => import('./BillsView').then(({ BillComposer }) => ({ default: BillComposer })));
const AgeingAndStatementPanel = lazy(() => import('./PayablesPanel').then(({ AgeingAndStatementPanel }) => ({ default: AgeingAndStatementPanel })));
const WithholdingPanel = lazy(() => import('./PayablesPanel').then(({ WithholdingPanel }) => ({ default: WithholdingPanel })));
const TaxPolicyPanel = lazy(() => import('./TaxPolicyPanel').then(({ TaxPolicyPanel }) => ({ default: TaxPolicyPanel })));

function SupplementalView({ mode }: { mode: 'ageing' | 'withholding' | 'tax-policy' }) {
  const { companyId, refs, canViewReports, canManageSettings } = usePurchaseWorkspace();
  if (mode === 'tax-policy' && canManageSettings) return <TaxPolicyPanel companyId={companyId} refs={refs} canManage />;
  if (mode === 'ageing' && canViewReports) return <AgeingAndStatementPanel companyId={companyId} refs={refs} />;
  if (mode === 'withholding' && canViewReports) return <WithholdingPanel companyId={companyId} />;
  return <Navigate to="/app/purchases/bills" replace />;
}

function PurchaseRoutes() {
  const location = useLocation();
  const { L, canViewReports, canManageSettings, canCreateDraft } = usePurchaseWorkspace();
  const tabs = [
    ['inbox', L('Bill inbox', 'বিল ইনবক্স'), true],
    ['bills', L('Bills', 'বিল'), true],
    ['orders', L('Purchase orders', 'ক্রয় আদেশ'), true],
    ['grn', L('Goods received', 'পণ্য গ্রহণ'), true],
    ['payments', L('Payments', 'পরিশোধ'), true],
    ['vendors', L('Vendors', 'সরবরাহকারী'), true],
    ['approvals', L('Approvals', 'অনুমোদন'), canViewReports],
    ['ageing', L('Ageing & statements', 'প্রদেয় বয়স ও বিবরণী'), canViewReports],
    ['withholding', L('Withholding', 'উৎসে কর দায়'), canViewReports],
    ['tax-policy', L('Tax policy', 'ক্রয় কর নীতি'), canManageSettings],
  ] as const;
  const title = L('Purchases & payables', 'ক্রয় ও প্রদেয়');
  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-ql-ink">{title}</h1>
          {canCreateDraft && <Link className="ql-btn ql-btn-primary" to="/app/purchases/new">{L('New bill', 'নতুন বিল')}</Link>}
        </div>
        <nav aria-label={title} className="flex flex-wrap gap-1 border-b border-ql-border">
          {tabs.filter(([, , visible]) => visible).map(([path, label]) => (
            <NavLink key={path} to={'/app/purchases/' + path} className="border-b-2 border-transparent px-2.5 py-2 text-[13px] font-medium text-ql-ink-muted hover:text-ql-ink aria-[current=page]:border-ql-accent aria-[current=page]:text-ql-ink">
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <Suspense fallback={<div className="ql-skeleton h-28 rounded-ql-card" aria-busy="true" />}>
        <Routes location={location}>
          <Route index element={<Navigate to={'/app/purchases/bills' + location.search} replace />} />
          <Route path="inbox" element={<SpendInboxView />} />
          <Route path="bills" element={<BillsView />} />
          <Route path="bills/:id" element={<BillsView />} />
          <Route path="bills/:id/edit" element={<BillComposer />} />
          <Route path="new" element={<BillComposer />} />
          <Route path="expense/new" element={<BillComposer type="EXPENSE_VOUCHER" />} />
          <Route path="orders" element={<PurchaseOrdersView />} />
          <Route path="grn" element={<GrnView />} />
          <Route path="payments" element={<PaymentsView />} />
          <Route path="payments/advances" element={<PaymentsView advances />} />
          <Route path="payments/:id" element={<PaymentsView />} />
          <Route path="approvals" element={<PaymentsView approvals />} />
          <Route path="approvals/:approvalRequestId" element={<PaymentsView approvals />} />
          <Route path="vendors" element={<VendorsView />} />
          <Route path="ageing" element={<SupplementalView mode="ageing" />} />
          <Route path="withholding" element={<SupplementalView mode="withholding" />} />
          <Route path="tax-policy" element={<SupplementalView mode="tax-policy" />} />
          <Route path="*" element={<Navigate to="/app/purchases/bills" replace />} />
        </Routes>
      </Suspense>
    </div>
  );
}
export default function PurchasesPage() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const companyId = auth.activeCompany?.id ?? '';
  const refs = useQuery(refsOptions(companyId));
  if (!companyId) return <Notice message={L('Choose a company to work with purchases.', 'ক্রয়ের কাজ করতে একটি কোম্পানি নির্বাচন করুন।')} />;
  if (!refs.data && refs.isError) return <PurchaseQueryError error={refs.error} locale={locale} retry={() => void refs.refetch()} />;
  if (!refs.data) return <section aria-label={L('Loading purchases', 'ক্রয় তথ্য লোড হচ্ছে')} aria-busy="true" className="space-y-3">
    <div className="ql-skeleton h-12 rounded-ql-card" />
    <div className="ql-skeleton h-32 rounded-ql-card" />
    <div className="ql-skeleton h-32 rounded-ql-card" />
  </section>;

  return (
    <PurchaseWorkspaceContext.Provider key={companyId} value={{
      companyId, locale, L, refs: refs.data,
      canPost: auth.hasCompanyPermission('POST_TO_GL'),
      canReverse: auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL'),
      canCreateDraft: auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT'),
      canViewReports: auth.hasCompanyPermission('VIEW_REPORTS'),
      canManageSettings: auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS'),
      canApprove: auth.hasCompanyPermission('APPROVE_HIGH_VALUE'),
    }}>
      <div className="min-w-0 space-y-3">
        {refs.isError && <PurchaseQueryError error={refs.error} locale={locale} retry={() => void refs.refetch()} />}
        <PurchaseRoutes />
      </div>
    </PurchaseWorkspaceContext.Provider>
  );
}
