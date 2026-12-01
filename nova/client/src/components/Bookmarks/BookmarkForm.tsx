import React, { useEffect, useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { QueryKeys } from 'librechat-data-provider';
import { Controller, useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { Checkbox, Label, TextareaAutosize, Input, useToastContext } from '@librechat/client';
import type { TConversationTag, TConversationTagRequest } from 'librechat-data-provider';
import { useBookmarkContext } from '~/Providers/BookmarkContext';
import { useConversationTagMutation } from '~/data-provider';
import useChatCategoryColors, {
  getDeterministicChatCategoryColor,
} from '~/hooks/useChatCategoryColors';
import { useLocalize } from '~/hooks';
import languageStore from '~/store/language';
import { cn, logger } from '~/utils';

type TBookmarkFormProps = {
  tags?: string[];
  bookmark?: TConversationTag;
  conversationId?: string;
  formRef: React.RefObject<HTMLFormElement>;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mutation: ReturnType<typeof useConversationTagMutation>;
};
const BookmarkForm = ({
  tags,
  bookmark,
  mutation,
  conversationId,
  setOpen,
  formRef,
}: TBookmarkFormProps) => {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const { bookmarks } = useBookmarkContext();
  const { colors, palette, setColor, clearColor } = useChatCategoryColors();

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    control,
    formState: { errors },
  } = useForm<TConversationTagRequest>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      tag: bookmark?.tag ?? '',
      description: bookmark?.description ?? '',
      conversationId: conversationId ?? '',
      addToConversation: conversationId != null && conversationId ? true : false,
    },
  });

  useEffect(() => {
    if (bookmark && bookmark.tag) {
      setValue('tag', bookmark.tag);
      setValue('description', bookmark.description ?? '');
    }
  }, [bookmark, setValue]);

  const lang = useRecoilValue(languageStore.lang);
  const isFrench = (lang ?? '').toLowerCase().startsWith('fr');
  const categorySuggestions = useMemo(
    () =>
      isFrench
        ? [
            'PMA',
            'Notes de breffage',
            'Projets',
            'Analyse de politiques',
            'Préparation de réunion',
            'Rédaction',
            'Recherche',
            'Synthèses',
          ]
        : [
            'PMA',
            'Briefing notes',
            'Projects',
            'Policy analysis',
            'Meeting prep',
            'Drafting',
            'Research',
            'Summaries',
          ],
    [isFrench],
  );

  const watchedTag = watch('tag') ?? '';
  const normalizedWatchedTag = watchedTag.trim();
  const initialColorOverride = bookmark?.tag ? colors[bookmark.tag.trim()] : undefined;
  const [colorOverride, setColorOverride] = useState<string | undefined>(initialColorOverride);

  useEffect(() => {
    setColorOverride(initialColorOverride);
  }, [initialColorOverride]);

  const previewColor = colorOverride ?? getDeterministicChatCategoryColor(normalizedWatchedTag);

  const onSubmit = (data: TConversationTagRequest) => {
    logger.log('tag_mutation', 'BookmarkForm - onSubmit: data', data);
    if (mutation.isLoading) {
      return;
    }

    const normalizedTag = (data.tag ?? '').trim();
    const normalizedDescription = (data.description ?? '').trim();
    const isEditing = bookmark != null;
    const payload: TConversationTagRequest = {
      ...data,
      tag: normalizedTag,
      description: normalizedDescription,
    };

    const tagOrDescriptionChanged =
      isEditing === false ||
      normalizedTag !== (bookmark?.tag ?? '').trim() ||
      normalizedDescription !== (bookmark?.description ?? '').trim();

    const colorChanged = isEditing === true && initialColorOverride !== colorOverride;

    if (tagOrDescriptionChanged === false && colorChanged === false) {
      return;
    }

    const persistColors = () => {
      if (!normalizedTag) {
        return;
      }
      if (colorOverride) {
        setColor(normalizedTag, colorOverride);
      } else {
        clearColor(normalizedTag);
      }
      if (bookmark?.tag && bookmark.tag.trim() !== normalizedTag) {
        clearColor(bookmark.tag);
      }
    };

    if (tagOrDescriptionChanged === false && colorChanged === true) {
      persistColors();
      showToast({ message: localize('com_ui_bookmarks_update_success') });
      setOpen(false);
      return;
    }

    if (payload.tag != null && (tags ?? []).includes(payload.tag)) {
      showToast({
        message: localize('com_ui_bookmarks_create_exists'),
        status: 'warning',
      });
      return;
    }
    const allTags =
      queryClient.getQueryData<TConversationTag[]>([QueryKeys.conversationTags]) ?? [];
    if (allTags.some((tag) => tag.tag === payload.tag && tag.tag !== bookmark?.tag)) {
      showToast({
        message: localize('com_ui_bookmarks_create_exists'),
        status: 'warning',
      });
      return;
    }

    mutation.mutate(payload, {
      onSuccess: () => {
        persistColors();
        setOpen(false);
      },
    });
  };

  return (
    <form
      ref={formRef}
      aria-label={localize('com_ui_bookmarks_form_label')}
      method="POST"
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="space-y-4">
        {/* Tag name input */}
        <div className="space-y-2">
          <Label htmlFor="bookmark-tag" className="text-sm font-medium text-text-primary">
            {localize('com_ui_bookmarks_title')}
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-text-secondary">
              {localize('com_ui_chat_categories_suggestions')}
            </span>
            <div className="flex flex-wrap gap-2">
              {categorySuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() =>
                    setValue('tag', suggestion, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    })
                  }
                  className={cn(
                    'rounded-full border border-border-light bg-transparent px-2 py-0.5 text-xs text-text-secondary',
                    'transition-colors duration-200 hover:bg-surface-hover',
                  )}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
          <Input
            type="text"
            id="bookmark-tag"
            aria-label={localize('com_ui_bookmarks_title')}
            {...register('tag', {
              required: localize('com_ui_field_required'),
              maxLength: {
                value: 128,
                message: localize('com_ui_field_max_length', {
                  field: localize('com_ui_bookmarks_title'),
                  length: 128,
                }),
              },
              validate: (value) => {
                return (
                  value === bookmark?.tag ||
                  bookmarks.every((bookmark) => bookmark.tag !== value) ||
                  localize('com_ui_bookmarks_tag_exists')
                );
              },
            })}
            className="w-full"
            aria-invalid={!!errors.tag}
            placeholder={localize('com_ui_enter_name')}
            aria-describedby={errors.tag ? 'bookmark-tag-error' : undefined}
          />
          {errors.tag && (
            <span id="bookmark-tag-error" role="alert" className="text-sm text-red-500">
              {errors.tag.message}
            </span>
          )}
        </div>

        {/* Color selection */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium text-text-primary">
              {localize('com_ui_chat_categories_color')}
            </Label>
            <button
              type="button"
              onClick={() => setColorOverride(undefined)}
              className="text-xs font-medium text-text-secondary hover:text-text-primary"
            >
              {localize('com_ui_chat_categories_color_auto')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="size-3 rounded-full border border-border-light"
              style={{ backgroundColor: previewColor }}
              aria-hidden="true"
            />
            {palette.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setColorOverride(color)}
                className={cn(
                  'size-6 rounded-full border border-border-light transition-all duration-150',
                  colorOverride === color ? 'ring-2 ring-gc-navy ring-offset-1' : '',
                )}
                style={{ backgroundColor: color }}
                aria-label={color}
              />
            ))}
          </div>
        </div>

        {/* Description textarea */}
        <div className="space-y-2">
          <Label
            id="bookmark-description-label"
            htmlFor="bookmark-description"
            className="text-sm font-medium text-text-primary"
          >
            {localize('com_ui_bookmarks_description')}
          </Label>
          <TextareaAutosize
            {...register('description', {
              maxLength: {
                value: 1048,
                message: localize('com_ui_field_max_length', {
                  field: localize('com_ui_bookmarks_description'),
                  length: 1048,
                }),
              },
            })}
            id="bookmark-description"
            disabled={false}
            placeholder={localize('com_ui_enter_description')}
            className={cn(
              'min-h-[100px] w-full resize-none rounded-lg border border-border-light',
              'bg-transparent px-3 py-2 text-sm text-text-primary',
              'placeholder:text-text-tertiary',
              'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-heavy',
            )}
            aria-labelledby="bookmark-description-label"
          />
        </div>

        {/* Add to conversation checkbox */}
        {conversationId != null && conversationId && (
          <div className="flex items-center gap-2">
            <Controller
              name="addToConversation"
              control={control}
              render={({ field }) => (
                <Checkbox
                  {...field}
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className="size-4 cursor-pointer"
                  value={field.value?.toString()}
                  aria-label={localize('com_ui_bookmarks_add_to_conversation')}
                />
              )}
            />
            <button
              type="button"
              aria-label={localize('com_ui_bookmarks_add_to_conversation')}
              className="cursor-pointer text-sm text-text-primary"
              onClick={() =>
                setValue('addToConversation', !(getValues('addToConversation') ?? false), {
                  shouldDirty: true,
                })
              }
            >
              {localize('com_ui_bookmarks_add_to_conversation')}
            </button>
          </div>
        )}
      </div>
    </form>
  );
};

export default BookmarkForm;
