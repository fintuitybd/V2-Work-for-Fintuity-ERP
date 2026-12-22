import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { queryKeys } from '../../query/keys';
import { salesApi } from '../../sales/api';
import { ReceiptsPanel } from './ReceiptsPanel';
import { SalesViewState } from './SalesViewState';
import { salesPaths, useSalesChanges, useSalesReferences } from './salesWorkstation';

export function SalesReceiptsView({ receiptId }: { receiptId?: string }) {
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const refs = useSalesReferences();
  const changed = useSalesChanges(companyId);
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { receiptPartyId?: string; receiptInvoiceId?: string } | null;
  const receipt = useQuery({
    queryKey: [...queryKeys.sales.all(companyId), 'receipt', receiptId],
    enabled: Boolean(companyId && receiptId),
    queryFn: async () => (await salesApi.receipt(companyId, receiptId!)).receipt,
  });
  if (!refs.data) return <SalesViewState error={refs.isError} onRetry={() => void refs.refetch()} />;
  if (receiptId && !receipt.data)
    return <SalesViewState error={receipt.isError} onRetry={() => void receipt.refetch()} />;

  return (
    <ReceiptsPanel
      key={receiptId ?? 'receipts'}
      companyId={companyId}
      refs={refs.data}
      canPost={auth.hasCompanyPermission('POST_TO_GL')}
      canReverse={auth.hasCompanyPermission('REVERSE_POSTED_JOURNAL')}
      initialPartyId={state?.receiptPartyId}
      initialInvoiceId={state?.receiptInvoiceId}
      initialReceipt={receipt.data}
      onOpenReceipt={(id) => navigate(`${salesPaths.receipts}/${encodeURIComponent(id)}`)}
      onCloseReceipt={receiptId ? () => navigate(salesPaths.receipts) : undefined}
      onChanged={() => changed()}
    />
  );
}
