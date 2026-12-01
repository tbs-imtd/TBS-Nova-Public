import { QueryClient } from '@tanstack/react-query';
import { QueryKeys } from 'librechat-data-provider';
import { invalidatePublishedModelPolicyQueries } from '../mutations';

describe('invalidatePublishedModelPolicyQueries', () => {
  it('invalidates policy state, history, startup configuration, and reviewer eligibility', () => {
    const queryClient = new QueryClient();
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');

    invalidatePublishedModelPolicyQueries(queryClient);

    expect(invalidateQueries).toHaveBeenCalledTimes(4);
    expect(invalidateQueries).toHaveBeenNthCalledWith(1, [QueryKeys.adminModelPolicyState]);
    expect(invalidateQueries).toHaveBeenNthCalledWith(2, [QueryKeys.adminModelPolicyHistory]);
    expect(invalidateQueries).toHaveBeenNthCalledWith(3, [QueryKeys.startupConfig]);
    // Publish and rollback change which models Nova accepts as guardrail reviewers.
    expect(invalidateQueries).toHaveBeenNthCalledWith(4, [QueryKeys.adminGuardrailReviewerModels]);
  });
});
