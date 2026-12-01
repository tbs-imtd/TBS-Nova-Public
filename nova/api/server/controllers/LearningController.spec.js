const { logger } = require('@librechat/data-schemas');
const LearningEvent = require('~/models/LearningEvent');
const { recordLearningEvent, getAdminLearningSummary } = require('./LearningController');

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('~/models/LearningEvent', () => ({
  create: jest.fn(),
  aggregate: jest.fn(),
}));

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('LearningController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.LEARNING_PROGRESS_SYNC;
    LearningEvent.aggregate.mockResolvedValue([{}]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('recordLearningEvent', () => {
    it('returns 401 when user is missing', async () => {
      const req = { body: { eventName: 'hub_opened' } };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ message: 'Unauthorized' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid eventName', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'Invalid Event Name' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid eventName' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('rejects a well-formed event name outside the learning event contract', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'arbitrary_custom_event' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid eventName' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid metadata shape', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'hub_opened',
          metadata: 'invalid',
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid metadata' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for oversized metadata payload', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'hub_opened',
          metadata: { payload: 'a'.repeat(4100) },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid metadata' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it.each([
      ['faq_result_opened', 'helpId'],
      ['contextual_help_navigation', 'helpId'],
    ])('requires %s events to include %s', async (eventName, field) => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: `Missing ${field}` });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it.each([
      'path_started',
      'path_completed',
      'module_completed',
      'lab_started',
      'lab_completed',
      'knowledge_check_result',
      'progress_resumed',
      'progress_reset',
    ])('rejects %s because it is derived server-side from progress sync', async (eventName) => {
      process.env.LEARNING_PROGRESS_SYNC = 'true';
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName,
          pathId: 'first-15-minutes',
          moduleId: 'getting-started',
          labId: 'prompt-lab',
          knowledgeCheckId: 'check-classification-and-mode',
          result: 'correct',
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Event is derived server-side' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
      delete process.env.LEARNING_PROGRESS_SYNC;
    });

    it('accepts legacy lifecycle events while progress sync is disabled', async () => {
      delete process.env.LEARNING_PROGRESS_SYNC;
      LearningEvent.create.mockResolvedValue({ _id: '679fba2a571f208f66ea7cca' });
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'module_completed', moduleId: 'getting-started' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(LearningEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({ eventName: 'module_completed', moduleId: 'getting-started' }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('creates legacy events while dropping unapproved content metadata', async () => {
      LearningEvent.create.mockResolvedValue({
        _id: '679fba2a571f208f66ea7cca',
      });

      const req = {
        user: {
          id: '507f1f77bcf86cd799439011',
          tenantId: 'tbs',
        },
        body: {
          eventName: 'module_opened',
          moduleId: 'getting-started',
          audience: 'beginner',
          locale: 'en-CA',
          metadata: {
            templateId: 'tmpl-1',
            branch: 'Cross-branch',
            prompt: 'This must never be stored',
          },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(LearningEvent.create).toHaveBeenCalledWith({
        user: '507f1f77bcf86cd799439011',
        tenantId: 'tbs',
        eventName: 'module_opened',
        pathId: null,
        moduleId: 'getting-started',
        labId: null,
        knowledgeCheckId: null,
        helpId: null,
        result: null,
        audience: 'beginner',
        source: 'learning_hub',
        locale: 'en',
        metadata: { templateId: 'tmpl-1', branch: 'Cross-branch' },
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        eventId: '679fba2a571f208f66ea7cca',
      });
    });

    it('removes query strings and fragments from approved navigation metadata', async () => {
      LearningEvent.create.mockResolvedValue({ _id: '679fba2a571f208f66ea7cca' });
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'resource_opened',
          metadata: {
            resourceId: 'example-guide',
            href: 'https://example.test/guide?query=private#answer',
            destination: '/help/faq?query=private#answer',
          },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(LearningEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: {
            resourceId: 'example-guide',
            href: 'https://example.test/guide',
            destination: '/help/faq',
          },
        }),
      );
    });

    it('rejects a source outside the learning analytics contract', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'hub_opened', source: 'custom_source' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid source' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it.each([
      ['module_opened', {}],
      ['template_copied', { metadata: { templateId: 'template-1' } }],
      ['template_tried', { metadata: { templateId: 'template-1' } }],
    ])('requires moduleId for %s', async (eventName, body) => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName, ...body },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Missing moduleId' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('requires resourceId metadata for resource events', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'resource_opened', metadata: {} },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Missing metadata.resourceId' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('creates interaction events with non-content dimensions', async () => {
      LearningEvent.create.mockResolvedValue({ _id: '679fba2a571f208f66ea7cca' });
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'module_opened',
          pathId: 'first-15-minutes',
          moduleId: 'policy-and-security',
          metadata: { entryPoint: 'landing-grid', completionPercent: 75 },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(LearningEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          pathId: 'first-15-minutes',
          moduleId: 'policy-and-security',
          metadata: { entryPoint: 'landing-grid', completionPercent: 75 },
        }),
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('rejects an invalid tenant context instead of writing an unscoped event', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011', tenantId: '   ' },
        body: { eventName: 'hub_opened' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid tenant context' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 500 when create throws', async () => {
      LearningEvent.create.mockRejectedValue(new Error('db down'));
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'hub_opened' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error recording learning event' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('getAdminLearningSummary', () => {
    it('clamps days and returns engagement, outcome, and funnel signals', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-09T00:00:00.000Z').getTime());
      LearningEvent.aggregate.mockResolvedValue([
        {
          eventTotal: [{ count: 24 }],
          uniqueUsers: [{ count: 5 }],
          byEvent: [{ key: 'path_started', count: 5, uniqueUsers: 5 }],
          byModule: [{ key: 'getting-started', count: 6, uniqueUsers: 5 }],
          byAudience: [{ key: 'beginner', count: 8, uniqueUsers: 5 }],
          bySource: [{ key: 'learning_hub', count: 20, uniqueUsers: 5 }],
          byKnowledgeCheck: [{ key: 'check-classification-and-mode', count: 5, uniqueUsers: 5 }],
          byHelp: [{ key: 'cp-1', count: 5, uniqueUsers: 5 }],
          daily: [{ date: '2026-02-08', count: 5, uniqueUsers: 5 }],
          outcomes: [
            {
              pathsStarted: 4,
              pathsCompleted: 2,
              modulesCompleted: 3,
              labsStarted: 5,
              labsCompleted: 3,
              knowledgeCheckAttempts: 4,
              knowledgeChecksCorrect: 3,
              knowledgeChecksIncorrect: 1,
              progressResumed: 2,
              progressReset: 1,
              faqResultsOpened: 2,
              contextualNavigations: 1,
            },
          ],
          outcomeCohorts: [
            { key: 'paths.started', uniqueUsers: 5 },
            { key: 'paths.completed', uniqueUsers: 5 },
            { key: 'modules.completed', uniqueUsers: 5 },
            { key: 'labs.started', uniqueUsers: 5 },
            { key: 'labs.completed', uniqueUsers: 5 },
            { key: 'knowledgeChecks.attempts', uniqueUsers: 5 },
            { key: 'knowledgeChecks.correct', uniqueUsers: 5 },
            { key: 'knowledgeChecks.incorrect', uniqueUsers: 5 },
            { key: 'progress.resumed', uniqueUsers: 5 },
            { key: 'progress.reset', uniqueUsers: 5 },
            { key: 'help.faqResultsOpened', uniqueUsers: 5 },
            { key: 'help.contextualNavigations', uniqueUsers: 5 },
          ],
          pathFunnels: [
            {
              key: 'first-15-minutes',
              startedEvents: 5,
              completedEvents: 5,
              uniqueStarters: 5,
              uniqueCompleters: 5,
              observedCompletionRate: 100,
            },
          ],
          labFunnels: [],
        },
      ]);

      const req = { user: { tenantId: 'tbs' }, query: { days: '999' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0];
      expect(payload.windowDays).toBe(365);
      expect(payload.sources).toEqual(['learning_hub', 'faq', 'contextual_help']);
      expect(payload.privacy).toEqual({
        suppressed: false,
        minimumCohortSize: 5,
        hasSuppressedBreakdowns: false,
        suppressedOutcomeFamilies: [],
        totalEventsSuppressed: false,
      });
      expect(payload.totals).toEqual({ events: 24, uniqueUsers: 5 });
      expect(payload.outcomes).toEqual({
        paths: { started: 4, completed: 2 },
        modules: { completed: 3 },
        labs: { started: 5, completed: 3 },
        knowledgeChecks: { attempts: 4, correct: 3, incorrect: 1, accuracyRate: 75 },
        progress: { resumed: 2, reset: 1 },
        help: { faqResultsOpened: 2, contextualNavigations: 1 },
      });
      expect(payload.funnels.paths[0].observedCompletionRate).toBe(100);

      const pipeline = LearningEvent.aggregate.mock.calls[0][0];
      expect(pipeline[0].$match.source.$in).toEqual(['learning_hub', 'faq', 'contextual_help']);
      expect(pipeline[0].$match.tenantId).toBe('tbs');
      expect(pipeline[0].$match.createdAt.$gte).toBeInstanceOf(Date);
      expect(pipeline[1].$facet.pathFunnels).toBeDefined();
      expect(pipeline[1].$facet.labFunnels).toBeDefined();
    });

    it('uses a 30 day default and zero-valued outcomes for an empty window', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-09T00:00:00.000Z').getTime());
      const req = { query: { days: 'invalid' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0];
      expect(payload.windowDays).toBe(30);
      expect(payload.privacy).toEqual({
        suppressed: false,
        minimumCohortSize: 5,
        hasSuppressedBreakdowns: false,
        suppressedOutcomeFamilies: [],
        totalEventsSuppressed: false,
      });
      expect(payload.totals).toEqual({ events: 0, uniqueUsers: 0 });
      expect(payload.outcomes.knowledgeChecks).toEqual({
        attempts: 0,
        correct: 0,
        incorrect: 0,
        accuracyRate: 0,
      });
      expect(LearningEvent.aggregate.mock.calls[0][0][0].$match.tenantId).toBeNull();
    });

    it('suppresses every count and breakdown below the minimum cohort size', async () => {
      LearningEvent.aggregate.mockResolvedValue([
        {
          eventTotal: [{ count: 42 }],
          uniqueUsers: [{ count: 4 }],
          byEvent: [{ key: 'knowledge_check_result', count: 12 }],
          byModule: [{ key: 'policy-and-security', count: 10 }],
          byKnowledgeCheck: [{ key: 'check-classification-and-mode', count: 12 }],
          daily: [{ date: '2026-02-08', count: 42 }],
          outcomes: [
            {
              knowledgeCheckAttempts: 12,
              knowledgeChecksCorrect: 11,
              knowledgeChecksIncorrect: 1,
            },
          ],
          pathFunnels: [
            {
              key: 'first-15-minutes',
              startedEvents: 4,
              completedEvents: 3,
              uniqueStarters: 4,
              uniqueCompleters: 3,
              observedCompletionRate: 75,
            },
          ],
        },
      ]);
      const req = { user: { tenantId: 'tbs' }, query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          privacy: {
            suppressed: true,
            minimumCohortSize: 5,
            hasSuppressedBreakdowns: true,
            suppressedOutcomeFamilies: [
              'paths',
              'modules',
              'labs',
              'knowledgeChecks',
              'progress',
              'help',
            ],
            totalEventsSuppressed: true,
          },
          totals: { events: 0, uniqueUsers: 0 },
          byEvent: [],
          byModule: [],
          byAudience: [],
          bySource: [],
          byKnowledgeCheck: [],
          byHelp: [],
          daily: [],
          funnels: { paths: [], labs: [] },
        }),
      );
      expect(res.json.mock.calls[0][0].outcomes).toEqual({
        paths: { started: 0, completed: 0 },
        modules: { completed: 0 },
        labs: { started: 0, completed: 0 },
        knowledgeChecks: { attempts: 0, correct: 0, incorrect: 0, accuracyRate: 0 },
        progress: { resumed: 0, reset: 0 },
        help: { faqResultsOpened: 0, contextualNavigations: 0 },
      });
    });

    it('suppresses small dimensions and outcome subcells inside an otherwise visible cohort', async () => {
      LearningEvent.aggregate.mockResolvedValue([
        {
          eventTotal: [{ count: 16 }],
          uniqueUsers: [{ count: 5 }],
          byEvent: [
            { key: 'hub_opened', count: 5, uniqueUsers: 5 },
            { key: 'knowledge_check_result', count: 5, uniqueUsers: 5 },
            { key: 'path_started', count: 5, uniqueUsers: 5 },
            { key: 'path_completed', count: 1, uniqueUsers: 1 },
          ],
          byModule: [{ key: 'sensitive-module', count: 1, uniqueUsers: 1 }],
          byAudience: [{ key: 'beginner', count: 5, uniqueUsers: 5 }],
          bySource: [{ key: 'learning_hub', count: 16, uniqueUsers: 5 }],
          byKnowledgeCheck: [{ key: 'rare-check', count: 5, uniqueUsers: 5 }],
          byHelp: [{ key: 'rare-help', count: 1, uniqueUsers: 1 }],
          daily: [
            { date: '2026-02-07', count: 15, uniqueUsers: 5 },
            { date: '2026-02-08', count: 1, uniqueUsers: 1 },
          ],
          outcomes: [
            {
              pathsStarted: 5,
              pathsCompleted: 1,
              knowledgeCheckAttempts: 5,
              knowledgeChecksCorrect: 1,
              knowledgeChecksIncorrect: 4,
            },
          ],
          outcomeCohorts: [
            { key: 'paths.started', uniqueUsers: 5 },
            { key: 'paths.completed', uniqueUsers: 1 },
            { key: 'knowledgeChecks.attempts', uniqueUsers: 5 },
            { key: 'knowledgeChecks.correct', uniqueUsers: 1 },
            { key: 'knowledgeChecks.incorrect', uniqueUsers: 4 },
          ],
          pathFunnels: [
            {
              key: 'rare-path',
              startedEvents: 5,
              completedEvents: 1,
              uniqueStarters: 5,
              uniqueCompleters: 1,
              observedCompletionRate: 20,
            },
          ],
          labFunnels: [],
        },
      ]);
      const req = { user: { tenantId: 'tbs' }, query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          privacy: {
            suppressed: true,
            minimumCohortSize: 5,
            hasSuppressedBreakdowns: true,
            suppressedOutcomeFamilies: [
              'paths',
              'modules',
              'labs',
              'knowledgeChecks',
              'progress',
              'help',
            ],
            totalEventsSuppressed: true,
          },
          totals: { events: 0, uniqueUsers: 0 },
          byEvent: [],
          byModule: [],
          byAudience: [],
          bySource: [],
          byKnowledgeCheck: [],
          byHelp: [],
          daily: [],
          funnels: { paths: [], labs: [] },
        }),
      );
      expect(res.json.mock.calls[0][0].outcomes.knowledgeChecks).toEqual({
        attempts: 0,
        correct: 0,
        incorrect: 0,
        accuracyRate: 0,
      });
      expect(res.json.mock.calls[0][0].outcomes.paths).toEqual({ started: 0, completed: 0 });
      expect(LearningEvent.aggregate.mock.calls[0][0][1].$facet.outcomeCohorts).toBeDefined();
    });

    it('withholds a whole funnel and its aggregate outcome when one path row is unsafe', async () => {
      LearningEvent.aggregate.mockResolvedValue([
        {
          eventTotal: [{ count: 12 }],
          uniqueUsers: [{ count: 6 }],
          byEvent: [
            { key: 'path_started', count: 6, uniqueUsers: 6 },
            { key: 'path_completed', count: 6, uniqueUsers: 6 },
          ],
          bySource: [{ key: 'learning_hub', count: 12, uniqueUsers: 6 }],
          daily: [{ date: '2026-02-08', count: 12, uniqueUsers: 6 }],
          outcomes: [{ pathsStarted: 6, pathsCompleted: 6 }],
          outcomeCohorts: [
            { key: 'paths.started', uniqueUsers: 6 },
            { key: 'paths.completed', uniqueUsers: 6 },
          ],
          pathFunnels: [
            {
              key: 'safe-path',
              startedEvents: 5,
              completedEvents: 5,
              uniqueStarters: 5,
              uniqueCompleters: 5,
              observedCompletionRate: 100,
            },
            {
              key: 'rare-path',
              startedEvents: 1,
              completedEvents: 1,
              uniqueStarters: 1,
              uniqueCompleters: 1,
              observedCompletionRate: 100,
            },
          ],
          labFunnels: [],
        },
      ]);
      const req = { user: { tenantId: 'tbs' }, query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      const summary = res.json.mock.calls[0][0];
      expect(summary.privacy).toEqual({
        suppressed: true,
        minimumCohortSize: 5,
        hasSuppressedBreakdowns: true,
        suppressedOutcomeFamilies: [
          'paths',
          'modules',
          'labs',
          'knowledgeChecks',
          'progress',
          'help',
        ],
        totalEventsSuppressed: true,
      });
      expect(summary.totals).toEqual({ events: 0, uniqueUsers: 0 });
      expect(summary.outcomes.paths).toEqual({ started: 0, completed: 0 });
      expect(summary.funnels.paths).toEqual([]);
      expect(summary.bySource).toEqual([]);
      expect(summary.daily).toEqual([]);
      expect(summary.funnels.paths).not.toContainEqual(
        expect.objectContaining({ key: 'safe-path' }),
      );
    });

    it('supports a specific source filter', async () => {
      const req = { query: { source: 'faq' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0].sources).toEqual(['faq']);
      expect(LearningEvent.aggregate.mock.calls[0][0][0].$match.source).toEqual({ $in: ['faq'] });
    });

    it('returns 400 for an invalid source filter', async () => {
      const req = { query: { source: 'FAQ Results' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid source' });
      expect(LearningEvent.aggregate).not.toHaveBeenCalled();
    });

    it('returns 400 for a well-formed but unknown source filter', async () => {
      const req = { query: { source: 'custom_source' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid source' });
      expect(LearningEvent.aggregate).not.toHaveBeenCalled();
    });

    it('rejects an invalid tenant context instead of returning cross-tenant results', async () => {
      const req = { user: { tenantId: '   ' }, query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid tenant context' });
      expect(LearningEvent.aggregate).not.toHaveBeenCalled();
    });

    it('returns 500 when aggregation fails', async () => {
      LearningEvent.aggregate.mockRejectedValue(new Error('aggregate failed'));
      const req = { query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error fetching learning summary' });
      expect(logger.error).toHaveBeenCalled();
    });
  });
});
