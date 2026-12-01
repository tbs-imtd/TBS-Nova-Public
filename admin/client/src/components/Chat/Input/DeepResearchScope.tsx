import { memo, useEffect, useMemo } from 'react';
import { BookOpen, FileText, Globe2, MapPinned, SlidersHorizontal } from 'lucide-react';
import { useRecoilState, useRecoilValue } from 'recoil';
import type { KnowledgeBase } from 'librechat-data-provider';
import { useChatContext } from '~/Providers';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn, getNormalizedConversationClassification } from '~/utils';
import store from '~/store';

const modeLabelKeys = {
  lite: 'com_ui_deep_research_mode_lite',
  default: 'com_ui_deep_research_mode_default',
  full: 'com_ui_deep_research_mode_full',
} as const;

const sourceProfileLabelKeys = {
  broad: 'com_ui_deep_research_source_profile_broad',
  canada_first: 'com_ui_deep_research_source_profile_canada_first',
} as const;

const countSelectedKnowledgeBases = (items: KnowledgeBase[]): number =>
  items.reduce((count, item) => {
    if (item.filters && item.filters.length > 0) {
      return count + countSelectedKnowledgeBases(item.filters);
    }
    return item.checked ? count + 1 : count;
  }, 0);

function DeepResearchScope() {
  const localize = useLocalize();
  const { files, conversation } = useChatContext();
  const { data: startupConfig } = useGetStartupConfig();
  const [deepResearch, setDeepResearch] = useRecoilState(store.deepResearch);
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const [includeWeb, setIncludeWeb] = useRecoilState(store.deepResearchIncludeWeb);
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });
  const isProtectedB =
    normalizedClassification.classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b';
  const enabled = startupConfig?.deepResearch?.enabled === true;

  const fileCount = useMemo(
    () =>
      new Set(
        Array.from(files.values())
          .map((file) => file.file_id)
          .filter(Boolean),
      ).size,
    [files],
  );
  const knowledgeBaseCount = useMemo(
    () => countSelectedKnowledgeBases(knowledgeBases ?? []),
    [knowledgeBases],
  );
  const deepResearchMode = startupConfig?.deepResearch?.defaultMode ?? 'full';
  const sourceProfile = startupConfig?.deepResearch?.sourceProfile ?? 'canada_first';

  useEffect(() => {
    if ((!enabled || isProtectedB) && deepResearch) {
      setDeepResearch(false);
    }
  }, [deepResearch, enabled, isProtectedB, setDeepResearch]);

  if (!deepResearch || !enabled || isProtectedB) {
    return null;
  }

  return (
    <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
      <span className="font-medium text-text-primary">{localize('com_ui_deep_research')}</span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        <span>{localize(modeLabelKeys[deepResearchMode])}</span>
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <MapPinned className="size-3.5" aria-hidden="true" />
        <span>{localize(sourceProfileLabelKeys[sourceProfile])}</span>
      </span>
      <button
        type="button"
        aria-pressed={includeWeb}
        aria-label={localize('com_ui_deep_research_web_source_toggle')}
        onClick={() => setIncludeWeb((value) => !value)}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-medium transition-colors',
          includeWeb
            ? 'border-blue-400 bg-blue-50 text-blue-800 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
            : 'border-border-medium bg-surface-secondary text-text-secondary',
        )}
      >
        <Globe2 className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_deep_research_web_source')}</span>
      </button>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <FileText className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_deep_research_file_sources', { 0: fileCount })}</span>
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <BookOpen className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_deep_research_kb_sources', { 0: knowledgeBaseCount })}</span>
      </span>
    </div>
  );
}

export default memo(DeepResearchScope);
