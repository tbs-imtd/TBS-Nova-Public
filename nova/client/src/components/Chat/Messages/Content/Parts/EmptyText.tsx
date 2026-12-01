import { memo } from 'react';
import { useGuardrailPreparation } from '~/store/guardrailPreparation';
import { useMessageContext } from '~/Providers/MessageContext';
import GuardrailPreparationStatus from './GuardrailPreparationStatus';
import NovaStarIcon from './NovaStarIcon';
import { useLocalize } from '~/hooks';

/**
 * Thinking indicator, shown while waiting for the first streaming token, or the safety
 * preparation status of a large context while it is checked before first use.
 */
const EmptyTextPart = memo(() => {
  const localize = useLocalize();
  const { conversationId } = useMessageContext();
  const preparation = useGuardrailPreparation(conversationId);
  if (preparation) {
    return <GuardrailPreparationStatus progress={preparation} />;
  }
  return (
    <div className="text-message flex min-h-[20px] items-center gap-1.5 overflow-visible">
      <NovaStarIcon size={14} className="nova-spin text-text-secondary" />
      <span className="thinking-shimmer-text">{localize('com_ui_thinking')}</span>
    </div>
  );
});

export default EmptyTextPart;
