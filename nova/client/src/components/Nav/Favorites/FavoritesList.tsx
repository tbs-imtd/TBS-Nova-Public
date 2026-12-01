import React, { useRef, useCallback, useMemo, useEffect, useState } from 'react';
import * as Menu from '@ariakit/react/menu';
import { Plus, LayoutGrid, ChevronDown, Ellipsis, Pencil, Pin, PinOff } from 'lucide-react';
import { useDrag, useDrop } from 'react-dnd';
import { DropdownPopup, Skeleton, useToastContext } from '@librechat/client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import {
  Constants,
  ClassificationMode,
  DataClassification,
  LocalStorageKeys,
  PermissionTypes,
  Permissions,
  EModelEndpoint,
  SystemRoles,
} from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import type { ProcessedAgentCategory } from '~/hooks';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import {
  useGetConversation,
  useShowMarketplace,
  useAgentCategories,
  useAuthContext,
  useFavorites,
  useHasAccess,
  useLocalize,
  useNewConvo,
} from '~/hooks';
import { useAgentBuilderState } from '~/components/Agents/Builder';
import { useSidebarAgentsQuery } from '~/data-provider/Agents';
import { useAssistantsMapContext } from '~/Providers';
import useSelectMention from '~/hooks/Input/useSelectMention';
import {
  canEditSidebarAgent,
  cn,
  isProtectedBAgent,
  renderAgentAvatar,
  shouldHideLegacyNovaAgent,
} from '~/utils';
import type { FavoriteModel } from '~/store/favorites';
import FavoriteItem from './FavoriteItem';
import store from '~/store';

const FavoriteItemSkeleton = () => (
  <div className="flex w-full items-center rounded-lg px-3 py-2">
    <Skeleton className="mr-2 h-5 w-5 rounded-full" />
    <Skeleton className="h-4 w-24" />
  </div>
);

const MarketplaceSkeleton = () => (
  <div className="flex w-full items-center rounded-lg px-3 py-2">
    <Skeleton className="mr-2 h-5 w-5" />
    <Skeleton className="h-4 w-28" />
  </div>
);

const SIDEBAR_AGENT_LIMIT = 5;
const COMPACT_SIDEBAR_AGENT_LIMIT = 3;

type SidebarAgentRow = t.SidebarAgent & {
  isPinned?: boolean;
  pinIndex?: number | null;
};

type VisibleFavoriteEntry =
  | { type: 'model'; favorite: FavoriteModel }
  | { type: 'spec'; spec: t.TModelSpec };

interface DraggableFavoriteItemProps {
  id: string;
  index: number;
  moveItem: (dragIndex: number, hoverIndex: number) => void;
  onDrop: () => void;
  children: React.ReactNode;
}

const DraggableFavoriteItem = ({
  id,
  index,
  moveItem,
  onDrop,
  children,
}: DraggableFavoriteItemProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [{ handlerId }, drop] = useDrop<{ index: number; id: string }, unknown, { handlerId: any }>(
    {
      accept: 'favorite-item',
      collect(monitor) {
        return {
          handlerId: monitor.getHandlerId(),
        };
      },
      hover(item, monitor) {
        if (!ref.current) {
          return;
        }
        const dragIndex = item.index;
        const hoverIndex = index;

        if (dragIndex === hoverIndex) {
          return;
        }

        const hoverBoundingRect = ref.current?.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) {
          return;
        }
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        if (dragIndex < hoverIndex && hoverClientY < hoverMiddleY) {
          return;
        }

        if (dragIndex > hoverIndex && hoverClientY > hoverMiddleY) {
          return;
        }

        moveItem(dragIndex, hoverIndex);
        item.index = hoverIndex;
      },
    },
  );

  const [{ isDragging }, drag] = useDrag({
    type: 'favorite-item',
    item: () => {
      return { id, index };
    },
    collect: (monitor) => ({
      isDragging: monitor.isDragging(),
    }),
    end: () => {
      onDrop();
    },
  });

  const opacity = isDragging ? 0 : 1;
  drag(drop(ref));

  return (
    <div ref={ref} style={{ opacity }} data-handler-id={handlerId}>
      {children}
    </div>
  );
};

