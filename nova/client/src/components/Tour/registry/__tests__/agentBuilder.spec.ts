/**
 * @jest-environment jsdom
 */
import {
  AGENT_BUILDER_TOUR_COPY_KEYS,
  AGENT_BUILDER_TOUR_READY_SELECTOR,
  AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT,
  AGENT_BUILDER_TOUR_TARGETS,
  agentBuilderTour,
  canOfferAgentBuilderTour,
  createAgentBuilderTourSteps,
  matchesAgentBuilderCreateRoute,
} from '../agentBuilder';
import type { AgentBuilderTourOfferState, AgentBuilderTourTab } from '../agentBuilder';
import type { GuidedTourStepContext } from '../types';

const createContext = (compactHeight = false, veryShortHeight = false): GuidedTourStepContext => ({
  compactHeight,
  veryShortHeight,
  localize: (key) => key,
  surfaces: {
    navigate: () => undefined,
    setComposerMenuOpen: () => undefined,
  },
});

const appendVisibleTarget = (selector: string): void => {
  const anchor = selector.match(/data-tour-anchor="([^"]+)"/)?.[1];
  if (anchor == null) {
    return;
  }

  const element = document.createElement('div');
  element.dataset.tourAnchor = anchor;
  element.getBoundingClientRect = () => ({
    bottom: 120,
    height: 100,
    left: 20,
    right: 220,
    top: 20,
    width: 200,
    x: 20,
    y: 20,
    toJSON: () => ({}),
  });
  document.body.append(element);
};

const readyOfferState: AgentBuilderTourOfferState = {
  canCreate: true,
  hasBlockingSurface: false,
  hasDescribeError: false,
  hasDescribeMessages: false,
  hasDescribeText: false,
  hasStagedDraft: false,
  isActionDirty: false,
  isCreatingCluster: false,
  isFormDirty: false,
  isFormReady: true,
  isPreviewOpen: false,
  isSaving: false,
  isStreaming: false,
  permissionResolved: true,
  routeMatches: true,
};

