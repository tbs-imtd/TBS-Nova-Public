import { useEffect } from 'react';
import { useToastContext } from '@librechat/client';
import { EToolResources } from 'librechat-data-provider';
import type { ExtendedFile } from '~/common';
import { useDeleteFilesMutation } from '~/data-provider';
import { cn, logger, getCachedPreview } from '~/utils';
import { useFileDeletion } from '~/hooks/Files';
import FileContainer from './FileContainer';
import { useLocalize } from '~/hooks';
import Image from './Image';

export default function FileRow({
  files: _files,
  setFiles,
  abortUpload,
  setFilesLoading,
  assistant_id,
  agent_id,
  tool_resource,
  fileFilter,
  isRTL = false,
  Wrapper,
  rowClassName,
  rowStyleOverrides,
  itemClassName,
  itemStyleOverrides,
  imageContainerClassName,
  imageFrameClassName,
  imagePreviewClassName,
  fileContainerClassName,
  fileContainerButtonClassName,
  fileContainerContentClassName,
  fileContainerNameClassName,
  fileContainerTypeClassName,
  removeButtonClassName,
  removeIconClassName,
}: {
  files: Map<string, ExtendedFile> | undefined;
  abortUpload?: () => void;
  setFiles: React.Dispatch<React.SetStateAction<Map<string, ExtendedFile>>>;
  setFilesLoading?: React.Dispatch<React.SetStateAction<boolean>>;
  fileFilter?: (file: ExtendedFile) => boolean;
  assistant_id?: string;
  agent_id?: string;
  tool_resource?: EToolResources;
  isRTL?: boolean;
  Wrapper?: React.FC<{ children: React.ReactNode }>;
  rowClassName?: string;
  rowStyleOverrides?: React.CSSProperties;
  itemClassName?: string;
  itemStyleOverrides?: React.CSSProperties;
  imageContainerClassName?: string;
  imageFrameClassName?: string;
  imagePreviewClassName?: string;
  fileContainerClassName?: string;
  fileContainerButtonClassName?: string;
  fileContainerContentClassName?: string;
  fileContainerNameClassName?: string;
  fileContainerTypeClassName?: string;
  removeButtonClassName?: string;
  removeIconClassName?: string;
}) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  // Some surfaces (e.g., Agent Builder advanced mode) can render file rows
  // outside the chat provider; guard to avoid crashing when callback is absent.
  const safeSetFilesLoading: React.Dispatch<React.SetStateAction<boolean>> =
    setFilesLoading ??
    ((value) => {
      void value;
    });
  const files = Array.from(_files?.values() ?? []).filter((file) =>
    fileFilter ? fileFilter(file) : true,
  );

  const { mutateAsync } = useDeleteFilesMutation({
    onMutate: async () =>
      logger.log(
        'agents',
        'Deleting files: agent_id, assistant_id, tool_resource',
        agent_id,
        assistant_id,
        tool_resource,
      ),
    onSuccess: () => {
      console.log('Files deleted');
    },
    onError: (error) => {
      console.log('Error deleting files:', error);
    },
  });

  const { deleteFile } = useFileDeletion({ mutateAsync, agent_id, assistant_id, tool_resource });

  useEffect(() => {
    if (!setFilesLoading) return;
    if (files.length === 0) {
      safeSetFilesLoading(false);
      return;
    }

    if (files.some((file) => file.progress < 1)) {
      safeSetFilesLoading(true);
      return;
    }

    if (files.every((file) => file.progress === 1)) {
      safeSetFilesLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  if (files.length === 0) {
    return null;
  }

  const renderFiles = () => {
    const rowStyle = isRTL
      ? {
          display: 'flex',
          flexDirection: 'row-reverse',
          flexWrap: 'wrap',
          gap: '4px',
          width: '100%',
          maxWidth: '100%',
        }
      : {
          display: 'flex',
          flexWrap: 'wrap',
          gap: '4px',
          width: '100%',
          maxWidth: '100%',
        };

    return (
      <div
        className={cn('w-full max-w-full', rowClassName)}
        style={{ ...(rowStyle as React.CSSProperties), ...rowStyleOverrides }}
      >
        {files
          .reduce(
            (acc, current) => {
              if (!acc.map.has(current.file_id)) {
                acc.map.set(current.file_id, true);
                acc.uniqueFiles.push(current);
              }
              return acc;
            },
            { map: new Map(), uniqueFiles: [] as ExtendedFile[] },
          )
          .uniqueFiles.map((file: ExtendedFile, index: number) => {
            const handleDelete = () => {
              if (abortUpload && file.progress < 1) {
                abortUpload();
              }
              if (file.progress >= 1 && !file.attached) {
                showToast({
                  message: localize('com_ui_deleting_file'),
                  status: 'info',
                });
              }
              deleteFile({ file, setFiles });
            };
            const isImage = file.type?.startsWith('image') ?? false;
            let routingStatus: string | undefined;
            if (file.progress === 1 && file.tool_resource === EToolResources.file_search) {
              routingStatus = localize('com_ui_ready_to_reference');
            } else if (file.progress === 1 && file.tool_resource === EToolResources.execute_code) {
              routingStatus = localize('com_ui_ready_to_analyse');
            }

            return (
              <div
                key={index}
                className={itemClassName}
                style={{
                  flexBasis: '70px',
                  flexGrow: 0,
                  flexShrink: 0,
                  ...itemStyleOverrides,
                }}
              >
                {isImage ? (
                  <Image
                    url={getCachedPreview(file.file_id) ?? file.preview ?? file.filepath}
                    onDelete={handleDelete}
                    progress={file.progress}
                    source={file.source}
                    containerClassName={imageContainerClassName}
                    frameClassName={imageFrameClassName}
                    previewClassName={imagePreviewClassName}
                    removeButtonClassName={removeButtonClassName}
                    removeIconClassName={removeIconClassName}
                  />
                ) : (
                  <FileContainer
                    file={file}
                    subtitle={
                      routingStatus != null ? (
                        <div className="truncate text-text-secondary">{routingStatus}</div>
                      ) : undefined
                    }
                    onDelete={handleDelete}
                    containerClassName={fileContainerClassName}
                    buttonClassName={fileContainerButtonClassName}
                    contentClassName={fileContainerContentClassName}
                    fileNameClassName={fileContainerNameClassName}
                    fileTypeClassName={fileContainerTypeClassName}
                    removeButtonClassName={removeButtonClassName}
                    removeIconClassName={removeIconClassName}
                  />
                )}
              </div>
            );
          })}
      </div>
    );
  };

  if (Wrapper) {
    return <Wrapper>{renderFiles()}</Wrapper>;
  }

  return renderFiles();
}
