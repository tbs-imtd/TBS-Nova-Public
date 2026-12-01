/**
 * White-box integration test for `useTitleGeneration`'s effect logic.
 *
 * Complements the helper unit tests in `queries.test.ts` by driving the REAL
 * hook (real React state/effects) with a controllable react-query surface, so
 * the stateful decisions — eligibility after stream completion, success application,
 * defer-while-active, and the post-completion `resetQueries` remount — are
 * deterministically locked down without timer/async flakiness.
 *
 * `~/utils` re-exports from `@librechat/client` (framer-motion peer, absent in
 * jsdom); mocked to the two symbols the hook uses. react-query is mocked so we
 * control `activeJobIds`, the per-conversation query results, and spy the
 * QueryClient — the hook's own React effects still run for real.
 */
let mockActiveJobIds: string[] = [];
let queuedConversationId: string;
let mockQueriesResults: Array<{
  isSuccess?: boolean;
  isError?: boolean;
  data?: { title: string };
  error?: unknown;
}> = [];
let mockCapturedQueries: Array<{ queryKey: unknown[] }> = [];

const mockSetQueryData = jest.fn();
const mockRemoveQueries = jest.fn();
const mockResetQueries = jest.fn();
const mockUpdateConvoInAllQueries = jest.fn();

jest.mock('@tanstack/react-query', () => ({
  useQuery: jest.fn(() => ({ data: { activeJobIds: mockActiveJobIds } })),
  useQueries: jest.fn(({ queries }: { queries: Array<{ queryKey: unknown[] }> }) => {
    mockCapturedQueries = queries;
    return mockQueriesResults;
  }),
  useQueryClient: jest.fn(() => ({
    setQueryData: mockSetQueryData,
    removeQueries: mockRemoveQueries,
    resetQueries: mockResetQueries,
  })),
}));

jest.mock('~/utils', () => ({
  isNotFoundError: (error: unknown): boolean => {
    if (error != null && typeof error === 'object') {
      return (error as { response?: { status?: number } }).response?.status === 404;
    }
    return false;
  },
  updateConvoInAllQueries: (...args: unknown[]) => mockUpdateConvoInAllQueries(...args),
}));

jest.mock('librechat-data-provider', () => ({
  apiBaseUrl: () => '',
  QueryKeys: { conversation: 'conversation', activeJobs: 'activeJobs' },
  request: { get: jest.fn() },
  dataService: { genTitle: jest.fn(), getActiveJobs: jest.fn() },
}));

import { renderHook, act } from '@testing-library/react';
import {
  useTitleGeneration,
  genTitleQueryKey,
  queueTitleGeneration,
  markTitleGenerationProcessed,
} from '../queries';

const notFound = { response: { status: 404 } };

/** queryKeys passed to the latest `useQueries` call (i.e. the ready-to-fetch set). */
const eligibleKeys = () => mockCapturedQueries.map((q) => JSON.stringify(q.queryKey));
const isEligible = (id: string) => eligibleKeys().includes(JSON.stringify(genTitleQueryKey(id)));
const queueTestTitle = (id: string) => {
  queuedConversationId = id;
  act(() => queueTitleGeneration(id));
};

beforeEach(() => {
  mockActiveJobIds = [];
  mockQueriesResults = [];
  mockCapturedQueries = [];
  jest.clearAllMocks();
});

afterEach(() => {
  markTitleGenerationProcessed(queuedConversationId);
});

describe('useTitleGeneration — eligibility', () => {
  it('waits until the stream completes before fetching the title', () => {
    mockActiveJobIds = ['conv-fin'];

    const { rerender } = renderHook(() => useTitleGeneration(true));
    queueTestTitle('conv-fin');
    expect(isEligible('conv-fin')).toBe(false);

    // Stream completes — the conversation leaves the active set.
    mockActiveJobIds = [];
    rerender();
    expect(isEligible('conv-fin')).toBe(true);
  });
});

describe('useTitleGeneration — result handling', () => {
  it('applies the fetched title to the conversation caches on success', () => {
    const { rerender } = renderHook(() => useTitleGeneration(true));
    queueTestTitle('conv-ok');

    mockQueriesResults = [{ isSuccess: true, isError: false, data: { title: 'Quantum Chat' } }];
    rerender();

    expect(mockSetQueryData).toHaveBeenCalledWith(
      ['conversation', 'conv-ok'],
      expect.any(Function),
    );
    expect(mockUpdateConvoInAllQueries).toHaveBeenCalled();

    const call = mockSetQueryData.mock.calls.find(
      ([key]) => JSON.stringify(key) === JSON.stringify(['conversation', 'conv-ok']),
    );
    const updater = call?.[1] as (c?: { title?: string }) => { title?: string };
    expect(updater({ title: 'New Chat' })).toEqual(
      expect.objectContaining({ title: 'Quantum Chat' }),
    );
    expect(isEligible('conv-ok')).toBe(false);
  });

  it('defers a failed lookup when active job data arrives after it starts', () => {
    const { rerender } = renderHook(() => useTitleGeneration(true));
    queueTestTitle('conv-active404');

    mockActiveJobIds = ['conv-active404'];
    mockQueriesResults = [{ isError: true, isSuccess: false, error: notFound }];
    rerender();

    expect(mockRemoveQueries).toHaveBeenCalledWith(genTitleQueryKey('conv-active404'));
    expect(mockResetQueries).not.toHaveBeenCalled();
  });

  it('a 404 after the stream completes forces a fresh fetch via resetQueries', () => {
    const { rerender } = renderHook(() => useTitleGeneration(true));
    queueTestTitle('conv-done404');

    mockQueriesResults = [{ isError: true, isSuccess: false, error: notFound }];
    rerender();

    expect(mockResetQueries).toHaveBeenCalledWith(genTitleQueryKey('conv-done404'));
  });
});
