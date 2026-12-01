import {
  getPreferredBrowserVoice,
  getSpeechSynthesisLang,
} from '~/hooks/Input/useTextToSpeechBrowser';

const createVoice = (name: string, lang: string): SpeechSynthesisVoice =>
  ({
    default: false,
    lang,
    localService: true,
    name,
    voiceURI: name,
  }) as SpeechSynthesisVoice;

describe('useTextToSpeechBrowser helpers', () => {
  it('prefers a language-matching browser voice when the selected voice does not match', () => {
    const englishVoice = createVoice('English Voice', 'en-US');
    const frenchVoice = createVoice('French Voice', 'fr-CA');

    expect(
      getPreferredBrowserVoice({
        voiceName: 'English Voice',
        voices: [englishVoice, frenchVoice],
        lang: 'fr-CA',
      }),
    ).toBe(frenchVoice);
  });

  it('returns a fallback synthesis lang when none is provided', () => {
    expect(getSpeechSynthesisLang(undefined)).toBe('en-US');
  });
});
