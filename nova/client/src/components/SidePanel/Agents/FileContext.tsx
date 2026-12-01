import { memo, useMemo, useRef, useState } from 'react';
import { Folder } from 'lucide-react';
import * as Ariakit from '@ariakit/react';
import { EModelEndpoint, EToolResources } from 'librechat-data-provider';
import { DropdownPopup, AttachmentIcon, SharePointIcon } from '@librechat/client';
import type { SharePointFile } from '~/data-provider/Files/sharepoint';
import type { ExtendedFile } from '~/common';
import { useSharePointFileHandlingNoChatContext } from '~/hooks/Files/useSharePointFileHandling';
import { useFileHandlingNoChatContext } from '~/hooks/Files/useFileHandling';
import { useAgentFileConfig, useLocalize, useLazyEffect } from '~/hooks';
import { SharePointPickerDialog } from '~/components/SharePoint';
import FileRow from '~/components/Chat/Input/Files/FileRow';
import FileContextUsage from './FileContextUsage';
import { useGetStartupConfig } from '~/data-provider';
import { isEphemeralAgent } from '~/common';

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
  const { agentContextTokenLimit, endpointFileConfig, providerValue, endpointType } =
    useAgentFileConfig();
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
        additionalMetadata: { agent_id, tool_resource: EToolResources.context },
        endpointOverride,
        endpointTypeOverride: endpointType,
        fileSetter: setFiles,
      },
      fileHandlingState,
    );
  const syncedFileIds = useMemo(
    () =>
      (_files ?? [])
        .map(([fileId]) => fileId)
        .sort()
        .join('\0'),
    [_files],
  );

  useLazyEffect(
    () => {
      if (_files) {
        setFiles(new Map(_files));
      }
    },
    [syncedFileIds, _files],
    750,
  );
  const isUploadDisabled = endpointFileConfig?.disabled ?? false;
  const tokenLimit = agentContextTokenLimit ?? 0;
  /** Files still uploading have no count yet; files stored before counts existed never do. */
  const { usedTokens, hasUnmeasured } = useMemo(() => {
    let total = 0;
    let unmeasured = false;
    for (const file of files.values()) {
      if (file.progress < 1) {
        continue;
      }
      if (typeof file.textTokens === 'number') {
        total += file.textTokens;
      } else {
        unmeasured = true;
      }
    }
    return { usedTokens: total, hasUnmeasured: unmeasured };
  }, [files]);
  const handleSharePointFilesSelected = async (sharePointFiles: SharePointFile[]) => {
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
      <label className="text-token-text-primary mb-1.5 block text-sm font-semibold">
        {localize('com_agents_file_context_label')}
      </label>
      {/* Shown in place, not behind a hover card, so the choice between upload types is
          readable by keyboard, touch and screen-reader users before they upload. */}
      <p className="mb-2 text-xs text-text-secondary">
        {localize('com_agents_file_context_description')}
      </p>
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
        {tokenLimit > 0 && agent_id ? (
          <FileContextUsage
            usedTokens={usedTokens}
            tokenLimit={tokenLimit}
            hasUnmeasured={hasUnmeasured}
          />
        ) : null}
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
