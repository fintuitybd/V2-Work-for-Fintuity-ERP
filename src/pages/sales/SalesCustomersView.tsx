import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { DataGrid, StatusPill, type DataGridColumn } from '../../components/precision';
import { localized } from '../../core/i18n';
import { masterApi, type Party } from '../../masters/api';
import { usePreferences } from '../../preferences/AppPreferences';
import { queryKeys } from '../../query/keys';
import { salesPaths } from './salesWorkstation';

const PAGE_SIZE = 25;

export function SalesCustomersView() {
  const auth = useAuth();
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const companyId = auth.activeCompany?.id ?? '';
  const canReport = auth.hasCompanyPermission('VIEW_REPORTS');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'customers', search, page],
    queryFn: () =>
      masterApi.parties(companyId, {
        types: ['CUSTOMER', 'BOTH'],
        includeInactive: true,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    enabled: Boolean(companyId),
  });
  const columns: DataGridColumn<Party>[] = [
    {
      id: 'code',
      header: L('Code', 'কোড'),
      width: 'minmax(100px, 0.75fr)',
      cell: (party) => <span className="ql-num font-semibold">{party.code}</span>,
    },
    {
      id: 'name',
      header: L('Customer', 'গ্রাহক'),
      width: 'minmax(180px, 1.4fr)',
      cell: (party) => L(party.nameEn, party.nameBn || party.nameEn),
    },
    {
      id: 'phone',
      header: L('Phone', 'ফোন'),
      width: 'minmax(118px, 1fr)',
      cell: (party) => <span className="ql-num">{party.phone || '—'}</span>,
    },
    { id: 'email', header: L('Email', 'ইমেইল'), width: 'minmax(170px, 1.4fr)', cell: (party) => party.email || '—' },
    {
      id: 'status',
      header: L('Status', 'অবস্থা'),
      width: 'minmax(100px, 0.7fr)',
      cell: (party) => (
        <StatusPill status={party.status} size="sm">
          {party.status === 'ACTIVE' ? L('Active', 'সক্রিয়') : L('Inactive', 'নিষ্ক্রিয়')}
        </StatusPill>
      ),
    },
    ...(canReport
      ? [
          {
            id: 'statement',
            header: L('Receivables', 'প্রাপ্য'),
            width: 'minmax(120px, 0.8fr)',
            cell: (party: Party) => (
              <Link
                to={salesPaths.ageing}
                state={{ customerId: party.id }}
                className="rounded-ql-control font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
              >
                {L('View statement', 'বিবরণী দেখুন')}
              </Link>
            ),
          },
        ]
      : []),
  ];
  const total = query.data?.total ?? 0;
  const number = new Intl.NumberFormat(locale);
  return (
    <section className="min-w-0 space-y-2" aria-label={L('Customers', 'গ্রাহক')}>
      <DataGrid
        columns={columns}
        rows={query.data?.parties ?? []}
        getRowKey={(party) => party.id}
        ariaLabel={L('Customers', 'গ্রাহক')}
        containerHeight={460}
        loading={query.isPending}
        showColumnToggle={false}
        error={query.isError ? L('Could not load customers.', 'গ্রাহক তালিকা লোড করা যায়নি।') : null}
        onRetry={() => void query.refetch()}
        retryLabel={L('Retry', 'আবার চেষ্টা করুন')}
        emptyTitle={L('No matching customers', 'মিল আছে এমন গ্রাহক নেই')}
        filterBar={
          <form
            className="flex min-w-0 flex-1 flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(text.trim());
              setPage(1);
            }}
          >
            <input
              type="search"
              className="ql-input min-w-0 flex-1 text-[13px]"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-label={L('Search customers', 'গ্রাহক খুঁজুন')}
              placeholder={L('Name or customer code', 'নাম বা গ্রাহকের কোড')}
            />
            <button className="ql-btn ql-btn-secondary ql-btn-sm" type="submit">
              {L('Search', 'খুঁজুন')}
            </button>
          </form>
        }
      />
      {total > 0 ? (
        <nav
          className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ql-ink-muted"
          aria-label={L('Customer pages', 'গ্রাহক পৃষ্ঠা')}
        >
          <span className="ql-num">{L(`${number.format(total)} customers`, `${number.format(total)} জন গ্রাহক`)}</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="ql-btn ql-btn-secondary ql-btn-sm"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage((current) => current - 1)}
            >
              {L('Previous', 'আগের পৃষ্ঠা')}
            </button>
            <button
              type="button"
              className="ql-btn ql-btn-secondary ql-btn-sm"
              disabled={page * PAGE_SIZE >= total || query.isFetching}
              onClick={() => setPage((current) => current + 1)}
            >
              {L('Next', 'পরের পৃষ্ঠা')}
            </button>
          </div>
        </nav>
      ) : null}
    </section>
  );
}
