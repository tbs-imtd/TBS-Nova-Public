import { useMemo } from 'react';
import { Tools } from 'librechat-data-provider';
import type { SearchResultData, TAttachment, ValidSource } from 'librechat-data-provider';
import { StackedFavicons } from '~/components/Web/Sources';
import { useSearchContext } from '~/Providers';
import ProgressText from './ProgressText';
import { useLocalize } from '~/hooks';

type ProgressKeys =
  | 'com_ui_web_searching'
  | 'com_ui_web_searching_again'
  | 'com_ui_web_search_processing'
  | 'com_ui_web_search_reading'
  | 'com_ui_web_searched';

type WebSearchAttachment = TAttachment & {
  [Tools.web_search]?: SearchResultData;
};

const sourceBadgeLabelKeys = {
  official_gc: 'com_ui_source_badge_official_gc',
  canadian_public_sector: 'com_ui_source_badge_canadian_public_sector',
  external: 'com_ui_source_badge_external',
  unknown: 'com_ui_source_badge_unknown',
} as const;

const sourceBadgeClassNames = {
  official_gc:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
  canadian_public_sector:
    'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200',
  external: 'border-border-medium bg-surface-secondary text-text-secondary',
  unknown: 'border-border-medium bg-surface-secondary text-text-secondary',
} as const;

const getSources = (data?: SearchResultData): ValidSource[] => [
  ...(data?.organic ?? []),
  ...(data?.topStories ?? []),
];

const getAttachmentSearchData = (attachments?: TAttachment[]) =>
  (attachments ?? [])
    .map((attachment) => (attachment as WebSearchAttachment)[Tools.web_search])
    .find((data): data is SearchResultData => data != null);

const getFallbackSearchData = (searchResults?: Record<string, SearchResultData>) => {
  if (!searchResults) {
    return undefined;
  }

  const firstKey = Object.keys(searchResults).sort((a, b) => Number(a) - Number(b))[0];
  return firstKey ? searchResults[firstKey] : undefined;
};

export default function WebSearch({
  initialProgress: progress = 0.1,
  isSubmitting,
  isLast,
  output,
  attachments,
}: {
  isLast?: boolean;
  isSubmitting: boolean;
  output?: string | null;
  initialProgress: number;
  attachments?: TAttachment[];
}) {
  const localize = useLocalize();
  const { searchResults } = useSearchContext();
  const error = typeof output === 'string' && output.toLowerCase().includes('error processing');
  const cancelled = (!isSubmitting && progress < 1) || error === true;

  const complete = progress === 1 && !isSubmitting;
  const finalizing = isSubmitting && isLast && progress === 1;
  const ownSearchData = useMemo(
    () => getAttachmentSearchData(attachments) ?? getFallbackSearchData(searchResults),
    [attachments, searchResults],
  );
  const processedSources = useMemo(() => {
    const sources = getSources(ownSearchData);
    if (complete || finalizing) {
      return sources;
    }
    return sources.filter((source) => source.processed === true);
  }, [complete, finalizing, ownSearchData]);
  const turns = useMemo(() => {
    if (ownSearchData?.turn != null) {
      return ownSearchData.turn + 1;
    }
    return 0;
  }, [ownSearchData?.turn]);

  const clampedProgress = useMemo(() => {
    return Math.min(progress, 0.99);
  }, [progress]);

  const showSources = processedSources.length > 0;
  const progressText = useMemo(() => {
    let text: ProgressKeys = turns > 1 ? 'com_ui_web_searching_again' : 'com_ui_web_searching';
    if (complete) {
      text = 'com_ui_web_searched';
    } else if (finalizing) {
      text = 'com_ui_web_search_reading';
    } else if (showSources) {
      text = 'com_ui_web_search_processing';
    }
    return localize(text);
  }, [complete, finalizing, localize, showSources, turns]);

  if (cancelled) {
    return null;
  }
  return (
    <>
      <div className="relative my-1 flex min-h-5 shrink-0 items-center gap-2">
        {showSources && (
          <div className="mr-1.5">
            <StackedFavicons sources={processedSources} start={-5} />
          </div>
        )}
        <ProgressText
          finishedText=""
          hasInput={false}
          error={cancelled}
          isExpanded={false}
          progress={clampedProgress}
          inProgressText={progressText}
          density="compact"
          textClassName="truncate text-[13px] text-text-secondary"
          iconClassName="text-text-tertiary"
        />
      </div>
      {complete && processedSources.length > 0 && (
        <div className="ml-6 flex flex-wrap gap-2">
          {processedSources.map((source) => (
            <a
              key={source.link}
              href={source.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 text-xs text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
            >
              {source.sourceBadge ? (
                <span
                  className={`rounded-full border px-1.5 py-0.5 text-[10px] no-underline ${sourceBadgeClassNames[source.sourceBadge]}`}
                >
                  {localize(sourceBadgeLabelKeys[source.sourceBadge])}
                </span>
              ) : null}
              <span className="truncate">{source.title || source.link}</span>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
