import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { usePreferences } from '../../preferences/AppPreferences';

const PdfPreview = lazy(() => import('./PdfPreview'));

export function DocumentPreview({ blob, fileName }: { blob: Blob; fileName: string }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => locale === 'bn-BD' ? bn : en;
  const [zoom, setZoom] = useState(100);
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState(false);
  useEffect(() => {
    if (!blob.type.startsWith('image/')) return;
    const url = URL.createObjectURL(blob);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  return (
    <div className="min-w-0 space-y-2">
      <p className="break-all text-sm font-medium text-ql-ink">{fileName}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" aria-label={L('Zoom out', 'ছোট করুন')} disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>−</button>
        <output className="ql-num text-sm text-ql-ink">{zoom}%</output>
        <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" aria-label={L('Zoom in', 'বড় করুন')} disabled={zoom >= 200} onClick={() => setZoom(zoom + 25)}>+</button>
      </div>
      {blob.type === 'application/pdf' ? (
        <Suspense fallback={<div className="ql-skeleton h-48 rounded-ql-card" aria-busy="true" />}>
          <PdfPreview blob={blob} zoom={zoom} />
        </Suspense>
      ) : (
        <div className="max-h-[65vh] overflow-auto rounded-ql-control border border-ql-border bg-ql-surface-muted p-2">
          {imageError ? <p role="alert" className="text-sm text-ql-ink">{L('This image could not be displayed.', 'ছবিটি দেখানো যায়নি।')}</p> : imageUrl && (
            <img src={imageUrl} alt={fileName} style={{ width: zoom + '%' }} className="block h-auto max-w-none" onError={() => setImageError(true)} />
          )}
        </div>
      )}
    </div>
  );
}

export function SplitPdfCodingPane({ preview, children }: { preview: ReactNode; children: ReactNode }) {
  const { locale } = usePreferences();
  return (
    <div className="grid min-w-0 items-start gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <aside aria-label={locale === 'bn-BD' ? 'বিলের নথি' : 'Bill source document'} className="ql-card min-w-0 space-y-2 p-3 xl:sticky xl:top-14">
        {preview}
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
