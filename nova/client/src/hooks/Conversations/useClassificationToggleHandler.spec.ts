import { act, renderHook } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import {
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
  InteractionMode,
  LocalStorageKeys,
} from 'librechat-data-provider';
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
    localStorage.clear();
    mockResolveNewChatDefault.mockReturnValue({ status: 'none' });
  });

  it('does not switch back to unclassified while the saved default is still pending', () => {
    mockResolveNewChatDefault.mockReturnValue({ status: 'pending' });

    const { result } = renderHook(
      () =>
        useClassificationToggleHandler({
          startupConfig,
          conversation: protectedBConversation,
          setConversation: mockSetConversation,
        }),
      { wrapper: RecoilRoot },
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

    const { result } = renderHook(
      () =>
        useClassificationToggleHandler({
          startupConfig,
          conversation: protectedBConversation,
          setConversation: mockSetConversation,
        }),
      { wrapper: RecoilRoot },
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
      interactionMode: undefined,
      isProtectedB: false,
    });
  });

  it('allows new-chat route params to refresh after a classification change', () => {
    const routeOwnedConversation = {
      ...protectedBConversation,
      disableParams: true,
    };

    const { result } = renderHook(
      () =>
        useClassificationToggleHandler({
          startupConfig,
          conversation: routeOwnedConversation,
          setConversation: mockSetConversation,
        }),
      { wrapper: RecoilRoot },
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

  it('uses the current mode default after an automatic selection crosses Protected B modes', () => {
    const modeStartupConfig: TStartupConfig = {
      ...startupConfig,
      modelSpecs: {
        enforce: false,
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
              promptPrefix: 'Nova system prompt',
              reasoning_effort: 'high',
            },
          },
          {
            name: 'tbs-nova-sol',
            label: 'TBS Nova · Sol',
            preset: {
              endpoint: EModelEndpoint.azureOpenAI,
              model: 'gpt-5.6-sol',
              promptPrefix: 'Nova system prompt',
              reasoning_effort: 'medium',
            },
          },
        ],
      },
    };
    const terraConversation: TConversation = {
      ...protectedBConversation,
      endpoint: EModelEndpoint.azureOpenAI,
      agent_id: '',
      model: 'gpt-5.6-terra',
      spec: 'tbs-nova-terra',
      promptPrefix: 'Nova system prompt',
      reasoning_effort: 'high',
      interactionMode: InteractionMode.chat,
      classificationMode: ClassificationMode.unclassified,
      classification: DataClassification.unclassified,
      dataClassification: DataClassification.unclassified,
    };
    const { result, rerender } = renderHook(
      ({ conversation }: { conversation: TConversation }) =>
        useClassificationToggleHandler({
          startupConfig: modeStartupConfig,
          conversation,
          setConversation: mockSetConversation,
        }),
      {
        initialProps: { conversation: terraConversation },
        wrapper: RecoilRoot,
      },
    );

    act(() => result.current('protected_b'));
    const protectedConversation = mockSetConversation.mock.calls.at(-1)?.[0] as TConversation;
    rerender({
      conversation: { ...protectedConversation, interactionMode: InteractionMode.work },
    });
    mockSetConversation.mockClear();

    act(() => result.current('unclassified'));

    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionMode: InteractionMode.work,
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-sol',
        spec: 'tbs-nova-sol',
        promptPrefix: 'Nova system prompt',
        reasoning_effort: 'medium',
        classificationMode: ClassificationMode.unclassified,
      }),
    );
  });

  it('restores a manual Unclassified selection after a Protected B draft refresh', () => {
    const modeStartupConfig: TStartupConfig = {
      ...startupConfig,
      modelSpecs: {
        enforce: false,
        prioritize: true,
        interactionModeDefaults: {
          chat: 'tbs-nova-terra',
          work: 'tbs-nova-sol',
        },
        list: [
          {
            name: 'tbs-nova-terra',
            label: 'TBS Nova · Terra',
            preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-terra' },
          },
          {
            name: 'tbs-nova-sol',
            label: 'TBS Nova · Sol',
            preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-sol' },
          },
          {
            name: 'tbs-nova-luna',
            label: 'TBS Nova · Luna',
            preset: {
              endpoint: EModelEndpoint.azureOpenAI,
              model: 'gpt-5.6-luna',
              reasoning_effort: 'low',
            },
          },
        ],
      },
    };
    localStorage.setItem(
      `${LocalStorageKeys.LAST_CONVO_SETUP}_0`,
      JSON.stringify({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-luna',
        spec: 'tbs-nova-luna',
        reasoning_effort: 'low',
        interactionMode: InteractionMode.chat,
        classificationMode: ClassificationMode.unclassified,
        dataClassification: DataClassification.unclassified,
        modelSelectionSource: 'user',
      }),
    );

    const { result } = renderHook(
      () =>
        useClassificationToggleHandler({
          startupConfig: modeStartupConfig,
          conversation: {
            ...protectedBConversation,
            interactionMode: InteractionMode.work,
          },
          setConversation: mockSetConversation,
        }),
      { wrapper: RecoilRoot },
    );

    act(() => result.current('unclassified'));

    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        interactionMode: InteractionMode.work,
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-luna',
        spec: 'tbs-nova-luna',
        reasoning_effort: 'low',
        classificationMode: ClassificationMode.unclassified,
      }),
    );
  });
});
