import {
  useCallback,
  useEffect,
  useState,
  useMemo,
  memo,
  lazy,
  Suspense,
  useRef,
  startTransition,
} from 'react';
import { useRecoilState } from 'recoil';
import { motion } from 'framer-motion';
import { Skeleton, useMediaQuery } from '@librechat/client';
import { PermissionTypes, Permissions, QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import type { InfiniteQueryObserverResult } from '@tanstack/react-query';
import type { ConversationListResponse } from 'librechat-data-provider';
import type { List } from 'react-virtualized';
import { Tag, History, Plus, Search, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  useLocalize,
  useHasAccess,
  useAuthContext,
  useLocalStorage,
  useNavScrolling,
  useNewConvo,
  useLogoPaths,
} from '~/hooks';
import { useConversationsInfiniteQuery, useTitleGeneration } from '~/data-provider';
import { Conversations } from '~/components/Conversations';
import FavoritesList from './Favorites/FavoritesList';
import SearchBar from './SearchBar';
import NewChat from './NewChat';
import NavToggle from './NavToggle';
import CollapsedSidebarItem from './CollapsedSidebarItem';
import { OPEN_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import { useLiveAnnouncer } from '~/Providers/AnnouncerContext';
import useAvatar from '~/hooks/Messages/useAvatar';
import { cn, getInitials } from '~/utils';
import store from '~/store';

const BookmarkNav = lazy(() => import('./Bookmarks/BookmarkNav'));
const AccountSettings = lazy(() => import('./AccountSettings'));

export const NAV_WIDTH = {
  MOBILE: 320,
  DESKTOP: 260,
  COLLAPSED: 64,
} as const;

const NavMask = memo(
  ({ navVisible, toggleNavVisible }: { navVisible: boolean; toggleNavVisible: () => void }) => {
    const localize = useLocalize();

    return (
      <button
        type="button"
        id="mobile-nav-mask-toggle"
        className={`nav-mask transition-opacity duration-200 ease-in-out ${navVisible ? 'active opacity-100' : 'opacity-0'}`}
        tabIndex={navVisible ? 0 : -1}
        aria-hidden={!navVisible}
        aria-controls="chat-history-nav"
        aria-expanded={navVisible}
        aria-label={
          navVisible ? localize('com_nav_close_sidebar') : localize('com_nav_open_sidebar')
        }
        onClick={() => {
          toggleNavVisible();
          // Move focus to the open-sidebar button after closing so focus
          // doesn't remain on the now-hidden overlay (same pattern as NewChat).
          setTimeout(() => {
            document.getElementById(OPEN_SIDEBAR_ID)?.focus();
          }, 250);
        }}
      />
    );
  },
);

const MemoNewChat = memo(NewChat);

const Nav = memo(
  ({
    navVisible,
    setNavVisible,
  }: {
    navVisible: boolean;
    setNavVisible: React.Dispatch<React.SetStateAction<boolean>>;
  }) => {
    const localize = useLocalize();
    const { announcePolite } = useLiveAnnouncer();
    const queryClient = useQueryClient();
    // Use language-aware logos so sidebar branding matches the selected locale.
    const { logoNavy, logoWhite } = useLogoPaths();
    const { isAuthenticated, user } = useAuthContext();
    useTitleGeneration(isAuthenticated);
    const location = useLocation();
    const navigate = useNavigate();
    const { newConversation: newConvo } = useNewConvo();

    const isSmallScreen = useMediaQuery('(max-width: 768px)');
    const isCompactHeight = useMediaQuery('(min-width: 769px) and (max-height: 720px)');
    const [newUser, setNewUser] = useLocalStorage('newUser', true);
    const [isChatsExpanded, setIsChatsExpanded] = useLocalStorage('chatsExpanded', true);
    // Collapsed sidebar state (desktop only) - persisted to localStorage
    const [isCollapsed, setIsCollapsed] = useLocalStorage('sidebarCollapsed', false);
    const [showLoading, setShowLoading] = useState(false);
    const [isToggleHovering, setIsToggleHovering] = useState(false);
    const [tags, setTags] = useState<string[]>([]);

    const hasAccessToBookmarks = useHasAccess({
      permissionType: PermissionTypes.BOOKMARKS,
      permission: Permissions.USE,
    });

    // User display name with optional tier for collapsed sidebar tooltip
    const displayName = user?.name ?? user?.username ?? localize('com_nav_user');
    const displayNameWithTier = user?.accountType
      ? `${displayName} (${user.accountType})`
      : displayName;
    // Shared heading id keeps the chat-history landmark discoverable in heading navigation.
    const chatHistoryHeadingId = 'chat-history-heading';

    const [search, setSearchState] = useRecoilState(store.search);
    const [isSearchExpanded, setIsSearchExpanded] = useState(false);

    const { data, fetchNextPage, isFetchingNextPage, isLoading, isFetching, refetch } =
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

    const outerContainerRef = useRef<HTMLDivElement>(null);
    const conversationsRef = useRef<List | null>(null);

    const { moveToTop } = useNavScrolling<ConversationListResponse>({
      setShowLoading,
      fetchNextPage: async (options?) => {
        if (computedHasNextPage) {
          return fetchNextPage(options);
        }
        return Promise.resolve(
          {} as InfiniteQueryObserverResult<ConversationListResponse, unknown>,
        );
      },
      isFetchingNext: isFetchingNextPage,
    });

    const conversations = useMemo(() => {
      return data ? data.pages.flatMap((page) => page.conversations) : [];
    }, [data]);

    const toggleNavVisible = useCallback(() => {
      // Use startTransition to mark this as a non-urgent update
      // This prevents blocking the main thread during the cascade of re-renders
      startTransition(() => {
        if (isSmallScreen) {
          // Mobile: toggle full visibility
          const newNavVisible = !navVisible;
          localStorage.setItem('navVisible', JSON.stringify(newNavVisible));
          setNavVisible(newNavVisible);
          // Announce sidebar state change for screen readers
          announcePolite({
            message: newNavVisible
              ? localize('com_nav_open_sidebar')
              : localize('com_nav_close_sidebar'),
          });
        } else {
          // Desktop: toggle collapsed state instead of hiding
          // Note: useLocalStorage setter doesn't support functional updates,
          // so we pass the new value directly.
          setIsCollapsed(!isCollapsed);
          // Announce sidebar state change for screen readers
          announcePolite({
            message: isCollapsed
              ? localize('com_nav_open_sidebar')
              : localize('com_nav_close_sidebar'),
          });
        }
        if (newUser) {
          setNewUser(false);
        }
      });
    }, [
      isSmallScreen,
      isCollapsed,
      navVisible,
      newUser,
      setIsCollapsed,
      setNavVisible,
      setNewUser,
      announcePolite,
      localize,
    ]);

    const itemToggleNav = useCallback(() => {
      if (isSmallScreen) {
        toggleNavVisible();
      }
    }, [isSmallScreen, toggleNavVisible]);

    useEffect(() => {
      if (isSmallScreen) {
        const savedNavVisible = localStorage.getItem('navVisible');
        if (savedNavVisible === null) {
          toggleNavVisible();
        }
      }
    }, [isSmallScreen, toggleNavVisible]);

    useEffect(() => {
      // Desktop: sidebar should always be visible (collapsed or expanded, never hidden)
      // If `navVisible` is false from older state, force it back to true.
      if (!isSmallScreen && !navVisible) {
        setNavVisible(true);
        localStorage.setItem('navVisible', 'true');
      }
    }, [isSmallScreen, navVisible, setNavVisible]);

    useEffect(() => {
      refetch();
    }, [tags, refetch]);

    const loadMoreConversations = useCallback(() => {
      if (isFetchingNextPage || !computedHasNextPage) {
        return;
      }

      fetchNextPage();
    }, [isFetchingNextPage, computedHasNextPage, fetchNextPage]);

    // Determine if we should show collapsed mode (desktop only, not small screen)
    const showCollapsedMode = isCollapsed && !isSmallScreen;
    const showCompactHeightMode = isCompactHeight && !isSmallScreen && !showCollapsedMode;

    // Expand sidebar (used when clicking search/history in collapsed mode)
    const expandSidebar = useCallback(() => {
      if (isCollapsed && !isSmallScreen) {
        setIsCollapsed(false);
      }
    }, [isCollapsed, isSmallScreen, setIsCollapsed]);

    // Handler for new chat in collapsed mode
    const handleCollapsedNewChat = useCallback(() => {
      // Keep behavior aligned with the expanded "New chat" button
      newConvo();
      navigate('/c/new', { state: { focusChat: true } });
    }, [navigate, newConvo]);

    // Clicking the brand logo returns to the home page (new chat)
    const handleBrandClick = useCallback(() => {
      newConvo();
      navigate('/c/new', { state: { focusChat: true } });
      if (isSmallScreen) {
        toggleNavVisible();
      }
    }, [navigate, newConvo, isSmallScreen, toggleNavVisible]);

    // Handler for search click in collapsed mode - expands sidebar and focuses the input
    const handleCollapsedSearch = useCallback(() => {
      const searchLabel = localize('com_nav_search_placeholder');
      expandSidebar();
      // Focus after the width transition completes
      setTimeout(() => {
        const searchInput = document.querySelector(
          `input[aria-label="${searchLabel}"]`,
        ) as HTMLInputElement | null;
        searchInput?.focus();
      }, 350);
    }, [expandSidebar, localize]);

    // Handler for history click in collapsed mode - expands sidebar
    const handleCollapsedHistory = useCallback(() => {
      expandSidebar();
    }, [expandSidebar]);

    const focusExpandedSearch = useCallback(
      (delay = 0) => {
        const searchLabel = localize('com_nav_search_placeholder');
        setTimeout(() => {
          const searchInput = document.querySelector(
            `input[aria-label="${searchLabel}"]`,
          ) as HTMLInputElement | null;
          searchInput?.focus();
        }, delay);
      },
      [localize],
    );

    const handleSearchTrigger = useCallback(() => {
      if (search.enabled !== true) {
        return;
      }

      if (!isSearchExpanded) {
        setIsSearchExpanded(true);
        focusExpandedSearch(50);
        return;
      }

      focusExpandedSearch();
    }, [focusExpandedSearch, isSearchExpanded, search.enabled]);

    const handleSearchDismiss = useCallback(() => {
      if (search.query.length > 0 || search.debouncedQuery.length > 0) {
        setSearchState((prev) => ({
          ...prev,
          query: '',
          debouncedQuery: '',
          isSearching: false,
          isTyping: false,
        }));

        if (location.pathname.includes('/search') || location.pathname === '/c/new') {
          queryClient.removeQueries([QueryKeys.messages]);
          newConvo({ disableFocus: true });
          navigate('/c/new');
        }
      }

      setIsSearchExpanded(false);
    }, [
      location.pathname,
      navigate,
      newConvo,
      queryClient,
      search.debouncedQuery.length,
      search.query.length,
      setSearchState,
    ]);

    const searchButton = useMemo(() => {
      if (search.enabled === false) {
        return null;
      }

      if (search.enabled === null) {
        return <Skeleton className="my-2 h-10 w-10 flex-shrink-0 rounded-lg" />;
      }

      return (
        <button
          type="button"
          data-testid="sidebar-search-toggle"
          onClick={isSearchExpanded ? handleSearchDismiss : handleSearchTrigger}
          aria-label={
            isSearchExpanded ? localize('com_ui_close') : localize('com_nav_search_placeholder')
          }
          aria-expanded={isSearchExpanded}
          className={cn(
            'inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-transparent bg-transparent text-text-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-text-primary focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
            isSearchExpanded ? 'bg-surface-hover text-text-primary' : '',
          )}
        >
          {isSearchExpanded ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Search className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      );
    }, [handleSearchDismiss, handleSearchTrigger, isSearchExpanded, localize, search.enabled]);

    const subHeaders = useMemo(
      () => (
        <>
          {(hasAccessToBookmarks || searchButton != null) && (
            <>
              <div className="mt-1" />
              {hasAccessToBookmarks ? (
                <Suspense fallback={null}>
                  <BookmarkNav
                    tags={tags}
                    setTags={setTags}
                    isSmallScreen={isSmallScreen}
                    isCompactHeight={showCompactHeightMode}
                    actionSlot={searchButton}
                  />
                </Suspense>
              ) : (
                <div className="my-1 flex items-center justify-end">{searchButton}</div>
              )}
            </>
          )}
          {isSearchExpanded && <SearchBar isSmallScreen={isSmallScreen} shouldFocus={false} />}
        </>
      ),
      [
        hasAccessToBookmarks,
        isSearchExpanded,
        isSmallScreen,
        searchButton,
        showCompactHeightMode,
        tags,
      ],
    );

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

    // Always render sidebar to avoid mount/unmount costs
    // Use transform for GPU-accelerated animation (no layout thrashing)
    const sidebarWidth = (() => {
      if (isSmallScreen) {
        return NAV_WIDTH.MOBILE;
      }
      if (showCollapsedMode) {
        return NAV_WIDTH.COLLAPSED;
      }
      return NAV_WIDTH.DESKTOP;
    })();

    // Get avatar for collapsed mode user display (custom avatar or generated fallback)
    const avatarSrc = useAvatar(user);

    // Sidebar content (shared between mobile and desktop)
    const sidebarContent = (
      <div
        className={cn(
          'flex h-full flex-col transition-opacity',
          isToggleHovering && !isSmallScreen ? 'opacity-50' : 'opacity-100',
        )}
      >
        <nav
          id="chat-history-nav"
          aria-label={localize('com_ui_chat_history')}
          aria-labelledby={chatHistoryHeadingId}
          className={cn(
            'flex h-full w-full flex-col',
            showCollapsedMode ? 'px-0 pb-0' : 'px-3 pb-3.5',
            showCompactHeightMode ? 'nav-compact-height' : '',
          )}
          aria-hidden={isSmallScreen ? !navVisible : false}
          {...{ inert: isSmallScreen && !navVisible ? '' : undefined }}
        >
          {/* Hidden heading gives screen reader users a stable section heading target. */}
          <h2 id={chatHistoryHeadingId} className="sr-only">
            {localize('com_ui_chat_history')}
          </h2>
          {/* Collapsed Sidebar View (Desktop Only) */}
          {showCollapsedMode ? (
            <div className="sidebar-collapsed-content h-full">
              {/* Logo - icon only in collapsed mode */}
              <button
                type="button"
                onClick={handleBrandClick}
                className="collapsed-sidebar-logo"
                aria-label={localize('com_ui_new_chat')}
              >
                <img
                  src="/assets/tbs-nova_star.svg"
                  alt={localize('com_ui_brand_name')}
                  className="hidden h-8 w-8 brightness-0 invert dark:block"
                />
                <img
                  src="/assets/tbs-nova_star.svg"
                  alt={localize('com_ui_brand_name')}
                  className="h-8 w-8 dark:hidden"
                />
              </button>

              {/* New Chat Icon - Primary action */}
              <CollapsedSidebarItem
                icon={
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gc-navy text-white shadow-sm dark:bg-gc-navy-light">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </div>
                }
                label={localize('com_ui_new_chat')}
                onClick={handleCollapsedNewChat}
                testId="collapsed-new-chat-button"
                showIconWrapper={false}
                className="mb-1"
              />

              {/* Search Icon */}
              {search.enabled === true && (
                <CollapsedSidebarItem
                  icon={<Search className="h-4 w-4 text-text-primary" aria-hidden="true" />}
                  label={localize('com_nav_search_placeholder')}
                  onClick={handleCollapsedSearch}
                  testId="collapsed-search-button"
                  className="mb-1"
                />
              )}

              {/* Bookmarks Icon */}
              {hasAccessToBookmarks && (
                <CollapsedSidebarItem
                  icon={<Tag className="h-4 w-4 text-text-primary" aria-hidden="true" />}
                  label={localize('com_ui_bookmarks')}
                  onClick={expandSidebar}
                  isActive={tags.length > 0}
                  testId="collapsed-bookmarks-button"
                  className="mb-1"
                />
              )}

              {/* History Icon */}
              <CollapsedSidebarItem
                icon={<History className="h-4 w-4 text-text-primary" aria-hidden="true" />}
                label={localize('com_ui_chat_history')}
                onClick={handleCollapsedHistory}
                testId="collapsed-history-button"
                className="mb-1"
              />

              {/* Spacer to push account to bottom */}
              <div className="sidebar-collapsed-spacer" />

              {/* Account Avatar */}
              <CollapsedSidebarItem
                icon={
                  <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-surface-secondary">
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt={localize('com_nav_user')}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-medium text-text-primary">
                        {getInitials(user?.name, user?.username, user?.email)}
                      </span>
                    )}
                  </div>
                }
                label={displayNameWithTier}
                onClick={expandSidebar}
                testId="collapsed-account-button"
                showIconWrapper={false}
                className="mb-2"
              />
            </div>
          ) : (
            /* Expanded Sidebar View */
            <>
              <button
                type="button"
                onClick={handleBrandClick}
                className="nova-brand"
                aria-label={localize('com_ui_new_chat')}
              >
                <div className="nova-brand__content">
                  <img
                    src={logoWhite}
                    alt={localize('com_ui_brand_name')}
                    className="hidden h-auto w-full brightness-0 invert dark:block"
                  />
                  <img
                    src={logoNavy}
                    alt={localize('com_ui_brand_name')}
                    className="h-auto w-full dark:hidden"
                  />
                </div>
              </button>
              <div className="flex-shrink-0 px-2 pb-2" ref={outerContainerRef}>
                <MemoNewChat
                  subHeaders={subHeaders}
                  toggleNav={toggleNavVisible}
                  isSmallScreen={isSmallScreen}
                  isCompactHeight={showCompactHeightMode}
                />
              </div>
              <div className="flex-shrink-0 px-2 pb-2">
                <FavoritesList
                  isSmallScreen={isSmallScreen}
                  isCompactHeight={showCompactHeightMode}
                  toggleNav={itemToggleNav}
                />
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <Conversations
                  conversations={conversations}
                  moveToTop={moveToTop}
                  toggleNav={itemToggleNav}
                  containerRef={conversationsRef}
                  loadMoreConversations={loadMoreConversations}
                  isLoading={isFetchingNextPage || showLoading || isLoading}
                  isSearchLoading={isSearchLoading}
                  isChatsExpanded={isChatsExpanded}
                  setIsChatsExpanded={setIsChatsExpanded}
                  isCompactHeight={showCompactHeightMode}
                  searchQuery={search.debouncedQuery}
                />
              </div>
              <Suspense fallback={<Skeleton className="mt-1 h-12 w-full rounded-xl" />}>
                <AccountSettings isCompactHeight={showCompactHeightMode} />
              </Suspense>
            </>
          )}
        </nav>
      </div>
    );

    // Mobile: Fixed positioned sidebar that slides over content
    // Uses CSS transitions (not Framer Motion) to sync perfectly with content animation
    if (isSmallScreen) {
      return (
        <>
          <div
            data-testid="nav"
            className={cn(
              'nav sidebar-glass fixed left-0 top-0 z-[70] h-full overflow-x-hidden',
              navVisible && 'active',
            )}
            style={{
              width: sidebarWidth,
              transform: navVisible ? 'translateX(0)' : `translateX(-${sidebarWidth}px)`,
              transition: 'transform 0.2s ease-out',
            }}
          >
            {sidebarContent}
          </div>
          <NavMask navVisible={navVisible} toggleNavVisible={toggleNavVisible} />
        </>
      );
    }

    // Desktop: Inline sidebar with width transition
    return (
      <>
        <div
          className="sidebar-transition flex-shrink-0 overflow-hidden"
          style={{ width: sidebarWidth }}
        >
          <motion.div
            data-testid="nav"
            className={cn(
              'nav sidebar-glass active h-full overflow-x-hidden',
              showCollapsedMode && 'sidebar-collapsed',
            )}
            style={{ width: sidebarWidth }}
            initial={false}
            // Width transitions are handled by `.sidebar-transition` to avoid layout thrashing.
            animate={{ x: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            {sidebarContent}
          </motion.div>
        </div>
        <NavToggle
          isHovering={isToggleHovering}
          setIsHovering={setIsToggleHovering}
          onToggle={toggleNavVisible}
          navVisible={true}
          isCollapsed={showCollapsedMode}
          side="left"
          // Pass explicit panel label so tooltip copy clearly targets chat history.
          panelLabel={localize('com_ui_chat_history')}
          className="fixed left-0 top-[40%] z-40 hidden md:flex"
        />
      </>
    );
  },
);

Nav.displayName = 'Nav';

export default Nav;
