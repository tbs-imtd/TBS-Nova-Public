import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ComponentPropsWithoutRef, ElementType, ReactNode } from 'react';
import { codeNoExecution } from '~/components/Chat/Messages/Content/MarkdownComponents';
import MarkdownErrorBoundary from '~/components/Chat/Messages/Content/MarkdownErrorBoundary';
import { ArtifactProvider, CodeBlockProvider } from '~/Providers';
import { isSafeUrl } from '~/utils/markdown';
import { useLocalize } from '~/hooks';

type AnchorProps = ComponentPropsWithoutRef<'a'>;

function SafeAnchor({ href = '', children }: AnchorProps) {
  if (!isSafeUrl(href)) {
    return <span>{children}</span>;
  }
  const external = /^https?:/i.test(href);
  return (
    <a
      href={href}
      rel={external ? 'noopener noreferrer' : undefined}
      target={external ? '_blank' : undefined}
      referrerPolicy={external ? 'no-referrer' : undefined}
    >
      {children}
    </a>
  );
}

function SafeImage({ alt = '' }: ComponentPropsWithoutRef<'img'>) {
  const localize = useLocalize();
  return (
    <span role="img" aria-label={alt || localize('com_ui_markdown_image_blocked')}>
      [{localize('com_ui_markdown_image_blocked')}]
    </span>
  );
}

function Paragraph({ children }: { children?: ReactNode }) {
  return <p className="mb-3 whitespace-pre-wrap">{children}</p>;
}

function Table({ children }: { children?: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-max min-w-full border-collapse">{children}</table>
    </div>
  );
}

const components: Record<string, ElementType> = {
  a: SafeAnchor,
  code: codeNoExecution,
  img: SafeImage,
  p: Paragraph,
  table: Table,
};

export default function ArtifactMarkdownPreview({ content }: { content: string }) {
  return (
    <div className="h-full overflow-auto bg-surface-primary p-6 text-text-primary">
      <div className="markdown-body mx-auto max-w-5xl">
        <MarkdownErrorBoundary content={content} codeExecution={false}>
          <ArtifactProvider>
            <CodeBlockProvider>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
                {content}
              </ReactMarkdown>
            </CodeBlockProvider>
          </ArtifactProvider>
        </MarkdownErrorBoundary>
      </div>
    </div>
  );
}
