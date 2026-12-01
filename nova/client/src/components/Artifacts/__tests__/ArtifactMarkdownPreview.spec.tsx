import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import ArtifactMarkdownPreview from '../ArtifactMarkdownPreview';

jest.mock('~/components/Chat/Messages/Content/MarkdownComponents', () => ({
  codeNoExecution: ({ className, children }: { className?: string; children: string }) => (
    <code className={className} data-testid="code-block">
      {children}
    </code>
  ),
}));

jest.mock('~/components/Chat/Messages/Content/MarkdownErrorBoundary', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

jest.mock('~/Providers', () => ({
  ArtifactProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  CodeBlockProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('ArtifactMarkdownPreview', () => {
  test('renders GFM locally while blocking raw HTML and remote images', () => {
    const { container } = render(
      <ArtifactMarkdownPreview
        content={
          '# Report\n\n- [x] Done\n\n![secret](https://external.example/image.png)\n\n<script>alert(1)</script>'
        }
      />,
    );
    expect(screen.getByRole('heading', { name: 'Report' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByText('[com_ui_markdown_image_blocked]')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });

  test('marks Mermaid fences for the no-execution Mermaid component', () => {
    render(<ArtifactMarkdownPreview content={'```mermaid-js\nflowchart TD; A-->B\n```'} />);
    expect(screen.getByTestId('code-block')).toHaveClass('language-mermaid-js');
  });

  test('hardens explicit external links and rejects active URLs', () => {
    const { container } = render(
      <ArtifactMarkdownPreview
        content={'[Safe](https://example.com) [Unsafe](javascript:alert(1))'}
      />,
    );
    const safe = screen.getByRole('link', { name: 'Safe' });
    expect(safe).toHaveAttribute('rel', 'noopener noreferrer');
    expect(safe).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
  });
});
