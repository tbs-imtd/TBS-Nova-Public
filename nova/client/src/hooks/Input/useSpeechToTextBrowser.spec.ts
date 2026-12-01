jest.mock('recoil', () => ({
  useRecoilState: jest.fn(),
}));

import { act, renderHook } from '@testing-library/react';
import { useRecoilState } from 'recoil';
import SpeechRecognition, { useSpeechRecognition } from 'react-speech-recognition';
import { useToastContext } from '@librechat/client';
import { useGetCustomConfigSpeechQuery } from 'librechat-data-provider/react-query';
import useGetAudioSettings from './useGetAudioSettings';
import useSpeechToTextBrowser, { requestBrowserMicrophoneAccess } from './useSpeechToTextBrowser';

jest.mock('@librechat/client', () => ({
  useToastContext: jest.fn(),
}));

jest.mock('react-speech-recognition', () => ({
  __esModule: true,
  default: {
    startListening: jest.fn(),
    stopListening: jest.fn(),
  },
  useSpeechRecognition: jest.fn(),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useGetCustomConfigSpeechQuery: jest.fn(),
}));

jest.mock('./useGetAudioSettings', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/store', () => ({
  autoSendText: 'autoSendText',
  languageSTT: 'languageSTT',
  autoTranscribeAudio: 'autoTranscribeAudio',
}));

describe('requestBrowserMicrophoneAccess', () => {
  it('returns granted and stops acquired tracks', async () => {
    const stop = jest.fn();
    const getUserMedia = jest.fn().mockResolvedValue({
      getTracks: () => [{ stop }],
    });

    await expect(
      requestBrowserMicrophoneAccess({
        getUserMedia,
      } as unknown as MediaDevices),
    ).resolves.toBe('granted');
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('maps permission failures to permission_denied', async () => {
    const getUserMedia = jest.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));

    await expect(
      requestBrowserMicrophoneAccess({
        getUserMedia,
      } as unknown as MediaDevices),
    ).resolves.toBe('permission_denied');
  });
});

describe('useSpeechToTextBrowser', () => {
  const showToast = jest.fn();
  const setText = jest.fn();
  const onTranscriptionComplete = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useToastContext as jest.Mock).mockReturnValue({ showToast });
    (useGetAudioSettings as jest.Mock).mockReturnValue({ speechToTextEndpoint: 'browser' });
    (useGetCustomConfigSpeechQuery as jest.Mock).mockReturnValue({ data: { sttExternal: true } });
    (useSpeechRecognition as jest.Mock).mockReturnValue({
      listening: false,
      finalTranscript: '',
      resetTranscript: jest.fn(),
      interimTranscript: '',
      isMicrophoneAvailable: false,
      browserSupportsSpeechRecognition: true,
    });
    (useRecoilState as jest.Mock)
      .mockReturnValueOnce([-1, jest.fn()])
      .mockReturnValueOnce(['en-US', jest.fn()])
      .mockReturnValueOnce([false, jest.fn()]);
  });

  it('requests microphone access before starting browser speech recognition', async () => {
    const getUserMedia = jest.fn().mockResolvedValue({
      getTracks: () => [{ stop: jest.fn() }],
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const { result } = renderHook(() => useSpeechToTextBrowser(setText, onTranscriptionComplete));

    await act(async () => {
      await result.current.startRecording();
    });

    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(SpeechRecognition.startListening).toHaveBeenCalledWith({
      language: 'en-US',
      continuous: false,
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('shows a permission toast when the browser denies microphone access', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    });

    const { result } = renderHook(() => useSpeechToTextBrowser(setText, onTranscriptionComplete));

    await act(async () => {
      await result.current.startRecording();
    });

    expect(SpeechRecognition.startListening).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({
      message: 'com_ui_stt_microphone_permission',
      status: 'error',
    });
  });
});
