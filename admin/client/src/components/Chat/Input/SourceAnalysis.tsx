import React, { memo, useEffect, useMemo } from 'react';
import { ShieldCheck } from 'lucide-react';
import { CheckboxButton } from '@librechat/client';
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

function SourceAnalysis() {
  const localize = useLocalize();
  const { files, conversation } = useChatContext();
  const { data: startupConfig } = useGetStartupConfig();
  const knowledgeBases = useRecoilValue(store.knowledgeBasesState);
  const [sourceAnalysis, setSourceAnalysis] = useRecoilState(store.sourceAnalysis);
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
  const disabled = sourceCount === 0;
  const label = localize('com_ui_source_analysis');

  useEffect(() => {
    if ((!isProtectedB || !enabled || disabled) && sourceAnalysis) {
      setSourceAnalysis(false);
    }
  }, [disabled, enabled, isProtectedB, setSourceAnalysis, sourceAnalysis]);

  if (!enabled || !isProtectedB) {
    return null;
  }

  return (
    <CheckboxButton
      className="max-w-fit"
      checked={sourceAnalysis}
      disabled={disabled}
      setValue={({ value }) => setSourceAnalysis(value === true)}
      label={label}
      title={disabled ? localize('com_ui_source_analysis_requires_sources') : label}
      isCheckedClassName="border-emerald-600/40 bg-emerald-500/10 hover:bg-emerald-700/10"
      icon={<ShieldCheck className="icon-md" aria-hidden="true" />}
    />
  );
}

export default memo(SourceAnalysis);
