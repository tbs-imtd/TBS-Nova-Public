import { useState, useId, useRef, memo, useCallback, useMemo } from 'react';
import * as Ariakit from '@ariakit/react';
import { useParams, useNavigate } from 'react-router-dom';
import { Constants, PermissionTypes, Permissions, QueryKeys } from 'librechat-data-provider';
import { useQueryClient } from '@tanstack/react-query';
import { DropdownPopup, Spinner, useToastContext } from '@librechat/client';
import {
  Ellipsis,
  CopyPlus,
  Archive,
  Pen,
  Trash,
  Plus,
  Upload,
  CheckIcon,
  Tag,
} from 'lucide-react';
import type { MenuItemProps } from '@librechat/client';
import type { MouseEvent, SetStateAction } from 'react';
import type { TConversation, TConversationTag, TMessage } from 'librechat-data-provider';
import {
  useDuplicateConversationMutation,
  useDeleteConversationMutation,
  useArchiveConvoMutation,
  useConversationTagsQuery,
  useTagConversationMutation,
} from '~/data-provider';
import {
  useBookmarkSuccess,
  useHasAccess,
  useLocalize,
  useNavigateToConvo,
  useNewConvo,
} from '~/hooks';
import { NotificationSeverity } from '~/common';
import { BookmarkContext } from '~/Providers/BookmarkContext';
import { BookmarkEditDialog } from '~/components/Bookmarks';
import ExportModal from '~/components/Nav/ExportConversation/ExportModal';
import useChatCategoryColors from '~/hooks/useChatCategoryColors';
import DeleteButton from './DeleteButton';
import { cn } from '~/utils';

