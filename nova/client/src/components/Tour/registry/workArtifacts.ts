import type { Step } from 'react-joyride';

import type { GuidedTourDefinition, GuidedTourStepContext } from './types';
import { isTourTargetVisible } from '../tourSteps';

const WORK_ARTIFACT_ANCHORS = {
  actions: 'artifact-actions',
  card: 'artifact-file-card',
  composer: 'composer',
  download: 'artifact-file-download',
  outputSwitcher: 'artifact-output-switcher',
  panel: 'artifact-panel',
  views: 'artifact-view-tabs',
} as const;

type WorkArtifactView = 'code' | 'preview' | 'switchable';

export interface WorkArtifactOfferContext {
  artifactId: string;
  fileId?: string;
  interactionMode?: string;
  isCodeOnly: boolean;
  isCurrentTurn: boolean;
  isFreshAutoOpen: boolean;
  isSharedConversation?: boolean;
}

const targetFor = (anchor: string): string => `[data-tour-anchor="${anchor}"]`;

const hasUniqueTarget = (selector: string): boolean =>
  document.querySelectorAll(selector).length === 1;

const getPosition = (
  selector: string,
  placement: Step['placement'],
  forceCenter = false,
): Pick<Step, 'placement' | 'target'> => {
  if (forceCenter || !isTourTargetVisible(selector)) {
    return { target: 'body', placement: 'center' };
  }

  return { target: selector, placement };
};

const createAnchoredStep = ({
  compactHeight,
  compactKey,
  descriptionKey,
  forceCenter,
  id,
  localize,
  placement,
  selector,
  titleKey,
}: {
  compactHeight: boolean;
  compactKey: string;
  descriptionKey: string;
  forceCenter?: boolean;
  id: string;
  localize: GuidedTourStepContext['localize'];
  placement: Step['placement'];
  selector: string;
  titleKey: string;
}): Step => ({
  id,
  ...getPosition(selector, placement, forceCenter),
  title: localize(titleKey),
  content: localize(compactHeight ? compactKey : descriptionKey),
});

const getMountedArtifactView = (): WorkArtifactView => {
  const artifactSurface = document.querySelector<HTMLElement>('[data-artifact-view]');
  const view = artifactSurface?.dataset.artifactView;
  if (view === 'code' || view === 'preview') {
    return view;
  }
  return 'switchable';
};

const getViewCopyKeys = (view: WorkArtifactView) => {
  if (view === 'code') {
    return {
      compact: 'com_ui_tour_artifacts_views_code_compact',
      description: 'com_ui_tour_artifacts_views_code_description',
    };
  }
  if (view === 'preview') {
    return {
      compact: 'com_ui_tour_artifacts_views_preview_compact',
      description: 'com_ui_tour_artifacts_views_preview_description',
    };
  }
  return {
    compact: 'com_ui_tour_artifacts_views_compact',
    description: 'com_ui_tour_artifacts_views_description',
  };
};

export const shouldOfferWorkArtifactsTour = ({
  artifactId,
  fileId,
  interactionMode,
  isCodeOnly,
  isCurrentTurn,
  isFreshAutoOpen,
  isSharedConversation,
}: WorkArtifactOfferContext): boolean =>
  interactionMode === 'work' &&
  isCurrentTurn &&
  isFreshAutoOpen &&
  !isCodeOnly &&
  isSharedConversation !== true &&
  artifactId.startsWith('tool-artifact-') &&
  typeof fileId === 'string' &&
  fileId.trim() !== '';

