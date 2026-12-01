import yauzl from 'yauzl';
import { megabyte } from 'librechat-data-provider';
import {
  WORD_BUILT_IN_STYLE_NAMES,
  WORD_LINKED_STYLE_DISPLAY_NAMES,
  EXCEL_BUILT_IN_TABLE_STYLE_NAMES,
} from './wordStyleNames';
import type { PictureCollector } from './pictures';
import { assertSafeZipSize } from '~/files/documents/zipSafety';

/**
 * Why Nova cannot vouch for a File's complete content. `content` holds parts whose text Nova
 * cannot read at all (pictures, scans, embedded objects, encoded payloads); `limit` exceeds a
 * bound; `unreadable` is malformed. Each refuses the File; nothing is sent.
 */
export type UnscreenableReason = 'content' | 'limit' | 'unreadable';

export class UnscreenableFileError extends Error {
  constructor(
    readonly reason: UnscreenableReason,
    /** Content-free detail for operators, such as `image` or `text_limit`. */
    readonly detail: string,
  ) {
    super(`File cannot be screened: ${reason} (${detail})`);
    this.name = 'UnscreenableFileError';
  }
}

/* -------------------------------------------------------------------------------------------- */
/* Text encodings                                                                               */
/* -------------------------------------------------------------------------------------------- */

type Utf = 'utf-8' | 'utf-16le' | 'utf-16be';

/** The Unicode encoding a byte order mark declares; a UTF-32 mark is refused. */
function byteOrderMark(bytes: Buffer): Utf | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return 'utf-8';
  }
  if (
    (bytes[0] === 0xff && bytes[1] === 0xfe && bytes[2] === 0 && bytes[3] === 0) ||
    (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0xfe && bytes[3] === 0xff)
  ) {
    throw new UnscreenableFileError('unreadable', 'encoding');
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'utf-16le';
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return 'utf-16be';
  }
  return null;
}

/** Decodes strictly: a byte sequence invalid in `encoding` refuses, never reads as U+FFFD. */
function decodeStrict(bytes: Buffer, encoding: Utf): string {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new UnscreenableFileError('unreadable', 'encoding');
  }
}

/**
 * Control characters no text format here holds: binary content read as text, or text in an
 * encoding read wrongly (UTF-16 read as UTF-8 interleaves NULs). Tab, line feed, vertical tab,
 * form feed and carriage return are text.
 */
// eslint-disable-next-line no-control-regex -- detecting control characters is the point.
const TEXT_CONTROLS = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/;
/** Characters XML 1.0 forbids; an Office application cannot open a part holding them. */
// eslint-disable-next-line no-control-regex -- as above.
const XML_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

/**
 * Signatures of formats that are not text. A reader could open such a File as the format it is
 * rather than as text, so a text File holding one is refused.
 */
const BINARY_SIGNATURES = [
  Buffer.from('%PDF-'),
  Buffer.from('PK\u0003\u0004'),
  Buffer.from('PK\u0005\u0006'),
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  Buffer.from('{\\rtf'),
];

/**
 * The text of a plain text File (TXT, Markdown, CSV, JSON, HTML) as the reader sees it: UTF-8
 * or UTF-16 with a byte order mark, UTF-8, or else the Windows code page spreadsheets often
 * use. Content that is not text in one of these encodings is refused rather than read as
 * mojibake whose characters hide what it says.
 */
export function plainTextContent(bytes: Buffer): string {
  for (const signature of BINARY_SIGNATURES) {
    if (bytes.subarray(0, signature.length).equals(signature)) {
      throw new UnscreenableFileError('unreadable', 'type_mismatch');
    }
  }
  const marked = byteOrderMark(bytes);
  let text: string;
  if (marked) {
    text = decodeStrict(bytes, marked);
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes);
    }
  }
  if (TEXT_CONTROLS.test(text)) {
    throw new UnscreenableFileError('unreadable', 'encoding');
  }
  return text;
}

const XML_DECLARED_ENCODING = /^\s*<\?xml\s[^>]*?\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/;

/**
 * An XML part's text in the encoding its byte order mark or declaration names, as an Office
 * application reads it (XML 1.0, appendix F). UTF-8, UTF-16 and Latin-1 are read; another
 * encoding, a declaration that contradicts the bytes, an invalid byte sequence or a character
 * XML forbids refuses the File.
 */
