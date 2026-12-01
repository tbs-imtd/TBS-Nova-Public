import { useState, useEffect, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import type { VoiceOption } from '~/common';
import store from '~/store';

const getNormalizedVoiceLanguage = (lang?: string | null) =>
  (lang ?? '').toLowerCase().replace('_', '-');

const getBaseLanguage = (lang?: string | null) => getNormalizedVoiceLanguage(lang).split('-')[0];

export const getSpeechSynthesisLang = (lang?: string | null) => {
  const normalizedLang = getNormalizedVoiceLanguage(lang);
  return normalizedLang || 'en-US';
};

export const getPreferredBrowserVoice = ({
  voiceName,
  voices,
  lang,
}: {
  voiceName?: string | null;
  voices: SpeechSynthesisVoice[];
  lang?: string | null;
}) => {
  const normalizedLang = getNormalizedVoiceLanguage(lang);
  const baseLang = getBaseLanguage(normalizedLang);
  const selectedVoice = voices.find((voice) => voice.name === voiceName);
  const isVoiceCompatible = (voice?: SpeechSynthesisVoice | null) => {
    if (!voice) {
      return false;
    }

    const voiceLang = getNormalizedVoiceLanguage(voice.lang);
    return voiceLang === normalizedLang || getBaseLanguage(voiceLang) === baseLang;
  };

  if (isVoiceCompatible(selectedVoice)) {
    return selectedVoice ?? null;
  }

  const matchingVoice =
    voices.find((voice) => getNormalizedVoiceLanguage(voice.lang) === normalizedLang) ??
    voices.find((voice) => getBaseLanguage(voice.lang) === baseLang);

  if (matchingVoice) {
    return matchingVoice;
  }

  return selectedVoice ?? voices[0] ?? null;
};

function useTextToSpeechBrowser({
  setIsSpeaking,
}: {
  setIsSpeaking: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const voiceName = useRecoilValue(store.voice);
  const lang = useRecoilValue(store.lang);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const cloudBrowserVoices = useRecoilValue(store.cloudBrowserVoices);
  const [isSpeechSynthesisSupported, setIsSpeechSynthesisSupported] = useState(true);

  const updateVoices = useCallback(() => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) {
      setIsSpeechSynthesisSupported(false);
      return;
    }

    try {
      const availableVoices = synth.getVoices();
      if (!Array.isArray(availableVoices)) {
        console.error('getVoices() did not return an array');
        return;
      }

      const filteredVoices = availableVoices.filter(
        (v) => cloudBrowserVoices || v.localService === true,
      );
      const voiceOptions: VoiceOption[] = filteredVoices.map((v) => ({
        value: v.name,
        label: v.name,
      }));

      setVoices(voiceOptions);
    } catch (error) {
      console.error('Error updating voices:', error);
      setIsSpeechSynthesisSupported(false);
    }
  }, [cloudBrowserVoices]);

  useEffect(() => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    if (!synth) {
      setIsSpeechSynthesisSupported(false);
      return;
    }

    try {
      if (synth.getVoices().length) {
        updateVoices();
      } else {
        synth.onvoiceschanged = updateVoices;
      }
    } catch (error) {
      console.error('Error in useEffect:', error);
      setIsSpeechSynthesisSupported(false);
    }

    return () => {
      if (synth.onvoiceschanged) {
        synth.onvoiceschanged = null;
      }
    };
  }, [updateVoices]);

  const generateSpeechLocal = (text: string) => {
    if (!isSpeechSynthesisSupported) {
      console.warn('Speech synthesis is not supported');
      return;
    }

    const synth = window.speechSynthesis;
    const availableVoices = synth
      .getVoices()
      .filter((voice) => cloudBrowserVoices || voice.localService === true);
    const voice = getPreferredBrowserVoice({
      voiceName,
      voices: availableVoices,
      lang,
    });

    if (!voice) {
      console.warn('No compatible speech synthesis voice found');
      return;
    }

    try {
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = getSpeechSynthesisLang(voice.lang || lang);
      utterance.voice = voice;
      utterance.onend = () => {
        setIsSpeaking(false);
      };
      utterance.onerror = (event) => {
        if (event.error === 'interrupted' || event.error === 'canceled') {
          setIsSpeaking(false);
          return;
        }

        console.error('Speech synthesis error:', event);
        setIsSpeaking(false);
      };
      setIsSpeaking(true);
      synth.speak(utterance);
    } catch (error) {
      console.error('Error generating speech:', error);
      setIsSpeaking(false);
    }
  };

  const cancelSpeechLocal = () => {
    if (!isSpeechSynthesisSupported) {
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch (error) {
      console.error('Error cancelling speech:', error);
    } finally {
      setIsSpeaking(false);
    }
  };

  return { generateSpeechLocal, cancelSpeechLocal, voices, isSpeechSynthesisSupported };
}

export default useTextToSpeechBrowser;
