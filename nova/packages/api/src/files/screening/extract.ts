import type { ScreenablePicture } from './pictures';
import {
  plainTextContent,
  officePackageContent,
  UnscreenableFileError,
  assertNoEncodedPayload,
  pdfBufferScreeningText,
} from './text';
import { PictureCollector } from './pictures';
import { guardrailMaxTextLength, GUARDRAIL_MAX_TEXT_LENGTH } from '~/guardrails/client';
import { excelBufferToText } from '~/files/documents/crud';
import { htmlInspectionText } from '~/guardrails/preview';

/** The most bytes Nova holds while it screens one File. */
export const FILE_SCREENING_MAX_BYTES = 25 * 1024 * 1024;
/**
 * The most extracted text Nova screens for one File. Every character is screened or the File is
 * refused: a prefix is never approved. Each window is one guardrail evaluation.
 */
export const FILE_SCREENING_MAX_CHARACTERS = 480_000;
/**
 * With the default bound, windows stay well below the local model's bound, whose largest
 * inputs exceed its deadline. A larger configured complete-context bound (an Azure evaluator)
 * screens a File of up to that size whole, in a single evaluation.
 */
const WINDOW_CHARACTERS = 24_000;
/** Consecutive windows share this much text, so a name or marking at a boundary is seen whole. */
const WINDOW_OVERLAP = 400;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/** A text File's content, refused when it carries an encoded payload. */
function plainText(content: Buffer): string {
  const text = plainTextContent(content);
  assertNoEncodedPayload(text);
  return text;
}

/** The content of a File to screen: all its text, and the pictures it holds. */
export type FileScreeningContent = {
  text: string;
  /** Each to be screened by the image evaluation; empty for a File without pictures. */
  pictures: ScreenablePicture[];
};

/**
 * All the content a File holds, by its type: every part of an Office package, and every page,
 * annotation and metadata field of a PDF (see `text.ts`), and a standalone PNG, JPEG or WebP
 * picture. PNG and JPEG pictures inside a DOCX, XLSX or PPTX, and a DOCX or PPTX chart's
 * embedded workbook, are admitted (see `officePackageContent`); the pictures are returned for
 * the image evaluation and any text they carry is part of `text`. Throws `UnscreenableFileError`
 * when the type is not one listed here, or when any content cannot be read or exceeds the bounds.
 */
export async function fileScreeningContent(
  content: Buffer,
  name: string,
): Promise<FileScreeningContent> {
  const limit = FILE_SCREENING_MAX_CHARACTERS;
  const extension = extensionOf(name);
  switch (extension) {
    case 'txt':
    case 'md':
    case 'markdown':
    case 'csv':
    case 'json':
      return { text: plainText(content), pictures: [] };
    case 'html':
    case 'htm':
      return { text: htmlInspectionText(plainText(content)), pictures: [] };
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp': {
      const pictures = new PictureCollector(['png', 'jpeg', 'webp']);
      const lines: string[] = [];
      await pictures.add(content, pictures.formatOf(name) ?? 'png', lines);
      return { text: lines.join('\n'), pictures: pictures.pictures };
    }
    case 'docx':
    case 'pptx':
    case 'xlsx': {
      const pictures = new PictureCollector(['png', 'jpeg']);
      let text = await officePackageContent(content, limit, {
        pictures,
        embeddedWorkbooks: extension !== 'xlsx',
      });
      if (extension === 'xlsx') {
        /* Every part, and each sheet as displayed: number formats change what a value reads as. */
        text = `${text}\n${await excelBufferToText(content, name)}`;
      }
      return { text, pictures: pictures.pictures };
    }
    case 'pdf':
      return { text: await pdfBufferScreeningText(content, limit), pictures: [] };
    default:
      throw new UnscreenableFileError('unreadable', 'type');
  }
}

/** Overlapping windows covering every character of `text`. */
export function screeningWindows(text: string): string[] {
  const configured = guardrailMaxTextLength();
  const size = configured > GUARDRAIL_MAX_TEXT_LENGTH ? configured : WINDOW_CHARACTERS;
  const windows: string[] = [];
  for (let start = 0; start < text.length; start += size - WINDOW_OVERLAP) {
    windows.push(text.slice(start, start + size));
    if (start + size >= text.length) {
      break;
    }
  }
  return windows;
}
