import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { apiErrorMessage, ErrorBanner } from '../setup/setupUi';
import { BILL_FILE_ACCEPT, BILL_FILE_LIMIT, getBillFileType, uploadBillFile, type BillAttachment } from './billAttachments';
import { purchaseKey } from './purchaseWorkspace';

export function BillUploadZone({
  companyId, onUploaded, disabled = false, onUploadPending,
}: {
  companyId: string;
  onUploaded: (attachment: BillAttachment) => void;
  disabled?: boolean;
  onUploadPending?: (pending: boolean) => void;
}) {
  const { locale } = usePreferences();
  const client = useQueryClient();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: ({ file, mimeType }: { file: File; mimeType: string }) => uploadBillFile(companyId, file, mimeType),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [...purchaseKey(companyId), 'attachments', 'inbox'] });
    },
    onSettled: () => {
      pending.current = false;
    },
  });

  const select = (files: FileList | File[]) => {
    if (pending.current || disabled || files.length === 0) return;
    upload.reset();
    setLastFile(null);
    setInvalid(null);
    if (files.length !== 1) {
      setInvalid(L('Choose one file at a time.', 'একবারে একটি ফাইল নির্বাচন করুন।'));
      return;
    }
    const file = files[0]!;
    const mimeType = getBillFileType(file);
    if (!mimeType || !file.size || file.size > BILL_FILE_LIMIT) {
      setInvalid(L('Choose a PDF, PNG, or JPEG up to 15 MiB.', 'সর্বোচ্চ ১৫ MiB আকারের PDF, PNG বা JPEG নির্বাচন করুন।'));
      return;
    }
    pending.current = true;
    setLastFile(file);
    onUploadPending?.(true);
    upload.mutate({ file, mimeType }, {
      onSuccess: ({ attachment }) => onUploaded(attachment),
      onSettled: () => onUploadPending?.(false),
    });
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-3 rounded-ql-control border border-dashed border-ql-border-strong bg-ql-surface-muted p-3"
        onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
        onDrop={(event) => { event.preventDefault(); select(event.dataTransfer.files); }}>
        <input ref={input} type="file" className="hidden" accept={BILL_FILE_ACCEPT} onChange={(event) => {
          if (event.target.files) select(event.target.files);
          event.target.value = '';
        }} />
        <button type="button" className="ql-btn ql-btn-secondary" disabled={disabled || upload.isPending} onClick={() => input.current?.click()}>
          <Upload size={15} aria-hidden="true" />{L('Choose PDF or image', 'PDF বা ছবি নির্বাচন করুন')}
        </button>
        <p role="status" className="text-xs text-ql-ink-muted">
          {upload.isPending ? L('Uploading to the vault…', 'ভল্টে আপলোড হচ্ছে…') : L('Or drop a file here · 15 MiB max', 'অথবা এখানে ফাইল ফেলুন · সর্বোচ্চ ১৫ MiB')}
        </p>
      </div>
      {invalid && <ErrorBanner message={invalid} locale={locale} />}
      {upload.error && <div className="space-y-2">
        <ErrorBanner message={apiErrorMessage(upload.error, locale)} locale={locale} />
        {lastFile && <button type="button" className="ql-btn ql-btn-secondary" onClick={() => select([lastFile])}>{L('Retry upload', 'আবার আপলোড করুন')}</button>}
      </div>}
    </div>
  );
}
