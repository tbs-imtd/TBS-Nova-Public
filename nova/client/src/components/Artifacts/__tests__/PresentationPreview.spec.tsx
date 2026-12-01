import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { Artifact } from '~/common';
import PresentationPreview from '../PresentationPreview';

const mockUseFilePreview = jest.fn();
const mockGetDocument = jest.fn();
const mockStartPresentationPreview = jest.fn();
const mockGetPresentationPreviewContent = jest.fn();

jest.mock('librechat-data-provider', () => ({
  PRESENTATION_PREVIEW_VERSION: 1,
  dataService: {
    startPresentationPreview: (...args: unknown[]) => mockStartPresentationPreview(...args),
    getPresentationPreviewContent: (...args: unknown[]) =>
      mockGetPresentationPreviewContent(...args),
    presentationPreviewContentUrl: (fileId: string) =>
      `/api/files/${fileId}/presentation-preview/content`,
  },
}));

jest.mock('~/data-provider', () => ({
  useFilePreview: (...args: unknown[]) => mockUseFilePreview(...args),
}));

jest.mock('~/Providers', () => ({
  useShareContext: () => ({ shareId: undefined }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { count?: number }) =>
    values?.count ? `${key}:${values.count}` : key,
}));

jest.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: (...args: unknown[]) => mockGetDocument(...args),
}));

jest.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => 'local-pdf-worker.mjs', {
  virtual: true,
});

class MockIntersectionObserver {
  observe = jest.fn();
  disconnect = jest.fn();
}

class MockResizeObserver {
  observe = jest.fn();
  disconnect = jest.fn();
}

const renderPreview = (artifact: Artifact) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PresentationPreview artifact={artifact} />
    </QueryClientProvider>,
  );
};

describe('PresentationPreview', () => {
  beforeAll(() => {
    global.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;
    global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseFilePreview.mockReturnValue({ data: undefined });
    mockGetPresentationPreviewContent.mockResolvedValue(new ArrayBuffer(8));
  });

  test('starts a lazy upgrade and keeps the text-card fallback while it is pending', async () => {
    mockStartPresentationPreview.mockResolvedValue({
      status: 'pending',
      previewKind: 'html',
    });

    renderPreview({
      id: 'artifact-1',
      fileId: 'file-1',
      title: 'Deck',
      type: 'application/vnd.librechat.presentation-preview',
      content: '<p>Fallback slide</p>',
      lastUpdateTime: 1,
    });

    expect(screen.getByTitle('com_ui_preview: Deck')).toHaveAttribute(
      'srcdoc',
      expect.stringContaining('Fallback slide'),
    );
    await waitFor(() =>
      expect(mockStartPresentationPreview).toHaveBeenCalledWith('file-1', undefined),
    );
  });

  test('does not retry a failed lazy upgrade until the preview is explicitly refreshed', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockStartPresentationPreview.mockRejectedValue(new Error('preview unavailable'));

    renderPreview({
      id: 'artifact-1',
      fileId: 'file-1',
      title: 'Deck',
      type: 'application/vnd.librechat.presentation-preview',
      content: '<p>Fallback slide</p>',
      lastUpdateTime: 1,
    });

    await waitFor(() => expect(consoleError).toHaveBeenCalled());
    expect(mockStartPresentationPreview).toHaveBeenCalledTimes(1);
    expect(screen.getByTitle('com_ui_preview: Deck')).toBeInTheDocument();
    consoleError.mockRestore();
  });

  test('loads local PDF.js pages continuously and caps the inline view at 200 pages', async () => {
    const destroy = jest.fn().mockResolvedValue(undefined);
    const pdf = { numPages: 201, destroy, getPage: jest.fn() };
    mockGetDocument.mockReturnValue({ promise: Promise.resolve(pdf) });
    mockUseFilePreview.mockReturnValue({
      data: {
        status: 'ready',
        previewKind: 'presentation-pdf',
        previewVersion: 1,
        previewUrl: '/api/files/file-1/presentation-preview/content',
      },
    });
    renderPreview({
      id: 'artifact-1',
      fileId: 'file-1',
      title: 'Deck',
      type: 'application/vnd.librechat.presentation-preview',
      content: '<p>Fallback slide</p>',
      previewKind: 'presentation-pdf',
      previewVersion: 1,
      lastUpdateTime: 1,
    });

    await waitFor(() => expect(document.querySelectorAll('[data-page]')).toHaveLength(200));
    expect(screen.getByText('com_ui_presentation_preview_page_limit:200')).toBeInTheDocument();
    expect(mockGetPresentationPreviewContent).toHaveBeenCalledWith(
      'file-1',
      undefined,
      expect.any(AbortSignal),
    );
  });
});
