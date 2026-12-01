import { logger } from '@librechat/data-schemas';
import { invalidateGuardrailCapabilities } from './service';
import { checkGuardrailStartup } from './startup';

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

const originalEnv = { ...process.env };
const LEDGER = 'startup-ledger-secret-0123456789-abcdefgh';
const TOKEN = 'startup-service-token-0123456789-abcdefgh';

function logged(): string {
  return [logger.error, logger.warn, logger.info]
    .flatMap((log) => (log as jest.Mock).mock.calls.map((call) => String(call[0])))
    .join('\n');
}

beforeEach(() => {
  jest.clearAllMocks();
  invalidateGuardrailCapabilities();
  Object.assign(process.env, {
    GUARDRAILS_ENABLED: 'true',
    GUARDRAILS_URL: 'http://guardrails:8090',
    GUARDRAILS_SERVICE_TOKEN: TOKEN,
  });
  delete process.env.GUARDRAILS_CONTEXT_STRATEGY;
  delete process.env.GUARDRAILS_LEDGER_SECRET;
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe('guardrail startup check', () => {
  test.each([
    ['a missing ledger secret', {}],
    ['a short ledger secret', { GUARDRAILS_LEDGER_SECRET: 'fake-too-short' }],
    ['a ledger secret equal to the service token', { GUARDRAILS_LEDGER_SECRET: TOKEN }],
    // A retired strategy value is no workaround for a missing secret.
    ['a missing ledger secret with the retired whole', { GUARDRAILS_CONTEXT_STRATEGY: 'whole' }],
    [
      'an out-of-range bound',
      { GUARDRAILS_LEDGER_SECRET: LEDGER, GUARDRAILS_INCREMENTAL_CHUNK_TOKENS: '10' },
    ],
  ])('stops startup on %s, naming the setting and never its value', async (_label, env) => {
    Object.assign(process.env, env);
    const service = jest.spyOn(globalThis, 'fetch');
    const failure = checkGuardrailStartup();
    await expect(failure).rejects.toThrow(/GUARDRAILS_LEDGER_SECRET/);
    await expect(failure).rejects.not.toThrow(/GUARDRAILS_CONTEXT_STRATEGY|whole/);
    expect(logged()).toMatch(/reason=invalid_configuration setting=GUARDRAILS_/);
    expect(logged()).not.toContain(TOKEN);
    expect(service).not.toHaveBeenCalled();
  });

  test('with no strategy setting, a valid ledger secret probes the service', async () => {
    process.env.GUARDRAILS_LEDGER_SECRET = LEDGER;
    const service = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ error: 'not_found' }, { status: 404 }));
    await expect(checkGuardrailStartup()).resolves.toBeUndefined();
    expect(service).toHaveBeenCalledTimes(1);
    expect(String(service.mock.calls[0][0])).toContain('/v1/capabilities');
    // An older service image has no capabilities endpoint: reported, and requests that need
    // it fail closed until it does; startup order stays free.
    expect(logged()).toContain('guardrails.startup service=not_ready');
    expect(logged()).not.toContain(LEDGER);
  });

  const capabilities = {
    fingerprint: 'c'.repeat(32),
    policy_version: 'nova-v1',
    safety_provider: 'azure',
    max_text_characters: 1_088_000,
    max_input_tokens: 272_000,
    incremental: true,
    attestation_ttl_seconds: 86_400,
    max_review_segments: 256,
  };
  const profiles = {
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
  };

  test('reports each classification evaluator the service names', async () => {
    process.env.GUARDRAILS_LEDGER_SECRET = LEDGER;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...capabilities, profiles }));
    await expect(checkGuardrailStartup()).resolves.toBeUndefined();
    expect(logged()).toContain(
      'unclassified_model=gpt-6-luna unclassified_model_version=2026-09-22 unclassified_reasoning_effort=low',
    );
    expect(logged()).toContain(
      'protected_b_model=gpt-5.1 protected_b_model_version=2025-11-13 protected_b_reasoning_effort=none',
    );
  });

  test('accepts the Unclassified Content Safety candidate, which has no reasoning effort', async () => {
    process.env.GUARDRAILS_LEDGER_SECRET = LEDGER;
    const candidate = {
      model: 'azure-content-safety',
      safety_provider: 'azure',
      model_version: '2024-09-01',
      reasoning_effort: null,
    };
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json({ ...capabilities, profiles: { ...profiles, unclassified: candidate } }),
      );
    await expect(checkGuardrailStartup()).resolves.toBeUndefined();
    expect(logged()).toContain(
      'unclassified_model=azure-content-safety unclassified_model_version=2024-09-01',
    );
    expect(logged()).toContain('protected_b_model=gpt-5.1');
  });

  test.each([
    ['no per-classification profiles', {}],
    [
      'a profile with an unknown reasoning effort',
      {
        profiles: {
          ...profiles,
          unclassified: { ...profiles.unclassified, reasoning_effort: 'x' },
        },
      },
    ],
    ['only one classification profile', { profiles: { protected_b: profiles.protected_b } }],
    [
      'a profile without its model version',
      {
        profiles: { ...profiles, unclassified: { ...profiles.unclassified, model_version: null } },
      },
    ],
  ])('a service reporting %s is not ready', async (_label, extra) => {
    process.env.GUARDRAILS_LEDGER_SECRET = LEDGER;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ...capabilities, ...extra }));
    await expect(checkGuardrailStartup()).resolves.toBeUndefined();
    expect(logged()).toContain('guardrails.startup service=not_ready');
    expect(logged()).not.toContain('service=ready');
  });

  test.each(['whole', 'partial', ''])(
    'a leftover GUARDRAILS_CONTEXT_STRATEGY=%s is reported as retired and changes nothing',
    async (value) => {
      Object.assign(process.env, { GUARDRAILS_LEDGER_SECRET: LEDGER });
      process.env.GUARDRAILS_CONTEXT_STRATEGY = value;
      const service = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(Response.json({ error: 'not_found' }, { status: 404 }));
      await expect(checkGuardrailStartup()).resolves.toBeUndefined();
      expect(service).toHaveBeenCalledTimes(1);
      expect(logged()).toContain(
        'guardrails.startup retired_setting=GUARDRAILS_CONTEXT_STRATEGY effect=none',
      );
      // Named only; no strategy is reported because none is selected.
      expect(logged()).not.toMatch(/strategy=/);
    },
  );

  test('disabled guardrails need no ledger secret and check nothing', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    process.env.GUARDRAILS_CONTEXT_STRATEGY = 'partial';
    process.env.GUARDRAILS_INCREMENTAL_CHUNK_TOKENS = '10';
    const service = jest.spyOn(globalThis, 'fetch');
    await expect(checkGuardrailStartup()).resolves.toBeUndefined();
    expect(service).not.toHaveBeenCalled();
    expect(logged()).toBe('');
  });
});