export const createWorkArtifactsSteps = ({
  compactHeight,
  localize,
  veryShortHeight,
}: GuidedTourStepContext): Step[] => {
  const steps: Step[] = [];
  const forceCompactCenter = compactHeight || veryShortHeight;
  const cardSelector = targetFor(WORK_ARTIFACT_ANCHORS.card);
  const downloadSelector = targetFor(WORK_ARTIFACT_ANCHORS.download);
  const panelSelector = targetFor(WORK_ARTIFACT_ANCHORS.panel);
  const viewsSelector = targetFor(WORK_ARTIFACT_ANCHORS.views);
  const actionsSelector = targetFor(WORK_ARTIFACT_ANCHORS.actions);
  const outputSwitcherSelector = targetFor(WORK_ARTIFACT_ANCHORS.outputSwitcher);
  const composerSelector = targetFor(WORK_ARTIFACT_ANCHORS.composer);

  if (hasUniqueTarget(cardSelector)) {
    const fileStepSelector = hasUniqueTarget(downloadSelector) ? downloadSelector : cardSelector;
    steps.push(
      createAnchoredStep({
        compactHeight,
        compactKey: 'com_ui_tour_artifacts_file_compact',
        descriptionKey: 'com_ui_tour_artifacts_file_description',
        id: 'artifact-file',
        localize,
        placement: 'top',
        selector: fileStepSelector,
        titleKey: 'com_ui_tour_artifacts_file_title',
      }),
    );
  }

  steps.push(
    createAnchoredStep({
      compactHeight,
      compactKey: 'com_ui_tour_artifacts_panel_compact',
      descriptionKey: 'com_ui_tour_artifacts_panel_description',
      id: 'artifact-panel',
      localize,
      placement: 'left-start',
      selector: panelSelector,
      titleKey: 'com_ui_tour_artifacts_panel_title',
    }),
  );

  if (hasUniqueTarget(viewsSelector)) {
    const viewKeys = getViewCopyKeys(getMountedArtifactView());
    steps.push(
      createAnchoredStep({
        compactHeight,
        compactKey: viewKeys.compact,
        descriptionKey: viewKeys.description,
        forceCenter: forceCompactCenter,
        id: 'artifact-views',
        localize,
        placement: 'bottom',
        selector: viewsSelector,
        titleKey: 'com_ui_tour_artifacts_views_title',
      }),
    );
  }

  if (hasUniqueTarget(actionsSelector)) {
    steps.push(
      createAnchoredStep({
        compactHeight,
        compactKey: 'com_ui_tour_artifacts_actions_compact',
        descriptionKey: 'com_ui_tour_artifacts_actions_description',
        forceCenter: forceCompactCenter,
        id: 'artifact-actions',
        localize,
        placement: 'bottom-end',
        selector: actionsSelector,
        titleKey: 'com_ui_tour_artifacts_actions_title',
      }),
    );
  }

  if (hasUniqueTarget(outputSwitcherSelector)) {
    steps.push(
      createAnchoredStep({
        compactHeight,
        compactKey: 'com_ui_tour_artifacts_outputs_compact',
        descriptionKey: 'com_ui_tour_artifacts_outputs_description',
        forceCenter: forceCompactCenter,
        id: 'artifact-outputs',
        localize,
        placement: 'bottom',
        selector: outputSwitcherSelector,
        titleKey: 'com_ui_tour_artifacts_outputs_title',
      }),
    );
  }

  if (hasUniqueTarget(composerSelector)) {
    steps.push(
      createAnchoredStep({
        compactHeight,
        compactKey: 'com_ui_tour_artifacts_refine_compact',
        descriptionKey: 'com_ui_tour_artifacts_refine_description',
        forceCenter: forceCompactCenter,
        id: 'artifact-refine',
        localize,
        placement: 'top',
        selector: composerSelector,
        titleKey: 'com_ui_tour_artifacts_refine_title',
      }),
    );
  }

  return steps;
};

export const workArtifactsTour: GuidedTourDefinition = {
  id: 'work-artifacts',
  titleKey: 'com_ui_tour_artifacts_title',
  descriptionKey: 'com_ui_tour_artifacts_description',
  durationKey: 'com_ui_tour_artifacts_duration',
  group: 'build',
  launchMode: 'feature-event',
  contextualOnly: true,
  contextualReasonKey: 'com_ui_tour_library_artifact_required',
  createSteps: createWorkArtifactsSteps,
  getRequiredTargets: () => [targetFor(WORK_ARTIFACT_ANCHORS.panel)],
  matchesRoute: ({ pathname }) => /^\/c\/(?:new|[^/]+)$/.test(pathname),
};