export function xmlPartContent(bytes: Buffer): string {
  let detected = byteOrderMark(bytes);
  if (!detected) {
    if (bytes[0] === 0x3c && bytes[1] === 0 && bytes[2] === 0x3f && bytes[3] === 0) {
      detected = 'utf-16le';
    } else if (bytes[0] === 0 && bytes[1] === 0x3c && bytes[2] === 0 && bytes[3] === 0x3f) {
      detected = 'utf-16be';
    } else if (bytes[0] === 0 || bytes[1] === 0) {
      throw new UnscreenableFileError('unreadable', 'encoding');
    }
  }

  let text: string;
  if (detected === 'utf-16le' || detected === 'utf-16be') {
    text = decodeStrict(bytes, detected);
    const declared = XML_DECLARED_ENCODING.exec(text)?.[1].toLowerCase();
    if (declared && !declared.startsWith('utf-16')) {
      throw new UnscreenableFileError('unreadable', 'encoding');
    }
  } else {
    /* ASCII-compatible: the declaration, if any, is ASCII and names the encoding. */
    const declared =
      XML_DECLARED_ENCODING.exec(bytes.subarray(0, 512).toString('latin1'))?.[1].toLowerCase() ??
      'utf-8';
    if (declared === 'utf-8' || declared === 'utf8') {
      text = decodeStrict(bytes, 'utf-8');
    } else if (detected) {
      /* A UTF-8 byte order mark before a declaration of another encoding. */
      throw new UnscreenableFileError('unreadable', 'encoding');
    } else if (declared === 'iso-8859-1' || declared === 'latin1' || declared === 'latin-1') {
      text = bytes.toString('latin1');
    } else if (declared === 'windows-1252' || declared === 'cp1252') {
      text = new TextDecoder('windows-1252').decode(bytes);
    } else {
      throw new UnscreenableFileError('unreadable', 'encoding');
    }
  }
  if (XML_CONTROLS.test(text)) {
    throw new UnscreenableFileError('unreadable', 'encoding');
  }
  return text;
}

/* -------------------------------------------------------------------------------------------- */
/* Office packages (DOCX, XLSX, PPTX)                                                           */
/* -------------------------------------------------------------------------------------------- */

const OFFICE_MAX_ENTRIES = 5_000;
const OFFICE_MAX_ENTRY_BYTES = 25 * megabyte;
const OFFICE_MAX_TOTAL_BYTES = 100 * megabyte;

/** Parts read as XML: every part, not only the body, so headers, notes and comments count. */
const XML_PART = /\.(?:xml|rels|vml|svg)$/i;
/**
 * Rendering resources that hold none of the document's content: embedded fonts, printer
 * settings, signature markers, and the thumbnail Office draws of the first page.
 */
const RESOURCE_PART =
  /^(?:docProps\/thumbnail\.(?:jpe?g|png|emf|wmf)|(?:word|xl|ppt)\/fonts\/[^/]+\.(?:odttf|ttf|otf|fntdata)|(?:word|xl|ppt)\/printerSettings\/[^/]+\.bin|_xmlsignatures\/[^/]+\.sigs)$/i;

/** Paragraph-level elements whose runs read as one line, as the reader sees them. */
const PARAGRAPH_ELEMENTS = new Set(['p', 'si', 'is']);
/** Run text, joined without separators inside a paragraph: `SE` + `CRET` reads `SECRET`. */
const RUN_TEXT_ELEMENTS = new Set(['t']);
/**
 * Attributes that hold text an author or reader supplies: comment and change authors,
 * hyperlink targets and tooltips, picture alt text, sheet, table and defined names, number
 * formats, validation prompts, field codes, content-control and form-field names, pivot items,
 * connection strings and signature-line text. Layout, styling, identifiers and font faces are
 * spec-defined values and are not text; every element's text content is read regardless.
 */
const TEXT_ATTRIBUTES = new Set([
  'alt',
  'anchor',
  'author',
  'caption',
  'command',
  'comment',
  'connection',
  'descr',
  'description',
  'display',
  'displayName',
  'displayText',
  'docLocation',
  'error',
  'errorTitle',
  'formatCode',
  'initials',
  'instr',
  'location',
  'name',
  'prompt',
  'promptTitle',
  'signinginstructions',
  'sourceFile',
  'string',
  'suggestedsigner',
  'suggestedsigner2',
  'suggestedsigneremail',
  'Target',
  'text',
  'title',
  'tooltip',
  'url',
  'userId',
  'v',
  'value',
]);
/** Elements whose `val` attribute is author text: content-control and form-field labels. */
const TEXT_VALUE_ELEMENTS = new Set(['alias', 'tag', 'name', 'default', 'helpText', 'statusText']);
/** Font declarations: their names are font faces, not content. */
const FONT_ELEMENTS = new Set(['font', 'rFont', 'altName']);

