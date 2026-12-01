import { memo, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRecoilValue } from 'recoil';
import { QueryKeys } from 'librechat-data-provider';
import { Sidebar as SidebarIcon, Button, TooltipAnchor } from '@librechat/client';
import { CLOSE_SIDEBAR_ID, OPEN_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import { DEFAULT_PANEL, useActivePanel } from '~/Providers/ActivePanelContext';
import { useLocalize, useLogoPaths, useNewConvo } from '~/hooks';
import { clearMessagesCache } from '~/utils';
import store from '~/store';

function PaneHeader({ onCollapse }: { onCollapse: () => void }) {
  const localize = useLocalize();
  const { wordmarkText } = useLogoPaths();
  const queryClient = useQueryClient();
  const { newConversation } = useNewConvo();
  const conversation = useRecoilValue(store.conversationByIndex(0));
  const switchToHistory = useRecoilValue(store.newChatSwitchToHistory);
  const { setActive } = useActivePanel();

  const handleCollapse = useCallback(() => {
    onCollapse();
    setTimeout(() => {
      document.getElementById(OPEN_SIDEBAR_ID)?.focus();
    }, 250);
  }, [onCollapse]);

  const handleLogoClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.button === 0 && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        clearMessagesCache(queryClient, conversation?.conversationId);
        queryClient.invalidateQueries([QueryKeys.messages]);
        newConversation();
        if (switchToHistory) {
          setActive(DEFAULT_PANEL);
        }
      }
    },
    [queryClient, conversation?.conversationId, newConversation, switchToHistory, setActive],
  );

  return (
    <div
      data-testid="sidebar-pane-header"
      className="flex h-[52px] flex-shrink-0 items-start gap-2 border-b border-border-light bg-surface-primary-alt px-2 py-2"
    >
      <TooltipAnchor
        side="bottom"
        description={localize('com_ui_new_chat')}
        render={
          <a
            href="/c/new"
            data-testid="sidebar-pane-brand-logo"
            aria-label={localize('com_ui_new_chat')}
            className="flex h-9 min-w-0 flex-1 items-center gap-3 rounded-lg px-1 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
            onClick={handleLogoClick}
          >
            <img
              src="/assets/tbs-nova_star.svg"
              alt=""
              aria-hidden="true"
              className="h-7 w-7 flex-shrink-0 dark:hidden"
            />
            <img
              src="/assets/tbs-nova_star.svg"
              alt=""
              aria-hidden="true"
              className="hidden h-7 w-7 flex-shrink-0 brightness-0 invert dark:block"
            />
            <img
              src={wordmarkText}
              alt=""
              aria-hidden="true"
              className="h-7 min-w-0 max-w-full dark:hidden"
            />
            <img
              src={wordmarkText}
              alt=""
              aria-hidden="true"
              className="hidden h-7 min-w-0 max-w-full brightness-0 invert dark:block"
            />
          </a>
        }
      />
      <TooltipAnchor
        side="bottom"
        description={localize('com_nav_close_sidebar')}
        render={
          <Button
            id={CLOSE_SIDEBAR_ID}
            data-testid="close-sidebar-button"
            size="icon"
            variant="ghost"
            aria-label={localize('com_nav_close_sidebar')}
            aria-expanded={true}
            className="h-9 w-9 flex-shrink-0 rounded-lg"
            onClick={handleCollapse}
          >
            <SidebarIcon aria-hidden="true" className="h-5 w-5 text-text-primary" />
          </Button>
        }
      />
    </div>
  );
}

export default memo(PaneHeader);
