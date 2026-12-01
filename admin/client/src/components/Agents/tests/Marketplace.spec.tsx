import { describe, expect, it } from '@jest/globals';
import type { Agent } from 'librechat-data-provider';
import {
  clearSelectedMarketplaceAgent,
  deriveVisibleMarketplaceCategories,
  deriveSelectedMarketplaceCategories,
  deriveSharedAgents,
  resolveMarketplaceBackPath,
} from '../Marketplace';

const createAgent = (id: string): Agent => ({
  id,
  name: `Agent ${id}`,
  description: '',
  created_at: 0,
  avatar: null,
  model: 'gpt-4.1',
  provider: 'openAI',
  model_parameters: {
    temperature: null,
    maxContextTokens: null,
    max_context_tokens: null,
    max_output_tokens: null,
    top_p: null,
    frequency_penalty: null,
    presence_penalty: null,
  },
  instructions: '',
  tools: [],
  category: 'general',
});

describe('deriveSharedAgents', () => {
  it('preserves the explicit shared ordering returned by the backend', () => {
    const sharedAgents = ['a', 'b', 'c'].map(createAgent);

    const result = deriveSharedAgents(sharedAgents);

    expect(result.map((agent) => agent.id)).toEqual(['a', 'b', 'c']);
  });

  it('limits the explicit shared shelf to six agents', () => {
    const sharedAgents = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(createAgent);

    const result = deriveSharedAgents(sharedAgents);

    expect(result).toHaveLength(6);
    expect(result.map((agent) => agent.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
});

describe('deriveSelectedMarketplaceCategories', () => {
  it('prefers explicit query params over the legacy route segment', () => {
    const params = new URLSearchParams('category=finance&category=hr');

    expect(deriveSelectedMarketplaceCategories(params, 'general')).toEqual(['finance', 'hr']);
  });

  it('falls back to the legacy route category when the query is empty', () => {
    const params = new URLSearchParams();

    expect(deriveSelectedMarketplaceCategories(params, 'finance')).toEqual(['finance']);
  });

  it('treats the all category as an unfiltered state', () => {
    const params = new URLSearchParams('category=all&category=finance');

    expect(deriveSelectedMarketplaceCategories(params, 'all')).toEqual(['finance']);
  });
});

describe('clearSelectedMarketplaceAgent', () => {
  it('removes the selected agent from the marketplace URL state', () => {
    const params = new URLSearchParams('agent_id=agent_seed_026&page=2&category=finance');

    const result = clearSelectedMarketplaceAgent(params);

    expect(result.get('agent_id')).toBeNull();
    expect(result.get('page')).toBe('2');
    expect(result.get('category')).toBe('finance');
  });
});

describe('deriveVisibleMarketplaceCategories', () => {
  it('keeps archived categories out of marketplace filters', () => {
    const result = deriveVisibleMarketplaceCategories([
      { value: 'general', label: 'General', count: 2, isActive: true },
      { value: 'briefing-notes', label: 'Briefing Notes', count: 1, isActive: false },
      { value: 'all', label: 'All', count: 3, isActive: true },
    ]);

    expect(result.map((category) => category.value)).toEqual(['general', 'all']);
  });
});

describe('resolveMarketplaceBackPath', () => {
  it('returns the preserved source path when the marketplace was opened from another page', () => {
    expect(resolveMarketplaceBackPath({ from: '/c/convo-123?agent_id=test-agent' })).toBe(
      '/c/convo-123?agent_id=test-agent',
    );
  });

  it('falls back to a new chat when no source path is available', () => {
    expect(resolveMarketplaceBackPath(null)).toBe('/c/new');
  });
});
