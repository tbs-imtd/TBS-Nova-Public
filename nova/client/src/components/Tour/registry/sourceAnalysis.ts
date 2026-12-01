import type { Step } from 'react-joyride';
import type { GuidedTourDefinition, GuidedTourStepContext } from './types';

export const SOURCE_ANALYSIS_TOUR_SELECTORS = {
  classification: '[data-tour-anchor="mode-controls"]',
  composer: '[data-tour-anchor="composer"]',
  result: '[data-tour-anchor="source-analysis-result"]',
  scope: '[data-tour-anchor="source-analysis-scope"]',
  scopeSources: '[data-tour-anchor="source-analysis-sources"]',
  scopeWeb: '[data-tour-anchor="source-analysis-web-off"]',
} as const;

const RESULT_CHILD_SELECTORS = {
  citation: '[data-tour-anchor="source-analysis-citation"]',
  exports: '[data-tour-anchor="research-exports"]',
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

export const createSourceAnalysisSetupSteps = ({
  compactHeight,
  localize,
}: GuidedTourStepContext): Step[] => {
  const centered = compactHeight;

  return [
    createStep(
      localize,
      'source-analysis-classification',
      'com_ui_tour_source_analysis_setup_classification_title',
      'com_ui_tour_source_analysis_setup_classification_description',
      getTarget(SOURCE_ANALYSIS_TOUR_SELECTORS.classification),
      'bottom',
      centered,
    ),
    createStep(
      localize,
      'source-analysis-scope',
      'com_ui_tour_source_analysis_setup_scope_title',
      'com_ui_tour_source_analysis_setup_scope_description',
      getTarget(SOURCE_ANALYSIS_TOUR_SELECTORS.scope),
      'top',
      centered,
    ),
    createStep(
      localize,
      'source-analysis-web',
      'com_ui_tour_source_analysis_setup_web_title',
      'com_ui_tour_source_analysis_setup_web_description',
      getTarget(SOURCE_ANALYSIS_TOUR_SELECTORS.scopeWeb),
      'top',
      centered,
    ),
    createStep(
      localize,
      'source-analysis-sources',
      'com_ui_tour_source_analysis_setup_sources_title',
      'com_ui_tour_source_analysis_setup_sources_description',
      getTarget(SOURCE_ANALYSIS_TOUR_SELECTORS.scopeSources),
      'top',
      centered,
    ),
    createStep(
      localize,
      'source-analysis-send',
      'com_ui_tour_source_analysis_setup_send_title',
      'com_ui_tour_source_analysis_setup_send_description',
      getTarget(SOURCE_ANALYSIS_TOUR_SELECTORS.composer),
      'top',
      centered,
    ),
  ];
};

export const createSourceAnalysisResultSteps = ({
  compactHeight,
  localize,
}: GuidedTourStepContext): Step[] => {
  const centered = compactHeight;
  const result = getSingleElement(SOURCE_ANALYSIS_TOUR_SELECTORS.result);
  const article = result?.closest<HTMLElement>('article') ?? null;
  const stages = result?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.stages) ?? null;
  const citation = article?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.citation) ?? null;
  const exports = result?.querySelector<HTMLElement>(RESULT_CHILD_SELECTORS.exports) ?? null;
  const steps = [
    createStep(
      localize,
      'source-analysis-result-process',
      'com_ui_tour_source_analysis_results_process_title',
      'com_ui_tour_source_analysis_results_process_description',
      result ?? 'body',
      'left',
      centered,
    ),
    createStep(
      localize,
      'source-analysis-result-report',
      'com_ui_tour_source_analysis_results_report_title',
      'com_ui_tour_source_analysis_results_report_description',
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
        'source-analysis-result-stages',
        'com_ui_tour_source_analysis_results_stages_title',
        'com_ui_tour_source_analysis_results_stages_description',
        stages,
        'left',
        centered,
      ),
    );
  }

  if (citation) {
    steps.push(
      createStep(
        localize,
        'source-analysis-result-citations',
        'com_ui_tour_source_analysis_results_citations_title',
        'com_ui_tour_source_analysis_results_citations_description',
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
        'source-analysis-result-exports',
        'com_ui_tour_source_analysis_results_exports_title',
        'com_ui_tour_source_analysis_results_exports_description',
        exports,
        'left',
        centered,
      ),
    );
  }

  return steps;
};

export const sourceAnalysisSetupTour: GuidedTourDefinition = {
  id: 'source-analysis-setup',
  titleKey: 'com_ui_tour_source_analysis_setup_title',
  descriptionKey: 'com_ui_tour_source_analysis_setup_description',
  durationKey: 'com_ui_tour_source_analysis_setup_duration',
  group: 'research',
  launchMode: 'feature-event',
  entryPath: '/c/new',
  setup: 'source-analysis',
  createSteps: createSourceAnalysisSetupSteps,
  getRequiredTargets: () => [SOURCE_ANALYSIS_TOUR_SELECTORS.scope],
  matchesRoute: isChatRoute,
  targetReadiness: 'rendered',
};

export const sourceAnalysisResultsTour: GuidedTourDefinition = {
  id: 'source-analysis-results',
  titleKey: 'com_ui_tour_source_analysis_results_title',
  descriptionKey: 'com_ui_tour_source_analysis_results_description',
  durationKey: 'com_ui_tour_source_analysis_results_duration',
  group: 'research',
  launchMode: 'feature-event',
  contextualOnly: true,
  createSteps: createSourceAnalysisResultSteps,
  getRequiredTargets: () => [SOURCE_ANALYSIS_TOUR_SELECTORS.result],
  matchesRoute: isChatRoute,
  targetReadiness: 'rendered',
};
