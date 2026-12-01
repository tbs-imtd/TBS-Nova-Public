import React, { memo, useCallback, useMemo, useState } from 'react';
import * as Menu from '@ariakit/react/menu';
import { DropdownPopup, Skeleton, useToastContext } from '@librechat/client';
import { Ellipsis, LayoutGrid, Pin, PinOff, Plus } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Constants,
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
  LocalStorageKeys,
  Permissions,
  PermissionTypes,
  QueryKeys,
} from 'librechat-data-provider';

import type t from 'librechat-data-provider';

import {
  useAgentCategories,
  useFavorites,
  useHasAccess,
  useLocalize,
  useNewConvo,
  useShowMarketplace,
} from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import { useSidebarAgentsQuery } from '~/data-provider/Agents';
import { cn, isProtectedBAgent, renderAgentAvatar } from '~/utils';
import store from '~/store';

type AgentGroups = {
  pinned: t.SidebarAgent[];
  recent: t.SidebarAgent[];
};

function getLocalizedAgentName(agent: t.SidebarAgent, lang: string) {
  const isFrench = lang.toLowerCase().startsWith('fr');
  if (isFrench) {
    return agent.name_fr || agent.name_en || agent.name || '';
  }
  return agent.name_en || agent.name_fr || agent.name || '';
}

const AgentLauncherSkeleton = () => (
  <div className="flex h-9 items-center gap-2 rounded-md px-2">
    <Skeleton className="h-6 w-6 rounded-full" />
    <Skeleton className="h-3.5 w-28" />
  </div>
);

type AgentRowProps = {
  agent: t.SidebarAgent;
  agentName: string;
  isActive: boolean;
  isPinned: boolean;
  categories: ReturnType<typeof useAgentCategories>['categories'];
  onLaunch: () => void;
  onTogglePin: () => void;
};

const AgentRow = memo(
  ({ agent, agentName, isActive, isPinned, categories, onLaunch, onTogglePin }: AgentRowProps) => {
    const localize = useLocalize();
    const [isPopoverActive, setIsPopoverActive] = useState(false);
    const menuId = React.useId();
    const dropdownItems = [
      {
        label: isPinned ? localize('com_ui_unpin') : localize('com_ui_pin'),
        onClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          onTogglePin();
          setIsPopoverActive(false);
        },
        icon: isPinned ? (
          <PinOff className="h-4 w-4 text-text-secondary" />
        ) : (
          <Pin className="h-4 w-4 text-text-secondary" />
        ),
      },
    ];

    return (
      <div
        role="button"
        tabIndex={0}
        data-testid="launcher-agent-item"
        onClick={onLaunch}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onLaunch();
          }
        }}
        aria-label={agentName}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'group relative flex h-9 w-full items-center gap-2.5 rounded-md px-2 pr-10 text-left text-sm text-text-primary outline-none transition-colors',
          'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
          isActive
            ? 'bg-surface-active-alt shadow-[inset_0_0_0_1px_rgba(38,55,74,0.08)] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-0.5 before:rounded-full before:bg-gc-navy dark:before:bg-white'
            : 'hover:bg-surface-hover',
          isPopoverActive ? 'bg-surface-hover' : '',
        )}
      >
        <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
          {renderAgentAvatar(agent, { size: 'icon', categories })}
        </span>
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] leading-5">{agentName}</span>
        {isPinned && (
          <Pin className="h-3.5 w-3.5 flex-shrink-0 text-text-tertiary" aria-hidden="true" />
        )}
        <div
          className={cn(
            'absolute right-1.5 flex items-center',
            isPopoverActive
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100',
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <DropdownPopup
            portal={true}
            mountByState={true}
            isOpen={isPopoverActive}
            setIsOpen={setIsPopoverActive}
            className="z-[125]"
            trigger={
              <Menu.MenuButton
                className={cn(
                  'inline-flex h-7 w-7 items-center justify-center rounded-md border-none p-0 text-sm font-medium ring-ring-primary transition-all duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50',
                  isPopoverActive
                    ? 'opacity-100'
                    : 'opacity-0 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[open]:opacity-100',
                )}
                aria-label={localize('com_nav_convo_menu_options')}
                data-testid={`launcher-agent-options-${agent.id}`}
                onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                  e.stopPropagation();
                }}
                onKeyDown={(e: React.KeyboardEvent<HTMLButtonElement>) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                  }
                }}
              >
                <Ellipsis className="icon-md text-text-secondary" aria-hidden={true} />
              </Menu.MenuButton>
            }
            items={dropdownItems}
            menuId={menuId}
          />
        </div>
      </div>
    );
  },
);

