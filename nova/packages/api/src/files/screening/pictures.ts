import { crc32, inflateSync, createInflate } from 'node:zlib';
import { MAX_GUARDRAIL_IMAGES, MAX_GUARDRAIL_TOTAL_IMAGE_BYTES } from '~/guardrails/images';
import type { GuardrailImage } from '~/guardrails/images';
import { UnscreenableFileError, appendXmlPartText } from './text';

/**
 * Pictures in a generated File, screened by Nova's image evaluation (the one inline user images
 * receive) before the File may be released. Only exact, single-frame PNG, JPEG and WebP pictures
 * qualify: every byte is accounted for as the picture's pixels, a rendering resource (colour
 * profile, physical size) or text that is screened with the File's text. Anything else a picture
 * can carry (EXIF and its thumbnail, extra frames, multi-picture or private segments, data after
 * the image) refuses the File, since the image evaluation sees only the pixels it decodes.
 *
 * The evaluator inspects pixels for its harm categories only; text drawn inside a picture is not
 * read (see docs/SECURITY_CONTROL_EVIDENCE.md, Limitations).
 */
export type PictureFormat = 'png' | 'jpeg' | 'webp';

export type ScreenablePicture = {
  format: PictureFormat;
  data: Buffer;
  width: number;
  height: number;
};

/**
 * The image evaluation's own bounds (Azure AI Content Safety `image:analyze`, enforced again by
 * the guardrail service's `content_safety.py`): at most 4,000,000 bytes and 7,200 pixels per
 * side. A larger picture is withheld here rather than failing the evaluation.
 */
export const PICTURE_MAX_BYTES = 4_000_000;
export const PICTURE_MAX_SIDE = 7_200;
/**
 * Pictures one File may hold, and their total size. Each picture is one image analysis; the
 * pictures are sent in evaluations of at most `MAX_GUARDRAIL_IMAGES` images and
 * `MAX_GUARDRAIL_TOTAL_IMAGE_BYTES` bytes (`pictureBatches`).
 */
export const PICTURE_MAX_COUNT = 32;
export const PICTURE_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
/** Text a compressed PNG text chunk may expand to; it is screened with the File's text. */
const PICTURE_MAX_TEXT_BYTES = 1024 * 1024;

const MIME: Record<PictureFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function pictureMimeType(format: PictureFormat): string {
  return MIME[format];
}

const EXTENSION_FORMATS: Record<string, PictureFormat> = {
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  webp: 'webp',
};

/** The picture format a file name declares, or `null`. */
export function pictureFormatOf(
  name: string,
  formats: readonly PictureFormat[],
): PictureFormat | null {
  const match = /\.(png|jpe?g|webp)$/i.exec(name);
  if (!match) {
    return null;
  }
  const format = EXTENSION_FORMATS[match[1].toLowerCase()];
  return formats.includes(format) ? format : null;
}

const malformed = () => new UnscreenableFileError('unreadable', 'picture');
/** Something besides pixels, profiles and text that the image evaluation would not see. */
const extra = () => new UnscreenableFileError('content', 'picture_extra');

// eslint-disable-next-line no-control-regex -- binary data read as text is the point.
const TEXT_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Metadata text, screened with the File's text; control characters mean it is not text. */
function pushText(lines: string[], value: string): void {
  if (TEXT_CONTROLS.test(value)) {
    throw extra();
  }
  for (const line of value.split(/\r\n|\r|\n/)) {
    const trimmed = line.trim();
    if (trimmed) {
      lines.push(trimmed);
    }
  }
}

function decodeUtf8(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw extra();
  }
}

