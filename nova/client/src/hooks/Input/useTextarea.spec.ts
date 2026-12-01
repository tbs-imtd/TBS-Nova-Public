import type React from 'react';
import { act, renderHook } from '@testing-library/react';
import useTextarea from './useTextarea';

type AgentMapEntry = {
  id: string;
  name: string;
};

type AgentsMapFixture = Record<string, AgentMapEntry> | undefined;

const mockSetActivePrompt = jest.fn();
let mockAgentsMap: AgentsMapFixture;
let mockConversation: {
  endpoint?: string;
  agent_id?: string;
  assistant_id?: string;
};

jest.mock('recoil', () => ({
  useRecoilState: jest.fn(() => [undefined, mockSetActivePrompt]),
  useRecoilValue: jest.fn((atom: string) => (atom === 'lang' ? 'en' : false)),
}));

jest.mock('~/store', () => ({
  activePromptByIndex: (index: number) => `activePromptByIndex-${index}`,
  ephemeralAgentByConvoId: () => 'ephemeralAgent',
  enterToSend: 'enterToSend',
  lang: 'lang',
}));

jest.mock('~/hooks', () => ({
  useAgentCapabilities: () => ({
    contextEnabled: false,
    fileSearchEnabled: false,
    codeEnabled: false,
  }),
  useAgentToolPermissions: () => ({
    fileSearchAllowedByAgent: false,
    codeAllowedByAgent: false,
  }),
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: [] } }),
  useLocalize: () => (key: string, values?: { 0?: string }) => {
    if (key === 'com_endpoint_agent_placeholder') {
      return 'Please select an Agent';
    }
    if (key === 'com_endpoint_message') {
      return 'Message';
    }
    if (key === 'com_endpoint_message_new') {
      return `Message ${values?.[0] ?? ''}`.trim();
    }
    if (key === 'com_endpoint_ai') {
      return 'AI';
    }
    return key;
  },
}));

jest.mock('~/utils', () => ({
  checkIfScrollable: jest.fn(() => false),
  forceResize: jest.fn(),
  getEntity: ({
    endpoint,
    agentsMap,
    agent_id,
  }: {
    endpoint?: string | null;
    agentsMap?: AgentsMapFixture;
    agent_id?: string;
  }) => ({
    entity: endpoint === 'agents' ? agentsMap?.[agent_id ?? ''] : undefined,
    isAgent: endpoint === 'agents',
    isAssistant: false,
  }),
  getEntityName: ({ name }: { name?: string }) => name ?? '',
  getLocalizedAgentName: ({ agent }: { agent?: Partial<AgentMapEntry> | null }) =>
    agent?.name ?? '',
  insertTextAtCursor: jest.fn(),
}));

jest.mock('~/Providers/AgentsMapContext', () => ({
  useAgentsMapContext: () => mockAgentsMap,
}));

jest.mock('~/Providers/AssistantsMapContext', () => ({
  useAssistantsMapContext: () => ({}),
}));

jest.mock('~/hooks/Conversations/useGetSender', () => () => () => 'AI');

jest.mock('~/hooks/Files/useFileHandling', () => () => ({
  handleFiles: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useInteractionHealthCheck: () => jest.fn(),
}));

jest.mock('~/Providers/ChatContext', () => ({
  useChatContext: () => ({
    index: 0,
    conversation: mockConversation,
    isSubmitting: false,
    filesLoading: false,
    setFilesLoading: jest.fn(),
  }),
}));

jest.mock('~/hooks/Messages/useLatestMessage', () => ({
  useLatestMessage: () => null,
}));

const makeRefs = () => ({
  submitButtonRef: {
    current: document.createElement('button'),
  } as React.RefObject<HTMLButtonElement>,
  textAreaRef: {
    current: document.createElement('textarea'),
  } as React.RefObject<HTMLTextAreaElement>,
});

const renderUseTextarea = () => {
  const refs = makeRefs();
  renderHook(() =>
    useTextarea({
      ...refs,
      setIsScrollable: jest.fn(),
    }),
  );
  act(() => {
    jest.advanceTimersByTime(90);
  });
  const textArea = refs.textAreaRef.current;
  if (textArea == null) {
    throw new Error('Expected textarea ref to be initialized');
  }
  return textArea;
};

describe('useTextarea agent placeholder hydration', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockAgentsMap = undefined;
    mockConversation = {
      endpoint: 'agents',
      agent_id: 'agent-route',
    };
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('keeps the neutral message placeholder while an existing agent id waits for the agents map', () => {
    const textArea = renderUseTextarea();

    expect(textArea.getAttribute('placeholder')).toBe('Message');
  });

  it('asks the user to select an agent when no agent id exists', () => {
    mockConversation = {
      endpoint: 'agents',
    };

    const textArea = renderUseTextarea();

    expect(textArea.getAttribute('placeholder')).toBe('Please select an Agent');
  });

  it('asks the user to select an agent when the loaded agents map does not contain the agent id', () => {
    mockAgentsMap = {};

    const textArea = renderUseTextarea();

    expect(textArea.getAttribute('placeholder')).toBe('Please select an Agent');
  });

  it('uses the agent name after the agents map resolves', () => {
    mockAgentsMap = {
      'agent-route': {
        id: 'agent-route',
        name: 'TBS Nova Protected B',
      },
    };

    const textArea = renderUseTextarea();

    expect(textArea.getAttribute('placeholder')).toBe('Message TBS Nova Protected B');
  });
});
