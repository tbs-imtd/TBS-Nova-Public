import { renderHook, act } from '@testing-library/react';
import { EModelEndpoint } from 'librechat-data-provider';
import type {
  TEphemeralAgent,
  TConversation,
  TMessage,
  TSubmission,
} from 'librechat-data-provider';
import useChatFunctions from '../useChatFunctions';

const mockNavigate = jest.fn();
const mockSetShowStopButton = jest.fn();
const mockSetIsSubmitting = jest.fn();
const mockGetEphemeralAgent = jest.fn<TEphemeralAgent | null | undefined, []>(() => null);
const mockSetFilesToDelete = jest.fn();
const mockGetSender = jest.fn(() => 'Assistant');
const mockGetExpiry = jest.fn(() => 'expiry-key');
const mockGetQueryData = jest.fn((_queryKey?: unknown): unknown => ({}));
const mockTrackAgentUsage = jest.fn();
const mockGetModelSpec = jest.fn();
const mockClampEphemeralAgentCapabilities = jest.fn(({ agent, isProtectedB, modelSpec }) => ({
  ...(agent ?? {}),
  ...(isProtectedB || modelSpec?.webSearch === false ? { web_search: false } : {}),
  ...(isProtectedB ? { mcp: [] } : {}),
}));
let mockDeepResearch = false;
let mockPendingWebSearchIntent = false;

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    getQueryData: mockGetQueryData,
  }),
}));

jest.mock('~/data-provider', () => ({
  startupConfigKey: jest.fn(() => ['startupConfig']),
  useTrackAgentUsageMutation: () => ({ mutate: mockTrackAgentUsage }),
}));

jest.mock('recoil', () => ({
  useRecoilValue: (atom: unknown) => {
    if (String(atom).includes('knowledgeBasesState')) {
      return [];
    }
    if (String(atom).includes('deepResearch')) {
      return mockDeepResearch;
    }
    return false;
  },
  useSetRecoilState: (atom: unknown) =>
    String(atom).includes('isSubmitting') ? mockSetIsSubmitting : mockSetShowStopButton,
  useRecoilCallback: (factory: any) =>
    factory({
      snapshot: {
        getLoadable: (atom: unknown) => ({
          state: 'hasValue',
          contents: String(atom).includes('pendingWebSearch') ? mockPendingWebSearchIntent : [],
        }),
      },
      set: jest.fn(),
      reset: jest.fn(),
    }),
}));

jest.mock('~/hooks/Files/useSetFilesToDelete', () => () => mockSetFilesToDelete);
jest.mock('~/hooks/Conversations/useGetSender', () => () => mockGetSender);
jest.mock('~/hooks/Input/useUserKey', () => () => ({ getExpiry: mockGetExpiry }));
jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: null }),
}));
jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    isTemporary: 'isTemporary',
    isSubmittingFamily: () => 'isSubmitting',
    showStopButtonByIndex: () => 'showStopButton',
    pendingManualSkillsByConvoId: () => 'pendingManualSkills',
    pendingWebSearchByConvoId: () => 'pendingWebSearch',
    messagesSiblingIdxFamily: () => 'messagesSiblingIdx',
    knowledgeBasesState: 'knowledgeBasesState',
    deepResearch: 'deepResearch',
    deepResearchIncludeWeb: 'deepResearchIncludeWeb',
    sourceAnalysis: 'sourceAnalysis',
  },
  useGetEphemeralAgent: () => mockGetEphemeralAgent,
}));
jest.mock('~/utils', () => ({
  logger: {
    log: jest.fn(),
    dir: jest.fn(),
  },
  createDualMessageContent: jest.fn(() => []),
  getModelSpec: (...args: unknown[]) => mockGetModelSpec(...args),
  clampEphemeralAgentCapabilities: (
    ...args: Parameters<typeof mockClampEphemeralAgentCapabilities>
  ) => mockClampEphemeralAgentCapabilities(...args),
  synchronizeConversationClassification: jest.fn(({ conversation }) => conversation),
  getNormalizedConversationClassification:
    jest.requireActual('~/utils/protectedB').getNormalizedConversationClassification,
  getRouteChatProjectId: jest.fn(() => null),
}));

const userMessage = (messageId: string, parentMessageId = '00000000-0000-0000-0000-000000000000') =>
  ({
    messageId,
    parentMessageId,
    conversationId: 'conversation-1',
    isCreatedByUser: true,
    sender: 'User',
    text: messageId,
  }) as TMessage;

