import React, { memo, useEffect } from 'react';
import { Microscope } from 'lucide-react';
import { CheckboxButton } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import { useBadgeRowContext, useChatContext } from '~/Providers';
import { getNormalizedConversationClassification } from '~/utils';

function DeepResearch() {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const { conversation } = useChatContext();
  const context = useBadgeRowContext();
  const { toggleState, debouncedChange } = context?.deepResearch ?? {};
  const normalizedClassification = getNormalizedConversationClassification({
    startupConfig,
    conversation,
  });
  const isProtectedB =
    normalizedClassification.classificationMode === 'protected_b' ||
    normalizedClassification.dataClassification === 'protected_b';
  const label = localize('com_ui_deep_research');

  useEffect(() => {
    if (isProtectedB && toggleState && debouncedChange) {
      debouncedChange({ value: false });
    }
  }, [debouncedChange, isProtectedB, toggleState]);

  if (!debouncedChange || startupConfig?.deepResearch?.enabled !== true) {
    return null;
  }

  if (isProtectedB) {
    return null;
  }

  return (
    <CheckboxButton
      className="max-w-fit"
      checked={toggleState === true}
      setValue={({ value }) => debouncedChange({ value: value === true })}
      label={label}
      isCheckedClassName="border-cyan-600/40 bg-cyan-500/10 hover:bg-cyan-700/10"
      icon={<Microscope className="icon-md" aria-hidden="true" />}
    />
  );
}

export default memo(DeepResearch);
