import type { Step } from 'react-joyride';

import type { GuidedTourDefinition, GuidedTourStepContext } from './types';
import { waitForTourTarget } from '../tourSteps';

export const AGENT_BUILDER_TOUR_ID = 'agent-builder' as const;
export const AGENT_BUILDER_TOUR_VERSION = '2026-08-v1';

export const AGENT_BUILDER_TOUR_ANCHORS = {
  tabs: 'agent-builder-tabs',
  classification: 'agent-builder-classification',
  describeComposer: 'agent-builder-describe-composer',
  configureIdentity: 'agent-builder-configure-identity',
  capabilitySummary: 'agent-builder-capability-summary',
  preview: 'agent-builder-preview',
  visualCanvas: 'agent-builder-visual-canvas',
  visualToolbar: 'agent-builder-visual-toolbar',
  actionBar: 'agent-builder-action-bar',
} as const;

export const AGENT_BUILDER_TOUR_READY_ATTRIBUTE = 'data-agent-builder-tour-ready';
export const AGENT_BUILDER_TOUR_READY_SELECTOR = `[${AGENT_BUILDER_TOUR_READY_ATTRIBUTE}="true"]`;
export const AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT = 'agent-builder-tour-tab-request';

export const AGENT_BUILDER_TOUR_COPY_KEYS = {
  title: 'com_ui_tour_agent_builder_title',
  description: 'com_ui_tour_agent_builder_description',
  duration: 'com_ui_tour_agent_builder_duration',
  invitationTitle: 'com_ui_tour_agent_builder_invitation_title',
  invitationDescription: 'com_ui_tour_agent_builder_invitation_description',
  unavailablePermission: 'com_ui_tour_agent_builder_unavailable_permission',
  unavailableUnsaved: 'com_ui_tour_agent_builder_unavailable_unsaved',
  steps: {
    tabs: {
      title: 'com_ui_tour_agent_builder_tabs_title',
      description: 'com_ui_tour_agent_builder_tabs_description',
      compact: 'com_ui_tour_agent_builder_tabs_compact',
    },
    classification: {
      title: 'com_ui_tour_agent_builder_classification_title',
      description: 'com_ui_tour_agent_builder_classification_description',
      compact: 'com_ui_tour_agent_builder_classification_compact',
    },
    describe: {
      title: 'com_ui_tour_agent_builder_describe_title',
      description: 'com_ui_tour_agent_builder_describe_description',
      compact: 'com_ui_tour_agent_builder_describe_compact',
    },
    configure: {
      title: 'com_ui_tour_agent_builder_configure_title',
      description: 'com_ui_tour_agent_builder_configure_description',
      compact: 'com_ui_tour_agent_builder_configure_compact',
    },
    capabilities: {
      title: 'com_ui_tour_agent_builder_capabilities_title',
      description: 'com_ui_tour_agent_builder_capabilities_description',
      compact: 'com_ui_tour_agent_builder_capabilities_compact',
    },
    preview: {
      title: 'com_ui_tour_agent_builder_preview_title',
      description: 'com_ui_tour_agent_builder_preview_description',
      compact: 'com_ui_tour_agent_builder_preview_compact',
    },
    visual: {
      title: 'com_ui_tour_agent_builder_visual_title',
      description: 'com_ui_tour_agent_builder_visual_description',
      compact: 'com_ui_tour_agent_builder_visual_compact',
    },
    actionBar: {
      title: 'com_ui_tour_agent_builder_action_bar_title',
      description: 'com_ui_tour_agent_builder_action_bar_description',
      compact: 'com_ui_tour_agent_builder_action_bar_compact',
    },
  },
} as const;

export type AgentBuilderTourTab = 'describe' | 'configure' | 'visual';
export type AgentBuilderTourStepId = keyof typeof AGENT_BUILDER_TOUR_COPY_KEYS.steps;

export interface AgentBuilderTourControls {
  replaceTab: (tab: AgentBuilderTourTab) => Promise<void> | void;
}

export interface AgentBuilderTourOfferState {
  canCreate: boolean;
  hasBlockingSurface: boolean;
  hasDescribeError: boolean;
  hasDescribeMessages: boolean;
  hasDescribeText: boolean;
  hasStagedDraft: boolean;
  isActionDirty: boolean;
  isCreatingCluster: boolean;
  isFormDirty: boolean;
  isFormReady: boolean;
  isPreviewOpen: boolean;
  isSaving: boolean;
  isStreaming: boolean;
  permissionResolved: boolean;
  routeMatches: boolean;
}

const targetFor = (anchor: keyof typeof AGENT_BUILDER_TOUR_ANCHORS): string =>
  `[data-tour-anchor="${AGENT_BUILDER_TOUR_ANCHORS[anchor]}"]`;

export const AGENT_BUILDER_TOUR_TARGETS = {
  tabs: targetFor('tabs'),
  classification: targetFor('classification'),
  describe: targetFor('describeComposer'),
  configure: targetFor('configureIdentity'),
  capabilities: targetFor('capabilitySummary'),
  preview: targetFor('preview'),
  visual: targetFor('visualToolbar'),
  visualSpotlight: targetFor('visualCanvas'),
  actionBar: targetFor('actionBar'),
} as const;

