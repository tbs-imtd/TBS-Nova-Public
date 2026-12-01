import { renderHook } from '@testing-library/react';
import { EModelEndpoint } from 'librechat-data-provider';
import { useGetAgentByIdQuery } from '~/data-provider';
import useModelVisionSupport, { useModelImageInputSupport } from '../useModelVisionSupport';

type AgentSummary = {
  provider: string;
  model: string;
  model_parameters?: { resendFiles?: boolean };
};
let mockFetchedAgent: AgentSummary | undefined;
let mockMappedAgent: AgentSummary | undefined;

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: {
      modelVision: { models: { azureOpenAI: { 'cohere-command-a': false } } },
    },
  }),
  useGetAgentByIdQuery: jest.fn(() => ({ data: mockFetchedAgent })),
}));
jest.mock('~/Providers/AgentsMapContext', () => ({
  useAgentsMapContext: () => ({ agent_custom: mockMappedAgent }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchedAgent = undefined;
  mockMappedAgent = undefined;
});

it('loads history settings omitted from the stored agent list projection', () => {
  mockMappedAgent = { provider: 'azureOpenAI', model: 'cohere-command-a' };
  mockFetchedAgent = { ...mockMappedAgent, model_parameters: { resendFiles: false } };
  const { result } = renderHook(() =>
    useModelImageInputSupport({
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_custom',
      resendFiles: true,
    }),
  );
  expect(useGetAgentByIdQuery).toHaveBeenCalledWith('agent_custom', { enabled: true });
  expect(result.current).toEqual({ supportsVision: false, resendsHistory: false });
});

it('honors a direct model history setting without fetching agent metadata', () => {
  const { result } = renderHook(() =>
    useModelImageInputSupport({
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'cohere-command-a',
      resendFiles: false,
    }),
  );
  expect(useGetAgentByIdQuery).toHaveBeenCalledWith(undefined, { enabled: false });
  expect(result.current).toEqual({ supportsVision: false, resendsHistory: false });
});

it('continues to reject new uploads even when historical images are not resent', () => {
  const { result } = renderHook(() =>
    useModelVisionSupport({
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'cohere-command-a',
      resendFiles: false,
    }),
  );
  expect(result.current).toBe(false);
});