function inflateText(bytes: Buffer): Buffer {
  try {
    return inflateSync(bytes, { maxOutputLength: PICTURE_MAX_TEXT_BYTES });
  } catch (error) {
    throw (error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE'
      ? new UnscreenableFileError('limit', 'picture_text')
      : extra();
  }
}

function assertDimensions(width: number, height: number): void {
  if (!(width > 0 && height > 0)) {
    throw malformed();
  }
  if (width > PICTURE_MAX_SIDE || height > PICTURE_MAX_SIDE) {
    throw new UnscreenableFileError('limit', 'picture_limit');
  }
}

/* -------------------------------------------------------------------------------------------- */
/* PNG                                                                                          */
/* -------------------------------------------------------------------------------------------- */

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
/** Bits per sample allowed for each colour type, and its samples per pixel. */
const PNG_COLOUR_TYPES: Record<number, { depths: readonly number[]; channels: number }> = {
  0: { depths: [1, 2, 4, 8, 16], channels: 1 },
  2: { depths: [8, 16], channels: 3 },
  3: { depths: [1, 2, 4, 8], channels: 1 },
  4: { depths: [8, 16], channels: 2 },
  6: { depths: [8, 16], channels: 4 },
};
/** Ancillary chunks that only describe how the pixels render; none holds content. */
const PNG_RENDERING_CHUNKS = new Set([
  'cHRM',
  'gAMA',
  'sBIT',
  'sRGB',
  'cICP',
  'mDCv',
  'cLLi',
  'bKGD',
  'hIST',
  'tRNS',
  'pHYs',
  'tIME',
]);
/** Adam7 passes: x start, y start, x step, y step. */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** Bytes the image data inflates to: each row's filter byte and its packed samples. */
function pngRawLength(
  width: number,
  height: number,
  bitsPerPixel: number,
  interlaced: boolean,
): number {
  const rows = (w: number, h: number) =>
    w > 0 && h > 0 ? h * (1 + Math.ceil((w * bitsPerPixel) / 8)) : 0;
  if (!interlaced) {
    return rows(width, height);
  }
  let total = 0;
  for (const [xs, ys, dx, dy] of ADAM7) {
    total += rows(Math.ceil((width - xs) / dx), Math.ceil((height - ys) / dy));
  }
  return total;
}

/**
 * Inflates the image data without keeping it and resolves only when it is exactly one zlib
 * stream of exactly the pixel rows the header declares, so no data hides after the image.
 */
function assertPngImageData(data: Buffer, expected: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const inflate = createInflate();
    let length = 0;
    let settled = false;
    const finish = (error?: UnscreenableFileError) => {
      if (settled) {
        return;
      }
      settled = true;
      if (error) {
        inflate.destroy();
        reject(error);
      } else {
        resolve();
      }
    };
    inflate.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length > expected) {
        finish(malformed());
      }
    });
    inflate.on('error', () => finish(malformed()));
    inflate.on('end', () =>
      finish(length === expected && inflate.bytesWritten === data.length ? undefined : malformed()),
    );
    inflate.end(data);
  });
}

