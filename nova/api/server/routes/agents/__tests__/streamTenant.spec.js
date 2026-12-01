const express = require('express');
const request = require('supertest');

const mockGenerationJobManager = {
  getJob: jest.fn(),
  subscribe: jest.fn(),
  subscribeWithResume: jest.fn(),
  getResumeState: jest.fn(),
  abortJob: jest.fn(),
  getActiveJobIdsForUser: jest.fn().mockResolvedValue([]),
};
const mockGetConvo = jest.fn();
const mockGetMessage = jest.fn();
const mockGetResearchRun = jest.fn();
const mockSaveResearchRun = jest.fn();
const mockGetLatestResearchRunForConversation = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: {
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  isEnabled: jest.fn().mockReturnValue(false),
  GenerationJobManager: mockGenerationJobManager,
}));

jest.mock('~/models', () => ({
  saveMessage: jest.fn(),
  getConvo: (...args) => mockGetConvo(...args),
  getMessage: (...args) => mockGetMessage(...args),
}));

jest.mock('~/server/services/ResearchRunStore', () => ({
  getResearchRun: (...args) => mockGetResearchRun(...args),
  saveResearchRun: (...args) => mockSaveResearchRun(...args),
  getLatestResearchRunForConversation: (...args) =>
    mockGetLatestResearchRunForConversation(...args),
}));

let mockUserId = 'user-123';
let mockTenantId;

jest.mock('~/server/middleware', () => ({
  uaParser: (req, res, next) => next(),
  checkBan: (req, res, next) => next(),
  requireJwtAuth: (req, res, next) => {
    req.user = { id: mockUserId, tenantId: mockTenantId };
    next();
  },
  messageIpLimiter: (req, res, next) => next(),
  configMiddleware: (req, res, next) => next(),
  messageUserLimiter: (req, res, next) => next(),
}));

jest.mock('~/server/routes/agents/chat', () => require('express').Router());
jest.mock('~/server/routes/agents/v1', () => {
  const router = require('express').Router();
  router.use((req, res) => res.status(418).json({ error: 'v1 caught stream route' }));
  return { v1: router };
});
jest.mock('~/server/routes/agents/openai', () => require('express').Router());
jest.mock('~/server/routes/agents/responses', () => require('express').Router());

const agentsRouter = require('../index');
const app = express();
app.use(express.json());
app.use('/agents', agentsRouter);

function mockSubscribeSuccess() {
  mockGenerationJobManager.subscribe.mockImplementation((_streamId, _writeEvent, onDone) => {
    process.nextTick(() => onDone({ done: true }));
    return { unsubscribe: jest.fn() };
  });
}

