import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { GuardrailContext } from './client';
import {
  GuardrailError,
  guardrailsEnabled,
  evaluateGuardrail,
  withGuardrailContext,
  withGuardrailScreeningOff,
  guardrailsDeploymentEnabled,
  guardrailScreeningOffClassification,
} from './client';
import {
  guardrailScreeningPolicy,
  GUARDRAIL_SCREENING_ALL_ON,
  guardrailScreeningEnabledFor,
} from './screeningPolicy';
import { evaluateGuardrailValue } from './tools';

const originalEnv = { ...process.env };

const context = (classification: GuardrailContext['classification']): GuardrailContext => ({
  actor_id: 'actor',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: randomUUID(),
  classification,
  language: 'en',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: null,
});

const allow = () =>
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    }),
  );

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
});

afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

describe('guardrailScreeningEnabledFor', () => {
  it('turns screening off only for a stored literal false, per classification', () => {
    const stored = { unclassified: false, protected_b: true };
    expect(guardrailScreeningEnabledFor(stored, 'unclassified')).toBe(false);
    expect(guardrailScreeningEnabledFor(stored, 'protected_b')).toBe(true);
    expect(guardrailScreeningPolicy({ protected_b: false })).toEqual({
      unclassified: true,
      protected_b: false,
    });
  });

  it.each([
    ['a missing record', undefined],
    ['a null record', null],
    ['an array record', [false, false]],
    ['a string record', 'false'],
    ['missing classifications', {}],
    ['null values', { unclassified: null, protected_b: null }],
  ])('screens both classifications for %s', (_name, stored) => {
    expect(guardrailScreeningPolicy(stored)).toEqual(GUARDRAIL_SCREENING_ALL_ON);
  });

  it.each([
    ['the string "false"', 'false'],
    ['zero', 0],
    ['an empty string', ''],
    ['an object', { enabled: false }],
  ])('screens, and logs only fixed names, for %s', (_name, value) => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    expect(guardrailScreeningEnabledFor({ unclassified: value }, 'unclassified')).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'guardrails.screening_switch.invalid classification=unclassified resolved=enabled',
    );
    // Reset the once-per-process log state for the next case.
    guardrailScreeningEnabledFor({ unclassified: true }, 'unclassified');
  });
});

describe('per-request screening scope', () => {
  it('keeps the deployment flag but turns the request gate off inside the scope', () => {
    withGuardrailScreeningOff('protected_b', () => {
      expect(guardrailsDeploymentEnabled()).toBe(true);
      expect(guardrailsEnabled()).toBe(false);
      expect(guardrailScreeningOffClassification()).toBe('protected_b');
    });
    expect(guardrailsEnabled()).toBe(true);
    expect(guardrailScreeningOffClassification()).toBeUndefined();
  });

  it('never turns screening on in a deployment without guardrails', () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    expect(guardrailsEnabled()).toBe(false);
    withGuardrailScreeningOff('unclassified', () => {
      expect(guardrailScreeningOffClassification()).toBeUndefined();
    });
  });

  it('refuses a classification that is not a server-resolved value', () => {
    expect(() =>
      withGuardrailScreeningOff('secret' as unknown as 'unclassified', () => undefined),
    ).toThrow(GuardrailError);
  });

  it('inspects nothing for work whose classification has screening off', async () => {
    const detector = allow();
    await withGuardrailScreeningOff('unclassified', async () => {
      await evaluateGuardrail('synthetic text', 'input');
      await evaluateGuardrailValue({ result: 'synthetic tool output' }, 'tool_output');
    });
    expect(detector).not.toHaveBeenCalled();
  });

  it('still fails closed without any scope, so only an explicit decision skips screening', async () => {
    const detector = allow();
    await expect(evaluateGuardrail('synthetic text', 'input')).rejects.toBeInstanceOf(
      GuardrailError,
    );
    expect(detector).not.toHaveBeenCalled();
  });

  it('leaves an outer screened scope, and a nested screened scope screens again', async () => {
    const detector = allow();
    await withGuardrailContext(context('protected_b'), () =>
      withGuardrailScreeningOff('unclassified', async () => {
        // The outer context is not reachable from unscreened work.
        await evaluateGuardrail('outer', 'input');
        expect(detector).not.toHaveBeenCalled();
        await withGuardrailContext(context('protected_b'), async () => {
          expect(guardrailsEnabled()).toBe(true);
          await evaluateGuardrail('inner', 'input');
        });
      }),
    );
    expect(detector).toHaveBeenCalledTimes(1);
  });

  it('isolates concurrent requests with different decisions across awaits', async () => {
    const detector = allow();
    const observed: Array<[string, boolean]> = [];
    const screened = withGuardrailContext(context('protected_b'), async () => {
      await tick();
      observed.push(['protected_b', guardrailsEnabled()]);
      await evaluateGuardrail('screened request', 'input');
      await tick();
      observed.push(['protected_b', guardrailsEnabled()]);
    });
    const unscreened = withGuardrailScreeningOff('unclassified', async () => {
      await tick();
      observed.push(['unclassified', guardrailsEnabled()]);
      await evaluateGuardrail('unscreened request', 'input');
      await tick();
      observed.push(['unclassified', guardrailsEnabled()]);
    });
    await Promise.all([screened, unscreened]);
    expect(observed).toEqual(
      expect.arrayContaining([
        ['protected_b', true],
        ['unclassified', false],
      ]),
    );
    expect(observed.filter(([name, on]) => (name === 'protected_b') !== on)).toEqual([]);
    expect(detector).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(detector.mock.calls[0][1]?.body)) as { text: string };
    expect(body.text).toBe('screened request');
  });
});
