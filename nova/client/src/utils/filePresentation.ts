import type { FileTypeDescriptor } from './files';
import {
  FluentPdfDocumentPaths,
  FluentWordDocumentPaths,
  FluentExcelWorkbookPaths,
  FluentPowerPointPresentationPaths,
} from '~/components/Chat/Input/Files/FluentFileTypePaths';
import { getFileType } from './files';

export type ArtifactFileKind = 'word' | 'excel' | 'powerpoint' | 'pdf' | 'generic';

export interface ArtifactFilePresentation {
  kind: ArtifactFileKind;
  fileType: FileTypeDescriptor;
  labelKey?: string;
  extension?: string;
}

type SupportedArtifactFileKind = Exclude<ArtifactFileKind, 'generic'>;

const FILE_PRESENTATIONS: Record<
  SupportedArtifactFileKind,
  Pick<ArtifactFilePresentation, 'fileType' | 'labelKey'>
> = {
  word: {
    fileType: { paths: FluentWordDocumentPaths, fill: '#185ABD', title: 'DOC/DOCX' },
    labelKey: 'com_ui_file_type_word_document',
  },
  excel: {
    fileType: { paths: FluentExcelWorkbookPaths, fill: '#107C41', title: 'XLS/XLSX' },
    labelKey: 'com_ui_file_type_excel_workbook',
  },
  powerpoint: {
    fileType: {
      paths: FluentPowerPointPresentationPaths,
      fill: '#D24726',
      title: 'PPT/PPTX',
    },
    labelKey: 'com_ui_file_type_powerpoint_presentation',
  },
  pdf: {
    fileType: { paths: FluentPdfDocumentPaths, fill: '#D93025', title: 'PDF' },
    labelKey: 'com_ui_file_type_pdf_document',
  },
};

const EXTENSION_KIND: Record<string, SupportedArtifactFileKind> = {
  doc: 'word',
  docx: 'word',
  xls: 'excel',
  xlsx: 'excel',
  ppt: 'powerpoint',
  pptx: 'powerpoint',
  pdf: 'pdf',
};

const MIME_KIND: Record<string, SupportedArtifactFileKind> = {
  'application/msword': 'word',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'word',
  'application/vnd.ms-excel': 'excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'excel',
  'application/vnd.ms-powerpoint': 'powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'powerpoint',
  'application/pdf': 'pdf',
};

const getExtension = (filename: string): string | undefined => {
  const trimmedFilename = filename.trim();
  const dotIndex = trimmedFilename.lastIndexOf('.');
  const slashIndex = Math.max(trimmedFilename.lastIndexOf('/'), trimmedFilename.lastIndexOf('\\'));
  if (dotIndex <= slashIndex || dotIndex === trimmedFilename.length - 1) {
    return undefined;
  }
  return trimmedFilename.slice(dotIndex + 1).toLowerCase();
};

const getMimeKind = (mimeType: string): SupportedArtifactFileKind | undefined => {
  const normalizedMimeType = mimeType.split(';', 1)[0]?.trim().toLowerCase();
  return normalizedMimeType ? MIME_KIND[normalizedMimeType] : undefined;
};

export const getArtifactFilePresentation = (
  filename = '',
  mimeType = '',
): ArtifactFilePresentation => {
  const extension = getExtension(filename);
  const extensionKind = extension ? EXTENSION_KIND[extension] : undefined;
  const kind = getMimeKind(mimeType) ?? extensionKind;

  if (!kind) {
    return { kind: 'generic', fileType: getFileType('artifact') };
  }

  return {
    kind,
    ...FILE_PRESENTATIONS[kind],
    extension: extensionKind === kind ? extension : undefined,
  };
};

export const getArtifactFileTypeLabel = (
  presentation: ArtifactFilePresentation,
  localize: (key: string) => string,
): string | undefined => {
  if (!presentation.labelKey) {
    return undefined;
  }
  const extensionText = presentation.extension ? ` (.${presentation.extension})` : '';
  return `${localize(presentation.labelKey)}${extensionText}`;
};

export const getArtifactFileSubtitle = (
  presentation: ArtifactFilePresentation,
  actionText: string,
  localize: (key: string) => string,
): string => {
  const typeLabel = getArtifactFileTypeLabel(presentation, localize);
  return typeLabel ? `${typeLabel} · ${actionText}` : actionText;
};
