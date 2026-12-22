import { NavLink, useParams } from 'react-router-dom';
import { PaymentsPanel } from './PaymentsPanel';
import { SupplierAdvancesPanel } from './SupplierAdvancesPanel';
import { useChangedPurchases, usePurchaseWorkspace } from './purchaseWorkspace';

export function PaymentsView({ approvals = false, advances = false }: { approvals?: boolean; advances?: boolean }) {
  const { L, companyId, refs, canPost, canReverse, canApprove, canViewReports } = usePurchaseWorkspace();
  const { approvalRequestId, id } = useParams();
  const onChanged = useChangedPurchases(companyId);
  if (approvals && !canViewReports) return <p className="text-sm text-ql-ink-muted">{L('Your role cannot view payment approvals.', 'আপনার ভূমিকায় পরিশোধ অনুমোদন দেখা যাবে না।')}</p>;
  return (
    <div className="space-y-4">
      {!approvals && <nav className="ql-seg inline-flex" aria-label={L('Payments workspace', 'পরিশোধ বিভাগ')}>
        <NavLink to="/app/purchases/payments" end data-active={!advances} className="ql-seg-item">{L('Supplier payments', 'সরবরাহকারী পরিশোধ')}</NavLink>
        <NavLink to="/app/purchases/payments/advances" data-active={advances} className="ql-seg-item">{L('Advances', 'অগ্রিম')}</NavLink>
      </nav>}
      {advances
        ? <SupplierAdvancesPanel companyId={companyId} refs={refs} canPost={canPost} onChanged={onChanged} />
        : <PaymentsPanel key={approvalRequestId ?? id ?? (approvals ? 'approvals' : 'payments')}
            approvalRequestId={approvalRequestId} paymentId={id} approvalsOnly={approvals}
            companyId={companyId} refs={refs} seed={null} canPost={canPost} canReverse={canReverse}
            canApprove={canApprove} canViewReports={canViewReports} onChanged={onChanged} />}
    </div>
  );
}
