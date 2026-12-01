import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContentTypes } from 'librechat-data-provider';
import type { EventSubmission, TContentData, TMessage } from 'librechat-data-provider';
import useContentHandler from '../useContentHandler';

describe('useContentHandler', () => {
  it('replaces the optimistic response and attaches streamed content to the latest user message', () => {
    const serverUserMessage = {
      messageId: 'server-user',
      parentMessageId: 'root',
      isCreatedByUser: true,
      text: 'Search the web',
    } as TMessage;
    const optimisticResponse = {
      messageId: 'server-user_',
      parentMessageId: serverUserMessage.messageId,
      isCreatedByUser: false,
      text: '',
      content: [],
    } as TMessage;
    const setMessages = jest.fn();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () =>
        useContentHandler({
          setMessages,
          getMessages: () => [serverUserMessage, optimisticResponse],
        }),
      { wrapper },
    );

    act(() => {
      result.current.contentHandler({
        data: {
          type: ContentTypes.TEXT,
          [ContentTypes.TEXT]: 'Search complete',
          messageId: 'server-response',
          conversationId: 'conversation-1',
          thread_id: 'thread-1',
          index: 0,
        } as TContentData,
        submission: {
          initialResponse: optimisticResponse,
          userMessage: {
            ...serverUserMessage,
            messageId: 'optimistic-user',
          },
        } as EventSubmission,
      });
    });

    const messages = setMessages.mock.calls.at(-1)?.[0] as TMessage[];
    expect(messages.map((item) => item.messageId)).toEqual([
      serverUserMessage.messageId,
      'server-response',
    ]);
    expect(messages[1]).toMatchObject({
      parentMessageId: serverUserMessage.messageId,
      content: [
        {
          type: ContentTypes.TEXT,
          [ContentTypes.TEXT]: { value: 'Search complete' },
        },
      ],
    });
  });
});
