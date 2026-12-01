import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import { Plus } from 'lucide-react';
import { Button, OGDialog, OGDialogTrigger } from '@librechat/client';
import { PermissionBits, Permissions, PermissionTypes } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useDocumentTitle, useHasAccess, useLocalize, useAgentCategories } from '~/hooks';
import type { TranslationKeys } from '~/hooks';
import {
  useGetAgentCategoriesQuery,
  useGetEndpointsQuery,
  useGetStartupConfig,
} from '~/data-provider';
import { useListAgentsQuery } from '~/data-provider/Agents/queries';
import { useAgentBuilderState } from '~/components/Agents/Builder';
import { cn, getCategoryCardStyles, renderAgentAvatar, shouldHideLegacyNovaAgent } from '~/utils';
import AgentDetailContent from './AgentDetailContent';
import AgentMarketplaceStatusBadge from './AgentMarketplaceStatusBadge';
import AgentVisibilityIndicator from './AgentVisibilityIndicator';
import AgentPageBackButton from './AgentPageBackButton';
import CategoryTabs from './CategoryTabs';
import store from '~/store';
import SearchBar from './SearchBar';
import AgentGrid from './AgentGrid';
import AgentCard from './AgentCard';

export function deriveSharedAgents(sharedAgents: t.Agent[]): t.Agent[] {
  return sharedAgents.slice(0, 6);
}

export function filterLegacyNovaLaunchAgents(
  agents: t.Agent[],
  startupConfig: Pick<t.TStartupConfig, 'modelSpecs'> | null | undefined,
): t.Agent[] {
  return agents.filter((agent) => !shouldHideLegacyNovaAgent(startupConfig, agent.id));
}

export function deriveVisibleMarketplaceCategories(categories: t.TMarketplaceCategory[]) {
  return categories.filter(
    (category) =>
      category.value === 'official' || category.value === 'all' || category.isActive !== false,
  );
}

export function clearSelectedMarketplaceAgent(params: URLSearchParams) {
  const nextParams = new URLSearchParams(params);
  nextParams.delete('agent_id');
  return nextParams;
}

export function resolveMarketplaceBackPath(state: unknown) {
  const previousPath =
    typeof state === 'object' && state != null && 'from' in state ? state.from : null;

  return typeof previousPath === 'string' && previousPath.length > 0 ? previousPath : '/c/new';
}

export function deriveSelectedMarketplaceCategories(params: URLSearchParams, category?: string) {
  const queryCategories = params
    .getAll('category')
    .map((value) => value.trim())
    .filter(Boolean);

  if (queryCategories.length > 0) {
    return Array.from(new Set(queryCategories.filter((value) => value !== 'all')));
  }

  if (!category || category === 'all') {
    return [];
  }

  return [category];
}

function CreateAgentButton() {
  const localize = useLocalize();
  const { openForCreate } = useAgentBuilderState();
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });

  if (!hasCreateAccess) {
    return null;
  }

  return (
    <Button
      variant="submit"
      onClick={openForCreate}
      className="shrink-0 rounded-lg px-5 py-2.5 text-sm font-semibold"
    >
      {localize('com_agents_builder_create_button')}
    </Button>
  );
}

const AgentChip = React.memo(function AgentChip({
  agent,
  categories,
  onSelect,
  onOpenChange,
}: {
  agent: t.Agent;
  categories: t.TMarketplaceCategory[];
  onSelect: (agent: t.Agent) => void;
  onOpenChange?: (open: boolean, agent: t.Agent) => void;
}) {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const isFrench = lang.toLowerCase().startsWith('fr');
  const [isOpen, setIsOpen] = useState(false);
  const { categories: processedCategories } = useAgentCategories();

  const localizedName = isFrench
    ? agent.name_fr || agent.name_en || agent.name
    : agent.name_en || agent.name_fr || agent.name;

  const categoryLabel = useMemo(() => {
    if (!agent.category) {
      return '';
    }
    const category = processedCategories.find((cat) => cat.value === agent.category);
    if (category) {
      if (category.label && category.label.startsWith('com_')) {
        return localize(category.label as TranslationKeys);
      }
      return category.label;
    }
    return agent.category.charAt(0).toUpperCase() + agent.category.slice(1);
  }, [agent.category, processedCategories, localize]);

  const pillStyles = getCategoryCardStyles(agent.category, processedCategories).pill;

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    onOpenChange?.(open, agent);
    if (open) {
      onSelect(agent);
    }
  };

  return (
    <OGDialog open={isOpen} onOpenChange={handleOpenChange}>
      <OGDialogTrigger asChild>
        <button
          type="button"
          className="marketplace-minicard flex h-full w-full cursor-pointer items-start gap-3 rounded-xl border border-border-light bg-surface-primary px-4 py-3 text-left shadow-sm"
        >
          {renderAgentAvatar(agent, { size: 'chip', categories })}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-2 text-[0.9375rem] font-semibold leading-5 text-text-primary">
              {localizedName}
            </span>
            <div className="flex min-w-0 items-center gap-1.5">
              {categoryLabel && (
                <span className="marketplace-category-pill min-w-0 truncate" style={pillStyles}>
                  {categoryLabel}
                </span>
              )}
              <AgentVisibilityIndicator agent={agent} variant="icon" />
              <AgentMarketplaceStatusBadge agent={agent} className="shrink-0" />
            </div>
          </div>
        </button>
      </OGDialogTrigger>
      <AgentDetailContent agent={agent} />
    </OGDialog>
  );
});

