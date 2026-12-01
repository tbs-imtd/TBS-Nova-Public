import type { ReactNode } from 'react';
import type { TFile } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import { getArtifactFileTypeLabel, getArtifactFilePresentation } from '~/utils/filePresentation';
import { getFileType, cn } from '~/utils';
import { useLocalize } from '~/hooks';
import FilePreview from './FilePreview';
import RemoveFile from './RemoveFile';

const FileContainer = ({
  file,
  overrideType,
  displayName,
  subtitle,
  buttonClassName,
  containerClassName,
  contentClassName,
  fileNameClassName,
  fileTypeClassName,
  removeButtonClassName,
  removeIconClassName,
  onDelete,
  onClick,
}: {
  file: Partial<ExtendedFile | TFile>;
  overrideType?: string;
  /**
   * Optional pre-computed label for the chip. Callers in code-execution
   * artifact contexts pass the de-suffixed name; upload chips and
   * persisted user files leave this undefined and render the raw filename.
   */
  displayName?: string;
  /**
   * Optional override for the subtitle line (defaults to the file
   * type's localized title — e.g. "PowerPoint Presentation"). Used by
   * the deferred-preview flow to surface "Preparing preview…" /
   * "Preview unavailable" inline within the chip rather than as a
   * loose-feeling annotation below it. Pass a ReactNode so callers
   * can include icons (spinner, alert) alongside the text.
   */
  subtitle?: ReactNode;
  buttonClassName?: string;
  containerClassName?: string;
  contentClassName?: string;
  fileNameClassName?: string;
  fileTypeClassName?: string;
  removeButtonClassName?: string;
  removeIconClassName?: string;
  onDelete?: () => void;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}) => {
  const localize = useLocalize();
  const visibleName = displayName ?? file.filename ?? '';
  const filePresentation = getArtifactFilePresentation(visibleName, file.type);
  const fileType =
    filePresentation.kind === 'generic'
      ? getFileType(overrideType ?? file.type)
      : filePresentation.fileType;
  const localizedFileType = getArtifactFileTypeLabel(filePresentation, localize);

  return (
    <div
      className={cn('group relative inline-block text-sm text-text-primary', containerClassName)}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={visibleName}
        className={cn(
          'relative overflow-hidden rounded-2xl border border-border-light bg-surface-hover-alt',
          buttonClassName,
        )}
      >
        {/* Keep width customizable so specific surfaces can tune file card density. */}
        <div className={cn('w-56 p-1.5', contentClassName)}>
          <div className="flex flex-row items-center gap-2">
            <FilePreview file={file} fileType={fileType} className="relative" />
            <div className="overflow-hidden">
              <div className={cn('truncate font-medium', fileNameClassName)} title={visibleName}>
                {visibleName}
              </div>
              {subtitle != null ? (
                subtitle
              ) : (
                <div
                  className={cn('truncate text-text-secondary', fileTypeClassName)}
                  title={localizedFileType ?? fileType.title}
                >
                  {localizedFileType ?? fileType.title}
                </div>
              )}
            </div>
          </div>
        </div>
      </button>
      {onDelete && (
        <RemoveFile
          onRemove={onDelete}
          className={removeButtonClassName}
          iconClassName={removeIconClassName}
        />
      )}
    </div>
  );
};

export default FileContainer;
