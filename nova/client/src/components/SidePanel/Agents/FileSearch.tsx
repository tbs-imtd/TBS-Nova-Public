import { memo, useMemo, useRef, useState } from 'react';
import { Folder } from 'lucide-react';
import * as Ariakit from '@ariakit/react';
import { useFormContext } from 'react-hook-form';
import { SharePointIcon, AttachmentIcon, DropdownPopup } from '@librechat/client';
import { EModelEndpoint, EToolResources, AgentCapabilities, Tools } from 'librechat-data-provider';
import type { ExtendedFile, AgentForm } from '~/common';
import { useSharePointFileHandlingNoChatContext } from '~/hooks/Files/useSharePointFileHandling';
import { useFileHandlingNoChatContext } from '~/hooks/Files/useFileHandling';
import { useAgentFileConfig, useLocalize, useLazyEffect } from '~/hooks';
import { isProtectedBOnlyTool, isToolAllowedForClassification } from '~/utils';
import { SharePointPickerDialog } from '~/components/SharePoint';
import FileRow from '~/components/Chat/Input/Files/FileRow';
import { useGetStartupConfig } from '~/data-provider';
import { isEphemeralAgent } from '~/common';

function FileSearch({
  agent_id,
  files: _files,
}: {
  agent_id: string;
  files?: [string, ExtendedFile][];
}) {
  const localize = useLocalize();
  const { watch } = useFormContext<AgentForm>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Map<string, ExtendedFile>>(new Map());
  const fileHandlingState = useMemo(() => ({ files, setFiles, conversation: null }), [files]);
  const [isPopoverActive, setIsPopoverActive] = useState(false);
  const [isSharePointDialogOpen, setIsSharePointDialogOpen] = useState(false);

  // Get startup configuration for SharePoint feature flag
  const { data: startupConfig } = useGetStartupConfig();
  const { endpointFileConfig, providerValue, endpointType } = useAgentFileConfig();
  const endpointOverride = providerValue || EModelEndpoint.agents;
  const dataClassification = watch('dataClassification') ?? 'unclassified';
  const isProtectedBTool = isProtectedBOnlyTool(startupConfig, Tools.file_search);
  const allowFileSearch = isToolAllowedForClassification({
    startupConfig,
    dataClassification,
    toolId: Tools.file_search,
  });

  const { handleFileChange } = useFileHandlingNoChatContext(
    {
      additionalMetadata: { agent_id, tool_resource: EToolResources.file_search },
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

  const fileSearchChecked = watch(AgentCapabilities.file_search);
  const isUploadDisabled = endpointFileConfig?.disabled ?? false;

  const sharePointEnabled = startupConfig?.sharePointFilePickerEnabled;
  const disabledUploadButton = isEphemeralAgent(agent_id) || fileSearchChecked === false;
  // Shared upload trigger style keeps the CTA consistent across direct and dropdown upload flows.
  const uploadButtonClassName =
    'btn btn-neutral border-token-border-light relative h-10 w-full rounded-xl font-medium shadow-sm transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:cursor-not-allowed disabled:opacity-60';
  // Constrain long file lists so the side panel remains usable with large knowledge sets.
  const filesViewportClassName =
    'max-h-72 overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border border-border-light bg-surface-primary p-2 pr-1 scrollbar-gutter-stable';

  const handleSharePointFilesSelected = async (sharePointFiles: any[]) => {
    try {
      await handleSharePointFiles(sharePointFiles);
      setIsSharePointDialogOpen(false);
    } catch (error) {
      console.error('SharePoint file processing error:', error);
    }
  };
  if (!allowFileSearch || isUploadDisabled) {
    return null;
  }

  const handleButtonClick = () => {
    // necessary to reset the input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    fileInputRef.current?.click();
  };

  const handleLocalFileClick = () => {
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
    <Ariakit.MenuButton disabled={disabledUploadButton} className={uploadButtonClassName}>
      <div className="flex w-full items-center justify-center gap-2">
        <AttachmentIcon className="text-token-text-primary h-4 w-4" />
        {localize('com_ui_upload_file_search')}
      </div>
    </Ariakit.MenuButton>
  );

  return (
    <div className="w-full rounded-xl border border-border-light bg-surface-secondary p-3">
      <div className="mb-1.5 flex items-center gap-2">
        <label className="text-token-text-primary block text-sm font-semibold">
          {localize('com_assistants_file_search')}
        </label>
        {isProtectedBTool ? (
          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
            {localize('com_ui_classification_protected_b')}
          </span>
        ) : null}
      </div>
      <p className="mb-2 text-xs text-text-secondary">{localize('com_agents_file_search_info')}</p>
      <div className="flex flex-col gap-3 pt-1">
        {/* File Search (RAG API) Files */}
        <FileRow
          files={files}
          setFiles={setFiles}
          agent_id={agent_id}
          tool_resource={EToolResources.file_search}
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
          ) : (
            <button
              type="button"
              disabled={disabledUploadButton}
              className={uploadButtonClassName}
              onClick={handleButtonClick}
            >
              <div className="flex w-full items-center justify-center gap-2">
                <AttachmentIcon className="text-token-text-primary h-4 w-4" />
                {localize('com_ui_upload_file_search')}
              </div>
            </button>
          )}
          <input
            multiple={true}
            type="file"
            style={{ display: 'none' }}
            tabIndex={-1}
            ref={fileInputRef}
            disabled={disabledUploadButton}
            onChange={handleFileChange}
          />
        </div>
        {/* Disabled Message */}
        {agent_id ? null : (
          <div className="rounded-md border border-border-light bg-surface-primary px-2 py-1.5 text-xs text-text-secondary">
            {localize('com_agents_file_search_disabled')}
          </div>
        )}
      </div>

      <SharePointPickerDialog
        isOpen={isSharePointDialogOpen}
        onOpenChange={setIsSharePointDialogOpen}
        onFilesSelected={handleSharePointFilesSelected}
        disabled={disabledUploadButton}
        isDownloading={isProcessing}
        downloadProgress={downloadProgress}
        maxSelectionCount={endpointFileConfig?.fileLimit}
      />
    </div>
  );
}

const MemoizedFileSearch = memo(FileSearch);
MemoizedFileSearch.displayName = 'FileSearch';

export default MemoizedFileSearch;
