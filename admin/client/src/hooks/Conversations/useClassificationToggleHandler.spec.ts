import { act, renderHook } from '@testing-library/react';
import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TStartupConfig } from 'librechat-data-provider';

import useClassificationToggleHandler from './useClassificationToggleHandler';

const mockApplyModelSpecEffects = jest.fn();
const mockResolveNewChatDefault = jest.fn();
const mockSetConversation = jest.fn();

jest.mock('~/hooks/Agents', () => ({
  useApplyModelSpecEffects: () => mockApplyModelSpecEffects,
}));

jest.mock('~/data-provider', () => ({
  useGetAgentByIdQuery: () => ({ data: undefined }),
}));

jest.mock('~/Providers/AgentsMapContext', () => ({
  useAgentsMapContext: () => undefined,
}));

jest.mock('./useResolvedNewChatDefault', () => ({
  __esModule: true,
  default: () => ({
    resolveNewChatDefault: mockResolveNewChatDefault,
  }),
}));

describe('useClassificationToggleHandler', () => {
  const startupConfig: TStartupConfig = {
    appTitle: 'Nova',
    socialLogins: [],
    discordLoginEnabled: false,
    facebookLoginEnabled: false,
    githubLoginEnabled: false,
    googleLoginEnabled: false,
    openidLoginEnabled: false,
    appleLoginEnabled: false,
    samlLoginEnabled: false,
    openidLabel: '',
    openidImageUrl: '',
    openidAutoRedirect: false,
    samlLabel: '',
    samlImageUrl: '',
    serverDomain: '',
    emailLoginEnabled: true,
    registrationEnabled: false,
    socialLoginEnabled: false,
    passwordResetEnabled: false,
    emailEnabled: false,
    showBirthdayIcon: false,
    helpAndFaqURL: '',
    sharedLinksEnabled: false,
    publicSharedLinksEnabled: false,
    allowAccountDeletion: false,
    protectedB: {
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: false,
      defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
    },
    classificationPolicies: {
      protected_b: {
        enabled: true,
        allowedModels: {},
        allowedTools: [],
        allowActions: false,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      unclassified: {
        enabled: true,
        allowedModels: {},
        allowedTools: [],
        allowActions: false,
        defaultAgentId: null,
      },
    },
    modelSpecs: {
      enforce: false,
      prioritize: false,
      list: [],
    },
  };

  const protectedBConversation: TConversation = {
    conversationId: 'new',
    endpoint: EModelEndpoint.agents,
    title: 'New Chat',
    createdAt: '',
    updatedAt: '',
    agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
    classificationMode: ClassificationMode.protected_b,
    classification: DataClassification.protected_b,
    dataClassification: DataClassification.protected_b,
    model: '',
    assistant_id: '',
    spec: null,
    iconURL: null,
    modelLabel: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveNewChatDefault.mockReturnValue({ status: 'none' });
  });

  it('does not switch back to unclassified while the saved default is still pending', () => {
    mockResolveNewChatDefault.mockReturnValue({ status: 'pending' });

    const { result } = renderHook(() =>
      useClassificationToggleHandler({
        startupConfig,
        conversation: protectedBConversation,
        setConversation: mockSetConversation,
      }),
    );

    act(() => {
      result.current('unclassified');
    });

    expect(mockSetConversation).not.toHaveBeenCalled();
    expect(mockApplyModelSpecEffects).not.toHaveBeenCalled();
  });

  it('applies spec side effects when restoring a saved spec default', () => {
    mockResolveNewChatDefault.mockReturnValue({
      status: 'valid',
      preset: {
        endpoint: 'openAI',
        model: 'gpt-5',
        spec: 'nova-spec',
        iconURL: 'https://example.com/spec-icon.svg',
        modelLabel: 'Nova Spec',
      },
    });

    const { result } = renderHook(() =>
      useClassificationToggleHandler({
        startupConfig,
        conversation: protectedBConversation,
        setConversation: mockSetConversation,
      }),
    );

    act(() => {
      result.current('unclassified');
    });

    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'openAI',
        model: 'gpt-5',
        spec: 'nova-spec',
        iconURL: 'https://example.com/spec-icon.svg',
        modelLabel: 'Nova Spec',
        classificationMode: 'unclassified',
      }),
    );
    expect(mockApplyModelSpecEffects).toHaveBeenCalledWith({
      startupConfig,
      specName: 'nova-spec',
      convoId: 'new',
    });
  });

  it('allows new-chat route params to refresh after a classification change', () => {
    const routeOwnedConversation = {
      ...protectedBConversation,
      disableParams: true,
    };

    const { result } = renderHook(() =>
      useClassificationToggleHandler({
        startupConfig,
        conversation: routeOwnedConversation,
        setConversation: mockSetConversation,
      }),
    );

    act(() => {
      result.current('unclassified');
    });

    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        disableParams: false,
        classificationMode: ClassificationMode.unclassified,
      }),
    );
  });
});
