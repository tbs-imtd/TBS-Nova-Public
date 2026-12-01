import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { QueryKeys } from 'librechat-data-provider';
import type { InfiniteData } from '@tanstack/react-query';
import type { ConversationListResponse, TConversation } from 'librechat-data-provider';
import useUpdateTagsInConvo from './useUpdateTagsInConvo';

describe('useUpdateTagsInConvo', () => {
  it('updates every parameterized conversation-list cache without requiring a detail cache', () => {
    const queryClient = new QueryClient();
    const conversation = {
      conversationId: 'convo-1',
      title: 'Budget planning',
      tags: [],
    } as TConversation;
    const listData: InfiniteData<ConversationListResponse> = {
      pages: [{ conversations: [conversation], nextCursor: null }],
      pageParams: [undefined],
    };
    const defaultListKey = [QueryKeys.allConversations, { search: undefined }];
    const searchListKey = [QueryKeys.allConversations, { search: 'budget' }];

    queryClient.setQueryData(defaultListKey, listData);
    queryClient.setQueryData(searchListKey, listData);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateTagsInConvo(), { wrapper });

    act(() => {
      result.current.updateTagsInConversation('convo-1', ['PMA']);
    });

    expect(
      queryClient.getQueryData<InfiniteData<ConversationListResponse>>(defaultListKey)?.pages[0]
        .conversations[0].tags,
    ).toEqual(['PMA']);
    expect(
      queryClient.getQueryData<InfiniteData<ConversationListResponse>>(searchListKey)?.pages[0]
        .conversations[0].tags,
    ).toEqual(['PMA']);
  });

  it('renames a tag in list caches and matching conversation detail caches', () => {
    const queryClient = new QueryClient();
    const taggedConversation = {
      conversationId: 'convo-1',
      title: 'Budget planning',
      tags: ['Research', 'PMA'],
    } as TConversation;
    const otherConversation = {
      conversationId: 'convo-2',
      title: 'Status update',
      tags: ['PMA'],
    } as TConversation;
    const listData: InfiniteData<ConversationListResponse> = {
      pages: [{ conversations: [taggedConversation, otherConversation], nextCursor: null }],
      pageParams: [undefined],
    };
    const defaultListKey = [QueryKeys.allConversations, { search: undefined }];
    const searchListKey = [QueryKeys.allConversations, { search: 'budget' }];

    queryClient.setQueryData(defaultListKey, listData);
    queryClient.setQueryData(searchListKey, listData);
    queryClient.setQueryData([QueryKeys.conversation, 'convo-1'], taggedConversation);
    queryClient.setQueryData([QueryKeys.conversation, 'convo-2'], otherConversation);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useUpdateTagsInConvo(), { wrapper });

    act(() => {
      result.current.replaceTagsInAllConversations('Research', 'Policy');
    });

    expect(
      queryClient.getQueryData<InfiniteData<ConversationListResponse>>(defaultListKey)?.pages[0]
        .conversations[0].tags,
    ).toEqual(['Policy', 'PMA']);
    expect(
      queryClient.getQueryData<InfiniteData<ConversationListResponse>>(searchListKey)?.pages[0]
        .conversations[0].tags,
    ).toEqual(['Policy', 'PMA']);
    expect(
      queryClient.getQueryData<InfiniteData<ConversationListResponse>>(defaultListKey)?.pages[0]
        .conversations[1].tags,
    ).toEqual(['PMA']);
    expect(
      queryClient.getQueryData<TConversation>([QueryKeys.conversation, 'convo-1'])?.tags,
    ).toEqual(['Policy', 'PMA']);
    expect(
      queryClient.getQueryData<TConversation>([QueryKeys.conversation, 'convo-2'])?.tags,
    ).toEqual(['PMA']);
  });
});