const assistantMessage = (messageId: string, parentMessageId: string) =>
  ({
    messageId,
    parentMessageId,
    conversationId: 'conversation-1',
    isCreatedByUser: false,
    sender: 'Assistant',
    text: messageId,
  }) as TMessage;

describe('useChatFunctions regenerate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDeepResearch = false;
    mockPendingWebSearchIntent = false;
    mockGetEphemeralAgent.mockReturnValue(null);
    mockGetModelSpec.mockReturnValue(undefined);
    mockGetQueryData.mockReturnValue({});
  });

  it('keys a non-tail regenerate to the selected assistant response', () => {
    let messages = [
      userMessage('user-1'),
      assistantMessage('assistant-1', 'user-1'),
      userMessage('user-2', 'assistant-1'),
      assistantMessage('assistant-2', 'user-2'),
      userMessage('user-3', 'assistant-2'),
      assistantMessage('assistant-3', 'user-3'),
    ];
    const setMessages = jest.fn((nextMessages: TMessage[]) => {
      messages = nextMessages;
    });
    const setSubmission = jest.fn();
    const conversation = {
      conversationId: 'conversation-1',
      endpoint: EModelEndpoint.agents,
      model: 'gpt-4o',
      agent_id: 'agent-1',
    } as TConversation;

    const { result } = renderHook(() =>
      useChatFunctions({
        isSubmitting: false,
        latestMessage: messages[5],
        conversation,
        getMessages: () => messages,
        setMessages,
        setSubmission,
      }),
    );

    act(() => {
      result.current.regenerate(messages[1]);
    });

    const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
    expect(submission.userMessage.overrideParentMessageId).toBe('user-1');
    expect(submission.userMessage.responseMessageId).toBe('assistant-1_');
    expect(submission.initialResponse?.messageId).toBe('assistant-1_');
    expect(submission.initialResponse?.parentMessageId).toBe('user-1');
    expect(submission.messages.map((message) => message.messageId)).toEqual(['user-1']);
    expect(submission.regenerateMessages?.map((message) => message.messageId)).toEqual([
      'user-1',
      'assistant-1',
      'user-2',
      'assistant-2',
      'user-3',
      'assistant-3',
    ]);
    expect(
      setMessages.mock.calls.at(-1)?.[0].map((message: TMessage) => message.messageId),
    ).toEqual(['user-1', 'assistant-1_']);
    expect(messages.at(-1)?.messageId).toBe('assistant-1_');
  });

  it('parents a new ask to the persisted assistant reply after a lost first-turn stream', () => {
    /**
     * First-turn stream dropped: the route was still `/c/new`, so the cache the
     * composer reads (and `latestMessage`) ends at the first USER message, while
     * the real conversation's cache holds the persisted assistant reply. Without
     * the guard the second message parents to `user-1`, making it a sibling of
     * `assistant-1` and hiding the reply on a dead branch.
     */
    const staleNewConvoMessages = [userMessage('user-1')];
    const persistedMessages = [userMessage('user-1'), assistantMessage('assistant-1', 'user-1')];
    const setMessages = jest.fn();
    const setSubmission = jest.fn();
    const conversation = {
      conversationId: 'conversation-1',
      endpoint: EModelEndpoint.agents,
      model: 'gpt-4o',
      agent_id: 'agent-1',
    } as TConversation;
    mockGetQueryData.mockImplementation((queryKey) =>
      Array.isArray(queryKey) && queryKey[0] === 'messages' && queryKey[1] === 'conversation-1'
        ? persistedMessages
        : {},
    );

    const { result } = renderHook(() =>
      useChatFunctions({
        isSubmitting: false,
        latestMessage: staleNewConvoMessages[0],
        conversation,
        getMessages: () => staleNewConvoMessages,
        setMessages,
        setSubmission,
      }),
    );

    act(() => {
      result.current.ask({ text: 'second message' });
    });

    const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
    expect(submission.userMessage.parentMessageId).toBe('assistant-1');
    expect(submission.initialResponse?.parentMessageId).toBe(submission.userMessage.messageId);
  });

  it('leaves the parent alone when the assistant reply is still an unpersisted placeholder', () => {
    const messages = [userMessage('user-1'), assistantMessage('user-1_', 'user-1')];
    const setSubmission = jest.fn();
    const conversation = {
      conversationId: 'conversation-1',
      endpoint: EModelEndpoint.agents,
      model: 'gpt-4o',
      agent_id: 'agent-1',
    } as TConversation;

    const { result } = renderHook(() =>
      useChatFunctions({
        isSubmitting: false,
        latestMessage: messages[0],
        conversation,
        getMessages: () => messages,
        setMessages: jest.fn(),
        setSubmission,
      }),
    );

    act(() => {
      result.current.ask({ text: 'second message' });
    });

    const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
    expect(submission.userMessage.parentMessageId).toBe('user-1');
  });

  it.each([
    { state: undefined, expected: true, classification: 'unclassified' },
    { state: null, expected: true, classification: 'unclassified' },
    { state: { file_search: true }, expected: true, classification: 'unclassified' },
    { state: { web_search: false }, expected: false, classification: 'unclassified' },
    { state: undefined, expected: false, classification: 'protected_b' },
  ])(
    'submits search state for $classification with state $state',
    ({ state, expected, classification }) => {
      mockGetEphemeralAgent.mockReturnValue(state);
      const setSubmission = jest.fn();
      const { result } = renderHook(() =>
        useChatFunctions({
          isSubmitting: false,
          latestMessage: null,
          conversation: {
            conversationId: 'conversation-1',
            endpoint: EModelEndpoint.agents,
            agent_id: 'agent_123',
            dataClassification: classification,
            classificationMode: classification,
          } as TConversation,
          getMessages: () => [],
          setMessages: jest.fn(),
          setSubmission,
        }),
      );

      act(() => {
        result.current.ask({ text: 'Search the public web and cite the sources.' });
      });

      const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
      expect(submission.ephemeralAgent).toEqual({
        ...state,
        web_search: expected,
        ...(classification === 'protected_b' ? { mcp: [] } : {}),
      });
    },
  );

  it('clamps stale Web Search and Deep Research state when submitting with a Nova spec', () => {
    const setMessages = jest.fn();
    const setSubmission = jest.fn();
    const novaSpec = {
      name: 'tbs-nova-sol',
      label: 'TBS Nova · Sol',
      preset: { endpoint: EModelEndpoint.agents, agent_id: 'agent-1' },
      webSearch: false,
      deepResearch: false,
    };
    const startupConfig = {
      deepResearch: { enabled: true },
      modelSpecs: { list: [novaSpec] },
    };
    const conversation = {
      conversationId: 'conversation-1',
      endpoint: EModelEndpoint.agents,
      model: 'gpt-5.6-sol',
      agent_id: 'agent-1',
      spec: 'tbs-nova-sol',
    } as TConversation;
    mockDeepResearch = true;
    mockPendingWebSearchIntent = true;
    mockGetEphemeralAgent.mockReturnValue({ web_search: true });
    mockGetModelSpec.mockReturnValue(novaSpec);
    mockGetQueryData.mockImplementation((queryKey) =>
      Array.isArray(queryKey) && queryKey[0] === 'startupConfig' ? startupConfig : {},
    );

    const { result } = renderHook(() =>
      useChatFunctions({
        isSubmitting: false,
        latestMessage: null,
        conversation,
        getMessages: () => [],
        setMessages,
        setSubmission,
      }),
    );

    act(() => {
      result.current.ask({ text: 'Create a summary' });
    });

    const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
    expect(submission.ephemeralAgent?.web_search).toBe(false);
    expect(submission.webSearchIntent).toBeUndefined();
    expect(submission.endpointOption?.deepResearch).toBeUndefined();
  });
});

