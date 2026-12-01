import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TModelSpec } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import { InteractionMode } from '~/common/interaction';
import useInteractionModeSelection from './useInteractionModeSelection';
import store from '~/store';

const mockNewConversation = jest.fn();
let mockNewChatDefault: null | { type: 'spec'; specName: string } = null;
let mockModelsData: Record<string, string[]> | undefined;

const terra: TModelSpec = {
  name: 'tbs-nova-terra',
  label: 'TBS Nova · Terra',
  softDefault: true,
  preset: {
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-5.6-terra',
    reasoning_effort: 'high',
  },
};

const sol: TModelSpec = {
  name: 'tbs-nova-sol',
  label: 'TBS Nova · Sol',
  preset: {
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-6-sol',
    reasoning_effort: 'medium',
  },
};

const mockStartupConfig = {
  modelSpecs: {
    prioritize: true,
    addedEndpoints: [EModelEndpoint.agents],
    interactionModeDefaults: {
      chat: terra.name,
      work: sol.name,
    },
    list: [terra, sol],
  },
};

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: () => ({
    data: mockModelsData,
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
  useGetEndpointsQuery: () => ({
    data: { azureOpenAI: { type: 'openAI' } },
  }),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ user: { newChatDefault: mockNewChatDefault } }),
}));

jest.mock('~/hooks/useNewConvo', () => ({
  __esModule: true,
  default: () => ({ newConversation: mockNewConversation }),
}));

const buildConversation = (overrides: Partial<TConversation> = {}): TConversation =>
  ({
    conversationId: 'new',
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-5.6-terra',
    spec: terra.name,
    interactionMode: InteractionMode.chat,
    classificationMode: 'unclassified',
    classification: 'unclassified',
    dataClassification: 'unclassified',
    messages: [],
    ...overrides,
  }) as TConversation;

const wrapperWithSource = (source: 'automatic' | 'user') =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <RecoilRoot initializeState={({ set }) => set(store.modelSelectionSourceByIndex(0), source)}>
        {children}
      </RecoilRoot>
    );
  };

const wrapperWithSubmitting = (isSubmitting: boolean) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <RecoilRoot
        initializeState={({ set }) => {
          set(store.modelSelectionSourceByIndex(0), 'automatic');
          set(store.isSubmittingFamily(0), isSubmitting);
        }}
      >
        {children}
      </RecoilRoot>
    );
  };

const wrapperWithPendingFile =
  ({ file_id, size, progress }: ExtendedFile) =>
  ({ children }: { children: React.ReactNode }) => (
    <RecoilRoot
      initializeState={({ set }) => {
        set(store.modelSelectionSourceByIndex(0), 'automatic');
        set(store.filesByIndex(0), new Map([[file_id, { file_id, size, progress }]]));
      }}
    >
      {children}
    </RecoilRoot>
  );

