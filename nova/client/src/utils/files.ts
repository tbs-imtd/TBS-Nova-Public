import {
  TextPaths,
  FilePaths,
  CodePaths,
  AudioPaths,
  VideoPaths,
  SheetPaths,
} from '@librechat/client';
import {
  QueryKeys,
  FileSources,
  inferMimeType,
  excelMimeTypes,
  EToolResources,
  InteractionMode,
  fileConfig as defaultFileConfig,
} from 'librechat-data-provider';
import type { TFile, EndpointFileConfig, FileConfig } from 'librechat-data-provider';
import type { QueryClient } from '@tanstack/react-query';
import type { ExtendedFile } from '~/common';

export const partialTypes = ['text/x-'];

export interface AutomaticAttachmentRouting {
  interactionMode: InteractionMode;
  contextAvailable?: boolean;
  fileSearchAvailable?: boolean;
  dataAnalysisAvailable?: boolean;
}

export type AttachmentRouting = EToolResources | string | AutomaticAttachmentRouting | undefined;

export interface FileTypeDescriptor {
  paths: React.FC;
  fill: string;
  title: string;
}

export const isAutomaticAttachmentRouting = (
  routing: AttachmentRouting,
): routing is AutomaticAttachmentRouting => typeof routing === 'object' && routing !== null;

export const getAutomaticAttachmentResource = (
  file: File,
  routing: AutomaticAttachmentRouting,
): EToolResources | undefined => {
  const mimeType = inferMimeType(file.name, file.type) ?? file.type;
  const isImage = mimeType.startsWith('image/');

  if (routing.interactionMode === InteractionMode.work) {
    if (routing.dataAnalysisAvailable === true) {
      return EToolResources.execute_code;
    }
    if (!isImage && routing.fileSearchAvailable === true) {
      return EToolResources.file_search;
    }
    return !isImage && routing.contextAvailable === true ? EToolResources.context : undefined;
  }

  if (isImage) {
    return undefined;
  }

  if (routing.fileSearchAvailable === true) {
    return EToolResources.file_search;
  }

  return routing.contextAvailable === true ? EToolResources.context : undefined;
};

const textDocument = {
  paths: TextPaths,
  fill: '#FF5588',
  title: 'Document',
};

const spreadsheet = {
  paths: SheetPaths,
  fill: '#10A37F',
  title: 'Spreadsheet',
};

const codeFile = {
  paths: CodePaths,
  fill: '#FF6E3C',
  // TODO: make this dynamic to the language
  title: 'Code',
};

const artifact = {
  paths: CodePaths,
  fill: '#2D305C',
  title: 'Code',
};

const audioFile = {
  paths: AudioPaths,
  fill: '#FF6B35',
  title: 'Audio',
};

const videoFile = {
  paths: VideoPaths,
  fill: '#8B5CF6',
  title: 'Video',
};

export const fileTypes = {
  /* Category matches */
  file: {
    paths: FilePaths,
    fill: '#0000FF',
    title: 'File',
  },
  text: textDocument,
  txt: textDocument,
  audio: audioFile,
  video: videoFile,
  // application:,

  /* Partial matches */
  csv: spreadsheet,
  'application/pdf': textDocument,
  pdf: textDocument,
  'text/x-': codeFile,
  artifact: artifact,

  /* Exact matches */
  // 'application/json':,
  // 'text/html':,
  // 'text/css':,
  // image,
};

// export const getFileType = (type = '') => {
//   let fileType = fileTypes.file;
//   const exactMatch = fileTypes[type];
//   const partialMatch = !exactMatch && partialTypes.find((type) => type.includes(type));
//   const category = (!partialMatch && (type.split('/')[0] ?? 'text') || 'text');

//   if (exactMatch) {
//     fileType = exactMatch;
//   } else if (partialMatch) {
//     fileType = fileTypes[partialMatch];
//   } else if (fileTypes[category]) {
//     fileType = fileTypes[category];
//   }

//   if (!fileType) {
//     fileType = fileTypes.file;
//   }

//   return fileType;
// };

export const getFileType = (type = ''): FileTypeDescriptor => {
  // Direct match check
  if (fileTypes[type]) {
    return fileTypes[type];
  }

  if (excelMimeTypes.test(type)) {
    return spreadsheet;
  }

  // Partial match check
  const partialMatch = partialTypes.find((partial) => type.includes(partial));
  if (partialMatch && fileTypes[partialMatch]) {
    return fileTypes[partialMatch];
  }

  // Category check
  const category = type.split('/')[0] || 'text';
  if (fileTypes[category]) {
    return fileTypes[category];
  }

  // Default file type
  return fileTypes.file;
};

/**
 * Format a date string to a human readable format
 * @example
 * formatDate('2020-01-01T00:00:00.000Z') // '1 Jan 2020'
 */
export function formatDate(dateString: string, isSmallScreen = false) {
  if (!dateString) {
    return '';
  }

  const date = new Date(dateString);

  if (isSmallScreen) {
    return date.toLocaleDateString('en-US', {
      month: 'numeric',
      day: 'numeric',
      year: '2-digit',
    });
  }

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  const day = date.getDate();
  const month = months[date.getMonth()];
  const year = date.getFullYear();

  return `${day} ${month} ${year}`;
}

/**
 * Adds a file to the query cache
 */