function isTextAttribute(attribute: string, element: string, parent: string | undefined): boolean {
  if (attribute === 'val') {
    return TEXT_VALUE_ELEMENTS.has(element) && !FONT_ELEMENTS.has(parent ?? '');
  }
  return TEXT_ATTRIBUTES.has(attribute) && !FONT_ELEMENTS.has(element);
}

function localName(qualified: string): string {
  const colon = qualified.indexOf(':');
  return colon === -1 ? qualified : qualified.slice(colon + 1);
}

function decodeXmlText(text: string): string {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(lt|gt|amp|quot|apos));/gi,
    (entity, dec?: string, hex?: string, name?: string) => {
      if (name) {
        return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()] ?? entity;
      }
      const code = dec ? Number(dec) : parseInt(hex as string, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    },
  );
}

const XML_ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Word's style parts, whose style and latent style names may be built-in names. */
const WORD_STYLES_PART = /^word\/(?:glossary\/)?(?:styles|stylesWithEffects)\.xml$/i;

/**
 * A style name in a styles part that is exactly one of Word's built-in names, or the
 * `<name> Char` character style Word links to one (by its catalog or shown name, see
 * `WORD_LINKED_STYLE_DISPLAY_NAMES`). Any other name, such as a custom style an author named, is
 * text and is read.
 */
function isBuiltInStyleName(
  element: string,
  attribute: string,
  parent: string | undefined,
  value: string,
): boolean {
  const named =
    (element === 'lsdException' && attribute === 'name') ||
    (element === 'name' && attribute === 'val' && parent === 'style');
  if (!named) {
    return false;
  }
  const lower = value.toLowerCase();
  if (WORD_BUILT_IN_STYLE_NAMES.has(lower)) {
    return true;
  }
  const linked = lower.endsWith(' char') ? lower.slice(0, -5) : '';
  return WORD_BUILT_IN_STYLE_NAMES.has(linked) || WORD_LINKED_STYLE_DISPLAY_NAMES.has(linked);
}

/** A table's reference to one of Excel's built-in table styles, exactly as Excel writes it. */
function isBuiltInTableStyle(element: string, attribute: string, value: string): boolean {
  return (
    (element === 'tableStyleInfo' || element === 'pivotTableStyleInfo') &&
    attribute === 'name' &&
    EXCEL_BUILT_IN_TABLE_STYLE_NAMES.has(value)
  );
}

/**
 * Appends the text of one OOXML part to `lines`: every text node (runs of a paragraph joined,
 * as displayed), comments and CDATA, and the values of text-bearing attributes. A part of a
 * custom XML store has an arbitrary schema, so all of its attribute values count. In a Word
 * styles part (`stylesPart`), Word's built-in style names are product vocabulary and are not
 * read (see `isBuiltInStyleName`), nor is a reference to an Excel built-in table style. A
 * document type declaration is refused: OOXML forbids one,
 * and its entities could hide text.
 *
 * A single forward scan with `indexOf`; each character is visited a bounded number of times.
 */
