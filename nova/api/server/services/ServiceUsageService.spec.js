const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ServiceUsageEvent, MonthlyUsage } = require('~/db/models');
const {
  claimRagServiceUsageBilling,
  createCodeInterpreterMeteringRequest,
  createRagMeteringRequest,
  finalizeRagServiceUsageBilling,
  parseCodeInterpreterUsageHeader,
  parseRagUsageHeader,
  recordCodeInterpreterServiceUsage,
  recordRagServiceUsage,
} = require('./ServiceUsageService');

const buildHeader = (eventId) =>
  JSON.stringify({
    schemaVersion: 1,
    eventId,
    requestId: 'request-123',
    serviceRequestId: 'rag-456',
    service: 'rag',
    operation: 'query_multiple_files',
    occurredAt: '2026-08-09T12:00:00.000Z',
    durationMs: 42.5,
    outcome: 'success',
    coverage: 'measured',
    usage: {
      requests: 1,
      vectorSearches: 3,
      results: 4,
      unexpectedMetric: 999,
    },
    source: {
      component: 'standard_upload_rag',
      adapterVersion: 1,
    },
    filename: 'must-not-persist.pdf',
    question: 'must not persist',
  });

const buildCodeInterpreterHeader = (eventId, operation = 'execute_code') =>
  JSON.stringify({
    schemaVersion: 1,
    eventId,
    requestId: 'request-456',
    serviceRequestId: 'sandbox-789',
    service: 'code_interpreter',
    operation,
    occurredAt: '2026-08-09T12:00:00.000Z',
    durationMs: 125.5,
    outcome: 'success',
    coverage: 'measured',
    usage: {
      requests: 1,
      inputFiles: 2,
      outputFiles: 1,
      stdout: 'must-not-persist',
    },
    source: {
      component: 'codeapi_gateway',
      adapterVersion: 1,
    },
    command: 'must-not-persist',
  });

const buildAgenticRagHeader = (eventId, outcome = 'success') =>
  JSON.stringify({
    schemaVersion: 1,
    eventId,
    requestId: 'request-agentic',
    serviceRequestId: 'rag-agentic-456',
    service: 'rag',
    operation: 'agentic_rag_query',
    occurredAt: '2026-08-09T12:00:00.000Z',
    durationMs: 80,
    outcome,
    coverage: 'measured',
    usage: {
      requests: 1,
      modelCallsCompleted: 1,
      results: outcome === 'success' ? 3 : 0,
    },
    modelCalls: [
      {
        callId: `${eventId}:0`,
        seq: 0,
        model: 'gpt-5.4',
        provider: 'azureOpenAI',
        inputTokens: 100,
        outputTokens: 25,
        totalTokens: 125,
        cacheReadTokens: 20,
        cacheWriteTokens: 0,
        reasoningTokens: 10,
      },
    ],
    source: {
      component: 'agentic_rag',
      adapterVersion: 1,
    },
  });

