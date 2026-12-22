import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { BillAttachmentPreview } from '../purchases/BillAttachmentPreview';
import { linkedFilesOptions } from '../purchases/billAttachments';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';

export function SourceAttachments({
  companyId,
  entityType,
  documentId,
}: {
  companyId: string;
  entityType: 'journal' | 'sales_document' | 'purchase_document';
  documentId: string;
}) {
  const { locale } = usePreferences();
  const [activeId, setActiveId] = useState<string>();
  const files = useQuery(linkedFilesOptions(companyId, entityType, documentId));
  const attachments = files.data?.attachments ?? [];
  const active = attachments.find(({ id }) => id === activeId) ?? attachments[0];

  if (files.isError) {
    return (
      <ErrorBanner
        locale={locale}
        message={apiErrorMessage(files.error, locale)}
        onRetry={() => void files.refetch()}
      />
    );
  }
  if (files.isPending) return <div className="ql-skeleton h-36 w-full" aria-busy="true" />;

  return (
    <section className="mt-4 space-y-3" aria-label={localized(locale, 'Source attachments', 'উৎস সংযুক্তি')}>
      {attachments.length === 0 ? (
        <p className="text-ql-ink-muted">
          {localized(locale, 'No files linked to this source document.', 'এই উৎস নথিতে কোনো ফাইল সংযুক্ত নেই।')}
        </p>
      ) : (
        <>
          <label className="block">
            {localized(locale, 'Source attachment', 'উৎস সংযুক্তি')}
            <select
              className="ql-select mt-1 w-full"
              value={active?.id}
              onChange={(event) => setActiveId(event.target.value)}
            >
              {attachments.map(({ id, fileName }) => (
                <option key={id} value={id}>
                  {fileName}
                </option>
              ))}
            </select>
          </label>
          {active ? <BillAttachmentPreview companyId={companyId} attachment={active} /> : null}
        </>
      )}
    </section>
  );
}