export function appendXmlPartText(
  xml: string,
  lines: string[],
  allAttributes = false,
  stylesPart = false,
): void {
  const push = (value: string) => {
    for (const line of value.split('\n')) {
      const trimmed = line.trim();
      if (trimmed) {
        lines.push(trimmed);
      }
    }
  };
  const elements: string[] = [];
  const paragraphs: string[][] = [];
  let runDepth = 0;
  let index = 0;
  const length = xml.length;

  const text = (value: string) => {
    if (runDepth > 0 && paragraphs.length > 0) {
      paragraphs[paragraphs.length - 1].push(value);
    } else {
      push(value);
    }
  };

  while (index < length) {
    const open = xml.indexOf('<', index);
    if (open === -1) {
      text(decodeXmlText(xml.slice(index)));
      break;
    }
    if (open > index) {
      text(decodeXmlText(xml.slice(index, open)));
    }
    if (xml.startsWith('<!--', open)) {
      const end = xml.indexOf('-->', open + 4);
      push(xml.slice(open + 4, end === -1 ? length : end));
      index = end === -1 ? length : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', open)) {
      const end = xml.indexOf(']]>', open + 9);
      text(xml.slice(open + 9, end === -1 ? length : end));
      index = end === -1 ? length : end + 3;
      continue;
    }
    if (xml.startsWith('<!', open)) {
      throw new UnscreenableFileError('unreadable', 'xml_doctype');
    }
    if (xml.startsWith('<?', open)) {
      const end = xml.indexOf('?>', open + 2);
      index = end === -1 ? length : end + 2;
      continue;
    }
    /* The tag ends at the first `>` outside a quoted attribute value. */
    let end = open + 1;
    let quote = '';
    for (; end < length; end++) {
      const char = xml[end];
      if (quote) {
        if (char === quote) {
          quote = '';
        }
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '>') {
        break;
      }
    }
    const tag = xml.slice(open + 1, end);
    index = end + 1;
    if (tag.startsWith('/')) {
      const name = localName(tag.slice(1).trim());
      elements.pop();
      if (RUN_TEXT_ELEMENTS.has(name) && runDepth > 0) {
        runDepth--;
      } else if (PARAGRAPH_ELEMENTS.has(name) && paragraphs.length > 0) {
        push((paragraphs.pop() as string[]).join(''));
      }
      continue;
    }
    const selfClosing = tag.endsWith('/');
    const nameEnd = tag.search(/[\s/]|$/);
    const qualified = tag.slice(0, nameEnd);
    const name = localName(qualified);
    const parent = elements[elements.length - 1];

    for (const [, attributeName, doubleQuoted, singleQuoted] of tag
      .slice(nameEnd)
      .matchAll(XML_ATTRIBUTE)) {
      if (attributeName === 'xmlns' || attributeName.startsWith('xmlns:')) {
        continue;
      }
      const attribute = localName(attributeName);
      if (allAttributes || isTextAttribute(attribute, name, parent)) {
        const value = decodeXmlText(doubleQuoted ?? singleQuoted ?? '');
        if (stylesPart && isBuiltInStyleName(name, attribute, parent, value)) {
          continue;
        }
        if (!allAttributes && isBuiltInTableStyle(name, attribute, value)) {
          continue;
        }
        push(value);
      }
    }

    if (selfClosing) {
      if (paragraphs.length > 0) {
        if (name === 'br' || name === 'cr') {
          paragraphs[paragraphs.length - 1].push('\n');
        } else if (name === 'tab') {
          paragraphs[paragraphs.length - 1].push('\t');
        }
      }
      continue;
    }
    elements.push(name);
    if (PARAGRAPH_ELEMENTS.has(name)) {
      paragraphs.push([]);
    } else if (RUN_TEXT_ELEMENTS.has(name)) {
      runDepth++;
    }
  }
  /* Malformed or truncated markup: whatever was gathered still counts. */
  while (paragraphs.length > 0) {
    push((paragraphs.pop() as string[]).join(''));
  }
}

/** A non-XML part Office applications render as a picture; refused unless it is collected. */
const PICTURE_PART = /\.(?:png|jpe?g|gif|bmp|tiff?|emf|wmf|emz|wmz|wdp|jxr|ico|webp|heic)$/i;
/**
 * The workbook holding a native chart's data, embedded in a DOCX or PPTX. Only an OOXML workbook
 * qualifies: macro-enabled, binary and legacy workbooks, OLE objects, other Office types and
 * archives stay refused.
 */
const EMBEDDED_WORKBOOK = /^(?:word|ppt)\/embeddings\/[^/]+\.xlsx$/i;

/**
 * How an Office package is read. `budget` is shared by an embedded workbook and its parent, so
 * the parent's entry and size bounds cover both.
 */
type OfficeReader = {
  xml: (fileName: string, xml: string) => void;
  /** Text a picture carries (PNG text chunks, JPEG comments, XMP). */
  text: (lines: string[]) => void;
  pictures?: PictureCollector;
  embeddedWorkbooks: boolean;
  budget: { entries: number; total: number };
};

/** Validates a package's declared sizes within what remains of the shared budget. */
async function assertOfficeZipSize(buffer: Buffer, remaining: number): Promise<void> {
  if (remaining <= 0) {
    throw new UnscreenableFileError('limit', 'zip_size');
  }
  try {
    await assertSafeZipSize(buffer, {
      name: 'office',
      maxEntryBytes: OFFICE_MAX_ENTRY_BYTES,
      maxTotalBytes: remaining,
    });
  } catch (error) {
    throw new UnscreenableFileError(
      (error as { code?: string }).code === 'ZIP_BOMB' ? 'limit' : 'unreadable',
      'zip',
    );
  }
}