describe('useInteractionModeSelection', () => {
  beforeEach(() => {
    localStorage.clear();
    mockNewConversation.mockReset();
    mockNewChatDefault = null;
    mockModelsData = {
      azureOpenAI: ['gpt-5.6-terra', 'gpt-6-sol'],
    };
  });

  it('switches an untouched automatic Chat draft to the Work model default', () => {
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('automatic') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({ interactionMode: InteractionMode.work }),
      preset: expect.objectContaining({
        spec: sol.name,
        model: 'gpt-6-sol',
        reasoning_effort: 'medium',
      }),
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('switches an existing automatic Work conversation back to the Chat model default', () => {
    const conversation = buildConversation({
      conversationId: 'conversation-1',
      interactionMode: InteractionMode.work,
      model: 'gpt-6-sol',
      spec: sol.name,
      reasoning_effort: 'medium',
      messages: [{ messageId: 'message-1' }],
    });
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('automatic') },
    );

    act(() => result.current(InteractionMode.chat));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({
        conversationId: 'conversation-1',
        interactionMode: InteractionMode.chat,
      }),
      preset: expect.objectContaining({
        spec: terra.name,
        model: 'gpt-5.6-terra',
        reasoning_effort: 'high',
      }),
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('switches the Chat default when stale selection provenance says it was user-selected', () => {
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('user') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({ interactionMode: InteractionMode.work }),
      preset: expect.objectContaining({
        spec: sol.name,
        model: 'gpt-6-sol',
        reasoning_effort: 'medium',
      }),
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('preserves an explicitly saved default when the mode changes', () => {
    mockNewChatDefault = { type: 'spec', specName: terra.name };
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('user') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: { ...conversation, interactionMode: InteractionMode.work },
      preset: { ...conversation, interactionMode: InteractionMode.work },
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('preserves an explicitly selected model when the mode changes', () => {
    const conversation = buildConversation({
      model: 'gpt-6-luna',
      spec: 'tbs-nova-luna',
      reasoning_effort: 'low',
    });
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('user') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: { ...conversation, interactionMode: InteractionMode.work },
      preset: { ...conversation, interactionMode: InteractionMode.work },
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('never changes the governed Protected B model', () => {
    const conversation = buildConversation({
      conversationId: 'protected-b-conversation',
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
      model: '',
      spec: null,
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
      messages: [{ messageId: 'message-1' }],
    });
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('automatic') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).not.toHaveBeenCalled();
    const updater = setConversation.mock.calls[0][0] as (current: TConversation) => TConversation;
    expect(updater(conversation)).toEqual(
      expect.objectContaining({
        conversationId: 'protected-b-conversation',
        agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
        interactionMode: InteractionMode.work,
        messages: [{ messageId: 'message-1' }],
      }),
    );
  });

  it('switches an existing automatic Chat conversation to the Work model default', () => {
    const conversation = buildConversation({
      conversationId: 'conversation-1',
      messages: [{ messageId: 'message-1' }],
      file_ids: ['file-1'],
    });
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('automatic') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({
        conversationId: 'conversation-1',
        interactionMode: InteractionMode.work,
        messages: [{ messageId: 'message-1' }],
        file_ids: ['file-1'],
      }),
      preset: expect.objectContaining({
        spec: sol.name,
        model: 'gpt-6-sol',
        reasoning_effort: 'medium',
      }),
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('preserves an explicit selection when an existing conversation changes mode', () => {
    const conversation = buildConversation({
      conversationId: 'conversation-1',
      model: 'gpt-6-luna',
      spec: 'tbs-nova-luna',
      reasoning_effort: 'low',
      messages: [{ messageId: 'message-1' }],
    });
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('user') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: { ...conversation, interactionMode: InteractionMode.work },
      preset: { ...conversation, interactionMode: InteractionMode.work },
      modelsData: expect.any(Object),
      keepAddedConvos: true,
    });
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('does not change mode while the first message is being submitted', () => {
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSubmitting(true) },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).not.toHaveBeenCalled();
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('does not change mode while an attachment is pending in the composer', () => {
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      {
        wrapper: wrapperWithPendingFile({
          file_id: 'pending-file',
          size: 128,
          progress: 1,
        }),
      },
    );

    let didChangeMode: boolean | undefined;
    act(() => {
      didChangeMode = result.current(InteractionMode.work);
    });

    expect(didChangeMode).toBe(false);
    expect(mockNewConversation).not.toHaveBeenCalled();
    expect(setConversation).not.toHaveBeenCalled();
  });

  it('does not create a mismatched mode when model data is unavailable', () => {
    mockModelsData = undefined;
    const conversation = buildConversation();
    const setConversation = jest.fn();
    const { result } = renderHook(
      () => useInteractionModeSelection({ conversation, setConversation }),
      { wrapper: wrapperWithSource('automatic') },
    );

    act(() => result.current(InteractionMode.work));

    expect(mockNewConversation).not.toHaveBeenCalled();
    expect(setConversation).not.toHaveBeenCalled();
  });
});