function CreateAgentCTA() {
  const localize = useLocalize();
  const { openForCreate } = useAgentBuilderState();
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });

  if (!hasCreateAccess) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={openForCreate}
      className="marketplace-cta flex w-full items-center gap-4 rounded-xl border border-border-light bg-surface-primary p-5 shadow-sm"
    >
      <div
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl"
        style={{
          background: 'linear-gradient(135deg, var(--gc-navy-light) 0%, var(--gc-navy) 100%)',
        }}
      >
        <Plus className="h-5 w-5 text-white" strokeWidth={2.5} />
      </div>
      <div className="text-left">
        <span className="text-sm font-semibold text-text-primary">
          {localize('com_agents_marketplace_create_cta')}
        </span>
        <p className="mt-0.5 text-xs text-text-secondary">
          {localize('com_agents_marketplace_create_cta_desc')}
        </p>
      </div>
    </button>
  );
}

function ShelfGrid({
  title,
  agents,
  isLoading,
  emptyText,
  onSelectAgent,
  onAgentOpenChange,
}: {
  title: string;
  agents: t.Agent[];
  isLoading: boolean;
  emptyText: string;
  onSelectAgent: (agent: t.Agent) => void;
  onAgentOpenChange?: (open: boolean, agent: t.Agent) => void;
}) {
  let content: React.ReactNode;

  if (isLoading) {
    content = (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-xl border border-border-light bg-surface-primary shadow-sm"
          />
        ))}
      </div>
    );
  } else if (agents.length > 0) {
    content = (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => (
          <AgentCard
            key={agent.id}
            agent={agent}
            onSelect={onSelectAgent}
            onOpenChange={onAgentOpenChange}
          />
        ))}
      </div>
    );
  } else {
    content = (
      <p className="rounded-xl border border-dashed border-border-medium px-4 py-4 text-sm text-text-secondary">
        {emptyText}
      </p>
    );
  }

  return (
    <section className="py-5">
      <h2 className="mb-4 text-lg font-semibold tracking-tight text-text-primary">{title}</h2>
      {content}
    </section>
  );
}