/**
 * Reads every entry of a validated Office package within the caps, handing each XML part to
 * `reader.xml`. An entry that is neither an XML part nor a content-free resource refuses the File
 * before any more is read: pictures, embedded objects and packages, macros, ActiveX controls,
 * media and unknown parts hold content Nova cannot read as text. With `reader.pictures`, a PNG or
 * JPEG part is collected for the image evaluation instead; with `reader.embeddedWorkbooks`, a
 * chart's embedded workbook (`EMBEDDED_WORKBOOK`) is read the same way, one level deep (`depth`).
 */
function readOfficeParts(buffer: Buffer, reader: OfficeReader, depth = 0): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zipfile) => {
      if (error || !zipfile) {
        reject(new UnscreenableFileError('unreadable', 'zip'));
        return;
      }
      let settled = false;
      const { budget } = reader;
      const finish = (failure: Error | null) => {
        if (settled) {
          return;
        }
        settled = true;
        try {
          zipfile.close();
        } catch {
          /* Best effort, as in `assertSafeZipSize`: the outcome is already decided. */
        }
        if (failure) {
          reject(failure);
        } else {
          resolve();
        }
      };

      /** Reads one entry within the shared bounds, then hands its bytes to `use`. */
      const read = (entry: yauzl.Entry, use: (bytes: Buffer) => void | Promise<void>) => {
        zipfile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            return finish(new UnscreenableFileError('unreadable', 'zip_entry'));
          }
          const chunks: Buffer[] = [];
          let size = 0;
          stream.on('data', (chunk: Buffer) => {
            size += chunk.byteLength;
            budget.total += chunk.byteLength;
            if (size > OFFICE_MAX_ENTRY_BYTES || budget.total > OFFICE_MAX_TOTAL_BYTES) {
              stream.destroy();
              finish(new UnscreenableFileError('limit', 'zip_size'));
              return;
            }
            chunks.push(chunk);
          });
          stream.on('end', () => {
            if (settled) {
              return;
            }
            let used: void | Promise<void>;
            try {
              used = use(Buffer.concat(chunks, size));
            } catch (useError) {
              return finish(useError as Error);
            }
            Promise.resolve(used).then(
              () => {
                if (!settled) {
                  zipfile.readEntry();
                }
              },
              (useError: Error) => finish(useError),
            );
          });
          stream.on('error', () => finish(new UnscreenableFileError('unreadable', 'zip_entry')));
        });
      };

      zipfile.on('entry', (entry: yauzl.Entry) => {
        if (++budget.entries > OFFICE_MAX_ENTRIES) {
          return finish(new UnscreenableFileError('limit', 'zip_entries'));
        }
        const { fileName } = entry;
        if (fileName.endsWith('/') || RESOURCE_PART.test(fileName)) {
          return zipfile.readEntry();
        }
        if (XML_PART.test(fileName)) {
          return read(entry, (bytes) => reader.xml(fileName, xmlPartContent(bytes)));
        }
        const { pictures } = reader;
        const format = pictures?.formatOf(fileName);
        if (pictures && format) {
          return read(entry, async (bytes) => {
            const lines: string[] = [];
            await pictures.add(bytes, format, lines);
            reader.text(lines);
          });
        }
        if (reader.embeddedWorkbooks && depth === 0 && EMBEDDED_WORKBOOK.test(fileName)) {
          return read(entry, async (bytes) => {
            await assertOfficeZipSize(bytes, OFFICE_MAX_TOTAL_BYTES - budget.total);
            await readOfficeParts(bytes, reader, depth + 1);
          });
        }
        return finish(
          new UnscreenableFileError(
            'content',
            PICTURE_PART.test(fileName) ? 'image' : 'embedded_part',
          ),
        );
      });
      zipfile.on('end', () => finish(null));
      zipfile.on('error', () => finish(new UnscreenableFileError('unreadable', 'zip')));
      zipfile.readEntry();
    });
  });
}

/** What a generated File's Office package may hold besides XML parts. */
export type OfficeContentOptions = {
  /** Collects PNG and JPEG parts for the image evaluation rather than refusing them. */
  pictures?: PictureCollector;
  /** Reads a DOCX or PPTX chart's embedded workbook rather than refusing it. */
  embeddedWorkbooks?: boolean;
};

/**
 * The complete text of a DOCX, XLSX or PPTX: every XML part of the package, so headers,
 * footers, footnotes, comments and their authors, speaker notes, shared and inline strings,
 * formulas, defined and sheet names, number formats, hyperlinks, alt text, document properties
 * and custom XML all count, besides the body. A package with any part whose text Nova cannot
 * read is refused (see `readOfficeParts`), except the pictures and chart workbooks `options`
 * admits: a picture's text is read here and its pixels are left to the caller's image
 * evaluation; an embedded workbook's parts count as the package's own, within the same bounds.
 * Text beyond `maxCharacters` is refused, not cut.
 */
