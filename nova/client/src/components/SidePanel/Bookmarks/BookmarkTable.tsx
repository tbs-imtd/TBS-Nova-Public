import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, FilterInput, OGDialogTrigger, TooltipAnchor } from '@librechat/client';
import type { ConversationTagsResponse, TConversationTag } from 'librechat-data-provider';
import { BookmarkContext, useBookmarkContext } from '~/Providers/BookmarkContext';
import {
  PANEL_CREATE_BUTTON_CLASS,
  PANEL_FILTER_LABEL_CLASS,
} from '~/components/UnifiedSidebar/styles';
import PanelPagination from '~/components/SidePanel/common/PanelPagination';
import { BookmarkEditDialog } from '~/components/Bookmarks';
import BookmarkList from './BookmarkList';
import { useLocalize } from '~/hooks';

const pageSize = 10;

const removeDuplicates = (bookmarks: TConversationTag[]) => {
  const seen = new Set();
  return bookmarks.filter((bookmark) => {
    const duplicate = seen.has(bookmark._id);
    seen.add(bookmark._id);
    return !duplicate;
  });
};

const BookmarkTable = () => {
  const localize = useLocalize();
  const [rows, setRows] = useState<ConversationTagsResponse>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const { bookmarks = [] } = useBookmarkContext();

  useEffect(() => {
    const _bookmarks = removeDuplicates(bookmarks).sort((a, b) => a.position - b.position);
    setRows(_bookmarks);
  }, [bookmarks]);

  // Reset page when search changes
  useEffect(() => {
    setPageIndex(0);
  }, [searchQuery]);

  const moveRow = useCallback((dragIndex: number, hoverIndex: number) => {
    setRows((prevTags: TConversationTag[]) => {
      const updatedRows = [...prevTags];
      const [movedRow] = updatedRows.splice(dragIndex, 1);
      updatedRows.splice(hoverIndex, 0, movedRow);
      return updatedRows.map((row, index) => ({ ...row, position: index }));
    });
  }, []);

  const filteredRows = rows.filter(
    (row) => row.tag && row.tag.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const currentRows = filteredRows.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
  const totalPages = Math.ceil(filteredRows.length / pageSize);

  return (
    <BookmarkContext.Provider value={{ bookmarks }}>
      <div role="region" aria-label={localize('com_ui_bookmarks')} className="space-y-2 px-3 pb-3">
        {/* Header: Filter + Create Button */}
        <div className="flex items-center gap-2">
          <FilterInput
            inputId="bookmarks-filter"
            label={localize('com_ui_bookmarks_filter')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            containerClassName="flex-1"
            labelClassName={PANEL_FILTER_LABEL_CLASS}
          />
          <BookmarkEditDialog context="BookmarkTable" open={createOpen} setOpen={setCreateOpen}>
            <OGDialogTrigger asChild>
              <TooltipAnchor
                description={localize('com_ui_bookmarks_new')}
                side="bottom"
                render={
                  <Button
                    variant="outline"
                    size="icon"
                    className={PANEL_CREATE_BUTTON_CLASS}
                    aria-label={localize('com_ui_bookmarks_new')}
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </Button>
                }
              />
            </OGDialogTrigger>
          </BookmarkEditDialog>
        </div>

        {/* Bookmark List */}
        <BookmarkList
          bookmarks={currentRows}
          moveRow={moveRow}
          isFiltered={searchQuery.length > 0}
        />

        <div className="flex justify-end">
          <PanelPagination
            pageIndex={pageIndex}
            totalPages={totalPages}
            onPageChange={setPageIndex}
          />
        </div>
      </div>
    </BookmarkContext.Provider>
  );
};

export default BookmarkTable;
