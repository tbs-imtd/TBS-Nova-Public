import { memo, useEffect, useMemo } from 'react';
import { BookOpen, FileText, Globe2, MapPinned, SlidersHorizontal } from 'lucide-react';
import { useRecoilState, useRecoilValue } from 'recoil';
import { useChatContext } from '~/Providers';
import { useOnboardingTour } from '~/components/Tour';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import {
  cn,
  getModelSpec,
  countSelectedKnowledgeBases,
  getNormalizedConversationClassification,
} from '~/utils';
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

function DeepResearchScope() {
  const localize = useLocalize();
  const { setTourAvailability } = useOnboardingTour();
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
  const modelSpec = getModelSpec({ specName: conversation?.spec, startupConfig });
  const enabled =
    startupConfig?.deepResearch?.enabled === true && modelSpec?.deepResearch !== false;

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
  const scopeAvailable = deepResearch && enabled && !isProtectedB;

  useEffect(() => {
    if (!scopeAvailable) {
      return;
    }

    setTourAvailability('deep-research-setup', { available: true });
    return () => setTourAvailability('deep-research-setup', null);
  }, [scopeAvailable, setTourAvailability]);

  useEffect(() => {
    if ((!enabled || isProtectedB) && deepResearch) {
      setDeepResearch(false);
    }
  }, [deepResearch, enabled, isProtectedB, setDeepResearch]);

  if (!scopeAvailable) {
    return null;
  }

  return (
    <div
      data-tour-anchor="deep-research-scope"
      className="mx-3 mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
    >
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
        data-tour-anchor="deep-research-web"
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
      <span
        data-tour-anchor="deep-research-sources"
        className="inline-flex flex-wrap items-center gap-2"
      >
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
          <FileText className="size-3.5" aria-hidden="true" />
          <span>{localize('com_ui_deep_research_file_sources', { 0: fileCount })}</span>
        </span>
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
          <BookOpen className="size-3.5" aria-hidden="true" />
          <span>{localize('com_ui_deep_research_kb_sources', { 0: knowledgeBaseCount })}</span>
        </span>
      </span>
    </div>
  );
}

export default memo(DeepResearchScope);
