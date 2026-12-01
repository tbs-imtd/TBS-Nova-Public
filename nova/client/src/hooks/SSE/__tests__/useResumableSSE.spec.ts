import { getDefaultStore } from 'jotai';
import { renderHook, act } from '@testing-library/react';
import {
  Constants,
  QueryKeys,
  StepEvents,
  UsageEvents,
  LocalStorageKeys,
  request,
  GUARDRAIL_REVIEW_EVENT,
  GUARDRAIL_PREPARATION_EVENT,
} from 'librechat-data-provider';
import type { TSubmission } from 'librechat-data-provider';

type SSEEventListener = (e: Partial<MessageEvent> & { responseCode?: number }) => void;

interface MockSSEInstance {
  addEventListener: jest.Mock;
  stream: jest.Mock;
  close: jest.Mock;
  headers: Record<string, string>;
  _listeners: Record<string, SSEEventListener>;
  _emit: (event: string, data?: Partial<MessageEvent> & { responseCode?: number }) => void;
}

const mockSSEInstances: MockSSEInstance[] = [];

jest.mock('sse.js', () => ({
  SSE: jest.fn().mockImplementation(() => {
    const listeners: Record<string, SSEEventListener> = {};
    const instance: MockSSEInstance = {
      addEventListener: jest.fn((event: string, cb: SSEEventListener) => {
        listeners[event] = cb;
      }),
      stream: jest.fn(),
      close: jest.fn(),
      headers: {},
      _listeners: listeners,
      _emit: (event, data = {}) => listeners[event]?.(data as MessageEvent),
    };
    mockSSEInstances.push(instance);
    return instance;
  }),
}));

const mockSetQueryData = jest.fn();
const mockGetQueryData = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockRemoveQueries = jest.fn();
const mockFindAll = jest.fn((): Array<{ queryKey: unknown[] }> => []);
const mockQueryClient = {
  setQueryData: mockSetQueryData,
  getQueryData: mockGetQueryData,
  invalidateQueries: mockInvalidateQueries,
  removeQueries: mockRemoveQueries,
  getQueryCache: () => ({
    findAll: mockFindAll,
  }),
};

/**
 * Stand-in for the React Router location. `mockNavigate` mutates it, so
 * assertions below read the ROUTER location — the value `useLocation()` /
 * `useParams()` report — rather than `window.location`, which the hook must no
 * longer drive with a bare `history.replaceState`.
 */
const routerLocation: { pathname: string; state: unknown; key: string } = {
  pathname: `/c/${Constants.NEW_CONVO}`,
  state: null,
  key: 'entry-1',
};
let routerEntryCount = 1;
const mockNavigate = jest.fn((to: string, options?: { replace?: boolean; state?: unknown }) => {
  routerEntryCount += 1;
  routerLocation.pathname = to.split('?')[0];
  routerLocation.state = options?.state ?? null;
  routerLocation.key = `entry-${routerEntryCount}`;
});
const setRouterLocation = (pathname: string) => {
  routerEntryCount += 1;
  routerLocation.pathname = pathname;
  routerLocation.state = null;
  routerLocation.key = `entry-${routerEntryCount}`;
};
const mockUseLocation = jest.fn(() => routerLocation);

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => mockQueryClient,
}));

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useLocation: () => mockUseLocation(),
  useNavigate: () => mockNavigate,
}));

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useSetRecoilState: () => jest.fn(),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    activeRunFamily: jest.fn(),
    abortScrollFamily: jest.fn(),
    showStopButtonByIndex: jest.fn(),
  },
}));

jest.mock('~/hooks/useLocalize', () => {
  const en = jest.requireActual('~/locales/en/translation.json');
  return { __esModule: true, default: () => (key: string) => en[key] ?? key };
});

const mockAnnouncePolite = jest.fn();
jest.mock('~/Providers/AnnouncerContext', () => ({
  useLiveAnnouncer: () => ({ announcePolite: mockAnnouncePolite, announceAssertive: jest.fn() }),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({ token: 'test-token', isAuthenticated: true }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { balance: { enabled: false } } }),
  useGetUserBalance: () => ({ refetch: jest.fn() }),
  queueTitleGeneration: jest.fn(),
  streamStatusQueryKey: (conversationId: string) => ['streamStatus', conversationId],
}));

const mockErrorHandler = jest.fn();
const mockFinalHandler = jest.fn();
const mockStepHandler = jest.fn();
const mockContentHandler = jest.fn();
const mockCreatedHandler = jest.fn();
const mockSetIsSubmitting = jest.fn();
const mockClearStepMaps = jest.fn();
const mockContextHandler = jest.fn();
const mockUsageHandler = jest.fn();
const mockTapStream = jest.fn();
const mockTapContent = jest.fn();
const mockFinalizeUsage = jest.fn();
const mockResetLive = jest.fn();
const mockBackfillUsage = jest.fn();
const mockRequestPost = request.post as jest.Mock;

jest.mock('~/hooks/SSE/useEventHandlers', () => {
  const actual = jest.requireActual('~/hooks/SSE/useEventHandlers');
  return {
    __esModule: true,
    ...actual,
    default: jest.fn(() => ({
      errorHandler: mockErrorHandler,
      finalHandler: mockFinalHandler,
      createdHandler: mockCreatedHandler,
      attachmentHandler: jest.fn(),
      stepHandler: mockStepHandler,
      contentHandler: mockContentHandler,
      resetContentHandler: jest.fn(),
      syncStepMessage: jest.fn(),
      clearStepMaps: mockClearStepMaps,
      messageHandler: jest.fn(),
      setIsSubmitting: mockSetIsSubmitting,
      setShowStopButton: jest.fn(),
    })),
  };
});