const AgentMarketplace: React.FC = () => {
  const localize = useLocalize();
  const location = useLocation();
  const navigate = useNavigate();
  const { category } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { data: startupConfig } = useGetStartupConfig();

  const hasAccessToMarketplace = useHasAccess({
    permissionType: PermissionTypes.MARKETPLACE,
    permission: Permissions.USE,
  });

  const appTitle = startupConfig?.appTitle ?? 'TBS Nova';
  useDocumentTitle(`${localize('com_agents_marketplace')} | ${appTitle}`);

  useGetEndpointsQuery();

  const categoriesQuery = useGetAgentCategoriesQuery();
  const activeMarketplaceCategories = useMemo(
    () => deriveVisibleMarketplaceCategories(categoriesQuery.data ?? []),
    [categoriesQuery.data],
  );
  const searchQuery = searchParams.get('q') || '';
  const rawPage = Number(searchParams.get('page') || '1');
  const currentPage = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const selectedCategories = useMemo(
    () => deriveSelectedMarketplaceCategories(searchParams, category),
    [category, searchParams],
  );
  const resultsHeadingRef = useRef<HTMLHeadingElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [isHeaderScrolledPast, setIsHeaderScrolledPast] = useState(false);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const header = headerRef.current;
    if (!container || !header) return;

    const update = () => {
      setIsHeaderScrolledPast(container.scrollTop > header.offsetHeight - 16);
    };

    update();
    container.addEventListener('scroll', update, { passive: true });
    return () => container.removeEventListener('scroll', update);
  }, [hasAccessToMarketplace]);

  const authoredAgentsQuery = useListAgentsQuery({
    requiredPermission: PermissionBits.VIEW,
    limit: 100,
    authoredByCurrentUser: 1,
  });
  const sharedAgentsQuery = useListAgentsQuery({
    requiredPermission: PermissionBits.VIEW,
    limit: 100,
    sharedToCurrentUser: 1,
  });
  const featuredAgentsQuery = useListAgentsQuery({
    requiredPermission: PermissionBits.VIEW,
    official: 1,
    marketplace: 1,
    limit: 100,
  });

  const authoredAgents = useMemo(
    () => filterLegacyNovaLaunchAgents(authoredAgentsQuery.data?.data ?? [], startupConfig),
    [authoredAgentsQuery.data?.data, startupConfig],
  );

  const sharedAgents = useMemo(
    () =>
      deriveSharedAgents(
        filterLegacyNovaLaunchAgents(sharedAgentsQuery.data?.data ?? [], startupConfig),
      ),
    [sharedAgentsQuery.data?.data, startupConfig],
  );

  const featuredAgents = useMemo(
    () =>
      filterLegacyNovaLaunchAgents(featuredAgentsQuery.data?.data ?? [], startupConfig).slice(0, 6),
    [featuredAgentsQuery.data?.data, startupConfig],
  );

  const clearSelectedAgent = () => {
    if (!searchParams.has('agent_id')) {
      return;
    }

    setSearchParams(clearSelectedMarketplaceAgent(searchParams), { replace: true });
  };

  const handleSearch = (query: string) => {
    const nextParams = clearSelectedMarketplaceAgent(searchParams);
    nextParams.delete('page');

    if (query.trim()) {
      nextParams.set('q', query.trim());
    } else {
      nextParams.delete('q');
    }
    nextParams.delete('category');
    selectedCategories.forEach((value) => nextParams.append('category', value));
    navigate(`/agents${nextParams.toString() ? `?${nextParams.toString()}` : ''}`);
  };

  const handleCategoryChange = (nextCategories: string[]) => {
    const nextParams = clearSelectedMarketplaceAgent(searchParams);
    nextParams.delete('page');
    nextParams.delete('category');
    nextCategories.forEach((value) => nextParams.append('category', value));
    navigate(`/agents${nextParams.toString() ? `?${nextParams.toString()}` : ''}`);
  };

  const handleAgentSelect = (agent: t.Agent) => {
    const nextParams = clearSelectedMarketplaceAgent(searchParams);
    nextParams.set('agent_id', agent.id);
    setSearchParams(nextParams);
  };

  const handleAgentDialogOpenChange = (open: boolean) => {
    if (!open) {
      clearSelectedAgent();
    }
  };

  const handlePageChange = (page: number) => {
    const nextParams = clearSelectedMarketplaceAgent(searchParams);
    if (page <= 1) {
      nextParams.delete('page');
    } else {
      nextParams.set('page', String(page));
    }
    setSearchParams(nextParams);
  };

  const backPath = resolveMarketplaceBackPath(location.state);

  if (!hasAccessToMarketplace) {
    return null;
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface-primary">
      {/* ── Body (also hosts the original header, which scrolls away) ── */}
      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto bg-surface-primary">
        {/* Original full header — same layout at rest, scrolls out of view */}
        <div
          ref={headerRef}
          className="border-b border-border-light bg-surface-primary px-4 pb-5 pt-6 md:px-8"
        >
          <div className="mx-auto w-full max-w-5xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-4">
                <AgentPageBackButton onClick={() => navigate(backPath)} />
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold tracking-tight text-text-primary md:text-3xl">
                    {localize('com_agents_marketplace_heading')}
                  </h1>
                  <p className="mt-1.5 text-sm text-text-secondary md:text-base">
                    {localize('com_agents_marketplace_subtitle')}
                  </p>
                </div>
              </div>
              <CreateAgentButton />
            </div>
            {!isHeaderScrolledPast && (
              <div className="mt-5">
                <SearchBar value={searchQuery} onSearch={handleSearch} className="max-w-full" />
              </div>
            )}
          </div>
        </div>

        {/* Compact sticky toolbar — collapsed (max-h-0) at rest, expands once the user scrolls past the header */}
        <div
          className={cn(
            'sticky top-0 z-20 overflow-hidden border-b border-border-light bg-surface-primary transition-[max-height,opacity] duration-200 ease-out',
            isHeaderScrolledPast ? 'max-h-20 opacity-100' : 'pointer-events-none max-h-0 opacity-0',
          )}
          aria-hidden={!isHeaderScrolledPast}
        >
          <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3 md:px-8">
            <AgentPageBackButton onClick={() => navigate(backPath)} />
            {isHeaderScrolledPast && (
              <SearchBar value={searchQuery} onSearch={handleSearch} className="min-w-0 flex-1" />
            )}
            <CreateAgentButton />
          </div>
        </div>

        <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 pb-8 md:px-8">
          {!searchQuery && (
            <>
              {/* Your agents — compact chips */}
              <section className="py-5">
                <h2 className="mb-4 text-lg font-semibold tracking-tight text-text-primary">
                  {localize('com_agents_marketplace_yours')}
                </h2>
                {authoredAgentsQuery.isLoading && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div
                        key={i}
                        className="h-[88px] animate-pulse rounded-xl border border-border-light bg-surface-primary shadow-sm"
                      />
                    ))}
                  </div>
                )}
                {!authoredAgentsQuery.isLoading && authoredAgents.length > 0 && (
                  <div className="grid auto-rows-[1fr] grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {authoredAgents.map((agent) => (
                      <AgentChip
                        key={agent.id}
                        agent={agent}
                        categories={categoriesQuery.data || []}
                        onSelect={handleAgentSelect}
                        onOpenChange={handleAgentDialogOpenChange}
                      />
                    ))}
                  </div>
                )}
                {!authoredAgentsQuery.isLoading && authoredAgents.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border-medium px-4 py-4 text-sm text-text-secondary">
                    {localize('com_agents_marketplace_yours_empty')}
                  </p>
                )}
              </section>

              {/* Create Agent CTA — onboarding nudge shown only when the user has no agents yet */}
              {!authoredAgentsQuery.isLoading && authoredAgents.length === 0 && (
                <div className="pb-3">
                  <CreateAgentCTA />
                </div>
              )}

              {/* TBS Official Agents */}
              <ShelfGrid
                title={localize('com_agents_marketplace_official')}
                agents={featuredAgents}
                isLoading={featuredAgentsQuery.isLoading}
                emptyText={localize('com_agents_marketplace_official_empty')}
                onSelectAgent={handleAgentSelect}
                onAgentOpenChange={handleAgentDialogOpenChange}
              />

              {/* Shared with you — card grid */}
              <ShelfGrid
                title={localize('com_agents_marketplace_shared')}
                agents={sharedAgents}
                isLoading={sharedAgentsQuery.isLoading}
                emptyText={localize('com_agents_marketplace_shared_empty')}
                onSelectAgent={handleAgentSelect}
                onAgentOpenChange={handleAgentDialogOpenChange}
              />
            </>
          )}

          {/* More agents / Search results */}
          <section className="flex-1 pt-5">
            <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <h2
                ref={resultsHeadingRef}
                tabIndex={-1}
                className="scroll-mt-6 text-lg font-semibold tracking-tight text-text-primary focus-visible:outline-none"
              >
                {searchQuery
                  ? localize('com_agents_results_for', { query: searchQuery })
                  : localize('com_agents_marketplace_more')}
              </h2>

              {!searchQuery && (
                <CategoryTabs
                  categories={activeMarketplaceCategories}
                  activeTab={selectedCategories}
                  isLoading={categoriesQuery.isLoading}
                  onChange={handleCategoryChange}
                />
              )}
            </div>

            <AgentGrid
              selectedCategories={selectedCategories}
              currentPage={currentPage}
              searchQuery={searchQuery}
              onPageChange={handlePageChange}
              onSelectAgent={handleAgentSelect}
              onAgentOpenChange={handleAgentDialogOpenChange}
              scrollElementRef={scrollContainerRef}
              resultsHeadingRef={resultsHeadingRef}
            />
          </section>
        </div>
      </div>
    </div>
  );
};

export default AgentMarketplace;
