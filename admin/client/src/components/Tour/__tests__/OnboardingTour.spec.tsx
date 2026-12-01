import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import OnboardingTour from '../OnboardingTour';
import store from '~/store';
import { STATUS } from 'react-joyride';

let latestJoyrideProps: any = null;

jest.mock('react-joyride', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    __esModule: true,
    default: (props: any) => {
      latestJoyrideProps = props;
      return <div data-testid="joyride" />;
    },
    EVENTS: {
      STEP_AFTER: 'step:after',
      TARGET_NOT_FOUND: 'target:not_found',
    },
    STATUS: {
      FINISHED: 'finished',
      SKIPPED: 'skipped',
    },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('OnboardingTour', () => {
  beforeEach(() => {
    latestJoyrideProps = null;
    localStorage.clear();
  });

  it('starts the tour when show is set and records localStorage', async () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.tourState.show, true)}>
        <OnboardingTour />
      </RecoilRoot>,
    );

    await waitFor(() => expect(latestJoyrideProps?.run).toBe(true));
    expect(localStorage.getItem('hasSeenNovaOnboardingTour')).toBe('true');
  });

  it('stops the tour after a finish callback', async () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.tourState.show, true)}>
        <OnboardingTour />
      </RecoilRoot>,
    );

    await waitFor(() => expect(latestJoyrideProps?.run).toBe(true));

    act(() => {
      latestJoyrideProps.callback({ status: STATUS.FINISHED } as any);
    });

    await waitFor(() => expect(latestJoyrideProps?.run).toBe(false));
  });

  it('keeps help guidance on the stable account-menu step', async () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.tourState.show, true)}>
        <OnboardingTour />
      </RecoilRoot>,
    );

    await waitFor(() => expect(latestJoyrideProps?.run).toBe(true));

    expect(latestJoyrideProps.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: '[data-tour="account-menu"]',
          content: 'com_ui_tour_account_menu',
        }),
      ]),
    );
    expect(latestJoyrideProps.steps).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: '[data-tour="help-menu"]',
        }),
      ]),
    );
  });
});
