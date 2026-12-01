import {
  TOUR_ANCHORS,
  createTourSteps,
  getRequiredTourTargets,
  isTourTargetVisible,
} from '../tourSteps';

const VIEWPORT_WIDTH = 1920;
const VIEWPORT_HEIGHT = 1080;

const appendTarget = (anchor: string, rect = new DOMRect(100, 100, 240, 64)): HTMLElement => {
  const element = document.createElement('div');
  element.setAttribute('data-tour-anchor', anchor);
  jest.spyOn(element, 'getBoundingClientRect').mockReturnValue(rect);
  document.body.append(element);
  return element;
};

const appendAllTargets = () => Object.values(TOUR_ANCHORS).map((anchor) => appendTarget(anchor));

describe('tourSteps', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: VIEWPORT_WIDTH,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: VIEWPORT_HEIGHT,
    });
  });

  describe('isTourTargetVisible', () => {
    it('accepts one connected, rendered target fully inside the viewport', () => {
      appendTarget(TOUR_ANCHORS.mode);

      expect(isTourTargetVisible('[data-tour-anchor="mode-controls"]')).toBe(true);
    });

    it('rejects missing, duplicate, zero-sized, and clipped targets', () => {
      const selector = '[data-tour-anchor="mode-controls"]';

      expect(isTourTargetVisible(selector)).toBe(false);

      appendTarget(TOUR_ANCHORS.mode, new DOMRect(100, 100, 0, 64));
      expect(isTourTargetVisible(selector)).toBe(false);

      document.body.replaceChildren();
      appendTarget(TOUR_ANCHORS.mode, new DOMRect(-1, 100, 240, 64));
      expect(isTourTargetVisible(selector)).toBe(false);

      document.body.replaceChildren();
      appendTarget(TOUR_ANCHORS.mode);
      appendTarget(TOUR_ANCHORS.mode);
      expect(isTourTargetVisible(selector)).toBe(false);
    });

    it('rejects targets hidden by their own styles or an inaccessible ancestor', () => {
      const selector = '[data-tour-anchor="mode-controls"]';
      const hiddenTarget = appendTarget(TOUR_ANCHORS.mode);
      hiddenTarget.style.visibility = 'hidden';

      expect(isTourTargetVisible(selector)).toBe(false);

      document.body.replaceChildren();
      const hiddenContainer = document.createElement('div');
      hiddenContainer.setAttribute('aria-hidden', 'true');
      document.body.append(hiddenContainer);
      const nestedTarget = appendTarget(TOUR_ANCHORS.mode);
      hiddenContainer.append(nestedTarget);

      expect(isTourTargetVisible(selector)).toBe(false);

      hiddenContainer.removeAttribute('aria-hidden');
      hiddenContainer.setAttribute('inert', '');
      expect(isTourTargetVisible(selector)).toBe(false);
    });
  });

  it('builds the five desktop moments in their intended order and placements', () => {
    appendAllTargets();

    const steps = createTourSteps((key) => key, false, false);

    expect(steps).toEqual([
      expect.objectContaining({
        id: 'mode',
        target: '[data-tour-anchor="mode-controls"]',
        placement: 'bottom',
        title: 'com_ui_tour_mode_title',
        content: 'com_ui_tour_mode_description',
      }),
      expect.objectContaining({
        id: 'navigation',
        target: '[data-tour-anchor="navigation"]',
        placement: 'right',
        title: 'com_ui_tour_navigation_title',
        content: 'com_ui_tour_navigation_description',
      }),
      expect.objectContaining({
        id: 'composer',
        target: '[data-tour-anchor="composer"]',
        placement: 'top',
        title: 'com_ui_tour_composer_title',
        content: 'com_ui_tour_composer_description',
      }),
      expect.objectContaining({
        id: 'workspace',
        target: '#attach-file-menu-button',
        spotlightTarget: '#attach-file-menu',
        placement: 'left-end',
        title: 'com_ui_tour_workspace_title',
        content: 'com_ui_tour_workspace_description',
      }),
      expect.objectContaining({
        id: 'help',
        target: '[data-tour-anchor="help"]',
        placement: 'top-end',
        title: 'com_ui_tour_help_title',
        content: 'com_ui_tour_help_description',
      }),
    ]);
  });

  it('uses compact copy, centers missing anchors, and keeps the real menu at 650px', () => {
    appendTarget(TOUR_ANCHORS.mode);

    const steps = createTourSteps((key) => key, true, false);

    expect(steps[0]).toEqual(
      expect.objectContaining({
        content: 'com_ui_tour_mode_compact',
        target: '[data-tour-anchor="mode-controls"]',
      }),
    );
    expect(steps[1]).toEqual(
      expect.objectContaining({
        content: 'com_ui_tour_navigation_compact',
        placement: 'center',
        target: 'body',
      }),
    );
    expect(steps[3]).toEqual(
      expect.objectContaining({
        id: 'workspace',
        floatingOptions: {
          flipOptions: false,
          hideArrow: true,
          shiftOptions: { padding: 16 },
        },
        placement: 'bottom-start',
        spotlightTarget: '#attach-file-menu',
        target: '#attach-file-menu',
      }),
    );
    expect(steps[3]).toHaveProperty('before');
    expect(steps[3]).toHaveProperty('after');
  });

  it('centers composer and workspace moments at very short desktop heights', () => {
    appendAllTargets();

    const steps = createTourSteps((key) => key, true, true);

    expect(steps[2]).toEqual(
      expect.objectContaining({ id: 'composer', placement: 'center', target: 'body' }),
    );
    expect(steps[3]).toEqual(
      expect.objectContaining({ id: 'workspace', placement: 'center', target: 'body' }),
    );
    expect(steps[3]).not.toHaveProperty('before');
    expect(steps[3]).not.toHaveProperty('after');
    expect(getRequiredTourTargets(true)).toEqual([
      '[data-tour-anchor="mode-controls"]',
      '[data-tour-anchor="navigation"]',
      '[data-tour-anchor="help"]',
    ]);
  });

  it('requires only targets that exist before the dynamic composer menu opens', () => {
    expect(getRequiredTourTargets(false)).toEqual([
      '[data-tour-anchor="mode-controls"]',
      '[data-tour-anchor="navigation"]',
      '[data-tour-anchor="composer"]',
      '[data-tour-anchor="help"]',
    ]);
  });
});