export const canOfferAgentBuilderTour = (state: AgentBuilderTourOfferState): boolean =>
  state.routeMatches &&
  state.permissionResolved &&
  state.canCreate &&
  state.isFormReady &&
  !state.hasDescribeText &&
  !state.hasDescribeMessages &&
  !state.isStreaming &&
  !state.hasDescribeError &&
  !state.hasStagedDraft &&
  !state.isFormDirty &&
  !state.isActionDirty &&
  !state.isSaving &&
  !state.isCreatingCluster &&
  !state.isPreviewOpen &&
  !state.hasBlockingSurface;

const isAgentBuilderSearch = (search: string): boolean => {
  if (search === '') {
    return true;
  }

  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  return params.size === 1 && (tab === 'describe' || tab === 'configure' || tab === 'visual');
};

export const matchesAgentBuilderCreateRoute = ({
  hash,
  pathname,
  search,
}: {
  hash: string;
  pathname: string;
  search: string;
}): boolean => pathname === '/agents/new' && hash === '' && isAgentBuilderSearch(search);

const createBeforeTabChange =
  (
    tab: AgentBuilderTourTab,
    target: string,
    controls: AgentBuilderTourControls,
    centered: boolean,
  ): (() => Promise<void>) =>
  async () => {
    await controls.replaceTab(tab);
    if (!centered) {
      await waitForTourTarget(target);
    }
  };

interface AgentBuilderStepConfig {
  anchor: keyof typeof AGENT_BUILDER_TOUR_TARGETS;
  id: AgentBuilderTourStepId;
  placement: Step['placement'];
  tab?: AgentBuilderTourTab;
}

const AGENT_BUILDER_STEP_CONFIGS: readonly AgentBuilderStepConfig[] = [
  { id: 'tabs', anchor: 'tabs', placement: 'bottom' },
  { id: 'classification', anchor: 'classification', placement: 'bottom', tab: 'describe' },
  { id: 'describe', anchor: 'describe', placement: 'top', tab: 'describe' },
  { id: 'configure', anchor: 'configure', placement: 'right-start', tab: 'configure' },
  { id: 'capabilities', anchor: 'capabilities', placement: 'right-start', tab: 'configure' },
  { id: 'preview', anchor: 'preview', placement: 'bottom-end', tab: 'configure' },
  { id: 'visual', anchor: 'visual', placement: 'bottom', tab: 'visual' },
  { id: 'actionBar', anchor: 'actionBar', placement: 'top-end', tab: 'visual' },
];

const createAgentBuilderStep = (
  config: AgentBuilderStepConfig,
  context: GuidedTourStepContext,
  controls: AgentBuilderTourControls,
): Step => {
  const centered = context.compactHeight || context.veryShortHeight;
  const keys = AGENT_BUILDER_TOUR_COPY_KEYS.steps[config.id];
  const target = AGENT_BUILDER_TOUR_TARGETS[config.anchor];
  const position: Pick<Step, 'placement' | 'spotlightTarget' | 'target'> = centered
    ? { target: 'body', placement: 'center' }
    : {
        target,
        placement: config.placement,
        ...(config.id === 'visual'
          ? { spotlightTarget: AGENT_BUILDER_TOUR_TARGETS.visualSpotlight }
          : {}),
      };

  return {
    id: config.id,
    ...position,
    title: context.localize(keys.title),
    content: context.localize(centered ? keys.compact : keys.description),
    ...(config.tab == null
      ? {}
      : {
          beforeTimeout: 1750,
          before: createBeforeTabChange(config.tab, target, controls, centered),
        }),
  };
};

const passiveControls: AgentBuilderTourControls = {
  replaceTab: () => undefined,
};

export const createAgentBuilderTourSteps = (
  context: GuidedTourStepContext,
  controls: AgentBuilderTourControls = passiveControls,
): Step[] =>
  AGENT_BUILDER_STEP_CONFIGS.map((config) => createAgentBuilderStep(config, context, controls));

export const agentBuilderTour: GuidedTourDefinition = {
  id: AGENT_BUILDER_TOUR_ID,
  titleKey: AGENT_BUILDER_TOUR_COPY_KEYS.title,
  descriptionKey: AGENT_BUILDER_TOUR_COPY_KEYS.description,
  durationKey: AGENT_BUILDER_TOUR_COPY_KEYS.duration,
  group: 'build',
  launchMode: 'route-entry',
  entryPath: '/agents/new',
  createSteps: (context) =>
    createAgentBuilderTourSteps(context, {
      replaceTab: (tab) => {
        window.dispatchEvent(
          new CustomEvent<AgentBuilderTourTab>(AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT, {
            detail: tab,
          }),
        );
      },
    }),
  getRequiredTargets: () => [AGENT_BUILDER_TOUR_READY_SELECTOR, AGENT_BUILDER_TOUR_TARGETS.tabs],
  matchesRoute: matchesAgentBuilderCreateRoute,
};
