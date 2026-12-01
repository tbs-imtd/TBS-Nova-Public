jest.mock('recoil', () => {
  const originalModule = jest.requireActual('recoil');
  return {
    ...originalModule,
    useRecoilValue: jest.fn(),
    useSetRecoilState: jest.fn(),
  };
});

jest.mock('~/store', () => ({
  latestMessageFamily: jest.fn(() => 'latest-message-atom'),
  autoSendPrompts: 'auto-send-prompts-atom',
  activePromptByIndex: jest.fn(() => 'active-prompt-atom'),
}));

import { renderHook } from '@testing-library/react';
import { Constants, EModelEndpoint } from 'librechat-data-provider';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import useSubmitMessage from './useSubmitMessage';
import { useChatContext, useChatFormContext, useAddedChatContext } from '~/Providers';
import { useAuthContext } from '~/hooks/AuthContext';
import store from '~/store';

jest.mock('~/Providers', () => ({
  useChatContext: jest.fn(),
  useChatFormContext: jest.fn(),
  useAddedChatContext: jest.fn(),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: jest.fn(),
}));

jest.mock('~/hooks/Messages/useLatestMessage', () => ({
  useLatestMessage: jest.fn(() => null),
}));

describe('useSubmitMessage', () => {
  const mockAsk = jest.fn();
  const mockReset = jest.fn();
  const mockSetMessages = jest.fn();
  const mockSetActivePrompt = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useAuthContext as jest.Mock).mockReturnValue({
      user: { name: 'Nova User' },
    });
    (useChatFormContext as jest.Mock).mockReturnValue({
      reset: mockReset,
      getValues: jest.fn(() => ''),
    });
    (useAddedChatContext as jest.Mock).mockReturnValue({
      conversation: {
        endpoint: EModelEndpoint.agents,
        agent_id: '',
        model: 'gpt-5-mini',
      },
    });
    (useChatContext as jest.Mock).mockReturnValue({
      ask: mockAsk,
      conversation: {
        endpoint: EModelEndpoint.agents,
        agent_id: '',
        model: 'gpt-5-mini',
      },
      index: 0,
      getMessages: jest.fn(() => []),
      setMessages: mockSetMessages,
    });
    (useRecoilValue as jest.Mock).mockImplementation((atom) => {
      if (atom === store.autoSendPrompts) {
        return false;
      }

      return null;
    });
    (useSetRecoilState as jest.Mock).mockReturnValue(mockSetActivePrompt);
    Object.defineProperty(window, 'requestAnimationFrame', {
      writable: true,
      value: (callback: FrameRequestCallback) => {
        callback(0);
        return 1;
      },
    });
    jest.spyOn(document, 'getElementById').mockReturnValue({
      focus: jest.fn(),
    } as unknown as HTMLElement);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('normalizes invalid agents conversations before submitting', () => {
    const { result } = renderHook(() => useSubmitMessage());

    result.current.submitMessage({ text: 'Hello Nova' });

    expect(mockAsk).toHaveBeenCalledWith(
      { text: 'Hello Nova' },
      expect.objectContaining({
        addedConvo: expect.objectContaining({
          endpoint: EModelEndpoint.agents,
          agent_id: Constants.EPHEMERAL_AGENT_ID,
        }),
        conversationOverride: expect.objectContaining({
          endpoint: EModelEndpoint.agents,
          agent_id: Constants.EPHEMERAL_AGENT_ID,
        }),
      }),
    );
  });
});
