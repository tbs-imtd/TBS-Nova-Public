import type { Location } from 'react-router-dom';
import type { Step } from 'react-joyride';

export const GUIDED_TOUR_IDS = [
  'nova-primary',
  'deep-research-setup',
  'deep-research-results',
  'source-analysis-setup',
  'source-analysis-results',
  'skills-library',
  'agent-builder',
  'work-artifacts',
  'learning-hub',
  'composer-slash',
  'composer-at',
  'composer-dollar',
] as const;

export type GuidedTourId = (typeof GUIDED_TOUR_IDS)[number];

export interface GuidedTourViewport {
  compactHeight: boolean;
  veryShortHeight: boolean;
}

export interface GuidedTourSurfaceControls {
  navigate?: (to: string, replace?: boolean) => void;
  setComposerMenuOpen: (open: boolean) => void;
}

export interface GuidedTourStepContext extends GuidedTourViewport {
  localize: (key: string) => string;
  surfaces: GuidedTourSurfaceControls;
}

export type GuidedTourLaunchMode = 'first-login' | 'route-entry' | 'feature-event' | 'inline';

export interface GuidedTourDefinition {
  id: GuidedTourId;
  titleKey: string;
  descriptionKey: string;
  durationKey: string;
  group: 'overview' | 'research' | 'build' | 'learn' | 'shortcuts';
  launchMode: GuidedTourLaunchMode;
  entryPath?: string;
  entryPanel?: string;
  setup?: 'deep-research' | 'source-analysis';
  contextualOnly?: boolean;
  contextualReasonKey?: string;
  createSteps: (context: GuidedTourStepContext) => Step[];
  getRequiredTargets: (viewport: GuidedTourViewport) => string[];
  matchesRoute: (location: Pick<Location, 'hash' | 'pathname' | 'search'>) => boolean;
  targetReadiness?: 'rendered' | 'visible';
}

export interface GuidedTourAvailability {
  available: boolean;
  reasonKey?: string;
}

export interface GuidedTourCatalogItem {
  definition: GuidedTourDefinition;
  availability: GuidedTourAvailability;
  completed: boolean;
  dismissed: boolean;
  enabled: boolean;
  replayAllowed: boolean;
  version?: string;
}
