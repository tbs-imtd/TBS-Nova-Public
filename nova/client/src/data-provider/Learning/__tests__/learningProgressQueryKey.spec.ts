import { MutationKeys, QueryKeys } from 'librechat-data-provider';
import { getLearningProgressQueryKey, getLearningProgressQueryRetryDelay } from '../queries';

describe('learning progress query key', () => {
  it('isolates cached progress by authenticated user', () => {
    expect(getLearningProgressQueryKey('user-a')).toEqual([QueryKeys.learningProgress, 'user-a']);
    expect(getLearningProgressQueryKey('user-b')).toEqual([QueryKeys.learningProgress, 'user-b']);
    expect(getLearningProgressQueryKey('user-a')).not.toEqual(
      getLearningProgressQueryKey('user-b'),
    );
  });

  it('keeps initial progress retries active at a bounded cadence', () => {
    expect(getLearningProgressQueryRetryDelay(0)).toBe(1_000);
    expect(getLearningProgressQueryRetryDelay(1)).toBe(2_000);
    expect(getLearningProgressQueryRetryDelay(20)).toBe(30_000);
  });

  it('preserves the existing learning-event mutation key', () => {
    expect(MutationKeys.recordLearningEvent).toBe('recordLearningEvent');
  });
});
