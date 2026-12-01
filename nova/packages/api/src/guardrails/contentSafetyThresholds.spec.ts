import { logger } from '@librechat/data-schemas';
import {
  guardrailContentSafetyThresholds,
  guardrailContentSafetyThresholdsSchema,
} from './contentSafetyThresholds';
import { guardrailContextSchema, guardrailWireContext } from './client';

const context = {
  actor_id: 'synthetic-actor',
  tenant_id: 'synthetic-tenant',
  conversation_id: 'synthetic-conversation',
  correlation_id: 'synthetic-correlation',
  classification: 'unclassified' as const,
};

describe('Admin Center Content Safety thresholds', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('sends exactly the saved levels of the requested classification', () => {
    const stored = {
      unclassified: { hate: 'high', sexual: 'medium', violence: 'low', selfHarm: 'high' },
      protected_b: { hate: 'low', selfHarm: 'low' },
    };
    expect(guardrailContentSafetyThresholds(stored, 'unclassified')).toEqual({
      hate: 'high',
      sexual: 'medium',
      violence: 'low',
      self_harm: 'high',
    });
    // Unsaved categories are omitted, never filled: the service's fixed default (medium) applies.
    expect(guardrailContentSafetyThresholds(stored, 'protected_b')).toEqual({
      hate: 'low',
      self_harm: 'low',
    });
  });

  test('sends odd minimum scores as their decimal strings beside the legacy names', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const stored = { unclassified: { hate: '1', sexual: '3', violence: '5', selfHarm: '7' } };
    expect(guardrailContentSafetyThresholds(stored, 'unclassified')).toEqual({
      hate: '1',
      sexual: '3',
      violence: '5',
      self_harm: '7',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  test.each([
    ['no setting', undefined],
    ['a null setting', null],
    ['an empty setting', {}],
    ['no entry for the classification', { protected_b: { hate: 'low' } }],
    ['cleared categories', { unclassified: { hate: null, sexual: undefined } }],
    ['an array', [{ hate: 'low' }]],
    ['a string', 'low'],
  ])(
    'sends nothing for %s, silently, so the default (medium) applies to every category',
    (_name, stored) => {
      const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
      expect(guardrailContentSafetyThresholds(stored, 'unclassified')).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    },
  );

  test('omits each invalid level alone and logs fixed names only', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const stored = {
      protected_b: { hate: 'off', sexual: 'LOW', violence: 4, selfHarm: 'low' },
      unclassified: { hate: 'none private-value', sexual: '2', violence: '8', selfHarm: 3 },
    };
    expect(guardrailContentSafetyThresholds(stored, 'protected_b')).toEqual({ self_harm: 'low' });
    expect(warn).toHaveBeenCalledWith(
      'guardrails.content_safety_thresholds.invalid classification=protected_b categories=hate,sexual,violence resolved=service_default',
    );
    // Nothing valid left: the field is omitted rather than weakened.
    expect(guardrailContentSafetyThresholds(stored, 'unclassified')).toBeNull();
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toMatch(/off|LOW|private-value|"4"/);
    // Reset for the other tests: a valid or absent read clears the logged state.
    guardrailContentSafetyThresholds({}, 'protected_b');
    guardrailContentSafetyThresholds({}, 'unclassified');
  });

  test('logs an invalid level once per process until it is corrected, then again', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const invalid = { unclassified: { violence: 'off' } };
    for (let request = 0; request < 5; request++) {
      expect(guardrailContentSafetyThresholds(invalid, 'unclassified')).toBeNull();
    }
    expect(warn).toHaveBeenCalledTimes(1);
    // The other classification's same category is its own finding.
    guardrailContentSafetyThresholds({ protected_b: { violence: 'off' } }, 'protected_b');
    expect(warn).toHaveBeenCalledTimes(2);
    // Corrected, then broken again: logged again.
    guardrailContentSafetyThresholds({ unclassified: { violence: 'low' } }, 'unclassified');
    guardrailContentSafetyThresholds(invalid, 'unclassified');
    expect(warn).toHaveBeenCalledTimes(3);
    guardrailContentSafetyThresholds({}, 'protected_b');
    guardrailContentSafetyThresholds({}, 'unclassified');
  });

  test('the request schema accepts any subset of the four keys with one of seven levels', () => {
    for (const valid of [
      {},
      { hate: 'low' },
      { hate: 'low', sexual: 'medium', violence: 'high', self_harm: 'low' },
      { hate: '1', sexual: '3', violence: '5', self_harm: '7' },
    ]) {
      expect(guardrailContentSafetyThresholdsSchema.safeParse(valid).success).toBe(true);
    }
    for (const invalid of [
      { hate: 'off' },
      { hate: null },
      { extra: 'low' },
      { selfHarm: 'low' },
      { violence: 4 },
      { violence: 3 },
      { violence: '0' },
      { violence: '2' },
      { violence: '8' },
      { violence: ' 3' },
    ]) {
      expect(guardrailContentSafetyThresholdsSchema.safeParse(invalid).success).toBe(false);
    }
  });

  test('a scope must resolve the thresholds; with none saved the wire omits the field', () => {
    // A forgotten lookup (no key) is refused; `null` is the lookup's "nothing saved".
    expect(guardrailContextSchema.safeParse(context).success).toBe(false);
    const none = guardrailContextSchema.parse({ ...context, content_safety_thresholds: null });
    expect(guardrailWireContext(none)).not.toHaveProperty('content_safety_thresholds');
    const some = guardrailContextSchema.parse({
      ...context,
      content_safety_thresholds: { violence: 'low' },
    });
    expect(guardrailWireContext(some).content_safety_thresholds).toEqual({ violence: 'low' });
  });
});
