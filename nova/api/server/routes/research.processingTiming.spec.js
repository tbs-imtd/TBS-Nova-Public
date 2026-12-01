const mockSaveMessage = jest.fn();
const mockSaveConvo = jest.fn();
const mockCallResearchWorker = jest.fn();
const mockFetchSearxng = jest.fn();
const mockEnrichWebSources = jest.fn();
const mockJobManager = {
  emitChunk: jest.fn(),
  emitDone: jest.fn(),
  emitError: jest.fn(),
  abortJob: jest.fn(),
  completeJob: jest.fn(),
  createJob: jest.fn(),
  updateMetadata: jest.fn(),
};
const mockResearchEnv = {
  DEEP_RESEARCH_ENABLED: 'true',
  DEEP_RESEARCH_WORKER_URL: 'http://worker.invalid',
  DEEP_RESEARCH_WORKER_API_KEY: 'test-key',
  DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER: 'nova_searxng',
};

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  countTokens: jest.fn(async () => 5),
  GenerationJobManager: mockJobManager,
}));

jest.mock('~/models', () => ({
  ...jest.requireActual('~/models'),
  saveMessage: (...args) => mockSaveMessage(...args),
  saveConvo: (...args) => mockSaveConvo(...args),
}));

jest.mock('~/server/services/ResearchRunStore', () => ({
  saveResearchRun: jest.fn(),
  reserveResearchRun: jest.fn(),
  appendResearchRunEvent: jest.fn(),
  getResearchRun: jest.fn(),
  getResearchRunForResponseMessage: jest.fn(),
  getLatestResearchRunForConversation: jest.fn(),
}));

jest.mock('~/server/services/AuditService', () => ({ trackAuditEvent: jest.fn() }));

jest.mock('~/server/services/AICapabilitiesService', () => ({
  getEffectiveDeepResearchEnv: jest.fn(async () => mockResearchEnv),
}));

jest.mock('~/server/services/ResearchService', () => ({
  ...jest.requireActual('~/server/services/ResearchService'),
  callResearchWorker: (...args) => mockCallResearchWorker(...args),
  fetchNovaSearxngSourcesForQueries: (...args) => mockFetchSearxng(...args),
  enrichWebSourcesWithContent: (...args) => mockEnrichWebSources(...args),
  enrichSelectedSourceContent: jest.fn(async ({ sources }) => sources),
}));

const {
  runWithProcessingTiming,
  startProcessingTiming,
  createProcessingTimingCollector,
} = require('@librechat/api');
const researchRouter = require('./research');

const { executeResearchRun } = researchRouter._private;
const conversationId = '0f1b8a2e-6c1d-4d3a-9b1e-2a6f4c7d8e90';

function runResearch({ searchProvider = 'tavily', signal } = {}) {
  const collector = createProcessingTimingCollector();
  const req = { user: { id: 'user-1' }, config: {}, processingTiming: collector };
  const abortController = new AbortController();
  if (signal === 'aborted') {
    abortController.abort();
  }
  const run = () =>
    executeResearchRun({
      req,
      body: { endpoint: 'agents', model: 'gpt-4o' },
      streamId: conversationId,
      job: { abortController },
      workerPayload: {
        query: 'Canada housing policy',
        sources: [],
        include_web: true,
        search_provider: searchProvider,
        report_depth: 'standard',
        mode: 'standard',
      },
      workerConfig: { url: 'http://worker.invalid', apiKey: 'test-key', timeoutMs: 1000 },
      researchEnv: {},
      appConfig: {},
      preparedCall: null,
      conversation: { conversationId, title: 'Research' },
      requestMessage: { messageId: 'request-1', text: 'Canada housing policy', tokenCount: 3 },
      responseMessageId: 'response-1',
      researchRunId: 'response-1',
    });
  return { collector, done: runWithProcessingTiming(collector, run) };
}

/** Dispatches POST /runs from its timing middleware, as Express would after rate limiting. */
async function postRun(body) {
  const layer = researchRouter.stack.find(
    (entry) => entry.route?.path === '/runs' && entry.route.methods.post,
  );
  const routeHandlers = layer.route.stack.map((entry) => entry.handle);
  const handlers = routeHandlers.slice(routeHandlers.indexOf(startProcessingTiming));
  const req = { body, user: { id: 'user-1' }, config: {} };
  let fail;
  const finished = new Promise((resolve, reject) => {
    fail = reject;
    mockJobManager.emitDone.mockImplementation(resolve);
    mockJobManager.emitError.mockImplementation(reject);
  });
  const res = { json: jest.fn() };
  res.status = jest.fn((code) => {
    fail(new Error(`POST /runs rejected with ${code}`));
    return res;
  });
  let index = 0;
  const next = () => handlers[index++]?.(req, res, next);
  await next();
  await finished;
  return { req, res };
}

function savedResponse(messageId) {
  const call = mockSaveMessage.mock.calls.find(([, message]) => message.messageId === messageId);
  return call?.[1];
}