export function addFileToCache(queryClient: QueryClient, newfile: TFile) {
  const currentFiles = queryClient.getQueryData<TFile[]>([QueryKeys.files]);

  if (!currentFiles) {
    console.warn('No current files found in cache, skipped updating file query cache');
    return;
  }

  const fileIndex = currentFiles.findIndex((file) => file.file_id === newfile.file_id);

  if (fileIndex > -1) {
    console.warn('File already exists in cache, skipped updating file query cache');
    return;
  }

  queryClient.setQueryData<TFile[]>(
    [QueryKeys.files],
    [
      {
        ...newfile,
      },
      ...currentFiles,
    ],
  );
}

export function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) {
    return 0;
  }
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm));
}

const { checkType } = defaultFileConfig;

const formatMegabytes = (bytes: number) => formatBytes(bytes, 1);

const getFileTypeLabel = (file: File, fileType: string) => {
  if (fileType) {
    return fileType;
  }
  const extension = file.name.split('.').pop();
  return extension ? `.${extension}` : file.name;
};

export const validateFiles = ({
  files,
  fileList,
  setError,
  endpointFileConfig,
  toolResource,
  getToolResource,
  fileConfig,
}: {
  fileList: File[];
  files: Map<string, ExtendedFile>;
  setError: (error: string) => void;
  endpointFileConfig: EndpointFileConfig;
  toolResource?: string;
  getToolResource?: (file: File) => string | undefined;
  fileConfig: FileConfig | null;
}) => {
  const { fileLimit, fileSizeLimit, totalSizeLimit, supportedMimeTypes, disabled } =
    endpointFileConfig;
  /** Block all uploads if the endpoint is explicitly disabled */
  if (disabled === true) {
    setError('com_ui_attach_error_disabled');
    return false;
  }
  const existingFiles = Array.from(files.values());
  const incomingTotalSize = fileList.reduce((total, file) => total + file.size, 0);
  if (incomingTotalSize === 0) {
    setError('com_error_files_empty');
    return false;
  }
  const currentTotalSize = existingFiles.reduce((total, file) => total + file.size, 0);

  if (fileLimit && fileList.length + files.size > fileLimit) {
    setError(`com_error_files_upload_limit ${fileLimit}`);
    return false;
  }

  for (let i = 0; i < fileList.length; i++) {
    let originalFile = fileList[i];
    const fileType = inferMimeType(originalFile.name, originalFile.type);

    // Check if the file type is still empty after the extension check
    if (!fileType) {
      setError(`com_error_files_upload_unsupported ${originalFile.name}`);
      return false;
    }

    // Replace empty type with inferred type
    if (originalFile.type !== fileType) {
      const newFile = new File([originalFile], originalFile.name, { type: fileType });
      originalFile = newFile;
      fileList[i] = newFile;
    }

    let mimeTypesToCheck = supportedMimeTypes;
    const resolvedToolResource = getToolResource?.(originalFile) ?? toolResource;
    if (resolvedToolResource === EToolResources.context) {
      mimeTypesToCheck = [
        ...(fileConfig?.text?.supportedMimeTypes || []),
        ...(fileConfig?.ocr?.supportedMimeTypes || []),
        ...(fileConfig?.stt?.supportedMimeTypes || []),
      ];
    }

    if (!checkType(originalFile.type, mimeTypesToCheck)) {
      setError(`com_error_files_upload_unsupported ${getFileTypeLabel(originalFile, fileType)}`);
      return false;
    }

    if (fileSizeLimit && originalFile.size >= fileSizeLimit) {
      setError(`com_error_files_upload_too_large ${formatMegabytes(fileSizeLimit)}`);
      return false;
    }
  }

  if (totalSizeLimit && currentTotalSize + incomingTotalSize > totalSizeLimit) {
    setError(`com_error_files_upload_total_too_large ${formatMegabytes(totalSizeLimit)}`);
    return false;
  }

  const seenFiles = new Set<string>();
  const legacyContextNames = new Set<string>();
  for (const file of existingFiles) {
    const original = file.metadata?.originalFile;
    const name = original?.filename ?? file.file?.name ?? file.filename;
    const size = original?.bytes ?? file.file?.size ?? file.size;
    const type = original?.type ?? file.file?.type ?? file.type;
    seenFiles.add(`${name}-${size}-${type?.split('/')[0] ?? 'file'}`);
    // Older context records only retain extracted text metadata, so compare their names.
    if (!original?.filename && !file.file && file.source === FileSources.text && name) {
      legacyContextNames.add(name);
    }
  }

  // Existing metadata collisions must not block unrelated incoming files.
  for (const file of fileList) {
    const fileInfo = `${file.name}-${file.size}-${file.type.split('/')[0] ?? 'file'}`;
    if (seenFiles.has(fileInfo) || legacyContextNames.has(file.name)) {
      setError('com_error_files_dupe');
      return false;
    }
    seenFiles.add(fileInfo);
  }

  return true;
};

export function sortPagesByRelevance(
  pages: number[],
  pageRelevance: Record<number, number>,
): number[] {
  if (!pageRelevance || Object.keys(pageRelevance).length === 0) {
    return pages;
  }
  return [...pages].sort((a, b) => (pageRelevance[b] || 0) - (pageRelevance[a] || 0));
}
