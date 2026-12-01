import type { Step } from 'react-joyride';

export const TOUR_ANCHORS = {
  mode: 'mode-controls',
  navigation: 'navigation',
  composer: 'composer',
  workspace: 'workspace',
  help: 'help',
} as const;

export type TourStepId = keyof typeof TOUR_ANCHORS;

type Localize = (key: string) => string;
type StepCopyKeys = {
  compact: string;
  description: string;
  title: string;
};

interface TourStepCallbacks {
  onComposerMenuOpenChange: (open: boolean) => void;
}

const COMPOSER_MENU_SELECTOR = '#attach-file-menu';
const COMPOSER_MENU_TRIGGER_SELECTOR = '#attach-file-menu-button';
const TOUR_TARGET_WAIT_MS = 1500;
const TOUR_TARGET_POLL_MS = 50;

const targetFor = (id: TourStepId) => `[data-tour-anchor="${TOUR_ANCHORS[id]}"]`;

const STEP_COPY_KEYS: Record<TourStepId, StepCopyKeys> = {
  mode: {
    compact: 'com_ui_tour_mode_compact',
    description: 'com_ui_tour_mode_description',
    title: 'com_ui_tour_mode_title',
  },
  navigation: {
    compact: 'com_ui_tour_navigation_compact',
    description: 'com_ui_tour_navigation_description',
    title: 'com_ui_tour_navigation_title',
  },
  composer: {
    compact: 'com_ui_tour_composer_compact',
    description: 'com_ui_tour_composer_description',
    title: 'com_ui_tour_composer_title',
  },
  workspace: {
    compact: 'com_ui_tour_workspace_compact',
    description: 'com_ui_tour_workspace_description',
    title: 'com_ui_tour_workspace_title',
  },
  help: {
    compact: 'com_ui_tour_help_compact',
    description: 'com_ui_tour_help_description',
    title: 'com_ui_tour_help_title',
  },
};

const isHiddenBySelfOrAncestor = (element: HTMLElement, view: Window): boolean => {
  let current: HTMLElement | null = element;

  while (current) {
    if (
      !current.isConnected ||
      current.hidden ||
      current.hasAttribute('inert') ||
      current.getAttribute('aria-hidden') === 'true'
    ) {
      return true;
    }

    const styles = view.getComputedStyle(current);
    if (
      styles.display === 'none' ||
      styles.visibility === 'hidden' ||
      styles.visibility === 'collapse' ||
      styles.opacity === '0'
    ) {
      return true;
    }

    current = current.parentElement;
  }

  return false;
};

export const isElementRendered = (element: HTMLElement): boolean => {
  const view = element.ownerDocument.defaultView;
  return view != null && !isHiddenBySelfOrAncestor(element, view);
};

export const isElementVisible = (element: HTMLElement, requireFullyInViewport = false): boolean => {
  const view = element.ownerDocument.defaultView;
  if (!view || !isElementRendered(element)) {
    return false;
  }

  const rect = element.getBoundingClientRect();
  const hasArea = rect.width > 0 && rect.height > 0;
  if (!hasArea) {
    return false;
  }

  if (requireFullyInViewport) {
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <= view.innerHeight &&
      rect.right <= view.innerWidth
    );
  }

  return (
    rect.bottom > 0 && rect.right > 0 && rect.top < view.innerHeight && rect.left < view.innerWidth
  );
};

export const isTourTargetVisible = (selector: string): boolean => {
  const elements = document.querySelectorAll<HTMLElement>(selector);
  return elements.length === 1 && isElementVisible(elements[0], true);
};

export const waitForTourTarget = (
  selector: string,
  timeoutMs = TOUR_TARGET_WAIT_MS,
): Promise<void> => {
  if (isTourTargetVisible(selector)) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    let settled = false;

    const settle = () => {
      if (settled) {
        return;
      }

      settled = true;
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      observer.disconnect();
      resolve();
    };
    const check = () => {
      if (isTourTargetVisible(selector)) {
        settle();
      }
    };
    const observer = new MutationObserver(check);
    const intervalId = window.setInterval(check, TOUR_TARGET_POLL_MS);
    const timeoutId = window.setTimeout(settle, timeoutMs);

    if (document.body) {
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    }
  });
};

const positionFor = (
  id: TourStepId,
  placement: Step['placement'],
  forceCenter: boolean,
): Pick<Step, 'placement' | 'spotlightTarget' | 'target'> => {
  const target = targetFor(id);
  const targetVisible = isTourTargetVisible(target);
  if (forceCenter || !targetVisible) {
    return { target: 'body', placement: 'center' };
  }

  return { target, placement };
};

const createStep = (
  localize: Localize,
  id: TourStepId,
  placement: Step['placement'],
  compactHeight: boolean,
  forceCenter = false,
): Step => {
  const keys = STEP_COPY_KEYS[id];
  return {
    id,
    ...positionFor(id, placement, forceCenter),
    title: localize(keys.title),
    content: localize(compactHeight ? keys.compact : keys.description),
  };
};

const createWorkspaceStep = (
  localize: Localize,
  compactHeight: boolean,
  veryShortHeight: boolean,
  { onComposerMenuOpenChange }: TourStepCallbacks,
): Step => {
  const keys = STEP_COPY_KEYS.workspace;
  const copy = {
    id: 'workspace',
    title: localize(keys.title),
    content: localize(compactHeight ? keys.compact : keys.description),
  };

  if (veryShortHeight) {
    return { ...copy, target: 'body', placement: 'center' };
  }

  return {
    ...copy,
    target: compactHeight ? COMPOSER_MENU_SELECTOR : COMPOSER_MENU_TRIGGER_SELECTOR,
    spotlightTarget: COMPOSER_MENU_SELECTOR,
    placement: compactHeight ? 'bottom-start' : 'left-end',
    ...(compactHeight && {
      floatingOptions: {
        flipOptions: false,
        hideArrow: true,
        shiftOptions: { padding: 16 },
      },
    }),
    beforeTimeout: TOUR_TARGET_WAIT_MS + 250,
    before: async () => {
      onComposerMenuOpenChange(true);
      await waitForTourTarget(COMPOSER_MENU_SELECTOR);
    },
    after: () => onComposerMenuOpenChange(false),
  };
};

export const createTourSteps = (
  localize: Localize,
  compactHeight: boolean,
  veryShortHeight: boolean,
  callbacks: TourStepCallbacks = { onComposerMenuOpenChange: () => undefined },
): Step[] => [
  createStep(localize, 'mode', 'bottom', compactHeight),
  createStep(localize, 'navigation', 'right', compactHeight),
  createStep(localize, 'composer', 'top', compactHeight, veryShortHeight),
  createWorkspaceStep(localize, compactHeight, veryShortHeight, callbacks),
  createStep(localize, 'help', 'top-end', compactHeight),
];

export const getRequiredTourTargets = (veryShortHeight: boolean): string[] =>
  Object.entries(TOUR_ANCHORS).reduce<string[]>((targets, [id, anchor]) => {
    if (id === 'workspace' || (veryShortHeight && id === 'composer')) {
      return targets;
    }

    targets.push(`[data-tour-anchor="${anchor}"]`);
    return targets;
  }, []);
