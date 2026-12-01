import { useMemo, memo, type FC, useCallback, useRef, useState } from 'react';
import throttle from 'lodash/throttle';
import { Spinner, useMediaQuery } from '@librechat/client';
import { List, AutoSizer, CellMeasurer, CellMeasurerCache } from 'react-virtualized';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { TConversation } from 'librechat-data-provider';
import type { ListProps } from 'react-virtualized';
import { useLocalize, TranslationKeys } from '~/hooks';
import { useActiveJobs } from '~/data-provider';
import { groupConversationsByDate, cn, isProtectedBConversation } from '~/utils';
import Convo from './Convo';

const historyListAria: Pick<ListProps, 'aria-readonly'> = {
  // @ts-expect-error React omits null attributes; virtualized's boolean type misses this.
  // Undefined would restore Grid's default true, which is invalid on a group.
  'aria-readonly': null,
};

type SidebarConversation = TConversation & {
  searchSnippet?: string;
  searchMatchType?: 'title' | 'tag' | 'message';
};

export type CellPosition = {
  columnIndex: number;
  rowIndex: number;
};

export type MeasuredCellParent = {
  invalidateCellSizeAfterRender?: ((cell: CellPosition) => void) | undefined;
  recomputeGridSize?: ((cell: CellPosition) => void) | undefined;
};

interface ConversationsProps {
  conversations: Array<SidebarConversation | null>;
  moveToTop: () => void;
  toggleNav: () => void;
  containerRef: React.RefObject<List>;
  loadMoreConversations: () => void;
  isLoading: boolean;
  isSearchLoading: boolean;
  isChatsExpanded: boolean;
  setIsChatsExpanded: (expanded: boolean) => void;
  isCompactHeight?: boolean;
  searchQuery?: string;
}

interface MeasuredRowProps {
  cache: CellMeasurerCache;
  rowKey: string;
  parent: MeasuredCellParent;
  index: number;
  style: React.CSSProperties;
  children: React.ReactNode;
}

/** Reusable wrapper for virtualized row measurement */
const MeasuredRow: FC<MeasuredRowProps> = memo(
  ({ cache, rowKey, parent, index, style, children }) => (
    <CellMeasurer cache={cache} columnIndex={0} key={rowKey} parent={parent} rowIndex={index}>
      {({ registerChild }) => (
        <div ref={registerChild as React.LegacyRef<HTMLDivElement>} style={style}>
          {children}
        </div>
      )}
    </CellMeasurer>
  ),
);

MeasuredRow.displayName = 'MeasuredRow';

const LoadingSpinner = memo(() => {
  const localize = useLocalize();

  return (
    <div className="mx-auto mt-2 flex items-center justify-center gap-2 py-2">
      <Spinner className="text-text-primary" />
      <span className="animate-pulse text-sm text-text-primary">{localize('com_ui_loading')}</span>
    </div>
  );
});

LoadingSpinner.displayName = 'LoadingSpinner';

const DateLabel: FC<{
  groupName: string;
  isExpanded?: boolean;
  isFirst?: boolean;
  onToggle?: (groupName: string) => void;
}> = memo(({ groupName, isExpanded = true, isFirst, onToggle }) => {
  const localize = useLocalize();
  const localizedGroupName = localize(groupName as TranslationKeys) || groupName;

  return (
    <h2
      aria-label={localize('com_a11y_chats_date_section', { date: localizedGroupName })}
      className={cn(
        'px-1 pb-1 pt-2 text-[0.6875rem] font-semibold uppercase leading-4 text-text-secondary',
        isFirst === true ? 'mt-0' : 'mt-2 border-t border-border-light',
      )}
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid={`chat-date-group-${groupName}`}
        className="flex w-full items-center gap-1 rounded-sm text-left outline-none transition-colors hover:text-text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
        onClick={() => onToggle?.(groupName)}
      >
        {isExpanded ? (
          <ChevronDown className="size-3 flex-shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="size-3 flex-shrink-0" aria-hidden="true" />
        )}
        <span>{localizedGroupName}</span>
      </button>
    </h2>
  );
});

