import type { TUser } from 'librechat-data-provider';

const LEARNING_PROGRESS_STORAGE_PREFIX = 'nova:learning-progress:v1';

const getUserId = (user: TUser | null | undefined) => user?.id ?? 'guest';

export const getLearningProgressStorageKey = (user: TUser | null | undefined) =>
  `${LEARNING_PROGRESS_STORAGE_PREFIX}:${encodeURIComponent(getUserId(user))}`;

export const clearLearningProgressStorage = (user: TUser | null | undefined) => {
  window.localStorage.removeItem(getLearningProgressStorageKey(user));
};