describe('SSE stream tenant isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserId = 'user-123';
    mockTenantId = undefined;
    mockGetResearchRun.mockResolvedValue(null);
    mockGetLatestResearchRunForConversation.mockResolvedValue(null);
  });

  describe('GET /chat/stream/:streamId', () => {
    it('returns 403 when a user from a different tenant accesses a stream', async () => {
      mockUserId = 'user-456';
      mockTenantId = 'tenant-b';

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-456', tenantId: 'tenant-a' },
        status: 'running',
      });

      const res = await request(app).get('/agents/chat/stream/stream-123');
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Unauthorized');
    });

    it('returns 404 when stream does not exist', async () => {
      mockGenerationJobManager.getJob.mockResolvedValue(null);

      const res = await request(app).get('/agents/chat/stream/nonexistent');
      expect(res.status).toBe(404);
    });

    it('replays a persisted research run by conversation stream id', async () => {
      mockGenerationJobManager.getJob.mockResolvedValue(null);
      mockGetLatestResearchRunForConversation.mockResolvedValue({
        id: 'response-message-1',
        userId: 'user-123',
        conversationId: 'conversation-1',
        status: 'completed',
        requestMessageId: 'request-message-1',
        responseMessageId: 'response-message-1',
        events: [],
      });
      mockGetConvo.mockResolvedValue({
        conversationId: 'conversation-1',
        title: 'Research report',
      });
      mockGetMessage
        .mockResolvedValueOnce({ messageId: 'request-message-1', text: 'Research this' })
        .mockResolvedValueOnce({ messageId: 'response-message-1', content: [{ type: 'text' }] });

      const res = await request(app).get('/agents/chat/stream/conversation-1?resume=true');

      expect(res.status).toBe(200);
      expect(mockGetResearchRun).toHaveBeenCalledWith('conversation-1');
      expect(mockGetLatestResearchRunForConversation).toHaveBeenCalledWith({
        userId: 'user-123',
        conversationId: 'conversation-1',
      });
      expect(res.text).toContain('"sync":true');
      expect(res.text).toContain('"final":true');
    });

    it('proceeds past tenant guard when tenant matches', async () => {
      mockUserId = 'user-123';
      mockTenantId = 'tenant-a';
      mockSubscribeSuccess();

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123', tenantId: 'tenant-a' },
        status: 'running',
      });

      const res = await request(app).get('/agents/chat/stream/stream-123');
      expect(res.status).toBe(200);
      expect(mockGenerationJobManager.subscribe).toHaveBeenCalledTimes(1);
    });

    it('proceeds past tenant guard when job has no tenantId (single-tenant mode)', async () => {
      mockUserId = 'user-123';
      mockTenantId = undefined;
      mockSubscribeSuccess();

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123' },
        status: 'running',
      });

      const res = await request(app).get('/agents/chat/stream/stream-123');
      expect(res.status).toBe(200);
      expect(mockGenerationJobManager.subscribe).toHaveBeenCalledTimes(1);
    });

    it('returns 403 when job has tenantId but user has no tenantId', async () => {
      mockUserId = 'user-123';
      mockTenantId = undefined;

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123', tenantId: 'some-tenant' },
        status: 'running',
      });

      const res = await request(app).get('/agents/chat/stream/stream-123');
      expect(res.status).toBe(403);
    });
  });

  describe('GET /chat/status/:conversationId', () => {
    it('returns 403 when tenant does not match', async () => {
      mockUserId = 'user-123';
      mockTenantId = 'tenant-b';

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123', tenantId: 'tenant-a' },
        status: 'running',
      });

      const res = await request(app).get('/agents/chat/status/conv-123');
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Unauthorized');
    });

    it('advertises exact-match abort for an unknown job without touching any job', async () => {
      mockGenerationJobManager.getJob.mockResolvedValue(null);

      const res = await request(app).get('/agents/chat/status/unknown-job');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ active: false, abortExactMatch: true });
      expect(mockGenerationJobManager.getJob).toHaveBeenCalledWith('unknown-job');
      expect(mockGenerationJobManager.getActiveJobIdsForUser).not.toHaveBeenCalled();
      expect(mockGenerationJobManager.abortJob).not.toHaveBeenCalled();
    });

    it('returns status when tenant matches', async () => {
      mockUserId = 'user-123';
      mockTenantId = 'tenant-a';

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123', tenantId: 'tenant-a' },
        status: 'running',
        createdAt: Date.now(),
      });
      mockGenerationJobManager.getResumeState.mockResolvedValue(null);

      const res = await request(app).get('/agents/chat/status/conv-123');
      expect(res.status).toBe(200);
      expect(res.body.active).toBe(true);
      expect(res.body.abortExactMatch).toBe(true);
    });

    it('hydrates Deep Research process content from persisted events when in-memory resume is empty', async () => {
      mockUserId = 'user-123';
      mockTenantId = undefined;

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123' },
        status: 'running',
        createdAt: Date.now(),
      });
      mockGenerationJobManager.getResumeState.mockResolvedValue({
        runSteps: [],
        aggregatedContent: [{ type: 'text', text: 'Still running' }],
        userMessage: { messageId: 'request-message-1', text: 'Research this' },
        responseMessageId: 'response-message-1',
        conversationId: 'conversation-1',
        sender: 'Deep Research',
      });
      mockGetLatestResearchRunForConversation.mockResolvedValue({
        id: 'run-1',
        userId: 'user-123',
        conversationId: 'conversation-1',
        status: 'running',
        responseMessageId: 'response-message-1',
        events: [
          {
            event: 'on_run_step',
            data: {
              id: 'conversation-1:prepare',
              runId: 'conversation-1',
              index: 0,
              stepDetails: {
                type: 'tool_calls',
                tool_calls: [
                  {
                    id: 'conversation-1:prepare:tool',
                    name: 'deep_research_prepare',
                    args: JSON.stringify({ stage: 'prepare', label: 'Preparing research' }),
                    type: 'tool_call',
                  },
                ],
              },
            },
          },
          {
            event: 'on_run_step_completed',
            data: {
              result: {
                id: 'conversation-1:prepare',
                tool_call: {
                  id: 'conversation-1:prepare:tool',
                  name: 'deep_research_prepare',
                  args: JSON.stringify({ stage: 'prepare', label: 'Preparing research' }),
                  type: 'tool_call',
                  output: JSON.stringify({ status: 'completed', query: 'Research this' }),
                  progress: 1,
                },
              },
            },
          },
        ],
      });

      const res = await request(app).get('/agents/chat/status/conversation-1');

      expect(res.status).toBe(200);
      expect(res.body.resumeState.runSteps[0].runId).toBe('response-message-1');
      expect(res.body.resumeState.aggregatedContent[0]).toMatchObject({
        type: 'tool_call',
        tool_call: {
          name: 'deep_research_prepare',
          output: expect.stringContaining('"completed"'),
        },
      });
      expect(res.body.resumeState.aggregatedContent[1]).toEqual({
        type: 'text',
        text: 'Still running',
      });
    });
  });

  describe('POST /chat/abort', () => {
    it('returns 403 when tenant does not match', async () => {
      mockUserId = 'user-123';
      mockTenantId = 'tenant-b';

      mockGenerationJobManager.getJob.mockResolvedValue({
        metadata: { userId: 'user-123', tenantId: 'tenant-a' },
        status: 'running',
      });

      const res = await request(app).post('/agents/chat/abort').send({ streamId: 'stream-123' });
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Unauthorized');
    });
  });
});
