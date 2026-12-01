import { createServer } from 'node:http';
import { logger } from '@librechat/data-schemas';
import { evaluateGuardrail, withGuardrailContext } from './client';
import { GuardrailError } from './errors';
import {
  guardrailCapabilities,
  recordGuardrailPreparation,
  invalidateGuardrailCapabilities,
} from './incremental/service';

const context = {
  actor_id: 'synthetic-actor',
  tenant_id: 'synthetic-tenant',
  conversation_id: 'synthetic-conversation',
  correlation_id: 'synthetic-correlation',
  classification: 'unclassified' as const,
  language: 'en' as const,
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  } as const,
};

const environment = { ...process.env };

beforeEach(() => {
  invalidateGuardrailCapabilities();
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
  process.env.GUARDRAILS_URL = 'http://guardrails:8090';
  process.env.GUARDRAILS_TIMEOUT_MS = '125000';
});

test.each(['block', 'error'] as const)(
  'retains evaluator identity for a %s without disclosing content or deployment details',
  async (decision) => {
    const errorId = '12345678-1234-4234-8234-123456789abc';
    const fingerprint = 'a'.repeat(32);
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          decision,
          findings: decision === 'block' ? [{ policy: 'jailbreak', severity: 'warning' }] : [],
          policy_version: 'private policy label',
          model: 'gpt-5.1',
          safety_provider: 'azure',
          fingerprint,
          incident_id: errorId,
          evaluation_ms: 23,
          message_key: decision === 'block' ? 'guardrail_blocked' : 'guardrail_unavailable',
          ...(decision === 'error' ? { failure_reason: 'rate_limited' } : {}),
          provider_body: 'private remote body',
        },
        { status: decision === 'block' ? 422 : 503 },
      ),
    );
    const log = jest.spyOn(logger, 'warn').mockImplementation();
    const failure = await withGuardrailContext(context, () =>
      evaluateGuardrail('private skill body', 'tool_output'),
    ).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      guardrail: {
        errorId,
        evaluationMs: 23,
        safetyProvider: 'azure',
        policyFingerprint: fingerprint,
      },
    });
    if (decision === 'block') {
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining(
          `safety_provider=azure model=gpt-5.1 fingerprint=${fingerprint} trusted_spans=0`,
        ),
      );
      expect(log).toHaveBeenCalledWith(expect.stringContaining(`error_reference=${errorId}`));
    }
    expect(JSON.stringify([failure, log.mock.calls])).not.toMatch(/private/);
  },
);

test.each(['capabilities', 'prepared'] as const)(
  'preserves transport diagnostics while requesting %s for large contexts',
  async (operation) => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('private transport details'));
    const log = jest.spyOn(logger, 'warn').mockImplementation();
    const pending =
      operation === 'capabilities'
        ? guardrailCapabilities()
        : recordGuardrailPreparation(context, {
            manifest: 'synthetic-manifest',
            fingerprint: 'a'.repeat(32),
            units: 1,
            windows: 1,
            scannedWindows: 1,
            characters: 12,
          });
    const failure: unknown = await pending.catch((error: unknown) => error);
    expect(failure).toMatchObject({
      code: 'guardrail_unavailable',
      guardrail: { failureReason: 'network_error', evaluationMs: expect.any(Number) },
    });
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`path=/v1/${operation}`));
    expect(JSON.stringify(log.mock.calls)).not.toContain('private transport details');
  },
);

test('identifies a failed preparation audit acknowledgement without exposing its body', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      {
        error: 'audit_unavailable',
        details: 'private audit details',
      },
      { status: 503 },
    ),
  );
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  await expect(
    recordGuardrailPreparation(context, {
      manifest: 'synthetic-manifest',
      fingerprint: 'a'.repeat(32),
      units: 1,
      windows: 1,
      scannedWindows: 1,
      characters: 12,
    }),
  ).rejects.toMatchObject({
    guardrail: { failureReason: 'audit_unavailable', httpStatus: 503 },
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain('private audit details');
});

test.each([
  { operation: 'capabilities', label: 'missing fingerprint', response: {} },
  {
    operation: 'prepared',
    label: 'missing fingerprint',
    response: { prepared_id: '80528c92-38a0-4f82-a0fa-e8640745ad90' },
  },
  {
    operation: 'prepared',
    label: 'mismatched fingerprint',
    response: {
      prepared_id: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      fingerprint: 'b'.repeat(32),
    },
  },
])('retains diagnostics for $operation with $label', async ({ operation, response }) => {
  const capabilities = {
    fingerprint: 'a'.repeat(32),
    policy_version: 'nova-v1',
    safety_provider: 'local',
    profiles: {
      unclassified: {
        model: 'gpt-6-luna',
        safety_provider: 'azure',
        model_version: '2026-09-22',
        reasoning_effort: 'low',
      },
      protected_b: {
        model: 'gpt-5.1',
        safety_provider: 'azure',
        model_version: '2025-11-13',
        reasoning_effort: 'none',
      },
    },
    max_text_characters: 64000,
    max_input_tokens: null,
    incremental: true,
    attestation_ttl_seconds: 3600,
    max_review_segments: 64,
  };
  const fetch = jest.spyOn(globalThis, 'fetch');
  if (operation === 'prepared') {
    fetch.mockResolvedValueOnce(Response.json(capabilities));
    await guardrailCapabilities();
  }
  fetch.mockResolvedValueOnce(
    Response.json({
      ...(operation === 'capabilities' ? { ...capabilities, fingerprint: undefined } : {}),
      ...response,
      detail: 'private synthetic response',
    }),
  );
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  const pending =
    operation === 'capabilities'
      ? guardrailCapabilities()
      : recordGuardrailPreparation(context, {
          manifest: 'synthetic-manifest',
          fingerprint: capabilities.fingerprint,
          units: 1,
          windows: 1,
          scannedWindows: 1,
          characters: 12,
        });
  const failure: unknown = await pending.catch((error: unknown) => error);
  expect(failure).toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: {
      failureReason: 'invalid_response',
      httpStatus: 200,
      evaluationMs: expect.any(Number),
    },
  });
  if (!(failure instanceof GuardrailError)) {
    throw new Error('Expected a guardrail failure');
  }
  expect(log).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining(`path=/v1/${operation} reason=invalid_response http_status=200`),
  );
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining(`error_reference=${failure.guardrail.errorId}`),
  );
  expect(JSON.stringify([failure, log.mock.calls])).not.toMatch(
    /private synthetic response|synthetic-test-token/,
  );
  // A failed receipt invalidates cached capabilities; malformed capabilities are never cached.
  const calls = fetch.mock.calls.length;
  fetch.mockResolvedValueOnce(Response.json(capabilities));
  await expect(guardrailCapabilities()).resolves.toEqual(capabilities);
  expect(fetch).toHaveBeenCalledTimes(calls + 1);
});

