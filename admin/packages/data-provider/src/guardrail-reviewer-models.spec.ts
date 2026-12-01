import {
  normalizeGuardrailReviewerModels,
  getGuardrailReviewerModelChanges,
  novaGuardrailReviewerOptionsResponseSchema,
  adminUpdateGuardrailReviewerModelsRequestSchema,
} from './guardrail-reviewer-models';

describe('Guardrail reviewer models contract', () => {
  it('reads missing, null and damaged stored values as no reviewer', () => {
    const none = { unclassified: null, protected_b: null };
    expect(normalizeGuardrailReviewerModels(undefined)).toEqual(none);
    expect(normalizeGuardrailReviewerModels(null)).toEqual(none);
    expect(normalizeGuardrailReviewerModels({ unclassified: '', protected_b: 42 })).toEqual(none);
    expect(normalizeGuardrailReviewerModels({ unclassified: 'x'.repeat(201) })).toEqual(none);
    expect(normalizeGuardrailReviewerModels({ protected_b: 'azureOpenAI:gpt-5.1' })).toEqual({
      unclassified: null,
      protected_b: 'azureOpenAI:gpt-5.1',
    });
  });

  it('accepts only complete payloads with string or null choices and no extra keys', () => {
    const models = { unclassified: 'azureOpenAI:gpt-5.1', protected_b: null };
    for (const expectedUpdatedAt of ['2026-11-02T14:30:00.000Z', null]) {
      expect(
        adminUpdateGuardrailReviewerModelsRequestSchema.safeParse({ models, expectedUpdatedAt })
          .success,
      ).toBe(true);
    }
    for (const payload of [
      { models },
      { models: { unclassified: null }, expectedUpdatedAt: null },
      { models: { ...models, protected_b: '' }, expectedUpdatedAt: null },
      { models: { ...models, protected_b: 7 }, expectedUpdatedAt: null },
      { models: { ...models, protected_b: undefined }, expectedUpdatedAt: null },
      { models: { ...models, protectedB: null }, expectedUpdatedAt: null },
      { models, expectedUpdatedAt: 'yesterday' },
      { models, expectedUpdatedAt: null, updatedBy: 'attacker' },
    ]) {
      expect(adminUpdateGuardrailReviewerModelsRequestSchema.safeParse(payload).success).toBe(
        false,
      );
    }
  });

  it('lists only classifications whose reviewer changed', () => {
    expect(
      getGuardrailReviewerModelChanges(
        { unclassified: 'a', protected_b: null },
        { unclassified: 'a', protected_b: 'b' },
      ),
    ).toEqual([{ classification: 'protected_b', from: null, to: 'b' }]);
  });

  it('accepts Nova reviewer options only with unambiguous ids for both classifications', () => {
    const option = { id: 'zeta', label: 'Zeta', labelFr: 'Zêta' };
    expect(
      novaGuardrailReviewerOptionsResponseSchema.safeParse({
        options: { unclassified: [option], protected_b: [] },
      }).success,
    ).toBe(true);
    for (const options of [
      { unclassified: [option, { ...option, label: 'Other' }], protected_b: [] },
      { unclassified: [option] },
      { unclassified: [], protected_b: [], other: [] },
      { unclassified: [{ id: '', label: 'Empty' }], protected_b: [] },
      { unclassified: [{ id: 'x' }], protected_b: [] },
    ]) {
      expect(novaGuardrailReviewerOptionsResponseSchema.safeParse({ options }).success).toBe(false);
    }
  });
});
