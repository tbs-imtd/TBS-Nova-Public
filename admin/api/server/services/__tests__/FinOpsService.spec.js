const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { User, Transaction, Conversation, Agent, ServiceUsageEvent } = require('~/db/models');
const {
  buildCompactPipeline,
  buildCostDrivers,
  classifyWorkload,
  getFinOpsWorkspace,
  MAX_RANGE_DAYS,
  resolveDateRanges,
} = require('~/server/services/FinOpsService');

describe('FinOpsService', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
  });

  it('resolves an adjacent comparison range with the same duration', () => {
    const ranges = resolveDateRanges(
      {
        startDate: '2026-08-01T00:00:00.000Z',
        endDate: '2026-08-09T23:59:59.999Z',
      },
      new Date('2026-08-09T12:00:00.000Z'),
    );

    expect(ranges.current.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    expect(ranges.current.end.toISOString()).toBe('2026-08-09T23:59:59.999Z');
    expect(ranges.comparison.end.toISOString()).toBe('2026-07-31T23:59:59.999Z');
    expect(ranges.comparison.end.getTime() - ranges.comparison.start.getTime()).toBe(
      ranges.current.end.getTime() - ranges.current.start.getTime(),
    );
  });

  it('rejects reversed and oversized raw date ranges', () => {
    expect(() =>
      resolveDateRanges({
        startDate: '2026-08-10T00:00:00.000Z',
        endDate: '2026-08-09T00:00:00.000Z',
      }),
    ).toThrow('Current start date must be on or before its end date');
    expect(() =>
      resolveDateRanges({
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-12-31T23:59:59.999Z',
      }),
    ).toThrow(`Current date range cannot exceed ${MAX_RANGE_DAYS} calendar days`);
  });

  it('ranks cost drivers using immutable current and comparison costs', () => {
    const drivers = buildCostDrivers({
      current: {
        byModel: [{ model: 'gpt-5.6-sol', spendCAD: 3 }],
        byWorkload: [{ workload: 'Chat', spendCAD: 3 }],
        byAccountType: [{ accountType: 'Plus', spendCAD: 3 }],
      },
      comparison: {
        byModel: [{ model: 'gpt-5.6-sol', spendCAD: 1 }],
        byWorkload: [{ workload: 'Chat', spendCAD: 1 }],
        byAccountType: [{ accountType: 'Plus', spendCAD: 1 }],
      },
    });

    expect(drivers).toHaveLength(3);
    expect(drivers[0]).toEqual(
      expect.objectContaining({
        label: 'gpt-5.6-sol',
        changeCAD: 2,
        changePercentage: 200,
        shareOfIdentifiedChange: 33.3,
      }),
    );
  });

  it('forecasts from Eastern federal public-service business days', async () => {
    const user = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: user,
      name: 'Forecast User',
      email: 'forecast@example.test',
      accountType: 'Plus',
    });
    await Transaction.collection.insertMany([
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -5_000_000,
        tokenValue: -5_000_000,
        finopsTokenValue: -5_000_000,
        createdAt: new Date('2026-08-04T16:00:00.000Z'),
      },
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -5_000_000,
        tokenValue: -5_000_000,
        finopsTokenValue: -5_000_000,
        createdAt: new Date('2026-08-05T16:00:00.000Z'),
      },
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -2_000_000,
        tokenValue: -2_000_000,
        finopsTokenValue: -2_000_000,
        createdAt: new Date('2026-08-08T16:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-08-01T04:00:00.000Z',
        endDate: '2026-08-18T03:59:59.999Z',
        forecastMode: 'monthToDate',
      },
      new Date('2026-08-17T16:00:00.000Z'),
    );

    expect(result).toMatchObject({
      totalSpendCAD: 12,
      burnRateCAD: 1.05,
      projectedMonthEndCAD: 23.05,
      daysElapsed: 9.5,
      daysRemaining: 10.5,
    });
  });

  it('uses completed business days before 7 a.m. and a full current day after 5 p.m.', async () => {
    const user = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: user,
      name: 'Business Hours User',
      email: 'business-hours@example.test',
      accountType: 'Plus',
    });
    await Transaction.collection.insertOne({
      user,
      tokenType: 'completion',
      model: 'gpt-5.6-sol',
      assignmentRole: 'chat_default',
      rawAmount: -9_000_000,
      tokenValue: -9_000_000,
      finopsTokenValue: -9_000_000,
      createdAt: new Date('2026-08-14T16:00:00.000Z'),
    });

    const query = {
      startDate: '2026-08-01T04:00:00.000Z',
      endDate: '2026-08-18T03:59:59.999Z',
      forecastMode: 'monthToDate',
    };
    const beforeBusinessHours = await getFinOpsWorkspace(
      query,
      new Date('2026-08-17T10:59:59.999Z'),
    );
    const afterBusinessHours = await getFinOpsWorkspace(
      query,
      new Date('2026-08-17T21:00:00.000Z'),
    );

    expect(beforeBusinessHours).toMatchObject({
      burnRateCAD: 1,
      projectedMonthEndCAD: 20,
      daysElapsed: 9,
      daysRemaining: 11,
    });
    expect(afterBusinessHours).toMatchObject({
      burnRateCAD: 0.9,
      projectedMonthEndCAD: 18,
      daysElapsed: 10,
      daysRemaining: 10,
    });
    expect(beforeBusinessHours.daysElapsed + beforeBusinessHours.daysRemaining).toBe(20);
    expect(afterBusinessHours.daysElapsed + afterBusinessHours.daysRemaining).toBe(20);
  });

  it('returns selected-period averages without projecting rolling ranges to month-end', async () => {
    const user = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: user,
      name: 'Rolling Range User',
      email: 'rolling-range@example.test',
      accountType: 'Plus',
    });
    await Transaction.collection.insertMany([
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -4_000_000,
        tokenValue: -4_000_000,
        finopsTokenValue: -4_000_000,
        createdAt: new Date('2026-07-21T16:00:00.000Z'),
      },
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -5_000_000,
        tokenValue: -5_000_000,
        finopsTokenValue: -5_000_000,
        createdAt: new Date('2026-08-04T16:00:00.000Z'),
      },
      {
        user,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -3_000_000,
        tokenValue: -3_000_000,
        finopsTokenValue: -3_000_000,
        createdAt: new Date('2026-08-08T16:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-07-19T04:00:00.000Z',
        endDate: '2026-08-18T03:59:59.999Z',
        forecastMode: 'selectedPeriod',
      },
      new Date('2026-08-17T16:00:00.000Z'),
    );

    expect(result).toMatchObject({
      totalSpendCAD: 12,
      burnRateCAD: 0.45,
      projectedMonthEndCAD: 12,
      daysElapsed: 20,
      daysRemaining: 0,
    });
  });

  it('does not infer month-to-date forecasting from matching date boundaries', async () => {
    const now = new Date('2026-04-30T16:00:00.000Z');
    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-04-01T04:00:00.000Z',
        endDate: '2026-05-01T03:59:59.999Z',
        forecastMode: 'selectedPeriod',
      },
      now,
    );
    const omittedMode = await getFinOpsWorkspace({}, now);

    expect(result).toMatchObject({
      totalSpendCAD: 0,
      burnRateCAD: 0,
      projectedMonthEndCAD: 0,
      daysRemaining: 0,
      daysElapsed: 20,
    });
    expect(omittedMode).toMatchObject({
      projectedMonthEndCAD: 0,
      daysRemaining: 0,
      daysElapsed: 20,
    });
  });

  it('separates PTU volume from billable CAD cost and exposes investigation dimensions', async () => {
    const plusUser = new mongoose.Types.ObjectId();
    const proUser = new mongoose.Types.ObjectId();
    await User.collection.insertMany([
      { _id: plusUser, name: 'Plus User', email: 'plus@example.test', accountType: 'Plus' },
      { _id: proUser, name: 'Pro User', email: 'pro@example.test', accountType: 'Pro' },
    ]);
    await Conversation.collection.insertMany([
      { conversationId: 'chat-1', spec: 'chat_default', user: plusUser },
      { conversationId: 'work-1', spec: 'work_default', user: plusUser },
      { conversationId: 'protected-1', spec: 'work_default', user: proUser },
    ]);
    await Agent.collection.insertOne({ id: 'protected-b', name: 'Protected B Agent' });
    await Transaction.collection.insertMany([
      {
        user: plusUser,
        conversationId: 'chat-1',
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        context: 'message',
        rawAmount: -1_000_000,
        tokenValue: -2_000_000,
        finopsTokenValue: -2_000_000,
        createdAt: new Date('2026-08-02T12:00:00.000Z'),
      },
      {
        user: plusUser,
        conversationId: 'work-1',
        tokenType: 'completion',
        model: 'gpt-5.6-terra',
        context: 'message',
        rawAmount: -500_000,
        tokenValue: -1_000_000,
        finopsTokenValue: -1_000_000,
        createdAt: new Date('2026-08-03T12:00:00.000Z'),
      },
      {
        user: proUser,
        conversationId: 'protected-1',
        tokenType: 'completion',
        model: 'gpt-5.1',
        agent_id: 'protected-b',
        context: 'message',
        rawAmount: -100_000,
        tokenValue: 0,
        finopsTokenValue: 0,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
      {
        user: plusUser,
        conversationId: 'chat-1',
        tokenType: 'completion',
        model: 'gpt-5.4',
        context: 'title',
        rawAmount: -100_000,
        tokenValue: -200_000,
        finopsTokenValue: -200_000,
        createdAt: new Date('2026-08-05T12:00:00.000Z'),
      },
      {
        user: plusUser,
        conversationId: 'chat-1',
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        context: 'message',
        rawAmount: -500_000,
        tokenValue: -1_000_000,
        finopsTokenValue: -1_000_000,
        createdAt: new Date('2026-07-22T12:00:00.000Z'),
      },
    ]);
    await ServiceUsageEvent.collection.insertMany([
      {
        schemaVersion: 1,
        eventId: 'rag-query-1',
        occurredAt: new Date('2026-08-03T12:00:00.000Z'),
        user: plusUser,
        service: 'rag',
        operation: 'query_multiple_files',
        classification: 'unclassified',
        interactionMode: 'work',
        durationMs: 80,
        outcome: 'success',
        coverage: 'measured',
        usage: [
          { metric: 'requests', unit: 'request', value: 1 },
          { metric: 'vectorSearches', unit: 'search', value: 3 },
        ],
        source: { component: 'standard_upload_rag', adapterVersion: 1 },
        costCad: 0,
        creditValue: 0,
        billableToUser: false,
        createdAt: new Date('2026-08-03T12:00:00.000Z'),
      },
      {
        schemaVersion: 1,
        eventId: 'rag-query-2',
        occurredAt: new Date('2026-08-04T12:00:00.000Z'),
        user: proUser,
        service: 'rag',
        operation: 'query_single_file',
        classification: 'protected_b',
        interactionMode: 'work',
        durationMs: 20,
        outcome: 'success',
        coverage: 'measured',
        usage: [
          { metric: 'requests', unit: 'request', value: 1 },
          { metric: 'vectorSearches', unit: 'search', value: 1 },
        ],
        source: { component: 'standard_upload_rag', adapterVersion: 1 },
        costCad: 0,
        creditValue: 0,
        billableToUser: false,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
      {
        schemaVersion: 1,
        eventId: 'code-execution-1',
        occurredAt: new Date('2026-08-05T12:00:00.000Z'),
        user: proUser,
        service: 'code_interpreter',
        operation: 'execute_code',
        classification: 'protected_b',
        interactionMode: 'work',
        durationMs: 200,
        outcome: 'success',
        coverage: 'measured',
        usage: [
          { metric: 'requests', unit: 'request', value: 1 },
          { metric: 'inputFiles', unit: 'file', value: 2 },
          { metric: 'outputFiles', unit: 'file', value: 1 },
        ],
        source: { component: 'codeapi_gateway', adapterVersion: 1 },
        costCad: 0,
        creditValue: 0,
        billableToUser: false,
        createdAt: new Date('2026-08-05T12:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-08-01T00:00:00.000Z',
        endDate: '2026-08-09T23:59:59.999Z',
        compareStartDate: '2026-07-20T00:00:00.000Z',
        compareEndDate: '2026-07-29T23:59:59.999Z',
      },
      new Date('2026-08-09T12:00:00.000Z'),
    );

    expect(result.totalSpendCAD).toBe(3.2);
    expect(result.totalTokens).toBe(1_700_000);
    expect(result.comparison.totalSpendCAD).toBe(1);
    expect(result.byUsageType).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ usageType: 'billable', spendCAD: 3.2, tokens: 1_600_000 }),
        expect.objectContaining({ usageType: 'ptu', spendCAD: 0, tokens: 100_000 }),
      ]),
    );
    expect(result.dailyUsageTrend).toEqual([
      { date: '2026-08-02', billableTokens: 1_000_000, ptuTokens: 0 },
      { date: '2026-08-03', billableTokens: 500_000, ptuTokens: 0 },
      { date: '2026-08-04', billableTokens: 0, ptuTokens: 100_000 },
      { date: '2026-08-05', billableTokens: 100_000, ptuTokens: 0 },
    ]);
    expect(result.byWorkload.map((item) => item.workload)).toEqual(
      expect.arrayContaining(['Chat', 'Work', 'Protected B', 'Title generation']),
    );
    expect(result.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Pro User',
          workload: 'Protected B',
          model: 'gpt-5.1',
          usageType: 'ptu',
          spendCAD: 0,
        }),
      ]),
    );
    expect(result.costFlow).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountType: 'Plus',
          workload: 'Work',
          model: 'gpt-5.6-terra',
          spendCAD: 1,
        }),
      ]),
    );
    expect(result.serviceUsage).toEqual(
      expect.objectContaining({
        shadowOnly: true,
        pricingStatus: 'pending_pricing',
        events: 3,
        measuredEvents: 3,
        successfulEvents: 3,
        totalDurationMs: 300,
        averageDurationMs: 100,
      }),
    );
    expect(result.serviceUsage.byOperation).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ operation: 'query_multiple_files', events: 1 }),
        expect.objectContaining({ operation: 'query_single_file', events: 1 }),
        expect.objectContaining({ operation: 'execute_code', events: 1 }),
      ]),
    );
    expect(result.serviceUsage.usageTotals).toEqual(
      expect.arrayContaining([
        { metric: 'inputFiles', unit: 'file', value: 2 },
        { metric: 'outputFiles', unit: 'file', value: 1 },
        { metric: 'requests', unit: 'request', value: 3 },
        { metric: 'vectorSearches', unit: 'search', value: 4 },
      ]),
    );
    expect(result.serviceUsage.services).toEqual([
      { service: 'rag', coverage: 'measured', events: 2 },
      { service: 'code_interpreter', coverage: 'measured', events: 1 },
    ]);
  });

  it('groups transactions before looking up related documents', () => {
    const pipeline = buildCompactPipeline({
      start: new Date('2026-08-01T00:00:00.000Z'),
      end: new Date('2026-08-09T23:59:59.999Z'),
      filters: {},
    });

    expect(pipeline.some((stage) => '$lookup' in stage || '$facet' in stage)).toBe(false);
    expect(pipeline.some((stage) => '$group' in stage)).toBe(true);
  });

  it('classifies workload from assignmentRole without conversation or agent lookups', () => {
    expect(
      classifyWorkload({
        context: 'message',
        assignmentRole: 'work_default',
        agentName: 'Ignored',
        conversationSpec: 'chat_default',
        agentId: 'agent-1',
      }),
    ).toBe('Work');
    expect(
      classifyWorkload({
        assignmentRole: 'protected_b_default_agent',
        agentId: 'agent-1',
      }),
    ).toBe('Protected B');
    expect(classifyWorkload({ assignmentRole: 'title_generation' })).toBe('Title generation');
    expect(
      classifyWorkload({
        context: 'message',
        conversationSpec: 'work_default',
        agentId: '',
      }),
    ).toBe('Work');
  });

  it('classifies stored assignmentRole without joining conversations or agents', async () => {
    const plusUser = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: plusUser,
      name: 'Plus User',
      email: 'plus@example.test',
      accountType: 'Plus',
    });
    await Transaction.collection.insertMany([
      {
        user: plusUser,
        conversationId: 'missing-convo',
        tokenType: 'completion',
        model: 'gpt-5.6-terra',
        context: 'message',
        assignmentRole: 'work_default',
        rawAmount: -1_000_000,
        tokenValue: -1_000_000,
        finopsTokenValue: -1_000_000,
        createdAt: new Date('2026-08-03T12:00:00.000Z'),
      },
      {
        user: plusUser,
        conversationId: 'missing-protected',
        tokenType: 'completion',
        model: 'gpt-5.1',
        context: 'message',
        assignmentRole: 'protected_b_default_agent',
        agent_id: 'missing-agent',
        rawAmount: -100_000,
        tokenValue: 0,
        finopsTokenValue: 0,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-08-01T00:00:00.000Z',
        endDate: '2026-08-09T23:59:59.999Z',
      },
      new Date('2026-08-09T12:00:00.000Z'),
    );

    expect(result.totalSpendCAD).toBe(1);
    expect(result.byWorkload).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ workload: 'Work', spendCAD: 1 }),
        expect.objectContaining({ workload: 'Protected B', tokens: 100_000, spendCAD: 0 }),
      ]),
    );
  });

  it('prefers explicit PTU attribution and retains the historical zero-cost fallback', async () => {
    const plusUser = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: plusUser,
      name: 'Plus User',
      email: 'plus@example.test',
      accountType: 'Plus',
    });
    await Transaction.collection.insertMany([
      {
        user: plusUser,
        tokenType: 'completion',
        model: 'gpt-5.1',
        assignmentRole: 'chat_default',
        isPtuBacked: true,
        rawAmount: -100,
        tokenValue: -10,
        finopsTokenValue: 0,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
      {
        user: plusUser,
        tokenType: 'completion',
        model: 'free-billable-model',
        assignmentRole: 'chat_default',
        isPtuBacked: false,
        rawAmount: -200,
        tokenValue: 0,
        finopsTokenValue: 0,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
      {
        user: plusUser,
        tokenType: 'completion',
        model: 'legacy-ptu-model',
        assignmentRole: 'chat_default',
        rawAmount: -300,
        tokenValue: 0,
        finopsTokenValue: 0,
        createdAt: new Date('2026-08-04T12:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-08-01T00:00:00.000Z',
        endDate: '2026-08-09T23:59:59.999Z',
      },
      new Date('2026-08-09T12:00:00.000Z'),
    );

    expect(result.byUsageType).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ usageType: 'billable', tokens: 200 }),
        expect.objectContaining({ usageType: 'ptu', tokens: 400 }),
      ]),
    );
    expect(result.dailyUsageTrend).toEqual([
      { date: '2026-08-04', billableTokens: 200, ptuTokens: 400 },
    ]);
  });

  it('pushes account type filters to the user collection before scanning transactions', async () => {
    const plusUser = new mongoose.Types.ObjectId();
    const proUser = new mongoose.Types.ObjectId();
    await User.collection.insertMany([
      { _id: plusUser, name: 'Plus User', email: 'plus@example.test', accountType: 'Plus' },
      { _id: proUser, name: 'Pro User', email: 'pro@example.test', accountType: 'Pro' },
    ]);
    await Transaction.collection.insertMany([
      {
        user: plusUser,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        assignmentRole: 'chat_default',
        rawAmount: -1_000_000,
        tokenValue: -2_000_000,
        finopsTokenValue: -2_000_000,
        createdAt: new Date('2026-08-02T12:00:00.000Z'),
      },
      {
        user: proUser,
        tokenType: 'completion',
        model: 'gpt-5.1',
        assignmentRole: 'chat_default',
        rawAmount: -500_000,
        tokenValue: -1_000_000,
        finopsTokenValue: -1_000_000,
        createdAt: new Date('2026-08-02T12:00:00.000Z'),
      },
    ]);

    const result = await getFinOpsWorkspace(
      {
        startDate: '2026-08-01T00:00:00.000Z',
        endDate: '2026-08-09T23:59:59.999Z',
        accountType: 'Plus',
      },
      new Date('2026-08-09T12:00:00.000Z'),
    );

    expect(result.totalSpendCAD).toBe(2);
    expect(result.byAccountType).toEqual([
      expect.objectContaining({ type: 'Plus', spendCAD: 2, userCount: 1 }),
    ]);
  });
});
