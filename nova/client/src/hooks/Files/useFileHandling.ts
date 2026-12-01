import React, { useCallback, useEffect, useRef, useMemo, useState } from 'react';
import { v4 } from 'uuid';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import type { SetterOrUpdater } from 'recoil';
import { useToastContext } from '@librechat/client';
import { useQueryClient } from '@tanstack/react-query';
import {
  QueryKeys,
  DynamicQueryKeys,
  Constants,
  EToolResources,
  FileSources,
  mergeFileConfig,
  isAssistantsEndpoint,
  getEndpointFileConfig,
  defaultAssistantsVersion,
  inferMimeType,
  isVisionInputFile,
  uploadGuardrailDetailsSchema,
} from 'librechat-data-provider';
import i18n from 'i18next';
import debounce from 'lodash/debounce';
import type {
  EModelEndpoint,
  TConversation,
  TEndpointsConfig,
  TError,
  TFile,
  TFileConfig,
  TFileUpload,
  UploadGuardrailDetails,
} from 'librechat-data-provider';
import type { ExtendedFile, FileSetter } from '~/common';
import type { AttachmentRouting } from '~/utils';
import {
  logger,
  validateFiles,
  cachePreview,
  getCachedPreview,
  removePreviewEntry,
  isAutomaticAttachmentRouting,
  getAutomaticAttachmentResource,
} from '~/utils';
import { useGetFileConfig, useUploadFileMutation } from '~/data-provider';
import useLocalize, { TranslationKeys } from '~/hooks/useLocalize';
import { useDelayedUploadToast } from './useDelayedUploadToast';
import useModelVisionSupport from './useModelVisionSupport';
import { processFileForUpload } from '~/utils/heicConverter';
import { useAddedChatContext } from '~/Providers/AddedChatContext';
import { useChatContext } from '~/Providers/ChatContext';
import store, { ephemeralAgentByConvoId } from '~/store';
import useClientResize from './useClientResize';
import useUpdateFiles from './useUpdateFiles';
import { synchronizeConversationClassification } from '~/utils/protectedB';

type UseFileHandling = {
  fileSetter?: FileSetter;
  fileFilter?: (file: File) => boolean;
  additionalMetadata?: Record<string, string | undefined>;
  /** Overrides `endpoint` for upload routing; also used as `endpointType` fallback when `endpointTypeOverride` is not set */
  endpointOverride?: EModelEndpoint | string;
  /** Overrides `endpointType` independently from `endpointOverride` */
  endpointTypeOverride?: EModelEndpoint | string;
};

export type FileHandlingState = {
  files: Map<string, ExtendedFile>;
  setFiles: FileSetter;
  setFilesLoading?: React.Dispatch<React.SetStateAction<boolean>>;
  conversation?: TConversation | null;
  setConversation?: SetterOrUpdater<TConversation | null>;
};

const noop = () => {};
const CLASSIFICATION_UPLOAD_ERRORS = new Set([
  'upload_document_classification_blocked',
  'upload_document_classification_required',
  'upload_document_classification_unresolved',
  'upload_document_classification_protected_b_disabled',
  'upload_document_classification_context_not_allowed',
]);
const CLASSIFICATION_ERROR_LOCALIZATION_KEYS = {
  upload_document_classification_blocked: 'com_error_files_classification_blocked',
  upload_document_classification_required: 'com_error_files_classification_required',
  upload_document_classification_unresolved: 'com_error_files_classification_unresolved',
  upload_document_classification_protected_b_disabled:
    'com_error_files_classification_protected_b_disabled',
  upload_document_classification_context_not_allowed:
    'com_error_files_classification_context_not_allowed',
} as const;

const UPLOAD_ERROR_LOCALIZATION_KEYS = new Set([
  'com_error_files_upload_limit',
  'com_error_files_upload_too_large',
  'com_error_files_upload_too_large_generic',
  'com_error_files_upload_total_too_large',
  'com_error_files_context_over_budget',
  'com_error_files_upload_unsupported',
  'com_error_files_upload_unsupported_generic',
]);