afterEach(() => {
  process.env = { ...environment };
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test.each([
  { label: 'current service', cause: 'rate_limited', expected: 'rate_limited' },
  { label: 'older service', cause: undefined, expected: 'service_error' },
  { label: 'unrecognized cause', cause: 'private synthetic cause', expected: 'service_error' },
])('preserves safe diagnostics from $label without inspected text', async ({ cause, expected }) => {
  const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      {
        decision: 'error',
        findings: [],
        policy_version: 'nova-v1',
        model: 'gpt-5.1',
        safety_provider: 'azure',
        incident_id: errorId,
        message_key: 'guardrail_unavailable',
        failure_reason: cause,
      },
      { status: 503 },
    ),
  );
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  await expect(
    withGuardrailContext(context, () =>
      evaluateGuardrail('private synthetic content', 'tool_output'),
    ),
  ).rejects.toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: { errorId, stage: 'tool_output', failureReason: expected, httpStatus: 503 },
  });
  expect(log).toHaveBeenCalledWith(expect.stringContaining(`error_reference=${errorId}`));
  expect(JSON.stringify(log.mock.calls)).not.toContain('private synthetic cause');
  expect(JSON.stringify(log.mock.calls)).not.toMatch(
    /private synthetic content|synthetic-test-token/,
  );
});

test.each([
  ['network_error', () => Promise.reject(new TypeError('private synthetic transport error'))],
  ['invalid_response', () => Promise.resolve(new Response('private synthetic response'))],
  [
    'http_error',
    () => Promise.resolve(new Response('private synthetic response', { status: 401 })),
  ],
] as const)('classifies %s without exposing raw errors', async (failureReason, respond) => {
  jest.spyOn(globalThis, 'fetch').mockImplementation(respond);
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  const pending = withGuardrailContext(context, () =>
    evaluateGuardrail('synthetic input', 'tool_input'),
  );
  await expect(pending).rejects.toMatchObject({
    guardrail: { failureReason, stage: 'tool_input' },
  });
  expect(JSON.stringify(log.mock.calls)).not.toContain('private synthetic');
});

test.each([
  ['timeout', false],
  ['cancelled', false],
  ['timeout', true],
  ['cancelled', true],
] as const)('distinguishes %s (preparation transport=%s)', async (failureReason, preparation) => {
  jest.useFakeTimers();
  const controller = new AbortController();
  jest.spyOn(globalThis, 'fetch').mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      }),
  );
  jest.spyOn(logger, 'warn').mockImplementation();
  const pending = preparation
    ? guardrailCapabilities(controller.signal)
    : withGuardrailContext(context, () =>
        evaluateGuardrail('synthetic input', 'tool_input', controller.signal),
      );
  const failure = pending.catch((error: unknown) => error);
  if (failureReason === 'cancelled') {
    controller.abort();
  } else {
    await jest.advanceTimersByTimeAsync(125000);
  }
  expect(await failure).toMatchObject({ guardrail: { failureReason } });
});

test('times out while reading a real service response after its headers arrived', async () => {
  let responded = false;
  const service = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.write('{');
    responded = true;
  });
  await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
  const address = service.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected a loopback service port');
  }
  process.env.GUARDRAILS_URL = `http://127.0.0.1:${address.port}`;
  process.env.GUARDRAILS_TIMEOUT_MS = '1000';
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  try {
    await expect(
      withGuardrailContext(context, () =>
        evaluateGuardrail('private synthetic input', 'tool_output'),
      ),
    ).rejects.toMatchObject({
      guardrail: { failureReason: 'timeout', stage: 'tool_output', httpStatus: 200 },
    });
    expect(responded).toBe(true);
    expect(JSON.stringify(log.mock.calls)).not.toContain('private synthetic input');
  } finally {
    service.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      service.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('rejects an oversized service response without logging its contents', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('private marker'.repeat(1000)));
  const log = jest.spyOn(logger, 'warn').mockImplementation();
  await expect(
    withGuardrailContext(context, () => evaluateGuardrail('synthetic input', 'tool_output')),
  ).rejects.toMatchObject({ guardrail: { failureReason: 'invalid_response', httpStatus: 200 } });
  expect(JSON.stringify(log.mock.calls)).not.toContain('private marker');
});
