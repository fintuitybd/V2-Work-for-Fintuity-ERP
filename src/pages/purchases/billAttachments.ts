import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from '../../auth/api';
import { purchaseKey } from './purchaseWorkspace';

export interface BillAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface AttachmentPage {
  attachments: BillAttachment[];
  total: number;
}

export const BILL_FILE_ACCEPT = '.pdf,.png,.jpeg,.jpg,application/pdf,image/png,image/jpeg';
export const BILL_FILE_LIMIT = 15 * 1024 * 1024;
export const INBOX_PAGE_SIZE = 25;
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
};

export function getBillFileType(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return Object.values(MIME_BY_EXTENSION).includes(file.type)
    ? file.type
    : !file.type || file.type === 'application/octet-stream'
      ? MIME_BY_EXTENSION[extension]
      : undefined;
}

const path = (companyId: string) => '/companies/' + companyId + '/attachments';

export function uploadBillFile(companyId: string, file: File, mimeType: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  }).then((contentBase64) =>
    apiRequest<{ attachment: BillAttachment }>(path(companyId), {
      method: 'POST',
      body: { fileName: file.name, mimeType, contentBase64 },
    }),
  );
}

export function linkBillFile(companyId: string, attachmentId: string, documentId: string) {
  return apiRequest(path(companyId) + '/' + attachmentId + '/link', {
    method: 'POST',
    body: { entityType: 'purchase_document', entityId: documentId },
  });
}

export const billFileInboxOptions = (companyId: string, offset: number) =>
  queryOptions({
    queryKey: [...purchaseKey(companyId), 'attachments', 'inbox', offset],
    queryFn: ({ signal }) =>
      apiRequest<AttachmentPage>(
        path(companyId) + '?unlinkedBillFiles=true&limit=' + INBOX_PAGE_SIZE + '&offset=' + offset,
        { signal },
      ),
  });

export const linkedFilesOptions = (
  companyId: string,
  entityType: 'journal' | 'sales_document' | 'purchase_document',
  documentId?: string | null,
) =>
  queryOptions({
    queryKey: [...purchaseKey(companyId), 'attachments', entityType, documentId],
    queryFn: ({ signal }) =>
      apiRequest<AttachmentPage>(
        path(companyId) + '?entityType=' + entityType + '&entityId=' + encodeURIComponent(documentId!),
        { signal },
      ),
    enabled: Boolean(documentId),
  });

export const linkedBillFilesOptions = (companyId: string, documentId?: string | null) =>
  linkedFilesOptions(companyId, 'purchase_document', documentId);

export const billFileContentOptions = (companyId: string, attachmentId: string) =>
  queryOptions({
    queryKey: [...purchaseKey(companyId), 'attachment-content', attachmentId],
    queryFn: ({ signal }) =>
      apiRequest<Blob>(path(companyId) + '/' + attachmentId + '/download', { signal, responseType: 'blob' }),
    staleTime: Infinity,
    gcTime: 0,
  });
