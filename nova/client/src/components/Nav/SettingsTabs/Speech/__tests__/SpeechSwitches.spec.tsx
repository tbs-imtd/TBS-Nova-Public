import React from 'react';
import '@testing-library/jest-dom/extend-expect';
import { RecoilRoot } from 'recoil';
import { render, fireEvent } from 'test/layout-test-utils';
import {
  AutomaticPlaybackSwitch,
  CloudBrowserVoicesSwitch,
  TextToSpeechSwitch,
  CacheTTSSwitch,
} from '../TTS';
import { AutoTranscribeAudioSwitch, SpeechToTextSwitch } from '../STT';

type SwitchComponent = React.ComponentType<{ onCheckedChange?: (value: boolean) => void }>;

/** Each switch starts from its store default, so the first click reports the opposite value. */
const switches: Array<[testId: string, Component: SwitchComponent, toggledValue: boolean]> = [
  ['CacheTTS', CacheTTSSwitch, false],
  ['TextToSpeech', TextToSpeechSwitch, false],
  ['AutomaticPlayback', AutomaticPlaybackSwitch, true],
  ['CloudBrowserVoices', CloudBrowserVoicesSwitch, true],
  ['SpeechToText', SpeechToTextSwitch, false],
  ['AutoTranscribeAudio', AutoTranscribeAudioSwitch, true],
];

describe.each(switches)('%s switch', (testId, Component, toggledValue) => {
  /** Toggles persist to localStorage; a stored 'off' parent would disable dependent switches. */
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders correctly', () => {
    const { getByTestId } = render(
      <RecoilRoot>
        <Component />
      </RecoilRoot>,
    );

    expect(getByTestId(testId)).toBeInTheDocument();
  });

  it('calls onCheckedChange when the switch is toggled', () => {
    const onCheckedChange = jest.fn();
    const { getByTestId } = render(
      <RecoilRoot>
        <Component onCheckedChange={onCheckedChange} />
      </RecoilRoot>,
    );
    fireEvent.click(getByTestId(testId));

    expect(onCheckedChange).toHaveBeenCalledWith(toggledValue);
  });
});
