import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import {
  Constants,
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
} from 'librechat-data-provider';
import type { TConversation, TStartupConfig } from 'librechat-data-provider';
import ChatRoute, { isInitializedChatRoute } from '~/routes/ChatRoute';

const mockNewConversation = jest.fn();
const mockResolvePlainNewChatPreset = jest.fn();
const mockClearInvalidNewChatDefault = jest.fn();
const mockGetDefaultModelSpec = jest.fn();
const mockGetModelSpecPreset = jest.fn();
const mockProcessValidSettings = jest.fn();
const mockUseGetConvoIdQuery = jest.fn();
const mockSetDeepResearch = jest.fn();
const mockSetIsTemporary = jest.fn();
const mockSetSourceAnalysis = jest.fn();
const hasSetConversation = { current: false };
let mockConversation: Partial<TConversation> | null = null;
let mockSubmission: { userMessage?: { messageId: string } } | null = null;
let mockAuthState = {
  isAuthenticated: true,
  isLoading: false,
  user: { id: 'user-1' },
  roles: { USER: true },
};
let mockStartupConfig: Partial<TStartupConfig> = {
  interface: {},
  modelSpecs: {},
};

if (typeof Request === 'undefined') {
  global.Request = class MockRequest {
    readonly url: string;
    readonly init?: RequestInit;

    constructor(input: URL | RequestInfo, init?: RequestInit) {
      this.url = String(input);
      this.init = init;
    }
  } as unknown as typeof Request;
}

jest.mock('recoil', () => ({
  useRecoilCallback: jest.fn(() => mockSetIsTemporary),
  useRecoilValue: jest.fn((atom) => (String(atom).includes('submission') ? mockSubmission : false)),
  useSetRecoilState: jest.fn((atom) =>
    String(atom) === 'Symbol(deepResearch)' ? mockSetDeepResearch : mockSetSourceAnalysis,
  ),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: jest.fn(() => ({
    data: { agents: [] },
    isLoading: false,
  })),
}));

jest.mock('~/data-provider', () => ({
  useGetConvoIdQuery: (...args) => mockUseGetConvoIdQuery(...args),
  useGetStartupConfig: jest.fn(() => ({
    data: mockStartupConfig,
  })),
  useGetEndpointsQuery: jest.fn(() => ({
    data: { agents: {} },
    isLoading: false,
  })),
}));

const mockUseAssistantListMap = jest.fn((..._args: unknown[]) => ({}));

jest.mock('~/hooks', () => ({
  useAssistantListMap: (...args) => mockUseAssistantListMap(...args),
  useIdChangeEffect: jest.fn(),
  useAppStartup: jest.fn(),
  useNewConvo: jest.fn(() => ({
    clearInvalidNewChatDefault: mockClearInvalidNewChatDefault,
    newConversation: mockNewConversation,
    resolvePlainNewChatPreset: mockResolvePlainNewChatPreset,
  })),
  useLocalize: jest.fn(() => (key) => key),
}));

jest.mock('~/routes/useAuthRedirect', () => ({
  __esModule: true,
  default: jest.fn(() => mockAuthState),
}));

jest.mock('~/Providers', () => ({
  ToolCallsMapProvider: ({ children }) => children,
  useAgentsMapContext: jest.fn(() => ({})),
}));

jest.mock('@librechat/client', () => ({
  Spinner: () => <div data-testid="route-spinner" />,
  useToastContext: jest.fn(() => ({
    showToast: jest.fn(),
  })),
}));

jest.mock('~/components/Chat/ChatView', () => ({
  __esModule: true,
  default: () => <div data-testid="chat-view" />,
}));

