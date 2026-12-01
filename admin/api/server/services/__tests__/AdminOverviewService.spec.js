const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { User, Transaction, Agent, ServiceUsageEvent } = require('~/db/models');

jest.mock('~/cache', () => ({
  getLogStores: () => ({
    get: jest.fn(),
    set: jest.fn(),
  }),
}));

const {
  AGGREGATE_OPTIONS,
  MAX_RANGE_DAYS,
  buildComparisonPipeline,
  buildInteractionBucketPipeline,
  consumeInteractionBucket,
  createInteractionAccumulator,
  finalizeInteractionAccumulator,
  getAdminOverview,
  reduceInteractionBuckets,
  resolveAdminOverviewRange,
  zeroFillHeatmap,
} = require('~/server/services/AdminOverviewService');

const insertServiceEvent = (overrides) =>
  ServiceUsageEvent.collection.insertOne({
    schemaVersion: 1,
    eventId: new mongoose.Types.ObjectId().toString(),
    occurredAt: new Date('2026-08-10T14:00:00.000Z'),
    user: overrides.user,
    service: 'rag',
    operation: 'search',
    requestId: 'service-request-1',
    classification: 'unclassified',
    interactionMode: 'chat',
    durationMs: 120,
    outcome: 'success',
    coverage: 'measured',
    usage: [],
    source: { component: 'test', adapterVersion: 1 },
    costCad: 0,
    creditValue: 0,
    billableToUser: false,
    createdAt: new Date('2026-08-10T14:00:00.000Z'),
    ...overrides,
  });

