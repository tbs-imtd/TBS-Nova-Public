import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryKeys, EModelEndpoint, Constants } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';

import { AGENT_IDS } from '~/constants/agents';
import useNavigateToConvo from './useNavigateToConvo';

const mockNavigate = jest.fn();
const mockFetchQuery = jest.fn();
const mockGetQueryData = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockRemoveQueries = jest.fn();
const mockSetConvo = jest.fn();
const mockSetSubmission = jest.fn();
const mockSetModelSelectionSource = jest.fn();
const mockClearAllConversations = jest.fn();
const mockClearAllLatestMessages = jest.fn();
const mockApplyModelSpecEffects = jest.fn();
const hasSetConversation = { current: false };

jest.mock('react-router-dom', () => ({
  useNavigate: jest.fn(() => mockNavigate),
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: jest.fn(() => ({
    fetchQuery: mockFetchQuery,
    getQueryData: mockGetQueryData,
    invalidateQueries: mockInvalidateQueries,
    removeQueries: mockRemoveQueries,
  })),
}));

jest.mock('recoil', () => ({
  useSetRecoilState: jest.fn((state: { key?: string }) =>
    state.key === 'modelSelectionSourceByIndex' ? mockSetModelSelectionSource : mockSetSubmission,
  ),
}));

jest.mock('~/hooks/Agents', () => ({
  useApplyModelSpecEffects: jest.fn(() => mockApplyModelSpecEffects),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    submissionByIndex: jest.fn(() => ({ key: 'submissionByIndex' })),
    modelSelectionSourceByIndex: jest.fn(() => ({ key: 'modelSelectionSourceByIndex' })),
    useClearConvoState: jest.fn(() => mockClearAllConversations),
    useClearLatestMessages: jest.fn(() => mockClearAllLatestMessages),
    useCreateConversationAtom: jest.fn(() => ({
      hasSetConversation,
      setConversation: mockSetConvo,
    })),
  },
}));

jest.mock('~/utils', () => {
  const actualUtils = jest.requireActual('~/utils');
  return {
    ...actualUtils,
    clearMessagesCache: jest.fn(),
    clearModelForNonEphemeralAgent: jest.fn(),
    logger: { log: jest.fn(), warn: jest.fn(), error: jest.fn() },
  };
});

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      getConversationById: jest.fn(),
    },
  };
});

describe('useNavigateToConvo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    hasSetConversation.current = false;

    mockGetQueryData.mockImplementation((queryKey: unknown) => {
      if (Array.isArray(queryKey) && queryKey[0] === QueryKeys.startupConfig) {
        return {
          protectedB: {
            enabled: true,
            allowedModels: {},
            allowedTools: [],
            defaultAgentId: AGENT_IDS.PROTECTED_B_DEFAULT,
          },
        };
      }

      if (Array.isArray(queryKey) && queryKey[0] === QueryKeys.endpoints) {
        return {
          [EModelEndpoint.agents]: {},
        };
      }

      return undefined;
    });
  });

  it('normalizes a fetched unclassified conversation away from the Protected B default agent', async () => {
    const fetchedConversation = {
      conversationId: 'convo-1',
      endpoint: EModelEndpoint.agents,
      title: 'Test Conversation',
      createdAt: '',
      updatedAt: '',
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: AGENT_IDS.PROTECTED_B_DEFAULT,
      model: '',
      assistant_id: '',
      spec: null,
      iconURL: null,
      modelLabel: null,
    } as TConversation;

    mockFetchQuery.mockResolvedValue(fetchedConversation);

    const { result } = renderHook(() => useNavigateToConvo());

    act(() => {
      result.current.navigateToConvo(fetchedConversation, {
        currentConvoId: String(Constants.NEW_CONVO),
      });
    });

    await waitFor(() => expect(mockSetConvo).toHaveBeenCalled());

    expect(mockSetConvo).toHaveBeenCalledWith(
      expect.objectContaining({
        classificationMode: 'unclassified',
        classification: 'unclassified',
        dataClassification: 'unclassified',
        agent_id: AGENT_IDS.DEFAULT,
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/c/convo-1');
  });

  it('navigates to an existing conversation before the fresh data request resolves', async () => {
    let resolveFetch: (value: TConversation) => void = () => undefined;
    const sidebarConversation = {
      conversationId: 'convo-immediate',
      endpoint: EModelEndpoint.agents,
      title: 'Sidebar Title',
      createdAt: '',
      updatedAt: '',
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
      agent_id: AGENT_IDS.DEFAULT,
      model: '',
      assistant_id: '',
      spec: null,
      iconURL: null,
      modelLabel: null,
    } as TConversation;
    const fetchPromise = new Promise<TConversation>((resolve) => {
      resolveFetch = resolve;
    });
    mockFetchQuery.mockReturnValue(fetchPromise);

    const { result } = renderHook(() => useNavigateToConvo());

    act(() => {
      result.current.navigateToConvo(sidebarConversation, {
        currentConvoId: String(Constants.NEW_CONVO),
      });
    });

    expect(mockNavigate).toHaveBeenCalledWith('/c/convo-immediate');
    expect(mockSetConvo).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'convo-immediate',
        title: 'Sidebar Title',
      }),
    );

    await act(async () => {
      resolveFetch({
        ...sidebarConversation,
        title: 'Fresh Title',
      });
      await fetchPromise;
    });

    await waitFor(() =>
      expect(mockSetConvo).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 'convo-immediate',
          title: 'Fresh Title',
        }),
      ),
    );
    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });
});
