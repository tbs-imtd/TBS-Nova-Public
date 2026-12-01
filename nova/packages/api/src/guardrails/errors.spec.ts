import { guardrailErrorDetailsSchema } from 'librechat-data-provider';
import { GuardrailError, getGuardrailError } from './errors';

describe('guardrail error occurrence', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    jest.useRealTimers();
    process.env = { ...originalEnv };
  });

  it.each(['guardrail_blocked', 'guardrail_unavailable'] as const)(
    'captures server time once for %s and preserves it through wrapping and serialization',
    (code) => {
      jest.useFakeTimers().setSystemTime(new Date('2026-10-26T14:15:16.789Z'));
      const failure = new GuardrailError(code);
      jest.setSystemTime(new Date('2026-10-27T14:15:16.789Z'));
      const wrapped = new GuardrailError(failure.code, { ...failure.guardrail, stage: 'input' });
      expect(wrapped.guardrail.occurredAt).toBe('2026-10-26T14:15:16.789Z');
      expect(getGuardrailError(new Error('wrapper', { cause: wrapped }))).toBe(wrapped);
      // Saved ERROR content parts and replayed SSE errors carry `JSON.stringify(failure)`.
      const saved = JSON.parse(JSON.stringify(wrapped));
      expect(guardrailErrorDetailsSchema.parse(saved.guardrail)).toEqual(wrapped.guardrail);
    },
  );

  it('stamps locally raised failures that never reached the guardrail service', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-26T14:15:16.789Z'));
    const failure = new GuardrailError('guardrail_unavailable', {
      errorId: '00000000-0000-4000-8000-000000000002',
      ruleIds: [],
      evaluationMs: null,
      reason: 'text_limit',
    });
    expect(failure.code).toBe('guardrail_evaluation_failed');
    expect(failure.toJSON().guardrail.occurredAt).toBe('2026-10-26T14:15:16.789Z');
  });

  it('keeps an unreachable provider unavailable, since no evaluation ran or failed', () => {
    const failure = new GuardrailError('guardrail_unavailable', {
      errorId: '00000000-0000-4000-8000-000000000003',
      ruleIds: [],
      evaluationMs: null,
      reason: 'provider_unreachable',
    });
    expect(failure.code).toBe('guardrail_unavailable');
    expect(failure.message).toBe('guardrail_unavailable');
    const saved = JSON.parse(JSON.stringify(failure));
    expect(guardrailErrorDetailsSchema.parse(saved.guardrail).reason).toBe('provider_unreachable');
  });

  it('does not mutate the caller metadata when assigning an occurrence timestamp', () => {
    const details = {
      errorId: '00000000-0000-4000-8000-000000000001',
      ruleIds: [],
      evaluationMs: null,
    };
    const failure = new GuardrailError('guardrail_blocked', details);
    expect(failure.guardrail.occurredAt).toEqual(expect.any(String));
    expect(details).not.toHaveProperty('occurredAt');
  });

  it('serializes only the code and the strict public metadata a report draft reads', () => {
    const failure = new GuardrailError('guardrail_blocked');
    const serialized = JSON.stringify(failure);
    expect(Object.keys(JSON.parse(serialized))).toEqual(['code', 'guardrail']);
    expect(guardrailErrorDetailsSchema.strict().safeParse(failure.guardrail).success).toBe(true);
  });
});
