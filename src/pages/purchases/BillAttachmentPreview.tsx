import { useQuery } from '@tanstack/react-query';
import { DocumentPreview } from '../../components/precision/SplitPdfCodingPane';
import { usePreferences } from '../../preferences/AppPreferences';
import { billFileContentOptions, type BillAttachment } from './billAttachments';
import { PurchaseQueryError } from './purchasesUi';

export function BillAttachmentPreview({ attachment, companyId }: { attachment: BillAttachment; companyId: string }) {
  const { locale } = usePreferences();
  const content = useQuery(billFileContentOptions(companyId, attachment.id));
  if (content.isError) return <PurchaseQueryError error={content.error} locale={locale} retry={() => void content.refetch()} />;
  if (!content.data) return <div className="ql-skeleton h-44 rounded-ql-card" aria-busy="true" />;
  if (attachment.mimeType === 'application/pdf' || attachment.mimeType === 'image/jpeg' || attachment.mimeType === 'image/png') {
    return <DocumentPreview key={attachment.id} blob={content.data} fileName={attachment.fileName} />;
  }
  return <p className="break-all text-sm">{attachment.fileName}</p>;
}
