import { memo } from 'react';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import supersub from 'remark-supersub';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import type { PluggableList } from 'unified';
import { code, codeNoExecution, a, p, img, table } from './MarkdownComponents';
import { CodeBlockProvider, ArtifactProvider } from '~/Providers';
import MarkdownErrorBoundary from './MarkdownErrorBoundary';
import { createSearchHighlightPlugin, langSubset } from '~/utils';
import { normalizeChatMarkdown } from '~/utils/markdown';

const MarkdownLite = memo(
  ({
    content = '',
    codeExecution = true,
    highlightQuery,
  }: {
    content?: string;
    codeExecution?: boolean;
    highlightQuery?: string;
  }) => {
    const rehypePlugins: PluggableList = [
      [rehypeKatex],
      [
        rehypeHighlight,
        {
          detect: true,
          ignoreMissing: true,
          subset: langSubset,
        },
      ],
    ];

    if (highlightQuery) {
      rehypePlugins.push(createSearchHighlightPlugin(highlightQuery));
    }

    const currentContent = normalizeChatMarkdown(content);

    return (
      <MarkdownErrorBoundary content={currentContent} codeExecution={codeExecution}>
        <ArtifactProvider>
          <CodeBlockProvider>
            <ReactMarkdown
              remarkPlugins={[
                /** @ts-ignore */
                supersub,
                remarkGfm,
                [remarkMath, { singleDollarTextMath: false }],
              ]}
              /** @ts-ignore */
              rehypePlugins={rehypePlugins}
              components={
                {
                  code: codeExecution ? code : codeNoExecution,
                  a,
                  p,
                  img,
                  table,
                } as {
                  [nodeType: string]: React.ElementType;
                }
              }
            >
              {currentContent}
            </ReactMarkdown>
          </CodeBlockProvider>
        </ArtifactProvider>
      </MarkdownErrorBoundary>
    );
  },
);

export default MarkdownLite;
