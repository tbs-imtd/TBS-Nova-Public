import { memo, useCallback } from 'react';
import { Globe } from 'lucide-react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { useLocalize } from '~/hooks';
import store from '~/store';
import ComposerSelectionChip from './ComposerSelectionChip';

function PendingWebSearchChip({ conversationId }: { conversationId: string }) {
  const localize = useLocalize();
  const isPending = useRecoilValue(store.pendingWebSearchByConvoId(conversationId));
  const setIsPending = useSetRecoilState(store.pendingWebSearchByConvoId(conversationId));

  const remove = useCallback(() => {
    setIsPending(false);
  }, [setIsPending]);

  if (!isPending) {
    return null;
  }

  return (
    <ComposerSelectionChip
      role="listitem"
      tone="intent"
      icon={<Globe className="h-3.5 w-3.5" />}
      label={localize('com_ui_web_search')}
      removeLabel={localize('com_ui_remove_web_search')}
      onRemove={remove}
    />
  );
}

export default memo(PendingWebSearchChip);
