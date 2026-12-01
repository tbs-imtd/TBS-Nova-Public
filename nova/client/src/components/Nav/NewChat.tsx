import React, { useCallback } from 'react';
import { QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import { TooltipAnchor, MobileSidebar, Sidebar, Button } from '@librechat/client';
import { Plus } from 'lucide-react';
import { CLOSE_SIDEBAR_ID, OPEN_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import { useLocalize, useNewConvo } from '~/hooks';
import { clearMessagesCache, cn } from '~/utils';
import store from '~/store';

export default function NewChat({
  index = 0,
  toggleNav,
  subHeaders,
  isSmallScreen,
  isCompactHeight = false,
}: {
  index?: number;
  toggleNav: () => void;
  isSmallScreen?: boolean;
  isCompactHeight?: boolean;
  subHeaders?: React.ReactNode;
}) {
  const queryClient = useQueryClient();
  /** Note: this component needs an explicit index passed if using more than one */
  const { newConversation: newConvo } = useNewConvo(index);
  const localize = useLocalize();
  const { conversation } = store.useCreateConversationAtom(index);
  const newChatButtonSize = (() => {
    if (isSmallScreen) {
      return 'h-14 px-3';
    }

    if (isCompactHeight) {
      return 'h-9 px-3';
    }

    return 'h-10 px-3.5';
  })();

  const handleToggleNav = useCallback(() => {
    toggleNav();
    // Delay focus until after the sidebar animation completes (200ms)
    setTimeout(() => {
      document.getElementById(OPEN_SIDEBAR_ID)?.focus();
    }, 250);
  }, [toggleNav]);

  const clickHandler = useCallback(() => {
    clearMessagesCache(queryClient, conversation?.conversationId);
    queryClient.invalidateQueries([QueryKeys.messages]);
    newConvo();
    if (isSmallScreen) {
      toggleNav();
    }
  }, [queryClient, conversation, newConvo, toggleNav, isSmallScreen]);

  return (
    <div className={cn('sticky left-0 right-0 top-0 z-50', isCompactHeight ? 'pt-2' : 'pt-3.5')}>
      {isSmallScreen && (
        <div className="flex items-center justify-between px-2">
          <TooltipAnchor
            description={localize('com_nav_close_sidebar')}
            render={
              <Button
                id={CLOSE_SIDEBAR_ID}
                size="icon"
                variant="outline"
                data-testid="close-sidebar-button"
                aria-label={localize('com_nav_close_sidebar')}
                aria-expanded={true}
                className="rounded-full border-none bg-transparent duration-0 hover:bg-surface-hover"
                onClick={handleToggleNav}
              >
                <Sidebar aria-hidden="true" className="max-md:hidden" />
                <MobileSidebar
                  aria-hidden="true"
                  className="icon-lg m-1 inline-flex items-center justify-center md:hidden"
                />
              </Button>
            }
          />
        </div>
      )}
      <div className="pb-0.5 last:pb-0" style={{ transform: 'none' }}>
        <div className={cn('flex items-center', isCompactHeight ? 'my-1' : 'my-2')}>
          {/* Tour anchor: primary new chat action. */}
          <button
            type="button"
            data-testid="nav-new-chat-button"
            data-tour="new-chat"
            onClick={clickHandler}
            className={cn(
              'new-chat-btn-primary group flex w-full min-w-0 items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-200',
              newChatButtonSize,
            )}
            aria-label={localize('com_ui_new_chat')}
          >
            <Plus className="h-5 w-5 flex-shrink-0 text-white" aria-hidden="true" />
            <span className="overflow-hidden text-ellipsis whitespace-nowrap text-sm font-medium text-white">
              {localize('com_ui_new_chat')}
            </span>
          </button>
        </div>
      </div>
      {subHeaders != null ? subHeaders : null}
    </div>
  );
}
