import type { TUser } from 'librechat-data-provider';
import {
  clearLearningProgressStorage,
  getLearningProgressStorageKey,
} from '../learningProgressStorage';

describe('learning progress storage', () => {
  beforeEach(() => window.localStorage.clear());

  it('clears only the deleted user progress from a shared browser', () => {
    const deletedUser = { id: 'deleted@example.com' } as TUser;
    const otherUser = { id: 'other@example.com' } as TUser;
    const deletedKey = getLearningProgressStorageKey(deletedUser);
    const otherKey = getLearningProgressStorageKey(otherUser);
    window.localStorage.setItem(deletedKey, '{"version":1}');
    window.localStorage.setItem(otherKey, '{"version":1}');

    clearLearningProgressStorage(deletedUser);

    expect(window.localStorage.getItem(deletedKey)).toBeNull();
    expect(window.localStorage.getItem(otherKey)).toBe('{"version":1}');
  });
});