jest.mock('~/hooks/SSE/useUsageHandler', () =>
  jest.fn(() => ({
    contextHandler: mockContextHandler,
    usageHandler: mockUsageHandler,
    tapStream: mockTapStream,
    tapContent: mockTapContent,
    finalizeUsage: mockFinalizeUsage,
    resetLive: mockResetLive,
    backfillUsage: mockBackfillUsage,
  })),
);

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    createPayload: jest.fn(() => ({
      payload: { model: 'gpt-4o' },
      server: '/api/agents/chat',
    })),
    removeNullishValues: jest.fn((v: unknown) => v),
    apiBaseUrl: jest.fn(() => ''),
    request: {
      post: jest.fn().mockResolvedValue({ streamId: 'stream-123' }),
      refreshToken: jest.fn(),
      dispatchTokenUpdatedEvent: jest.fn(),
    },
  };
});

import useResumableSSE from '~/hooks/SSE/useResumableSSE';
import {
  guardrailPreparationAtom,
  setGuardrailPreparation,
  guardrailPreparationNewStreamAtom,
} from '~/store/guardrailPreparation';

const CONV_ID = 'conv-abc-123';

type PartialSubmission = {
  conversation: { conversationId?: string | Constants };
  userMessage: Record<string, unknown>;
  messages: never[];
  isTemporary: boolean;
  initialResponse: Record<string, unknown>;
  endpointOption: { endpoint: string };
};

const buildSubmission = (overrides: Partial<PartialSubmission> = {}): TSubmission => {
  const conversationId = overrides.conversation?.conversationId ?? CONV_ID;
  return {
    conversation: { conversationId },
    userMessage: {
      messageId: 'msg-1',
      conversationId,
      text: 'Hello',
      isCreatedByUser: true,
      sender: 'User',
      parentMessageId: '00000000-0000-0000-0000-000000000000',
    },
    messages: [],
    isTemporary: false,
    initialResponse: {
      messageId: 'resp-1',
      conversationId,
      text: '',
      isCreatedByUser: false,
      sender: 'Assistant',
    },
    endpointOption: { endpoint: 'agents' },
    ...overrides,
  } as unknown as TSubmission;
};

const buildChatHelpers = () => ({
  setMessages: jest.fn(),
  getMessages: jest.fn(() => []),
  setConversation: jest.fn(),
  setIsSubmitting: mockSetIsSubmitting,
  newConversation: jest.fn(),
});

const getLastSSE = (): MockSSEInstance => {
  const sse = mockSSEInstances[mockSSEInstances.length - 1];
  expect(sse).toBeDefined();
  return sse;
};

