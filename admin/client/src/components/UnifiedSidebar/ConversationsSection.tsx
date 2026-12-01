import { useCallback, useEffect, useState, useMemo, memo, lazy, Suspense, useRef } from 'react';
import { useSetRecoilState, useRecoilValue } from 'recoil';
import { useQueryClient } from '@tanstack/react-query';
import { useMediaQuery } from '@librechat/client';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import { PermissionTypes, Permissions, QueryKeys } from 'librechat-data-provider';
import type { InfiniteQueryObserverResult } from '@tanstack/react-query';
import type { ConversationListResponse } from 'librechat-data-provider';
import type { List } from 'react-virtualized';
import {
  useLocalize,
  useHasAccess,
  useAuthContext,
  useLocalStorage,
  useNavScrolling,
  useNewConvo,
} from '~/hooks';
import { useConversationsInfiniteQuery, useTitleGeneration } from '~/data-provider';
import { Conversations } from '~/components/Conversations';
import SearchBar from '~/components/Nav/SearchBar';
import { clearMessagesCache, cn } from '~/utils';
import store from '~/store';

const BookmarkNav = lazy(() => import('~/components/Nav/Bookmarks/BookmarkNav'));

const ConversationsSection = memo(() => {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const setSidebarExpanded = useSetRecoilState(store.sidebarExpanded);
  const { isAuthenticated } = useAuthContext();
  const { newConversation } = useNewConvo();
  const conversation = useRecoilValue(store.conversationByIndex(0));
  useTitleGeneration(isAuthenticated);

  const [isChatsExpanded, setIsChatsExpanded] = useLocalStorage('chatsExpanded', true);
  const [showLoading, setShowLoading] = useState(false);
  const [tags, setTags] = useState<string[]>([]);

  const hasAccessToBookmarks = useHasAccess({
    permissionType: PermissionTypes.BOOKMARKS,
    permission: Permissions.USE,
  });

  const search = useRecoilValue(store.search);
  const [isSearchOpen, setIsSearchOpen] = useState(() => search.query.length > 0);

  const { data, fetchNextPage, isFetchingNextPage, isLoading, isFetching } =
    useConversationsInfiniteQuery(
      {
        tags: tags.length === 0 ? undefined : tags,
        search: search.debouncedQuery || undefined,
      },
      {
        enabled: isAuthenticated,
        staleTime: 30000,
        cacheTime: 300000,
      },
    );

  const computedHasNextPage = useMemo(() => {
    if (data?.pages && data.pages.length > 0) {
      const lastPage: ConversationListResponse = data.pages[data.pages.length - 1];
      return lastPage.nextCursor !== null;
    }
    return false;
  }, [data?.pages]);

  const conversationsRef = useRef<List | null>(null);

  const { moveToTop } = useNavScrolling<ConversationListResponse>({
    setShowLoading,
    fetchNextPage: async (options?) => {
      if (computedHasNextPage) {
        return fetchNextPage(options);
      }
      return Promise.resolve({} as InfiniteQueryObserverResult<ConversationListResponse, unknown>);
    },
    isFetchingNext: isFetchingNextPage,
  });

  const conversations = useMemo(() => {
    return data ? data.pages.flatMap((page) => page.conversations) : [];
  }, [data]);

  const toggleNav = useCallback(() => {
    if (isSmallScreen) {
      setSidebarExpanded(false);
    }
  }, [isSmallScreen, setSidebarExpanded]);

  const loadMoreConversations = useCallback(() => {
    if (isFetchingNextPage || !computedHasNextPage) {
      return;
    }
    fetchNextPage();
  }, [isFetchingNextPage, computedHasNextPage, fetchNextPage]);

  const startNewChat = useCallback(() => {
    clearMessagesCache(queryClient, conversation?.conversationId);
    queryClient.invalidateQueries([QueryKeys.messages]);
    newConversation();
    setIsChatsExpanded(true);
  }, [queryClient, conversation?.conversationId, newConversation, setIsChatsExpanded]);

  const [isSearchLoading, setIsSearchLoading] = useState(
    !!search.query && (search.isTyping || isLoading || isFetching),
  );

  useEffect(() => {
    if (search.isTyping) {
      setIsSearchLoading(true);
    } else if (!isLoading && !isFetching) {
      setIsSearchLoading(false);
    } else if (!!search.query && (isLoading || isFetching)) {
      setIsSearchLoading(true);
    }
  }, [search.query, search.isTyping, isLoading, isFetching]);

  useEffect(() => {
    if (search.query.length > 0) {
      setIsSearchOpen(true);
    }
  }, [search.query]);

  return (
    <div
      className="flex h-full min-h-0 flex-col overflow-hidden pb-3"
      role="region"
      aria-label={localize('com_ui_chats')}
    >
      <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
        <button
          type="button"
          className="group flex min-w-0 items-center gap-1 rounded-md text-left text-sm font-semibold text-text-primary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
          aria-label={localize(isChatsExpanded ? 'com_ui_collapse_chats' : 'com_ui_expand_chats')}
          aria-expanded={isChatsExpanded}
          aria-controls="chats-list-section"
          onClick={() => setIsChatsExpanded(!isChatsExpanded)}
        >
          <span className="truncate">{localize('com_ui_chats')}</span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 flex-shrink-0 text-text-secondary transition-transform duration-200 group-hover:text-text-primary',
              isChatsExpanded ? 'rotate-180' : '',
            )}
            aria-hidden="true"
          />
        </button>
        <div className="flex flex-shrink-0 items-center gap-1">
          {hasAccessToBookmarks && (
            <Suspense fallback={null}>
              <BookmarkNav tags={tags} setTags={setTags} iconOnly isCompactHeight />
            </Suspense>
          )}
          {search.enabled && (
            <button
              type="button"
              aria-label={localize(isSearchOpen ? 'com_ui_close' : 'com_ui_search')}
              aria-expanded={isSearchOpen}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              onClick={() => setIsSearchOpen((open) => !open)}
            >
              {isSearchOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Search className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>
      <div className="px-3 pb-2">
        <button
          type="button"
          data-testid="side-panel-new-chat-button"
          aria-label={localize('com_ui_new_chat')}
          className="flex h-10 w-full min-w-0 items-center justify-center gap-2 rounded-lg bg-gc-navy px-3 text-sm font-semibold text-white transition-colors hover:bg-gc-navy/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy-light dark:bg-gc-navy dark:hover:bg-gc-navy-light"
          onClick={startNewChat}
        >
          <Plus className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <span className="truncate">{localize('com_ui_new_chat')}</span>
        </button>
      </div>
      {search.enabled && isSearchOpen && (
        <div className="px-3 pb-2">
          <SearchBar isSmallScreen={isSmallScreen} shouldFocus />
        </div>
      )}
      <div className="flex min-h-0 flex-grow flex-col overflow-hidden">
        <Conversations
          conversations={conversations}
          moveToTop={moveToTop}
          toggleNav={toggleNav}
          containerRef={conversationsRef}
          loadMoreConversations={loadMoreConversations}
          isLoading={isFetchingNextPage || showLoading || isLoading}
          isSearchLoading={isSearchLoading}
          isChatsExpanded={isChatsExpanded}
          setIsChatsExpanded={setIsChatsExpanded}
        />
      </div>
    </div>
  );
});

ConversationsSection.displayName = 'ConversationsSection';

export default ConversationsSection;
