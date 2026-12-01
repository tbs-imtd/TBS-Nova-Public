import { QueryClient } from '@tanstack/react-query';
import { QueryKeys } from 'librechat-data-provider';
import type { InfiniteData } from '@tanstack/react-query';
import type { Agent, AgentListResponse } from 'librechat-data-provider';
import { removeAgentFromMarketplaceCache, updateAgentListCache } from '../mutations';

const makeListResponse = (ids: string[]): AgentListResponse => ({
  object: 'list',
  data: ids.map((id) => ({ id }) as AgentListResponse['data'][number]),
  first_id: ids[0] ?? '',
  last_id: ids[ids.length - 1] ?? '',
  has_more: false,
});

describe('removeAgentFromMarketplaceCache', () => {
  it('prunes the agent from paged marketplace responses', () => {
    const queryClient = new QueryClient();
    const params = { requiredPermission: 1 };
    queryClient.setQueryData<AgentListResponse>(
      [QueryKeys.marketplaceAgents, 'page', params],
      makeListResponse(['a', 'b', 'c']),
    );

    removeAgentFromMarketplaceCache(queryClient, 'b');

    const updated = queryClient.getQueryData<AgentListResponse>([
      QueryKeys.marketplaceAgents,
      'page',
      params,
    ]);
    expect(updated?.data.map((a) => a.id)).toEqual(['a', 'c']);
  });

  it('prunes the agent across all pages of an infinite marketplace query', () => {
    const queryClient = new QueryClient();
    const params = { requiredPermission: 1, category: 'all' };
    queryClient.setQueryData<InfiniteData<AgentListResponse>>(
      [QueryKeys.marketplaceAgents, params],
      {
        pageParams: [undefined, 'cursor-1'],
        pages: [makeListResponse(['a', 'b']), makeListResponse(['c', 'b'])],
      },
    );

    removeAgentFromMarketplaceCache(queryClient, 'b');

    const updated = queryClient.getQueryData<InfiniteData<AgentListResponse>>([
      QueryKeys.marketplaceAgents,
      params,
    ]);
    expect(updated?.pages.map((page) => page.data.map((a) => a.id))).toEqual([['a'], ['c']]);
  });

  it('updates every cached marketplace query variant at once', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData<AgentListResponse>(
      [QueryKeys.marketplaceAgents, 'page', { requiredPermission: 1 }],
      makeListResponse(['a', 'b']),
    );
    queryClient.setQueryData<AgentListResponse>(
      [QueryKeys.marketplaceAgents, 'page', { requiredPermission: 1, search: 'foo' }],
      makeListResponse(['b', 'd']),
    );

    removeAgentFromMarketplaceCache(queryClient, 'b');

    expect(
      queryClient
        .getQueryData<AgentListResponse>([
          QueryKeys.marketplaceAgents,
          'page',
          { requiredPermission: 1 },
        ])
        ?.data.map((a) => a.id),
    ).toEqual(['a']);
    expect(
      queryClient
        .getQueryData<AgentListResponse>([
          QueryKeys.marketplaceAgents,
          'page',
          { requiredPermission: 1, search: 'foo' },
        ])
        ?.data.map((a) => a.id),
    ).toEqual(['d']);
  });

  it('leaves the cache untouched when there is no marketplace data', () => {
    const queryClient = new QueryClient();
    expect(() => removeAgentFromMarketplaceCache(queryClient, 'b')).not.toThrow();
  });
});

describe('updateAgentListCache', () => {
  it('updates marketplace shelf agent-list variants after an agent edit', () => {
    const queryClient = new QueryClient();
    const params = { requiredPermission: 1, limit: 100, authoredByCurrentUser: 1 };
    queryClient.setQueryData<AgentListResponse>([QueryKeys.agents, params], {
      ...makeListResponse(['agent_1', 'agent_2']),
      data: [
        { id: 'agent_1', name_en: 'Old name', name_fr: 'Ancien nom' },
        { id: 'agent_2', name_en: 'Other agent' },
      ] as AgentListResponse['data'],
    });

    updateAgentListCache(queryClient, {
      id: 'agent_1',
      name: 'Updated fallback',
      name_en: 'Updated name',
      name_fr: 'Nom mis a jour',
    } as Agent);

    const updated = queryClient.getQueryData<AgentListResponse>([QueryKeys.agents, params]);
    expect(updated?.data[0]).toEqual(
      expect.objectContaining({
        id: 'agent_1',
        name: 'Updated fallback',
        name_en: 'Updated name',
        name_fr: 'Nom mis a jour',
      }),
    );
    expect(updated?.data[1]).toEqual(expect.objectContaining({ id: 'agent_2' }));
  });
});
