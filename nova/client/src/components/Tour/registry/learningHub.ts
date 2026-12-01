import type { Step } from 'react-joyride';

import type { GuidedTourDefinition, GuidedTourStepContext } from './types';
import { scrollLearningElementIntoView } from '~/components/LearningHub/learningScroll';
import { waitForTourTarget } from '../tourSteps';

const LEARNING_HUB_ANCHORS = {
  navigation: 'learning-nav',
  personalization: 'learning-personalization',
  progress: 'learning-progress',
  quickActions: 'learning-quick-actions',
  root: 'learning-hub',
  searchSafety: 'learning-search-safety',
} as const;

export interface LearningHubOfferContext {
  isHydrated: boolean;
  isSearching: boolean;
  startupConfigReady: boolean;
  location: {
    hash: string;
    pathname: string;
    search: string;
  };
}

const targetFor = (anchor: string): string => `[data-tour-anchor="${anchor}"]`;

const hasUniqueTarget = (selector: string): boolean =>
  document.querySelectorAll(selector).length === 1;

const prepareLearningTarget = async (selector: string): Promise<void> => {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) {
    return;
  }

  scrollLearningElementIntoView(target, { behavior: 'auto', block: 'nearest' });
  await waitForTourTarget(selector);
};

const createLearningStep = ({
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
  forceCenter: boolean;
  id: string;
  localize: GuidedTourStepContext['localize'];
  placement: Step['placement'];
  selector: string;
  titleKey: string;
}): Step => {
  const copy = {
    id,
    title: localize(titleKey),
    content: localize(compactHeight ? compactKey : descriptionKey),
  };

  if (forceCenter || !hasUniqueTarget(selector)) {
    return { ...copy, target: 'body', placement: 'center' };
  }

  return {
    ...copy,
    target: selector,
    placement,
    beforeTimeout: 1750,
    before: () => prepareLearningTarget(selector),
  };
};

export const isCleanLearningHubTourRoute = ({
  hash,
  pathname,
  search,
}: LearningHubOfferContext['location']): boolean =>
  pathname === '/d/learn' && search === '' && hash === '';

export const shouldOfferLearningHubTour = ({
  isHydrated,
  isSearching,
  location,
  startupConfigReady,
}: LearningHubOfferContext): boolean =>
  isHydrated && startupConfigReady && !isSearching && isCleanLearningHubTourRoute(location);

export const createLearningHubSteps = ({
  compactHeight,
  localize,
  veryShortHeight,
}: GuidedTourStepContext): Step[] => {
  const centerLowerSteps = compactHeight || veryShortHeight;

  return [
    createLearningStep({
      compactHeight,
      compactKey: 'com_ui_tour_learning_search_compact',
      descriptionKey: 'com_ui_tour_learning_search_description',
      forceCenter: false,
      id: 'learning-search',
      localize,
      placement: 'bottom',
      selector: targetFor(LEARNING_HUB_ANCHORS.searchSafety),
      titleKey: 'com_ui_tour_learning_search_title',
    }),
    createLearningStep({
      compactHeight,
      compactKey: 'com_ui_tour_learning_navigation_compact',
      descriptionKey: 'com_ui_tour_learning_navigation_description',
      forceCenter: false,
      id: 'learning-navigation',
      localize,
      placement: 'right-start',
      selector: targetFor(LEARNING_HUB_ANCHORS.navigation),
      titleKey: 'com_ui_tour_learning_navigation_title',
    }),
    createLearningStep({
      compactHeight,
      compactKey: 'com_ui_tour_learning_progress_compact',
      descriptionKey: 'com_ui_tour_learning_progress_description',
      forceCenter: centerLowerSteps,
      id: 'learning-progress',
      localize,
      placement: 'left',
      selector: targetFor(LEARNING_HUB_ANCHORS.progress),
      titleKey: 'com_ui_tour_learning_progress_title',
    }),
    createLearningStep({
      compactHeight,
      compactKey: 'com_ui_tour_learning_personalization_compact',
      descriptionKey: 'com_ui_tour_learning_personalization_description',
      forceCenter: centerLowerSteps,
      id: 'learning-personalization',
      localize,
      placement: 'bottom',
      selector: targetFor(LEARNING_HUB_ANCHORS.personalization),
      titleKey: 'com_ui_tour_learning_personalization_title',
    }),
    createLearningStep({
      compactHeight,
      compactKey: 'com_ui_tour_learning_practice_compact',
      descriptionKey: 'com_ui_tour_learning_practice_description',
      forceCenter: centerLowerSteps,
      id: 'learning-practice',
      localize,
      placement: 'left',
      selector: targetFor(LEARNING_HUB_ANCHORS.quickActions),
      titleKey: 'com_ui_tour_learning_practice_title',
    }),
  ];
};

export const learningHubTour: GuidedTourDefinition = {
  id: 'learning-hub',
  titleKey: 'com_ui_tour_learning_title',
  descriptionKey: 'com_ui_tour_learning_description',
  durationKey: 'com_ui_tour_learning_duration',
  group: 'learn',
  launchMode: 'route-entry',
  entryPath: '/d/learn',
  createSteps: createLearningHubSteps,
  getRequiredTargets: () => [
    targetFor(LEARNING_HUB_ANCHORS.searchSafety),
    targetFor(LEARNING_HUB_ANCHORS.navigation),
  ],
  matchesRoute: isCleanLearningHubTourRoute,
};
