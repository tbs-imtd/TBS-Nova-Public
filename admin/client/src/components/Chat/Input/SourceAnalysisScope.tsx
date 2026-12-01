import { memo, useEffect, useMemo } from 'react';
import { BookOpen, FileText, Globe2, ShieldCheck } from 'lucide-react';
import { useRecoilState, useRecoilValue } from 'recoil';
import type { KnowledgeBase } from 'librechat-data-provider';
import { useChatContext } from '~/Providers';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { getNormalizedConversationClassification } from '~/utils';
import store from '~/store';

const countSelectedKnowledgeBases = (items: KnowledgeBase[]): number =>
  items.reduce((count, item) => {
    if (item.filters && item.filters.length > 0) {
      return count + countSelectedKnowledgeBases(item.filters);
    }
    return item.checked ? count + 1 : count;
  }, 0);

function SourceAnalysisScope() {
  const localize = useLocalize();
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
  const sourceCount = fileCount + knowledgeBaseCount;
  const enabled = startupConfig?.protectedBResearch?.enabled === true;
  const unavailable = !enabled || !isProtectedB || sourceCount === 0;

  useEffect(() => {
    if (unavailable && sourceAnalysis) {
      setSourceAnalysis(false);
    }
  }, [setSourceAnalysis, sourceAnalysis, unavailable]);

  if (!sourceAnalysis || unavailable) {
    return null;
  }

  return (
    <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
      <span className="font-medium text-text-primary">{localize('com_ui_source_analysis')}</span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_protected_b')}</span>
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 font-medium text-emerald-800 dark:text-emerald-200">
        <Globe2 className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_web_off')}</span>
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <FileText className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_file_sources', { 0: fileCount })}</span>
      </span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border-medium bg-surface-secondary px-2.5 font-medium">
        <BookOpen className="size-3.5" aria-hidden="true" />
        <span>{localize('com_ui_source_analysis_kb_sources', { 0: knowledgeBaseCount })}</span>
      </span>
    </div>
  );
}

export default memo(SourceAnalysisScope);
