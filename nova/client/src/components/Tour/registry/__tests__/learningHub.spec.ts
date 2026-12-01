import {
  createLearningHubSteps,
  isCleanLearningHubTourRoute,
  learningHubTour,
  shouldOfferLearningHubTour,
} from '../learningHub';

const localize = (key: string): string => key;
const surfaces = { setComposerMenuOpen: jest.fn() };

const addTarget = (anchor: string): HTMLElement => {
  const element = document.createElement('div');
  element.dataset.tourAnchor = anchor;
  document.body.append(element);
  return element;
};

describe('learningHubTour', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('offers only on the clean, hydrated Learning Hub home', () => {
    const eligible = {
      isHydrated: true,
      isSearching: false,
      startupConfigReady: true,
      location: { hash: '', pathname: '/d/learn', search: '' },
    };

    expect(shouldOfferLearningHubTour(eligible)).toBe(true);
    expect(shouldOfferLearningHubTour({ ...eligible, isHydrated: false })).toBe(false);
    expect(shouldOfferLearningHubTour({ ...eligible, isSearching: true })).toBe(false);
    expect(shouldOfferLearningHubTour({ ...eligible, startupConfigReady: false })).toBe(false);
    expect(
      shouldOfferLearningHubTour({
        ...eligible,
        location: { ...eligible.location, search: '?section=support' },
      }),
    ).toBe(false);
    expect(
      shouldOfferLearningHubTour({
        ...eligible,
        location: { ...eligible.location, search: '?module=work-basics' },
      }),
    ).toBe(false);
  });

  it('does not treat support, deep links, hashes, or legacy routes as a clean landing', () => {
    expect(isCleanLearningHubTourRoute({ hash: '', pathname: '/d/learn', search: '' })).toBe(true);
    expect(
      isCleanLearningHubTourRoute({ hash: '', pathname: '/d/learn', search: '?section=support' }),
    ).toBe(false);
    expect(
      isCleanLearningHubTourRoute({ hash: '', pathname: '/d/learn', search: '?path=get-started' }),
    ).toBe(false);
    expect(isCleanLearningHubTourRoute({ hash: '#topic', pathname: '/d/learn', search: '' })).toBe(
      false,
    );
    expect(isCleanLearningHubTourRoute({ hash: '', pathname: '/d/faq', search: '' })).toBe(false);
  });

  it('builds an observational five-step guide from mounted home anchors', () => {
    addTarget('learning-search-safety');
    addTarget('learning-nav');
    addTarget('learning-progress');
    addTarget('learning-personalization');
    addTarget('learning-quick-actions');

    const steps = createLearningHubSteps({
      compactHeight: false,
      localize,
      surfaces,
      veryShortHeight: false,
    });

    expect(steps.map((step) => step.id)).toEqual([
      'learning-search',
      'learning-navigation',
      'learning-progress',
      'learning-personalization',
      'learning-practice',
    ]);
    expect(steps.every((step) => step.before != null)).toBe(true);
    expect(steps.find((step) => step.id === 'learning-practice')?.content).toBe(
      'com_ui_tour_learning_practice_description',
    );
  });

  it('uses centered lower steps at 720px-class heights without changing the page', () => {
    addTarget('learning-search-safety');
    addTarget('learning-nav');
    addTarget('learning-progress');
    addTarget('learning-personalization');
    addTarget('learning-quick-actions');

    const steps = createLearningHubSteps({
      compactHeight: true,
      localize,
      surfaces,
      veryShortHeight: false,
    });

    expect(steps.slice(2)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'body', placement: 'center' }),
        expect.objectContaining({ target: 'body', placement: 'center' }),
        expect.objectContaining({ target: 'body', placement: 'center' }),
      ]),
    );
    expect(document.querySelector('details[open]')).toBeNull();
  });

  it('prepares lower targets by scrolling the nested Learning Hub container', async () => {
    const container = document.createElement('main');
    container.dataset.learningScrollContainer = '';
    Object.defineProperty(container, 'scrollTop', { value: 20, writable: true });
    container.scrollTo = jest.fn();
    container.getBoundingClientRect = () =>
      ({ top: 100, right: 900, bottom: 500, left: 200, width: 700, height: 400 }) as DOMRect;
    document.body.append(container);

    for (const anchor of [
      'learning-search-safety',
      'learning-nav',
      'learning-personalization',
      'learning-quick-actions',
    ]) {
      addTarget(anchor);
    }
    const progress = document.createElement('div');
    progress.dataset.tourAnchor = 'learning-progress';
    progress.getBoundingClientRect = () =>
      ({ top: 520, right: 700, bottom: 570, left: 300, width: 400, height: 50 }) as DOMRect;
    container.append(progress);

    const steps = createLearningHubSteps({
      compactHeight: false,
      localize,
      surfaces,
      veryShortHeight: false,
    });
    const progressStep = steps.find((step) => step.id === 'learning-progress');

    const prepareProgress = progressStep?.before as (() => Promise<void>) | undefined;
    await prepareProgress?.();

    expect(container.scrollTo).toHaveBeenCalledWith({ behavior: 'auto', top: 90 });
  });

  it('exposes a clean Learning Hub entry route and stable required anchors', () => {
    expect(learningHubTour.entryPath).toBe('/d/learn');
    expect(learningHubTour.matchesRoute({ hash: '', pathname: '/d/learn', search: '' })).toBe(true);
    expect(
      learningHubTour.matchesRoute({ hash: '', pathname: '/d/learn', search: '?section=support' }),
    ).toBe(false);
    expect(
      learningHubTour.getRequiredTargets({ compactHeight: false, veryShortHeight: false }),
    ).toEqual(['[data-tour-anchor="learning-search-safety"]', '[data-tour-anchor="learning-nav"]']);
  });
});
