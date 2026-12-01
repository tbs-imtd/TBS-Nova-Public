import {
  normalizeJailbreakPolicy,
  isJailbreakPolicyLoosened,
  getJailbreakPolicyChanges,
  adminUpdateJailbreakPolicyRequestSchema,
} from './jailbreak-policy';

describe('Jailbreak policy contract', () => {
  it("reads missing, null and unknown stored values as standard, Nova's current enforcement", () => {
    const standard = { unclassified: 'standard', protected_b: 'standard' };
    expect(normalizeJailbreakPolicy(undefined)).toEqual(standard);
    expect(normalizeJailbreakPolicy(null)).toEqual(standard);
    expect(normalizeJailbreakPolicy({ unclassified: 'off', protected_b: null })).toEqual(standard);
    expect(normalizeJailbreakPolicy({ protected_b: 'strict' })).toEqual({
      unclassified: 'standard',
      protected_b: 'strict',
    });
  });

  it('accepts only complete payloads with known levels and no extra keys', () => {
    const policy = { unclassified: 'standard', protected_b: 'strict' };
    for (const expectedUpdatedAt of ['2026-11-02T14:30:00.000Z', null]) {
      expect(
        adminUpdateJailbreakPolicyRequestSchema.safeParse({ policy, expectedUpdatedAt }).success,
      ).toBe(true);
    }
    for (const payload of [
      // There is no level weaker than standard.
      { policy: { ...policy, unclassified: 'off' }, expectedUpdatedAt: null },
      { policy: { ...policy, unclassified: 'alert' }, expectedUpdatedAt: null },
      { policy: { unclassified: 'strict' }, expectedUpdatedAt: null },
      { policy: { ...policy, secret: 'strict' }, expectedUpdatedAt: null },
      { policy, expectedUpdatedAt: null, extra: true },
      { policy },
      { policy, expectedUpdatedAt: 'yesterday' },
    ]) {
      expect(adminUpdateJailbreakPolicyRequestSchema.safeParse(payload).success).toBe(false);
    }
  });

  it('lists changes and flags only strict to standard as loosening', () => {
    const changes = getJailbreakPolicyChanges(
      { unclassified: 'strict', protected_b: 'standard' },
      { unclassified: 'standard', protected_b: 'strict' },
    );
    expect(changes).toEqual([
      { classification: 'unclassified', from: 'strict', to: 'standard' },
      { classification: 'protected_b', from: 'standard', to: 'strict' },
    ]);
    expect(changes.map(isJailbreakPolicyLoosened)).toEqual([true, false]);
  });
});