describe('useChatFunctions guardrail skill retry', () => {
  const skillId = '65f0c0ffee0000000000abcd';
  const attachment = { file_id: 'file-1', filepath: '/files/a.pdf', type: 'application/pdf' };
  const composerFile = { file_id: 'draft-file', filepath: '/draft', type: 'text/plain' };

  beforeEach(() => {
    jest.clearAllMocks();
    // Composer state that a retry of an earlier turn must never pick up.
    mockDeepResearch = true;
    mockPendingWebSearchIntent = true;
    mockGetEphemeralAgent.mockReturnValue(null);
    mockGetModelSpec.mockReturnValue(undefined);
    mockGetQueryData.mockImplementation((queryKey) =>
      Array.isArray(queryKey) && queryKey[0] === 'startupConfig'
        ? { deepResearch: { enabled: true } }
        : {},
    );
  });

  const render = (messages: TMessage[], interactionMode: 'chat' | 'work') => {
    const setSubmission = jest.fn();
    const setFiles = jest.fn();
    const { result } = renderHook(() =>
      useChatFunctions({
        isSubmitting: false,
        latestMessage: messages.at(-1) ?? null,
        conversation: {
          conversationId: 'conversation-1',
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent-1',
          interactionMode,
        } as TConversation,
        getMessages: () => messages,
        setMessages: jest.fn(),
        files: new Map([['draft-file', composerFile]]) as never,
        setFiles,
        setSubmission,
      }),
    );
    return { result, setSubmission, setFiles };
  };

  it.each(['chat', 'work'] as const)(
    'regenerates a saved %s turn once without the skill, keeping its attachments and skills',
    (interactionMode) => {
      const user = {
        ...userMessage('user-1'),
        text: 'Summarize the attached report',
        files: [attachment],
        manualSkills: ['brief-writer', 'flagged-skill'],
      } as TMessage;
      const blocked = { ...assistantMessage('assistant-1', 'user-1'), error: true } as TMessage;
      const { result, setSubmission, setFiles } = render([user, blocked], interactionMode);

      act(() => {
        result.current.regenerate(blocked, { guardrailRetry: { skillId } });
      });

      const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
      expect(submission.isRegenerate).toBe(true);
      expect(submission.guardrailRetry).toEqual({ skillId });
      expect(submission.conversation.interactionMode).toBe(interactionMode);
      expect(submission.userMessage.text).toBe('Summarize the attached report');
      expect(submission.userMessage.files).toEqual([attachment]);
      // The server, not the client, removes the flagged skill; the user's picks are sent as-is.
      expect(submission.manualSkills).toEqual(['brief-writer', 'flagged-skill']);
      expect(submission.initialResponse?.metadata?.guardrailSkillRetry).toBe(true);
      expect(submission.endpointOption.deepResearch).toBeUndefined();
      expect(submission.webSearchIntent).toBeUndefined();
      expect(setFiles).not.toHaveBeenCalled();
    },
  );

  it.each(['chat', 'work'] as const)(
    'resends a %s turn rejected before generation under its original parent',
    (interactionMode) => {
      const rejected = { guardrailRejectedBeforeGeneration: true };
      const messages = [
        userMessage('user-1'),
        assistantMessage('assistant-1', 'user-1'),
        {
          ...userMessage('user-2', 'assistant-1'),
          text: 'Draft the memo',
          files: [attachment],
          manualSkills: ['flagged-skill'],
          metadata: rejected,
        } as TMessage,
        {
          ...assistantMessage('error-2', 'user-2'),
          error: true,
          metadata: rejected,
        } as TMessage,
      ];
      const { result, setSubmission, setFiles } = render(messages, interactionMode);

      act(() => {
        result.current.regenerate(messages[3], { guardrailRetry: { skillId } });
      });

      const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
      expect(submission.isRegenerate).toBe(false);
      expect(submission.guardrailRetry).toEqual({ skillId });
      expect(submission.conversation.interactionMode).toBe(interactionMode);
      expect(submission.userMessage.text).toBe('Draft the memo');
      expect(submission.userMessage.parentMessageId).toBe('assistant-1');
      expect(submission.userMessage.files).toEqual([attachment]);
      expect(submission.manualSkills).toEqual(['flagged-skill']);
      expect(submission.messages.map((message) => message.messageId)).toEqual([
        'user-1',
        'assistant-1',
      ]);
      expect(submission.initialResponse?.metadata?.guardrailSkillRetry).toBe(true);
      expect(submission.endpointOption.deepResearch).toBeUndefined();
      expect(submission.webSearchIntent).toBeUndefined();
      expect(setFiles).not.toHaveBeenCalled();
    },
  );

  it('sends no retry field on an ordinary regenerate', () => {
    const user = userMessage('user-1');
    const blocked = { ...assistantMessage('assistant-1', 'user-1'), error: true } as TMessage;
    mockDeepResearch = false;
    const { result, setSubmission } = render([user, blocked], 'chat');

    act(() => {
      result.current.regenerate(blocked);
    });

    const submission = setSubmission.mock.calls.at(-1)?.[0] as TSubmission;
    expect(submission.guardrailRetry).toBeUndefined();
    expect(submission.initialResponse?.metadata).toBeUndefined();
  });
});
