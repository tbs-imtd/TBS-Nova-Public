import { memo, useMemo, useRef, useState } from 'react';
import { Folder } from 'lucide-react';
import * as Ariakit from '@ariakit/react';
import { EModelEndpoint, EToolResources } from 'librechat-data-provider';
import {
  HoverCard,
  DropdownPopup,
  AttachmentIcon,
  CircleHelpIcon,
  SharePointIcon,
  HoverCardPortal,
  HoverCardContent,
  HoverCardTrigger,
} from '@librechat/client';
import type { ExtendedFile } from '~/common';
import { useSharePointFileHandlingNoChatContext } from '~/hooks/Files/useSharePointFileHandling';
import { useFileHandlingNoChatContext } from '~/hooks/Files/useFileHandling';
import { useAgentFileConfig, useLocalize, useLazyEffect } from '~/hooks';
import { SharePointPickerDialog } from '~/components/SharePoint';
import FileRow from '~/components/Chat/Input/Files/FileRow';
import { useGetStartupConfig } from '~/data-provider';
import { ESide, isEphemeralAgent } from '~/common';

function FileContext({
  agent_id,
  files: _files,
}: {
  agent_id: string;
  files?: [string, ExtendedFile][];
}) {
  const localize = useLocalize();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Map<string, ExtendedFile>>(new Map());
  const fileHandlingState = useMemo(() => ({ files, setFiles, conversation: null }), [files]);
  const [isPopoverActive, setIsPopoverActive] = useState(false);
  const [isSharePointDialogOpen, setIsSharePointDialogOpen] = useState(false);
  const { data: startupConfig } = useGetStartupConfig();
  const sharePointEnabled = startupConfig?.sharePointFilePickerEnabled;
  const isUploadUnavailable = isEphemeralAgent(agent_id);
  const { endpointFileConfig, providerValue, endpointType } = useAgentFileConfig();
  const endpointOverride = providerValue || EModelEndpoint.agents;

  const { handleFileChange } = useFileHandlingNoChatContext(
    {
      additionalMetadata: { agent_id, tool_resource: EToolResources.context },
      endpointOverride,
      endpointTypeOverride: endpointType,
      fileSetter: setFiles,
    },
    fileHandlingState,
  );
  const { handleSharePointFiles, isProcessing, downloadProgress } =
    useSharePointFileHandlingNoChatContext(
      {
        additionalMetadata: { agent_id, tool_resource: EToolResources.file_search },
        endpointOverride,
        endpointTypeOverride: endpointType,
        fileSetter: setFiles,
      },
      fileHandlingState,
    );
  useLazyEffect(
    () => {
      if (_files) {
        setFiles(new Map(_files));
      }
    },
    [_files],
    750,
  );
  const isUploadDisabled = endpointFileConfig?.disabled ?? false;
  const handleSharePointFilesSelected = async (sharePointFiles: any[]) => {
    try {
      await handleSharePointFiles(sharePointFiles);
      setIsSharePointDialogOpen(false);
    } catch (error) {
      console.error('SharePoint file processing error:', error);
    }
  };
  if (isUploadDisabled) {
    return null;
  }
  // Shared upload trigger style keeps both attachment capabilities visually aligned.
  const uploadButtonClassName =
    'btn btn-neutral border-token-border-light relative h-10 w-full rounded-xl font-medium shadow-sm transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:cursor-not-allowed disabled:opacity-60';
  // Constrain long file lists so a large number of files does not stretch the whole panel.
  const filesViewportClassName =
    'max-h-72 overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border border-border-light bg-surface-primary p-2 pr-1 scrollbar-gutter-stable';

  const handleLocalFileClick = () => {
    // necessary to reset the input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    fileInputRef.current?.click();
  };
  const dropdownItems = [
    {
      label: localize('com_files_upload_local_machine'),
      onClick: handleLocalFileClick,
      icon: <Folder className="icon-md" />,
    },
    {
      label: localize('com_files_upload_sharepoint'),
      onClick: () => setIsSharePointDialogOpen(true),
      icon: <SharePointIcon className="icon-md" />,
    },
  ];
  const menuTrigger = (
    <Ariakit.MenuButton disabled={isUploadUnavailable} className={uploadButtonClassName}>
      <div className="flex w-full items-center justify-center gap-2">
        <AttachmentIcon className="text-token-text-primary h-4 w-4" />
        {localize('com_ui_upload_file_context')}
      </div>
    </Ariakit.MenuButton>
  );
  return (
    <div className="w-full rounded-xl border border-border-light bg-surface-secondary p-3">
      <HoverCard openDelay={50}>
        <div className="mb-2 flex items-center gap-2">
          <HoverCardTrigger asChild>
            <span className="flex items-center gap-2">
              <label className="text-token-text-primary block text-sm font-semibold">
                {localize('com_agents_file_context_label')}
              </label>
              <CircleHelpIcon className="h-4 w-4 text-text-tertiary" />
            </span>
          </HoverCardTrigger>
          <HoverCardPortal>
            <HoverCardContent side={ESide.Top} className="w-80">
              <div className="space-y-2">
                <p className="text-sm text-text-secondary">
                  {localize('com_agents_file_context_description')}
                </p>
              </div>
            </HoverCardContent>
          </HoverCardPortal>
        </div>
      </HoverCard>
      <div className="flex flex-col gap-3 pt-1">
        {/* File Context Files */}
        <FileRow
          files={files}
          setFiles={setFiles}
          agent_id={agent_id}
          tool_resource={EToolResources.context}
          Wrapper={({ children }) => (
            <div className={filesViewportClassName}>
              <div className="pr-1">{children}</div>
            </div>
          )}
          rowClassName="gap-2.5"
          rowStyleOverrides={{ gap: '10px' }}
          itemStyleOverrides={{ flexBasis: 'auto' }}
          imageContainerClassName="group relative inline-flex text-sm text-text-primary"
          imageFrameClassName="relative overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-sm transition-colors duration-150 group-hover:border-border-medium"
          imagePreviewClassName="size-16"
          fileContainerClassName="group relative inline-flex text-sm text-text-primary"
          fileContainerButtonClassName="rounded-xl border-border-light bg-surface-primary shadow-sm transition-all duration-150 hover:border-border-medium hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          fileContainerContentClassName="w-48 p-2"
          fileContainerNameClassName="text-sm font-semibold text-text-primary"
          fileContainerTypeClassName="text-xs text-text-secondary"
          removeButtonClassName="absolute right-2 top-2 rounded-full border border-border-light bg-surface-primary p-1 text-text-secondary shadow-sm transition-colors duration-150 hover:bg-surface-hover-alt hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          removeIconClassName="h-3.5 w-3.5"
        />
        <div>
          {sharePointEnabled ? (
            <>
              <DropdownPopup
                gutter={2}
                menuId="file-search-upload-menu"
                isOpen={isPopoverActive}
                setIsOpen={setIsPopoverActive}
                trigger={menuTrigger}
                items={dropdownItems}
                modal={true}
                unmountOnHide={true}
              />
            </>
          ) : (
            <button
              type="button"
              disabled={isUploadUnavailable}
              className={uploadButtonClassName}
              onClick={handleLocalFileClick}
            >
              <div className="flex w-full items-center justify-center gap-2">
                <AttachmentIcon className="text-token-text-primary h-4 w-4" />

                {localize('com_ui_upload_file_context')}
              </div>
            </button>
          )}
          <input
            multiple={true}
            type="file"
            style={{ display: 'none' }}
            tabIndex={-1}
            ref={fileInputRef}
            disabled={isUploadUnavailable}
            onChange={handleFileChange}
          />
        </div>
        {/* Disabled Message */}
        {agent_id ? null : (
          <div className="rounded-md border border-border-light bg-surface-primary px-2 py-1.5 text-xs text-text-secondary">
            {localize('com_agents_file_context_disabled')}
          </div>
        )}
      </div>
      <SharePointPickerDialog
        isOpen={isSharePointDialogOpen}
        onOpenChange={setIsSharePointDialogOpen}
        onFilesSelected={handleSharePointFilesSelected}
        isDownloading={isProcessing}
        downloadProgress={downloadProgress}
        maxSelectionCount={endpointFileConfig?.fileLimit}
      />
    </div>
  );
}

const MemoizedFileContext = memo(FileContext);
MemoizedFileContext.displayName = 'FileContext';

export default MemoizedFileContext;