describe('AdminOverviewService', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop({ doCleanup: false });
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
  });

  it('resolves inclusive Toronto calendar ranges across daylight-saving changes', () => {
    const range = resolveAdminOverviewRange(
      { startDate: '2026-03-07', endDate: '2026-03-09' },
      new Date('2026-03-09T16:00:00.000Z'),
    );

    expect(range.dayCount).toBe(3);
    expect(range.selectedStart.toISOString()).toBe('2026-03-07T05:00:00.000Z');
    expect(range.selectedEndExclusive.toISOString()).toBe('2026-03-10T04:00:00.000Z');
    expect(range.comparisonStartDate).toBe('2026-03-04');
    expect(range.comparisonEndDate).toBe('2026-03-06');
  });

  it('rejects reversed, invalid, and unbounded custom ranges', () => {
    expect(() =>
      resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-09' }),
    ).toThrow('startDate must be on or before endDate');
    expect(() => resolveAdminOverviewRange({ startDate: 'not-a-date' })).toThrow('Invalid date');
    expect(() =>
      resolveAdminOverviewRange({ startDate: '2025-01-01', endDate: '2026-12-31' }),
    ).toThrow(`Date range cannot exceed ${MAX_RANGE_DAYS} calendar days`);
  });

  it('accepts exactly 365 calendar days and rejects 366', () => {
    const range = resolveAdminOverviewRange({
      startDate: '2025-08-27',
      endDate: '2026-08-26',
    });

    expect(range.dayCount).toBe(365);
    expect(() =>
      resolveAdminOverviewRange({
        startDate: '2025-08-26',
        endDate: '2026-08-26',
      }),
    ).toThrow('Date range cannot exceed 365 calendar days');
  });

  it('scans each window with its own indexed match so the comparison window skips breakdowns', () => {
    const range = resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-12' });
    const buckets = buildInteractionBucketPipeline(range);
    const comparison = buildComparisonPipeline(range);

    expect(buckets[0]).toEqual({
      $match: {
        createdAt: { $gte: range.selectedStart, $lt: range.selectedEndExclusive },
        tokenType: { $in: ['prompt', 'completion', 'image_generation'] },
      },
    });
    expect(comparison[0]).toEqual({
      $match: {
        createdAt: { $gte: range.comparisonStart, $lt: range.comparisonEndExclusive },
        tokenType: { $in: ['prompt', 'completion', 'image_generation'] },
      },
    });

    const comparisonFacet = comparison.find((stage) => stage.$facet).$facet;
    expect(Object.keys(comparisonFacet)).toEqual(['summary', 'activeUsers', 'conversations']);
  });

  it('leaves only the range scan, deduplication, and bucket reduction to the database', () => {
    const range = resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-12' });
    const pipeline = buildInteractionBucketPipeline(range);

    expect(pipeline[1].$project).toEqual(
      expect.objectContaining({ user: 1, messageId: 1, rawAmount: 1, createdAt: 1 }),
    );
    expect(pipeline[1].$project).not.toHaveProperty('email');

    const groupIndexes = pipeline.reduce(
      (indexes, stage, index) => (stage.$group ? [...indexes, index] : indexes),
      [],
    );
    expect(groupIndexes).toEqual([pipeline.length - 2, pipeline.length - 1]);
    expect(pipeline[groupIndexes[0]].$group._id).toBe('$interactionKey');
    expect(pipeline[groupIndexes[1]].$group.interactions).toEqual({ $sum: 1 });

    const serialized = JSON.stringify(pipeline);
    expect(serialized).not.toContain('$facet');
    expect(serialized).not.toContain('$lookup');
    expect(serialized).not.toContain('$addToSet');
  });

  it('derives every dataset from one pass over the buckets with exact distinct counts', () => {
    const range = resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-11' });
    const bucket = (overrides, metrics) => ({
      _id: {
        date: '2026-08-10',
        dayIndex: 0,
        hour: 9,
        user: 'user-a',
        conversationId: 'conversation-a',
        model: 'gpt-5.6-sol',
        endpoint: 'azureOpenAI',
        workload: 'Chat',
        agentId: 'agent-1',
        ...overrides,
      },
      interactions: 1,
      tokens: 10,
      ptuTokens: 10,
      billableTokens: 0,
      unknownTokens: 0,
      latestTransactionAt: new Date('2026-08-10T13:00:00.000Z'),
      ...metrics,
    });

    const datasets = reduceInteractionBuckets(
      [
        bucket({}, {}),
        bucket({ hour: 10 }, { latestTransactionAt: new Date('2026-08-10T14:00:00.000Z') }),
        bucket({ date: '2026-08-11', dayIndex: 1, user: 'user-b', conversationId: 'conv-b' }, {}),
      ],
      range,
    );

    expect(datasets.totals.interactions).toBe(3);
    expect(datasets.activeUsers.size).toBe(2);
    expect(datasets.conversationCount).toBe(2);
    expect(datasets.latestTransactionAt).toEqual(new Date('2026-08-10T14:00:00.000Z'));
    expect(datasets.dailyActivity).toContainEqual(
      expect.objectContaining({ _id: '2026-08-10', interactions: 2, activeUsers: 1 }),
    );
    expect(datasets.modelUsage).toEqual([
      { _id: 'gpt-5.6-sol', interactions: 3, tokens: 30, activeUsers: 2 },
    ]);
    expect(datasets.topAgents).toEqual([
      { _id: 'agent-1', interactions: 3, tokens: 30, activeUsers: 2 },
    ]);
    expect(datasets.heatmap).toContainEqual(
      expect.objectContaining({ _id: { dayIndex: 0, hour: 9 }, activeUsers: 1, interactions: 1 }),
    );
  });

  it('incrementally reduces high-cardinality buckets without retaining source rows', () => {
    const range = resolveAdminOverviewRange({
      startDate: '2025-08-27',
      endDate: '2026-08-26',
    });
    const accumulator = createInteractionAccumulator(range);

    for (let index = 0; index < 10_000; index += 1) {
      consumeInteractionBucket(accumulator, {
        _id: {
          date: index % 2 === 0 ? '2026-08-25' : '2026-08-26',
          dayIndex: index % 7,
          hour: index % 24,
          user: `user-${index % 500}`,
          conversationId: `conversation-${index}`,
          model: `model-${index % 4}`,
          endpoint: 'azureOpenAI',
          workload: 'Chat',
          agentId: `agent-${index % 3}`,
        },
        interactions: 1,
        tokens: 10,
        ptuTokens: 10,
        billableTokens: 0,
        unknownTokens: 0,
        latestTransactionAt: new Date('2026-08-26T14:00:00.000Z'),
      });
    }

    const datasets = finalizeInteractionAccumulator(accumulator);
    expect(accumulator.bucketCount).toBe(10_000);
    expect(accumulator).not.toHaveProperty('buckets');
    expect(datasets.totals).toEqual(
      expect.objectContaining({ interactions: 10_000, tokens: 100_000 }),
    );
    expect(datasets.activeUsers).toHaveProperty('size', 500);
    expect(datasets.conversationCount).toBe(10_000);
    expect(datasets.dailyActivity).toHaveLength(2);
  });

  it('skips buckets without a user, conversation, or agent instead of counting them', () => {
    const range = resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-10' });
    const datasets = reduceInteractionBuckets(
      [
        {
          _id: {
            date: '2026-08-10',
            dayIndex: 0,
            hour: 9,
            conversationId: '',
            model: 'Unknown',
            endpoint: 'Unknown',
            workload: 'Chat',
          },
          interactions: 2,
          tokens: 8,
          ptuTokens: 0,
          billableTokens: 0,
          unknownTokens: 8,
          latestTransactionAt: null,
        },
      ],
      range,
    );

    expect(datasets.totals.interactions).toBe(2);
    expect(datasets.totals.unknownTokens).toBe(8);
    expect(datasets.activeUsers.size).toBe(0);
    expect(datasets.conversationCount).toBe(0);
    expect(datasets.activeTodayCount).toBe(0);
    expect(datasets.topAgents).toEqual([]);
    expect(datasets.latestTransactionAt).toBeNull();
  });

  it('keeps a bounded, overridable aggregation time budget', () => {
    expect(AGGREGATE_OPTIONS.allowDiskUse).toBe(true);
    expect(AGGREGATE_OPTIONS.maxTimeMS).toBeGreaterThanOrEqual(6_000);
  });

  it('averages heatmap cells across matching weekday occurrences including zero days', () => {
    const range = resolveAdminOverviewRange({ startDate: '2026-08-10', endDate: '2026-08-17' });
    const heatmap = zeroFillHeatmap(
      [
        {
          _id: { dayIndex: 0, hour: 10 },
          activeUsers: 1,
          interactions: 1,
          tokens: 20,
          ptuTokens: 20,
          billableTokens: 0,
        },
      ],
      range,
    );

    expect(heatmap).toHaveLength(168);
    expect(heatmap[10]).toEqual({
      dayIndex: 0,
      hour: 10,
      activeUsers: 0.5,
      interactions: 0.5,
      tokens: 10,
      ptuTokens: 10,
      billableTokens: 0,
    });
  });

  it('aggregates unique interactions before dimensions and zero-fills sparse Toronto days', async () => {
    const oldUserId = new mongoose.Types.ObjectId();
    const newUserId = new mongoose.Types.ObjectId();
    await User.collection.insertMany([
      {
        _id: oldUserId,
        email: 'returning@example.test',
        name: 'Returning User',
        accountType: 'Plus',
        createdAt: new Date('2026-01-01T12:00:00.000Z'),
      },
      {
        _id: newUserId,
        email: 'new@example.test',
        name: 'New User',
        accountType: 'Pro',
        createdAt: new Date('2026-08-10T12:00:00.000Z'),
      },
    ]);
    await Agent.collection.insertOne({ id: 'agent-1', name: 'Research Agent' });
    await Transaction.collection.insertMany([
      {
        user: oldUserId,
        tokenType: 'prompt',
        rawAmount: -10,
        messageId: 'message-1',
        conversationId: 'conversation-1',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        isPtuBacked: true,
        agent_id: 'agent-1',
        createdAt: new Date('2026-08-10T14:00:00.000Z'),
      },
      {
        user: oldUserId,
        tokenType: 'completion',
        rawAmount: -20,
        messageId: 'message-1',
        conversationId: 'conversation-1',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        isPtuBacked: true,
        agent_id: 'agent-1',
        createdAt: new Date('2026-08-10T14:00:00.100Z'),
      },
      {
        user: newUserId,
        tokenType: 'completion',
        rawAmount: -40,
        messageId: 'message-2',
        conversationId: 'conversation-2',
        model: 'gpt-4.1',
        assignmentRole: 'work_default',
        isPtuBacked: false,
        createdAt: new Date('2026-08-12T01:30:00.000Z'),
      },
      {
        user: oldUserId,
        tokenType: 'credits',
        rawAmount: 1_000_000,
        messageId: 'credit-refill',
        createdAt: new Date('2026-08-10T15:00:00.000Z'),
      },
      {
        user: oldUserId,
        tokenType: 'completion',
        rawAmount: -5,
        messageId: 'previous-message',
        conversationId: 'previous-conversation',
        model: 'gpt-4.1',
        isPtuBacked: false,
        createdAt: new Date('2026-08-08T14:00:00.000Z'),
      },
    ]);
    await insertServiceEvent({ user: oldUserId });
    await insertServiceEvent({
      user: oldUserId,
      eventId: new mongoose.Types.ObjectId().toString(),
      durationMs: 200,
    });
    await insertServiceEvent({
      user: newUserId,
      service: 'code_interpreter',
      requestId: '',
      eventId: '',
    });
    await insertServiceEvent({
      user: newUserId,
      service: 'code_interpreter',
      requestId: null,
      eventId: null,
    });

    const overview = await getAdminOverview(
      { startDate: '2026-08-10', endDate: '2026-08-12' },
      new Date('2026-08-12T16:00:00.000Z'),
    );

    expect(overview.summary).toEqual(
      expect.objectContaining({
        totalRegisteredUsers: 2,
        activeUsersSelected: 2,
        activeUsersPrevious: 1,
        totalConversations: 2,
        totalInteractions: 2,
        totalTokens: 70,
        ptuTokens: 30,
        billableTokens: 40,
      }),
    );
    expect(overview.adoption).toEqual(
      expect.objectContaining({ newUsers: 1, returningUsers: 1, interactionsPerActiveUser: 1 }),
    );
    expect(overview.dailyActivity).toHaveLength(3);
    expect(overview.dailyActivity[1]).toEqual(
      expect.objectContaining({ date: '2026-08-11', interactions: 1, tokens: 40 }),
    );
    expect(overview.dailyActivity[2]).toEqual(
      expect.objectContaining({ date: '2026-08-12', interactions: 0, tokens: 0 }),
    );
    expect(overview.heatmap).toHaveLength(168);
    expect(overview.heatmap).toContainEqual(
      expect.objectContaining({ dayIndex: 0, hour: 10, interactions: 1, ptuTokens: 30 }),
    );
    expect(overview.heatmap).toContainEqual(
      expect.objectContaining({ dayIndex: 1, hour: 21, interactions: 1, billableTokens: 40 }),
    );
    expect(overview.modelUsage).toHaveLength(2);
    expect(overview.workloadUsage).toContainEqual(
      expect.objectContaining({ workload: 'Work', interactions: 1, tokens: 40 }),
    );
    expect(overview.topAgents[0]).toEqual(
      expect.objectContaining({ agentId: 'agent-1', name: 'Research Agent', interactions: 1 }),
    );
    expect(overview.serviceUsage).toContainEqual(
      expect.objectContaining({ service: 'rag', requests: 1, activeUsers: 1, successRate: 100 }),
    );
    expect(overview.serviceUsage).toContainEqual(
      expect.objectContaining({ service: 'code_interpreter', requests: 2, activeUsers: 1 }),
    );
  });

  it('returns stable zero-filled shapes when the selected range has no transactions', async () => {
    const userId = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: userId,
      email: 'previous@example.test',
      name: 'Previous User',
      createdAt: new Date('2025-01-01T12:00:00.000Z'),
    });
    await Transaction.collection.insertOne({
      user: userId,
      tokenType: 'completion',
      rawAmount: -25,
      messageId: 'comparison-only',
      createdAt: new Date('2026-08-08T14:00:00.000Z'),
    });

    const overview = await getAdminOverview(
      { startDate: '2026-08-10', endDate: '2026-08-12' },
      new Date('2026-08-12T16:00:00.000Z'),
    );

    expect(overview.summary.activeUsersSelected).toBe(0);
    expect(overview.summary.activeUsersPrevious).toBe(1);
    expect(overview.freshness.latestTransactionAt).toBeNull();
    expect(overview.adoption.activeUsersChangePercent).toBe(-100);
    expect(overview.dailyActivity).toHaveLength(3);
    expect(overview.dailyActivity.every((day) => day.interactions === 0)).toBe(true);
    expect(overview.heatmap).toHaveLength(168);
    expect(overview.heatmap.every((cell) => cell.interactions === 0)).toBe(true);
    expect(overview.modelUsage).toEqual([]);
    expect(overview.anomalies).toEqual([]);
  });

  it('keeps legacy usage without billing metadata unclassified', async () => {
    const userId = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: userId,
      email: 'legacy@example.test',
      name: 'Legacy User',
      createdAt: new Date('2025-01-01T12:00:00.000Z'),
    });
    await Transaction.collection.insertOne({
      user: userId,
      tokenType: 'completion',
      rawAmount: -25,
      messageId: 'legacy-billing-metadata',
      conversationId: 'legacy-conversation',
      createdAt: new Date('2026-08-10T14:00:00.000Z'),
    });

    const overview = await getAdminOverview(
      { startDate: '2026-08-10', endDate: '2026-08-10' },
      new Date('2026-08-10T16:00:00.000Z'),
    );

    expect(overview.billingUsage).toEqual({
      ptuTokens: 0,
      billableTokens: 0,
      unknownTokens: 25,
      ptuPercentage: 0,
      billablePercentage: 0,
    });
  });

  it('honours both boundaries of a custom Toronto date during the fall DST transition', async () => {
    const userId = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: userId,
      email: 'dst@example.test',
      name: 'DST User',
      createdAt: new Date('2025-01-01T12:00:00.000Z'),
    });
    await Transaction.collection.insertMany([
      {
        user: userId,
        tokenType: 'completion',
        rawAmount: -10,
        messageId: 'included',
        createdAt: new Date('2026-11-01T04:30:00.000Z'),
      },
      {
        user: userId,
        tokenType: 'completion',
        rawAmount: -20,
        messageId: 'excluded',
        createdAt: new Date('2026-11-02T05:00:00.000Z'),
      },
    ]);

    const overview = await getAdminOverview(
      { startDate: '2026-11-01', endDate: '2026-11-01' },
      new Date('2026-11-01T16:00:00.000Z'),
    );

    expect(overview.dateRange.startDate).toBe('2026-11-01T04:00:00.000Z');
    expect(overview.dateRange.endDate).toBe('2026-11-02T04:59:59.999Z');
    expect(overview.summary.totalInteractions).toBe(1);
    expect(overview.summary.totalTokens).toBe(10);
  });
});