jest.mock('~/utils', () => ({
  getProtectedBDefaultAgentId: jest.fn(() => 'agent_NOVA_PROTECTED_B_v1_2026'),
  getDefaultModelSpec: (...args: unknown[]) => mockGetDefaultModelSpec(...args),
  getModelSpecPreset: (...args: unknown[]) => mockGetModelSpecPreset(...args),
  isProtectedBAgent: jest.fn(
    (agent) =>
      agent?.id === 'agent_NOVA_PROTECTED_B_v1_2026' || agent?.dataClassification === 'protected_b',
  ),
  isTemporaryConversation: jest.fn(() => false),
  mergeQuerySettingsWithSpec: jest.fn((specPreset, querySettings) => ({
    ...(specPreset ?? {}),
    ...querySettings,
  })),
  processValidSettings: (...args: unknown[]) => mockProcessValidSettings(...args),
  shouldHideLegacyNovaAgent: jest.fn((_startupConfig, agentId) => agentId === 'agent_NOVA_v1_2026'),
  isNotFoundError: jest.fn(() => false),
  logger: {
    log: jest.fn(),
  },
  synchronizeConversationClassification: jest.fn(({ conversation }) => ({
    ...conversation,
    classificationMode: 'protected_b',
    classification: 'protected_b',
    dataClassification: 'protected_b',
  })),
}));

jest.mock('~/common', () => ({
  NotificationSeverity: {
    WARNING: 'warning',
  },
}));

jest.mock('~/store/temporary', () => ({
  __esModule: true,
  default: {
    defaultTemporaryChat: Symbol('defaultTemporaryChat'),
    isTemporary: Symbol('isTemporary'),
  },
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    deepResearch: Symbol('deepResearch'),
    sourceAnalysis: Symbol('sourceAnalysis'),
    submissionByIndex: jest.fn((index: number) => `submissionByIndex(${index})`),
    useCreateConversationAtom: jest.fn(() => ({
      hasSetConversation,
      conversation: mockConversation,
    })),
  },
}));

