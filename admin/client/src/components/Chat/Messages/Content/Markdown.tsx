import React, { memo, useMemo } from 'react';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import supersub from 'remark-supersub';
import rehypeKatex from 'rehype-katex';
import { useRecoilValue } from 'recoil';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkDirective from 'remark-directive';
import { visit } from 'unist-util-visit';
import type { Node } from 'unist';
import type { Pluggable, PluggableList } from 'unified';
import { Citation, CompositeCitation, HighlightedText } from '~/components/Web/Citation';
import {
  mcpUIResourcePlugin,
  MCPUIResource,
  MCPUIResourceCarousel,
} from '~/components/MCPUIResource';
import { Artifact, artifactPlugin } from '~/components/Artifacts/Artifact';
import { ArtifactProvider, CodeBlockProvider } from '~/Providers';
import MarkdownErrorBoundary from './MarkdownErrorBoundary';
import { createSearchHighlightPlugin, langSubset, preprocessLaTeX } from '~/utils';
import { normalizeChatMarkdown } from '~/utils/markdown';
import { unicodeCitation } from '~/components/Web';
import SourceAnalysisCitation, {
  inferSourceAnalysisCitationDataFromMarkdown,
} from './SourceAnalysisCitation';
import type { SourceAnalysisEvidence, SourceAnalysisSource } from './SourceAnalysisCitation';
import { code, a, p, img } from './MarkdownComponents';
import store from '~/store';

type TContentProps = {
  content: string;
  isLatestMessage: boolean;
  highlightQuery?: string;
  sourceAnalysisCitationsEnabled?: boolean;
  sourceAnalysisEvidence?: SourceAnalysisEvidence[];
  sourceAnalysisSources?: SourceAnalysisSource[];
};

type MarkdownAstNode = Node & {
  value?: string;
  children?: MarkdownAstNode[];
  data?: {
    hName?: string;
    hProperties?: {
      citationNumber?: number;
    };
  };
};

type SourceAnalysisCitationComponentProps = {
  node?: {
    properties?: {
      citationNumber?: number;
    };
  };
};

const skippedCitationParents = new Set(['code', 'inlineCode', 'link', 'linkReference']);

function createSourceAnalysisCitationPlugin(maxCitationNumber: number) {
  return () => (tree: Node) => {
    if (maxCitationNumber <= 0) {
      return;
    }

    visit(tree, 'text', (node, index, parent) => {
      const textNode = node as MarkdownAstNode;
      const parentNode = parent as MarkdownAstNode | undefined;
      const originalValue = textNode.value;

      if (
        typeof originalValue !== 'string' ||
        typeof index !== 'number' ||
        !parentNode?.children ||
        skippedCitationParents.has(parentNode.type)
      ) {
        return;
      }

      const segments: MarkdownAstNode[] = [];
      const citationPattern = /\[(\d+)\]/g;
      let currentIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = citationPattern.exec(originalValue)) !== null) {
        const citationNumber = Number(match[1]);
        if (
          !Number.isInteger(citationNumber) ||
          citationNumber < 1 ||
          citationNumber > maxCitationNumber
        ) {
          continue;
        }

        if (match.index > currentIndex) {
          segments.push({
            type: 'text',
            value: originalValue.slice(currentIndex, match.index),
          });
        }

        segments.push({
          type: 'source-analysis-citation',
          data: {
            hName: 'source-analysis-citation',
            hProperties: { citationNumber },
          },
        });
        currentIndex = match.index + match[0].length;
      }

      if (segments.length === 0) {
        return;
      }

      if (currentIndex < originalValue.length) {
        segments.push({
          type: 'text',
          value: originalValue.slice(currentIndex),
        });
      }

      parentNode.children.splice(index, 1, ...segments);
      return index + segments.length;
    });
  };
}

const Markdown = memo(function Markdown({
  content = '',
  isLatestMessage,
  highlightQuery,
  sourceAnalysisCitationsEnabled = false,
  sourceAnalysisEvidence = [],
  sourceAnalysisSources = [],
}: TContentProps) {
  const LaTeXParsing = useRecoilValue<boolean>(store.LaTeXParsing);
  const isInitializing = content === '';

  const currentContent = useMemo(() => {
    if (isInitializing) {
      return '';
    }
    const normalizedContent = normalizeChatMarkdown(content);
    return LaTeXParsing ? preprocessLaTeX(normalizedContent) : normalizedContent;
  }, [content, LaTeXParsing, isInitializing]);
  const inferredSourceAnalysisCitationData = useMemo(
    () =>
      sourceAnalysisCitationsEnabled
        ? inferSourceAnalysisCitationDataFromMarkdown(currentContent)
        : { enabled: false, evidence: [], sources: [] },
    [currentContent, sourceAnalysisCitationsEnabled],
  );
  const effectiveSourceAnalysisSources =
    sourceAnalysisSources.length > 0
      ? sourceAnalysisSources
      : inferredSourceAnalysisCitationData.sources;
  const effectiveSourceAnalysisEvidence =
    sourceAnalysisEvidence.length > 0
      ? sourceAnalysisEvidence
      : inferredSourceAnalysisCitationData.evidence;

  const rehypePlugins = useMemo<PluggableList>(() => {
    const plugins: PluggableList = [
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
      plugins.push(createSearchHighlightPlugin(highlightQuery));
    }

    return plugins;
  }, [highlightQuery]);

  const remarkPlugins = useMemo<Pluggable[]>(() => {
    const plugins: Pluggable[] = [
      supersub,
      remarkGfm,
      remarkDirective,
      artifactPlugin,
      [remarkMath, { singleDollarTextMath: false }],
      unicodeCitation,
      mcpUIResourcePlugin,
    ];

    if (effectiveSourceAnalysisSources.length > 0) {
      plugins.push(createSourceAnalysisCitationPlugin(effectiveSourceAnalysisSources.length));
    }

    return plugins;
  }, [effectiveSourceAnalysisSources.length]);

  if (isInitializing) {
    return (
      <div className="absolute">
        <p className="relative">
          <span className={isLatestMessage ? 'result-thinking' : ''} />
        </p>
      </div>
    );
  }

  return (
    <MarkdownErrorBoundary content={content} codeExecution={true}>
      <ArtifactProvider>
        <CodeBlockProvider>
          <ReactMarkdown
            /** @ts-ignore */
            remarkPlugins={remarkPlugins}
            /* @ts-ignore */
            rehypePlugins={rehypePlugins}
            components={
              {
                code,
                a,
                p,
                img,
                artifact: Artifact,
                citation: Citation,
                'highlighted-text': HighlightedText,
                'composite-citation': CompositeCitation,
                'source-analysis-citation': ({ node }: SourceAnalysisCitationComponentProps) => (
                  <SourceAnalysisCitation
                    citationNumber={node?.properties?.citationNumber ?? 0}
                    evidence={effectiveSourceAnalysisEvidence}
                    sources={effectiveSourceAnalysisSources}
                  />
                ),
                'mcp-ui-resource': MCPUIResource,
                'mcp-ui-carousel': MCPUIResourceCarousel,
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
});
Markdown.displayName = 'Markdown';

export default Markdown;