function ConvoOptions({
  conversation,
  conversationId,
  title,
  category,
  isTemporary = false,
  retainView,
  renameHandler,
  isPopoverActive,
  setIsPopoverActive,
  onDialogOpenChange,
  isActiveConvo,
  isShiftHeld = false,
}: {
  conversation: TConversation;
  conversationId: string | null;
  title: string | null;
  category?: string | null;
  isTemporary?: boolean;
  retainView: () => void;
  renameHandler: (e: MouseEvent) => void;
  isPopoverActive: boolean;
  setIsPopoverActive: (open: boolean) => void;
  onDialogOpenChange?: (open: boolean) => void;
  isActiveConvo: boolean;
  isShiftHeld?: boolean;
}) {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { navigateToConvo } = useNavigateToConvo();
  const { showToast } = useToastContext();
  const { getColor } = useChatCategoryColors();
  const hasAccessToBookmarks = useHasAccess({
    permissionType: PermissionTypes.BOOKMARKS,
    permission: Permissions.USE,
  });

  const navigate = useNavigate();
  const { conversationId: currentConvoId } = useParams();
  const { newConversation } = useNewConvo();
  const updateConvoTags = useBookmarkSuccess(conversationId ?? '');
  const normalizedCategory = (category ?? '').trim();
  const isCategorizeAvailable =
    hasAccessToBookmarks &&
    !isTemporary &&
    conversationId != null &&
    conversationId !== '' &&
    conversationId !== Constants.NEW_CONVO &&
    conversationId !== 'search';

  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const exportButtonRef = useRef<HTMLButtonElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const newCategoryRef = useRef<HTMLButtonElement>(null);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showCategorizeDialog, setShowCategorizeDialog] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const archiveConvoMutation = useArchiveConvoMutation();
  const categorizeMutation = useTagConversationMutation(conversationId ?? '', {
    onSuccess: (newTags: string[]) => {
      updateConvoTags(newTags);
      setIsPopoverActive(false);
    },
    onError: () => {
      showToast({
        message: localize('com_ui_bookmarks_update_error'),
        severity: NotificationSeverity.ERROR,
        showIcon: true,
      });
    },
  });
  const { data: conversationTags = [] } = useConversationTagsQuery({
    enabled: isCategorizeAvailable,
  });

  const deleteMutation = useDeleteConversationMutation({
    onSuccess: () => {
      if (currentConvoId === conversationId || currentConvoId === 'new') {
        newConversation();
        navigate('/c/new', { replace: true });
      }
      retainView();
      showToast({
        message: localize('com_ui_convo_delete_success'),
        severity: NotificationSeverity.SUCCESS,
        showIcon: true,
      });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_convo_delete_error'),
        severity: NotificationSeverity.ERROR,
        showIcon: true,
      });
    },
  });

  const duplicateConversation = useDuplicateConversationMutation({
    onSuccess: (data) => {
      navigateToConvo(data.conversation);
      showToast({
        message: localize('com_ui_duplication_success'),
        status: 'success',
      });
      setIsPopoverActive(false);
    },
    onMutate: () => {
      showToast({
        message: localize('com_ui_duplication_processing'),
        status: 'info',
      });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_duplication_error'),
        status: 'error',
      });
    },
  });

  const isDuplicateLoading = duplicateConversation.isLoading;
  const isArchiveLoading = archiveConvoMutation.isLoading;
  const isDeleteLoading = deleteMutation.isLoading;

  const exportHandler = useCallback(() => {
    onDialogOpenChange?.(true);
    setShowExportDialog(true);
    setIsPopoverActive(false);
  }, [onDialogOpenChange, setIsPopoverActive]);

  const deleteHandler = useCallback(() => {
    onDialogOpenChange?.(true);
    setShowDeleteDialog(true);
    setIsPopoverActive(false);
  }, [onDialogOpenChange, setIsPopoverActive]);

  const handleExportDialogChange = useCallback(
    (open: SetStateAction<boolean>) => {
      setShowExportDialog((prev) => {
        const next = typeof open === 'function' ? open(prev) : open;
        if (!next) {
          onDialogOpenChange?.(false);
        }
        return next;
      });
    },
    [onDialogOpenChange],
  );

  const handleDeleteDialogChange = useCallback(
    (open: boolean) => {
      setShowDeleteDialog(open);
      if (!open) {
        onDialogOpenChange?.(false);
      }
    },
    [onDialogOpenChange],
  );

  const handleCategorizeDialogChange = useCallback(
    (open: SetStateAction<boolean>) => {
      setShowCategorizeDialog((prev) => {
        const next = typeof open === 'function' ? open(prev) : open;
        if (!next) {
          onDialogOpenChange?.(false);
        }
        return next;
      });
    },
    [onDialogOpenChange],
  );

  const handleInstantDelete = useCallback(
    (e: MouseEvent) => {
      e.stopPropagation();
      const convoId = conversationId ?? '';
      if (!convoId) {
        return;
      }
      const messages = queryClient.getQueryData<TMessage[]>([QueryKeys.messages, convoId]);
      const thread_id = messages?.[messages.length - 1]?.thread_id;
      const endpoint = messages?.[messages.length - 1]?.endpoint;
      deleteMutation.mutate({ conversationId: convoId, thread_id, endpoint, source: 'button' });
    },
    [conversationId, deleteMutation, queryClient],
  );

  const handleArchiveClick = useCallback(
    async (e?: MouseEvent) => {
      e?.stopPropagation();
      const convoId = conversationId ?? '';
      if (!convoId) {
        return;
      }

      archiveConvoMutation.mutate(
        { conversationId: convoId, isArchived: true },
        {
          onSuccess: () => {
            setAnnouncement(localize('com_ui_convo_archived'));
            setTimeout(() => {
              setAnnouncement('');
            }, 10000);
            if (currentConvoId === convoId || currentConvoId === 'new') {
              newConversation();
              navigate('/c/new', { replace: true });
            }
            retainView();
            setIsPopoverActive(false);
          },
          onError: () => {
            showToast({
              message: localize('com_ui_archive_error'),
              severity: NotificationSeverity.ERROR,
              showIcon: true,
            });
          },
        },
      );
    },
    [
      conversationId,
      currentConvoId,
      archiveConvoMutation,
      navigate,
      newConversation,
      retainView,
      setIsPopoverActive,
      showToast,
      localize,
    ],
  );

  const handleDuplicateClick = useCallback(() => {
    duplicateConversation.mutate({
      conversationId: conversationId ?? '',
    });
  }, [conversationId, duplicateConversation]);

  const handleCategorize = useCallback(
    (selectedTag: string) => {
      if (!conversationId) {
        return;
      }

      const nextTags = normalizedCategory === selectedTag ? [] : [selectedTag];
      categorizeMutation.mutate({
        tag: selectedTag,
        tags: nextTags,
      });
    },
    [categorizeMutation, conversationId, normalizedCategory],
  );

  const categorySubItems = useMemo(() => {
    const items: MenuItemProps[] = [
      {
        id: '%___new___category___%',
        label: localize('com_ui_bookmarks_new'),
        icon: <Plus className="size-4" aria-hidden="true" />,
        hideOnClick: false,
        ref: newCategoryRef,
        render: (props) => <button {...props} />,
        onClick: () => {
          onDialogOpenChange?.(true);
          setShowCategorizeDialog(true);
          setIsPopoverActive(false);
        },
      },
    ];

    const sortedTags = [...conversationTags].sort((a, b) => a.position - b.position);

    for (const conversationTag of sortedTags) {
      const isSelected = normalizedCategory === conversationTag.tag;
      const color = getColor(conversationTag.tag);

      items.push({
        id: conversationTag.tag,
        label: conversationTag.tag,
        disabled: categorizeMutation.isLoading,
        icon: isSelected ? (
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
        onClick: () => handleCategorize(conversationTag.tag),
      });
    }

    return items;
  }, [
    categorizeMutation.isLoading,
    conversationTags,
    getColor,
    handleCategorize,
    localize,
    normalizedCategory,
    onDialogOpenChange,
    setIsPopoverActive,
  ]);

  const dropdownItems = useMemo(
    () => [
      {
        label: localize('com_endpoint_export'),
        onClick: exportHandler,
        icon: <Upload className="icon-sm mr-2 text-text-primary" aria-hidden="true" />,
        ariaHasPopup: 'dialog' as const,
        /** NOTE: THE FOLLOWING PROPS ARE REQUIRED FOR MENU ITEMS THAT OPEN DIALOGS */
        hideOnClick: false,
        ref: exportButtonRef,
        render: (props) => <button {...props} />,
      },
      {
        label: localize('com_ui_rename'),
        onClick: renameHandler,
        icon: <Pen className="icon-sm mr-2 text-text-primary" aria-hidden="true" />,
      },
      ...(isCategorizeAvailable
        ? [
            {
              label: localize('com_ui_bookmarks_add'),
              hideOnClick: false,
              icon: <Tag className="icon-sm mr-2 text-text-primary" aria-hidden="true" />,
              subItems: categorySubItems,
            },
          ]
        : []),
      {
        label: localize('com_ui_duplicate'),
        onClick: handleDuplicateClick,
        hideOnClick: false,
        icon: isDuplicateLoading ? (
          <Spinner className="size-4" />
        ) : (
          <CopyPlus className="icon-sm mr-2 text-text-primary" aria-hidden="true" />
        ),
      },
      {
        label: localize('com_ui_archive'),
        onClick: handleArchiveClick,
        hideOnClick: false,
        icon: isArchiveLoading ? (
          <Spinner className="size-4" />
        ) : (
          <Archive className="icon-sm mr-2 text-text-primary" aria-hidden="true" />
        ),
      },
      {
        label: localize('com_ui_delete'),
        onClick: deleteHandler,
        icon: <Trash className="icon-sm mr-2 text-text-primary" aria-hidden="true" />,
        ariaHasPopup: 'dialog' as const,
        ariaControls: 'delete-conversation-dialog',
        /** NOTE: THE FOLLOWING PROPS ARE REQUIRED FOR MENU ITEMS THAT OPEN DIALOGS */
        hideOnClick: false,
        ref: deleteButtonRef,
        render: (props) => <button {...props} />,
      },
    ],
    [
      localize,
      exportHandler,
      renameHandler,
      deleteHandler,
      isCategorizeAvailable,
      isArchiveLoading,
      isDuplicateLoading,
      categorySubItems,
      handleArchiveClick,
      handleDuplicateClick,
    ],
  );

  const buttonClassName = cn(
    // Keep action button focus ring inside the icon button so it does not visually stack with the row focus ring.
    'inline-flex h-7 w-7 items-center justify-center rounded-md border-none p-0 text-sm font-medium ring-ring-primary transition-all duration-200 ease-in-out focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50',
    isActiveConvo === true || isPopoverActive
      ? 'opacity-100'
      : 'opacity-0 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[open]:opacity-100',
  );

  if (
    isShiftHeld &&
    isActiveConvo &&
    !isPopoverActive &&
    !showExportDialog &&
    !showDeleteDialog &&
    !showCategorizeDialog
  ) {
    return (
      <div className="flex items-center gap-0.5">
        <button
          aria-label={localize('com_ui_archive')}
          className={cn(buttonClassName, 'hover:bg-surface-hover')}
          onClick={handleArchiveClick}
          disabled={isArchiveLoading}
        >
          {isArchiveLoading ? (
            <Spinner className="size-4" />
          ) : (
            <Archive className="icon-md text-text-secondary" aria-hidden={true} />
          )}
        </button>
        <button
          aria-label={localize('com_ui_delete')}
          className={cn(buttonClassName, 'hover:bg-surface-hover')}
          onClick={handleInstantDelete}
          disabled={isDeleteLoading}
        >
          {isDeleteLoading ? (
            <Spinner className="size-4" />
          ) : (
            <Trash className="icon-md text-text-secondary" aria-hidden={true} />
          )}
        </button>
      </div>
    );
  }

  return (
    <>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      <DropdownPopup
        portal={true}
        menuId={menuId}
        focusLoop={true}
        className="z-[125]"
        unmountOnHide={true}
        isOpen={isPopoverActive}
        setIsOpen={setIsPopoverActive}
        trigger={
          <Ariakit.MenuButton
            ref={menuButtonRef}
            id={`conversation-menu-${conversationId}`}
            aria-label={localize('com_nav_convo_menu_options')}
            aria-expanded={isPopoverActive}
            className={cn(
              // Keep trigger focus ring inset to avoid a second outer halo around focused convo rows.
              'inline-flex h-7 w-7 items-center justify-center gap-2 rounded-md border-none p-0 text-sm font-medium ring-ring-primary transition-all duration-200 ease-in-out focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50',
              isActiveConvo === true || isPopoverActive
                ? 'opacity-100'
                : 'opacity-0 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[open]:opacity-100',
            )}
            onClick={(e: MouseEvent<HTMLButtonElement>) => {
              e.stopPropagation();
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLButtonElement>) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
              }
            }}
          >
            <Ellipsis className="icon-md text-text-secondary" aria-hidden={true} />
          </Ariakit.MenuButton>
        }
        items={dropdownItems}
      />
      {showExportDialog && (
        <ExportModal
          open={showExportDialog}
          onOpenChange={handleExportDialogChange}
          conversation={conversation}
          triggerRef={menuButtonRef}
        />
      )}
      {showDeleteDialog && (
        <DeleteButton
          title={title ?? ''}
          retainView={retainView}
          triggerRef={menuButtonRef}
          setMenuOpen={setIsPopoverActive}
          showDeleteDialog={showDeleteDialog}
          conversationId={conversationId ?? ''}
          setShowDeleteDialog={handleDeleteDialogChange}
        />
      )}
      {showCategorizeDialog && (
        <BookmarkContext.Provider value={{ bookmarks: conversationTags as TConversationTag[] }}>
          <BookmarkEditDialog
            open={showCategorizeDialog}
            setOpen={handleCategorizeDialogChange}
            tags={normalizedCategory ? [normalizedCategory] : []}
            setTags={updateConvoTags}
            triggerRef={menuButtonRef}
            conversationId={conversationId ?? ''}
            context="ConvoOptions - BookmarkEditDialog"
          />
        </BookmarkContext.Provider>
      )}
    </>
  );
}

export default memo(ConvoOptions, (prevProps, nextProps) => {
  return (
    prevProps.conversation === nextProps.conversation &&
    prevProps.conversationId === nextProps.conversationId &&
    prevProps.title === nextProps.title &&
    prevProps.category === nextProps.category &&
    prevProps.isTemporary === nextProps.isTemporary &&
    prevProps.isPopoverActive === nextProps.isPopoverActive &&
    prevProps.isActiveConvo === nextProps.isActiveConvo &&
    prevProps.isShiftHeld === nextProps.isShiftHeld
  );
});
