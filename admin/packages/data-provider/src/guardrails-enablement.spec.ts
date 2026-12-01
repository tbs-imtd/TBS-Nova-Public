import {
  getGuardrailsEnablementChanges,
  isGuardrailsEnablementDisabled,
  normalizeGuardrailsEnabledByClassification,
  adminUpdateGuardrailsEnablementRequestSchema,
} from './guardrails-enablement';

describe('Guardrail screening enablement contract', () => {
  it('reads missing, null and non-boolean stored values as on, failing closed', () => {
    const on = { unclassified: true, protected_b: true };
    expect(normalizeGuardrailsEnabledByClassification(undefined)).toEqual(on);
    expect(normalizeGuardrailsEnabledByClassification(null)).toEqual(on);
    expect(
      normalizeGuardrailsEnabledByClassification({ unclassified: 'false', protected_b: 0 }),
    ).toEqual(on);
    expect(normalizeGuardrailsEnabledByClassification({ unclassified: null })).toEqual(on);
    expect(normalizeGuardrailsEnabledByClassification({ protected_b: false })).toEqual({
      unclassified: true,
      protected_b: false,
    });
  });

  it('accepts only complete payloads with strict booleans and no extra keys', () => {
    const enabled = { unclassified: false, protected_b: true };
    for (const expectedUpdatedAt of ['2026-11-02T14:30:00.000Z', null]) {
      expect(
        adminUpdateGuardrailsEnablementRequestSchema.safeParse({ enabled, expectedUpdatedAt })
          .success,
      ).toBe(true);
    }
    for (const payload of [
      { enabled: { ...enabled, unclassified: 'false' }, expectedUpdatedAt: null },
      { enabled: { ...enabled, unclassified: 0 }, expectedUpdatedAt: null },
      { enabled: { ...enabled, protected_b: null }, expectedUpdatedAt: null },
      { enabled: { unclassified: false }, expectedUpdatedAt: null },
      { enabled: { ...enabled, protected_c: false }, expectedUpdatedAt: null },
      { enabled, expectedUpdatedAt: null, extra: true },
      { enabled },
      { enabled, expectedUpdatedAt: 'yesterday' },
    ]) {
      expect(adminUpdateGuardrailsEnablementRequestSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('lists each classification independently and flags only turning screening off', () => {
    const changes = getGuardrailsEnablementChanges(
      { unclassified: true, protected_b: false },
      { unclassified: false, protected_b: true },
    );
    expect(changes).toEqual([
      { classification: 'unclassified', from: true, to: false },
      { classification: 'protected_b', from: false, to: true },
    ]);
    expect(changes.map(isGuardrailsEnablementDisabled)).toEqual([true, false]);
  });
});
