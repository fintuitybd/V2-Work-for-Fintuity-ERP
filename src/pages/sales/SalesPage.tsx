import { useQuery } from '@tanstack/react-query';
import { lazy } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import { salesApi, type SalesDocumentType } from '../../sales/api';
import { setupApi } from '../../setup/api';
import { SalesAgeingView } from './SalesAgeingView';
import { SalesCustomersView } from './SalesCustomersView';
import { SalesInvoicesView } from './SalesInvoicesView';
import { SalesCreditNotesView, SalesOrdersView, SalesQuotesView } from './SalesQuotesView';
import { SalesReceiptsView } from './SalesReceiptsView';
import { SalesViewState } from './SalesViewState';
import {
  salesDocumentOptions,
  salesDocumentPath,
  salesPaths,
  useSalesChanges,
  useSalesReferences,
} from './salesWorkstation';
import { TaxPolicyPanel } from './TaxPolicyPanel';
import { VatRegisterPanel } from './VatRegisterPanel';

const InvoiceComposer = lazy(() =>
  import('./InvoiceComposer').then(({ InvoiceComposer }) => ({ default: InvoiceComposer })),
);

const routes = [
  ['invoices', 'Invoices', 'চালান'],
  ['orders', 'Orders', 'অর্ডার'],
  ['quotes', 'Quotes', 'কোটেশন'],
  ['creditNotes', 'Credit notes', 'ক্রেডিট নোট'],
  ['receipts', 'Receipts', 'প্রাপ্তি'],
  ['customers', 'Customers', 'গ্রাহক'],
  ['ageing', 'Ageing', 'এজিং'],
  ['vat', 'VAT register', 'ভ্যাট রেজিস্টার'],
  ['tax', 'Tax policy', 'কর নীতি'],
] as const;

function ComposerRoute({
  companyId,
  documentId,
  docType,
  back,
}: {
  companyId: string;
  documentId?: string;
  docType: SalesDocumentType;
  back: string;
}) {
  const navigate = useNavigate();
  const auth = useAuth();
  const refs = useSalesReferences();
  const detail = useQuery(salesDocumentOptions(companyId, documentId));
  const changed = useSalesChanges(companyId);
  const { locale } = usePreferences();
  if (!auth.hasCompanyPermission('CREATE_COMMERCIAL_DRAFT')) {
    return (
      <p className="rounded-ql-card border border-ql-border bg-ql-surface p-4 text-sm">
        {localized(
          locale,
          'Your role cannot create or edit sales drafts.',
          'আপনার ভূমিকায় বিক্রয় খসড়া তৈরি বা সম্পাদনা করা যায় না।',
        )}
      </p>
    );
  }
  if (!refs.data) return <SalesViewState error={refs.isError} onRetry={() => void refs.refetch()} />;
  if (documentId && !detail.data)
    return <SalesViewState error={detail.isError} onRetry={() => void detail.refetch()} />;
  if (detail.data && detail.data.status !== 'DRAFT') return <Navigate to={salesDocumentPath(detail.data)} replace />;
  return (
    <InvoiceComposer
      key={documentId ?? docType}
      companyId={companyId}
      refs={refs.data}
      docType={docType}
      initialDocument={detail.data}
      onCancel={() => navigate(detail.data ? salesDocumentPath(detail.data) : back)}
      onSaved={(document) => {
        changed(document);
        navigate(salesDocumentPath(document), { replace: true });
      }}
    />
  );
}

function SalesTaxRoute({ companyId }: { companyId: string }) {
  const auth = useAuth();
  const changed = useSalesChanges(companyId);
  const policy = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'tax-policy'],
    queryFn: () => salesApi.taxPolicy(companyId),
  });
  const accounts = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'tax-accounts'],
    queryFn: () => setupApi.accounts(companyId),
  });
  if (!policy.data || !accounts.data)
    return (
      <SalesViewState
        error={policy.isError || accounts.isError}
        onRetry={() => {
          void policy.refetch();
          void accounts.refetch();
        }}
      />
    );
  return (
    <TaxPolicyPanel
      companyId={companyId}
      policy={policy.data.policy}
      accounts={accounts.data.accounts}
      canManage={auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS')}
      onApproved={() => changed()}
    />
  );
}

export default function SalesPage() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const { pathname, search } = useLocation();
  const { id } = useParams<{ id: string }>();
  const companyId = auth.activeCompany?.id;
  const canViewReports = auth.hasCompanyPermission('VIEW_REPORTS');
  const path = pathname.replace(/\/+$/, '');
  const active =
    routes.find(([route]) => path === salesPaths[route] || path.startsWith(`${salesPaths[route]}/`))?.[0] ?? 'invoices';
  const companyRequired = localized(
    locale,
    'Choose a company to work with Sales and receivables.',
    'বিক্রয় ও প্রাপ্য পরিচালনা করতে কোম্পানি নির্বাচন করুন।',
  );
  if (!companyId)
    return <p className="rounded-ql-card border border-ql-border bg-ql-surface p-4 text-sm">{companyRequired}</p>;

  if (path === '/app/sales') return <Navigate to={{ pathname: salesPaths.invoices, search }} replace />;
  if (path === '/app/sales/new' || path.endsWith('/new') || path.endsWith('/edit')) {
    const types: Partial<Record<typeof active, SalesDocumentType>> = {
      quotes: 'SALES_QUOTATION',
      orders: 'PROFORMA_INVOICE',
      creditNotes: 'CREDIT_NOTE',
    };
    return (
      <ComposerRoute
        companyId={companyId}
        documentId={path.endsWith('/edit') ? id : undefined}
        docType={types[active] ?? 'SALES_INVOICE'}
        back={salesPaths[active]}
      />
    );
  }

  const title = localized(locale, 'Sales & receivables', 'বিক্রয় ও প্রাপ্য');
  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold text-ql-ink">{title}</h1>
        <nav aria-label={title} className="flex flex-wrap gap-1 border-b border-ql-border">
          {routes
            .filter(([route]) => canViewReports || (route !== 'ageing' && route !== 'vat'))
            .map(([route, en, bn]) => (
              <Link
                key={route}
                to={salesPaths[route]}
                aria-current={active === route ? 'page' : undefined}
                className={`border-b-2 px-2.5 py-2 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${active === route ? 'border-ql-accent text-ql-ink' : 'border-transparent text-ql-ink-muted hover:text-ql-ink'}`}
              >
                {localized(locale, en, bn)}
              </Link>
            ))}
        </nav>
      </header>
      {active === 'invoices' ? <SalesInvoicesView documentId={id} /> : null}
      {active === 'orders' ? <SalesOrdersView documentId={id} /> : null}
      {active === 'quotes' ? <SalesQuotesView documentId={id} /> : null}
      {active === 'creditNotes' ? <SalesCreditNotesView documentId={id} /> : null}
      {active === 'receipts' ? <SalesReceiptsView receiptId={id} /> : null}
      {active === 'customers' ? <SalesCustomersView /> : null}
      {active === 'ageing' ? <SalesAgeingView /> : null}
      {active === 'vat' && canViewReports ? <VatRegisterPanel companyId={companyId} /> : null}
      {active === 'vat' && !canViewReports ? (
        <p className="text-sm text-ql-ink-muted">
          {localized(
            locale,
            'Your role cannot view the VAT register.',
            'আপনার ভূমিকায় ভ্যাট রেজিস্টার দেখার অনুমতি নেই।',
          )}
        </p>
      ) : null}
      {active === 'tax' ? <SalesTaxRoute companyId={companyId} /> : null}
    </div>
  );
}