AgentRow.displayName = 'AgentRow';

function AgentsLauncherPanel() {
  const lang = useRecoilValue(store.lang);
  const localize = useLocalize();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { newConversation } = useNewConvo();
  const { showToast } = useToastContext();
  const { categories } = useAgentCategories();
  const { favorites, toggleFavoriteAgent } = useFavorites();
  const { data: startupConfig } = useGetStartupConfig();
  const sidebarAgentsQuery = useSidebarAgentsQuery();
  const showAgentMarketplace = useShowMarketplace();
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });

  const activeAgentId = useMemo(
    () => new URLSearchParams(location.search).get('agent_id'),
    [location.search],
  );

  const pinnedAgentIds = useMemo(() => {
    const agentIds = favorites
      .map((favorite) => favorite.agentId)
      .filter((agentId): agentId is string => typeof agentId === 'string');
    return new Set(agentIds);
  }, [favorites]);

  const agentGroups = useMemo<AgentGroups>(() => {
    const groups: AgentGroups = { pinned: [], recent: [] };
    const agents = sidebarAgentsQuery.data?.data ?? [];

    for (const agent of agents) {
      const target =
        pinnedAgentIds.has(agent.id) || agent.isPinned === true ? groups.pinned : groups.recent;
      target.push(agent);
    }

    return groups;
  }, [pinnedAgentIds, sidebarAgentsQuery.data?.data]);

  const hasAgents = agentGroups.pinned.length > 0 || agentGroups.recent.length > 0;

  const openNewAgent = useCallback(() => {
    navigate('/agents/new');
  }, [navigate]);

  const openMarketplace = useCallback(() => {
    navigate('/agents');
  }, [navigate]);

  const launchAgent = useCallback(
    (agent: t.SidebarAgent) => {
      const isProtectedAgent = isProtectedBAgent(agent);
      if (isProtectedAgent && startupConfig?.protectedB?.enabled === false) {
        showToast({
          message:
            localize('com_ui_protected_b_disabled_view_only') ||
            'Protected B chats are view-only while the feature is disabled.',
          status: 'warning',
        });
        return;
      }

      const classification = isProtectedAgent
        ? DataClassification.protected_b
        : DataClassification.unclassified;
      const template: Partial<t.TConversation> = {
        conversationId: Constants.NEW_CONVO as string,
        endpoint: EModelEndpoint.agents,
        agent_id: agent.id,
        model: '',
        assistant_id: '',
        spec: null,
        iconURL: null,
        modelLabel: null,
        classificationMode: isProtectedAgent
          ? ClassificationMode.protected_b
          : ClassificationMode.unclassified,
        classification,
        dataClassification: classification,
      };

      localStorage.setItem(`${LocalStorageKeys.AGENT_ID_PREFIX}0`, agent.id);
      newConversation({
        template,
        preset: template,
      });
    },
    [localize, newConversation, showToast, startupConfig?.protectedB?.enabled],
  );

  const handleTogglePin = useCallback(
    (agentId: string) => {
      toggleFavoriteAgent(agentId);
      void queryClient.invalidateQueries([QueryKeys.sidebarAgents]);
    },
    [queryClient, toggleFavoriteAgent],
  );

  const isBuilderRoute = location.pathname === '/agents/new';
  const isMarketplaceRoute = location.pathname.startsWith('/agents') && !isBuilderRoute;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden pb-3">
      <div className="flex items-center px-3 pb-2 pt-3">
        <h2 className="text-sm font-semibold text-text-primary">
          {localize('com_agents_nav_section')}
        </h2>
      </div>

      <div className="flex flex-col gap-1.5 px-3 pb-3">
        {hasCreateAccess && (
          <button
            type="button"
            aria-current={isBuilderRoute ? 'page' : undefined}
            className={cn(
              'flex h-10 w-full items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
              isBuilderRoute
                ? 'bg-gc-navy text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]'
                : 'bg-gc-navy text-white hover:bg-gc-navy-dark',
            )}
            onClick={openNewAgent}
          >
            <Plus className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">{localize('com_agents_nav_new_agent')}</span>
          </button>
        )}

        {showAgentMarketplace && (
          <button
            type="button"
            aria-current={isMarketplaceRoute ? 'page' : undefined}
            className={cn(
              'flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border-light px-3 text-sm font-semibold text-text-primary outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
              isMarketplaceRoute
                ? 'bg-surface-active-alt shadow-[inset_0_0_0_1px_rgba(38,55,74,0.08)]'
                : '',
            )}
            onClick={openMarketplace}
          >
            <LayoutGrid className="h-4 w-4 flex-shrink-0 text-text-secondary" aria-hidden="true" />
            <span className="min-w-0 truncate">{localize('com_agents_nav_all_agents')}</span>
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3">
        {sidebarAgentsQuery.isLoading &&
          Array.from({ length: 3 }).map((_, index) => <AgentLauncherSkeleton key={index} />)}

        {!sidebarAgentsQuery.isLoading && agentGroups.pinned.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="px-1 text-[0.6875rem] font-semibold uppercase leading-4 text-text-secondary">
              {localize('com_agents_nav_pinned')}
            </h3>
            {agentGroups.pinned.map((agent) => {
              const agentName = getLocalizedAgentName(agent, lang) || localize('com_ui_untitled');
              const isPinned = pinnedAgentIds.has(agent.id) || agent.isPinned === true;
              return (
                <AgentRow
                  key={agent.id}
                  agent={agent}
                  agentName={agentName}
                  categories={categories}
                  isActive={activeAgentId === agent.id}
                  isPinned={isPinned}
                  onLaunch={() => launchAgent(agent)}
                  onTogglePin={() => handleTogglePin(agent.id)}
                />
              );
            })}
          </div>
        )}

        {!sidebarAgentsQuery.isLoading && agentGroups.recent.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3
              className={cn(
                'px-1 text-[0.6875rem] font-semibold uppercase leading-4 text-text-secondary',
                agentGroups.pinned.length > 0 ? 'border-t border-border-light pt-3' : '',
              )}
            >
              {localize('com_agents_nav_recent')}
            </h3>
            {agentGroups.recent.map((agent) => {
              const agentName = getLocalizedAgentName(agent, lang) || localize('com_ui_untitled');
              const isPinned = pinnedAgentIds.has(agent.id) || agent.isPinned === true;
              return (
                <AgentRow
                  key={agent.id}
                  agent={agent}
                  agentName={agentName}
                  categories={categories}
                  isActive={activeAgentId === agent.id}
                  isPinned={isPinned}
                  onLaunch={() => launchAgent(agent)}
                  onTogglePin={() => handleTogglePin(agent.id)}
                />
              );
            })}
          </div>
        )}

        {!sidebarAgentsQuery.isLoading && !hasAgents && (
          <p className="rounded-md px-2 py-2 text-sm leading-5 text-text-secondary">
            {localize('com_agents_marketplace_yours_empty')}
          </p>
        )}
      </div>
    </div>
  );
}

export default memo(AgentsLauncherPanel);
