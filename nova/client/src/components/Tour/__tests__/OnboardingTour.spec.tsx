import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactElement, ReactNode } from 'react';
import OnboardingTour from '../OnboardingTour';
import { TOUR_ANCHORS } from '../tourSteps';

interface MockJoyrideEvent {
  status: string;
  type: string;
}

interface MockJoyrideStep {
  after?: () => void;
  before?: () => Promise<void>;
  content: ReactNode;
  id?: string;
  placement?: string;
  spotlightTarget?: string | HTMLElement;
  target: string | HTMLElement;
  title?: ReactNode;
}

interface MockJoyrideProps {
  continuous?: boolean;
  floatingOptions?: {
    flipOptions?: { padding?: number };
    shiftOptions?: { crossAxis?: boolean; padding?: number };
  };
  locale?: {
    back?: ReactNode;
    close?: ReactNode;
    last?: ReactNode;
    next?: ReactNode;
    skip?: ReactNode;
  };
  onEvent?: (event: MockJoyrideEvent) => void;
  options?: {
    blockTargetInteraction?: boolean;
    closeButtonAction?: string;
    dismissKeyAction?: boolean | string;
    overlayClickAction?: boolean | string;
    scrollDuration?: number;
    skipScroll?: boolean;
    targetWaitTimeout?: number;
    width?: number;
  };
  run?: boolean;
  steps: MockJoyrideStep[];
  tooltipComponent?: React.ComponentType;
}

let mockJoyrideProps: MockJoyrideProps | null = null;
const mockSkip = jest.fn();

jest.mock('react-joyride', () => ({
  EVENTS: {
    ERROR: 'error',
    TARGET_NOT_FOUND: 'error:target_not_found',
    TOUR_END: 'tour:end',
  },
  STATUS: {
    FINISHED: 'finished',
  },
  useJoyride: (props: MockJoyrideProps) => {
    mockJoyrideProps = props;
    return {
      controls: { skip: mockSkip },
      Tour: null,
    };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const appendAllTargets = () => {
  Object.values(TOUR_ANCHORS).forEach((anchor) => {
    const element = document.createElement('div');
    element.setAttribute('data-tour-anchor', anchor);
    jest.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 240, 64));
    document.body.append(element);
  });
};

const getJoyrideProps = (): MockJoyrideProps => {
  if (!mockJoyrideProps) {
    throw new Error('Expected useJoyride to receive tour props');
  }

  return mockJoyrideProps;
};

const emitJoyrideEvent = (event: MockJoyrideEvent) => {
  const onEvent = getJoyrideProps().onEvent;
  if (!onEvent) {
    throw new Error('Expected the Joyride event adapter to be configured');
  }

  act(() => onEvent(event));
};

const renderTour = (
  overrides: Partial<React.ComponentProps<typeof OnboardingTour>> = {},
): ReactElement => (
  <MemoryRouter>
    <OnboardingTour
      compactHeight={false}
      onAbort={jest.fn()}
      onComposerMenuOpenChange={jest.fn()}
      onFinish={jest.fn()}
      prefersReducedMotion={false}
      veryShortHeight={false}
      {...overrides}
    />
  </MemoryRouter>
);

describe('OnboardingTour Joyride v3 adapter', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1080 });
    mockJoyrideProps = null;
    mockSkip.mockClear();
    appendAllTargets();
  });

  it('configures an uncontrolled, interaction-safe five-step tour', () => {
    render(renderTour());

    const props = getJoyrideProps();
    expect(props.run).toBe(true);
    expect(props.continuous).toBe(true);
    expect(props.steps).toHaveLength(5);
    expect(props.steps.map((step) => step.id)).toEqual([
      'mode',
      'navigation',
      'composer',
      'workspace',
      'help',
    ]);
    expect(props.options).toEqual(
      expect.objectContaining({
        blockTargetInteraction: true,
        closeButtonAction: 'skip',
        dismissKeyAction: false,
        overlayClickAction: false,
        skipScroll: false,
        targetWaitTimeout: 1500,
        width: 400,
      }),
    );
    expect(props.floatingOptions).toEqual({
      flipOptions: { padding: 16 },
      shiftOptions: { crossAxis: true, padding: 16 },
    });
    expect(props.locale).toEqual({
      back: 'com_ui_back',
      close: 'com_ui_close',
      last: 'com_ui_done',
      next: 'com_ui_next',
      skip: 'com_ui_skip',
    });
  });

  it('maps only a finished tour to the completed receipt outcome', () => {
    const onFinish = jest.fn();
    render(renderTour({ onFinish }));

    emitJoyrideEvent({ type: 'tour:end', status: 'finished' });
    emitJoyrideEvent({ type: 'tour:end', status: 'skipped' });

    expect(onFinish).toHaveBeenNthCalledWith(1, 'completed');
    expect(onFinish).toHaveBeenNthCalledWith(2, 'dismissed');
  });

  it('aborts without recording an outcome when Joyride loses a target', () => {
    const onAbort = jest.fn();
    const onFinish = jest.fn();
    render(renderTour({ onAbort, onFinish }));

    emitJoyrideEvent({ type: 'error:target_not_found', status: 'running' });

    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('aborts without recording an outcome when a step preparation hook fails', () => {
    const onAbort = jest.fn();
    const onFinish = jest.fn();
    render(renderTour({ onAbort, onFinish }));

    emitJoyrideEvent({ type: 'error', status: 'running' });

    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('opens the real composer menu for step four and clears it afterward', async () => {
    const onComposerMenuOpenChange = jest.fn();
    render(renderTour({ onComposerMenuOpenChange }));
    const workspaceStep = getJoyrideProps().steps[3];
    const menu = document.createElement('div');
    menu.id = 'attach-file-menu';
    jest.spyOn(menu, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 360, 240));
    document.body.append(menu);

    await workspaceStep.before?.();
    workspaceStep.after?.();

    expect(workspaceStep.target).toBe('#attach-file-menu-button');
    expect(workspaceStep.spotlightTarget).toBe('#attach-file-menu');
    expect(onComposerMenuOpenChange).toHaveBeenNthCalledWith(1, true);
    expect(onComposerMenuOpenChange).toHaveBeenNthCalledWith(2, false);
  });

  it('clears the forced composer menu when the tour unmounts', () => {
    const onComposerMenuOpenChange = jest.fn();
    const view = render(renderTour({ onComposerMenuOpenChange }));

    view.unmount();

    expect(onComposerMenuOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('ignores step events that are not terminal', () => {
    const onAbort = jest.fn();
    const onFinish = jest.fn();
    render(renderTour({ onAbort, onFinish }));

    emitJoyrideEvent({ type: 'step:after', status: 'running' });

    expect(onAbort).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('scopes Escape to the active tour and asks Joyride to skip', () => {
    render(renderTour());

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(mockSkip).toHaveBeenCalledTimes(1);
  });

  it('uses compact, reduced-motion options at the shortest supported height', () => {
    render(renderTour({ compactHeight: true, prefersReducedMotion: true, veryShortHeight: true }));

    expect(getJoyrideProps().options).toEqual(
      expect.objectContaining({
        scrollDuration: 0,
        skipScroll: true,
        width: 360,
      }),
    );
  });
});
