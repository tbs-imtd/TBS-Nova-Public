import type { TMessage } from 'librechat-data-provider';
import {
  parseGuardrailReview,
  guardrailApprovalCount,
  keepGuardrailApprovals,
  mergeGuardrailApproval,
} from '../guardrailReview';

const request = { messageId: 'u', metadata: { classification: 'unclassified' } } as TMessage;

describe('guardrail review helpers', () => {
  it('accepts only the closed review vocabulary with a cumulative approval count', () => {
    expect(parseGuardrailReview({ decision: 'approved' })).toEqual({ decision: 'approved' });
    expect(parseGuardrailReview({ decision: 'approved', count: 3 })).toEqual({
      decision: 'approved',
      count: 3,
    });
    expect(parseGuardrailReview({ decision: 'upheld' })).toEqual({ decision: 'upheld' });
    for (const data of [
      null,
      'approved',
      { decision: 'cleared' },
      { decision: 'approved', reasoning: 'model text' },
      { decision: 'approved', count: 0 },
      { decision: 'upheld', count: 2 },
    ]) {
      expect(parseGuardrailReview(data)).toBeUndefined();
    }
  });

  it('merges cumulative counts idempotently without touching other metadata', () => {
    expect(guardrailApprovalCount(request)).toBe(0);
    const once = mergeGuardrailApproval(request, 1);
    expect(once.metadata).toEqual({
      classification: 'unclassified',
      guardrailReview: { decision: 'approved', count: 1 },
    });
    expect(request.metadata).toEqual({ classification: 'unclassified' });
    // Replayed or older events return the same message unchanged.
    expect(mergeGuardrailApproval(once, 1)).toBe(once);
    const twice = mergeGuardrailApproval(once, 2);
    expect(guardrailApprovalCount(twice)).toBe(2);
    expect(mergeGuardrailApproval(twice, 1)).toBe(twice);
    expect(guardrailApprovalCount(mergeGuardrailApproval(request, 500))).toBe(100);
    // A stored approval without a count is one approval.
    expect(
      guardrailApprovalCount({ metadata: { guardrailReview: { decision: 'approved' } } }),
    ).toBe(1);
  });

  it('keeps live approvals the server copy lacks, and otherwise trusts the server', () => {
    const live = mergeGuardrailApproval(request, 2);
    expect(guardrailApprovalCount(keepGuardrailApprovals(request, live))).toBe(2);
    const server = mergeGuardrailApproval(request, 3);
    expect(keepGuardrailApprovals(server, live)).toBe(server);
    expect(keepGuardrailApprovals(request, undefined)).toBe(request);
  });
});
