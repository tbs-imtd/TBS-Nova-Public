import { useMemo } from 'react';
import { TAttachment, Tools, SearchResultData } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';

interface FileSource {
  fileId: string;
  fileName: string;
  citationUrl?: string;
  citationTitle?: string;
  language?: string;
  pages?: number[];
  relevance?: number;
  pageRelevance?: Record<string, number>;
  metadata?: any;
}

interface DeduplicatedSource {
  fileId: string;
  fileName: string;
  citationUrl?: string;
  citationTitle?: string;
  language?: string;
  pages: number[];
  relevance: number;
  pageRelevance: Record<string, number>;
  metadata?: any;
}

/**
 * Hook that creates a map of turn numbers to SearchResultData from web search and agent file search attachments
 * @param attachments Array of attachment metadata
 * @returns A map of turn numbers to their corresponding search result data
 */
export function useSearchResultsByTurn(attachments?: TAttachment[]) {
  const localize = useLocalize();
  const searchResultsByTurn = useMemo(() => {
    const turnMap: { [key: string]: SearchResultData } = {};
    let agentFileSearchTurn = 0;

    attachments?.forEach((attachment) => {
      // Handle web search attachments (existing functionality)
      if (attachment.type === Tools.web_search && attachment[Tools.web_search]) {
        const searchData = attachment[Tools.web_search];
        if (searchData && typeof searchData.turn === 'number') {
          turnMap[searchData.turn.toString()] = searchData;
        }
      }

      // Handle agent file search attachments (following web search pattern)
      if (attachment.type === Tools.file_search && attachment[Tools.file_search]) {
        const sources = attachment[Tools.file_search].sources ?? [];

        // Deduplicate sources by fileId and merge pages
        const deduplicatedSources = new Map<string, DeduplicatedSource>();

        sources.forEach((source: FileSource) => {
          const fileId = source.fileId;
          if (deduplicatedSources.has(fileId)) {
            // Merge pages for the same file
            const existing = deduplicatedSources.get(fileId);
            if (existing) {
              const existingPages = existing.pages || [];
              const newPages = source.pages || [];
              const allPages = [...existingPages, ...newPages];
              // Remove duplicates and sort
              const uniquePages = [...new Set(allPages)].sort((a, b) => a - b);

              // Merge page relevance mappings
              const existingPageRelevance = existing.pageRelevance || {};
              const newPageRelevance = source.pageRelevance || {};
              const mergedPageRelevance = { ...existingPageRelevance, ...newPageRelevance };

              existing.pages = uniquePages;
              existing.relevance = Math.max(existing.relevance || 0, source.relevance || 0);
              existing.pageRelevance = mergedPageRelevance;
              existing.citationUrl =
                existing.citationUrl ||
                source.citationUrl ||
                source.metadata?.canonicalUrl ||
                undefined;
              existing.citationTitle =
                existing.citationTitle ||
                source.citationTitle ||
                source.metadata?.citationTitle ||
                undefined;
              existing.language = existing.language || source.language || source.metadata?.language;
              existing.metadata = {
                ...existing.metadata,
                ...(source.metadata ?? {}),
              };
            }
          } else {
            deduplicatedSources.set(fileId, {
              fileId: source.fileId,
              fileName: source.fileName,
              citationUrl: source.citationUrl || source.metadata?.canonicalUrl,
              citationTitle: source.citationTitle || source.metadata?.citationTitle,
              language: source.language || source.metadata?.language,
              pages: source.pages || [],
              relevance: source.relevance || 0.5,
              pageRelevance: source.pageRelevance || {},
              metadata: source.metadata,
            });
          }
        });

        // Convert agent file sources to SearchResultData format
        const agentSearchData: SearchResultData = {
          turn: agentFileSearchTurn,
          organic: [], // Agent file search doesn't have organic web results
          topStories: [], // No top stories for file search
          images: [], // No images for file search
          references: Array.from(deduplicatedSources.values()).map((source) => {
            const citationUrl = source.citationUrl || source.metadata?.canonicalUrl;
            const hasCitationUrl =
              typeof citationUrl === 'string' &&
              (citationUrl.startsWith('https://') || citationUrl.startsWith('http://'));
            const displayTitle =
              source.citationTitle || source.metadata?.citationTitle || source.fileName;

            return {
              title: displayTitle || localize('com_file_unknown'),
              link: hasCitationUrl ? citationUrl : `#file-${source.fileId}`,
              attribution: displayTitle || localize('com_file_unknown'),
              snippet:
                source.pages && source.pages.length > 0
                  ? localize('com_file_pages', { pages: source.pages.join(', ') })
                  : '',
              type: 'file' as const,
              fileId: source.fileId,
              fileName: source.fileName,
              pages: source.pages,
              pageRelevance: source.pageRelevance,
              metadata: source.metadata,
            } as any;
          }),
        };

        turnMap[agentFileSearchTurn.toString()] = agentSearchData;
        agentFileSearchTurn++;
      }
    });

    return turnMap;
  }, [attachments, localize]);

  return searchResultsByTurn;
}
