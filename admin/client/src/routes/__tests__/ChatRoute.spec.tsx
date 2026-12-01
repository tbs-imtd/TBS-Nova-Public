import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import {
  Constants,
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
} from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import ChatRoute from '~/routes/ChatRoute';

const mockNewConversation = jest.fn();
const mockResolvePlainNewChatPreset = jest.fn();
const mockClearInvalidNewChatDefault = jest.fn();
const mockUseGetConvoIdQuery = jest.fn();
const hasSetConversation = { current: false };
let mockConversation: Partial<TConversation> | null = null;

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
  useRecoilCallback: jest.fn(() => jest.fn()),
  useRecoilValue: jest.fn(() => false),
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
    data: {
      interface: {},
      modelSpecs: {},
    },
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
  default: jest.fn(() => ({
    isAuthenticated: true,
    user: { id: 'user-1' },
    roles: { USER: true },
  })),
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
  getDefaultModelSpec: jest.fn(() => undefined),
  getModelSpecPreset: jest.fn(() => undefined),
  isProtectedBAgent: jest.fn(
    (agent) =>
      agent?.id === 'agent_NOVA_PROTECTED_B_v1_2026' || agent?.dataClassification === 'protected_b',
  ),
  isTemporaryConversation: jest.fn(() => false),
  mergeQuerySettingsWithSpec: jest.fn((specPreset, querySettings) => ({
    ...(specPreset ?? {}),
    ...querySettings,
  })),
  processValidSettings: jest.fn(() => ({})),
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
    useCreateConversationAtom: jest.fn(() => ({
      hasSetConversation,
      conversation: mockConversation,
    })),
  },
}));

describe('ChatRoute', () => {
  beforeEach(() => {
    hasSetConversation.current = false;
    mockConversation = null;
    mockNewConversation.mockReset();
    mockResolvePlainNewChatPreset.mockReset().mockReturnValue({ status: 'none' });
    mockClearInvalidNewChatDefault.mockReset();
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
