import { act, renderHook } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import useSelectMention from '../useSelectMention';
import store from '~/store';

const mockShowToast = jest.fn();
const mockTrackAgentUsageMutate = jest.fn();
const mockIsAllowedProtectedBModel = jest.fn();
const mockIsProtectedBAgent = jest.fn();
const mockIsProtectedBConversationLocked = jest.fn();

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useDefaultConvo: () => jest.fn(({ conversation, preset }) => ({ ...conversation, ...preset })),
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/data-provider', () => ({
  useTrackAgentUsageMutation: () => ({
    mutate: mockTrackAgentUsageMutate,
  }),
  useGetStartupConfig: () => ({
    data: {
      protectedB: {
        enabled: true,
      },
    },
  }),
}));

jest.mock('~/Providers', () => ({
  useAgentsMapContext: () => ({
    agent_protected: { id: 'agent_protected', dataClassification: 'protected_b' },
  }),
}));

jest.mock('~/utils', () => ({
  clearModelForNonEphemeralAgent: jest.fn(),
  removeUnavailableTools: (preset: unknown) => preset,
  getModelSpecIconURL: jest.fn(() => null),
  getConvoSwitchLogic: ({ newEndpoint }: { newEndpoint: string }) => ({
    shouldSwitch: false,
    isNewModular: false,
    isCurrentModular: false,
    isExistingConversation: false,
    newEndpointType: undefined,
    template: {
      conversationId: 'new',
      endpoint: newEndpoint,
      agent_id: '',
      assistant_id: '',
      model: '',
    },
  }),
  logger: {
    info: jest.fn(),
  },
  isAllowedProtectedBModel: (...args: unknown[]) => mockIsAllowedProtectedBModel(...args),
  isProtectedBAgent: (...args: unknown[]) => mockIsProtectedBAgent(...args),
  isProtectedBConversationLocked: (...args: unknown[]) =>
    mockIsProtectedBConversationLocked(...args),
  synchronizeConversationClassification: ({
    conversation,
  }: {
    conversation: Record<string, unknown>;
  }) => conversation,
}));

describe('useSelectMention classification handling', () => {
  beforeEach(() => {
    mockShowToast.mockClear();
    mockTrackAgentUsageMutate.mockClear();
    mockIsAllowedProtectedBModel.mockReset();
    mockIsProtectedBAgent.mockReset();
    mockIsProtectedBConversationLocked.mockReset();
    mockIsAllowedProtectedBModel.mockReturnValue(false);
    mockIsProtectedBAgent.mockReturnValue(false);
    mockIsProtectedBConversationLocked.mockReturnValue(false);
  });

  const renderUseSelectMention = (
    conversation: TConversation = {
      conversationId: 'new',
      endpoint: EModelEndpoint.openAI,
      title: 'New Chat',
      createdAt: '',
      updatedAt: '',
    },
  ) => {
    const newConversation = jest.fn();
    const getConversation = jest.fn(() => conversation);

    const hook = renderHook(
      () =>
        useSelectMention({
          modelSpecs: [],
          assistantsMap: {},
          endpointsConfig: {} as never,
          getConversation,
          newConversation,
          returnHandlers: true,
        }),
      {
        wrapper: ({ children }) => (
          <RecoilRoot
            initializeState={({ set }) => {
              set(store.modularChat, true);
              set(store.availableTools, {});
            }}
          >
            {children}
          </RecoilRoot>
        ),
      },
    );

    return { hook, newConversation };
  };

  it('allows unclassified selection changes without any mode gate', () => {
    const { hook, newConversation } = renderUseSelectMention();

    act(() => {
      hook.result.current.onSelectEndpoint?.(EModelEndpoint.openAI, { model: 'gpt-4o-mini' });
    });

    expect(newConversation).toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('blocks switching a locked Protected B conversation to a non-Protected-B model', () => {
    mockIsProtectedBConversationLocked.mockReturnValue(true);

    const { hook, newConversation } = renderUseSelectMention({
      conversationId: 'convo_123',
      endpoint: EModelEndpoint.agents,
      title: 'Protected B chat',
      createdAt: '',
      updatedAt: '',
      classificationMode: ClassificationMode.protected_b,
      dataClassification: DataClassification.protected_b,
    });

    act(() => {
      hook.result.current.onSelectEndpoint?.(EModelEndpoint.openAI, { model: 'gpt-4o-mini' });
    });

    expect(newConversation).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'com_ui_protected_b_switch_blocked',
        status: 'warning',
      }),
    );
  });

  it('allows switching a locked Protected B conversation to another Protected B agent', () => {
    mockIsProtectedBConversationLocked.mockReturnValue(true);
    mockIsProtectedBAgent.mockReturnValue(true);

    const { hook, newConversation } = renderUseSelectMention({
      conversationId: 'convo_123',
      endpoint: EModelEndpoint.agents,
      title: 'Protected B chat',
      createdAt: '',
      updatedAt: '',
      classificationMode: ClassificationMode.protected_b,
      dataClassification: DataClassification.protected_b,
    });

    act(() => {
      hook.result.current.onSelectEndpoint?.(EModelEndpoint.agents, {
        agent_id: 'agent_protected',
      });
    });

    expect(newConversation).toHaveBeenCalled();
    expect(mockTrackAgentUsageMutate).toHaveBeenCalledWith(
      expect.objectContaining({ agent_id: 'agent_protected' }),
    );
  });
});
