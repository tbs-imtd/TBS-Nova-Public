import type { GuidedTourDefinition, GuidedTourId } from './types';
import { agentBuilderTour } from './agentBuilder';
import { composerCommandTours } from './composerCommands';
import { deepResearchResultsTour, deepResearchSetupTour } from './deepResearch';
import { learningHubTour } from './learningHub';
import { novaPrimaryTour } from './novaPrimary';
import { skillsLibraryTour } from './skillsLibrary';
import { sourceAnalysisResultsTour, sourceAnalysisSetupTour } from './sourceAnalysis';
import { workArtifactsTour } from './workArtifacts';

const definitions = [
  novaPrimaryTour,
  deepResearchSetupTour,
  deepResearchResultsTour,
  sourceAnalysisSetupTour,
  sourceAnalysisResultsTour,
  skillsLibraryTour,
  agentBuilderTour,
  workArtifactsTour,
  learningHubTour,
  ...composerCommandTours,
] satisfies GuidedTourDefinition[];

export const guidedTourRegistry = new Map<GuidedTourId, GuidedTourDefinition>(
  definitions.map((definition) => [definition.id, definition]),
);

export const getGuidedTourDefinition = (tourId: string): GuidedTourDefinition | undefined =>
  guidedTourRegistry.get(tourId as GuidedTourId);

export * from './types';
