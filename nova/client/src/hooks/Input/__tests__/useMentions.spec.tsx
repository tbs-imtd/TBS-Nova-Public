import React from 'react';
import { renderHook } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import useMentions from '../useMentions';
import store from '~/store';

const mockProtectedBAgentId = 'agent_protected';
const mockUnclassifiedAgentId = 'agent_unclassified';

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: () => ({
    data: {
      openAI: ['gpt-unclassified', 'gpt-protected'],
    },
    isLoading: false,
  }),
}));

jest.mock('~/hooks/Roles/useHasAccess', () => ({
  __esModule: true,
  default: () => true,
}));

jest.mock('~/hooks/Assistants/useAssistantListMap', () => ({
  __esModule: true,
  default: () => ({
    assistants: [{ id: 'assistant-unclassified', name: 'Assistant', description: '' }],
    azureAssistants: [],
  }),
}));

jest.mock('~/components/Endpoints', () => ({
  EndpointIcon: () => null,
}));

jest.mock('~/data-provider', () => ({
  useGetPresetsQuery: () => ({
    data: [],
    isLoading: false,
  }),
  useGetStartupConfig: () => ({
    data: {
      interface: { modelSelect: true, presets: true },
      modelSpecs: {
        addedEndpoints: ['openAI', 'agents', 'assistants'],
        list: [],
      },
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-protected'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: mockProtectedBAgentId,
        },
        unclassified: {
          enabled: true,
          allowedModels: {
            openAI: ['gpt-unclassified'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    },
    isLoading: false,
  }),
  useGetEndpointsQuery: (options?: { select?: unknown }) =>
    options?.select
      ? {
          data: ['openAI', 'agents', 'assistants'],
          isLoading: false,
        }
      : {
          data: {
            openAI: {},
            agents: {},
            assistants: {},
          },
          isLoading: false,
        },
  useListAgentsQuery: (
    _params: unknown,
    options?: { enabled?: boolean; select?: (data: never) => unknown },
  ) => ({
    data:
      options?.enabled && options.select
        ? options.select({
            data: [
              {
                id: mockUnclassifiedAgentId,
                name: 'Unclassified Agent',
                dataClassification: 'unclassified',
                provider: 'openAI',
                model: 'gpt-unclassified',
              },
              {
                id: mockProtectedBAgentId,
                name: 'Protected B Agent',
                dataClassification: 'protected_b',
                provider: 'openAI',
                model: 'gpt-protected',
              },
            ],
          } as never)
        : null,
    isLoading: false,
  }),
}));

const buildConversation = (classification: 'unclassified' | 'protected_b'): TConversation => ({
  conversationId: 'new',
  endpoint: EModelEndpoint.openAI,
  title: 'New Chat',
  createdAt: '',
  updatedAt: '',
  classificationMode:
    classification === 'protected_b'
      ? ClassificationMode.protected_b
      : ClassificationMode.unclassified,
  classification: DataClassification.unclassified,
  dataClassification: DataClassification.unclassified,
});

const renderUseMentions = (classification: 'unclassified' | 'protected_b') =>
  renderHook(
    () =>
      useMentions({
        assistantMap: {
          [EModelEndpoint.assistants]: {
            'assistant-unclassified': {
              id: 'assistant-unclassified',
              name: 'Assistant',
            },
          },
        } as never,
        includeAssistants: true,
      }),
    {
      wrapper: ({ children }) => (
        <RecoilRoot
          initializeState={({ set }) => {
            set(store.conversationByIndex(0), buildConversation(classification));
          }}
        >
          {children}
        </RecoilRoot>
      ),
    },
  );

describe('useMentions classification filtering', () => {
  it('shows only Unclassified models, agents, and assistants in Unclassified chats', () => {
    const { result } = renderUseMentions('unclassified');
    const values = result.current.options.map((option) => option.value);
    const labels = result.current.options.map((option) => option.label);

    expect(labels).toContain('gpt-unclassified');
    expect(values).toContain(mockUnclassifiedAgentId);
    expect(values).toContain('assistant-unclassified');
    expect(labels).not.toContain('gpt-protected');
    expect(values).not.toContain(mockProtectedBAgentId);
  });

  it('shows only Protected B models and agents in Protected B chats', () => {
    const { result } = renderUseMentions('protected_b');
    const values = result.current.options.map((option) => option.value);
    const labels = result.current.options.map((option) => option.label);

    expect(labels).toContain('gpt-protected');
    expect(values).toContain(mockProtectedBAgentId);
    expect(labels).not.toContain('gpt-unclassified');
    expect(values).not.toContain(mockUnclassifiedAgentId);
    expect(values).not.toContain('assistant-unclassified');
  });
});
