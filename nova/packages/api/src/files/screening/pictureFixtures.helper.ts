import { crc32, deflateSync } from 'node:zlib';

/**
 * Synthetic pictures built from their specifications, for screening tests. Nothing here is a
 * real photo or chart; every byte is chosen by the test.
 */

/** One PNG chunk: length, type, data and its CRC. */
export function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

type PngOptions = {
  width?: number;
  height?: number;
  /** Chunks inserted after IHDR, before the image data. */
  chunks?: Buffer[];
  /** Bytes appended to the image data's zlib stream (inside IDAT). */
  imageDataSuffix?: Buffer;
  /** Bytes appended after IEND. */
  trailing?: Buffer;
  /** zlib level; 0 stores the rows, so the size follows the dimensions. */
  level?: number;
  /** A byte varied per row, so stored pictures differ. */
  seed?: number;
};

/** A valid 8-bit RGB PNG of `width` x `height` grey pixels, unless options make it otherwise. */
export function png({
  width = 4,
  height = 4,
  chunks = [],
  imageDataSuffix = Buffer.alloc(0),
  trailing = Buffer.alloc(0),
  level = 9,
  seed = 0,
}: PngOptions = {}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = 1 + width * 3;
  const raw = Buffer.alloc(row * height, 0x80);
  for (let y = 0; y < height; y++) {
    raw[y * row] = 0;
    raw[y * row + 1] = (seed + y) & 0xff;
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    ...chunks,
    pngChunk('IDAT', Buffer.concat([deflateSync(raw, { level }), imageDataSuffix])),
    pngChunk('IEND'),
    trailing,
  ]);
}

/** A 2x2 baseline JPEG (the guardrail service's own fixture), ending in its EOI marker. */
export const JPEG = Buffer.from(
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCVAKwOP//Z',
  'base64',
);

/** A JPEG segment: marker and its length-prefixed body. */
export function jpegSegment(marker: number, body: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** `JPEG` with `segments` inserted right after its start-of-image marker. */
export function jpegWith(...segments: Buffer[]): Buffer {
  return Buffer.concat([JPEG.subarray(0, 2), ...segments, JPEG.subarray(2)]);
}

/** A 2x2 lossy WebP (the guardrail service's own fixture). */
export const WEBP = Buffer.from(
  'UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+9pWX/uDj2Dj2Dj963/4s5GI7LwAA',
  'base64',
);

/** A RIFF chunk: fourcc, little-endian size and data, padded to an even length. */
export function riffChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

/** An extended WebP: a VP8X header with `flags`, `chunks`, then `WEBP`'s own image chunk. */
export function extendedWebp(flags: number, ...chunks: Buffer[]): Buffer {
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(1, 4, 3); // canvas width - 1
  vp8x.writeUIntLE(1, 7, 3); // canvas height - 1
  const body = Buffer.concat([riffChunk('VP8X', vp8x), ...chunks, WEBP.subarray(12)]);
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 'latin1');
  riff.writeUInt32LE(body.length + 4, 4);
  riff.write('WEBP', 8, 'latin1');
  return Buffer.concat([riff, body]);
}
