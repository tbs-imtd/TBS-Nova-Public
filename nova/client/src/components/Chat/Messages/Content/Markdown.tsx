import React, { memo, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { visit } from 'unist-util-visit';
import type { Node } from 'unist';
import type { PluggableList } from 'unified';
import type { ElementType } from 'react';
import { getMarkdownComponents, getRehypePlugins, getRemarkPlugins } from './markdownConfig';
import MarkdownErrorBoundary from './MarkdownErrorBoundary';
import MarkdownBlocks from './MarkdownBlocks';
import { createSearchHighlightPlugin, preprocessLaTeX } from '~/utils';
import { normalizeChatMarkdown } from '~/utils/markdown';
import SourceAnalysisCitation, {
  inferSourceAnalysisCitationDataFromMarkdown,
} from './SourceAnalysisCitation';
import type { SourceAnalysisEvidence, SourceAnalysisSource } from './SourceAnalysisCitation';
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
const emptySourceAnalysisEvidence: SourceAnalysisEvidence[] = [];
const emptySourceAnalysisSources: SourceAnalysisSource[] = [];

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
  sourceAnalysisEvidence = emptySourceAnalysisEvidence,
  sourceAnalysisSources = emptySourceAnalysisSources,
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
        : {
            enabled: false,
            evidence: emptySourceAnalysisEvidence,
            sources: emptySourceAnalysisSources,
          },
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
    const plugins = [...getRehypePlugins()];

    if (highlightQuery) {
      plugins.push(createSearchHighlightPlugin(highlightQuery));
    }

    return plugins;
  }, [highlightQuery]);

  const remarkPlugins = useMemo<PluggableList>(() => {
    const plugins = [...getRemarkPlugins()];

    if (effectiveSourceAnalysisSources.length > 0) {
      plugins.push(createSourceAnalysisCitationPlugin(effectiveSourceAnalysisSources.length));
    }

    return plugins;
  }, [effectiveSourceAnalysisSources.length]);
  const markdownComponents = useMemo<{ [nodeType: string]: ElementType }>(
    () => ({
      ...getMarkdownComponents(),
      'source-analysis-citation': ({ node }: SourceAnalysisCitationComponentProps) => (
        <SourceAnalysisCitation
          citationNumber={node?.properties?.citationNumber ?? 0}
          evidence={effectiveSourceAnalysisEvidence}
          sources={effectiveSourceAnalysisSources}
        />
      ),
    }),
    [effectiveSourceAnalysisEvidence, effectiveSourceAnalysisSources],
  );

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
      <MarkdownBlocks
        content={currentContent}
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={markdownComponents}
      />
    </MarkdownErrorBoundary>
  );
});
Markdown.displayName = 'Markdown';

export default Markdown;
