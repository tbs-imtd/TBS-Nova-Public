import type { LearningPath } from '~/content/learning';
import type { LearningProgress } from './useLearningProgress';

export type PathProgressSummary = {
  complete: number;
  total: number;
  percentage: number;
};

export const getPathProgressSummary = (
  path: LearningPath,
  progress: LearningProgress,
): PathProgressSummary => {
  const completedModules = path.moduleIds.reduce(
    (count, id) => count + Number(progress.completedModuleIds.includes(id)),
    0,
  );
  const completedLabs = path.labIds.reduce(
    (count, id) => count + Number(progress.completedLabIds.includes(id)),
    0,
  );
  const total = path.moduleIds.length + path.labIds.length;
  const complete = completedModules + completedLabs;
  return { complete, total, percentage: total > 0 ? Math.round((complete / total) * 100) : 0 };
};

export const hasCompletedPathActivities = (
  path: LearningPath,
  progress: LearningProgress,
): boolean =>
  path.moduleIds.every((id) => progress.completedModuleIds.includes(id)) &&
  path.labIds.every((id) => progress.completedLabIds.includes(id));

export const canViewLearningPathCertificate = ({
  isCompleted,
  syncEnabled,
  serverCompletedAt,
  serverContentVersion,
  currentContentVersion,
}: {
  isCompleted: boolean;
  syncEnabled: boolean | null;
  serverCompletedAt: string | null;
  serverContentVersion: string | null;
  currentContentVersion: string;
}): boolean =>
  isCompleted &&
  syncEnabled === true &&
  serverCompletedAt != null &&
  serverContentVersion === currentContentVersion;
