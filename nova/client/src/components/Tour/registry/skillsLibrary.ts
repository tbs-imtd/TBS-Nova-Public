import type { Step } from 'react-joyride';

import type { GuidedTourDefinition, GuidedTourStepContext, GuidedTourViewport } from './types';

export const SKILLS_LIBRARY_TOUR_ID = 'skills-library' as const;

export const SKILLS_LIBRARY_ANCHORS = {
  catalog: 'skills-catalog',
  sections: 'skills-sections',
  detail: 'skills-detail',
  viewToggle: 'skills-view-toggle',
  activation: 'skills-activation',
  files: 'skills-files',
  create: 'skills-create',
  share: 'skills-share',
  edit: 'skills-edit',
} as const;

interface SkillsLibraryOfferContext {
  canCreate: boolean;
  hasAccessibleSkill: boolean;
  hasSelectedSkill: boolean;
  hasUseAccess: boolean;
  listReady: boolean;
  skillsEnabled: boolean;
}

let deliberateEntryPending = false;
const deliberateEntryListeners = new Set<() => void>();

/** Records the user-originated Skills navigation action before the panel mounts. */
export const markSkillsLibraryEntryIntent = (): void => {
  if (deliberateEntryListeners.size > 0) {
    deliberateEntryPending = false;
    deliberateEntryListeners.forEach((listener) => listener());
    return;
  }

  deliberateEntryPending = true;
};

/** Consumes one user-originated Skills navigation action. */
export const consumeSkillsLibraryEntryIntent = (): boolean => {
  const pending = deliberateEntryPending;
  deliberateEntryPending = false;
  return pending;
};

/** Observes deliberate navigation while an already-active Skills panel remains mounted. */
export const subscribeSkillsLibraryEntryIntent = (listener: () => void): (() => void) => {
  deliberateEntryListeners.add(listener);
  return () => deliberateEntryListeners.delete(listener);
};

export const canOfferSkillsLibraryTour = ({
  canCreate,
  hasAccessibleSkill,
  hasSelectedSkill,
  hasUseAccess,
  listReady,
  skillsEnabled,
}: SkillsLibraryOfferContext): boolean => {
  if (!hasUseAccess || !skillsEnabled || !listReady) {
    return false;
  }

  if (!hasAccessibleSkill) {
    return canCreate;
  }

  return hasSelectedSkill;
};

const targetFor = (anchor: string): string => `[data-tour-anchor="${anchor}"]`;

const hasTarget = (anchor: string): boolean =>
  typeof document !== 'undefined' && document.querySelector(targetFor(anchor)) != null;

const copyFor = (
  localize: GuidedTourStepContext['localize'],
  id: string,
  compactHeight: boolean,
): Pick<Step, 'content' | 'title'> => ({
  title: localize(`com_ui_tour_skills_${id}_title`),
  content: localize(
    compactHeight ? `com_ui_tour_skills_${id}_compact` : `com_ui_tour_skills_${id}_description`,
  ),
});

const anchoredStep = (
  context: GuidedTourStepContext,
  id: string,
  anchor: string,
  placement: Step['placement'],
): Step => ({
  id,
  target: context.veryShortHeight ? 'body' : targetFor(anchor),
  placement: context.veryShortHeight ? 'center' : placement,
  ...copyFor(context.localize, id, context.compactHeight),
});

const optionalStep = (
  context: GuidedTourStepContext,
  id: string,
  anchor: string,
  placement: Step['placement'],
): Step | null => (hasTarget(anchor) ? anchoredStep(context, id, anchor, placement) : null);

export const createSkillsLibrarySteps = (context: GuidedTourStepContext): Step[] => {
  const steps: Array<Step | null> = [
    anchoredStep(context, 'catalog', SKILLS_LIBRARY_ANCHORS.catalog, 'right'),
    anchoredStep(context, 'sections', SKILLS_LIBRARY_ANCHORS.sections, 'right'),
    optionalStep(context, 'detail', SKILLS_LIBRARY_ANCHORS.detail, 'left'),
    optionalStep(context, 'view', SKILLS_LIBRARY_ANCHORS.viewToggle, 'bottom'),
    optionalStep(context, 'activation', SKILLS_LIBRARY_ANCHORS.activation, 'bottom'),
    optionalStep(context, 'files', SKILLS_LIBRARY_ANCHORS.files, 'right'),
    optionalStep(context, 'create', SKILLS_LIBRARY_ANCHORS.create, 'right'),
    optionalStep(context, 'share', SKILLS_LIBRARY_ANCHORS.share, 'bottom'),
    optionalStep(context, 'edit', SKILLS_LIBRARY_ANCHORS.edit, 'bottom'),
    {
      id: 'composer',
      target: 'body',
      placement: 'center',
      ...copyFor(context.localize, 'composer', context.compactHeight),
    },
  ];

  return steps.filter((step): step is Step => step != null);
};

export const getRequiredSkillsLibraryTargets = (_viewport: GuidedTourViewport): string[] => [
  targetFor(SKILLS_LIBRARY_ANCHORS.catalog),
  targetFor(SKILLS_LIBRARY_ANCHORS.sections),
];

export const skillsLibraryTour: GuidedTourDefinition = {
  id: SKILLS_LIBRARY_TOUR_ID,
  titleKey: 'com_ui_tour_skills_library_title',
  descriptionKey: 'com_ui_tour_skills_library_description',
  durationKey: 'com_ui_tour_duration_2_minutes',
  group: 'build',
  launchMode: 'route-entry',
  entryPath: '/skills',
  entryPanel: 'skills',
  createSteps: createSkillsLibrarySteps,
  getRequiredTargets: getRequiredSkillsLibraryTargets,
  matchesRoute: ({ pathname }) =>
    pathname === '/skills' || (/^\/skills\/[^/]+$/.test(pathname) && !pathname.endsWith('/new')),
  targetReadiness: 'rendered',
};
