import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { billFileInboxOptions, INBOX_PAGE_SIZE, type BillAttachment } from './billAttachments';
import { BillUploadZone } from './BillUploadZone';
import { formatDate, PurchaseQueryError } from './purchasesUi';
import { useChangedPurchases, usePurchaseWorkspace } from './purchaseWorkspace';
import { useState } from 'react';

export function SpendInboxView() {
  const { companyId, canCreateDraft, L, locale } = usePurchaseWorkspace();
  const navigate = useNavigate();
  const onChanged = useChangedPurchases(companyId);
  const [offset, setOffset] = useState(0);
  const queue = useQuery(billFileInboxOptions(companyId, offset));
  const open = (attachment: BillAttachment) => navigate('/app/purchases/new', { state: { attachment } });

  return (
    <section className="ql-card space-y-3 p-4">
      <h2 className="text-base font-semibold text-ql-ink">{L('Bill inbox', 'বিল ইনবক্স')}</h2>
      {canCreateDraft && <BillUploadZone companyId={companyId} onUploaded={(attachment) => { onChanged(); open(attachment); }} />}
      {queue.isPending ? <div className="ql-skeleton h-28 rounded-ql-card" aria-busy="true" /> : null}
      {queue.isError ? <PurchaseQueryError error={queue.error} locale={locale} retry={() => void queue.refetch()} /> : null}
      {queue.data?.attachments.length === 0 && <p className="text-sm text-ql-ink-muted">
        {L('No files waiting to be coded.', 'কোডিংয়ের জন্য কোনো ফাইল অপেক্ষায় নেই।')}
      </p>}
      {queue.data?.attachments.length ? (
        <ul className="divide-y divide-ql-border border-y border-ql-border">
          {queue.data.attachments.map((attachment) => (
            <li key={attachment.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
              <span className="min-w-0 grow break-all font-medium text-ql-ink">{attachment.fileName}</span>
              <span className="ql-num text-xs text-ql-ink-muted">{formatDate(attachment.createdAt)}</span>
              {canCreateDraft && <Link to="/app/purchases/new" state={{ attachment }} className="ql-btn ql-btn-secondary ql-btn-sm">
                {L('Code bill', 'বিল কোড করুন')}
              </Link>}
            </li>
          ))}
        </ul>
      ) : null}
      {queue.data && (offset > 0 || queue.data.total > INBOX_PAGE_SIZE) && <div className="flex items-center gap-2">
        <button type="button" className="ql-btn ql-btn-secondary" disabled={offset === 0} onClick={() => setOffset(offset - INBOX_PAGE_SIZE)}>{L('Previous', 'পূর্ববর্তী')}</button>
        <button type="button" className="ql-btn ql-btn-secondary" disabled={offset + INBOX_PAGE_SIZE >= queue.data.total} onClick={() => setOffset(offset + INBOX_PAGE_SIZE)}>{L('Next', 'পরবর্তী')}</button>
      </div>}
    </section>
  );
}
