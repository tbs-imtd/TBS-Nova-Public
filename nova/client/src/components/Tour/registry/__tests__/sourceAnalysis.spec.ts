import {
  createSourceAnalysisResultSteps,
  createSourceAnalysisSetupSteps,
  sourceAnalysisResultsTour,
  sourceAnalysisSetupTour,
} from '../sourceAnalysis';
import type { GuidedTourStepContext } from '../types';

const createContext = (compactHeight = false): GuidedTourStepContext => ({
  compactHeight,
  veryShortHeight: compactHeight,
  localize: (key) => key,
  surfaces: { setComposerMenuOpen: jest.fn() },
});

describe('Protected B Source Analysis tour definitions', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('matches chat routes and requires the active Source Analysis scope or latest result', () => {
    expect(sourceAnalysisSetupTour).toMatchObject({
      entryPath: '/c/new',
      setup: 'source-analysis',
      targetReadiness: 'rendered',
    });
    expect(sourceAnalysisSetupTour.contextualOnly).not.toBe(true);
    expect(sourceAnalysisSetupTour.matchesRoute({ pathname: '/c/new', search: '', hash: '' })).toBe(
      true,
    );
    expect(
      sourceAnalysisResultsTour.matchesRoute({
        pathname: '/c/conversation-1',
        search: '',
        hash: '',
      }),
    ).toBe(true);
    expect(
      sourceAnalysisSetupTour.matchesRoute({ pathname: '/agents', search: '', hash: '' }),
    ).toBe(false);
    expect(sourceAnalysisSetupTour.getRequiredTargets(createContext())).toEqual([
      '[data-tour-anchor="source-analysis-scope"]',
    ]);
    expect(sourceAnalysisResultsTour.getRequiredTargets(createContext())).toEqual([
      '[data-tour-anchor="source-analysis-result"]',
    ]);
  });

  it('uses centered observational steps at 720px and shorter heights', () => {
    const steps = createSourceAnalysisSetupSteps(createContext(true));

    expect(steps).toHaveLength(5);
    expect(steps.every((step) => step.target === 'body' && step.placement === 'center')).toBe(true);
    expect(steps.every((step) => step.before == null && step.after == null)).toBe(true);
  });

  it('scopes the optional citation to the newest matching Source Analysis article', () => {
    document.body.innerHTML = `
      <span data-tour-anchor="source-analysis-citation" id="unrelated-citation"></span>
      <article id="latest-report">
        <section data-tour-anchor="source-analysis-result" id="latest-process">
          <ol data-tour-anchor="research-stages" id="latest-stages"></ol>
          <div data-tour-anchor="research-exports" id="latest-exports"></div>
        </section>
        <span data-tour-anchor="source-analysis-citation" id="latest-citation"></span>
      </article>
    `;

    const steps = createSourceAnalysisResultSteps(createContext());

    expect(steps.map((step) => step.id)).toEqual([
      'source-analysis-result-process',
      'source-analysis-result-stages',
      'source-analysis-result-report',
      'source-analysis-result-citations',
      'source-analysis-result-exports',
    ]);
    expect(steps[3].target).toBe(document.querySelector('#latest-citation'));
    expect(steps[3].target).not.toBe(document.querySelector('#unrelated-citation'));
    expect(steps.every((step) => step.before == null && step.after == null)).toBe(true);
  });

  it('omits citation, stage, and export guidance when those surfaces are absent', () => {
    document.body.innerHTML = `
      <article><section data-tour-anchor="source-analysis-result"></section></article>
    `;

    expect(createSourceAnalysisResultSteps(createContext()).map((step) => step.id)).toEqual([
      'source-analysis-result-process',
      'source-analysis-result-report',
    ]);
  });
});
