import {
  createEditableFinOpsPolicyDraft,
  createFinOpsPolicySaveRequest,
  parseDelimitedList,
  parseOptionalCAD,
} from './finOpsPolicyDraft';

describe('FinOps policy draft helpers', () => {
  it('starts with nullable CAD envelopes and soft request-boundary enforcement', () => {
    const draft = createEditableFinOpsPolicyDraft();

    expect(draft.settings).toMatchObject({
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      organizationMonthlyBudgetCAD: null,
      tiers: {
        plus: { monthlyBudgetCAD: null },
        pro: { monthlyBudgetCAD: null },
      },
    });
  });

  it('trims summaries and keeps concurrency fields together', () => {
    const request = createFinOpsPolicySaveRequest({
      ...createEditableFinOpsPolicyDraft(),
      expectedVersion: 2,
      expectedUpdatedAt: '2026-08-09T12:00:00.000Z',
      changeSummary: '  Raise Pro envelope  ',
    });

    expect(request).toMatchObject({
      expectedVersion: 2,
      expectedUpdatedAt: '2026-08-09T12:00:00.000Z',
      changeSummary: 'Raise Pro envelope',
    });
  });

  it('parses nullable CAD values and deduplicated recipient lists', () => {
    expect(parseOptionalCAD('')).toBeNull();
    expect(parseOptionalCAD('25.50')).toBe(25.5);
    expect(parseOptionalCAD('-1')).toBeNull();
    expect(parseDelimitedList('a@example.com, b@example.com\na@example.com')).toEqual([
      'a@example.com',
      'b@example.com',
    ]);
  });
});
