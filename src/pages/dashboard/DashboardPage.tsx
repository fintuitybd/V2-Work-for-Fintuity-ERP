import { useQuery, queryOptions } from '@tanstack/react-query';
import { AlertCircle, CalendarDays, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { KpiStrip, type KpiMetricItem, type KpiMetricStatus } from '../../components/precision';
import { dashboardApi, type DashboardSnapshot } from '../../dashboard/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import { canAccessSection, SECTION_BY_KEY } from '../../shell/navigation';
import { ActionInbox } from './ActionInbox';
import { CloseProgressCard } from './CloseProgressCard';
import { QuickActionsPanel } from './QuickActionsPanel';

export function dashboardSnapshotOptions(companyId: string) {
  return queryOptions({
    queryKey: queryKeys.dashboard.commandCenter(companyId),
    queryFn: () => dashboardApi.snapshot(companyId),
    enabled: Boolean(companyId),
    retry: false,
    retryOnMount: false,
  });
}

export default function DashboardPage() {
  const auth = useAuth();
  const { locale, numeralScript, money } = usePreferences();
  const L = (en: string, bn: string) => (locale === 'bn-BD' ? bn : en);
  const company = auth.activeCompany;
  const query = useQuery(dashboardSnapshotOptions(company?.id ?? ''));
  const snapshot = query.data;
  const pending = query.isPending;
  const degraded = query.isError || Object.values(snapshot?.sourceStatus ?? {}).some(({ state }) => state === 'error');

  if (!company) {
    const canManageOrg = auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG');
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-semibold text-ql-ink">{L('Command Center', 'কমান্ড সেন্টার')}</h1>
        <div className="space-y-3 rounded-ql-card border border-ql-border bg-ql-surface p-4 text-sm text-ql-ink-muted">
          <p>
            {L(
              'Choose or set up a company workspace to see your financial position.',
              'আর্থিক অবস্থান দেখতে একটি কোম্পানি নির্বাচন বা সেটআপ করুন।',
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {canManageOrg ? (
              <Link to="/app/settings/team" className="ql-btn ql-btn-secondary">
                {L('Manage team access', 'টিম প্রবেশাধিকার পরিচালনা')}
              </Link>
            ) : null}
            {canManageOrg || auth.hasCompanyPermission('MANAGE_COMPANY_SETTINGS') ? (
              <Link to="/app/settings/company?new=1" className="ql-btn ql-btn-primary">
                {L('Set up a company', 'নতুন কোম্পানি সেটআপ করুন')}
              </Link>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  const formatMinor = (amount: string | null | undefined) => (amount == null ? null : money(BigInt(amount)));
  const buildMetric = (
    id: string,
    label: string,
    source: keyof DashboardSnapshot['sourceStatus'],
    amount: string | null | undefined,
    detail?: string,
  ): KpiMetricItem => {
    const status: KpiMetricStatus = snapshot?.sourceStatus[source].state ?? (pending ? 'loading' : 'error');
    return {
      id,
      label,
      status,
      value: status === 'ok' ? formatMinor(amount) : null,
      errorMessage: L('Unavailable', 'উপলব্ধ নয়'),
      sublabel:
        status === 'inaccessible'
          ? L('Restricted', 'প্রবেশাধিকার সীমিত')
          : status === 'not_applicable'
            ? L('Not applicable', 'প্রযোজ্য নয়')
            : detail,
    };
  };

  const kpis = snapshot?.kpis;
  const overdue = formatMinor(kpis?.arOverdueMinor);
  const due = formatMinor(kpis?.apDueThisWeekMinor);
  const metrics = [
    buildMetric('cash', L('Cash and bank', 'নগদ ও ব্যাংক'), 'cash', kpis?.totalCashMinor),
    buildMetric(
      'receivables',
      L('Receivables', 'প্রাপ্য'),
      'receivables',
      kpis?.arReceivableMinor,
      overdue == null ? undefined : L(`${overdue} overdue`, `মেয়াদোত্তীর্ণ ${overdue}`),
    ),
    buildMetric(
      'payables',
      L('Payables', 'প্রদেয়'),
      'payables',
      kpis?.apPayableMinor,
      due == null ? undefined : L(`${due} due this week`, `এই সপ্তাহে প্রদেয় ${due}`),
    ),
    buildMetric(
      'cash-flow',
      L('Net cash flow MTD', 'চলতি মাসের নিট নগদ প্রবাহ'),
      'cash',
      kpis?.netCashFlowMtdMinor,
      L('Month to date', 'মাসের শুরু থেকে আজ পর্যন্ত'),
    ),
  ];

  const asOf = snapshot?.asOf;
  const formatAsOf = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    numberingSystem: numeralScript === 'bn' ? 'beng' : 'latn',
    timeZone: 'UTC',
  });
  const refresh = () => void query.refetch();

  return (
    <div className="min-w-0 space-y-4" aria-busy={pending || query.isFetching}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-7 text-ql-ink">{L('Command Center', 'কমান্ড সেন্টার')}</h1>
          <p className="break-words text-[13px] leading-5 text-ql-ink-muted">
            {company.tradeName || company.legalName}
          </p>
        </div>
        {asOf ? (
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-ql-ink-muted">
            <span className="flex items-center gap-1.5">
              <CalendarDays size={14} aria-hidden="true" />
              <time className="ql-num" dateTime={asOf}>
                {L('As of', 'হিসাবের তারিখ')} {formatAsOf.format(new Date(`${asOf}T00:00:00Z`))}
              </time>
            </span>
            {!degraded ? (
              <button
                type="button"
                className="ql-btn ql-btn-secondary ql-btn-sm"
                onClick={refresh}
                disabled={query.isFetching}
              >
                <RefreshCw size={14} aria-hidden="true" /> {L('Refresh', 'হালনাগাদ')}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {degraded ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-ql-card border border-ql-border bg-ql-surface-muted px-3 py-2.5 text-sm text-ql-ink"
        >
          <span className="flex items-start gap-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-[rgb(var(--ql-danger-ink))]" aria-hidden="true" />
            {query.isError && !snapshot
              ? L('The dashboard could not be loaded.', 'ড্যাশবোর্ড লোড করা যায়নি।')
              : L('Some information could not be refreshed.', 'কিছু তথ্য হালনাগাদ করা যায়নি।')}
          </span>
          <button
            type="button"
            className="ql-btn ql-btn-secondary ql-btn-sm"
            onClick={refresh}
            disabled={query.isFetching}
          >
            <RefreshCw size={14} aria-hidden="true" /> {L('Retry', 'আবার চেষ্টা করুন')}
          </button>
        </div>
      ) : null}

      <section aria-labelledby="dashboard-kpis" className="min-w-0">
        <h2 id="dashboard-kpis" className="sr-only">
          {L('Financial snapshot', 'আর্থিক সারসংক্ষেপ')}
        </h2>
        <KpiStrip items={metrics} ariaLabel={L('Key financial metrics', 'প্রধান আর্থিক সূচক')} />
      </section>

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]">
        <ActionInbox key={company.id} snapshot={snapshot} pending={pending} access={auth} />
        <aside className="min-w-0 space-y-4">
          <QuickActionsPanel access={auth} />
          <CloseProgressCard
            snapshot={snapshot}
            pending={pending}
            canOpen={canAccessSection(SECTION_BY_KEY.CLOSE, auth)}
          />
        </aside>
      </div>
    </div>
  );
}