export async function officePackageContent(
  buffer: Buffer,
  maxCharacters: number,
  options: OfficeContentOptions = {},
): Promise<string> {
  await assertOfficeZipSize(buffer, OFFICE_MAX_TOTAL_BYTES);
  const lines: string[] = [];
  let characters = 0;
  const count = (from: number) => {
    for (let i = from; i < lines.length; i++) {
      characters += lines[i].length + 1;
    }
    if (characters > maxCharacters) {
      throw new UnscreenableFileError('limit', 'text_limit');
    }
  };
  await readOfficeParts(buffer, {
    xml: (fileName, xml) => {
      const from = lines.length;
      appendXmlPartText(
        xml,
        lines,
        /^customXml\/item\d*\.xml$/i.test(fileName),
        WORD_STYLES_PART.test(fileName),
      );
      count(from);
    },
    text: (pictureLines) => {
      const from = lines.length;
      lines.push(...pictureLines);
      count(from);
    },
    pictures: options.pictures,
    embeddedWorkbooks: options.embeddedWorkbooks === true,
    budget: { entries: 0, total: 0 },
  });
  return lines.join('\n');
}

/** The complete text of an Office package that may hold no pictures or embedded objects. */
export function officePackageText(buffer: Buffer, maxCharacters: number): Promise<string> {
  return officePackageContent(buffer, maxCharacters);
}

/* -------------------------------------------------------------------------------------------- */
/* PDF                                                                                          */
/* -------------------------------------------------------------------------------------------- */

export const PDF_MAX_PAGES = 2_000;
const PDF_MAX_OUTLINE_ITEMS = 10_000;

/** The parts of a loaded pdf.js document that screening reads. */
export interface ScreenedPdfDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<ScreenedPdfPage>;
  /** `metadata` is pdf.js's `Metadata`, whose `getRaw()` is the XMP packet as written. */
  getMetadata(): Promise<{ info?: unknown; metadata?: { getRaw(): unknown } | null }>;
  getAttachments(): Promise<unknown>;
  getOutline(): Promise<ScreenedPdfOutlineItem[] | null>;
}

/**
 * One pdf.js text run: `transform` places its start on the page, `width` and `height` are its
 * extents along and across a horizontal line (swapped for a vertical font), all in page space.
 */
