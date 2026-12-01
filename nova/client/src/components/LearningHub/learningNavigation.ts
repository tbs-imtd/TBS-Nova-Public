import type { LearningCapability, LearningLab, LearningModule } from '~/content/learning';

export type LearningHubSection =
  | 'home'
  | 'paths'
  | 'practice'
  | 'capabilities'
  | 'support'
  | 'updates'
  | 'insights';

const sectionValues = new Set<LearningHubSection>([
  'home',
  'paths',
  'practice',
  'capabilities',
  'support',
  'updates',
  'insights',
]);

export const getLearningSection = (requestedSection: string | null): LearningHubSection => {
  if (requestedSection && sectionValues.has(requestedSection as LearningHubSection)) {
    return requestedSection as LearningHubSection;
  }

  return 'home';
};

export const getLearningSectionVisitKind = (
  section: LearningHubSection,
): 'home' | 'explore' | 'support' | 'updates' => {
  if (section === 'home' || section === 'support' || section === 'updates') {
    return section;
  }
  return 'explore';
};

export const getLearningSectionHref = (section: LearningHubSection) => {
  if (section === 'home') {
    return '/d/learn';
  }
  return `/d/learn?section=${encodeURIComponent(section)}`;
};

export const getModuleHref = (moduleId: string, pathId?: string) => {
  const params = new URLSearchParams({ section: 'paths', module: moduleId });
  if (pathId) {
    params.set('path', pathId);
  }
  return `/d/learn?${params.toString()}`;
};

export const getPathHref = (pathId: string) =>
  `/d/learn?section=paths&path=${encodeURIComponent(pathId)}`;

export const getLabHref = (labId: string, pathId?: string) => {
  if (pathId) {
    const params = new URLSearchParams({ section: 'paths', lab: labId, path: pathId });
    return `/d/learn?${params.toString()}`;
  }
  return `/d/learn?section=practice&lab=${encodeURIComponent(labId)}`;
};

export const getCapabilityHref = (capability: LearningCapability) =>
  `/d/learn?section=capabilities&capability=${encodeURIComponent(capability)}`;

export const getFAQHref = (categoryId: string, itemId?: string) => {
  const params = new URLSearchParams({ section: 'support', category: categoryId });
  if (itemId) {
    params.set('item', itemId);
  }
  return `/d/learn?${params.toString()}`;
};

export type LearningPathActivityRef = { kind: 'module' | 'lab'; id: string };

/** A path's canonical activity order: its modules in sequence, then its labs. */
export const getPathActivitySequence = (path: {
  moduleIds: readonly string[];
  labIds: readonly string[];
}): LearningPathActivityRef[] => [
  ...path.moduleIds.map((id) => ({ kind: 'module' as const, id })),
  ...path.labIds.map((id) => ({ kind: 'lab' as const, id })),
];

export const getAdjacentPathActivities = (
  path: { moduleIds: readonly string[]; labIds: readonly string[] },
  current: LearningPathActivityRef,
): { previous: LearningPathActivityRef | null; next: LearningPathActivityRef | null } => {
  const sequence = getPathActivitySequence(path);
  const index = sequence.findIndex(
    (activity) => activity.kind === current.kind && activity.id === current.id,
  );
  if (index === -1) {
    return { previous: null, next: null };
  }
  return { previous: sequence[index - 1] ?? null, next: sequence[index + 1] ?? null };
};

export type LearningPathNavActivity = { kind: 'module' | 'lab'; title: string; href: string };

export type LearningPathNavContext = {
  pathTitle: string;
  pathHref: string;
  previous: LearningPathNavActivity | null;
  next: LearningPathNavActivity | null;
  /** Every activity in the path is done, so the end of the path is a finish, not a gap. */
  pathComplete: boolean;
};

export type LearningRouteSelectionPlan =
  | {
      key: string;
      kind: 'module';
      id: string;
      visit: { kind: 'module'; id: string };
      event: {
        eventName: 'module_opened';
        moduleId: string;
        audience: LearningModule['audiences'][number];
      };
    }
  | {
      key: string;
      kind: 'lab';
      id: string;
      visit: { kind: 'lab'; id: string };
      shouldStartLab: boolean;
    };

export const getLearningRouteSelectionPlan = ({
  isHydrated,
  selectedModule,
  selectedLab,
  handledSelectionKey,
  hasStartedLab,
}: {
  isHydrated: boolean;
  selectedModule: LearningModule | null;
  selectedLab: LearningLab | null;
  handledSelectionKey: string | null;
  hasStartedLab: boolean;
}): LearningRouteSelectionPlan | null => {
  if (!isHydrated) {
    return null;
  }

  if (selectedModule) {
    const key = `module:${selectedModule.id}`;
    if (handledSelectionKey === key) {
      return null;
    }
    return {
      key,
      kind: 'module',
      id: selectedModule.id,
      visit: { kind: 'module', id: selectedModule.id },
      event: {
        eventName: 'module_opened',
        moduleId: selectedModule.id,
        audience: selectedModule.audiences[0],
      },
    };
  }

  if (!selectedLab) {
    return null;
  }

  const key = `lab:${selectedLab.id}`;
  if (handledSelectionKey === key) {
    return null;
  }
  return {
    key,
    kind: 'lab',
    id: selectedLab.id,
    visit: { kind: 'lab', id: selectedLab.id },
    shouldStartLab: !hasStartedLab,
  };
};
