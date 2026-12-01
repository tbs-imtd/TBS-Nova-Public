import React from 'react';
import { RecoilRoot, useRecoilValue } from 'recoil';
import { act, renderHook } from '@testing-library/react';
import { Constants, EModelEndpoint, InteractionMode } from 'librechat-data-provider';
import type { TConversation, TEphemeralAgent, TStartupConfig } from 'librechat-data-provider';
import store from '~/store';
import { ephemeralAgentByConvoId } from '~/store/agents';
import useNewConvo, {
  getAutomaticChatModelSpecPreset,
  getNewConversationInteractionMode,
  getNewConversationRouteSearch,
} from '../useNewConvo';

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => jest.fn(),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: () => ({ data: { agents: [] } }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: {
      modelSpecs: {
        list: [{ name: 'test-spec', preset: { endpoint: 'agents' } }],
      },
    },
  }),
  useGetEndpointsQuery: () => ({ data: { agents: {} } }),
  useListAssistantsQuery: () => ({ data: null }),
  useDeleteFilesMutation: () => ({ mutateAsync: jest.fn() }),
  useUpdateUserPreferencesMutation: () => ({ mutate: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: null }),
  useHasAccess: () => true,
  useLocalize: () => (key: string) => key,
}));

jest.mock('../Audio', () => ({
  usePauseGlobalAudio: () => ({ pauseGlobalAudio: jest.fn() }),
}));

jest.mock('../Conversations/useResolvedNewChatDefault', () => ({
  __esModule: true,
  default: () => ({ resolveNewChatDefault: () => ({ status: 'none' }) }),
}));

const NEW_CONVO_ID = Constants.NEW_CONVO as string;
const EPHEMERAL_AGENT_ID = Constants.EPHEMERAL_AGENT_ID as string;

describe('useNewConvo ephemeral state', () => {
  it.each([null, 'test-spec'])(
    'reinitializes an existing conversation with previous spec %s',
    async (previousSpec) => {
      const conversationId = 'conversation-1';
      const conversation: TConversation = {
        conversationId,
        title: 'Saved agent conversation',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent_saved',
        spec: previousSpec,
        createdAt: '',
        updatedAt: '',
      };
      const ephemeralAgent: TEphemeralAgent = {
        web_search: true,
        skills: true,
        mcp: ['test-server'],
      };
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <RecoilRoot
          initializeState={({ set }) => {
            set(store.conversationByIndex(0), conversation);
            set(ephemeralAgentByConvoId(conversationId), ephemeralAgent);
          }}
        >
          {children}
        </RecoilRoot>
      );
      const { result } = renderHook(
        () => ({
          ...useNewConvo(),
          ephemeralAgent: useRecoilValue(ephemeralAgentByConvoId(conversationId)),
        }),
        { wrapper },
      );

      await act(async () => {
        result.current.newConversation({
          template: { ...conversation, spec: null },
          preset: { endpoint: EModelEndpoint.agents, spec: null },
          buildDefault: false,
          keepAddedConvos: true,
        });
      });

      expect(result.current.ephemeralAgent).toEqual(previousSpec ? null : ephemeralAgent);
    },
  );
});

describe('getNewConversationRouteSearch', () => {
  it('replaces a stale route agent id for a new conversation launch', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026&prompt=hello',
        routeAgentId: 'agent_NOVA_v1_2026',
      }),
    ).toBe('?prompt=hello&agent_id=agent_NOVA_v1_2026');
  });

  it('removes a stale route agent id when a new conversation launch has no agent', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026&prompt=hello',
        routeAgentId: null,
      }),
    ).toBe('?prompt=hello');
  });

  it('does not persist ephemeral agent ids in the new conversation route', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026',
        routeAgentId: EPHEMERAL_AGENT_ID,
      }),
    ).toBe('');
  });

  it('preserves the current search params for existing conversations', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: 'conversation-1',
        currentSearch: '?agent_id=agent_NOVA_PROTECTED_B_v1_2026',
        routeAgentId: 'agent_NOVA_v1_2026',
      }),
    ).toBe('?agent_id=agent_NOVA_PROTECTED_B_v1_2026');
  });

  it('strips stale conversation settings when a route agent owns a new conversation launch', () => {
    expect(
      getNewConversationRouteSearch({
        conversationId: NEW_CONVO_ID,
        currentSearch:
          '?endpoint=azureOpenAI&model=gpt-5.4&classificationMode=unclassified&classification=unclassified&dataClassification=unclassified&assistant_id=0&q=hello&submit=true&agent_id=agent_NOVA_v1_2026',
        routeAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      }),
    ).toBe('?q=hello&submit=true&agent_id=agent_NOVA_PROTECTED_B_v1_2026');
  });
});

describe('getAutomaticChatModelSpecPreset', () => {
  it('resolves Terra/high after an invalid saved new-chat preference is cleared', () => {
    const startupConfig = {
      modelSpecs: {
        prioritize: true,
        interactionModeDefaults: {
          chat: 'tbs-nova-terra',
          work: 'tbs-nova-sol',
        },
        list: [
          {
            name: 'tbs-nova-terra',
            label: 'TBS Nova · Terra',
            preset: {
              endpoint: EModelEndpoint.azureOpenAI,
              model: 'gpt-5.6-terra',
              reasoning_effort: 'high',
            },
          },
        ],
      },
    } as TStartupConfig;

    expect(getAutomaticChatModelSpecPreset(startupConfig, 'en')).toEqual(
      expect.objectContaining({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        spec: 'tbs-nova-terra',
        reasoning_effort: 'high',
      }),
    );
  });
});

describe('getNewConversationInteractionMode', () => {
  it('uses the preset mode applied by the conversation builder', () => {
    expect(
      getNewConversationInteractionMode(
        { interactionMode: InteractionMode.chat },
        { interactionMode: InteractionMode.work },
      ),
    ).toBe(InteractionMode.work);
  });

  it('falls back to the conversation mode when the preset has none', () => {
    expect(getNewConversationInteractionMode({ interactionMode: InteractionMode.work }, {})).toBe(
      InteractionMode.work,
    );
  });
});
