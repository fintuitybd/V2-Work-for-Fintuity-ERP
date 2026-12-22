import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { usePreferences } from '../../preferences/AppPreferences';

export default function PdfPreview({ blob, zoom }: { blob: Blob; zoom: number }) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => locale === 'bn-BD' ? bn : en;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [failed, setFailed] = useState(false);
  const [rendered, setRendered] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    let loading: PDFDocumentLoadingTask | undefined;
    void (async () => {
      try {
        const [bytes, pdfjs, worker] = await Promise.all([
          blob.arrayBuffer(),
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        ]);
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        loading = pdfjs.getDocument({ data: bytes, enableXfa: false, useWasm: false });
        const result = await loading.promise;
        if (active) setPdf(result);
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      void loading?.destroy().catch(() => undefined);
    };
  }, [blob]);

  useEffect(() => {
    if (!pdf || !canvas.current || !viewportRef.current) return;
    let active = true;
    let render: RenderTask | undefined;
    const node = canvas.current;
    const container = viewportRef.current;
    const redraw = () => {
      render?.cancel();
      void pdf.getPage(pageNumber).then(async (page) => {
        if (!active) return;
        render?.cancel();
        const fit = Math.max(1, container.clientWidth - 16) / page.getViewport({ scale: 1 }).width;
        const scale = fit * zoom / 100;
        const display = page.getViewport({ scale });
        const pixelRatio = Math.min(devicePixelRatio, 2, 4096 / display.width, 4096 / display.height);
        const viewport = page.getViewport({ scale: scale * pixelRatio });
        node.style.width = display.width + 'px';
        node.style.height = display.height + 'px';
        node.width = Math.ceil(viewport.width);
        node.height = Math.ceil(viewport.height);
        render = page.render({ canvas: node, viewport });
        await render.promise;
        if (active) setRendered(true);
      }).catch((error: unknown) => {
        if (active && (error as Error).name !== 'RenderingCancelledException') setFailed(true);
      });
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(container);
    return () => {
      active = false;
      observer.disconnect();
      render?.cancel();
    };
  }, [pdf, pageNumber, zoom]);

  if (failed) return <p role="alert" className="text-sm text-ql-ink">{L('This PDF could not be displayed.', 'PDF ফাইলটি দেখানো যায়নি।')}</p>;
  return (
    <div className="min-w-0 space-y-2">
      {pdf && pdf.numPages > 1 && <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" disabled={pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)}>{L('Previous page', 'আগের পৃষ্ঠা')}</button>
        <output className="ql-num text-sm">{pageNumber} / {pdf.numPages}</output>
        <button type="button" className="ql-btn ql-btn-secondary ql-btn-sm" disabled={pageNumber >= pdf.numPages} onClick={() => setPageNumber(pageNumber + 1)}>{L('Next page', 'পরের পৃষ্ঠা')}</button>
      </div>}
      {!rendered && <div className="ql-skeleton h-48 rounded-ql-card" aria-busy="true" />}
      <div ref={viewportRef} className="max-h-[65vh] overflow-auto rounded-ql-control border border-ql-border bg-ql-surface-muted p-2">
        <canvas ref={canvas} width={0} height={0} role="img" aria-label={L('Bill PDF page', 'বিলের পিডিএফ পৃষ্ঠা')} className="block" />
      </div>
    </div>
  );
}
