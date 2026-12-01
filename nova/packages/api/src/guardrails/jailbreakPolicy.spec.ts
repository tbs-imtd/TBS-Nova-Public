import { logger } from '@librechat/data-schemas';
import type { GuardrailContext } from './client';
import {
  evaluateGuardrail,
  withGuardrailContext,
  guardrailWireContext,
  guardrailContextSchema,
} from './client';
import { invalidateGuardrailCapabilities } from './incremental/service';
import { guardrailJailbreakPolicy } from './jailbreakPolicy';
import { scopeKey } from './incremental/ledger';
import { GuardrailError } from './errors';

const originalEnv = { ...process.env };

const context: GuardrailContext = {
  actor_id: 'actor',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: 'correlation',
  classification: 'unclassified',
  language: 'en',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: null,
};
const strict: GuardrailContext = { ...context, jailbreak_policy: 'strict' };

const capabilities = (extra: Record<string, unknown>) => ({
  fingerprint: '0123456789abcdef0123456789abcdef',
  policy_version: 'test',
  safety_provider: 'azure',
  profiles: Object.fromEntries(
    ['unclassified', 'protected_b'].map((classification) => [
      classification,
      {
        model: 'azure-content-safety',
        safety_provider: 'azure',
        model_version: '2024-09-01',
        reasoning_effort: null,
      },
    ]),
  ),
  max_text_characters: 64000,
  max_input_tokens: null,
  incremental: true,
  attestation_ttl_seconds: 3600,
  max_review_segments: 64,
  ...extra,
});

const allow = () =>
  Response.json({
    decision: 'allow',
    findings: [],
    model: 'qwen3guard_gen_0_6b',
    policy_version: 'test',
    incident_id: null,
    message_key: null,
  });

/** A guardrail service whose capabilities are `caps` (a Response factory or an error). */
function service(caps: () => Response) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = new URL(String(input)).pathname;
    return path === '/v1/capabilities' ? caps() : allow();
  });
}

const paths = (detector: jest.SpyInstance) =>
  detector.mock.calls.map(([input]) => new URL(String(input)).pathname);
const sentContext = (detector: jest.SpyInstance) => {
  const call = detector.mock.calls.find(
    ([input]) => new URL(String(input)).pathname === '/v1/evaluate',
  );
  return JSON.parse(String(call?.[1]?.body)).context;
};

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
  invalidateGuardrailCapabilities();
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe('Admin Center jailbreak policy lookup', () => {
  test('resolves unsaved and invalid values to standard and logs only fixed names', () => {
    const warn = jest.spyOn(logger, 'warn').mockReturnValue(logger);
    expect(guardrailJailbreakPolicy(undefined, 'unclassified')).toBe('standard');
    expect(guardrailJailbreakPolicy({ protected_b: 'strict' }, 'unclassified')).toBe('standard');
    expect(guardrailJailbreakPolicy({ protected_b: 'strict' }, 'protected_b')).toBe('strict');
    // A value that would disable or weaken enforcement still enforces standard.
    for (const value of ['off', 'alert', 'secret-marker', 0]) {
      expect(guardrailJailbreakPolicy({ unclassified: value }, 'unclassified')).toBe('standard');
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'guardrails.jailbreak_policy.invalid classification=unclassified resolved=standard',
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-marker');
  });

  test('absent means standard; the context accepts only standard and strict', () => {
    expect(guardrailContextSchema.safeParse(context).success).toBe(true);
    for (const jailbreak_policy of ['standard', 'strict']) {
      expect(guardrailContextSchema.safeParse({ ...context, jailbreak_policy }).success).toBe(true);
    }
    for (const jailbreak_policy of ['off', 'alert', null, 1]) {
      expect(guardrailContextSchema.safeParse({ ...context, jailbreak_policy }).success).toBe(
        false,
      );
    }
  });

  test('sends the policy only when strict', () => {
    expect(guardrailWireContext(context)).not.toHaveProperty('jailbreak_policy');
    expect(guardrailWireContext({ ...context, jailbreak_policy: 'standard' })).not.toHaveProperty(
      'jailbreak_policy',
    );
    expect(guardrailWireContext(strict)).toMatchObject({ jailbreak_policy: 'strict' });
  });

  test('binds strict into the incremental ledger scope without moving standard records', () => {
    const secret = 'test-ledger-secret-'.repeat(2);
    const standard = scopeKey(secret, context);
    expect(scopeKey(secret, { ...context, jailbreak_policy: 'standard' })).toBe(standard);
    expect(scopeKey(secret, strict)).not.toBe(standard);
  });
});

describe('strict against the deployed service', () => {
  test('standard never needs the capability and sends no policy', async () => {
    const detector = service(() => Response.json({}, { status: 500 }));
    await withGuardrailContext(context, () => evaluateGuardrail('Synthetic text', 'input'));
    expect(paths(detector)).toEqual(['/v1/evaluate']);
    expect(sentContext(detector)).not.toHaveProperty('jailbreak_policy');
  });

  test('a service that advertises the policy receives strict', async () => {
    const detector = service(() => Response.json(capabilities({ jailbreak_policy: true })));
    await withGuardrailContext(strict, () => evaluateGuardrail('Synthetic text', 'tool_output'));
    expect(paths(detector)).toEqual(['/v1/capabilities', '/v1/evaluate']);
    expect(sentContext(detector)).toMatchObject({ jailbreak_policy: 'strict' });
  });

  test.each([
    ['an older service without the capability', () => Response.json(capabilities({}))],
    ['a service that disables it', () => Response.json(capabilities({ jailbreak_policy: false }))],
    ['an unreachable capabilities endpoint', () => Response.json({}, { status: 503 })],
  ])('%s fails closed before anything is screened as standard', async (_name, caps) => {
    const error = jest.spyOn(logger, 'error').mockReturnValue(logger);
    const detector = service(caps);
    await expect(
      withGuardrailContext(strict, () => evaluateGuardrail('Synthetic text', 'tool_output')),
    ).rejects.toBeInstanceOf(GuardrailError);
    expect(paths(detector)).not.toContain('/v1/evaluate');
    expect(error).toHaveBeenCalledWith(
      'guardrails.jailbreak_policy.rejected reason=service_unsupported policy=strict',
    );
  });
});
