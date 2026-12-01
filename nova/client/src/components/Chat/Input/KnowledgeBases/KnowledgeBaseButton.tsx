import { useMemo, memo } from 'react';
import { BookOpen } from 'lucide-react';
import * as Ariakit from '@ariakit/react';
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
  variant?: 'icon' | 'menu';
};

export function KnowledgeBaseMenuContent({
  conversation,
  showHeader = true,
}: Pick<KnowledgeBaseButtonProps, 'conversation'> & { showHeader?: boolean }) {
  const localize = useLocalize();
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);

  return (
    <>
      {showHeader && (
        <div className="mb-1 border-b border-border-medium pb-1.5">
          <span className="text-xs font-medium text-text-secondary">
            {localize('com_sidepanel_attach_knowledgebases')}
          </span>
        </div>
      )}
      <ul className="max-h-60 overflow-y-auto">
        {knowledgeBases.map((kb) => (
          <RecursiveFiltering key={kb.id} data={kb} onCheck={handleCheck} />
        ))}
      </ul>
    </>
  );
}

function KnowledgeBaseButton({
  conversation,
  disabled = false,
  variant = 'icon',
}: KnowledgeBaseButtonProps) {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? getConfigDefaults().interface,
    [startupConfig],
  );
  const knowledgeBasesEnabled = interfaceConfig.knowledgeBases !== false;
  const { knowledgeBases, handleCheck } = useKnowledgeBasePersistence(conversation);
  const menuStore = Ariakit.useMenuStore({
    focusLoop: true,
    placement: variant === 'menu' ? 'right-start' : 'bottom-start',
  });
  const isOpen = menuStore.useState('open');

  const selectedCount = useMemo(() => countSelected(knowledgeBases ?? []), [knowledgeBases]);

  if (!knowledgeBasesEnabled || knowledgeBases.length === 0) {
    return null;
  }

  const menuButton = (
    <Ariakit.MenuButton
      disabled={disabled}
      aria-label={localize('com_sidepanel_attach_knowledgebases')}
      className={cn(
        variant === 'menu'
          ? 'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-text-primary outline-none transition-colors hover:bg-surface-hover data-[active-item]:bg-surface-hover'
          : 'relative flex size-9 items-center justify-center rounded-full p-1 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
        isOpen && 'bg-surface-hover',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <BookOpen className={variant === 'menu' ? 'size-5 shrink-0' : 'size-5'} aria-hidden="true" />
      {variant === 'menu' && (
        <span className="flex min-w-0 flex-1 items-baseline gap-3">
          <span className="shrink-0 font-medium">
            {localize('com_sidepanel_attach_knowledgebases')}
          </span>
          <span className="truncate text-xs text-text-secondary">
            {localize('com_ui_attach_knowledge_description')}
          </span>
        </span>
      )}
      {selectedCount > 0 && (
        <span
          className={cn(
            'flex size-4 items-center justify-center rounded-full bg-gc-navy text-[10px] font-semibold text-white',
            variant === 'icon' && 'absolute -right-0.5 -top-0.5',
          )}
        >
          {selectedCount}
        </span>
      )}
    </Ariakit.MenuButton>
  );

  return (
    <Ariakit.MenuProvider store={menuStore}>
      {variant === 'icon' ? (
        <TooltipAnchor
          description={localize('com_sidepanel_attach_knowledgebases')}
          disabled={disabled || isOpen}
          render={menuButton}
        />
      ) : (
        menuButton
      )}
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
