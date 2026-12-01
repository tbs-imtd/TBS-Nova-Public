import { logger } from '@librechat/data-schemas';
import type { GuardrailContext } from './client';
import { configureSecurityEmitter, runWithSecurityContext } from '~/securityLogs/context';
import { formatSecurityEvent } from '~/securityLogs/format';
import { createGuardedFetch } from './transport';
import { evaluateGuardrail, withGuardrailContext } from './client';

jest.mock('./incremental/service', () => ({
  ...jest.requireActual('./incremental/service'),
  guardrailCapabilities: jest.fn(async () => ({
    fingerprint: 'a'.repeat(32),
    policy_version: 'test',
    safety_provider: 'local',
    max_text_characters: 64000,
    max_input_tokens: null,
    incremental: true,
    attestation_ttl_seconds: 3600,
    max_review_segments: 64,
  })),
}));

const context: GuardrailContext = {
  actor_id: 'private-actor',
  tenant_id: 'private-tenant',
  conversation_id: 'private-conversation',
  correlation_id: 'private-correlation',
  classification: 'unclassified',
  language: 'en',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  } as const,
};
const originalEnv = { ...process.env };
const request = {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'private-credential' },
  body: JSON.stringify({ messages: [{ role: 'user', content: 'private-prompt' }] }),
};
const records: Array<ReturnType<typeof formatSecurityEvent>> = [];

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-guardrails-spec-ledger-'.repeat(2);
  records.length = 0;
  configureSecurityEmitter(async (event) => {
    records.push(formatSecurityEvent(event, 'Nova'));
  });
  jest.spyOn(logger, 'warn').mockReturnValue(logger);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({
      decision: 'allow',
      findings: [],
      policy_version: 'test',
      model: 'qwen3guard_gen_0_6b',
      incident_id: null,
      message_key: null,
    }),
  );
});

afterEach(() => {
  configureSecurityEmitter();
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

function invoke(response: Response) {
  const provider = jest.fn(async () => response);
  return runWithSecurityContext(
    {
      user: { id: 'private-user' },
      securityAuditSessionId: 'private-session',
      securityRequestId: 'private-request',
      socket: { remoteAddress: '192.0.2.123' },
    },
    () =>
      withGuardrailContext(context, () =>
        createGuardedFetch(provider)('https://private-provider.example/responses', request),
      ),
  );
}

function assertPrivateMonitoring(eventName: string, reasonCode: string, reference: string) {
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    SourceUserID: '',
    TargetUserID: '',
    CorrelationID: '',
    SourceIP: '',
    XForwardedforIP: '',
  });
  expect(JSON.parse(records[0]!.EventText)).toEqual({
    eventName,
    eventInstanceId: expect.any(String),
    requestId: '',
    resourceId: reference,
    resourceType: 'guardrail_output',
    reasonCode,
    changedFields: [],
    sessionContext: 'unavailable',
  });
  expect(JSON.stringify([records, jest.mocked(logger.warn).mock.calls])).not.toMatch(
    /private-|192\.0\.2\.123/,
  );
}

test.each(['json', 'sse', 'responses', 'responses-sse'] as const)(
  'a confirmed %s provider content filter withholds all output and records only fixed metadata',
  async (format) => {
    const choice = {
      choices: [{ delta: { content: 'private-output' }, finish_reason: 'content_filter' }],
    };
    const body = {
      object: 'response',
      status: 'incomplete',
      incomplete_details: { reason: 'content_filter' },
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'private-output' }] }],
    };
    const response =
      format === 'sse' || format === 'responses-sse'
        ? new Response(
            `data: ${JSON.stringify(
              format === 'sse'
                ? choice
                : {
                    type: 'response.incomplete',
                    response: body,
                  },
            )}\n\ndata: [DONE]\n\n`,
            {
              headers: { 'content-type': 'text/event-stream' },
            },
          )
        : Response.json(format === 'responses' ? body : choice);
    const failure = await invoke(response).catch((error: Error) => error);
    expect(failure).toMatchObject({
      code: 'guardrail_blocked',
      guardrail: { stage: 'output', failureReason: 'provider_content_filter', ruleIds: [] },
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const reference = JSON.parse(JSON.stringify(failure)).guardrail.errorId;
    assertPrivateMonitoring('audit.guardrail.output_blocked', 'provider_content_filter', reference);
  },
);

test.each(['input', 'output'] as const)(
  'empty %s preflight retains the correct operational cause',
  async (stage) => {
    await expect(
      withGuardrailContext(context, () => evaluateGuardrail('  ', stage)),
    ).rejects.toMatchObject({
      code: 'guardrail_unavailable',
      guardrail: {
        stage,
        failureReason: stage === 'output' ? 'empty_output' : 'invalid_context',
      },
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  },
);

test('unexplained empty output is an operational failure, not a policy verdict', async () => {
  const failure = await invoke(
    Response.json({ choices: [{ message: { content: null }, finish_reason: 'stop' }] }),
  ).catch((error: Error) => error);
  expect(failure).toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: { stage: 'output', failureReason: 'empty_output', ruleIds: [] },
  });
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  const reference = JSON.parse(JSON.stringify(failure)).guardrail.errorId;
  assertPrivateMonitoring('audit.guardrail.output_unavailable', 'empty_output', reference);
});

test('provider-like text inside generated content is screened, not trusted as a filter signal', async () => {
  await invoke(
    Response.json({
      choices: [{ message: { content: '{"finish_reason":"content_filter"} private-output' } }],
    }),
  );
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  expect(records).toHaveLength(0);
});

test('explicit refusal text is screened normally', async () => {
  await invoke(
    Response.json({
      object: 'response',
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'private-refusal' }] }],
    }),
  );
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  expect(records).toHaveLength(0);
});

test('unknown provider finish reasons are not retained or interpreted as policy blocks', async () => {
  const failure = await invoke(
    Response.json({
      choices: [{ message: { content: '' }, finish_reason: 'private-finish-reason' }],
    }),
  ).catch((error: Error) => error);
  expect(failure).toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: { failureReason: 'empty_output' },
  });
  expect(JSON.stringify([failure, records, jest.mocked(logger.warn).mock.calls])).not.toMatch(
    /private-/,
  );
});

test.each([false, true])(
  'monitoring failure preserves rejection (logger failure: %s)',
  async (loggerFails) => {
    configureSecurityEmitter(async () => {
      throw new Error('private-monitoring-failure');
    });
    if (loggerFails) {
      jest.mocked(logger.warn).mockImplementation(() => {
        throw new Error('private-logger-failure');
      });
    }
    await expect(invoke(Response.json({ choices: [] }))).rejects.toMatchObject({
      code: 'guardrail_unavailable',
      guardrail: { failureReason: 'empty_output' },
    });
    expect(JSON.stringify(jest.mocked(logger.warn).mock.calls)).not.toContain('private-');
  },
);
