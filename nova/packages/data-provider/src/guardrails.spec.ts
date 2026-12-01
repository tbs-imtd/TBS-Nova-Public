import {
  guardrailReviewSchema,
  guardrailReportEmailSchema,
  guardrailErrorDetailsSchema,
  guardrailApprovalMetadataSchema,
  guardrailPreparationProgressSchema,
} from './guardrails';

const details = {
  errorId: '00000000-0000-4000-8000-000000000001',
  ruleIds: [],
  evaluationMs: null,
};

describe('guardrail report metadata', () => {
  it.each(['empty_output', 'provider_content_filter'] as const)(
    'preserves the fixed output failure reason %s',
    (failureReason) => {
      const saved = { ...details, stage: 'output', failureReason };
      expect(guardrailErrorDetailsSchema.parse(saved)).toEqual(saved);
    },
  );

  it('preserves the server UTC occurrence timestamp when saved details are parsed', () => {
    const saved = { ...details, occurredAt: '2026-10-26T14:15:16.789Z' };
    expect(guardrailErrorDetailsSchema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('accepts older saved details without inventing an occurrence timestamp', () => {
    expect(guardrailErrorDetailsSchema.parse(details)).toEqual(details);
  });

  it('drops retired classification-marking values from saved details and keeps the reference', () => {
    const saved = {
      ...details,
      ruleIds: ['violence', 'classification_leak'],
      detectors: ['security_marking', 'safety_model'],
    };
    expect(guardrailErrorDetailsSchema.parse(saved)).toEqual({
      ...details,
      ruleIds: ['violence'],
      detectors: ['safety_model'],
    });
  });

  it('degrades saved sensitive-information refusals to generic details with the reference', () => {
    const saved = {
      ...details,
      ruleIds: ['sensitive_data'],
      detectors: [
        'person_name',
        'email_address',
        'phone_number',
        'payment_card',
        'iban',
        'canadian_sin',
      ],
      stage: 'input',
    };
    expect(guardrailErrorDetailsSchema.parse(saved)).toEqual({
      ...details,
      ruleIds: [],
      detectors: [],
      stage: 'input',
    });
  });

  it('rejects unknown detectors and exact-match diagnostics in saved details', () => {
    expect(
      guardrailErrorDetailsSchema.safeParse({ ...details, detectors: ['credit_score'] }).success,
    ).toBe(false);
    expect(
      guardrailErrorDetailsSchema.parse({
        ...details,
        matches: [{ detector: 'email_address', text: 'a@example.test', truncated: false }],
      }),
    ).toEqual(details);
  });

  it('keeps a known block class and drops anything else without losing the reference', () => {
    const base = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: ['jailbreak'],
      evaluationMs: 12,
      stage: 'input',
    };
    expect(
      guardrailErrorDetailsSchema.parse({ ...base, blockScope: 'last_exchange' }).blockScope,
    ).toBe('last_exchange');
    for (const blockScope of ['message_14', 14, null]) {
      const parsed = guardrailErrorDetailsSchema.parse({ ...base, blockScope });
      expect(parsed.blockScope).toBeUndefined();
      expect(parsed.errorId).toBe(base.errorId);
    }
  });

  it('keeps a known block origin and skill identifier and drops anything else', () => {
    const base = {
      errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
      ruleIds: ['jailbreak'],
      evaluationMs: 12,
      stage: 'input',
    };
    const skillId = '665f1c2e9b1e8a0012345678';
    expect(
      guardrailErrorDetailsSchema.parse({ ...base, blockOrigin: 'custom_skill', skillId }),
    ).toMatchObject({ blockOrigin: 'custom_skill', skillId });
    for (const blockOrigin of ['administrator', 3, null]) {
      expect(
        guardrailErrorDetailsSchema.parse({ ...base, blockOrigin }).blockOrigin,
      ).toBeUndefined();
    }
    // Only an identifier, never a name, path, body or object.
    for (const invalid of [
      'brand-guidelines',
      'skill/SKILL.md',
      `${skillId}0`,
      { $oid: skillId },
    ]) {
      const parsed = guardrailErrorDetailsSchema.parse({ ...base, skillId: invalid });
      expect(parsed.skillId).toBeUndefined();
      expect(parsed.errorId).toBe(base.errorId);
    }
    // Older saved errors without either field still parse unchanged.
    expect(guardrailErrorDetailsSchema.parse(base)).toEqual(base);
  });

  it('still rejects an unknown rule identifier', () => {
    expect(guardrailErrorDetailsSchema.safeParse({ ...details, ruleIds: ['other'] }).success).toBe(
      false,
    );
  });

  it.each([
    'invalid',
    '2026-10-26',
    '2026-10-26T10:15:16-04:00',
    '2026-10-26T14:15:16Z\r\n',
    '2026-10-26T14:15:16Z\n',
  ])('drops malformed occurrence timestamp %j without losing the error reference', (occurredAt) => {
    expect(guardrailErrorDetailsSchema.parse({ ...details, occurredAt })).toEqual({
      ...details,
      occurredAt: undefined,
    });
  });
});

describe('guardrail reporting mailbox', () => {
  it('accepts a plain mailbox with a tagged local part', () => {
    expect(guardrailReportEmailSchema.parse('support+guardrails@example.test')).toBe(
      'support+guardrails@example.test',
    );
  });

  it.each([
    '',
    'mailto:support@example.test',
    'support@example.test?bcc=other@example.test',
    'support@example.test\r\nBcc: other@example.test',
    'support@example.test\n',
    'support%0d%0a@example.test',
    'support@example.test,other@example.test',
    'Support <support@example.test>',
    'support@example.test&cc=other@example.test',
    'support@example.test#fragment',
    'javascript:alert(1)//@example.test',
    'suppört@example.test',
    `${'a'.repeat(250)}@example.test`,
  ])('rejects unsafe or invalid destination %j', (email) => {
    expect(guardrailReportEmailSchema.safeParse(email).success).toBe(false);
  });
});

describe('guardrail AI review contract', () => {
  const base = {
    errorId: '80528c92-38a0-4f82-a0fa-e8640745ad90',
    ruleIds: ['jailbreak'],
    evaluationMs: 4,
  };

  it('keeps blocking review outcomes on error details and drops anything else on replay', () => {
    for (const decision of ['upheld', 'unavailable'] as const) {
      expect(
        guardrailErrorDetailsSchema.parse({ ...base, guardrailReview: { decision } })
          .guardrailReview,
      ).toEqual({ decision });
    }
    for (const guardrailReview of [
      { decision: 'approved' },
      { decision: 'upheld', reasoning: 'model text' },
      'upheld',
    ]) {
      const parsed = guardrailErrorDetailsSchema.parse({ ...base, guardrailReview });
      expect(parsed.guardrailReview).toBeUndefined();
      expect(parsed.errorId).toBe(base.errorId);
    }
  });

  it('records only bounded approvals on message metadata', () => {
    expect(guardrailApprovalMetadataSchema.parse({ decision: 'approved', count: 2 })).toEqual({
      decision: 'approved',
      count: 2,
    });
    for (const value of [
      { decision: 'upheld' },
      { decision: 'approved', count: 0 },
      { decision: 'approved', count: 101 },
      { decision: 'approved', model: 'reviewer' },
    ]) {
      expect(guardrailApprovalMetadataSchema.safeParse(value).success).toBe(false);
    }
    expect(guardrailReviewSchema.safeParse({ decision: 'approved', score: 0.4 }).success).toBe(
      false,
    );
  });

  it('accepts the AI review preparation phase', () => {
    expect(
      guardrailPreparationProgressSchema.parse({ phase: 'ai_review', completed: 0, total: 1 }),
    ).toEqual({ phase: 'ai_review', completed: 0, total: 1 });
  });
});
