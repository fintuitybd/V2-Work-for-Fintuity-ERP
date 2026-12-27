import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../../auth/api';
import { useAuth } from '../../auth/AuthContext';
import { ROLE_LABELS } from '../../auth/roles';
import type { ServerRole } from '../../auth/types';
import { DataGrid, type DataGridColumn } from '../../components/precision/DataGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import { formatCount } from '../../core/money';
import { usePreferences } from '../../preferences/AppPreferences';
import { PageHeader } from '../../shell/PageHeader';
import { ErrorBanner } from '../setup/setupUi';

interface PracticeClient {
  companyId: string;
  companyName: string;
  organisationName: string;
  role: ServerRole;
  reporting: {
    close: {
      periodCode: string;
      periodEnd: string;
      periodStatus: string;
      runStatus: string | null;
    } | null;
    filings: { configured: boolean; overdue: number; oldestOverdue: string | null } | null;
  } | null;
}

interface Portfolio {
  clients: PracticeClient[];
  asOf: string;
}

export default function PracticeCockpitPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { locale, numeralScript } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const searchId = useId();
  const [search, setSearch] = useState('');
  const portfolio = useQuery({
    queryKey: ['practice', 'portfolio', auth.user?.id],
    queryFn: ({ signal }) => apiRequest<Portfolio>('/practice/portfolio', { signal }),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });

  const openCompany = useMutation({
    mutationFn: (companyId: string) => auth.selectCompany(companyId, true),
    onSuccess: () => navigate('/app'),
    onError: () => {
      void portfolio.refetch();
    },
  });
  const switching = openCompany.isPending ? openCompany.variables : null;

  const columns: DataGridColumn<PracticeClient>[] = [
    {
      id: 'company',
      header: L('Client', 'ক্লায়েন্ট'),
      width: 'minmax(13rem, 2fr)',
      sortable: true,
      accessor: (client) => client.companyName,
      cell: (client) => (
        <>
          <p className="truncate font-medium">{client.companyName}</p>
          <p className="truncate text-xs text-ql-ink-muted">{client.organisationName}</p>
        </>
      ),
    },
    {
      id: 'role',
      header: L('Role', 'ভূমিকা'),
      width: '10rem',
      cell: (client) => L(ROLE_LABELS[client.role].label_en, ROLE_LABELS[client.role].label_bn),
    },
    {
      id: 'close',
      header: L('Close status', 'হিসাব সমাপনী'),
      width: 'minmax(13rem, 1fr)',
      cell: (client) => {
        if (!client.reporting) return L('Restricted', 'সীমাবদ্ধ');
        const close = client.reporting.close;
        if (!close) return L('No period configured', 'হিসাবকাল কনফিগার করা হয়নি');
        return (
          <>
            <p className="ql-num text-xs text-ql-ink-muted">
              {close.periodCode} · {close.periodEnd}
            </p>
            <p>
              {humanizeEnumLabel(close.periodStatus, locale)}
              {close.runStatus ? ` · ${humanizeEnumLabel(close.runStatus, locale)}` : ''}
            </p>
          </>
        );
      },
    },
    {
      id: 'overdue',
      header: L('Overdue filings', 'বকেয়া দাখিল'),
      width: 'minmax(9rem, 1fr)',
      cell: (client) => {
        if (!client.reporting) return L('Restricted', 'সীমাবদ্ধ');
        const { filings } = client.reporting;
        if (!filings) return L('Restricted', 'সীমাবদ্ধ');
        if (!filings.configured) return L('No filings scheduled', 'দাখিল নির্ধারিত হয়নি');
        return (
          <>
            <span className={filings.overdue ? 'ql-num font-semibold text-ql-danger-ink' : 'ql-num'}>
              {formatCount(filings.overdue, numeralScript)}
            </span>
            {filings.oldestOverdue ? <p className="ql-num text-xs text-ql-ink-muted">{filings.oldestOverdue}</p> : null}
          </>
        );
      },
    },
    {
      id: 'open',
      header: L('Workspace', 'কার্যক্ষেত্র'),
      width: '8rem',
      cell: (client) => (
        <button
          type="button"
          className="ql-btn ql-btn-secondary min-h-8"
          disabled={Boolean(switching)}
          aria-label={L(`Open ${client.companyName}`, `${client.companyName} খুলুন`)}
          onClick={() => openCompany.mutate(client.companyId)}
        >
          {client.companyId === switching ? L('Opening…', 'খোলা হচ্ছে…') : L('Open', 'খুলুন')}
        </button>
      ),
    },
  ];
  const keyword = search.trim().toLocaleLowerCase(locale);
  const clients = (portfolio.data?.clients ?? []).filter((client) =>
    `${client.companyName} ${client.organisationName}`.toLocaleLowerCase(locale).includes(keyword),
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={L('Practice Cockpit', 'প্র্যাকটিস ককপিট')}
        description={L(
          'Client closes and overdue filings across your assigned companies.',
          'আপনার বরাদ্দ করা কোম্পানির হিসাব সমাপনী ও বকেয়া দাখিল।',
        )}
      />
      {openCompany.isError ? (
        <ErrorBanner
          locale={locale}
          message={L(
            'Could not open the company. Check your access and try again.',
            'কোম্পানি খোলা যায়নি। অনুমতি যাচাই করে আবার চেষ্টা করুন।',
          )}
        />
      ) : null}
      <DataGrid
        ariaLabel={L('Client portfolio', 'ক্লায়েন্ট পোর্টফোলিও')}
        columns={columns}
        columnsLabel={L('Visible columns', 'দৃশ্যমান কলাম')}
        columnsButtonLabel={L('Columns', 'কলাম')}
        rows={clients}
        getRowKey={(client) => client.companyId}
        rowHeight={64}
        containerHeight={500}
        loading={portfolio.isPending}
        error={
          portfolio.isError ? L('Could not load the client portfolio.', 'ক্লায়েন্ট পোর্টফোলিও লোড করা যায়নি।') : null
        }
        onRetry={() => void portfolio.refetch()}
        retryLabel={L('Retry', 'আবার চেষ্টা করুন')}
        emptyTitle={
          keyword
            ? L('No matching clients', 'মিলযুক্ত ক্লায়েন্ট নেই')
            : L('No assigned clients', 'কোনো ক্লায়েন্ট বরাদ্দ নেই')
        }
        emptyDescription={
          keyword
            ? undefined
            : L(
                'Client companies appear when you receive a company-level grant.',
                'কোম্পানির অনুমতি পেলে তা এখানে দেখা যাবে।',
              )
        }
        filterBar={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label htmlFor={searchId} className="sr-only">
              {L('Search clients', 'ক্লায়েন্ট খুঁজুন')}
            </label>
            <input
              id={searchId}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="ql-input min-h-9 w-full text-sm sm:max-w-60"
              placeholder={L('Search clients', 'ক্লায়েন্ট খুঁজুন')}
            />
            {portfolio.data ? (
              <p className="ql-num text-xs text-ql-ink-muted">
                {L('As of', 'তারিখ')} {portfolio.data.asOf}
              </p>
            ) : null}
          </div>
        }
      />
    </div>
  );
}