DateLabel.displayName = 'DateLabel';

type FlattenedItem =
  | { type: 'header'; groupName: string; isExpanded: boolean }
  | { type: 'convo'; convo: SidebarConversation }
  | { type: 'loading' };

const hasMatchingNavigationTarget = (
  prevConversation: TConversation,
  nextConversation: TConversation,
) =>
  prevConversation.endpoint === nextConversation.endpoint &&
  prevConversation.agent_id === nextConversation.agent_id &&
  prevConversation.assistant_id === nextConversation.assistant_id &&
  prevConversation.model === nextConversation.model &&
  prevConversation.spec === nextConversation.spec;

const MemoizedConvo = memo(
  ({
    conversation,
    retainView,
    toggleNav,
    isGenerating,
    searchQuery,
  }: {
    conversation: SidebarConversation;
    retainView: () => void;
    toggleNav: () => void;
    isGenerating: boolean;
    searchQuery?: string;
  }) => {
    return (
      <Convo
        conversation={conversation}
        retainView={retainView}
        toggleNav={toggleNav}
        isGenerating={isGenerating}
        searchQuery={searchQuery}
      />
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.conversation.conversationId === nextProps.conversation.conversationId &&
      prevProps.conversation.title === nextProps.conversation.title &&
      prevProps.conversation.tags?.[0] === nextProps.conversation.tags?.[0] &&
      prevProps.conversation.searchSnippet === nextProps.conversation.searchSnippet &&
      hasMatchingNavigationTarget(prevProps.conversation, nextProps.conversation) &&
      isProtectedBConversation(prevProps.conversation) ===
        isProtectedBConversation(nextProps.conversation) &&
      prevProps.isGenerating === nextProps.isGenerating &&
      prevProps.searchQuery === nextProps.searchQuery
    );
  },
);