export interface ScreenedPdfTextItem {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

export interface ScreenedPdfPage {
  getTextContent(): Promise<{
    items: ScreenedPdfTextItem[];
    styles?: Record<string, { vertical?: boolean }>;
  }>;
  getOperatorList(): Promise<{ fnArray: number[] }>;
  getAnnotations(): Promise<Array<Record<string, unknown>>>;
  cleanup?(): void;
}

export interface ScreenedPdfOutlineItem {
  title?: string;
  items?: ScreenedPdfOutlineItem[];
}

/** pdf.js operator codes screening reacts to, taken from its `OPS` table. */
export interface PdfOperatorCodes {
  /** Operators that paint a raster image or image mask. */
  images: ReadonlySet<number>;
  /** Operators that paint anything at all: paths, shadings, forms, text and images. */
  paints: ReadonlySet<number>;
}

/** Image operators by their pdf.js `OPS` names. */
const PDF_IMAGE_OPERATORS = [
  'paintImageMaskXObject',
  'paintImageMaskXObjectGroup',
  'paintImageXObject',
  'paintInlineImageXObject',
  'paintInlineImageXObjectGroup',
  'paintImageXObjectRepeat',
  'paintImageMaskXObjectRepeat',
  'paintSolidColorImageMask',
  'paintJpegXObject',
];
/** Other painting operators by their pdf.js `OPS` names. */
const PDF_PAINT_OPERATORS = [
  'stroke',
  'closeStroke',
  'fill',
  'eoFill',
  'fillStroke',
  'eoFillStroke',
  'closeFillStroke',
  'closeEOFillStroke',
  'shadingFill',
  'paintFormXObjectBegin',
  'showText',
  'showSpacedText',
  'nextLineShowText',
  'nextLineSetSpacingShowText',
  'constructPath',
];

export function pdfOperatorCodes(ops: Record<string, number>): PdfOperatorCodes {
  const images = new Set<number>();
  for (const name of PDF_IMAGE_OPERATORS) {
    if (typeof ops[name] === 'number') {
      images.add(ops[name]);
    }
  }
  const paints = new Set<number>(images);
  for (const name of PDF_PAINT_OPERATORS) {
    if (typeof ops[name] === 'number') {
      paints.add(ops[name]);
    }
  }
  return { images, paints };
}

function hasAny(fnArray: number[], codes: ReadonlySet<number>): boolean {
  for (let i = 0; i < fnArray.length; i++) {
    if (codes.has(fnArray[i])) {
      return true;
    }
  }
  return false;
}

type PdfRun = Required<Pick<ScreenedPdfTextItem, 'str' | 'transform' | 'width' | 'height'>> &
  Pick<ScreenedPdfTextItem, 'hasEOL' | 'fontName'>;

/** A run with the geometry pdf.js always gives; without it, runs cannot be joined as shown. */
function pdfRun(item: ScreenedPdfTextItem): PdfRun {
  const { transform, width, height } = item;
  if (
    !Array.isArray(transform) ||
    transform.length !== 6 ||
    !transform.every(Number.isFinite) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    throw new UnscreenableFileError('unreadable', 'pdf_text_geometry');
  }
  return item as PdfRun;
}

/** pdf.js's own bounds, as fractions of the font size (`TRACKING_SPACE_FACTOR` and others). */
const PDF_SPACE_MIN = 0.102;
const PDF_BACKWARD_MAX = -0.2;

/**
 * What separates two consecutive runs of one line, as the page shows them. pdf.js starts a run
 * at every font, size or position change and emits the spaces it sees between glyphs as text
 * (its "fake spaces"), so runs that touch are one word: `SE` in 12 pt then `CRET` in 11 pt reads
 * `SECRET`. A space is added only where the geometry shows a gap pdf.js left unmarked, or the
 * next run starts behind the previous one (another column, or text drawn out of order), so
 * separate words never fuse into a name or marking that is not on the page.
 */
function pdfRunSeparator(prev: PdfRun, next: PdfRun, vertical: boolean): string {
  if (prev.str === '' || /\s$/.test(prev.str) || /^\s/.test(next.str)) {
    return '';
  }
  const [a, b, c, d, x0, y0] = prev.transform;
  /* The reading direction and the font size, from the run's own transform. */
  let ux = a;
  let uy = b;
  let size = Math.hypot(c, d);
  let extent = prev.width;
  if (vertical) {
    ux = -c;
    uy = -d;
    size = Math.hypot(a, b);
    extent = prev.height;
  }
  const length = Math.hypot(ux, uy);
  if (length === 0 || size === 0) {
    return ''; // A degenerate run draws nothing; its text still counts, joined to its neighbour.
  }
  ux /= length;
  uy /= length;
  const dx = next.transform[4] - x0;
  const dy = next.transform[5] - y0;
  const across = Math.abs(dy * ux - dx * uy);
  if (across > size) {
    return '\n';
  }
  const gap = dx * ux + dy * uy - extent;
  return gap < PDF_BACKWARD_MAX * size || gap > PDF_SPACE_MIN * size ? ' ' : '';
}

/** A page's text as displayed: runs joined by their positions, lines by pdf.js's line ends. */
function pdfPageText(
  items: ScreenedPdfTextItem[],
  styles: Record<string, { vertical?: boolean }> = {},
): string {
  let text = '';
  let prev: PdfRun | null = null;
  for (const item of items) {
    if (typeof item.str !== 'string') {
      continue; // Marked-content boundaries hold no text.
    }
    const run = pdfRun(item);
    if (prev && !prev.hasEOL) {
      const vertical = Boolean(
        styles[prev.fontName ?? '']?.vertical || styles[run.fontName ?? '']?.vertical,
      );
      text += pdfRunSeparator(prev, run, vertical);
    }
    text += run.str;
    if (run.hasEOL) {
      text += '\n';
    }
    prev = run;
  }
  return text;
}

/** Every string inside a pdf.js value (metadata dictionaries, annotation fields), bounded. */
function collectStrings(value: unknown, lines: string[], depth = 0): void {
  if (depth > 8 || value == null) {
    return;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) {
      lines.push(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, lines, depth + 1);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const key in value as Record<string, unknown>) {
      collectStrings((value as Record<string, unknown>)[key], lines, depth + 1);
    }
  }
}

/** Annotation fields whose values are text a reader sees or an author wrote. */
const PDF_ANNOTATION_TEXT_FIELDS = [
  'contentsObj',
  'titleObj',
  'richText',
  'fieldValue',
  'fieldName',
  'alternativeText',
  'textContent',
  'url',
  'unsafeUrl',
  'options',
  'buttonValue',
  'exportValue',
];

