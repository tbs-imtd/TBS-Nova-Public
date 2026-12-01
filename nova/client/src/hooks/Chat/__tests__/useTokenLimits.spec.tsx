import { EModelEndpoint, tConversationSchema } from 'librechat-data-provider';
import type { TConversation, TModelSpec, TTokenConfigMap } from 'librechat-data-provider';
import { renderHook } from 'test/layout-test-utils';
import useTokenLimits from '../useTokenLimits';

let mockTokenConfig: TTokenConfigMap | undefined;
let mockSpec: TModelSpec | undefined;
let mockAgent:
  | { provider: string; model: string; model_parameters: { maxContextTokens: number } }
  | undefined;

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: undefined }),
  useTokenConfigQuery: () => ({ data: mockTokenConfig }),
  useGetAgentByIdQuery: () => ({ data: mockAgent }),
}));
jest.mock('~/utils', () => ({ getModelSpec: () => mockSpec }));

function conversation(settings: Partial<TConversation> = {}): TConversation {
  return tConversationSchema.parse({
    conversationId: 'conversation-1',
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-6.1-sol',
    createdAt: '2026-11-04T00:00:00.000Z',
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...settings,
  });
}

beforeEach(() => {
  mockAgent = undefined;
  mockSpec = undefined;
  mockTokenConfig = {
    azureOpenAI: { 'gpt-6.1-sol': { context: 250000 }, 'gpt-4o': { context: 127500 } },
  };
});

it('clamps an oversized saved conversation and follows smaller windows after a model switch', () => {
  const { result, rerender } = renderHook(
    ({ model }) => useTokenLimits(conversation({ model, maxContextTokens: 1050000 })),
    { initialProps: { model: 'gpt-6.1-sol' } },
  );
  expect(result.current.maxContextTokens).toBe(250000);
  rerender({ model: 'gpt-4o' });
  expect(result.current.maxContextTokens).toBe(127500);
});

it('clamps saved agent settings against the backing model window', () => {
  mockAgent = {
    provider: EModelEndpoint.azureOpenAI,
    model: 'gpt-6.1-sol',
    model_parameters: { maxContextTokens: 1050000 },
  };
  const { result } = renderHook(() =>
    useTokenLimits(conversation({ endpoint: EModelEndpoint.agents, agent_id: 'agent-1' })),
  );
  expect(result.current.maxContextTokens).toBe(250000);
});

it('clamps model-spec presets while preserving a smaller conversation setting', () => {
  mockSpec = {
    name: 'saved-spec',
    label: 'Saved spec',
    preset: {
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'gpt-6.1-sol',
      maxContextTokens: 1050000,
    },
  };
  const { result, rerender } = renderHook(
    ({ maxContextTokens }) =>
      useTokenLimits(conversation({ spec: 'saved-spec', maxContextTokens })),
    { initialProps: { maxContextTokens: undefined as number | undefined } },
  );
  expect(result.current.maxContextTokens).toBe(250000);
  rerender({ maxContextTokens: 64000 });
  expect(result.current.maxContextTokens).toBe(64000);
});

it('waits for server metadata before displaying a saved window', () => {
  mockTokenConfig = undefined;
  const { result, rerender } = renderHook(() =>
    useTokenLimits(conversation({ maxContextTokens: 1050000 })),
  );
  expect(result.current.maxContextTokens).toBeUndefined();
  mockTokenConfig = { azureOpenAI: { 'gpt-6.1-sol': { context: 250000 } } };
  rerender();
  expect(result.current.maxContextTokens).toBe(250000);
});
