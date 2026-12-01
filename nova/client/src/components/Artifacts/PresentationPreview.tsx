import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Artifact } from '~/common';
import { useFilePreview } from '~/data-provider';
import { useShareContext } from '~/Providers';
import { dataService, PRESENTATION_PREVIEW_VERSION } from 'librechat-data-provider';
import { normalizeOfficePreviewHtml } from '~/utils/officePreview';
import { useLocalize } from '~/hooks';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_PRESENTATION_PAGES = 200;

function PresentationPage({
  pdf,
  pageNumber,
  label,
}: {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  label: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '800px 0px',
    });
    const resizeObserver = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(host);
    resizeObserver.observe(host);
    return () => {
      observer.disconnect();
      resizeObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!visible || width <= 0) {
      return;
    }
    let page: PDFPageProxy | undefined;
    let renderTask: RenderTask | undefined;
    let disposed = false;
    void pdf.getPage(pageNumber).then((nextPage) => {
      if (disposed || !canvasRef.current) {
        return;
      }
      page = nextPage;
      const baseViewport = page.getViewport({ scale: 1 });
      const pixelRatio = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (width / baseViewport.width) * pixelRatio });
      const canvas = canvasRef.current;
      const context = canvas.getContext('2d');
      if (!context) {
        return;
      }
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / pixelRatio)}px`;
      canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;
      renderTask = page.render({ canvas, canvasContext: context, viewport });
      void renderTask.promise.catch(() => undefined);
    });
    return () => {
      disposed = true;
      renderTask?.cancel();
      page?.cleanup();
    };
  }, [pageNumber, pdf, visible, width]);

  return (
    <div ref={hostRef} className="min-h-48 w-full bg-white shadow-md" data-page={pageNumber}>
      <canvas ref={canvasRef} role="img" aria-label={label} className="block max-w-full" />
    </div>
  );
}

export default function PresentationPreview({ artifact }: { artifact: Artifact }) {
  const localize = useLocalize();
  const { shareId } = useShareContext();
  const fileId = artifact.fileId;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const needsUpgrade =
    artifact.previewKind !== 'presentation-pdf' ||
    artifact.previewVersion !== PRESENTATION_PREVIEW_VERSION;
  const {
    data: startResult,
    isError: startFailed,
    isLoading: isStarting,
    isSuccess: hasStarted,
    mutate: startPreview,
  } = useMutation(() => dataService.startPresentationPreview(fileId ?? '', shareId ?? undefined));
  const shouldPoll = startResult?.status === 'pending';
  const previewQuery = useFilePreview(fileId, { enabled: !!fileId && shouldPoll }, shareId);
  const resolvedKind =
    previewQuery.data?.previewKind ?? startResult?.previewKind ?? artifact.previewKind;
  const previewUrl =
    previewQuery.data?.previewUrl ??
    (fileId && resolvedKind === 'presentation-pdf'
      ? dataService.presentationPreviewContentUrl(fileId, shareId ?? undefined)
      : undefined);

  useEffect(() => {
    if (!fileId || !needsUpgrade || isStarting || hasStarted || startFailed) {
      return;
    }
    startPreview();
  }, [fileId, hasStarted, isStarting, needsUpgrade, startFailed, startPreview]);

  useEffect(() => {
    if (!previewUrl) {
      setPdf(null);
      setLoadFailed(false);
      return;
    }
    const controller = new AbortController();
    let loadedPdf: PDFDocumentProxy | undefined;
    setPdf(null);
    setLoadFailed(false);
    void dataService
      .getPresentationPreviewContent(fileId ?? '', shareId ?? undefined, controller.signal)
      .then((data) => getDocument({ data }).promise)
      .then((document) => {
        loadedPdf = document;
        setPdf(document);
      })
      .catch(() => {
        if (controller.signal.aborted) {
          return;
        }
        setLoadFailed(true);
      });
    return () => {
      controller.abort();
      void loadedPdf?.destroy();
    };
  }, [artifact.lastUpdateTime, artifact.previewVersion, fileId, previewUrl, shareId]);

  if (!pdf || loadFailed) {
    return (
      <iframe
        title={`${localize('com_ui_preview')}: ${artifact.title}`}
        className="h-full w-full border-0"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={normalizeOfficePreviewHtml(artifact.content ?? '')}
      />
    );
  }

  const pageCount = Math.min(pdf.numPages, MAX_PRESENTATION_PAGES);
  return (
    <div className="h-full overflow-auto bg-gray-950 p-4">
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        {Array.from({ length: pageCount }, (_, index) => (
          <PresentationPage
            key={index + 1}
            pdf={pdf}
            pageNumber={index + 1}
            label={localize('com_ui_presentation_preview_slide_label', { number: index + 1 })}
          />
        ))}
        {pdf.numPages > MAX_PRESENTATION_PAGES && (
          <p className="py-4 text-center text-sm text-text-secondary">
            {localize('com_ui_presentation_preview_page_limit', { count: MAX_PRESENTATION_PAGES })}
          </p>
        )}
      </div>
    </div>
  );
}
