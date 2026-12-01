import sharp from 'sharp';
import { open } from 'node:fs/promises';
import {
  NOTIFICATION_IMAGE_LIMIT,
  NOTIFICATION_VIDEO_LIMIT,
  notificationFileSchema,
} from 'librechat-data-provider';

import type { NotificationMediaFile } from 'librechat-data-provider';

import { getAzureContainerClient } from '~/cdn/azure';

export class NotificationMediaError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(code);
  }
}

const invalid = () => new NotificationMediaError(400, 'INVALID_MEDIA');
const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function readDescriptor(data: Buffer, offset: number, end: number) {
  if (offset + 2 > end) {
    return null;
  }
  const tag = data[offset++];
  let length = 0;
  for (let index = 0; index < 4 && offset < end; index++) {
    const byte = data[offset++];
    length = length * 128 + (byte & 127);
    if (!(byte & 128)) {
      return offset + length <= end ? { tag, start: offset, end: offset + length } : null;
    }
  }
  return null;
}

function supportedAac(data: Buffer, start: number, end: number): boolean {
  const es = readDescriptor(data, start, end);
  if (!es || es.tag !== 3 || es.start + 3 > es.end) {
    return false;
  }
  const flags = data[es.start + 2];
  let offset = es.start + 3;
  if (flags & 128) {
    offset += 2;
  }
  if (flags & 64) {
    if (offset >= es.end) {
      return false;
    }
    offset += data[offset] + 1;
  }
  if (flags & 32) {
    offset += 2;
  }
  const decoder = readDescriptor(data, offset, es.end);
  if (
    !decoder ||
    decoder.tag !== 4 ||
    decoder.start + 13 > decoder.end ||
    data[decoder.start] !== 0x40 ||
    data[decoder.start + 1] >> 2 !== 5
  ) {
    return false;
  }
  const config = readDescriptor(data, decoder.start + 13, decoder.end);
  if (!config || config.tag !== 5 || config.start + 2 > config.end) {
    return false;
  }
  const objectType = data[config.start] >> 3;
  const sampleRate = ((data[config.start] & 7) << 1) | (data[config.start + 1] >> 7);
  const channels = (data[config.start + 1] >> 3) & 15;
  return objectType === 2 && sampleRate < 13 && channels >= 1 && channels <= 7;
}

function supportedAvc(data: Buffer, start: number, end: number): boolean {
  if (start + 7 > end || data[start] !== 1 || ![66, 77, 100].includes(data[start + 1])) {
    return false;
  }
  let offset = start + 6;
  const sequenceCount = data[start + 5] & 31;
  if (!sequenceCount) {
    return false;
  }
  for (let group = 0; group < 2; group++) {
    if (offset >= end) {
      return false;
    }
    const count = group === 0 ? sequenceCount : data[offset++];
    if (!count) {
      return false;
    }
    for (let index = 0; index < count; index++) {
      if (offset + 2 > end) {
        return false;
      }
      const length = data.readUInt16BE(offset);
      offset += 2;
      if (!length || offset + length > end) {
        return false;
      }
      offset += length;
    }
  }
  return true;
}

function supportedSampleEntry(data: Buffer, start: number, end: number, video: boolean): boolean {
  let offset = start + (video ? 86 : 36);
  if (offset > end) {
    return false;
  }
  if (video) {
    const width = data.readUInt16BE(start + 32);
    const height = data.readUInt16BE(start + 34);
    if (!width || !height || width * height > 40_000_000) {
      return false;
    }
  }
  while (offset + 8 <= end) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('ascii', offset + 4, offset + 8);
    if (length < 8 || offset + length > end) {
      return false;
    }
    if (video && type === 'avcC') {
      return supportedAvc(data, offset + 8, offset + length);
    }
    if (!video && type === 'esds' && length > 12) {
      return supportedAac(data, offset + 12, offset + length);
    }
    offset += length;
  }
  return false;
}

/** Walk bounded ISO-BMFF metadata, never scan compressed mdat bytes for codec names. */
export function validateMp4Metadata(data: Buffer): boolean {
  let videoTracks = 0;
  function walk(start: number, end: number, depth: number): boolean {
    if (depth > 8) {
      return false;
    }
    for (let offset = start; offset < end; ) {
      if (offset + 8 > end) {
        return false;
      }
      const size = data.readUInt32BE(offset);
      const type = data.toString('ascii', offset + 4, offset + 8);
      if (size < 8 || offset + size > end) {
        return false;
      }
      if (containers.has(type) && !walk(offset + 8, offset + size, depth + 1)) {
        return false;
      }
      if (type === 'stsd') {
        if (size < 16 || data.readUInt32BE(offset + 12) !== 1) {
          return false;
        }
        const entry = offset + 16;
        if (entry + 8 > offset + size || data.readUInt32BE(entry) !== size - 16) {
          return false;
        }
        const codec = data.toString('ascii', entry + 4, entry + 8);
        if (codec === 'avc1' || codec === 'avc3') {
          if (!supportedSampleEntry(data, entry, offset + size, true)) {
            return false;
          }
          videoTracks++;
        } else if (codec !== 'mp4a' || !supportedSampleEntry(data, entry, offset + size, false)) {
          return false;
        }
      }
      offset += size;
    }
    return true;
  }
  return walk(0, data.length, 0) && videoTracks > 0;
}