/**
 * The complete text of a loaded PDF: each page's text, its annotations (comments and their
 * authors, form values, link targets), the document information and XMP metadata, and the
 * outline. A reader may OCR every rendered page, so a page's pictures are content too, and
 * Nova reads no pictures: a PDF that paints any image, that has a page with
 * marks but no text (a scan or outlined text), or that carries attachments is refused.
 * A truly blank page has nothing to read and passes.
 */
export async function pdfDocumentText(
  pdf: ScreenedPdfDocument,
  codes: PdfOperatorCodes,
  maxCharacters: number,
): Promise<string> {
  if (pdf.numPages > PDF_MAX_PAGES) {
    throw new UnscreenableFileError('limit', 'pdf_pages');
  }
  const attachments = await pdf.getAttachments();
  if (attachments != null && Object.keys(attachments as object).length > 0) {
    throw new UnscreenableFileError('content', 'pdf_attachment');
  }
  const lines: string[] = [];
  let characters = 0;
  const count = (from: number) => {
    for (let i = from; i < lines.length; i++) {
      characters += lines[i].length + 1;
    }
    if (characters > maxCharacters) {
      throw new UnscreenableFileError('limit', 'text_limit');
    }
  };

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const from = lines.length;
    const { fnArray } = await page.getOperatorList();
    if (hasAny(fnArray, codes.images)) {
      throw new UnscreenableFileError('content', 'pdf_image');
    }
    const { items, styles } = await page.getTextContent();
    const pageText = pdfPageText(items, styles);
    if (!/[\p{L}\p{N}]/u.test(pageText) && hasAny(fnArray, codes.paints)) {
      throw new UnscreenableFileError('content', 'pdf_page_without_text');
    }
    lines.push(pageText);
    for (const annotation of await page.getAnnotations()) {
      if (annotation.annotationType === 17 || annotation.file != null) {
        throw new UnscreenableFileError('content', 'pdf_attachment');
      }
      for (const field of PDF_ANNOTATION_TEXT_FIELDS) {
        collectStrings(annotation[field], lines);
      }
    }
    page.cleanup?.();
    count(from);
  }

  const from = lines.length;
  const { info, metadata } = await pdf.getMetadata();
  collectStrings(info, lines);
  /*
   * The whole XMP packet, every element and attribute value: pdf.js parses only part of it, and
   * Word writes properties as attributes.
   */
  const xmp = metadata?.getRaw();
  if (typeof xmp === 'string') {
    appendXmlPartText(xmp, lines, true);
  } else if (xmp != null) {
    throw new UnscreenableFileError('unreadable', 'pdf_metadata');
  }
  const outline = (await pdf.getOutline()) ?? [];
  let outlineItems = 0;
  const walk = (items: ScreenedPdfOutlineItem[]) => {
    for (const item of items) {
      if (++outlineItems > PDF_MAX_OUTLINE_ITEMS) {
        throw new UnscreenableFileError('limit', 'pdf_outline');
      }
      collectStrings(item.title, lines);
      walk(item.items ?? []);
    }
  };
  walk(outline);
  count(from);
  return lines.join('\n');
}

/** Loads a PDF with pdf.js and reads its complete text (see `pdfDocumentText`). */
export async function pdfBufferScreeningText(
  buffer: Buffer,
  maxCharacters: number,
): Promise<string> {
  // Imported inline, as in `files/documents/crud.ts`: pdf.js is ESM-only.
  const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let pdf: Awaited<ReturnType<typeof getDocument>['promise']>;
  try {
    pdf = await getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
  } catch {
    throw new UnscreenableFileError('unreadable', 'pdf');
  }
  try {
    return await pdfDocumentText(
      pdf as unknown as ScreenedPdfDocument,
      pdfOperatorCodes(OPS as unknown as Record<string, number>),
      maxCharacters,
    );
  } finally {
    await pdf.destroy();
  }
}

/* -------------------------------------------------------------------------------------------- */
/* Plain text formats                                                                           */
/* -------------------------------------------------------------------------------------------- */

/**
 * An encoded payload inside a text File, such as a data-URI image in HTML or Markdown: its
 * content is not readable as text, so the File is refused.
 */
const ENCODED_PAYLOAD = /data:[^,\s"'()<>]{0,200};base64,/i;

export function assertNoEncodedPayload(text: string): void {
  if (ENCODED_PAYLOAD.test(text)) {
    throw new UnscreenableFileError('content', 'encoded_payload');
  }
}
