import type { LearningPath, LearningRole } from '~/content/learning';
import type { LearningProgress } from './useLearningProgress';

export const rankLearningPaths = (
  paths: LearningPath[],
  preferences: LearningProgress['preferences'],
): LearningPath[] => {
  if (!preferences) {
    return paths;
  }

  const getScore = (path: LearningPath) => {
    let score = 0;
    if (path.id === preferences.goalPathId) {
      score += 100;
    }
    if (preferences.role && path.roles.includes(preferences.role)) {
      score += 20;
    }
    if (preferences.confidence && path.audiences.includes(preferences.confidence)) {
      score += 10;
    }
    if (path.recommended) {
      score += 5;
    }
    return score;
  };

  return paths
    .map((path, index) => ({ path, index, score: getScore(path) }))
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ path }) => path);
};

export const learningRoleValues: LearningRole[] = [
  'all-employees',
  'analyst',
  'manager-executive',
  'communications',
  'finance-procurement',
  'human-resources',
  'program-delivery',
  'digital-it',
  'champion',
  'administrator',
];
