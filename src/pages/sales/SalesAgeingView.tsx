import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { usePreferences } from '../../preferences/AppPreferences';
import { AgeingPanel } from './AgeingPanel';
import { SalesViewState } from './SalesViewState';
import { salesPaths, useSalesReferences } from './salesWorkstation';

export function SalesAgeingView() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const location = useLocation();
  const refs = useSalesReferences();
  const [params] = useSearchParams();
  const statementCustomerId = params.get('customer') || (location.state as { customerId?: string } | null)?.customerId;
  if (!auth.hasCompanyPermission('VIEW_REPORTS')) {
    return (
      <p className="rounded-ql-card border border-ql-border bg-ql-surface p-4 text-sm text-ql-ink-muted">
        {locale === 'bn-BD'
          ? 'আপনার ভূমিকায় প্রাপ্য এজিং দেখার অনুমতি নেই।'
          : 'Your role cannot view receivables ageing.'}
      </p>
    );
  }
  if (!refs.data) return <SalesViewState error={refs.isError} onRetry={() => void refs.refetch()} />;
  return (
    <div className="min-w-0 space-y-3">
      {statementCustomerId ? (
        <Link to={salesPaths.ageing} className="ql-btn ql-btn-secondary ql-btn-sm">
          {locale === 'bn-BD' ? 'সব প্রাপ্য এজিং' : 'All receivables ageing'}
        </Link>
      ) : null}
      <AgeingPanel
        key={statementCustomerId ?? 'ageing'}
        companyId={auth.activeCompany?.id ?? ''}
        refs={refs.data}
        statementCustomerId={statementCustomerId}
      />
    </div>
  );
}
