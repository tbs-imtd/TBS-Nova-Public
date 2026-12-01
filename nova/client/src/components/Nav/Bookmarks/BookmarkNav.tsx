import { useRef, useState, useId, useMemo, useCallback } from 'react';
import * as Ariakit from '@ariakit/react';
import { CrossCircledIcon } from '@radix-ui/react-icons';
import { DropdownPopup, TooltipAnchor } from '@librechat/client';
import { CheckIcon, ListFilter, Plus, Settings2, Tag } from 'lucide-react';
import type * as t from '~/common';
import type { FC } from 'react';
import { BookmarkEditDialog } from '~/components/Bookmarks';
import { BookmarkContext } from '~/Providers/BookmarkContext';
import { useGetConversationTags } from '~/data-provider';
import { useLocalize } from '~/hooks';
import useChatCategoryColors from '~/hooks/useChatCategoryColors';
import { BookmarkManageDialog } from '~/components/SidePanel/Bookmarks';
import { cn } from '~/utils';

type BookmarkNavProps = {
  tags: string[];
  setTags: (tags: string[]) => void;
  isSmallScreen?: boolean;
  isCompactHeight?: boolean;
  iconOnly?: boolean;
  variant?: 'category' | 'filter';
  actionSlot?: React.ReactNode;
};

const BookmarkNav: FC<BookmarkNavProps> = ({
  tags,
  setTags,
  isSmallScreen,
  isCompactHeight = false,
  iconOnly = false,
  variant = 'category',
  actionSlot,
}: BookmarkNavProps) => {
  const localize = useLocalize();
  const menuId = useId();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isManageOpen, setIsManageOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { data } = useGetConversationTags();
  const { getColor } = useChatCategoryColors();

  const label = useMemo(
    () => (tags.length > 0 ? tags.join(', ') : localize('com_ui_bookmarks')),
    [tags, localize],
  );

  const buttonAriaLabel = useMemo(() => {
    if (tags.length === 0) {
      return localize('com_ui_bookmarks');
    }
    return localize('com_ui_bookmarks_count_selected', { count: tags.length });
  }, [tags.length, localize]);

  const bookmarks = useMemo(() => data?.filter((tag) => tag.count > 0) ?? [], [data]);

  const triggerIcon = useMemo(() => {
    if (variant === 'filter') {
      return <ListFilter aria-hidden="true" className="h-4 w-4 text-text-primary" />;
    }
    if (tags.length > 0) {
      return <Tag aria-hidden="true" className="h-5 w-5 text-gc-navy dark:text-gc-navy-light" />;
    }
    return <Tag aria-hidden="true" className="h-5 w-5 text-text-secondary" />;
  }, [tags.length, variant]);

  const handleTagClick = useCallback(
    (tag: string) => {
      if (tags.includes(tag)) {
        setTags(tags.filter((t) => t !== tag));
      } else {
        setTags([...tags, tag]);
      }
      setIsMenuOpen(false);
    },
    [tags, setTags],
  );

  const handleClear = useCallback(() => {
    setTags([]);
    setIsMenuOpen(false);
  }, [setTags]);

  const handleCreateOpen = useCallback(() => {
    setIsMenuOpen(false);
    setIsCreateOpen(true);
  }, []);

  const handleManageOpen = useCallback(() => {
    setIsMenuOpen(false);
    setIsManageOpen(true);
  }, []);

  const dropdownItems: t.MenuItemProps[] = useMemo(() => {
    const items: t.MenuItemProps[] = [
      {
        id: 'clear-all',
        label: localize('com_ui_show_all_chats'),
        icon: <CrossCircledIcon className="size-4" />,
        onClick: handleClear,
      },
    ];

    if (bookmarks.length === 0) {
      items.push({
        id: 'no-bookmarks',
        label: localize('com_ui_no_bookmarks'),
        icon: '🤔',
        disabled: true,
      });
    } else {
      for (const bookmark of bookmarks) {
        const isSelected = tags.includes(bookmark.tag);
        const color = getColor(bookmark.tag);
        items.push({
          id: bookmark.tag,
          label: bookmark.tag,
          icon:
            isSelected === true ? (
              <div className="flex items-center gap-1">
                <span
                  className="inline-block size-2 rounded-full"
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <CheckIcon className="size-3 text-text-secondary" aria-hidden="true" />
              </div>
            ) : (
              <span
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
            ),
          onClick: () => handleTagClick(bookmark.tag),
          ariaChecked: isSelected,
        });
      }
    }

    items.push(
      { separate: true },
      {
        id: 'create-bookmark',
        label: localize('com_ui_bookmarks_new'),
        icon: <Plus className="size-4" />,
        onClick: handleCreateOpen,
      },
      {
        id: 'manage-bookmarks',
        label: localize('com_ui_bookmarks_manage'),
        icon: <Settings2 className="size-4" />,
        onClick: handleManageOpen,
      },
    );

    return items;
  }, [
    bookmarks,
    tags,
    localize,
    getColor,
    handleTagClick,
    handleClear,
    handleCreateOpen,
    handleManageOpen,
  ]);

  return (
    <BookmarkContext.Provider value={{ bookmarks: data || [] }}>
      <BookmarkEditDialog
        context="BookmarkNav"
        open={isCreateOpen}
        setOpen={setIsCreateOpen}
        triggerRef={menuButtonRef}
      />
      <BookmarkManageDialog
        open={isManageOpen}
        setOpen={setIsManageOpen}
        triggerRef={menuButtonRef}
      />
      <div
        className={cn(
          'my-1 flex items-center gap-2',
          iconOnly ? 'my-0' : '',
          isSmallScreen ? 'gap-2.5' : '',
        )}
      >
        <DropdownPopup
          portal={true}
          menuId={menuId}
          focusLoop={true}
          sameWidth={!iconOnly}
          isOpen={isMenuOpen}
          unmountOnHide={true}
          setIsOpen={setIsMenuOpen}
          keyPrefix="bookmark-nav-"
          className={cn('z-[125]', iconOnly ? 'min-w-56 max-w-72' : '')}
          trigger={
            <TooltipAnchor
              description={label}
              render={
                <Ariakit.MenuButton
                  ref={menuButtonRef}
                  id="bookmark-nav-menu-button"
                  aria-label={buttonAriaLabel}
                  aria-pressed={tags.length > 0}
                  className={cn(
                    variant === 'filter'
                      ? 'relative inline-flex size-9 flex-none items-center justify-center rounded-lg border border-input bg-transparent text-text-primary transition-all duration-200 ease-in-out hover:bg-accent hover:text-accent-foreground focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-ring-primary'
                      : 'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-sm transition-colors duration-200 hover:bg-surface-hover focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
                    iconOnly && variant !== 'filter'
                      ? 'h-9 w-9 flex-none justify-center px-0'
                      : '',
                    isCompactHeight ? 'h-9' : 'h-10',
                    isMenuOpen ? 'bg-surface-hover' : '',
                    tags.length > 0 ? 'bg-surface-secondary' : '',
                    isSmallScreen ? 'h-12' : '',
                  )}
                  data-testid="bookmark-menu"
                >
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center">
                    {triggerIcon}
                  </span>
                  <span
                    className={cn(
                      'grow overflow-hidden whitespace-nowrap text-left text-sm font-medium text-text-primary',
                      iconOnly ? 'sr-only' : '',
                    )}
                  >
                    {label}
                  </span>
                </Ariakit.MenuButton>
              }
            />
          }
          items={dropdownItems}
        />
        {actionSlot}
      </div>
    </BookmarkContext.Provider>
  );
};

export default BookmarkNav;