describe('ServiceUsageService', () => {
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

  it('creates a unique opt-in correlation contract for each RAG request', () => {
    const first = createRagMeteringRequest({ id: 'request-inbound' }, 'query_multiple_files');
    const second = createRagMeteringRequest({ id: 'request-inbound' }, 'query_multiple_files');

    expect(first.eventId).not.toBe(second.eventId);
    expect(first.requestId).toBe('request-inbound');
    expect(first.headers).toEqual({
      'X-Nova-Metering-Schema': '1',
      'X-Nova-Metering-Event-Id': first.eventId,
      'X-Nova-Request-Id': 'request-inbound',
    });
  });

  it('accepts only allowlisted usage facts from a matching event', () => {
    const eventId = 'event-123';
    const event = parseRagUsageHeader({
      headerValue: buildHeader(eventId),
      expectedEventId: eventId,
    });

    expect(event.usage).toEqual([
      { metric: 'requests', unit: 'request', value: 1 },
      { metric: 'vectorSearches', unit: 'search', value: 3 },
      { metric: 'results', unit: 'result', value: 4 },
    ]);
    expect(JSON.stringify(event)).not.toContain('must-not-persist');
  });

  it('accepts completed agentic calls from both successful and failed RAG requests', () => {
    const eventId = 'agentic-event-123';
    const event = parseRagUsageHeader({
      headerValue: buildAgenticRagHeader(eventId, 'error'),
      expectedEventId: eventId,
      expectedOperation: 'agentic_rag_query',
    });

    expect(event.outcome).toBe('error');
    expect(event.source.component).toBe('agentic_rag');
    expect(event.modelCalls).toEqual([
      {
        callId: `${eventId}:0`,
        seq: 0,
        model: 'gpt-5.4',
        provider: 'azureOpenAI',
        input_tokens: 100,
        output_tokens: 25,
        total_tokens: 125,
        input_token_details: { cache_read: 20, cache_creation: 0 },
        output_token_details: { reasoning: 10 },
      },
    ]);
  });

  it('rejects incomplete or malformed agentic call usage', () => {
    const eventId = 'agentic-event-123';
    const header = JSON.parse(buildAgenticRagHeader(eventId));
    header.modelCalls[0].outputTokens = -1;

    expect(() =>
      parseRagUsageHeader({
        headerValue: JSON.stringify(header),
        expectedEventId: eventId,
        expectedOperation: 'agentic_rag_query',
      }),
    ).toThrow('invalid completed model call');
  });

  it('creates and validates a sanitized Code Interpreter contract', () => {
    const req = { id: 'request-inbound' };
    const meteringRequest = createCodeInterpreterMeteringRequest(req, 'execute_code');
    const event = parseCodeInterpreterUsageHeader({
      headerValue: buildCodeInterpreterHeader(meteringRequest.eventId),
      expectedEventId: meteringRequest.eventId,
      expectedOperation: meteringRequest.operation,
    });

    expect(meteringRequest.headers).toEqual({
      'X-Nova-Metering-Schema': '1',
      'X-Nova-Metering-Event-Id': meteringRequest.eventId,
      'X-Nova-Metering-Operation': 'execute_code',
      'X-Nova-Request-Id': 'request-inbound',
    });
    expect(event.usage).toEqual([
      { metric: 'requests', unit: 'request', value: 1 },
      { metric: 'inputFiles', unit: 'file', value: 2 },
      { metric: 'outputFiles', unit: 'file', value: 1 },
    ]);
    expect(JSON.stringify(event)).not.toContain('must-not-persist');
  });

  it('persists idempotent shadow events without touching monthly credits', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      id: 'request-123',
      user: { id: user.toString() },
      body: {
        conversationId: 'conversation-123',
        dataClassification: 'protected_b',
        interactionMode: 'work',
      },
    };
    const meteringRequest = createRagMeteringRequest(req, 'query_multiple_files');
    const response = {
      headers: {
        'x-nova-service-usage': buildHeader(meteringRequest.eventId),
      },
    };

    await recordRagServiceUsage({ req, response, meteringRequest });
    await recordRagServiceUsage({ req, response, meteringRequest });

    const events = await ServiceUsageEvent.find().lean();
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual(
      expect.objectContaining({
        service: 'rag',
        classification: 'protected_b',
        interactionMode: 'work',
        costCad: 0,
        creditValue: 0,
        billableToUser: false,
      }),
    );
    expect(await MonthlyUsage.countDocuments()).toBe(0);
  });

  it('returns agentic calls only for the first persistence of an event', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      id: 'request-agentic',
      user: { id: user.toString() },
      body: { dataClassification: 'unclassified', interactionMode: 'work' },
    };
    const meteringRequest = createRagMeteringRequest(req, 'agentic_rag_query');
    const response = {
      status: 502,
      headers: {
        'x-nova-service-usage': buildAgenticRagHeader(meteringRequest.eventId, 'error'),
      },
    };

    const first = await recordRagServiceUsage({ req, response, meteringRequest, strict: true });
    const duplicate = await recordRagServiceUsage({
      req,
      response,
      meteringRequest,
      strict: true,
    });

    expect(first).toMatchObject({ isNew: true, modelCalls: expect.any(Array) });
    expect(first.modelCalls).toHaveLength(1);
    expect(duplicate).toMatchObject({ isNew: false, modelCalls: expect.any(Array) });
    expect(await ServiceUsageEvent.countDocuments()).toBe(1);
  });

  it('retries failed billing claims but never reclaims recorded events', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      id: 'request-agentic',
      user: { id: user.toString() },
      body: { dataClassification: 'unclassified', interactionMode: 'work' },
    };
    const meteringRequest = createRagMeteringRequest(req, 'agentic_rag_query');
    const response = {
      status: 200,
      headers: {
        'x-nova-service-usage': buildAgenticRagHeader(meteringRequest.eventId),
      },
    };

    const metering = await recordRagServiceUsage({
      req,
      response,
      meteringRequest,
      strict: true,
    });
    expect(metering.record.billingStatus).toBe('pending');

    await expect(claimRagServiceUsageBilling(meteringRequest.eventId)).resolves.toMatchObject({
      billingStatus: 'processing',
    });
    await expect(claimRagServiceUsageBilling(meteringRequest.eventId)).resolves.toBeNull();

    await finalizeRagServiceUsageBilling({
      eventId: meteringRequest.eventId,
      status: 'failed',
    });
    await expect(claimRagServiceUsageBilling(meteringRequest.eventId)).resolves.toMatchObject({
      billingStatus: 'processing',
    });

    await finalizeRagServiceUsageBilling({
      eventId: meteringRequest.eventId,
      status: 'recorded',
    });
    await expect(claimRagServiceUsageBilling(meteringRequest.eventId)).resolves.toBeNull();
  });

  it('fails closed for invalid or mismatched upstream events', () => {
    expect(() =>
      parseRagUsageHeader({
        headerValue: buildHeader('event-123'),
        expectedEventId: 'different-event',
      }),
    ).toThrow('failed contract validation');
  });

  it('records an unavailable shadow event when detailed service telemetry is absent', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      user: { id: user.toString() },
      body: { dataClassification: 'unclassified', interactionMode: 'chat' },
    };
    const meteringRequest = createRagMeteringRequest(req, 'query_single_file');

    await recordRagServiceUsage({
      req,
      response: { status: 503, headers: {} },
      meteringRequest,
    });

    const event = await ServiceUsageEvent.findOne({ eventId: meteringRequest.eventId }).lean();
    expect(event).toEqual(
      expect.objectContaining({
        operation: 'query_single_file',
        outcome: 'error',
        coverage: 'unavailable',
        billableToUser: false,
      }),
    );
    expect(event.usage).toEqual([
      expect.objectContaining({ metric: 'requests', unit: 'request', value: 1 }),
    ]);
  });

  it('fails closed when billable agentic usage lacks a measured header', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      user: { id: user.toString() },
      body: { dataClassification: 'unclassified', interactionMode: 'work' },
    };
    const meteringRequest = createRagMeteringRequest(req, 'agentic_rag_query');

    await expect(
      recordRagServiceUsage({
        req,
        response: { status: 200, headers: {} },
        meteringRequest,
        strict: true,
      }),
    ).rejects.toThrow('required for billable agentic usage');
    expect(await ServiceUsageEvent.countDocuments()).toBe(0);
  });

  it('persists Code Interpreter usage without charging user credits', async () => {
    const user = new mongoose.Types.ObjectId();
    const req = {
      id: 'request-code',
      user: { id: user.toString() },
      body: {
        conversationId: 'conversation-code',
        dataClassification: 'protected_b',
        interactionMode: 'work',
      },
    };
    const meteringRequest = createCodeInterpreterMeteringRequest(req, 'execute_code');
    const response = {
      status: 200,
      headers: {
        get: (name) =>
          name === 'x-nova-service-usage'
            ? buildCodeInterpreterHeader(meteringRequest.eventId)
            : null,
      },
    };

    await recordCodeInterpreterServiceUsage({ req, response, meteringRequest });

    const event = await ServiceUsageEvent.findOne({ eventId: meteringRequest.eventId }).lean();
    expect(event).toEqual(
      expect.objectContaining({
        service: 'code_interpreter',
        operation: 'execute_code',
        coverage: 'measured',
        classification: 'protected_b',
        interactionMode: 'work',
        costCad: 0,
        creditValue: 0,
        billableToUser: false,
      }),
    );
    expect(await MonthlyUsage.countDocuments()).toBe(0);
  });
});
