import { useMemo, memo } from 'react';
import * as Ariakit from '@ariakit/react';
import { BookOpen } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { getConfigDefaults } from 'librechat-data-provider';
import type { KnowledgeBase, TConversation } from 'librechat-data-provider';
import RecursiveFiltering from '~/components/SidePanel/Knowledgebases/RecursiveFiltering';
import useKnowledgeBasePersistence from '~/hooks/Nav/useKnowledgeBasePersistence';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const countSelected = (items: KnowledgeBase[]): number => {
  let count = 0;
  for (const item of items) {
    if (item.filters && item.filters.length > 0) {
      count += countSelected(item.filters);
    } else if (item.checked) {
      count += 1;
    }
  }
  return count;
};

type KnowledgeBaseButtonProps = {
  conversation: Pick<TConversation, 'conversationId' | 'agent_id'> | null | undefined;
  disabled?: boolean;
};

function KnowledgeBaseButton({ conversation, disabled = false }: KnowledgeBaseButtonProps) {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? getConfigDefaults().interface,
    [startupConfig],
  );
  const knowledgeBasesEnabled = interfaceConfig.knowledgeBases !== false;
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);
  const menuStore = Ariakit.useMenuStore({ focusLoop: true });
  const isOpen = menuStore.useState('open');

  const selectedCount = useMemo(() => countSelected(knowledgeBases ?? []), [knowledgeBases]);

  if (!knowledgeBasesEnabled || knowledgeBases.length === 0) {
    return null;
  }

  return (
    <Ariakit.MenuProvider store={menuStore}>
      <TooltipAnchor
        description={localize('com_sidepanel_attach_knowledgebases')}
        disabled={disabled || isOpen}
        render={
          <Ariakit.MenuButton
            disabled={disabled}
            aria-label={localize('com_sidepanel_attach_knowledgebases')}
            className={cn(
              'relative flex size-9 items-center justify-center rounded-full p-1 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
              isOpen && 'bg-surface-hover',
              disabled && 'cursor-not-allowed opacity-50',
            )}
          >
            <BookOpen className="size-5" aria-hidden="true" />
            {selectedCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-gc-navy text-[10px] font-semibold text-white">
                {selectedCount}
              </span>
            )}
          </Ariakit.MenuButton>
        }
      />
      <Ariakit.Menu
        portal={true}
        gutter={8}
        modal={true}
        unmountOnHide={true}
        aria-label={localize('com_sidepanel_attach_knowledgebases')}
        className="popover-ui z-[70] flex w-64 flex-col"
      >
        <div className="mb-1 border-b border-border-medium pb-1.5">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_sidepanel_attach_knowledgebases')}
          </span>
        </div>
        <ul className="max-h-60 overflow-y-auto">
          {knowledgeBases.map((kb) => (
            <RecursiveFiltering key={kb.id} data={kb} onCheck={handleCheck} />
          ))}
        </ul>
      </Ariakit.Menu>
    </Ariakit.MenuProvider>
  );
}

export default memo(KnowledgeBaseButton);