type UploadClassificationErrorResponse = {
  error?: string;
  code?: string;
  message?: string;
  detailMessage?: string;
  limitMB?: number;
  limitTokens?: number;
  fileType?: string;
  detectedClassification?: TFile['detectedClassification'];
  classificationSourceKey?: string;
  classificationRawValue?: string;
  classificationPolicyId?: string;
  classificationAccess?: boolean;
  msipLabelGuid?: string;
  msipLabelName?: string;
  msipLabelEnabled?: boolean;
  unrecognizedLabel?: boolean;
  chatClassification?: TFile['chatClassification'];
  guardrail?: UploadGuardrailDetails;
};

type UploadMessageChild = Partial<TFile> & {
  file_id: string;
  temp_file_id?: string;
};

type RichFileUpload = TFileUpload & {
  agent_id?: string;
  msgChildCount?: number;
  msgChildren?: UploadMessageChild[];
  tool_resource?: string;
};

const useFileHandlingCore = (params: UseFileHandling | undefined, fileState: FileHandlingState) => {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const [errors, setErrors] = useState<string[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const { startUploadTimer, clearUploadTimer } = useDelayedUploadToast();
  const { files, setFiles, conversation, setConversation } = fileState;
  const safeSetFilesLoading: React.Dispatch<React.SetStateAction<boolean>> =
    fileState.setFilesLoading ?? noop;
  const setEphemeralAgent = useSetRecoilState(
    ephemeralAgentByConvoId(conversation?.conversationId ?? Constants.NEW_CONVO),
  );
  const setError = (error: string) => setErrors((prevErrors) => [...prevErrors, error]);
  const { addFile, replaceFile, updateFileById, deleteFileById } = useUpdateFiles(
    params?.fileSetter ?? setFiles,
  );
  const { resizeImageIfNeeded } = useClientResize();

  const agent_id = params?.additionalMetadata?.agent_id ?? '';
  const assistant_id = params?.additionalMetadata?.assistant_id ?? '';
  const isConversationUpload = !agent_id && !assistant_id;
  const { conversation: addedConvo } = useAddedChatContext();
  const primarySupportsVision = useModelVisionSupport(conversation);
  const addedSupportsVision = useModelVisionSupport(addedConvo);
  const supportsVision =
    primarySupportsVision === false || (addedConvo != null && addedSupportsVision === false)
      ? false
      : primarySupportsVision;
  const isTemporary = useRecoilValue(store.isTemporary);
  const endpointOverride = params?.endpointOverride;
  const endpointTypeOverride = params?.endpointTypeOverride;
  const endpointType = useMemo(
    () => endpointTypeOverride ?? endpointOverride ?? conversation?.endpointType,
    [endpointTypeOverride, endpointOverride, conversation?.endpointType],
  );
  const endpoint = useMemo(
    () => endpointOverride ?? conversation?.endpoint ?? 'default',
    [endpointOverride, conversation?.endpoint],
  );

  const { data: fileConfig = null } = useGetFileConfig({
    select: (data) => mergeFileConfig(data as TFileConfig),
  });

  const getClassificationLabel = useCallback(
    (classification?: TFile['detectedClassification']) => {
      switch (classification) {
        case 'protected_a':
          return localize('com_ui_document_classification_protected_a');
        case 'protected_b':
          return localize('com_ui_classification_protected_b');
        case 'protected_c':
          return localize('com_ui_document_classification_protected_c');
        case 'confidential':
          return localize('com_ui_document_classification_confidential');
        case 'secret':
          return localize('com_ui_document_classification_secret');
        case 'top_secret':
          return localize('com_ui_document_classification_top_secret');
        case 'unclassified':
          return localize('com_ui_classification_unclassified');
        default:
          return undefined;
      }
    },
    [localize],
  );

  const buildClassificationErrorMessage = useCallback(
    (errorData?: UploadClassificationErrorResponse) => {
      if (!errorData?.error || !CLASSIFICATION_UPLOAD_ERRORS.has(errorData.error)) {
        return undefined;
      }

      const lines = [localize(CLASSIFICATION_ERROR_LOCALIZATION_KEYS[errorData.error])];
      const msipLabelName = errorData.msipLabelName?.trim();
      const classificationLabel =
        msipLabelName !== '' && msipLabelName != null
          ? msipLabelName
          : getClassificationLabel(errorData.detectedClassification);

      if (classificationLabel) {
        lines.push(localize('com_error_files_classification_detected', { 0: classificationLabel }));
      }

      return lines.join('\n');
    },
    [getClassificationLabel, localize],
  );

  const promoteConversationClassification = useCallback(
    (chatClassification?: TFile['chatClassification']) => {
      if (
        chatClassification !== 'protected_b' ||
        !conversation ||
        !setConversation ||
        conversation.dataClassification === 'protected_b'
      ) {
        return;
      }

      setConversation((currentConversation) => {
        if (!currentConversation) {
          return currentConversation;
        }

        return {
          ...currentConversation,
          ...synchronizeConversationClassification({
            conversation: currentConversation,
            classification: 'protected_b',
            commitProtectedB: true,
          }),
        };
      });
    },
    [conversation, setConversation],
  );

  const displayToast = useCallback(() => {
    const resolveErrorMessage = (error: string) => {
      const [key, ...values] = error.split(' ');
      if (UPLOAD_ERROR_LOCALIZATION_KEYS.has(key)) {
        return localize(key as TranslationKeys, { 0: values.join(' ') });
      }
      if (error.startsWith('com_')) {
        return localize(error as TranslationKeys) || error;
      }
      return error;
    };

    if (errors.length > 1) {
      const errorList = Array.from(new Set(errors))
        .map((e, i) => `${i > 0 ? '• ' : ''}${resolveErrorMessage(e)}\n`)
        .join('');
      showToast({
        message: errorList,
        status: 'error',
        duration: 5000,
      });
    } else if (errors.length === 1) {
      showToast({
        message: resolveErrorMessage(errors[0]),
        status: 'error',
        duration: 5000,
      });
    }

    setErrors([]);
  }, [errors, showToast, localize]);

  const debouncedDisplayToast = debounce(displayToast, 250);

  useEffect(() => {
    if (errors.length > 0) {
      debouncedDisplayToast();
    }

    return () => debouncedDisplayToast.cancel();
  }, [errors, debouncedDisplayToast]);

  const uploadFile = useUploadFileMutation(
    {
      onSuccess: (data) => {
        const uploadData = data as RichFileUpload;
        clearUploadTimer(uploadData.temp_file_id);

        const msgChildren = Array.isArray(uploadData.msgChildren) ? uploadData.msgChildren : [];
        const msgChildCount =
          typeof uploadData.msgChildCount === 'number'
            ? uploadData.msgChildCount
            : msgChildren.length;
        const toolResource =
          params?.additionalMetadata?.tool_resource ??
          (typeof uploadData.tool_resource === 'string' ? uploadData.tool_resource : undefined);
        const defaultSource =
          toolResource === EToolResources.file_search ? FileSources.vectordb : FileSources.text;

        const applyMsgChildrenToFileMap = () => {
          if (msgChildCount <= 0) {
            return;
          }
          for (const child of msgChildren) {
            if (!child?.file_id) {
              continue;
            }
            addFile({
              file_id: child.file_id,
              temp_file_id: child.temp_file_id,
              type: child.type,
              filepath: child.filepath,
              filename: child.filename,
              size: child.bytes ?? 0,
              progress: 1,
              source: child.source ?? defaultSource,
              embedded: child.embedded,
              textTokens: child.textTokens,
              metadata: child.metadata,
            });
          }
        };

        const effectiveAgentId =
          agent_id ||
          (typeof uploadData.agent_id === 'string' ? uploadData.agent_id : '') ||
          conversation?.agent_id;

        if (msgChildCount > 0) {
          queryClient.invalidateQueries({ queryKey: [QueryKeys.files] });
          applyMsgChildrenToFileMap();
        }

        promoteConversationClassification(data.chatClassification);

        if (agent_id || effectiveAgentId) {
          if (effectiveAgentId) {
            queryClient.refetchQueries([QueryKeys.agent, effectiveAgentId]);
            queryClient.invalidateQueries({
              queryKey: DynamicQueryKeys.agentFiles(effectiveAgentId),
            });
          }

          if (data.temp_file_id && data.file_id) {
            updateFileById(data.temp_file_id, {
              progress: 1,
              file_id: data.file_id,
              filename: data.filename,
              filepath: data.filepath,
              type: data.type,
              source: data.source,
              embedded: data.embedded,
              textTokens: data.textTokens,
              metadata: data.metadata,
            });
          }
          return;
        }

        updateFileById(
          data.temp_file_id,
          {
            progress: 0.9,
            filepath: data.filepath,
          },
          assistant_id ? true : false,
        );

        setTimeout(() => {
          const cachedBlob = getCachedPreview(data.temp_file_id);
          if (cachedBlob && data.file_id !== data.temp_file_id) {
            cachePreview(data.file_id, cachedBlob);
            removePreviewEntry(data.temp_file_id);
          }
          updateFileById(
            data.temp_file_id,
            {
              progress: 1,
              file_id: data.file_id,
              temp_file_id: data.temp_file_id,
              filepath: data.filepath,
              type: data.type,
              height: data.height,
              width: data.width,
              filename: data.filename,
              source: data.source,
              embedded: data.embedded,
              textTokens: data.textTokens,
              detectedClassification: data.detectedClassification,
              classificationSourceKey: data.classificationSourceKey,
              classificationRawValue: data.classificationRawValue,
              classificationPolicyId: data.classificationPolicyId,
              classificationAccess: data.classificationAccess,
              msipLabelGuid: data.msipLabelGuid,
              msipLabelName: data.msipLabelName,
              msipLabelEnabled: data.msipLabelEnabled,
              unrecognizedLabel: data.unrecognizedLabel,
              chatClassification: data.chatClassification,
              metadata: data.metadata,
            },
            assistant_id ? true : false,
          );
        }, 300);
      },
      onError: (_error, body) => {
        const error = _error as TError | undefined;
        const errorData = error?.response?.data as UploadClassificationErrorResponse | undefined;
        const file_id = body.get('file_id');
        const tool_resource = body.get('tool_resource');
        if (tool_resource === EToolResources.execute_code) {
          setEphemeralAgent((prev) => ({
            ...prev,
            [EToolResources.execute_code]: false,
          }));
        }
        clearUploadTimer(file_id as string);
        deleteFileById(file_id as string);

        let errorMessage = 'com_error_files_upload';
        const diagnostic = uploadGuardrailDetailsSchema.safeParse(errorData?.guardrail);

        if (error?.code === 'ERR_CANCELED') {
          errorMessage = 'com_error_files_upload_canceled';
        } else if (
          diagnostic.success &&
          errorData?.code != null &&
          ['guardrail_blocked', 'guardrail_unavailable', 'guardrail_evaluation_failed'].includes(
            errorData.code,
          )
        ) {
          const { errorId, ruleIds, evaluationMs } = diagnostic.data;
          let guardrailMessage:
            | 'com_error_guardrail_blocked'
            | 'com_error_guardrail_evaluation_failed'
            | 'com_error_guardrail_unavailable' = 'com_error_guardrail_unavailable';
          if (errorData.code === 'guardrail_blocked')
            guardrailMessage = 'com_error_guardrail_blocked';
          if (errorData.code === 'guardrail_evaluation_failed')
            guardrailMessage = 'com_error_guardrail_evaluation_failed';
          errorMessage = [
            localize(guardrailMessage),
            `${localize('com_error_guardrail_reference')}: ${errorId}`,
            ...(ruleIds.length
              ? [`${localize('com_error_guardrail_rule_ids')}: ${ruleIds.join(', ')}`]
              : []),
            `${localize('com_error_guardrail_duration')}: ${evaluationMs ?? localize('com_error_guardrail_duration_unavailable')}`,
          ].join('\n');
        } else if (errorData?.error && CLASSIFICATION_UPLOAD_ERRORS.has(errorData.error)) {
          errorMessage = buildClassificationErrorMessage(errorData) ?? errorMessage;
        } else if (errorData?.code === 'upload_file_too_large') {
          errorMessage =
            errorData.limitMB != null
              ? `com_error_files_upload_too_large ${errorData.limitMB}`
              : 'com_error_files_upload_too_large_generic';
        } else if (errorData?.code === 'upload_agent_context_over_budget') {
          // Admission can backfill older files' counts even when the new file is rejected.
          const uploadAgentId = body.get('agent_id');
          if (typeof uploadAgentId === 'string' && uploadAgentId) {
            void queryClient.invalidateQueries(DynamicQueryKeys.agentFiles(uploadAgentId));
          }
          errorMessage =
            errorData.limitTokens != null
              ? `com_error_files_context_over_budget ${errorData.limitTokens.toLocaleString(i18n.language)}`
              : 'com_error_files_context_over_budget_generic';
        } else if (errorData?.code === 'upload_file_unsupported') {
          errorMessage = errorData.fileType
            ? `com_error_files_upload_unsupported ${errorData.fileType}`
            : 'com_error_files_upload_unsupported_generic';
        } else if (error?.response?.data?.message) {
          errorMessage = error.response.data.message;
        }
        setError(errorMessage);
      },
    },
    abortControllerRef.current?.signal,
  );

  const startUpload = async (extendedFile: ExtendedFile) => {
    const filename = extendedFile.file?.name ?? 'File';
    startUploadTimer(extendedFile.file_id, filename, extendedFile.size);

    const formData = new FormData();
    formData.append('endpoint', endpoint);
    formData.append('endpointType', endpointType ?? '');
    formData.append('file', extendedFile.file as File, encodeURIComponent(filename));
    formData.append('file_id', extendedFile.file_id);
    if (
      isConversationUpload &&
      conversation?.conversationId &&
      conversation.conversationId !== Constants.NEW_CONVO
    ) {
      formData.append('conversationId', conversation.conversationId);
    }
    if (isTemporary && isConversationUpload) {
      formData.append('isTemporary', 'true');
    }

    const width = extendedFile.width ?? 0;
    const height = extendedFile.height ?? 0;
    if (width) {
      formData.append('width', width.toString());
    }
    if (height) {
      formData.append('height', height.toString());
    }

    const metadata = params?.additionalMetadata ?? {};
    if (params?.additionalMetadata) {
      for (const [key, value = ''] of Object.entries(metadata)) {
        if (value) {
          formData.append(key, value);
        }
      }
    }

    if (!isAssistantsEndpoint(endpointType ?? endpoint)) {
      if (!agent_id) {
        formData.append('message_file', 'true');
      }
      const tool_resource = extendedFile.tool_resource;
      if (tool_resource != null) {
        formData.append('tool_resource', tool_resource);
      }
      if (conversation?.agent_id != null && formData.get('agent_id') == null) {
        formData.append('agent_id', conversation.agent_id);
      }

      uploadFile.mutate(formData);
      return;
    }

    const convoModel = conversation?.model ?? '';
    const convoAssistantId = conversation?.assistant_id ?? '';

    if (!assistant_id) {
      formData.append('message_file', 'true');
    }

    const endpointsConfig = queryClient.getQueryData<TEndpointsConfig>([QueryKeys.endpoints]);
    const version = endpointsConfig?.[endpoint]?.version ?? defaultAssistantsVersion[endpoint];

    if (!assistant_id && convoAssistantId) {
      formData.append('version', version);
      formData.append('model', convoModel);
      formData.append('assistant_id', convoAssistantId);
    }

    const formVersion = (formData.get('version') ?? '') as string;
    if (!formVersion) {
      formData.append('version', version);
    }

    const formModel = (formData.get('model') ?? '') as string;
    if (!formModel) {
      formData.append('model', convoModel);
    }

    uploadFile.mutate(formData);
  };

  const loadImage = (extendedFile: ExtendedFile, preview: string) => {
    const img = new Image();
    img.onload = async () => {
      extendedFile.width = img.width;
      extendedFile.height = img.height;
      extendedFile = {
        ...extendedFile,
        progress: 0.6,
      };
      replaceFile(extendedFile);

      await startUpload(extendedFile);
    };
    img.src = preview;
  };

  const handleFiles = async (_files: FileList | File[], routing?: AttachmentRouting) => {
    abortControllerRef.current = new AbortController();
    const requestedFiles = Array.from(_files);
    const explicitToolResource = typeof routing === 'string' ? routing : undefined;
    const resolveToolResource = (file: File) =>
      isAutomaticAttachmentRouting(routing)
        ? getAutomaticAttachmentResource(file, routing)
        : explicitToolResource;
    const hasFileSearchImage =
      explicitToolResource === EToolResources.file_search &&
      requestedFiles.some((file) => inferMimeType(file.name, file.type)?.startsWith('image/'));

    if (hasFileSearchImage) {
      safeSetFilesLoading(false);
      setError('com_error_files_upload_unsupported image/*');
      return;
    }

    /* Images the model would receive as image input are refused for a text-only model, before
     * upload; documents and images routed to tools (e.g. code execution) still proceed. */
    const fileList =
      isConversationUpload && supportsVision === false
        ? requestedFiles.filter(
            (file) =>
              !isVisionInputFile({
                type: inferMimeType(file.name, file.type),
                tool_resource: resolveToolResource(file),
              }),
          )
        : requestedFiles;
    if (fileList.length < requestedFiles.length) {
      setError('com_error_files_model_image_unsupported');
    }
    if (fileList.length === 0) {
      safeSetFilesLoading(false);
      return;
    }

    /* Validate files */
    let filesAreValid: boolean;
    try {
      const endpointFileConfig = getEndpointFileConfig({
        endpoint,
        fileConfig,
        endpointType,
      });

      filesAreValid = validateFiles({
        files,
        fileList,
        setError,
        fileConfig,
        endpointFileConfig,
        toolResource: explicitToolResource,
        getToolResource: resolveToolResource,
      });
    } catch (error) {
      console.error('file validation error', error);
      setError('com_error_files_validation');
      return;
    }
    if (!filesAreValid) {
      safeSetFilesLoading(false);
      return;
    }

    const routedResources = new Set(fileList.map(resolveToolResource));
    if (
      routedResources.has(EToolResources.file_search) ||
      routedResources.has(EToolResources.execute_code)
    ) {
      setEphemeralAgent((current) => ({
        ...(current ?? {}),
        ...(routedResources.has(EToolResources.file_search)
          ? { [EToolResources.file_search]: true }
          : {}),
        ...(routedResources.has(EToolResources.execute_code)
          ? { [EToolResources.execute_code]: true }
          : {}),
      }));
    }

    /* Process files */
    for (const originalFile of fileList) {
      const file_id = v4();
      try {
        const toolResource = resolveToolResource(originalFile);
        // Create initial preview with original file
        const initialPreview = URL.createObjectURL(originalFile);
        cachePreview(file_id, initialPreview);

        // Create initial ExtendedFile to show immediately
        const initialExtendedFile: ExtendedFile = {
          file_id,
          file: originalFile,
          type: originalFile.type,
          preview: initialPreview,
          progress: 0.1, // Show as processing
          size: originalFile.size,
        };

        if (toolResource != null && toolResource !== '') {
          initialExtendedFile.tool_resource = toolResource;
        }

        // Add file immediately to show in UI
        addFile(initialExtendedFile);

        // Check if HEIC conversion is needed and show toast
        const isHEIC =
          originalFile.type === 'image/heic' ||
          originalFile.type === 'image/heif' ||
          originalFile.name.toLowerCase().match(/\.(heic|heif)$/);

        if (isHEIC) {
          showToast({
            message: localize('com_info_heic_converting'),
            status: 'info',
            duration: 3000,
          });
        }

        // Process file for HEIC conversion if needed
        const heicProcessedFile = await processFileForUpload(
          originalFile,
          0.9,
          (conversionProgress) => {
            // Update progress during HEIC conversion (0.1 to 0.5 range for conversion)
            const adjustedProgress = 0.1 + conversionProgress * 0.4;
            replaceFile({
              ...initialExtendedFile,
              progress: adjustedProgress,
            });
          },
        );

        let finalProcessedFile = heicProcessedFile;

        // Apply client-side resizing if available and appropriate
        if (heicProcessedFile.type.startsWith('image/')) {
          try {
            const resizeResult = await resizeImageIfNeeded(heicProcessedFile);
            finalProcessedFile = resizeResult.file;

            // Show toast notification if image was resized
            if (resizeResult.resized && resizeResult.result) {
              const { originalSize, newSize, compressionRatio } = resizeResult.result;
              const originalSizeMB = (originalSize / (1024 * 1024)).toFixed(1);
              const newSizeMB = (newSize / (1024 * 1024)).toFixed(1);
              const savedPercent = Math.round((1 - compressionRatio) * 100);

              showToast({
                message: localize('com_ui_image_resized', {
                  0: originalSizeMB,
                  1: newSizeMB,
                  2: savedPercent,
                }),
                status: 'success',
                duration: 3000,
              });
            }
          } catch (resizeError) {
            console.warn('Image resize failed, using original:', resizeError);
            // Continue with HEIC processed file if resizing fails
          }
        }

        // If file was processed (HEIC converted or resized), update with new file and preview
        if (finalProcessedFile !== originalFile) {
          URL.revokeObjectURL(initialPreview); // Clean up original preview
          const newPreview = URL.createObjectURL(finalProcessedFile);
          cachePreview(file_id, newPreview);

          const updatedExtendedFile: ExtendedFile = {
            ...initialExtendedFile,
            file: finalProcessedFile,
            type: finalProcessedFile.type,
            preview: newPreview,
            progress: 0.5, // Processing complete, ready for upload
            size: finalProcessedFile.size,
          };

          replaceFile(updatedExtendedFile);

          const isImage = finalProcessedFile.type.split('/')[0] === 'image';
          if (isImage) {
            loadImage(updatedExtendedFile, newPreview);
            continue;
          }

          await startUpload(updatedExtendedFile);
        } else {
          // File wasn't processed, proceed with original
          const isImage = originalFile.type.split('/')[0] === 'image';

          // Update progress to show ready for upload
          const readyExtendedFile = {
            ...initialExtendedFile,
            progress: 0.2,
          };
          replaceFile(readyExtendedFile);

          if (isImage) {
            loadImage(readyExtendedFile, initialPreview);
            continue;
          }

          await startUpload(readyExtendedFile);
        }
      } catch (error) {
        deleteFileById(file_id);
        if (error instanceof Error && error.message.includes('HEIC')) {
          setError('com_error_heic_conversion');
        } else {
          setError('com_error_files_process');
        }
      }
    }
  };

  const handleFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    routing?: AttachmentRouting,
  ) => {
    event.stopPropagation();
    if (event.target.files) {
      safeSetFilesLoading(true);
      handleFiles(event.target.files, routing);
      // reset the input
      event.target.value = '';
    }
  };

  const abortUpload = () => {
    if (abortControllerRef.current) {
      logger.log('files', 'Aborting upload');
      abortControllerRef.current.abort('User aborted upload');
      abortControllerRef.current = null;
    }
  };

  return {
    handleFileChange,
    handleFiles,
    abortUpload,
    setFiles,
    files,
  };
};

export const useFileHandlingNoChatContext = (
  params: UseFileHandling | undefined,
  fileState: FileHandlingState,
) => useFileHandlingCore(params, fileState);

const useFileHandling = (params?: UseFileHandling) => {
  const { files, setFiles, setFilesLoading, conversation, setConversation } = useChatContext();

  return useFileHandlingCore(params, {
    files,
    setFiles,
    conversation,
    setConversation,
    setFilesLoading,
  });
};

export default useFileHandling;
