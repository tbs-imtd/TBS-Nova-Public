import React from 'react';
import { RecoilRoot } from 'recoil';
import { render, screen } from '@testing-library/react';
import type { TConversation, TMessage } from 'librechat-data-provider';
import HoverButtons from '../HoverButtons';
import store from '~/store';

jest.mock('~/hooks', () => ({
  useGenerationsByLatest: () => ({
    hideEditButton: true,
    regenerateEnabled: false,
    continueSupported: false,
    forkingSupported: false,
    isEditableEndpoint: false,
  }),
  useLocalize: () => (key: string) => {
    if (key === 'com_ui_tokens') {
      return 'tokens';
    }
    if (key === 'com_ui_usage_credits') {
      return 'credits';
    }
    return key;
  },
}));

jest.mock('~/components/Conversations', () => ({
  Fork: () => null,
}));

jest.mock('../MessageAudio', () => () => null);

const conversation = {
  conversationId: 'conversation-1',
  endpoint: 'azureOpenAI',
  model: 'gpt-5.6-terra',
} as TConversation;

function renderFooter(message: TMessage) {
  render(
    <RecoilRoot
      initializeState={({ set }) => {
        set(store.textToSpeech, false);
        set(store.showMessageUsageCost, false);
      }}
    >
      <HoverButtons
        index={0}
        isEditing={false}
        enterEdit={jest.fn()}
        copyToClipboard={jest.fn()}
        conversation={conversation}
        isSubmitting={false}
        message={message}
        regenerate={jest.fn()}
        handleContinue={jest.fn()}
        latestMessageId={message.messageId}
        isLast={true}
      />
    </RecoilRoot>,
  );
}

function createMessage(overrides: Partial<TMessage> = {}): TMessage {
  return {
    messageId: 'research-response',
    parentMessageId: 'research-request',
    conversationId: conversation.conversationId,
    text: 'Completed report',
    isCreatedByUser: false,
    ...overrides,
  } as TMessage;
}

describe('Deep Research message token usage', () => {
  it('shows total provider usage even when per-message credits are disabled', () => {
    renderFooter(
      createMessage({
        tokenCount: 300,
        metadata: {
          deepResearch: { researchKind: 'unclassified_web' },
          usage: {
            input: 600,
            output: 300,
            cacheRead: 400,
            cacheWrite: 0,
          },
        },
      }),
    );

    expect(screen.getByText('1.3K tokens')).toBeInTheDocument();
  });

  it('falls back to the response token count when provider usage is unavailable', () => {
    renderFooter(
      createMessage({
        tokenCount: 300,
        metadata: {
          deepResearch: { researchKind: 'unclassified_web' },
        },
      }),
    );

    expect(screen.getByText('300 tokens')).toBeInTheDocument();
  });

  it('does not add a token label to ordinary assistant messages', () => {
    renderFooter(
      createMessage({
        tokenCount: 300,
        metadata: {
          usage: {
            input: 600,
            output: 300,
            cacheRead: 400,
            cacheWrite: 0,
          },
        },
      }),
    );

    expect(screen.queryByText(/tokens$/)).toBeNull();
  });
});
