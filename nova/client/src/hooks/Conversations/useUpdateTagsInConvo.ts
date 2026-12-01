import { useQueryClient } from '@tanstack/react-query';
import { QueryKeys } from 'librechat-data-provider';
import type { ConversationListResponse } from 'librechat-data-provider';
import type { InfiniteData } from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import { updateConvoInAllQueries } from '~/utils';

const useUpdateTagsInConvo = () => {
  const queryClient = useQueryClient();

  // Update the queryClient cache with the new tag when a new tag is added/removed to a conversation
  const updateTagsInConversation = (conversationId: string, tags: string[]) => {
    queryClient.setQueryData<t.TConversation>(
      [QueryKeys.conversation, conversationId],
      (conversation) => (conversation ? { ...conversation, tags } : conversation),
    );
    updateConvoInAllQueries(queryClient, conversationId, (conversation) => ({
      ...conversation,
      tags,
    }));
  };

  // update the tag to newTag in all conversations when a tag is updated to a newTag
  // The difference with updateTagsInConversation is that it adds or removes tags for a specific conversation,
  // whereas this function is for changing the title of a specific tag.
  const replaceTagsInAllConversations = (tag: string, newTag: string) => {
    const conversationIdsWithTag: string[] = [];
    const queries = queryClient
      .getQueryCache()
      .findAll([QueryKeys.allConversations], { exact: false });

    for (const query of queries) {
      const data = queryClient.getQueryData<InfiniteData<ConversationListResponse>>(query.queryKey);

      if (!data || !Array.isArray(data.pages) || data.pages.length === 0) {
        continue;
      }

      const updatedData: InfiniteData<ConversationListResponse> = {
        pageParams: Array.isArray(data.pageParams) ? [...data.pageParams] : [],
        pages: data.pages.map((page) => ({
          ...page,
          conversations: page.conversations.map((conversation) => {
            if (
              conversation.conversationId &&
              Array.isArray(conversation.tags) &&
              conversation.tags.includes(tag)
            ) {
              conversationIdsWithTag.push(conversation.conversationId);
              return {
                ...conversation,
                tags: conversation.tags.map((t) => (t === tag ? newTag : t)),
              };
            }
            return conversation;
          }),
        })),
      };

      queryClient.setQueryData<InfiniteData<ConversationListResponse>>(query.queryKey, updatedData);
    }

    // update the tag to newTag from the cache of each conversation
    for (let i = 0; i < conversationIdsWithTag.length; i++) {
      const conversationId = conversationIdsWithTag[i];
      const conversation = queryClient.getQueryData<t.TConversation>([
        QueryKeys.conversation,
        conversationId,
      ]);
      if (conversation && conversation.tags) {
        queryClient.setQueryData<t.TConversation>([QueryKeys.conversation, conversationId], {
          ...conversation,
          tags: conversation.tags.map((t) => (t === tag ? newTag : t)),
        });
      }
    }
  };

  return { updateTagsInConversation, replaceTagsInAllConversations };
};

export default useUpdateTagsInConvo;