function AgentNavItem({
  agent,
  onClick,
  isPinned,
  onTogglePin,
  onEdit,
  isCompactHeight = false,
  categories,
}: {
  agent: SidebarAgentRow;
  onClick: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  onEdit?: () => void;
  isCompactHeight?: boolean;
  categories?: ProcessedAgentCategory[];
}) {
  const lang = useRecoilValue(store.lang);
  const localize = useLocalize();
  const isFrench = lang.toLowerCase().startsWith('fr');
  const [isPopoverActive, setIsPopoverActive] = useState(false);

  const localizedName = isFrench
    ? agent.name_fr || agent.name_en || agent.name
    : agent.name_en || agent.name_fr || agent.name;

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
    {
      label: localize('com_agents_builder_edit_button'),
      show: Boolean(onEdit),
      onClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        onEdit?.();
        setIsPopoverActive(false);
      },
      icon: <Pencil className="h-4 w-4 text-text-secondary" />,
    },
  ];

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="sidebar-agent-item"
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={cn(
        'group relative flex w-full items-center gap-2 rounded-lg px-2 pr-10 text-sm text-text-primary outline-none hover:bg-surface-active-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
        isCompactHeight ? 'h-8' : 'h-9',
        isPopoverActive ? 'bg-surface-active-alt' : '',
      )}
    >
      <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
        {renderAgentAvatar(agent, { size: 'icon', categories })}
      </span>
      <span className="min-w-0 flex-1 truncate">{localizedName}</span>
      {isPinned && (
        <span
          className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-surface-tertiary text-text-secondary"
          data-testid={`sidebar-agent-pin-${agent.id}`}
          title={localize('com_agents_nav_pinned')}
        >
          <Pin className="h-3 w-3" aria-hidden={true} />
        </span>
      )}
      <div
        className={cn(
          'absolute right-2 flex items-center',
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
              data-testid={`agent-options-button-${agent.id}`}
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
}

export default function FavoritesList({
  isSmallScreen,
  isCompactHeight = false,
  toggleNav,
}: {
  isSmallScreen?: boolean;
  isCompactHeight?: boolean;
  toggleNav?: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const search = useRecoilValue(store.search);
  const getConversation = useGetConversation(0);
  const { user } = useAuthContext();
  const { openForEdit } = useAgentBuilderState();
  const {
    favorites,
    reorderFavorites,
    toggleFavoriteAgent,
    isLoading: isFavoritesLoading,
  } = useFavorites();
  const hasAgentAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const showAgentMarketplace = useShowMarketplace();
  const { categories } = useAgentCategories();

  const { newConversation } = useNewConvo();
  const assistantsMap = useAssistantsMapContext();
  const { data: endpointsConfig = {} as t.TEndpointsConfig } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();
  const modelSpecs = useMemo<t.TModelSpec[]>(
    () => startupConfig?.modelSpecs?.list ?? [],
    [startupConfig?.modelSpecs?.list],
  );

  const { onSelectEndpoint, onSelectSpec } = useSelectMention({
    modelSpecs,
    assistantsMap,
    endpointsConfig,
    getConversation,
    newConversation,
    returnHandlers: true,
    index: 0,
  });

  const [isAgentsExpanded, setIsAgentsExpanded] = useState(true);
  const sidebarAgentLimit = isCompactHeight ? COMPACT_SIDEBAR_AGENT_LIMIT : SIDEBAR_AGENT_LIMIT;

  const toggleAgentsExpanded = useCallback(() => {
    setIsAgentsExpanded((prev) => !prev);
  }, []);

  const marketplaceRef = useRef<HTMLDivElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);

  const sidebarAgentsQuery = useSidebarAgentsQuery();

  const myAgents = useMemo(
    () =>
      (sidebarAgentsQuery.data?.data ?? []).filter(
        (agent) => !shouldHideLegacyNovaAgent(startupConfig, agent.id),
      ),
    [sidebarAgentsQuery.data?.data, startupConfig],
  );

  const handleAgentMarketplace = useCallback(() => {
    navigate('/agents', { state: { from: `${location.pathname}${location.search}` } });
    if (isSmallScreen && toggleNav) {
      toggleNav();
    }
  }, [location.pathname, location.search, navigate, isSmallScreen, toggleNav]);

  const handleNewAgent = useCallback(() => {
    navigate('/agents/new');
    if (isSmallScreen && toggleNav) {
      toggleNav();
    }
  }, [navigate, isSmallScreen, toggleNav]);

  const handleRemoveFocus = useCallback(() => {
    if (marketplaceRef.current) {
      marketplaceRef.current.focus();
      return;
    }
    const nextFavorite = listContainerRef.current?.querySelector<HTMLElement>(
      '[data-testid="favorite-item"]',
    );
    if (nextFavorite) {
      nextFavorite.focus();
      return;
    }
    const newChatButton = document.querySelector<HTMLElement>(
      '[data-testid="nav-new-chat-button"]',
    );
    newChatButton?.focus();
  }, []);

  const safeFavorites = useMemo(() => (Array.isArray(favorites) ? favorites : []), [favorites]);
  const pinnedAgentFavorites = useMemo(
    () => safeFavorites.filter((favorite) => favorite.agentId),
    [safeFavorites],
  );
  const modelFavorites = useMemo(
    () => safeFavorites.filter((favorite) => favorite.model && favorite.endpoint),
    [safeFavorites],
  );

  const handleAgentClick = useCallback(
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
      if (isSmallScreen && toggleNav) {
        toggleNav();
      }
    },
    [
      isSmallScreen,
      localize,
      newConversation,
      showToast,
      startupConfig?.protectedB?.enabled,
      toggleNav,
    ],
  );

  const visiblePinnedAgents = useMemo(() => {
    return myAgents.filter((agent) => agent.isPinned).slice(0, sidebarAgentLimit);
  }, [myAgents, sidebarAgentLimit]);

  const visibleRecentAgents = useMemo(() => {
    const pinnedIds = new Set(visiblePinnedAgents.map((agent) => agent.id));
    const remainingSlots = sidebarAgentLimit - visiblePinnedAgents.length;
    if (remainingSlots <= 0) {
      return [];
    }

    return myAgents
      .filter((agent) => !agent.isPinned && !pinnedIds.has(agent.id))
      .slice(0, remainingSlots)
      .map((agent) => ({
        ...agent,
        isPinned: false,
        pinIndex: null,
      }));
  }, [myAgents, sidebarAgentLimit, visiblePinnedAgents]);

  const visibleSpecFavorites = useMemo(
    () =>
      safeFavorites
        .filter((favorite) => favorite.spec && !favorite.agentId)
        .map((favorite) => modelSpecs.find((spec) => spec.name === favorite.spec))
        .filter((spec): spec is NonNullable<typeof spec> => spec != null),
    [modelSpecs, safeFavorites],
  );
  const visibleNonAgentFavorites = useMemo<VisibleFavoriteEntry[]>(
    () =>
      safeFavorites.flatMap((favorite): VisibleFavoriteEntry[] => {
        if (favorite.model && favorite.endpoint && !favorite.agentId) {
          return [
            {
              type: 'model' as const,
              favorite: {
                endpoint: favorite.endpoint,
                model: favorite.model,
              },
            },
          ];
        }
        if (favorite.spec && !favorite.agentId) {
          const spec = modelSpecs.find((modelSpec) => modelSpec.name === favorite.spec);
          return spec ? [{ type: 'spec' as const, spec }] : [];
        }
        return [];
      }),
    [modelSpecs, safeFavorites],
  );

  const rebuildFavoritesWithModels = useCallback(
    (orderedFavorites: VisibleFavoriteEntry[]) => {
      const rebuilt = [...safeFavorites];
      let favoriteIndex = 0;

      for (let i = 0; i < rebuilt.length; i++) {
        if (rebuilt[i].agentId) {
          continue;
        }

        const orderedFavorite = orderedFavorites[favoriteIndex];
        if (orderedFavorite) {
          rebuilt[i] =
            orderedFavorite.type === 'model'
              ? orderedFavorite.favorite
              : { spec: orderedFavorite.spec.name };
          favoriteIndex += 1;
        }
      }

      return rebuilt;
    },
    [safeFavorites],
  );

  const draggedFavoritesRef = useRef(visibleNonAgentFavorites);

  const moveItem = useCallback(
    (dragIndex: number, hoverIndex: number) => {
      const newFavorites = [...draggedFavoritesRef.current];
      const [draggedItem] = newFavorites.splice(dragIndex, 1);
      newFavorites.splice(hoverIndex, 0, draggedItem);
      draggedFavoritesRef.current = newFavorites;
      reorderFavorites(rebuildFavoritesWithModels(newFavorites), false);
    },
    [rebuildFavoritesWithModels, reorderFavorites],
  );

  const handleDrop = useCallback(() => {
    reorderFavorites(rebuildFavoritesWithModels(draggedFavoritesRef.current), true);
  }, [rebuildFavoritesWithModels, reorderFavorites]);

  useEffect(() => {
    draggedFavoritesRef.current = visibleNonAgentFavorites;
  }, [visibleNonAgentFavorites]);

  const handleTogglePin = useCallback(
    (agentId: string) => {
      toggleFavoriteAgent(agentId);
    },
    [toggleFavoriteAgent],
  );

  const favoriteAgentIds = useMemo(
    () => new Set(pinnedAgentFavorites.map((favorite) => favorite.agentId).filter(Boolean)),
    [pinnedAgentFavorites],
  );

  const hasFavorites = modelFavorites.length > 0 || visibleSpecFavorites.length > 0;
  const hasAgentsSection =
    hasAgentAccess &&
    (hasCreateAccess ||
      showAgentMarketplace ||
      sidebarAgentsQuery.isLoading ||
      visiblePinnedAgents.length > 0 ||
      visibleRecentAgents.length > 0);

  if (search.query) {
    return null;
  }

  if (!isFavoritesLoading && !hasFavorites && !hasAgentsSection) {
    return null;
  }

  if (isFavoritesLoading) {
    return (
      <div className="mb-2 flex flex-col pb-2">
        <div className="mt-1 flex flex-col gap-1">
          {showAgentMarketplace && <MarketplaceSkeleton />}
          <FavoriteItemSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col', isCompactHeight ? 'mb-1' : 'mb-2')}>
      {/* ── Agents section (collapsible, matches Chats header style) ── */}
      {hasAgentsSection && (
        <div className="flex flex-col">
          <button
            onClick={toggleAgentsExpanded}
            className={cn(
              'group flex w-full items-center justify-between rounded-lg px-1 text-xs font-bold text-text-secondary outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
              isCompactHeight ? 'py-1' : 'py-2',
            )}
            type="button"
            aria-expanded={isAgentsExpanded}
            aria-controls="agents-list-section"
          >
            <span className="select-none">{localize('com_agents_nav_section')}</span>
            <ChevronDown
              className={cn(
                'h-3 w-3 transition-transform duration-200',
                isAgentsExpanded ? 'rotate-180' : '',
              )}
            />
          </button>
          {isAgentsExpanded && (
            <div id="agents-list-section" className="flex flex-col">
              {/* User's own agents */}
              {sidebarAgentsQuery.isLoading &&
                Array.from({ length: 2 }).map((_, i) => <FavoriteItemSkeleton key={i} />)}
              {!sidebarAgentsQuery.isLoading &&
                visiblePinnedAgents.map((agent) => (
                  <AgentNavItem
                    key={agent.id}
                    agent={agent}
                    onClick={() => handleAgentClick(agent)}
                    isPinned={favoriteAgentIds.has(agent.id) || agent.isPinned === true}
                    onTogglePin={() => handleTogglePin(agent.id)}
                    onEdit={
                      canEditSidebarAgent(agent, isAdmin) ? () => openForEdit(agent.id) : undefined
                    }
                    isCompactHeight={isCompactHeight}
                    categories={categories}
                  />
                ))}
              {!sidebarAgentsQuery.isLoading &&
                visiblePinnedAgents.length > 0 &&
                visibleRecentAgents.length > 0 && (
                  <div className="mx-2 my-1 h-px bg-border-light opacity-70" aria-hidden={true} />
                )}
              {!sidebarAgentsQuery.isLoading &&
                visibleRecentAgents.map((agent) => (
                  <AgentNavItem
                    key={agent.id}
                    agent={agent}
                    onClick={() => handleAgentClick(agent)}
                    isPinned={favoriteAgentIds.has(agent.id) || agent.isPinned === true}
                    onTogglePin={() => handleTogglePin(agent.id)}
                    onEdit={
                      canEditSidebarAgent(agent, isAdmin) ? () => openForEdit(agent.id) : undefined
                    }
                    isCompactHeight={isCompactHeight}
                    categories={categories}
                  />
                ))}
              {/* New agent */}
              {hasCreateAccess && (
                <button
                  type="button"
                  onClick={handleNewAgent}
                  className={cn(
                    'group flex w-full items-center gap-2 rounded-lg px-2 text-sm text-text-primary outline-none hover:bg-surface-active-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
                    isCompactHeight ? 'h-8' : 'h-9',
                  )}
                >
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
                    <Plus className="h-5 w-5 text-text-secondary" strokeWidth={1.5} />
                  </span>
                  <span className="truncate">{localize('com_agents_nav_new_agent')}</span>
                </button>
              )}
              {/* Agent Marketplace */}
              {showAgentMarketplace && (
                <div
                  ref={marketplaceRef}
                  role="button"
                  tabIndex={0}
                  aria-label={localize('com_agents_nav_all_agents')}
                  className={cn(
                    'group flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-medium text-text-primary outline-none hover:bg-surface-active-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black dark:focus-visible:ring-white',
                    isCompactHeight ? 'h-8' : 'h-9',
                  )}
                  onClick={handleAgentMarketplace}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleAgentMarketplace();
                    }
                  }}
                  data-testid="nav-agents-marketplace-button"
                  data-tour="agent-marketplace"
                >
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
                    <LayoutGrid className="h-4 w-4 text-text-secondary" strokeWidth={1.5} />
                  </span>
                  <span className="truncate">{localize('com_agents_nav_all_agents')}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Favorites (pinned agents / models) ── */}
      {hasFavorites && (
        <div ref={listContainerRef} className="mt-1 flex flex-col gap-1">
          {visibleNonAgentFavorites.map((entry, index) => {
            if (entry.type === 'model') {
              const fav = entry.favorite;
              return (
                <DraggableFavoriteItem
                  key={`${fav.endpoint}-${fav.model}`}
                  id={`${fav.endpoint}-${fav.model}`}
                  index={index}
                  moveItem={moveItem}
                  onDrop={handleDrop}
                >
                  <FavoriteItem
                    item={{ model: fav.model, endpoint: fav.endpoint }}
                    type="model"
                    onSelectEndpoint={onSelectEndpoint}
                    onRemoveFocus={handleRemoveFocus}
                  />
                </DraggableFavoriteItem>
              );
            }
            return (
              <DraggableFavoriteItem
                key={`spec-${entry.spec.name}`}
                id={`spec-${entry.spec.name}`}
                index={index}
                moveItem={moveItem}
                onDrop={handleDrop}
              >
                <FavoriteItem
                  item={entry.spec}
                  type="spec"
                  onSelectSpec={onSelectSpec}
                  onRemoveFocus={handleRemoveFocus}
                  endpointsConfig={endpointsConfig}
                />
              </DraggableFavoriteItem>
            );
          })}
        </div>
      )}
    </div>
  );
}