/** Callers supply a server-created multipart temporary path, never an original upload name. */
export async function validateNotificationUpload(
  path: string,
  declaredType: string,
): Promise<Pick<NotificationMediaFile, 'kind' | 'mimeType' | 'bytes'>> {
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    if (!size || size > NOTIFICATION_VIDEO_LIMIT) {
      throw new NotificationMediaError(413, 'MEDIA_TOO_LARGE');
    }
    if (declaredType !== 'video/mp4') {
      if (size > NOTIFICATION_IMAGE_LIMIT) {
        throw new NotificationMediaError(413, 'MEDIA_TOO_LARGE');
      }
      const metadata = await sharp(path, { limitInputPixels: 40_000_000 }).metadata();
      const types = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' } as const;
      const type =
        metadata.format && metadata.format in types
          ? types[metadata.format as keyof typeof types]
          : undefined;
      if (!type || type !== declaredType || (metadata.pages ?? 1) !== 1) {
        throw invalid();
      }
      // Force decoding within the pixel bound, rather than trusting an image header alone.
      await sharp(path, { limitInputPixels: 40_000_000 }).stats();
      return { kind: 'image', mimeType: type, bytes: size };
    }
    let hasFileType = false;
    let hasMediaData = false;
    let hasVideo = false;
    for (let offset = 0; offset < size; ) {
      const header = Buffer.alloc(16);
      const read = await file.read(header, 0, Math.min(16, size - offset), offset);
      if (read.bytesRead < 8) {
        throw invalid();
      }
      let length = header.readUInt32BE(0);
      let headerSize = 8;
      const type = header.toString('ascii', 4, 8);
      if (length === 1) {
        if (read.bytesRead < 16 || header.readBigUInt64BE(8) > BigInt(size)) {
          throw invalid();
        }
        length = Number(header.readBigUInt64BE(8));
        headerSize = 16;
      } else if (length === 0) {
        length = size - offset;
      }
      if (length < headerSize || offset + length > size) {
        throw invalid();
      }
      if (offset === 0 && (type !== 'ftyp' || length < 16)) {
        throw invalid();
      }
      hasFileType ||= type === 'ftyp';
      hasMediaData ||= type === 'mdat' && length > headerSize;
      if (type === 'moov') {
        if (length > 4 * 1024 * 1024 || hasVideo) {
          throw invalid();
        }
        const metadata = Buffer.alloc(length - headerSize);
        const result = await file.read(metadata, 0, metadata.length, offset + headerSize);
        if (result.bytesRead !== metadata.length || !validateMp4Metadata(metadata)) {
          throw invalid();
        }
        hasVideo = true;
      }
      offset += length;
    }
    if (!hasFileType || !hasMediaData || !hasVideo) {
      throw invalid();
    }
    return { kind: 'video', mimeType: 'video/mp4', bytes: size };
  } catch (error) {
    if (error instanceof NotificationMediaError) {
      throw error;
    }
    throw invalid();
  } finally {
    await file.close();
  }
}

export function parseNotificationRange(range: string | undefined, size: number) {
  if (!range) {
    return { offset: 0, count: size, partial: false };
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) {
    throw new NotificationMediaError(416, 'INVALID_RANGE');
  }
  if (match.slice(1).some((value) => value && !Number.isSafeInteger(Number(value)))) {
    throw new NotificationMediaError(416, 'INVALID_RANGE');
  }
  const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  let end = size - 1;
  if (match[1] && match[2]) {
    end = Math.min(Number(match[2]), size - 1);
  }
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(end) ||
    offset >= size ||
    end < offset
  ) {
    throw new NotificationMediaError(416, 'INVALID_RANGE');
  }
  return { offset, count: end - offset + 1, partial: true };
}

export async function notificationMediaContainer() {
  // Dedicated private container: never inherit public access on an existing image container.
  const container = await getAzureContainerClient('notification-media');
  if (!container) {
    throw new NotificationMediaError(503, 'MEDIA_UNAVAILABLE');
  }
  await container.createIfNotExists({ abortSignal: AbortSignal.timeout(10000) });
  // Properties expose public access without the ACL-reading permission reserved for data owners.
  const properties = await container.getProperties({ abortSignal: AbortSignal.timeout(10000) });
  if (properties.blobPublicAccess) {
    throw new NotificationMediaError(503, 'MEDIA_UNAVAILABLE');
  }
  return container;
}

/** Retry durable deletion markers on later admin saves; a storage outage never loses the marker. */
export async function cleanupNotificationMediaGarbage(
  notificationId: string,
  fileIds: string[],
  finish: (deletedIds: string[]) => Promise<void>,
): Promise<void> {
  if (!/^[a-f0-9]{24}$/i.test(notificationId) || !fileIds.length) {
    return;
  }
  try {
    const container = await notificationMediaContainer();
    const deleted: string[] = [];
    await Promise.allSettled(
      fileIds.slice(0, 20).map(async (fileId) => {
        if (!notificationFileSchema.shape.id.safeParse(fileId).success) {
          return;
        }
        await container.getBlockBlobClient(`${notificationId}/${fileId}`).deleteIfExists({
          abortSignal: AbortSignal.timeout(10000),
        });
        deleted.push(fileId);
      }),
    );
    if (deleted.length) {
      await finish(deleted);
    }
  } catch {
    /* Keep durable markers for the next authorized admin mutation. */
  }
}
