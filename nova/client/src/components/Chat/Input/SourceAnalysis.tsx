import React, { memo, useEffect } from 'react';
import { ShieldCheck } from 'lucide-react';
import { CheckboxButton } from '@librechat/client';
import { useRecoilState } from 'recoil';
import { useChatContext } from '~/Providers';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { getNormalizedConversationClassification } from '~/utils';
import store from '~/store';

function SourceAnalysis() {
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const { data: startupConfig } = useGetStartupConfig();
  const [sourceAnalysis, setSourceAnalysis] = useRecoilState(store.sourceAnalysis);
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });
  const isProtectedB =
    normalizedClassification.classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b';
  const enabled = startupConfig?.protectedBResearch?.enabled === true;
  const label = localize('com_ui_source_analysis');

  useEffect(() => {
    if ((!isProtectedB || !enabled) && sourceAnalysis) {
      setSourceAnalysis(false);
    }
  }, [enabled, isProtectedB, setSourceAnalysis, sourceAnalysis]);

  if (!enabled || !isProtectedB) {
    return null;
  }

  return (
    <CheckboxButton
      className="max-w-fit"
      checked={sourceAnalysis}
      setValue={({ value }) => setSourceAnalysis(value === true)}
      label={label}
      title={label}
      isCheckedClassName="border-emerald-600/40 bg-emerald-500/10 hover:bg-emerald-700/10"
      icon={<ShieldCheck className="icon-md" aria-hidden="true" />}
    />
  );
}

export default memo(SourceAnalysis);
