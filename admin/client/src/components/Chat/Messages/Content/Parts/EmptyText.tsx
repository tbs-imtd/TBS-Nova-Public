import { memo } from 'react';
import { useLocalize } from '~/hooks';
import NovaStarIcon from './NovaStarIcon';

/** Thinking indicator — shown while waiting for the first streaming token */
const EmptyTextPart = memo(() => {
  const localize = useLocalize();
  return (
    <div className="text-message flex min-h-[20px] items-center gap-1.5 overflow-visible">
      <NovaStarIcon size={14} className="nova-spin text-text-secondary" />
      <span className="thinking-shimmer-text">{localize('com_ui_thinking')}</span>
    </div>
  );
});

export default EmptyTextPart;
