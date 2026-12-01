import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryKeys, EModelEndpoint, Constants } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';

import { AGENT_IDS } from '~/constants/agents';
import useNavigateToConvo from './useNavigateToConvo';

const mockNavigate = jest.fn();
const mockFetchQuery = jest.fn();
const mockGetQueryData = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockSetConvo = jest.fn();
const mockSetSubmission = jest.fn();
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
  })),
}));

jest.mock('recoil', () => ({
  useSetRecoilState: jest.fn(() => mockSetSubmission),
}));

jest.mock('~/hooks/Agents', () => ({
  useApplyModelSpecEffects: jest.fn(() => mockApplyModelSpecEffects),
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    submissionByIndex: jest.fn(() => ({ key: 'submissionByIndex' })),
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
});
