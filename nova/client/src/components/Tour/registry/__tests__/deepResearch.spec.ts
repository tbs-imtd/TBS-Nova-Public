import {
  createDeepResearchResultSteps,
  createDeepResearchSetupSteps,
  deepResearchResultsTour,
  deepResearchSetupTour,
} from '../deepResearch';
import type { GuidedTourStepContext } from '../types';

const createContext = (compactHeight = false): GuidedTourStepContext => ({
  compactHeight,
  veryShortHeight: compactHeight,
  localize: (key) => key,
  surfaces: { setComposerMenuOpen: jest.fn() },
});

describe('Deep Research tour definitions', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('matches chat routes and requires the active Deep Research scope or latest result', () => {
    expect(deepResearchSetupTour).toMatchObject({
      entryPath: '/c/new',
      setup: 'deep-research',
      targetReadiness: 'rendered',
    });
    expect(deepResearchSetupTour.contextualOnly).not.toBe(true);
    expect(deepResearchSetupTour.matchesRoute({ pathname: '/c/new', search: '', hash: '' })).toBe(
      true,
    );
    expect(
      deepResearchResultsTour.matchesRoute({ pathname: '/c/conversation-1', search: '', hash: '' }),
    ).toBe(true);
    expect(deepResearchSetupTour.matchesRoute({ pathname: '/agents', search: '', hash: '' })).toBe(
      false,
    );
    expect(deepResearchSetupTour.getRequiredTargets(createContext())).toEqual([
      '[data-tour-anchor="deep-research-scope"]',
    ]);
    expect(deepResearchResultsTour.getRequiredTargets(createContext())).toEqual([
      '[data-tour-anchor="deep-research-result"]',
    ]);
  });

  it('uses centered observational steps at 720px and shorter heights', () => {
    const steps = createDeepResearchSetupSteps(createContext(true));

    expect(steps).toHaveLength(5);
    expect(steps.every((step) => step.target === 'body' && step.placement === 'center')).toBe(true);
    expect(steps.every((step) => step.before == null && step.after == null)).toBe(true);
  });

  it('includes only result surfaces rendered inside the newest matching article', () => {
    document.body.innerHTML = `
      <div data-tour-anchor="deep-research-result-sources" id="unrelated-sources"></div>
      <article id="latest-report">
        <div data-tour-anchor="deep-research-result-sources" id="latest-sources"></div>
        <span data-tour-anchor="research-citation" id="latest-citation"></span>
        <section data-tour-anchor="deep-research-result" id="latest-process">
          <ol data-tour-anchor="research-stages" id="latest-stages"></ol>
          <div data-tour-anchor="research-exports" id="latest-exports"></div>
        </section>
      </article>
    `;

    const steps = createDeepResearchResultSteps(createContext());

    expect(steps.map((step) => step.id)).toEqual([
      'deep-research-result-process',
      'deep-research-result-stages',
      'deep-research-result-report',
      'deep-research-result-sources',
      'deep-research-result-citations',
      'deep-research-result-exports',
    ]);
    expect(steps[3].target).toBe(document.querySelector('#latest-sources'));
    expect(steps[3].target).not.toBe(document.querySelector('#unrelated-sources'));
    expect(steps[4].target).toBe(document.querySelector('#latest-citation'));
    expect(steps.every((step) => step.before == null && step.after == null)).toBe(true);
  });

  it('omits source, stage, and export guidance when those surfaces are absent', () => {
    document.body.innerHTML = `
      <article><section data-tour-anchor="deep-research-result"></section></article>
    `;

    expect(createDeepResearchResultSteps(createContext()).map((step) => step.id)).toEqual([
      'deep-research-result-process',
      'deep-research-result-report',
    ]);
  });
});