describe('ChatRoute', () => {
  beforeEach(() => {
    mockAuthState = {
      isAuthenticated: true,
      isLoading: false,
      user: { id: 'user-1' },
      roles: { USER: true },
    };
    mockStartupConfig = {
      interface: {},
      modelSpecs: {},
    };
    hasSetConversation.current = false;
    mockConversation = null;
    mockSubmission = null;
    mockNewConversation.mockReset();
    mockSetDeepResearch.mockReset();
    mockSetIsTemporary.mockReset();
    mockSetSourceAnalysis.mockReset();
    mockResolvePlainNewChatPreset.mockReset().mockReturnValue({ status: 'none' });
    mockClearInvalidNewChatDefault.mockReset();
    mockGetDefaultModelSpec.mockReset().mockReturnValue(undefined);
    mockGetModelSpecPreset.mockReset().mockReturnValue(undefined);
    mockProcessValidSettings.mockReset().mockReturnValue({});
    mockUseAssistantListMap.mockReturnValue({});
    mockUseGetConvoIdQuery.mockImplementation((id) => ({
      data:
        id === 'abc'
          ? {
              conversationId: 'abc',
              title: 'Saved conversation',
              endpoint: 'agents',
            }
          : undefined,
      isError: false,
    }));
  });

  it('does not bootstrap from cached config while authentication is recovering', () => {
    mockAuthState = {
      isAuthenticated: false,
      isLoading: true,
      user: { id: 'user-1' },
      roles: { USER: true },
    };
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );
    render(React.createElement(RouterProvider, { router }));

    expect(mockNewConversation).not.toHaveBeenCalled();
  });

  it('re-initializes when the route changes from new chat to a real conversation id', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await router.navigate('/c/abc');
    });

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(2);
    });

    expect(mockNewConversation).toHaveBeenLastCalledWith({
      template: expect.objectContaining({
        conversationId: 'abc',
        title: 'Saved conversation',
      }),
      preset: expect.objectContaining({
        conversationId: 'abc',
        title: 'Saved conversation',
      }),
      modelsData: expect.any(Object),
    });
  });

  it('adopts a promoted first-turn route instead of re-initializing the live conversation', async () => {
    /**
     * `useResumableSSE` promotes `/c/new` to the real id mid-stream. Re-running
     * the bootstrap here would call `newConversation()`, which clears the
     * submission and tears the live stream down, so the promoted route must be
     * adopted as-is.
     */
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    /** The first turn's stream is live; `created` has promoted the conversation. */
    mockSubmission = { userMessage: { messageId: 'user-1' } };
    mockConversation = { conversationId: 'abc' };

    await act(async () => {
      await router.navigate('/c/abc', {
        replace: true,
        state: { promotedFromNewConversation: true },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-view')).toBeInTheDocument();
    });
    expect(mockNewConversation).toHaveBeenCalledTimes(1);
  });

  it('adopts a promoted route before the created event lands, even once the convo query resolves', async () => {
    /**
     * The promotion happens as soon as generation starts, so the in-memory
     * conversation is still `new`. The convo GET the route change kicks off must
     * not win the race and re-bootstrap over the live stream.
     */
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    mockSubmission = { userMessage: { messageId: 'user-1' } };
    mockConversation = { conversationId: Constants.NEW_CONVO as string };

    await act(async () => {
      await router.navigate('/c/abc', {
        replace: true,
        state: { promotedFromNewConversation: true },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-view')).toBeInTheDocument();
    });
    expect(mockNewConversation).toHaveBeenCalledTimes(1);
  });

  it('still initializes a promoted history entry revisited without a live stream', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    /** Back-navigation onto the replaced entry: no submission is in flight. */
    await act(async () => {
      await router.navigate('/c/abc', {
        state: { promotedFromNewConversation: true },
      });
    });

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(2);
    });
    expect(mockNewConversation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        template: expect.objectContaining({ conversationId: 'abc' }),
      }),
    );
  });

  it('keeps a temporary chat temporary across the first-turn promotion', async () => {
    /**
     * The in-memory conversation carries no `expiredAt` until the server copy
     * arrives, so the route effect must not read the promotion as "this is a
     * saved conversation" and clear the flag the composer submitted with.
     */
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    mockSubmission = { userMessage: { messageId: 'user-1' } };
    mockConversation = { conversationId: Constants.NEW_CONVO as string };
    mockSetIsTemporary.mockClear();

    await act(async () => {
      await router.navigate('/c/abc', {
        replace: true,
        state: { promotedFromNewConversation: true },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-view')).toBeInTheDocument();
    });
    expect(mockSetIsTemporary).not.toHaveBeenCalled();
    /** The promoted route also must not fetch the conversation it already holds. */
    expect(mockUseGetConvoIdQuery).toHaveBeenLastCalledWith(
      'abc',
      expect.objectContaining({ enabled: false }),
    );
  });

  it('does not call newConversation again while convo query has no data after route id change (assistants lists ready)', async () => {
    mockUseAssistantListMap.mockReturnValue({
      [EModelEndpoint.assistants]: [],
      [EModelEndpoint.azureAssistants]: [],
    });

    mockUseGetConvoIdQuery.mockImplementation(() => ({
      data: undefined,
      isError: false,
    }));

    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await router.navigate('/c/abc');
    });

    await act(async () => {
      await new Promise((r) => {
        setTimeout(r, 0);
      });
    });

    expect(mockNewConversation).toHaveBeenCalledTimes(1);
  });

  it('uses the saved new chat default when the resolver returns a preset', async () => {
    mockResolvePlainNewChatPreset.mockReturnValue({
      status: 'valid',
      preset: {
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent-custom',
      },
    });

    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        preset: {
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent-custom',
        },
        template: undefined,
      });
    });
  });

  it('uses the soft model-spec default for a fresh chat', async () => {
    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-terra' },
    };
    const terraPreset = {
      ...terraSpec.preset,
      spec: terraSpec.name,
      reasoning_effort: 'high',
    };
    mockStartupConfig = { interface: {}, modelSpecs: { list: [terraSpec] } };
    mockGetDefaultModelSpec.mockReturnValue({ softDefault: terraSpec });
    mockGetModelSpecPreset.mockReturnValue(terraPreset);

    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith(
        expect.objectContaining({
          modelsData: expect.any(Object),
          preset: terraPreset,
        }),
      );
    });
  });

  it('prepares a clean Unclassified chat with Deep Research enabled for its setup tour', async () => {
    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      {
        initialEntries: [
          {
            pathname: `/c/${Constants.NEW_CONVO}`,
            state: { guidedTourSetup: 'deep-research' },
          },
        ],
      },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => expect(mockNewConversation).toHaveBeenCalledTimes(1));
    expect(mockSetDeepResearch).toHaveBeenCalledWith(true);
    expect(mockSetSourceAnalysis).toHaveBeenCalledWith(false);
  });

  it('prepares a clean Protected B chat with Source Analysis enabled for its setup tour', async () => {
    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      {
        initialEntries: [
          {
            pathname: `/c/${Constants.NEW_CONVO}`,
            state: { guidedTourSetup: 'source-analysis' },
          },
        ],
      },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() =>
      expect(mockNewConversation).toHaveBeenCalledWith(
        expect.objectContaining({
          template: expect.objectContaining({
            agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
            classificationMode: 'protected_b',
          }),
        }),
      ),
    );
    expect(mockSetDeepResearch).toHaveBeenCalledWith(false);
    expect(mockSetSourceAnalysis).toHaveBeenCalledWith(true);
  });

  it('migrates a legacy Nova new-chat route to the Chat model-spec default', async () => {
    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-terra' },
    };
    const terraPreset = {
      ...terraSpec.preset,
      spec: terraSpec.name,
      reasoning_effort: 'high',
    };
    mockStartupConfig = { interface: {}, modelSpecs: { list: [terraSpec] } };
    mockGetDefaultModelSpec.mockReturnValue({ softDefault: terraSpec });
    mockGetModelSpecPreset.mockReturnValue(terraPreset);

    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      {
        initialEntries: [`/c/${Constants.NEW_CONVO}?agent_id=agent_NOVA_v1_2026&prompt=hello`],
      },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        preset: terraPreset,
        template: undefined,
      });
    });
  });

  it('migrates a restored legacy Nova draft to the Chat model-spec default', async () => {
    mockConversation = {
      conversationId: Constants.NEW_CONVO as string,
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent_NOVA_v1_2026',
      model: 'agent_NOVA_v1_2026',
    };
    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-terra' },
    };
    const terraPreset = {
      ...terraSpec.preset,
      spec: terraSpec.name,
      reasoning_effort: 'high',
    };
    mockStartupConfig = { interface: {}, modelSpecs: { list: [terraSpec] } };
    mockGetDefaultModelSpec.mockReturnValue({ softDefault: terraSpec });
    mockGetModelSpecPreset.mockReturnValue(terraPreset);

    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        preset: terraPreset,
        template: undefined,
      });
    });
  });

  it('does not treat a resurfaced legacy Nova draft as an initialized new-chat route', () => {
    expect(
      isInitializedChatRoute({
        hasSetConversation: true,
        initializedRouteKey: 'new:',
        currentRouteKey: 'new:',
        isLegacyNovaDraft: true,
      }),
    ).toBe(false);
  });

  it('re-initializes a new chat when the agent_id search param changes', async () => {
    mockResolvePlainNewChatPreset.mockReturnValue({
      status: 'valid',
      preset: {
        endpoint: EModelEndpoint.agents,
        agent_id: 'saved-default-agent',
      },
    });

    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?agent_id=agent-a`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    expect(mockNewConversation).toHaveBeenLastCalledWith({
      modelsData: expect.any(Object),
      template: expect.objectContaining({
        agent_id: 'agent-a',
        endpoint: EModelEndpoint.agents,
        conversationId: Constants.NEW_CONVO,
      }),
    });

    await act(async () => {
      await router.navigate(`/c/${Constants.NEW_CONVO}?agent_id=agent-b`);
    });

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(2);
    });

    expect(mockNewConversation).toHaveBeenLastCalledWith({
      modelsData: expect.any(Object),
      template: expect.objectContaining({
        agent_id: 'agent-b',
        endpoint: EModelEndpoint.agents,
        conversationId: Constants.NEW_CONVO,
      }),
    });
  });

  it('re-initializes a new chat when an explicit model spec is requested', async () => {
    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-5.6-terra' },
    };
    const terraPreset = {
      ...terraSpec.preset,
      spec: terraSpec.name,
    };
    mockStartupConfig = {
      interface: {},
      modelSpecs: {
        list: [terraSpec],
      },
    };
    mockProcessValidSettings.mockImplementation((settings) => settings);
    mockGetModelSpecPreset.mockImplementation((spec) =>
      spec?.name === terraSpec.name ? terraPreset : undefined,
    );
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?endpoint=agents`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      await router.navigate(`/c/${Constants.NEW_CONVO}?spec=tbs-nova-terra`);
    });

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(2);
    });
    expect(mockNewConversation).toHaveBeenLastCalledWith({
      modelsData: expect.any(Object),
      preset: terraPreset,
      template: undefined,
    });
  });

  it('does not reset a streamed conversation while the router is leaving the new-chat route', async () => {
    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?spec=tbs-nova-sol`] },
    );

    const { rerender } = render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    mockConversation = {
      conversationId: 'streamed-conversation',
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.6-sol',
      spec: 'tbs-nova-sol',
    };
    rerender(React.createElement(RouterProvider, { router }));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockNewConversation).toHaveBeenCalledTimes(1);
  });

  it('does not replace an explicit model spec while authenticated config is refreshing', async () => {
    mockStartupConfig = {
      interface: {},
      modelSpecs: undefined,
    };
    mockProcessValidSettings.mockImplementation((settings) => settings);
    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?spec=tbs-nova-terra`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockNewConversation).not.toHaveBeenCalled();

    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        reasoning_effort: 'high',
      },
    };
    const terraPreset = { ...terraSpec.preset, spec: terraSpec.name };
    mockStartupConfig = {
      interface: {},
      modelSpecs: { list: [terraSpec] },
    };
    mockGetModelSpecPreset.mockReturnValue(terraPreset);
    await act(async () => {
      await router.navigate(
        `/c/${Constants.NEW_CONVO}?spec=tbs-nova-terra&endpoint=${EModelEndpoint.azureOpenAI}`,
      );
    });

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        preset: terraPreset,
        template: undefined,
      });
    });
  });

  it('rehydrates an incomplete saved spec from the governed model-spec config', async () => {
    const terraSpec = {
      name: 'tbs-nova-terra',
      label: 'TBS Nova · Terra',
      preset: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        reasoning_effort: 'high',
      },
    };
    const terraPreset = { ...terraSpec.preset, spec: terraSpec.name };
    mockStartupConfig = {
      interface: {},
      modelSpecs: { list: [terraSpec] },
    };
    mockResolvePlainNewChatPreset.mockReturnValue({
      status: 'valid',
      preset: { spec: terraSpec.name },
    });
    mockGetModelSpecPreset.mockReturnValue(terraPreset);
    const router = createMemoryRouter(
      [{ path: '/c/:conversationId', element: React.createElement(ChatRoute) }],
      { initialEntries: [`/c/${Constants.NEW_CONVO}`] },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        preset: terraPreset,
        template: undefined,
      });
    });
  });

  it('classifies the Protected B default agent from a new chat route agent_id', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      {
        initialEntries: [`/c/${Constants.NEW_CONVO}?agent_id=agent_NOVA_PROTECTED_B_v1_2026`],
      },
    );

    render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledWith({
        modelsData: expect.any(Object),
        template: expect.objectContaining({
          agent_id: 'agent_NOVA_PROTECTED_B_v1_2026',
          endpoint: EModelEndpoint.agents,
          classificationMode: ClassificationMode.protected_b,
          classification: DataClassification.protected_b,
          dataClassification: DataClassification.protected_b,
        }),
      });
    });
  });

  it('holds a route-owned agent chat while the current new chat still has a different agent', () => {
    mockConversation = {
      conversationId: Constants.NEW_CONVO as string,
      endpoint: EModelEndpoint.agents,
      agent_id: 'saved-default-agent',
    };

    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?agent_id=agent-route`] },
    );

    render(React.createElement(RouterProvider, { router }));

    expect(screen.getByTestId('route-spinner')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-view')).not.toBeInTheDocument();
  });

  it('does not keep a route-owned new chat hidden after it already initialized', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/c/:conversationId',
          element: React.createElement(ChatRoute),
        },
      ],
      { initialEntries: [`/c/${Constants.NEW_CONVO}?agent_id=agent-route`] },
    );

    const { rerender } = render(React.createElement(RouterProvider, { router }));

    await waitFor(() => {
      expect(mockNewConversation).toHaveBeenCalledTimes(1);
    });

    mockConversation = {
      conversationId: Constants.NEW_CONVO as string,
      endpoint: EModelEndpoint.agents,
      agent_id: 'agent-after-toggle',
      disableParams: true,
    };

    rerender(React.createElement(RouterProvider, { router }));
    await act(async () => {
      await router.navigate(`/c/${Constants.NEW_CONVO}?agent_id=agent-route&prompt=hello`);
    });

    expect(screen.queryByTestId('route-spinner')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-view')).toBeInTheDocument();
  });
});