describe('useResumableSSE - 404 error path', () => {
  beforeEach(() => {
    mockSSEInstances.length = 0;
    localStorage.clear();
    mockErrorHandler.mockClear();
    mockFinalHandler.mockClear();
    mockStepHandler.mockClear();
    mockContentHandler.mockClear();
    mockCreatedHandler.mockClear();
    mockClearStepMaps.mockClear();
    mockContextHandler.mockClear();
    mockUsageHandler.mockClear();
    mockTapStream.mockClear();
    mockTapContent.mockClear();
    mockFinalizeUsage.mockClear();
    mockResetLive.mockClear();
    mockBackfillUsage.mockClear();
    mockSetIsSubmitting.mockClear();
    mockSetQueryData.mockClear();
    mockGetQueryData.mockClear();
    mockInvalidateQueries.mockClear();
    mockRemoveQueries.mockClear();
    mockFindAll.mockClear();
    mockNavigate.mockClear();
    setRouterLocation(`/c/${Constants.NEW_CONVO}`);
    mockRequestPost.mockResolvedValue({ streamId: 'stream-123' });
    window.history.pushState({}, '', `/c/${Constants.NEW_CONVO}`);
  });

  const seedDraft = (conversationId: string) => {
    localStorage.setItem(`${LocalStorageKeys.TEXT_DRAFT}${conversationId}`, 'draft text');
    localStorage.setItem(`${LocalStorageKeys.FILES_DRAFT}${conversationId}`, '[]');
  };

  it.each(['guardrail_blocked', 'guardrail_harm', 'guardrail_unavailable'])(
    'marks %s rejected before generation as an unsaved turn',
    async (code) => {
      mockRequestPost.mockRejectedValue({ response: { data: { code } } });
      const submission = buildSubmission();
      const { unmount } = renderHook(() => useResumableSSE(submission, buildChatHelpers()));
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockErrorHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          guardrailRejectedBeforeGeneration: true,
          data: { text: JSON.stringify({ code }) },
          submission,
        }),
      );
      expect(mockSSEInstances).toHaveLength(0);
      unmount();
    },
  );

  it('keeps the rejected request and raw response body out of the console', async () => {
    const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const body = { code: 'guardrail_blocked', guardrail: { errorId } };
    const rawBody = JSON.stringify(body);
    // Axios keeps the raw response body on the request alongside the parsed data.
    const xhr = { status: 422, responseText: rawBody, response: rawBody };
    mockRequestPost.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 422'), {
        isAxiosError: true,
        code: 'ERR_BAD_REQUEST',
        config: { url: '/api/agents/chat', data: '{"text":"Synthetic request marker"}' },
        request: xhr,
        response: { status: 422, data: body, request: xhr, config: {} },
      }),
    );
    const submission = buildSubmission();
    const { unmount } = renderHook(() => useResumableSSE(submission, buildChatHelpers()));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockErrorHandler).toHaveBeenCalledWith(
      expect.objectContaining({ data: { text: rawBody } }),
    );
    expect(consoleError).toHaveBeenCalledWith('[ResumableSSE] Error starting generation:', {
      status: 422,
      code: 'guardrail_blocked',
      errorId,
    });
    for (const args of consoleError.mock.calls) {
      for (const arg of args) {
        expect(arg).not.toBeInstanceOf(Error);
        expect(JSON.stringify(arg)).not.toContain('Synthetic request marker');
        expect(JSON.stringify(arg) ?? '').not.toContain('responseText');
      }
    }
    consoleError.mockRestore();
    unmount();
  });

  const render404Scenario = async (conversationId = CONV_ID) => {
    const submission = buildSubmission({ conversation: { conversationId } });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();

    await act(async () => {
      sse._emit('error', { responseCode: 404 });
    });

    return { sse, unmount, chatHelpers };
  };

  it('clears the text and files draft from localStorage on 404', async () => {
    seedDraft(CONV_ID);
    expect(localStorage.getItem(`${LocalStorageKeys.TEXT_DRAFT}${CONV_ID}`)).not.toBeNull();
    expect(localStorage.getItem(`${LocalStorageKeys.FILES_DRAFT}${CONV_ID}`)).not.toBeNull();

    const { unmount } = await render404Scenario(CONV_ID);

    expect(localStorage.getItem(`${LocalStorageKeys.TEXT_DRAFT}${CONV_ID}`)).toBeNull();
    expect(localStorage.getItem(`${LocalStorageKeys.FILES_DRAFT}${CONV_ID}`)).toBeNull();
    unmount();
  });

  it('invalidates message cache and clears stream status on 404 instead of showing error', async () => {
    const { unmount } = await render404Scenario(CONV_ID);

    expect(mockErrorHandler).not.toHaveBeenCalled();
    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ['messages', CONV_ID],
    });
    expect(mockRemoveQueries).toHaveBeenCalledWith({
      queryKey: ['streamStatus', CONV_ID],
    });
    expect(mockClearStepMaps).toHaveBeenCalled();
    expect(mockResetLive).toHaveBeenCalledWith(
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    expect(mockSetIsSubmitting).toHaveBeenCalledWith(false);
    unmount();
  });

  it('clears both TEXT and FILES drafts for new-convo when conversationId is absent', async () => {
    localStorage.setItem(`${LocalStorageKeys.TEXT_DRAFT}${Constants.NEW_CONVO}`, 'unsent message');
    localStorage.setItem(`${LocalStorageKeys.FILES_DRAFT}${Constants.NEW_CONVO}`, '[]');

    const submission = buildSubmission({ conversation: {} });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('error', { responseCode: 404 });
    });

    expect(localStorage.getItem(`${LocalStorageKeys.TEXT_DRAFT}${Constants.NEW_CONVO}`)).toBeNull();
    expect(
      localStorage.getItem(`${LocalStorageKeys.FILES_DRAFT}${Constants.NEW_CONVO}`),
    ).toBeNull();
    unmount();
  });

  it('invalidates the stream conversation id on 404 for a new conversation', async () => {
    mockFindAll.mockReturnValue([{ queryKey: [QueryKeys.allConversations] }]);
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('error', { responseCode: 404 });
    });

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: [QueryKeys.messages, 'stream-123'],
    });
    expect(mockRemoveQueries).toHaveBeenCalledWith({
      queryKey: ['streamStatus', 'stream-123'],
    });

    const allConversationWrites = mockSetQueryData.mock.calls.filter(
      ([queryKey]) => Array.isArray(queryKey) && queryKey[0] === QueryKeys.allConversations,
    );
    expect(allConversationWrites).toHaveLength(2);

    const removeUpdater = allConversationWrites[1][1] as (data: {
      pages: { conversations: { conversationId: string }[]; nextCursor: null }[];
      pageParams: never[];
    }) => { pages: { conversations: { conversationId: string }[] }[] };
    const result = removeUpdater({
      pages: [
        {
          conversations: [{ conversationId: 'stream-123' }, { conversationId: 'other' }],
          nextCursor: null,
        },
      ],
      pageParams: [],
    });
    expect(result.pages[0].conversations).toEqual([{ conversationId: 'other' }]);
    unmount();
  });

  it('closes the SSE connection on 404', async () => {
    const { sse, unmount } = await render404Scenario();

    expect(sse.close).toHaveBeenCalled();
    unmount();
  });

  it('seeds sidebar and message caches for a new conversation once the stream id is known', async () => {
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.conversation, 'stream-123'],
      expect.any(Function),
    );
    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.messages, 'stream-123'],
      expect.arrayContaining([
        expect.objectContaining({ messageId: 'msg-1', conversationId: 'stream-123' }),
        expect.objectContaining({ messageId: 'msg-1_', conversationId: 'stream-123' }),
      ]),
    );
    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.messages, Constants.NEW_CONVO],
      expect.arrayContaining([
        expect.objectContaining({ messageId: 'msg-1', conversationId: 'stream-123' }),
      ]),
    );
    expect(mockFindAll).toHaveBeenCalledWith([QueryKeys.allConversations], { exact: false });

    unmount();
  });

  it('routes new conversations using the conversation id returned by generation start', async () => {
    mockRequestPost.mockResolvedValue({
      streamId: 'stream-123',
      conversationId: 'conversation-456',
    });
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.conversation, 'conversation-456'],
      expect.any(Function),
    );
    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.messages, 'conversation-456'],
      expect.arrayContaining([
        expect.objectContaining({ messageId: 'msg-1', conversationId: 'conversation-456' }),
      ]),
    );
    /**
     * The first-turn URL change must be a real router navigation: this used to
     * assert `window.location.pathname`, which passed while React Router stayed
     * on `new` for the whole first turn (the desync behind the orphaned reply).
     */
    expect(mockNavigate).toHaveBeenCalledWith(
      '/c/conversation-456',
      expect.objectContaining({ replace: true }),
    );
    expect(routerLocation.pathname).toBe('/c/conversation-456');
    expect(routerLocation.state).toEqual(
      expect.objectContaining({ promotedFromNewConversation: true }),
    );
    unmount();
  });

  it('keeps embedded conversations out of routing and global conversation caches', async () => {
    mockRequestPost.mockResolvedValue({
      streamId: 'builder-stream',
      conversationId: 'builder-conversation',
    });
    const submission = buildSubmission({
      conversation: { conversationId: Constants.NEW_CONVO },
      userMessage: {
        messageId: 'builder-message',
        conversationId: Constants.NEW_CONVO,
        text: 'Build an agent',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'builder-message_',
        conversationId: Constants.NEW_CONVO,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
      isTemporary: true,
    });
    const chatHelpers = buildChatHelpers();
    const onConversationStarted = jest.fn();

    const { unmount } = renderHook(() =>
      useResumableSSE(submission, chatHelpers, true, 2, {
        embedded: true,
        onConversationStarted,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(onConversationStarted).toHaveBeenCalledWith('builder-conversation');
    expect(jest.requireMock('~/hooks/SSE/useEventHandlers').default).toHaveBeenCalledWith(
      expect.objectContaining({ embedded: true }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(routerLocation.pathname).toBe(`/c/${Constants.NEW_CONVO}`);
    expect(mockSetQueryData).not.toHaveBeenCalled();
    expect(mockFindAll).not.toHaveBeenCalled();
    expect(getLastSSE().stream).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('aborts an embedded generation that starts after its consumer unmounts', async () => {
    let resolveStart: (value: { streamId: string; conversationId: string }) => void = () => {};
    mockRequestPost
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveStart = resolve;
          }),
      )
      .mockResolvedValueOnce({ success: true });
    const submission = buildSubmission({ isTemporary: true });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() =>
      useResumableSSE(submission, chatHelpers, true, 2, { embedded: true }),
    );

    unmount();
    await act(async () => {
      resolveStart({
        streamId: 'late-builder-stream',
        conversationId: 'late-builder-conversation',
      });
      await Promise.resolve();
    });

    expect(mockRequestPost).toHaveBeenNthCalledWith(
      2,
      '/api/agents/chat/abort',
      expect.objectContaining({
        streamId: 'late-builder-stream',
        conversationId: 'late-builder-conversation',
        isTemporary: true,
      }),
    );
    expect(mockSSEInstances).toHaveLength(0);
  });

  it('hydrates the submission conversation id before created handlers run', async () => {
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          created: true,
          message: {
            messageId: 'msg-1',
            conversationId: 'stream-123',
          },
        }),
      });
    });

    expect(mockCreatedHandler).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        conversation: expect.objectContaining({ conversationId: 'stream-123' }),
        userMessage: expect.objectContaining({ conversationId: 'stream-123' }),
      }),
    );
    expect(routerLocation.pathname).toBe('/c/stream-123');
    unmount();
  });

  it('surfaces a failed finalize through the error handler instead of swallowing it', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockFinalHandler.mockImplementationOnce(() => {
      throw new Error('finalize blew up');
    });
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          final: true,
          conversation: { conversationId: CONV_ID },
          responseMessage: { messageId: 'resp-1', text: 'done' },
        }),
      });
    });

    expect(mockErrorHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId: CONV_ID,
          parentMessageId: 'msg-1',
          text: JSON.stringify({ type: 'stream_finalize_failed' }),
        }),
        submission: expect.objectContaining({
          userMessage: expect.objectContaining({ messageId: 'msg-1' }),
        }),
      }),
    );
    expect(mockSetIsSubmitting).toHaveBeenCalledWith(false);
    consoleError.mockRestore();
    unmount();
  });

  it('keeps a finalized answer when usage accounting throws', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockFinalizeUsage.mockImplementationOnce(() => {
      throw new Error('usage accounting blew up');
    });
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          final: true,
          conversation: { conversationId: CONV_ID },
          responseMessage: { messageId: 'resp-1', text: 'done' },
        }),
      });
    });

    /**
     * `errorHandler` rebuilds the thread from `submission.messages` (empty on a
     * first turn), so letting a usage failure reach it would wipe the finalized,
     * server-persisted answer from the view and the cache.
     */
    expect(mockFinalHandler).toHaveBeenCalledTimes(1);
    expect(mockErrorHandler).not.toHaveBeenCalled();
    consoleError.mockRestore();
    unmount();
  });

  it('does not promote the URL onto a `/c/new` the user opened while the POST was in flight', async () => {
    let resolveStart: (value: { streamId: string; conversationId: string }) => void = () => {};
    mockRequestPost.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    /** "New chat": same pathname, a different history entry. */
    setRouterLocation(`/c/${Constants.NEW_CONVO}`);

    await act(async () => {
      resolveStart({ streamId: 'stream-123', conversationId: 'conversation-456' });
      await Promise.resolve();
    });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(routerLocation.pathname).toBe(`/c/${Constants.NEW_CONVO}`);
    unmount();
  });

  it('leaves a generation that starts after teardown to be resumed instead of subscribing', async () => {
    let resolveStart: (value: { streamId: string; conversationId: string }) => void = () => {};
    mockRequestPost.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    unmount();
    await act(async () => {
      resolveStart({ streamId: 'late-stream', conversationId: CONV_ID });
      await Promise.resolve();
    });

    /** No SSE was opened, so nothing leaks past the effect that would close it. */
    expect(mockSSEInstances).toHaveLength(0);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockSetQueryData).toHaveBeenCalledWith(['activeJobs'], expect.any(Function));
  });

  it('ignores empty keepalive message frames without logging parse errors', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      getLastSSE()._emit('message', { data: '' });
    });

    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
    unmount();
  });

  it('replays pre-created steps with the server-hydrated response identity', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const oauthStep = {
      event: StepEvents.ON_RUN_STEP,
      data: {
        id: 'oauth-step',
        runId: Constants.USE_PRELIM_RESPONSE_MESSAGE_ID,
        index: 0,
        stepDetails: {
          type: 'tool_calls',
          tool_calls: [
            {
              id: 'oauth-call',
              name: `oauth${Constants.mcp_delimiter}Google-Workspace`,
              args: '',
            },
          ],
        },
      },
    };
    const responseStep = {
      event: StepEvents.ON_RUN_STEP,
      data: {
        id: 'response-step',
        runId: 'server-response',
        index: 1,
        stepDetails: { type: 'message_creation' },
      },
    };
    const sse = getLastSSE();

    await act(async () => {
      sse._emit('message', { data: JSON.stringify(oauthStep) });
      sse._emit('message', { data: JSON.stringify(responseStep) });
    });

    expect(mockStepHandler).toHaveBeenCalledTimes(1);
    expect(mockStepHandler).toHaveBeenLastCalledWith(
      oauthStep,
      expect.objectContaining({
        initialResponse: expect.objectContaining({ messageId: 'resp-1' }),
      }),
    );

    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          created: true,
          message: {
            messageId: 'server-user',
            conversationId: CONV_ID,
            parentMessageId: submission.userMessage.parentMessageId,
          },
        }),
      });
    });

    expect(mockCreatedHandler).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        userMessage: expect.objectContaining({ messageId: 'server-user' }),
        initialResponse: expect.objectContaining({
          messageId: 'server-user_',
          parentMessageId: 'server-user',
        }),
      }),
    );
    expect(mockStepHandler).toHaveBeenCalledTimes(3);
    for (const callNumber of [2, 3]) {
      expect(mockStepHandler).toHaveBeenNthCalledWith(
        callNumber,
        expect.any(Object),
        expect.objectContaining({
          initialResponse: expect.objectContaining({
            messageId: 'server-user_',
            parentMessageId: 'server-user',
          }),
        }),
      );
    }

    unmount();
  });

  it('routes live usage events through the token accounting handlers', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    const tokenUsage = {
      runId: 'research-response',
      seq: 1,
      input_tokens: 1000,
      output_tokens: 300,
    };
    const contextUsage = {
      runId: 'research-response',
      usedTokens: 1000,
    };

    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({ event: UsageEvents.ON_TOKEN_USAGE, data: tokenUsage }),
      });
      sse._emit('message', {
        data: JSON.stringify({ event: UsageEvents.ON_CONTEXT_USAGE, data: contextUsage }),
      });
    });

    expect(mockUsageHandler).toHaveBeenCalledWith(
      tokenUsage,
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    expect(mockContextHandler).toHaveBeenCalledWith(
      contextUsage,
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    expect(mockStepHandler).not.toHaveBeenCalled();
    unmount();
  });

  it('backfills usage and context from a resume snapshot without pending events', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const collectedUsage = [
      {
        runId: 'research-response',
        seq: 1,
        input_tokens: 1000,
        output_tokens: 300,
      },
    ];
    const contextUsage = {
      runId: 'research-response',
      usedTokens: 1000,
    };

    await act(async () => {
      getLastSSE()._emit('message', {
        data: JSON.stringify({
          sync: true,
          resumeState: { collectedUsage, contextUsage },
          pendingEvents: [],
        }),
      });
    });

    expect(mockBackfillUsage).toHaveBeenCalledWith(
      collectedUsage,
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    expect(mockContextHandler).toHaveBeenCalledWith(
      contextUsage,
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    expect(mockUsageHandler).not.toHaveBeenCalled();
    unmount();
  });

  it('feeds streamed and replayed content into live token estimation', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    const delta = { delta: { content: [{ text: 'Live research output' }] } };
    const replayedUsage = {
      runId: 'research-response',
      seq: 2,
      input_tokens: 500,
      output_tokens: 200,
    };

    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          created: true,
          message: {
            ...submission.userMessage,
            messageId: 'server-user',
          },
        }),
      });
      sse._emit('message', {
        data: JSON.stringify({ event: StepEvents.ON_MESSAGE_DELTA, data: delta }),
      });
      sse._emit('message', {
        data: JSON.stringify({ type: 'text', text: 'Completed report', index: 0 }),
      });
      sse._emit('message', {
        data: JSON.stringify({
          sync: true,
          resumeState: {},
          pendingEvents: [
            { event: UsageEvents.ON_TOKEN_USAGE, data: replayedUsage },
            { event: StepEvents.ON_REASONING_DELTA, data: delta },
            { type: 'text', text: 'Replayed report', index: 1 },
          ],
        }),
      });
    });

    expect(mockTapStream).toHaveBeenCalledWith(
      delta,
      expect.objectContaining({
        userMessage: expect.objectContaining({ messageId: 'server-user' }),
      }),
    );
    expect(mockTapContent).toHaveBeenCalledWith(
      'Completed report',
      expect.objectContaining({
        userMessage: expect.objectContaining({ messageId: 'server-user' }),
      }),
    );
    expect(mockUsageHandler).toHaveBeenCalledWith(
      replayedUsage,
      expect.objectContaining({
        userMessage: expect.objectContaining({ messageId: 'server-user' }),
      }),
    );
    expect(mockTapContent).toHaveBeenCalledWith('Replayed report', expect.any(Object));
    expect(mockStepHandler).toHaveBeenCalledTimes(2);
    expect(mockContentHandler).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('finalizes token accounting with the completed research messages', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const finalData = {
      final: true,
      conversation: { conversationId: CONV_ID },
      requestMessage: submission.userMessage,
      responseMessage: {
        ...submission.initialResponse,
        metadata: {
          deepResearch: { researchKind: 'unclassified_web' },
          usage: { input: 600, output: 300, cacheRead: 400, cacheWrite: 0 },
        },
      },
    };

    await act(async () => {
      getLastSSE()._emit('message', { data: JSON.stringify(finalData) });
    });

    expect(mockFinalHandler).toHaveBeenCalledWith(finalData, expect.any(Object));
    expect(mockFinalizeUsage).toHaveBeenCalledWith(
      finalData,
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    unmount();
  });

  it('treats new-chat submissions without a parent id as initial conversations', async () => {
    const submission = buildSubmission({
      conversation: { conversationId: Constants.NEW_CONVO },
      userMessage: {
        messageId: 'msg-1',
        conversationId: Constants.NEW_CONVO,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: Constants.NEW_CONVO,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          created: true,
          conversationId: 'stream-123',
          message: {
            messageId: 'msg-1',
            conversationId: 'stream-123',
          },
        }),
      });
    });

    expect(mockSetQueryData).toHaveBeenCalledWith(
      [QueryKeys.messages, 'stream-123'],
      expect.arrayContaining([
        expect.objectContaining({ messageId: 'msg-1', conversationId: 'stream-123' }),
      ]),
    );
    expect(routerLocation.pathname).toBe('/c/stream-123');
    unmount();
  });

  it('does not navigate on created events for existing conversations', async () => {
    setRouterLocation(`/c/${CONV_ID}`);
    window.history.pushState({}, '', `/c/${CONV_ID}`);
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('message', {
        data: JSON.stringify({
          created: true,
          message: {
            messageId: 'msg-1',
            conversationId: CONV_ID,
          },
        }),
      });
    });

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(routerLocation.pathname).toBe(`/c/${CONV_ID}`);
    unmount();
  });

  it.each([undefined, 500, 503])(
    'does not call errorHandler for responseCode %s (reconnect path)',
    async (responseCode) => {
      const submission = buildSubmission();
      const chatHelpers = buildChatHelpers();

      const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

      await act(async () => {
        await Promise.resolve();
      });

      const sse = getLastSSE();

      await act(async () => {
        sse._emit('error', { responseCode });
      });

      expect(mockErrorHandler).not.toHaveBeenCalled();
      expect(mockResetLive).not.toHaveBeenCalled();
      unmount();
    },
  );

  it('treats responseCode === 0 with raw SSE buffer data as transport failure (reconnect path)', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();

    await act(async () => {
      sse._emit('error', {
        responseCode: 0,
        data: 'event: message\ndata: {"created":true,"message":{}}\n\n',
      });
    });

    expect(mockErrorHandler).not.toHaveBeenCalled();
    unmount();
  });

  it('does not call errorHandler for HTTP HTML payloads (reconnect path)', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();

    await act(async () => {
      sse._emit('error', {
        responseCode: 503,
        data: '<!DOCTYPE html><html><body>upstream error</body></html>',
      });
    });

    expect(mockErrorHandler).not.toHaveBeenCalled();
    unmount();
  });

  it('does not call errorHandler for non-JSON payloads without responseCode (reconnect path)', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();

    await act(async () => {
      sse._emit('error', {
        data: '<!DOCTYPE html><html><body>closed connection</body></html>',
      });
    });

    expect(mockErrorHandler).not.toHaveBeenCalled();
    unmount();
  });

  it('parses and surfaces server-sent error events (no responseCode, JSON data)', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();

    const errorPayload = JSON.stringify({
      error: JSON.stringify({ type: 'token_limit' }),
    });

    await act(async () => {
      sse._emit('error', { data: errorPayload });
    });

    expect(mockErrorHandler).toHaveBeenCalledTimes(1);
    expect(mockResetLive).toHaveBeenCalledWith(
      expect.objectContaining({ userMessage: expect.objectContaining({ messageId: 'msg-1' }) }),
    );
    unmount();
  });

  it('clears pending usage after reconnect attempts are exhausted', async () => {
    const submission = buildSubmission();
    const chatHelpers = buildChatHelpers();
    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    jest.useFakeTimers();
    const sse = getLastSSE();
    await act(async () => {
      for (let attempt = 0; attempt <= 5; attempt++) {
        sse._emit('error', { responseCode: 503 });
      }
    });

    expect(mockResetLive).toHaveBeenCalledTimes(1);
    expect(mockErrorHandler).toHaveBeenCalledTimes(1);
    jest.clearAllTimers();
    jest.useRealTimers();
    unmount();
  });

  it('removes the optimistic sidebar row when a new conversation errors before created', async () => {
    mockFindAll.mockReturnValue([{ queryKey: [QueryKeys.allConversations] }]);
    const submission = buildSubmission({
      conversation: {},
      userMessage: {
        messageId: 'msg-1',
        conversationId: null,
        text: 'Hello',
        isCreatedByUser: true,
        sender: 'User',
        parentMessageId: Constants.NO_PARENT,
      },
      initialResponse: {
        messageId: 'msg-1_',
        conversationId: null,
        text: '',
        isCreatedByUser: false,
        sender: 'Assistant',
      },
    });
    const chatHelpers = buildChatHelpers();

    const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers));

    await act(async () => {
      await Promise.resolve();
    });

    const sse = getLastSSE();
    await act(async () => {
      sse._emit('error', { data: JSON.stringify({ error: 'failed before created' }) });
    });

    const allConversationWrites = mockSetQueryData.mock.calls.filter(
      ([queryKey]) => Array.isArray(queryKey) && queryKey[0] === QueryKeys.allConversations,
    );
    expect(allConversationWrites).toHaveLength(2);

    const removeUpdater = allConversationWrites[1][1] as (data: {
      pages: { conversations: { conversationId: string }[]; nextCursor: null }[];
      pageParams: never[];
    }) => { pages: { conversations: { conversationId: string }[] }[] };
    const result = removeUpdater({
      pages: [
        {
          conversations: [{ conversationId: 'stream-123' }, { conversationId: 'other' }],
          nextCursor: null,
        },
      ],
      pageParams: [],
    });
    expect(result.pages[0].conversations).toEqual([{ conversationId: 'other' }]);
    expect(mockErrorHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        submission: expect.objectContaining({
          conversation: expect.objectContaining({ conversationId: 'stream-123' }),
        }),
      }),
    );
    unmount();
  });

  describe('safety preparation progress', () => {
    const progressOf = (streamId: string) =>
      getDefaultStore().get(guardrailPreparationAtom)[streamId];

    afterEach(() => {
      getDefaultStore().set(guardrailPreparationAtom, {});
      getDefaultStore().set(guardrailPreparationNewStreamAtom, null);
    });

    it('tracks its own stream, ignores malformed events, and clears only it when final', async () => {
      // Another conversation's pending preparation must survive this stream's lifecycle.
      setGuardrailPreparation('other-stream', { phase: 'preparing', completed: 1, total: 4 });
      const submission = buildSubmission();
      const { unmount } = renderHook(() => useResumableSSE(submission, buildChatHelpers()));
      await act(async () => {
        await Promise.resolve();
      });
      const sse = getLastSSE();
      await act(async () => {
        sse._emit('message', {
          data: JSON.stringify({
            event: GUARDRAIL_PREPARATION_EVENT,
            data: { phase: 'preparing', completed: 3, total: 8 },
          }),
        });
        sse._emit('message', {
          data: JSON.stringify({
            event: GUARDRAIL_PREPARATION_EVENT,
            data: { phase: 'preparing', completed: 9, total: 8, text: 'not allowed' },
          }),
        });
      });
      expect(progressOf('stream-123')).toEqual({ phase: 'preparing', completed: 3, total: 8 });
      expect(mockStepHandler).not.toHaveBeenCalled();
      await act(async () => {
        sse._emit('message', {
          data: JSON.stringify({
            final: true,
            conversation: { conversationId: 'stream-123' },
            responseMessage: { messageId: 'resp-1', text: 'done' },
          }),
        });
      });
      expect(progressOf('stream-123')).toBeUndefined();
      expect(progressOf('other-stream')).toEqual({ phase: 'preparing', completed: 1, total: 4 });
      unmount();
    });

    it('links a new conversation to its stream and restores progress on resume', async () => {
      // A stream's identifier is its conversation's.
      mockRequestPost.mockResolvedValueOnce({
        streamId: 'stream-123',
        conversationId: 'stream-123',
      });
      const submission = buildSubmission({
        conversation: { conversationId: Constants.NEW_CONVO },
      });
      const chatHelpers = buildChatHelpers();
      const { rerender, unmount } = renderHook(
        ({ current }: { current: TSubmission | null }) => useResumableSSE(current, chatHelpers),
        { initialProps: { current: submission as TSubmission | null } },
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(getDefaultStore().get(guardrailPreparationNewStreamAtom)).toBe('stream-123');
      await act(async () => {
        getLastSSE()._emit('message', {
          data: JSON.stringify({
            sync: true,
            resumeState: { guardrailPreparation: { phase: 'reviewing', completed: 0, total: 2 } },
            pendingEvents: [],
          }),
        });
      });
      expect(progressOf('stream-123')).toEqual({ phase: 'reviewing', completed: 0, total: 2 });
      // Stopping clears its progress and the new-conversation link.
      rerender({ current: null });
      expect(progressOf('stream-123')).toBeUndefined();
      expect(getDefaultStore().get(guardrailPreparationNewStreamAtom)).toBeNull();
      unmount();
    });
  });

  describe('AI guardrail review outcomes', () => {
    const userMessage = {
      messageId: 'msg-1',
      conversationId: CONV_ID,
      text: 'Hello',
      isCreatedByUser: true,
    };
    const review = (data: unknown) => ({
      data: JSON.stringify({ event: GUARDRAIL_REVIEW_EVENT, data }),
    });

    afterEach(() => {
      getDefaultStore().set(guardrailPreparationAtom, {});
      mockAnnouncePolite.mockClear();
    });

    it('merges cumulative approvals on the request, announces rises only, and keeps them at final', async () => {
      let messages: Array<Record<string, unknown>> = [userMessage];
      const chatHelpers = {
        ...buildChatHelpers(),
        getMessages: jest.fn(() => messages),
        setMessages: jest.fn((next: Array<Record<string, unknown>>) => {
          messages = next;
        }),
      };
      const { unmount } = renderHook(() =>
        useResumableSSE(buildSubmission(), chatHelpers as never),
      );
      await act(async () => {
        await Promise.resolve();
      });
      const sse = getLastSSE();
      await act(async () => {
        sse._emit('message', {
          data: JSON.stringify({
            event: GUARDRAIL_PREPARATION_EVENT,
            data: { phase: 'ai_review', completed: 0, total: 1 },
          }),
        });
      });
      expect(getDefaultStore().get(guardrailPreparationAtom)['stream-123']?.phase).toBe(
        'ai_review',
      );
      await act(async () => {
        sse._emit('message', review({ decision: 'approved', count: 1 }));
        // Malformed, extended and blocking outcomes never add an approval.
        sse._emit('message', review({ decision: 'approved', reason: 'model text' }));
        sse._emit('message', review({ decision: 'maybe' }));
        sse._emit('message', review({ decision: 'upheld' }));
        sse._emit('message', review({ decision: 'approved', count: 2 }));
        // Repeated, older and count-less events never inflate the cumulative total.
        sse._emit('message', review({ decision: 'approved', count: 2 }));
        sse._emit('message', review({ decision: 'approved', count: 1 }));
        sse._emit('message', review({ decision: 'approved' }));
      });
      // Any review outcome ends the review progress.
      expect(getDefaultStore().get(guardrailPreparationAtom)['stream-123']).toBeUndefined();
      expect(messages[0].metadata).toEqual({ guardrailReview: { decision: 'approved', count: 2 } });
      expect(mockAnnouncePolite).toHaveBeenCalledTimes(2);
      expect(mockAnnouncePolite).toHaveBeenCalledWith({
        message: 'AI review approved a safety flag. Your request continues.',
        isStatus: true,
      });
      expect(mockStepHandler).not.toHaveBeenCalled();

      await act(async () => {
        sse._emit('message', {
          data: JSON.stringify({
            final: true,
            conversation: { conversationId: CONV_ID },
            requestMessage: { ...userMessage, metadata: { classification: 'unclassified' } },
            responseMessage: { messageId: 'resp-1', text: 'done' },
          }),
        });
      });
      const [finalData] = mockFinalHandler.mock.calls[mockFinalHandler.mock.calls.length - 1];
      expect(finalData.requestMessage.metadata).toEqual({
        classification: 'unclassified',
        guardrailReview: { decision: 'approved', count: 2 },
      });
      unmount();
    });

    it('keeps an earlier approval on the request when a later hit ends in an error', async () => {
      const { unmount } = renderHook(() => useResumableSSE(buildSubmission(), buildChatHelpers()));
      await act(async () => {
        await Promise.resolve();
      });
      const sse = getLastSSE();
      await act(async () => {
        sse._emit('message', review({ decision: 'approved' }));
        sse._emit('error', {
          data: JSON.stringify({
            code: 'guardrail_blocked',
            guardrail: { guardrailReview: { decision: 'upheld' } },
          }),
        });
      });
      const call = mockErrorHandler.mock.calls[mockErrorHandler.mock.calls.length - 1]?.[0];
      expect(call?.submission.userMessage.metadata).toEqual({
        guardrailReview: { decision: 'approved', count: 1 },
      });
      unmount();
    });

    it('replays pending review events on resume without changing a persisted count', async () => {
      const persisted = {
        ...userMessage,
        metadata: { guardrailReview: { decision: 'approved', count: 2 } },
      };
      let messages: Array<Record<string, unknown>> = [persisted];
      const chatHelpers = {
        ...buildChatHelpers(),
        getMessages: jest.fn(() => messages),
        setMessages: jest.fn((next: Array<Record<string, unknown>>) => {
          messages = next;
        }),
      };
      const submission = buildSubmission({ userMessage: persisted });
      const { unmount } = renderHook(() => useResumableSSE(submission, chatHelpers as never));
      await act(async () => {
        await Promise.resolve();
      });
      const sse = getLastSSE();
      await act(async () => {
        sse._emit('message', {
          data: JSON.stringify({
            sync: true,
            resumeState: {
              guardrailReview: { decision: 'approved', count: 2 },
              guardrailPreparation: { phase: 'reviewing', completed: 0, total: 1 },
            },
            pendingEvents: [
              { event: GUARDRAIL_REVIEW_EVENT, data: { decision: 'approved', count: 1 } },
              { event: GUARDRAIL_REVIEW_EVENT, data: { decision: 'approved', count: 2 } },
            ],
          }),
        });
      });
      expect(messages[0]).toBe(persisted);
      expect(mockAnnouncePolite).not.toHaveBeenCalled();
      // Restored outcomes keep the snapshot's current progress.
      expect(getDefaultStore().get(guardrailPreparationAtom)['stream-123']?.phase).toBe(
        'reviewing',
      );
      expect(mockStepHandler).not.toHaveBeenCalled();
      await act(async () => {
        sse._emit('message', review({ decision: 'approved', count: 3 }));
      });
      expect(messages[0].metadata).toEqual({ guardrailReview: { decision: 'approved', count: 3 } });
      expect(mockAnnouncePolite).toHaveBeenCalledTimes(1);
      // A reconnect that re-seeds the shown message restores the caption silently.
      messages = [userMessage];
      await act(async () => {
        sse._emit('message', review({ decision: 'approved', count: 3 }));
      });
      expect(messages[0].metadata).toEqual({ guardrailReview: { decision: 'approved', count: 3 } });
      expect(mockAnnouncePolite).toHaveBeenCalledTimes(1);
      unmount();
    });
  });
});