async function pngPicture(
  data: Buffer,
  lines: string[],
): Promise<Omit<ScreenablePicture, 'format' | 'data'>> {
  if (data.length < 8 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw malformed();
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let header: { bitsPerPixel: number; interlaced: boolean; colourType: number } | null = null;
  let palette = false;
  const imageData: Buffer[] = [];
  let imageDataEnded = false;
  let ended = false;
  while (offset < data.length) {
    if (ended || offset + 12 > data.length) {
      throw malformed();
    }
    const length = data.readUInt32BE(offset);
    const type = data.toString('latin1', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (!/^[A-Za-z]{4}$/.test(type) || length > 0x7fffffff || end > data.length) {
      throw malformed();
    }
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (
      data.readUInt32BE(offset + 8 + length) !==
      crc32(data.subarray(offset + 4, offset + 8 + length))
    ) {
      throw malformed();
    }
    if (header == null && type !== 'IHDR') {
      throw malformed();
    }
    if (imageData.length > 0 && type !== 'IDAT') {
      imageDataEnded = true;
    }
    switch (type) {
      case 'IHDR': {
        if (header != null || length !== 13) {
          throw malformed();
        }
        width = body.readUInt32BE(0);
        height = body.readUInt32BE(4);
        const [depth, colourType, compression, filter, interlace] = body.subarray(8);
        const colour = PNG_COLOUR_TYPES[colourType];
        if (!colour?.depths.includes(depth) || compression !== 0 || filter !== 0 || interlace > 1) {
          throw malformed();
        }
        assertDimensions(width, height);
        header = { bitsPerPixel: depth * colour.channels, interlaced: interlace === 1, colourType };
        break;
      }
      case 'PLTE':
        if (palette || imageData.length > 0 || length === 0 || length % 3 !== 0) {
          throw malformed();
        }
        palette = true;
        break;
      case 'IDAT':
        if (imageDataEnded) {
          throw malformed();
        }
        imageData.push(body);
        break;
      case 'IEND':
        if (length !== 0) {
          throw malformed();
        }
        ended = true;
        break;
      case 'tEXt': {
        const separator = body.indexOf(0);
        if (separator < 1) {
          throw malformed();
        }
        pushText(lines, body.toString('latin1', 0, separator));
        pushText(lines, body.toString('latin1', separator + 1));
        break;
      }
      case 'zTXt': {
        const separator = body.indexOf(0);
        if (separator < 1 || body[separator + 1] !== 0) {
          throw malformed();
        }
        pushText(lines, body.toString('latin1', 0, separator));
        pushText(lines, inflateText(body.subarray(separator + 2)).toString('latin1'));
        break;
      }
      case 'iTXt': {
        const keywordEnd = body.indexOf(0);
        if (keywordEnd < 1 || body.length < keywordEnd + 3) {
          throw malformed();
        }
        const compressed = body[keywordEnd + 1];
        const languageEnd = body.indexOf(0, keywordEnd + 3);
        const translatedEnd = languageEnd === -1 ? -1 : body.indexOf(0, languageEnd + 1);
        if (compressed > 1 || body[keywordEnd + 2] !== 0 || translatedEnd === -1) {
          throw malformed();
        }
        pushText(lines, body.toString('latin1', 0, keywordEnd));
        pushText(lines, decodeUtf8(body.subarray(keywordEnd + 3, languageEnd)));
        pushText(lines, decodeUtf8(body.subarray(languageEnd + 1, translatedEnd)));
        const value = body.subarray(translatedEnd + 1);
        pushText(lines, decodeUtf8(compressed ? inflateText(value) : value));
        break;
      }
      case 'iCCP': {
        // A colour profile, applied to the pixels: its name is text; the profile is not content.
        const separator = body.indexOf(0);
        if (separator < 1 || body[separator + 1] !== 0) {
          throw malformed();
        }
        pushText(lines, body.toString('latin1', 0, separator));
        break;
      }
      default:
        if (PNG_RENDERING_CHUNKS.has(type)) {
          break;
        }
        // Critical chunks the format does not define cannot be decoded; ancillary ones (EXIF,
        // animation frames, private data) hold what the image evaluation would not see.
        throw (type.charCodeAt(0) & 0x20) === 0 ? malformed() : extra();
    }
    offset = end;
  }
  if (!header || !ended || imageData.length === 0 || (header.colourType === 3 && !palette)) {
    throw malformed();
  }
  await assertPngImageData(
    Buffer.concat(imageData),
    pngRawLength(width, height, header.bitsPerPixel, header.interlaced),
  );
  return { width, height };
}

/* -------------------------------------------------------------------------------------------- */
/* JPEG                                                                                         */
/* -------------------------------------------------------------------------------------------- */

/** Baseline, extended, progressive and lossless frame headers (not hierarchical or JPEG-XT). */
const JPEG_FRAMES = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
/** Huffman, arithmetic-coding, quantization tables and the restart interval. */
const JPEG_TABLES = new Set([0xc4, 0xcc, 0xdb, 0xdd]);
const XMP_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\u0000', 'latin1');

function jpegPicture(data: Buffer, lines: string[]): Omit<ScreenablePicture, 'format' | 'data'> {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
    throw malformed();
  }
  let offset = 2;
  let width = 0;
  let height = 0;
  let frame = false;
  let scanned = false;
  while (offset < data.length) {
    if (data[offset] !== 0xff) {
      throw malformed();
    }
    // Fill bytes may precede a marker.
    while (offset + 1 < data.length && data[offset + 1] === 0xff) {
      offset++;
    }
    if (offset + 1 >= data.length) {
      throw malformed();
    }
    const marker = data[offset + 1];
    if (marker === 0xd9) {
      // End of image, which must be the end of the File: nothing may follow the picture.
      if (!scanned) {
        throw malformed();
      }
      if (offset + 2 !== data.length) {
        throw extra();
      }
      return { width, height };
    }
    if (offset + 4 > data.length) {
      throw malformed();
    }
    const length = data.readUInt16BE(offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > data.length) {
      throw malformed();
    }
    const body = data.subarray(offset + 4, end);
    if (JPEG_FRAMES.has(marker)) {
      if (frame || length < 8) {
        throw malformed();
      }
      frame = true;
      height = body.readUInt16BE(1);
      width = body.readUInt16BE(3);
      assertDimensions(width, height);
    } else if (marker === 0xda) {
      if (!frame) {
        throw malformed();
      }
      scanned = true;
      // Entropy-coded data runs to the next marker other than a stuffed byte or a restart.
      offset = end;
      while (offset + 1 < data.length) {
        if (data[offset] === 0xff) {
          const next = data[offset + 1];
          if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) {
            break;
          }
        }
        offset++;
      }
      if (offset + 1 >= data.length) {
        throw malformed();
      }
      continue;
    } else if (marker === 0xfe) {
      const comment = body.toString('utf8');
      pushText(lines, comment.includes('�') ? body.toString('latin1') : comment);
    } else if (marker === 0xe0) {
      // JFIF, without its optional embedded thumbnail; a JFXX extension is a thumbnail.
      if (
        body.length < 14 ||
        body.toString('latin1', 0, 5) !== 'JFIF\u0000' ||
        body[12] !== 0 ||
        body[13] !== 0
      ) {
        throw extra();
      }
    } else if (marker === 0xe1) {
      // XMP is text and screened with the File's; EXIF can carry a thumbnail and is refused.
      if (!body.subarray(0, XMP_HEADER.length).equals(XMP_HEADER)) {
        throw extra();
      }
      appendXmlPartText(decodeUtf8(body.subarray(XMP_HEADER.length)), lines, true);
    } else if (marker === 0xe2) {
      if (body.toString('latin1', 0, 12) !== 'ICC_PROFILE\u0000') {
        throw extra();
      }
    } else if (marker === 0xee) {
      if (body.toString('latin1', 0, 5) !== 'Adobe') {
        throw extra();
      }
    } else if (marker >= 0xe3 && marker <= 0xef) {
      throw extra();
    } else if (!JPEG_TABLES.has(marker)) {
      throw malformed();
    }
    offset = end;
  }
  throw malformed();
}

