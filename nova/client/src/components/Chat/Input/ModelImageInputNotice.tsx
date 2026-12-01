import { memo, useCallback } from 'react';
import { ImageOff } from 'lucide-react';
import type { ExtendedFile, FileSetter } from '~/common';
import { useDeleteFilesMutation } from '~/data-provider';
import { useFileDeletion } from '~/hooks/Files';
import { useLocalize } from '~/hooks';

type ModelImageInputNoticeProps = {
  /** Composer images the selected model cannot read; removable here. */
  pendingImages: ExtendedFile[];
  /** Earlier images on the active branch, which the server would resend to the model. */
  hasHistoryImages: boolean;
  setFiles: FileSetter;
  /** Restores focus once the removal button disappears. */
  onImagesRemoved: () => void;
};

/** Explains why send is blocked for a text-only model and offers the available remedy. */
function ModelImageInputNotice({
  pendingImages,
  hasHistoryImages,
  setFiles,
  onImagesRemoved,
}: ModelImageInputNoticeProps) {
  const localize = useLocalize();
  const { mutateAsync } = useDeleteFilesMutation();
  const { deleteFile } = useFileDeletion({ mutateAsync });
  const blocked = pendingImages.length > 0 || hasHistoryImages;
  const message =
    pendingImages.length > 0
      ? localize('com_ui_model_image_input_unsupported_pending')
      : localize('com_ui_model_image_input_unsupported_history');

  const removeImages = useCallback(() => {
    for (const file of pendingImages) {
      deleteFile({ file, setFiles });
    }
    onImagesRemoved();
  }, [deleteFile, onImagesRemoved, pendingImages, setFiles]);

  return (
    <>
      {/* Mounted before the notice appears so its text is announced when the block starts. */}
      <div role="status" aria-live="polite" className="sr-only">
        {blocked ? message : ''}
      </div>
      {blocked && (
        <div
          data-testid="model-image-input-notice"
          className="mx-5 mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border-medium bg-surface-secondary px-3 py-2 text-sm text-text-primary"
        >
          <ImageOff className="size-4 shrink-0" aria-hidden="true" />
          {/* Hidden from assistive technology: the status region above carries this text. */}
          <p className="min-w-0 flex-1" aria-hidden="true">
            {message}
          </p>
          {pendingImages.length > 0 && (
            <button
              type="button"
              onClick={removeImages}
              className="rounded-full border border-border-medium bg-surface-primary px-3 py-1 font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
            >
              {localize('com_ui_remove_images', { 0: pendingImages.length })}
            </button>
          )}
        </div>
      )}
    </>
  );
}

export default memo(ModelImageInputNotice);
