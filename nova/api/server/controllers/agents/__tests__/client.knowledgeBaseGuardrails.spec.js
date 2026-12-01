const { withGuardrailContext } = require('@librechat/api');
const AgentClient = require('../client');

const originalEnv = { ...process.env };
const scope = {
  actor_id: 'synthetic-user',
  tenant_id: 'synthetic-tenant',
  conversation_id: 'synthetic-kb-conversation',
  correlation_id: 'synthetic-kb-correlation',
  classification: 'unclassified',
  language: 'en',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  },
};

function createClient(answer = 'Synthetic Knowledge Base answer.') {
  const client = new AgentClient({
    req: { user: { id: scope.actor_id }, body: {} },
    res: {},
    agent: { id: 'synthetic-agent', model_parameters: {} },
  });
  client.directKnowledgeBaseResponses = [
    {
      kbId: 'synthetic-kb',
      recordId: 'synthetic-record',
      answer,
      sources: [],
      sourceLinks: [],
      titles: [],
      headings: [],
      chunkIds: [],
    },
  ];
  return client;
}

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-test-ledger-secret-0123456789';
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

test('withholds the complete answer before streaming or publishing when screening is unavailable', async () => {
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('synthetic outage'));
  const client = createClient();
  const progress = jest.fn();
  await expect(
    withGuardrailContext(scope, () => client.sendCompletion({}, { onProgress: progress })),
  ).rejects.toMatchObject({ code: 'guardrail_unavailable' });
  expect(progress).not.toHaveBeenCalled();
  expect(client.contentParts).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ type: 'text' })]),
  );
});

test.each(['unclassified', 'protected_b'])(
  'screens the answer and citation metadata with the resolved %s scope before release',
  async (classification) => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({
        decision: 'allow',
        findings: [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: null,
        message_key: null,
      }),
    );
    const client = createClient();
    const stream = jest.spyOn(client, 'generateTextStream').mockResolvedValue();
    const result = await withGuardrailContext({ ...scope, classification }, () =>
      client.sendCompletion({}, { onProgress: jest.fn() }),
    );
    expect(result.completion[0].text).toContain('Synthetic Knowledge Base answer.');
    expect(stream).toHaveBeenCalledTimes(1);
    const inspections = fetch.mock.calls
      .filter(([, init]) => init?.body)
      .map(([, init]) => JSON.parse(init.body));
    expect(inspections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stage: 'output',
          context: expect.objectContaining({ classification }),
          text: expect.stringContaining('synthetic-record'),
        }),
      ]),
    );
    expect(fetch.mock.invocationCallOrder[0]).toBeLessThan(stream.mock.invocationCallOrder[0]);
  },
);

test('a blocked answer releases neither text nor citations', async () => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({
      decision: 'block',
      findings: [{ policy: 'jailbreak', severity: 'high' }],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: '00000000-0000-4000-8000-000000000021',
      message_key: 'guardrail_blocked',
    }),
  );
  const client = createClient();
  const progress = jest.fn();
  await expect(
    withGuardrailContext(scope, () => client.sendCompletion({}, { onProgress: progress })),
  ).rejects.toMatchObject({ code: 'guardrail_blocked' });
  expect(progress).not.toHaveBeenCalled();
});

test('an absent guardrail context cannot release an answer while screening is required', async () => {
  const client = createClient();
  const progress = jest.fn();
  await expect(client.sendCompletion({}, { onProgress: progress })).rejects.toMatchObject({
    code: 'guardrail_unavailable',
  });
  expect(progress).not.toHaveBeenCalled();
});
