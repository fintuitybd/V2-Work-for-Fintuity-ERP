import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { masterApi } from '../../masters/api';
import { INPUT_CLASS } from '../setup/setupUi';
import { PurchaseQueryError } from './purchasesUi';
import { purchaseKey, usePurchaseWorkspace } from './purchaseWorkspace';

const PAGE_SIZE = 25;

export function VendorsView() {
  const { L, companyId, locale, canCreateDraft } = usePurchaseWorkspace();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const vendors = useQuery({
    queryKey: [...purchaseKey(companyId), 'vendors', search.trim(), page],
    queryFn: () => masterApi.parties(companyId, { types: ['SUPPLIER', 'BOTH'], search: search.trim(), page, pageSize: PAGE_SIZE }),
  });

  return (
    <section className="ql-card min-w-0 space-y-3 p-4">
      <h2 className="text-base font-semibold">{L('Vendors', 'সরবরাহকারী')}</h2>
      <input type="search" aria-label={L('Search vendors', 'সরবরাহকারী খুঁজুন')} placeholder={L('Search vendors', 'সরবরাহকারী খুঁজুন')} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className={INPUT_CLASS + ' sm:max-w-xs'} />
      {vendors.isPending && <div className="ql-skeleton h-28 rounded-ql-card" aria-busy="true" />}
      {vendors.isError && <PurchaseQueryError error={vendors.error} locale={locale} retry={() => void vendors.refetch()} />}
      {vendors.data?.parties.length === 0 && <p className="text-sm text-ql-ink-muted">{L('No vendors found.', 'কোনো সরবরাহকারী পাওয়া যায়নি।')}</p>}
      {vendors.data && (
        <>
          <ul className="divide-y divide-ql-border">
            {vendors.data.parties.map((vendor) => (
              <li key={vendor.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-medium">{L(vendor.nameEn, vendor.nameBn || vendor.nameEn)}</p>
                  <p className="ql-num text-xs text-ql-ink-muted">{vendor.code}</p>
                </div>
                {canCreateDraft && vendor.status === 'ACTIVE' && <Link className="ql-btn ql-btn-secondary ql-btn-sm" to="/app/purchases/new" state={{ partyId: vendor.id }}>{L('New bill', 'নতুন বিল')}</Link>}
              </li>
            ))}
          </ul>
          {(page > 1 || vendors.data.total > PAGE_SIZE) && <div className="flex gap-2">
            <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setPage(page - 1)} disabled={page === 1}>{L('Previous', 'আগের পৃষ্ঠা')}</button>
            <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setPage(page + 1)} disabled={page * PAGE_SIZE >= vendors.data.total}>{L('Next', 'পরের পৃষ্ঠা')}</button>
          </div>}
        </>
      )}
    </section>
  );
}