/* -------------------------------------------------------------------------------------------- */
/* WebP                                                                                         */
/* -------------------------------------------------------------------------------------------- */

function vp8Dimensions(body: Buffer): [number, number] {
  if (body.length < 10 || (body[0] & 1) !== 0 || body.readUIntBE(3, 3) !== 0x9d012a) {
    throw malformed();
  }
  return [body.readUInt16LE(6) & 0x3fff, body.readUInt16LE(8) & 0x3fff];
}

function vp8lDimensions(body: Buffer): [number, number] {
  if (body.length < 5 || body[0] !== 0x2f) {
    throw malformed();
  }
  const bits = body.readUInt32LE(1);
  return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
}

function webpPicture(data: Buffer, lines: string[]): Omit<ScreenablePicture, 'format' | 'data'> {
  if (
    data.length < 20 ||
    data.toString('latin1', 0, 4) !== 'RIFF' ||
    data.toString('latin1', 8, 12) !== 'WEBP' ||
    data.readUInt32LE(4) + 8 !== data.length
  ) {
    throw malformed();
  }
  let offset = 12;
  let canvas: [number, number] | null = null;
  let image: [number, number] | null = null;
  let first = true;
  while (offset < data.length) {
    if (offset + 8 > data.length) {
      throw malformed();
    }
    const type = data.toString('latin1', offset, offset + 4);
    const length = data.readUInt32LE(offset + 4);
    const end = offset + 8 + length + (length % 2);
    if (end > data.length) {
      throw malformed();
    }
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === 'VP8X') {
      if (!first || length < 10) {
        throw malformed();
      }
      // Animation (0x02) and EXIF (0x08) carry what the image evaluation would not see.
      if (body[0] & 0x0a) {
        throw extra();
      }
      canvas = [1 + body.readUIntLE(4, 3), 1 + body.readUIntLE(7, 3)];
    } else if (type === 'VP8 ' || type === 'VP8L') {
      if (image) {
        throw malformed();
      }
      image = type === 'VP8 ' ? vp8Dimensions(body) : vp8lDimensions(body);
    } else if (type === 'XMP ' && canvas) {
      appendXmlPartText(decodeUtf8(body), lines, true);
    } else if (!(canvas && (type === 'ICCP' || (type === 'ALPH' && !image)))) {
      throw canvas || !first ? extra() : malformed();
    }
    first = false;
    offset = end;
  }
  if (!image || (canvas && (canvas[0] !== image[0] || canvas[1] !== image[1]))) {
    throw malformed();
  }
  assertDimensions(image[0], image[1]);
  return { width: image[0], height: image[1] };
}

