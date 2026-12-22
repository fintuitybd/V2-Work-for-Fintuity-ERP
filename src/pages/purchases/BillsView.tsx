import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { PurchaseDocumentType } from '../../purchases/api';
import { purchaseApi } from '../../purchases/api';
import type { BillAttachment } from './billAttachments';
import { PurchaseDetailPanel } from './PurchaseDetailPanel';
import { PurchaseFormPanel } from './PurchaseFormPanel';
import { PurchaseListPanel } from './PurchaseListPanel';
import { purchaseKey, useChangedPurchases, usePurchaseWorkspace } from './purchaseWorkspace';
import { PurchaseQueryError } from './purchasesUi';

const BASE = '/app/purchases';

export interface BillSeed {
  poId?: string;
  grnId?: string;
  partyId?: string;
  attachment?: BillAttachment;
  attachmentLinkFailed?: boolean;
  docType?: PurchaseDocumentType;
}

export function BillsView() {
  const { id } = useParams();
  const { companyId, refs, canCreateDraft, canPost, canReverse, canApprove } = usePurchaseWorkspace();
  const onChanged = useChangedPurchases(companyId);
  const navigate = useNavigate();
  if (id) return <PurchaseDetailPanel key={id} companyId={companyId} documentId={id} showAttachments
    canPost={canPost} canReverse={canReverse} canApprove={canApprove} canEdit={canCreateDraft}
    bankAccounts={refs.bankAccounts} onBack={() => navigate(BASE + '/bills')} onChanged={onChanged}
    onEdit={(document) => navigate(BASE + '/bills/' + document.id + '/edit')} />;

  return <PurchaseListPanel companyId={companyId} onSelect={(documentId) => navigate(BASE + '/bills/' + documentId)}
    onCreate={canCreateDraft ? (docType) => navigate(docType === 'EXPENSE_VOUCHER' ? BASE + '/expense/new' : BASE + '/new', { state: { docType } }) : undefined} />;
}

export function BillComposer({ type = 'PURCHASE_BILL' }: { type?: PurchaseDocumentType }) {
  const client = useQueryClient();
  const { id } = useParams();
  const navigate = useNavigate();
  const { key, state } = useLocation();
  const seed = state as BillSeed | null;
  const { companyId, refs, locale, canCreateDraft } = usePurchaseWorkspace();
  const onChanged = useChangedPurchases(companyId);
  const existing = useQuery({
    queryKey: [...purchaseKey(companyId), 'document', id],
    queryFn: () => purchaseApi.document(companyId, id!),
    enabled: Boolean(id && canCreateDraft),
  });
  if (!canCreateDraft) return <Navigate to={BASE + '/bills'} replace />;
  if (id && !existing.data && existing.isError) return <PurchaseQueryError error={existing.error} locale={locale} retry={() => void existing.refetch()} />;
  if (id && !existing.data) return <div className="ql-skeleton h-48 rounded-ql-card" aria-busy="true" />;
  const document = existing.data?.document;
  if (document && document.status !== 'DRAFT') return <Navigate to={BASE + '/bills/' + document.id} replace />;
  return <PurchaseFormPanel key={key} companyId={companyId} refs={refs}
    docType={document?.docType ?? seed?.docType ?? type} initialDocument={document}
    initialPoId={seed?.poId} initialGrnId={seed?.grnId} initialPartyId={seed?.partyId}
    attachmentsEnabled initialAttachment={seed?.attachment} initialLinkFailed={seed?.attachmentLinkFailed}
    onAttachmentLinkFailed={(saved, attachment) => {
      client.setQueryData([...purchaseKey(companyId), 'document', saved.id], { document: saved });
      navigate(BASE + '/bills/' + saved.id + '/edit', { replace: true, state: { attachment, attachmentLinkFailed: true } });
    }}
    onSaved={(saved) => { onChanged(); navigate(BASE + '/bills/' + saved.id, { replace: true }); }}
    onCancel={() => navigate(id ? BASE + '/bills/' + id : seed?.attachment ? BASE + '/inbox' : BASE + '/bills')} />;
}
