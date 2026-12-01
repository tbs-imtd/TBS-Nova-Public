import { memo, useCallback, lazy, Suspense } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRecoilValue } from 'recoil';
import { GraduationCap, ListChecks, SquarePen } from 'lucide-react';
import { QueryKeys } from 'librechat-data-provider';
import { Skeleton, Sidebar, Button, TooltipAnchor } from '@librechat/client';
import { useLocation, useNavigate } from 'react-router-dom';
import type { NavLink } from '~/common';
import { OPEN_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import { markSkillsLibraryEntryIntent } from '~/components/Tour/registry/skillsLibrary';
import { useActivePanel, resolveActivePanel, DEFAULT_PANEL } from '~/Providers';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize, useNewConvo } from '~/hooks';
import { clearMessagesCache, cn } from '~/utils';
import store from '~/store';

const AccountSettings = lazy(() => import('~/components/Nav/AccountSettings'));

const CommandCenterButton = memo(function CommandCenterButton() {
  const localize = useLocalize();
  const location = useLocation();
  const navigate = useNavigate();
  const { setActive } = useActivePanel();
  const isActive = location.pathname.startsWith('/command-center');

  return (
    <TooltipAnchor
      side="right"
      description={localize('com_ui_command_center')}
      render={
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize('com_ui_command_center')}
          aria-current={isActive ? 'page' : undefined}
          data-testid="command-center-button"
          className={cn(
            'h-9 w-9 rounded-lg',
            isActive ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary',
          )}
          onClick={() => {
            setActive(DEFAULT_PANEL);
            navigate('/command-center');
          }}
        >
          <ListChecks className="h-5 w-5" aria-hidden="true" />
        </Button>
      }
    />
  );
});

const LearningHubButton = memo(function LearningHubButton() {
  const localize = useLocalize();
  const location = useLocation();
  const navigate = useNavigate();
  const isActive =
    location.pathname.startsWith('/d/learn') || location.pathname.startsWith('/d/faq');

  return (
    <TooltipAnchor
      side="right"
      description={localize('com_ui_learning_academy_title')}
      render={
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize('com_ui_learning_academy_title')}
          aria-current={isActive ? 'page' : undefined}
          data-testid="learning-hub-button"
          className={cn(
            'h-9 w-9 rounded-lg',
            isActive ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary',
          )}
          onClick={() => navigate('/d/learn')}
        >
          <GraduationCap className="h-5 w-5" aria-hidden="true" />
        </Button>
      }
    />
  );
});

const NewChatButton = memo(function NewChatButton({
  setActive,
}: {
  setActive: (id: string) => void;
}) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { newConversation } = useNewConvo();
  const conversation = useRecoilValue(store.conversationByIndex(0));
  const switchToHistory = useRecoilValue(store.newChatSwitchToHistory);

  const handleClick = useCallback(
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
    <TooltipAnchor
      side="right"
      description={localize('com_ui_new_chat')}
      render={
        <a
          href="/c/new"
          data-testid="new-chat-button"
          aria-label={localize('com_ui_new_chat')}
          className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-surface-hover"
          onClick={handleClick}
        >
          <SquarePen className="h-5 w-5 text-text-primary" />
        </a>
      }
    />
  );
});

const CollapsedBrandExpandButton = memo(function CollapsedBrandExpandButton({
  onExpand,
}: {
  onExpand?: () => void;
}) {
  const localize = useLocalize();

  return (
    <TooltipAnchor
      side="right"
      description={localize('com_nav_open_sidebar')}
      render={
        <Button
          id={OPEN_SIDEBAR_ID}
          data-testid="sidebar-brand-logo"
          size="icon"
          variant="ghost"
          aria-label={localize('com_nav_open_sidebar')}
          aria-expanded={false}
          className="group h-9 w-9 rounded-lg"
          onClick={onExpand}
        >
          <img
            src="/assets/tbs-nova_star.svg"
            alt=""
            aria-hidden="true"
            className="h-7 w-7 group-hover:hidden group-focus-visible:hidden dark:hidden"
          />
          <img
            src="/assets/tbs-nova_star.svg"
            alt=""
            aria-hidden="true"
            className="hidden h-7 w-7 brightness-0 invert group-hover:hidden group-focus-visible:hidden dark:block dark:group-hover:hidden dark:group-focus-visible:hidden"
          />
          <Sidebar
            aria-hidden="true"
            className="hidden h-5 w-5 text-text-primary group-hover:block group-focus-visible:block"
          />
        </Button>
      }
    />
  );
});

const NavIconButton = memo(function NavIconButton({
  link,
  isActive,
  expanded,
  setActive,
  onExpand,
  onCollapse,
}: {
  link: NavLink;
  isActive: boolean;
  expanded: boolean;
  setActive: (id: string) => void;
  onExpand?: () => void;
  onCollapse?: () => void;
}) {
  const localize = useLocalize();

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (link.onClick) {
        link.onClick(e);
        return;
      }
      if (link.id === 'skills' && (!isActive || !expanded)) {
        markSkillsLibraryEntryIntent();
      }
      if (isActive && expanded) {
        onCollapse?.();
        return;
      }
      if (!isActive) {
        setActive(link.id);
      }
      if (!expanded) {
        onExpand?.();
      }
    },
    [link, isActive, setActive, expanded, onExpand, onCollapse],
  );

  return (
    <TooltipAnchor
      description={localize(link.title)}
      side="right"
      render={
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize(link.title)}
          aria-pressed={isActive}
          className={cn(
            'h-9 w-9 rounded-lg',
            isActive ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary',
          )}
          onClick={handleClick}
        >
          <link.icon className="h-5 w-5" aria-hidden="true" />
        </Button>
      }
    />
  );
});

function ExpandedPanel({
  links,
  expanded = true,
  onCollapse,
  onExpand,
}: {
  links: NavLink[];
  expanded?: boolean;
  onCollapse?: () => void;
  onExpand?: () => void;
}) {
  const { active, setActive } = useActivePanel();
  const location = useLocation();
  const effectiveActive = resolveActivePanel(active, links);
  const isCommandCenter = location.pathname.startsWith('/command-center');
  const showCollapsedHeaderActions = !expanded;
  const { data: startupConfig } = useGetStartupConfig({ refetchInterval: 30_000 });

  return (
    <div
      data-tour-anchor="navigation"
      className={cn(
        'flex h-full w-[52px] flex-shrink-0 flex-col items-center gap-1 border-r border-border-light bg-surface-primary-alt px-2',
        expanded ? 'pb-2 pt-0' : 'py-2',
      )}
    >
      {showCollapsedHeaderActions && <CollapsedBrandExpandButton onExpand={onExpand} />}
      <div className={expanded ? 'mt-1' : 'mt-2'}>
        <NewChatButton setActive={setActive} />
      </div>
      <div className="flex flex-col gap-1 overflow-y-auto">
        {startupConfig?.commandCenter?.enabled === true && <CommandCenterButton />}
        {links.map((link) => (
          <NavIconButton
            key={link.id}
            link={link}
            isActive={!isCommandCenter && link.id === effectiveActive}
            expanded={expanded ?? true}
            setActive={setActive}
            onExpand={onExpand}
            onCollapse={onCollapse}
          />
        ))}
      </div>

      <div className="mt-auto flex flex-col gap-1">
        <LearningHubButton />
        <Suspense fallback={<Skeleton className="h-9 w-9 rounded-lg" />}>
          <AccountSettings isCompactHeight variant="icon" />
        </Suspense>
      </div>
    </div>
  );
}

export default memo(ExpandedPanel);
