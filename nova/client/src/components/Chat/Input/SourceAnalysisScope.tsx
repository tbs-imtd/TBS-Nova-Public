import { memo, useEffect, useMemo } from 'react';
import { BookOpen, FileText, Globe2, ShieldCheck } from 'lucide-react';
import { useRecoilState, useRecoilValue } from 'recoil';
import { useChatContext } from '~/Providers';
import { useOnboardingTour } from '~/components/Tour';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { countSelectedKnowledgeBases, getNormalizedConversationClassification } from '~/utils';
import store from '~/store';

function SourceAnalysisScope() {
  const localize = useLocalize();
  const { setTourAvailability } = useOnboardingTour();
  const { files, conversation } = useChatContext();
  const { data: startupConfig } = useGetStartupConfig();
  const [sourceAnalysis, setSourceAnalysis] = useRecoilState(store.sourceAnalysis);
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });
  const isProtectedB =
    normalizedClassification.classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b';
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
  const enabled = startupConfig?.protectedBResearch?.enabled === true;
  const unavailable = !enabled || !isProtectedB;
  const scopeAvailable = sourceAnalysis && !unavailable;

  useEffect(() => {
    if (!scopeAvailable) {
      return;
    }

    setTourAvailability('source-analysis-setup', { available: true });
    return () => setTourAvailability('source-analysis-setup', null);
  }, [scopeAvailable, setTourAvailability]);

  useEffect(() => {
    if (unavailable && sourceAnalysis) {
      setSourceAnalysis(false);
    }
  }, [setSourceAnalysis, sourceAnalysis, unavailable]);

  if (!scopeAvailable) {
    return null;
  }

  return (
    <div
      data-tour-anchor="source-analysis-scope"
      className="mx-3 mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary"
    >
      <span className="font-medium text-text-primary">{localize('com_ui_source_analysis')}</span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_protected_b')}</span>
      </span>
      <span
        data-tour-anchor="source-analysis-web-off"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 font-medium text-emerald-800 dark:text-emerald-200"
      >
        <Globe2 className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_web_off')}</span>
      </span>
      <span
        data-tour-anchor="source-analysis-sources"
        className="inline-flex flex-wrap items-center gap-2"
      >
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
          <FileText className="size-3.5" aria-hidden="true" />
          <span>{localize('com_ui_source_analysis_file_sources', { 0: fileCount })}</span>
        </span>
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
          <BookOpen className="size-3.5" aria-hidden="true" />
          <span>{localize('com_ui_source_analysis_kb_sources', { 0: knowledgeBaseCount })}</span>
        </span>
      </span>
    </div>
  );
}

export default memo(SourceAnalysisScope);
