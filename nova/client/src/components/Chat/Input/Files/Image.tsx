import { FileSources } from 'librechat-data-provider';
import ImagePreview from './ImagePreview';
import RemoveFile from './RemoveFile';

const Image = ({
  imageBase64,
  url,
  onDelete,
  progress = 1,
  source = FileSources.local,
  containerClassName,
  frameClassName,
  previewClassName,
  removeButtonClassName,
  removeIconClassName,
}: {
  imageBase64?: string;
  url?: string;
  onDelete: () => void;
  progress: number; // between 0 and 1
  source?: FileSources;
  containerClassName?: string;
  frameClassName?: string;
  previewClassName?: string;
  removeButtonClassName?: string;
  removeIconClassName?: string;
}) => {
  return (
    <div
      className={
        containerClassName ?? 'group relative inline-block text-sm text-black/70 dark:text-white/90'
      }
    >
      <div
        className={
          frameClassName ??
          'relative overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-600'
        }
      >
        <ImagePreview
          source={source}
          imageBase64={imageBase64}
          url={url}
          progress={progress}
          className={previewClassName}
        />
      </div>
      <RemoveFile
        onRemove={onDelete}
        className={removeButtonClassName}
        iconClassName={removeIconClassName}
      />
    </div>
  );
};

export default Image;
