const {
  GenerationJobManager,
  withGuardrailContext,
  withGuardedToolEvents,
} = require('@librechat/api');
const { createOnSearchResults } = require('./search');

const originalEnv = { ...process.env };
const context = {
  actor_id: 'synthetic-actor',
  tenant_id: 'synthetic-tenant',
  conversation_id: 'synthetic-conversation',
  correlation_id: 'synthetic-correlation',
  classification: 'unclassified',
  language: 'en',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  },
};
const results = {
  success: true,
  data: {
    organic: [{ title: 'Synthetic search result', link: 'https://example.com/rainbows' }],
    topStories: [],
  },
};
const config = {
  metadata: {
    user_id: 'synthetic-actor',
    thread_id: 'synthetic-conversation',
    run_id: 'synthetic-message',
  },
  toolCall: { id: 'synthetic-call', name: 'web_search', turn: 0 },
};

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-search-ledger-secret-0123456789';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
});
afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

test.each([
  { blocked: false, streamId: null },
  { blocked: true, streamId: null },
  { blocked: false, streamId: 'synthetic-stream' },
  { blocked: true, streamId: 'synthetic-stream' },
])('search callback output is inspected before release: %j', async ({ blocked, streamId }) => {
  const res = { headersSent: true, write: jest.fn() };
  const emit = jest.spyOn(GenerationJobManager, 'emitChunk').mockResolvedValue();
  const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      decision: blocked ? 'block' : 'allow',
      findings: blocked ? [{ policy: 'harmful_assistance', severity: 'high' }] : [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: blocked ? '00000000-0000-4000-8000-000000000001' : null,
      message_key: blocked ? 'guardrail_blocked' : null,
    }),
  );
  const callbacks = createOnSearchResults(res, streamId);
  const operation = withGuardrailContext(context, () =>
    withGuardedToolEvents(async () => {
      callbacks.onSearchResults(results, config);
      expect(res.write).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    }),
  );
  if (blocked) {
    await expect(operation).rejects.toMatchObject({ code: 'guardrail_blocked' });
    expect(res.write).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  } else {
    await operation;
    expect(streamId ? emit : res.write).toHaveBeenCalledTimes(1);
  }
  expect(JSON.parse(detector.mock.calls[0][1].body)).toMatchObject({ stage: 'tool_output' });
});
