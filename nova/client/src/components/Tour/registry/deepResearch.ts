import type { Step } from 'react-joyride';
import type { GuidedTourDefinition, GuidedTourStepContext } from './types';

export const DEEP_RESEARCH_TOUR_SELECTORS = {
  classification: '[data-tour-anchor="mode-controls"]',
  composer: '[data-tour-anchor="composer"]',
  result: '[data-tour-anchor="deep-research-result"]',
  scope: '[data-tour-anchor="deep-research-scope"]',
  scopeSources: '[data-tour-anchor="deep-research-sources"]',
  scopeWeb: '[data-tour-anchor="deep-research-web"]',
} as const;

const RESULT_CHILD_SELECTORS = {
  citation: '[data-tour-anchor="research-citation"]',
  exports: '[data-tour-anchor="research-exports"]',
  sources: '[data-tour-anchor="deep-research-result-sources"]',
  stages: '[data-tour-anchor="research-stages"]',
} as const;

const isChatRoute = ({ hash, pathname }: { hash: string; pathname: string }): boolean =>
  hash === '' && /^\/c\/[^/]+$/.test(pathname);

const getSingleElement = (selector: string): HTMLElement | null => {
  const matches = document.querySelectorAll<HTMLElement>(selector);
  return matches.length === 1 ? matches[0] : null;
};

const getTarget = (selector: string): HTMLElement | string => getSingleElement(selector) ?? 'body';

const createStep = (
  localize: GuidedTourStepContext['localize'],
  id: string,
  titleKey: string,
  descriptionKey: string,
  target: HTMLElement | string,
  placement: Step['placement'],
  centered: boolean,
): Step => ({
  id,
  title: localize(titleKey),
  content: localize(descriptionKey),
  target: centered ? 'body' : target,
  placement: centered || target === 'body' ? 'center' : placement,
});

export const createDeepResearchSetupSteps = ({
  compactHeight,
  localize,
}: GuidedTourStepContext): Step[] => {
  const centered = compactHeight;

  return [
    createStep(
      localize,
      'deep-research-classification',
      'com_ui_tour_deep_research_setup_classification_title',
      'com_ui_tour_deep_research_setup_classification_description',
      getTarget(DEEP_RESEARCH_TOUR_SELECTORS.classification),
      'bottom',
      centered,
    ),
    createStep(
      localize,
      'deep-research-scope',
      'com_ui_tour_deep_research_setup_scope_title',
      'com_ui_tour_deep_research_setup_scope_description',
      getTarget(DEEP_RESEARCH_TOUR_SELECTORS.scope),
      'top',
      centered,
    ),
    createStep(
      localize,
      'deep-research-web',
      'com_ui_tour_deep_research_setup_web_title',
      'com_ui_tour_deep_research_setup_web_description',
      getTarget(DEEP_RESEARCH_TOUR_SELECTORS.scopeWeb),
      'top',
      centered,
    ),
    createStep(
      localize,
      'deep-research-sources',
      'com_ui_tour_deep_research_setup_sources_title',
      'com_ui_tour_deep_research_setup_sources_description',
      getTarget(DEEP_RESEARCH_TOUR_SELECTORS.scopeSources),
      'top',
      centered,
    ),
    createStep(
      localize,
      'deep-research-send',
      'com_ui_tour_deep_research_setup_send_title',
      'com_ui_tour_deep_research_setup_send_description',
      getTarget(DEEP_RESEARCH_TOUR_SELECTORS.composer),
      'top',
      centered,
    ),
  ];
};

export const createDeepResearchResultSteps = ({
  compactHeight,
  localize,
}: GuidedTourStepContext): Step[] => {
  const centered = compactHeight;
  const result = getSingleElement(DEEP_RESEARCH_TOUR_SELECTORS.result);
  const article = result?.closest<HTMLElement>('article') ?? null;
  const stages = result?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.stages) ?? null;
  const sources = article?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.sources) ?? null;
  const citation = article?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.citation) ?? null;
  const exports = result?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.exports) ?? null;
  const steps = [
    createStep(
      localize,
      'deep-research-result-process',
      'com_ui_tour_deep_research_results_process_title',
      'com_ui_tour_deep_research_results_process_description',
      result ?? 'body',
      'left',
      centered,
    ),
    createStep(
      localize,
      'deep-research-result-report',
      'com_ui_tour_deep_research_results_report_title',
      'com_ui_tour_deep_research_results_report_description',
      article ?? result ?? 'body',
      'left',
      centered,
    ),
  ];

  if (stages) {
    steps.splice(
      1,
      0,
      createStep(
        localize,
        'deep-research-result-stages',
        'com_ui_tour_deep_research_results_stages_title',
        'com_ui_tour_deep_research_results_stages_description',
        stages,
        'left',
        centered,
      ),
    );
  }

  if (sources) {
    steps.push(
      createStep(
        localize,
        'deep-research-result-sources',
        'com_ui_tour_deep_research_results_sources_title',
        'com_ui_tour_deep_research_results_sources_description',
        sources,
        'left',
        centered,
      ),
    );
  }

  if (citation) {
    steps.push(
      createStep(
        localize,
        'deep-research-result-citations',
        'com_ui_tour_deep_research_results_citations_title',
        'com_ui_tour_deep_research_results_citations_description',
        citation,
        'top',
        centered,
      ),
    );
  }

  if (exports) {
    steps.push(
      createStep(
        localize,
        'deep-research-result-exports',
        'com_ui_tour_deep_research_results_exports_title',
        'com_ui_tour_deep_research_results_exports_description',
        exports,
        'left',
        centered,
      ),
    );
  }

  return steps;
};

export const deepResearchSetupTour: GuidedTourDefinition = {
  id: 'deep-research-setup',
  titleKey: 'com_ui_tour_deep_research_setup_title',
  descriptionKey: 'com_ui_tour_deep_research_setup_description',
  durationKey: 'com_ui_tour_deep_research_setup_duration',
  group: 'research',
  launchMode: 'feature-event',
  entryPath: '/c/new',
  setup: 'deep-research',
  createSteps: createDeepResearchSetupSteps,
  getRequiredTargets: () => [DEEP_RESEARCH_TOUR_SELECTORS.scope],
  matchesRoute: isChatRoute,
  targetReadiness: 'rendered',
};

export const deepResearchResultsTour: GuidedTourDefinition = {
  id: 'deep-research-results',
  titleKey: 'com_ui_tour_deep_research_results_title',
  descriptionKey: 'com_ui_tour_deep_research_results_description',
  durationKey: 'com_ui_tour_deep_research_results_duration',
  group: 'research',
  launchMode: 'feature-event',
  contextualOnly: true,
  createSteps: createDeepResearchResultSteps,
  getRequiredTargets: () => [DEEP_RESEARCH_TOUR_SELECTORS.result],
  matchesRoute: isChatRoute,
  targetReadiness: 'rendered',
};
