import { act, render, screen } from '@testing-library/react';
import type { Artifact } from '~/common';
import { PREVIEW_RUNTIME_HASH, SITE_NAVIGATION_MESSAGE } from '~/utils/previewRuntime';
import type { ArtifactPreviewHandle } from '../ArtifactPreview';
import { ArtifactPreview } from '../ArtifactPreview';

const mockPresentationMount = jest.fn();

jest.mock('../ArtifactMarkdownPreview', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

jest.mock('../PresentationPreview', () => ({
  __esModule: true,
  default: function MockPresentationPreview({ artifact }: { artifact: Artifact }) {
    const React = jest.requireActual<typeof import('react')>('react');
    const [mountedFileId] = React.useState(() => {
      mockPresentationMount(artifact.fileId);
      return artifact.fileId;
    });
    return <div data-testid="presentation-preview" data-file-id={mountedFileId} />;
  },
}));

jest.mock('~/components/Messages/Content/Mermaid/Mermaid', () => ({
  __esModule: true,
  default: ({ children, fillContainer }: { children: string; fillContainer?: boolean }) => (
    <div data-testid="mermaid" data-fill-container={fillContainer}>
      {children}
    </div>
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const makeArtifact = (type: string, content: string): Artifact => ({
  id: 'artifact-1',
  lastUpdateTime: 1,
  title: 'Preview file',
  type,
  content,
});

describe('ArtifactPreview', () => {
  beforeEach(() => {
    mockPresentationMount.mockClear();
  });

  test('renders Office HTML in an opaque, no-referrer iframe', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    render(
      <ArtifactPreview
        artifact={makeArtifact(
          'application/vnd.librechat.docx-preview',
          '<html><body><p>Document</p></body></html>',
        )}
        previewRef={previewRef}
      />,
    );
    const frame = screen.getByTitle('com_ui_preview: Preview file');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame).toHaveAttribute('srcdoc', expect.stringContaining("connect-src 'none'"));
  });

  test('renders Markdown and Mermaid only through local components', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    const { rerender } = render(
      <ArtifactPreview
        artifact={makeArtifact('text/markdown', '# Local')}
        previewRef={previewRef}
      />,
    );
    expect(screen.getByTestId('markdown')).toHaveTextContent('# Local');
    rerender(
      <ArtifactPreview
        artifact={makeArtifact('application/vnd.mermaid', 'flowchart TD; A-->B')}
        previewRef={previewRef}
      />,
    );
    expect(screen.getByTestId('mermaid')).toHaveTextContent('flowchart TD; A-->B');
    expect(screen.getByTestId('mermaid')).toHaveAttribute('data-fill-container', 'true');
    expect(screen.getByTestId('mermaid').parentElement).toHaveClass('overflow-auto');
  });

  test('renders edited Markdown and Mermaid content before persistence completes', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    const { rerender } = render(
      <ArtifactPreview
        artifact={makeArtifact('text/markdown', '# Original')}
        currentCode="# Edited"
        previewRef={previewRef}
      />,
    );
    expect(screen.getByTestId('markdown')).toHaveTextContent('# Edited');

    rerender(
      <ArtifactPreview
        artifact={makeArtifact('application/vnd.mermaid', 'flowchart TD; A-->B')}
        currentCode="flowchart TD; B-->C"
        previewRef={previewRef}
      />,
    );
    expect(screen.getByTestId('mermaid')).toHaveTextContent('flowchart TD; B-->C');
  });

  test.each(['text/html', 'application/vnd.code-html'])(
    'renders %s in an opaque, offline iframe',
    (type) => {
      const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
      render(
        <ArtifactPreview
          artifact={makeArtifact(
            type,
            '<button onclick="run()">Run</button><script>run()</script>',
          )}
          previewRef={previewRef}
        />,
      );
      const frame = screen.getByTitle('com_ui_preview: Preview file');
      expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
      expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
      expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
      expect(frame).toHaveAttribute('srcdoc', expect.stringContaining("connect-src 'none'"));
      expect(frame).toHaveAttribute(
        'srcdoc',
        expect.stringContaining(`script-src '${PREVIEW_RUNTIME_HASH}'`),
      );
      expect(frame).not.toHaveAttribute('srcdoc', expect.stringContaining('onclick="run()"'));
    },
  );

  test('exposes a local refresh handle', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    render(
      <ArtifactPreview
        artifact={makeArtifact(
          'application/vnd.librechat.spreadsheet-preview',
          '<html><body>Sheet</body></html>',
        )}
        previewRef={previewRef}
      />,
    );
    const first = screen.getByTitle('com_ui_preview: Preview file');
    act(() => previewRef.current?.refresh());
    expect(screen.getByTitle('com_ui_preview: Preview file')).not.toBe(first);
  });

  test('starts at the selected HTML file and handles iframe site navigation', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    const files = {
      'index.html': '<main>Home page</main><a href="about.html">About</a>',
      'about.html': '<main>About page</main>',
      'styles.css': 'main { color: navy; }',
    };
    const artifact = {
      ...makeArtifact('text/html', files['index.html']),
      site: { entryPath: 'index.html', files },
    };
    render(<ArtifactPreview artifact={artifact} previewRef={previewRef} />);

    const firstFrame = screen.getByTitle('com_ui_preview: Preview file') as HTMLIFrameElement;
    expect(firstFrame.srcdoc).toContain('Home page');

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: firstFrame.contentWindow,
          data: { type: SITE_NAVIGATION_MESSAGE, href: 'about.html' },
        }),
      );
    });

    expect(
      (screen.getByTitle('com_ui_preview: Preview file') as HTMLIFrameElement).srcdoc,
    ).toContain('About page');
  });

  test('resets the site entry page when switching HTML artifacts', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    const files = {
      'index.html': '<main>Home page</main>',
      'about.html': '<main>About page</main>',
    };
    const first = {
      ...makeArtifact('text/html', files['index.html']),
      id: 'home-artifact',
      site: { entryPath: 'index.html', files },
    };
    const { rerender } = render(<ArtifactPreview artifact={first} previewRef={previewRef} />);

    rerender(
      <ArtifactPreview
        artifact={{
          ...first,
          id: 'about-artifact',
          content: files['about.html'],
          site: { entryPath: 'about.html', files },
        }}
        previewRef={previewRef}
      />,
    );

    expect(
      (screen.getByTitle('com_ui_preview: Preview file') as HTMLIFrameElement).srcdoc,
    ).toContain('About page');
  });

  test('remounts presentation state when switching artifact files', () => {
    const previewRef = { current: undefined as ArtifactPreviewHandle | undefined };
    const firstArtifact = {
      ...makeArtifact('application/vnd.librechat.presentation-preview', '<p>First</p>'),
      id: 'artifact-1',
      fileId: 'file-1',
    };
    const { rerender } = render(
      <ArtifactPreview artifact={firstArtifact} previewRef={previewRef} />,
    );

    rerender(
      <ArtifactPreview
        artifact={{ ...firstArtifact, id: 'artifact-2', fileId: 'file-2' }}
        previewRef={previewRef}
      />,
    );

    expect(mockPresentationMount).toHaveBeenNthCalledWith(1, 'file-1');
    expect(mockPresentationMount).toHaveBeenNthCalledWith(2, 'file-2');
  });
});