const Conversations: FC<ConversationsProps> = ({
  conversations: rawConversations,
  moveToTop,
  toggleNav,
  containerRef,
  loadMoreConversations,
  isLoading,
  isSearchLoading,
  isChatsExpanded,
  searchQuery,
}) => {
  const localize = useLocalize();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const convoHeight = isSmallScreen ? 44 : 36;

  // Fetch active job IDs for showing generation indicators
  const { data: activeJobsData } = useActiveJobs();
  const activeJobIds = useMemo(
    () => new Set(activeJobsData?.activeJobIds ?? []),
    [activeJobsData?.activeJobIds],
  );

  const filteredConversations = useMemo(
    () => rawConversations.filter(Boolean) as SidebarConversation[],
    [rawConversations],
  );

  const groupedConversations = useMemo(
    () => groupConversationsByDate(filteredConversations),
    [filteredConversations],
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  const toggleDateGroup = useCallback((groupName: string) => {
    setCollapsedGroups((currentGroups) => {
      const nextGroups = new Set(currentGroups);
      if (nextGroups.has(groupName)) {
        nextGroups.delete(groupName);
      } else {
        nextGroups.add(groupName);
      }
      return nextGroups;
    });
  }, []);

  const flattenedItems = useMemo(() => {
    const items: FlattenedItem[] = [];

    if (isChatsExpanded) {
      groupedConversations.forEach(([groupName, convos]) => {
        const isExpanded = !collapsedGroups.has(groupName);
        items.push({ type: 'header', groupName, isExpanded });
        if (isExpanded) {
          items.push(...convos.map((convo) => ({ type: 'convo' as const, convo })));
        }
      });

      if (isLoading) {
        items.push({ type: 'loading' });
      }
    }
    return items;
  }, [collapsedGroups, groupedConversations, isLoading, isChatsExpanded]);

  // Store flattenedItems in a ref for keyMapper to access without recreating cache
  const flattenedItemsRef = useRef(flattenedItems);
  flattenedItemsRef.current = flattenedItems;

  // Create a stable cache that doesn't depend on flattenedItems
  const cache = useMemo(
    () =>
      new CellMeasurerCache({
        fixedWidth: true,
        defaultHeight: convoHeight,
        keyMapper: (index) => {
          const item = flattenedItemsRef.current[index];
          if (!item) {
            return `unknown-${index}`;
          }
          if (item.type === 'header') {
            return `header-${item.groupName}`;
          }
          if (item.type === 'convo') {
            const variant = item.convo.searchSnippet ? 'snip' : 'plain';
            return `convo-${item.convo.conversationId}-${variant}`;
          }
          if (item.type === 'loading') {
            return 'loading';
          }
          return `unknown-${index}`;
        },
      }),
    [convoHeight],
  );

  const rowRenderer = useCallback(
    ({ index, key, parent, style }) => {
      const item = flattenedItems[index];
      const rowProps = { cache, rowKey: key, parent, index, style };

      if (item.type === 'loading') {
        return (
          <MeasuredRow key={key} {...rowProps}>
            <LoadingSpinner />
          </MeasuredRow>
        );
      }

      if (item.type === 'header') {
        return (
          <MeasuredRow key={key} {...rowProps}>
            <DateLabel
              groupName={item.groupName}
              isExpanded={item.isExpanded}
              isFirst={index === 0}
              onToggle={toggleDateGroup}
            />
          </MeasuredRow>
        );
      }

      if (item.type === 'convo') {
        const isGenerating = activeJobIds.has(item.convo.conversationId ?? '');
        return (
          <MeasuredRow key={key} {...rowProps}>
            <MemoizedConvo
              conversation={item.convo}
              retainView={moveToTop}
              toggleNav={toggleNav}
              isGenerating={isGenerating}
              searchQuery={searchQuery}
            />
          </MeasuredRow>
        );
      }

      return null;
    },
    [cache, flattenedItems, moveToTop, toggleNav, activeJobIds, searchQuery, toggleDateGroup],
  );

  const getRowHeight = useCallback(
    ({ index }: { index: number }) => cache.getHeight(index, 0),
    [cache],
  );

  const throttledLoadMore = useMemo(
    () => throttle(loadMoreConversations, 300),
    [loadMoreConversations],
  );

  const handleRowsRendered = useCallback(
    ({ stopIndex }: { stopIndex: number }) => {
      const lastVisibleItem = flattenedItems[flattenedItems.length - 1];
      if (lastVisibleItem?.type !== 'header' && stopIndex >= flattenedItems.length - 8) {
        throttledLoadMore();
      }
    },
    [flattenedItems, throttledLoadMore],
  );

  return (
    <div
      className="relative flex h-full min-h-0 flex-col px-3 pb-2 text-sm text-text-primary"
      data-tour="conversations"
    >
      {isSearchLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="text-text-primary" />
          <span className="ml-2 text-text-primary">{localize('com_ui_loading')}</span>
        </div>
      ) : (
        <div id="chats-list-section" className="flex-1">
          <AutoSizer>
            {({ width, height }) => (
              <List
                {...historyListAria}
                ref={containerRef}
                width={width}
                height={height}
                deferredMeasurementCache={cache}
                rowCount={flattenedItems.length}
                rowHeight={getRowHeight}
                rowRenderer={rowRenderer}
                overscanRowCount={10}
                role="group"
                className="outline-none"
                aria-label={localize('com_ui_chats')}
                onRowsRendered={handleRowsRendered}
                tabIndex={-1}
                style={{ outline: 'none', scrollbarGutter: 'stable' }}
                containerRole="presentation"
              />
            )}
          </AutoSizer>
        </div>
      )}
    </div>
  );
};

export { DateLabel };
export default memo(Conversations);