describe('Deep Research processing timing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSaveMessage.mockImplementation(async (_req, message) => ({ ...message }));
    mockSaveConvo.mockImplementation(async (_req, convo) => convo);
    mockFetchSearxng.mockResolvedValue({ sources: [], executedQueries: [] });
    mockEnrichWebSources.mockImplementation(async (sources) => sources);
    mockJobManager.createJob.mockImplementation(async () => ({
      abortController: new AbortController(),
    }));
  });

  it('starts timing on the run route after authentication and rate limiting', () => {
    const layer = researchRouter.stack.find(
      (entry) => entry.route?.path === '/runs' && entry.route.methods.post,
    );
    const handlers = layer.route.stack.map((entry) => entry.handle);
    expect(handlers).toContain(startProcessingTiming);
    expect(handlers.indexOf(startProcessingTiming)).toBe(handlers.length - 2);
  });

  it.each([
    ['a well-formed forged snapshot', { version: 1, totalMs: 1, status: 'completed', spans: [] }],
    ['an oversized malformed value', { spans: Array.from({ length: 5000 }, () => 'x'.repeat(64)) }],
    ['a non-object value', 'x'.repeat(100000)],
  ])('never persists client-authored timing from %s', async (_label, forged) => {
    mockCallResearchWorker.mockResolvedValue({ markdown: '# Report', sources: [], evidence: [] });
    const { req, res } = await postRun({
      endpoint: 'agents',
      model: 'gpt-4o',
      text: 'Canada housing policy',
      messageId: 'request-1',
      responseMessageId: 'response-1',
      processingTiming: forged,
    });

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'queued' }));
    expect(req.body).not.toHaveProperty('processingTiming');
    const request = savedResponse('request-1');
    expect(request).toMatchObject({ isCreatedByUser: true, text: 'Canada housing policy' });
    expect(request).not.toHaveProperty('processingTiming');
    expect(mockCallResearchWorker.mock.calls[0][0].payload).not.toHaveProperty('processingTiming');
    expect(mockJobManager.updateMetadata.mock.calls[0][1].userMessage).not.toHaveProperty(
      'processingTiming',
    );
    // The response still carries the server collector's snapshot, never the forged one.
    const timing = savedResponse('response-1').processingTiming;
    expect(timing).toBe(req.processingTiming.finalize({ status: 'failed' }));
    expect(timing).toMatchObject({ version: 1, status: 'completed', mode: 'response' });
    expect(timing.spans.map(({ label }) => label)).toEqual(['web_search', 'deep_research']);
  });

  it('persists and delivers one partial snapshot measuring the opaque worker call', async () => {
    mockCallResearchWorker.mockResolvedValue({ markdown: '# Report', sources: [], evidence: [] });
    const { collector, done } = runResearch();
    await done;

    const response = savedResponse('response-1');
    expect(response.processingTiming).toMatchObject({
      status: 'completed',
      mode: 'response',
      complete: false,
      spans: [{ category: 'tool', label: 'deep_research', outcome: 'success' }],
    });
    expect(collector.finalize({ status: 'failed' })).toBe(response.processingTiming);
    const finalEvent = mockJobManager.emitDone.mock.calls[0][1];
    expect(finalEvent.responseMessage.processingTiming).toBe(response.processingTiming);
  });

  it('measures the Nova web search prefetch, including a failed prefetch', async () => {
    mockFetchSearxng.mockRejectedValue(new Error('search unavailable'));
    mockCallResearchWorker.mockResolvedValue({ markdown: '# Report', sources: [], evidence: [] });
    const { done } = runResearch({ searchProvider: 'nova_searxng' });
    await done;

    expect(
      savedResponse('response-1').processingTiming.spans.map(({ category, label, outcome }) => ({
        category,
        label,
        outcome,
      })),
    ).toEqual([
      { category: 'retrieval', label: 'web_search', outcome: 'error' },
      { category: 'tool', label: 'deep_research', outcome: 'success' },
    ]);
  });

  it('marks a failed run failed on the persisted error response', async () => {
    mockCallResearchWorker.mockRejectedValue(new Error('worker exploded with secret detail'));
    const { done } = runResearch();
    await done;

    const timing = savedResponse('response-1').processingTiming;
    expect(timing).toMatchObject({
      status: 'failed',
      complete: false,
      spans: [{ category: 'tool', label: 'deep_research', outcome: 'error' }],
    });
    expect(JSON.stringify(timing)).not.toContain('secret');
    expect(mockJobManager.emitError).toHaveBeenCalled();
  });

  it('discards timing for a cancelled run that persists no response', async () => {
    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    mockCallResearchWorker.mockRejectedValue(abortError);
    const { collector, done } = runResearch({ signal: 'aborted' });
    await done;

    expect(savedResponse('response-1')).toBeUndefined();
    expect(collector.finalized).toBe(false);
    expect(mockJobManager.abortJob).toHaveBeenCalledWith(conversationId);
  });
});