describe('agentBuilderTour', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('defines the contextual Help-library metadata and create-only route', () => {
    expect(agentBuilderTour).toMatchObject({
      id: 'agent-builder',
      group: 'build',
      launchMode: 'route-entry',
      entryPath: '/agents/new',
    });
    expect(agentBuilderTour.matchesRoute({ pathname: '/agents/new', search: '', hash: '' })).toBe(
      true,
    );
    expect(
      agentBuilderTour.matchesRoute({
        pathname: '/agents/new',
        search: '?tab=visual',
        hash: '',
      }),
    ).toBe(true);
    expect(
      agentBuilderTour.matchesRoute({
        pathname: '/agents/agent_1/edit',
        search: '?tab=visual',
        hash: '',
      }),
    ).toBe(false);
    expect(
      agentBuilderTour.getRequiredTargets({ compactHeight: false, veryShortHeight: false }),
    ).toEqual([AGENT_BUILDER_TOUR_READY_SELECTOR, AGENT_BUILDER_TOUR_TARGETS.tabs]);
  });

  it('rejects unrelated create-route search state and hashes', () => {
    expect(
      matchesAgentBuilderCreateRoute({
        pathname: '/agents/new',
        search: '?tab=configure&draft=1',
        hash: '',
      }),
    ).toBe(false);
    expect(
      matchesAgentBuilderCreateRoute({
        pathname: '/agents/new',
        search: '?tab=unknown',
        hash: '',
      }),
    ).toBe(false);
    expect(
      matchesAgentBuilderCreateRoute({
        pathname: '/agents/new',
        search: '',
        hash: '#draft',
      }),
    ).toBe(false);
  });

  it('creates eight observational steps and restores the owning tab before each surface', async () => {
    Object.values(AGENT_BUILDER_TOUR_TARGETS).forEach(appendVisibleTarget);
    const replacedTabs: AgentBuilderTourTab[] = [];
    const steps = createAgentBuilderTourSteps(createContext(), {
      replaceTab: (tab) => {
        replacedTabs.push(tab);
      },
    });

    expect(steps.map((step) => step.id)).toEqual([
      'tabs',
      'classification',
      'describe',
      'configure',
      'capabilities',
      'preview',
      'visual',
      'actionBar',
    ]);
    expect(steps.map((step) => step.target)).toEqual([
      AGENT_BUILDER_TOUR_TARGETS.tabs,
      AGENT_BUILDER_TOUR_TARGETS.classification,
      AGENT_BUILDER_TOUR_TARGETS.describe,
      AGENT_BUILDER_TOUR_TARGETS.configure,
      AGENT_BUILDER_TOUR_TARGETS.capabilities,
      AGENT_BUILDER_TOUR_TARGETS.preview,
      AGENT_BUILDER_TOUR_TARGETS.visual,
      AGENT_BUILDER_TOUR_TARGETS.actionBar,
    ]);
    expect(steps[6].spotlightTarget).toBe(AGENT_BUILDER_TOUR_TARGETS.visualSpotlight);

    for (const step of steps.slice(1)) {
      await (step.before as () => Promise<void>)();
    }

    expect(replacedTabs).toEqual([
      'describe',
      'describe',
      'configure',
      'configure',
      'configure',
      'visual',
      'visual',
    ]);
  });

  it('requests definition-owned tab transitions without remounting the tour runner', async () => {
    Object.values(AGENT_BUILDER_TOUR_TARGETS).forEach(appendVisibleTarget);
    const requestedTabs: AgentBuilderTourTab[] = [];
    const handleTabRequest = (event: Event) => {
      requestedTabs.push((event as CustomEvent<AgentBuilderTourTab>).detail);
    };
    window.addEventListener(AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT, handleTabRequest);
    const context = createContext();
    const steps = agentBuilderTour.createSteps(context);

    await (steps[1].before as () => Promise<void>)();
    window.removeEventListener(AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT, handleTabRequest);

    expect(requestedTabs).toEqual(['describe']);
  });

  it('uses centered, shorter copy at 720px-high and very-short viewports', async () => {
    const replacedTabs: AgentBuilderTourTab[] = [];
    const steps = createAgentBuilderTourSteps(createContext(true, false), {
      replaceTab: (tab) => {
        replacedTabs.push(tab);
      },
    });

    expect(steps).toHaveLength(8);
    expect(steps.every((step) => step.target === 'body' && step.placement === 'center')).toBe(true);
    expect(steps[0].content).toBe(AGENT_BUILDER_TOUR_COPY_KEYS.steps.tabs.compact);
    expect(steps[6].spotlightTarget).toBeUndefined();

    await (steps[1].before as () => Promise<void>)();
    expect(replacedTabs).toEqual(['describe']);

    const veryShortSteps = createAgentBuilderTourSteps(createContext(false, true));
    expect(veryShortSteps.every((step) => step.target === 'body')).toBe(true);
  });

  it('uses only Agent Builder-prefixed localization keys', () => {
    const copyKeys = JSON.stringify(AGENT_BUILDER_TOUR_COPY_KEYS).match(/com_ui_[^"]+/g) ?? [];

    expect(copyKeys.length).toBeGreaterThan(20);
    expect(copyKeys.every((key) => key.startsWith('com_ui_tour_agent_builder_'))).toBe(true);
  });
});

describe('canOfferAgentBuilderTour', () => {
  it('allows only a fully resolved, pristine create surface', () => {
    expect(canOfferAgentBuilderTour(readyOfferState)).toBe(true);

    const requiredTrueSignals: (keyof AgentBuilderTourOfferState)[] = [
      'routeMatches',
      'permissionResolved',
      'canCreate',
      'isFormReady',
    ];
    for (const signal of requiredTrueSignals) {
      expect(canOfferAgentBuilderTour({ ...readyOfferState, [signal]: false })).toBe(false);
    }
  });

  it('blocks every draft, dirty, active-work, preview, and dialog signal', () => {
    const blockingSignals: (keyof AgentBuilderTourOfferState)[] = [
      'hasDescribeText',
      'hasDescribeMessages',
      'isStreaming',
      'hasDescribeError',
      'hasStagedDraft',
      'isFormDirty',
      'isActionDirty',
      'isSaving',
      'isCreatingCluster',
      'isPreviewOpen',
      'hasBlockingSurface',
    ];

    for (const signal of blockingSignals) {
      expect(canOfferAgentBuilderTour({ ...readyOfferState, [signal]: true })).toBe(false);
    }
  });
});