/* -------------------------------------------------------------------------------------------- */
/* Collection and batching                                                                      */
/* -------------------------------------------------------------------------------------------- */

const SIGNATURES: Record<PictureFormat, (data: Buffer) => boolean> = {
  png: (data) => data.subarray(0, 8).equals(PNG_SIGNATURE),
  jpeg: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff,
  webp: (data) =>
    data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP',
};

/**
 * Validates one picture as the format its name declares and appends any text it carries to
 * `lines`. Throws `UnscreenableFileError`: `unreadable` when the bytes are not exactly a picture
 * of the declared format, `limit` beyond the image evaluation's bounds, `content` when the
 * picture carries something besides pixels and text.
 */
export async function screenablePicture(
  data: Buffer,
  format: PictureFormat,
  lines: string[],
): Promise<ScreenablePicture> {
  if (data.length === 0) {
    throw malformed();
  }
  if (!SIGNATURES[format](data)) {
    throw new UnscreenableFileError('unreadable', 'picture_type');
  }
  if (data.length > PICTURE_MAX_BYTES) {
    throw new UnscreenableFileError('limit', 'picture_limit');
  }
  const own: string[] = [];
  let dimensions: Omit<ScreenablePicture, 'format' | 'data'>;
  if (format === 'png') {
    dimensions = await pngPicture(data, own);
  } else if (format === 'jpeg') {
    dimensions = jpegPicture(data, own);
  } else {
    dimensions = webpPicture(data, own);
  }
  lines.push(...own);
  return { format, data, ...dimensions };
}

/** The pictures of one File, within the per-File bounds. */
export class PictureCollector {
  readonly pictures: ScreenablePicture[] = [];
  private bytes = 0;

  /** `formats`: the picture formats this File may hold (Office packages: PNG and JPEG). */
  constructor(private readonly formats: readonly PictureFormat[]) {}

  /** The format a part or File name declares, when it is one this collector accepts. */
  formatOf(name: string): PictureFormat | null {
    return pictureFormatOf(name, this.formats);
  }

  /** Validates and keeps one picture; its text, if any, is appended to `lines`. */
  async add(data: Buffer, format: PictureFormat, lines: string[]): Promise<void> {
    if (this.pictures.length >= PICTURE_MAX_COUNT) {
      throw new UnscreenableFileError('limit', 'picture_count');
    }
    if (this.bytes + data.length > PICTURE_MAX_TOTAL_BYTES) {
      throw new UnscreenableFileError('limit', 'picture_total');
    }
    this.pictures.push(await screenablePicture(data, format, lines));
    this.bytes += data.length;
  }
}

/**
 * The pictures as image evaluations: each batch within the request-wide image bounds the
 * guardrail service enforces (`MAX_GUARDRAIL_IMAGES` images, `MAX_GUARDRAIL_TOTAL_IMAGE_BYTES`
 * bytes). Every picture is in exactly one batch.
 */
export function pictureBatches(pictures: readonly ScreenablePicture[]): GuardrailImage[][] {
  const batches: GuardrailImage[][] = [];
  let batch: GuardrailImage[] = [];
  let bytes = 0;
  for (const picture of pictures) {
    if (
      batch.length === MAX_GUARDRAIL_IMAGES ||
      bytes + picture.data.length > MAX_GUARDRAIL_TOTAL_IMAGE_BYTES
    ) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push({
      dataUrl: `data:${MIME[picture.format]};base64,${picture.data.toString('base64')}`,
      offset: 0,
    });
    bytes += picture.data.length;
  }
  if (batch.length > 0) {
    batches.push(batch);
  }
  return batches;
}
