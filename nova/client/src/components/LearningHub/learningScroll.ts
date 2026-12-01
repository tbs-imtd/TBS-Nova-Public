type LearningScrollOptions = {
  behavior?: ScrollBehavior;
  block?: 'nearest' | 'start';
};

const getScrollMargin = (
  element: HTMLElement,
  property: 'scrollMarginBottom' | 'scrollMarginTop',
): number => {
  const margin = Number.parseFloat(window.getComputedStyle(element)[property]);
  return Number.isFinite(margin) ? margin : 0;
};

export const scrollLearningElementIntoView = (
  element: HTMLElement,
  { behavior = 'smooth', block = 'start' }: LearningScrollOptions = {},
): void => {
  const container = element.closest<HTMLElement>('[data-learning-scroll-container]');
  if (!container) {
    element.scrollIntoView?.({ behavior, block });
    return;
  }

  const containerRect = container.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const marginTop = getScrollMargin(element, 'scrollMarginTop');

  if (block === 'start' || elementRect.top - marginTop < containerRect.top) {
    container.scrollTo({
      top: Math.max(0, container.scrollTop + elementRect.top - containerRect.top - marginTop),
      behavior,
    });
    return;
  }

  const marginBottom = getScrollMargin(element, 'scrollMarginBottom');
  if (elementRect.bottom + marginBottom <= containerRect.bottom) {
    return;
  }

  container.scrollTo({
    top: container.scrollTop + elementRect.bottom - containerRect.bottom + marginBottom,
    behavior,
  });
};
