import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { GuardrailError } from './errors';

/**
 * Inline user images admitted with provider input. These bounds match the guardrail service's
 * (`services/guardrails/nova_guardrails/images.py`), which validates every image again; change
 * both together. They count every image in the request, including history replayed with it.
 * A generated File's pictures are sent in evaluations within the same bounds
 * (`pictureBatches` in `files/screening/pictures.ts`).
 */
export const MAX_GUARDRAIL_IMAGES = 16;
export const MAX_GUARDRAIL_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_GUARDRAIL_TOTAL_IMAGE_BYTES = 24 * 1024 * 1024;
/** Request bytes admitted beyond the text bound: every image at its encoded maximum. */
export const GUARDRAIL_IMAGE_REQUEST_BYTES =
  4 * Math.ceil(MAX_GUARDRAIL_TOTAL_IMAGE_BYTES / 3) + MAX_GUARDRAIL_IMAGES * 256;
const MAX_DATA_URL_LENGTH = 4 * Math.ceil(MAX_GUARDRAIL_IMAGE_BYTES / 3) + 32;

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const SIGNATURES: Record<string, (data: Buffer) => boolean> = {
  png: (data) => data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
  jpeg: (data) => data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
  webp: (data) =>
    data.subarray(0, 4).toString('latin1') === 'RIFF' &&
    data.subarray(8, 12).toString('latin1') === 'WEBP',
};

/** An inline image and the code-point offset in the inspected text where it appears. */
export type GuardrailImage = { dataUrl: string; offset: number };

function rejected(reason: string): GuardrailError {
  const failure = new GuardrailError('guardrail_unavailable', {
    errorId: randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    stage: 'input',
  });
  // A fixed reason only: never the URL, its type or any image bytes.
  logger.warn(
    `guardrails.payload.rejected reason=${reason} error_reference=${failure.guardrail.errorId}`,
  );
  return failure;
}

type JsonObject = { [key: string]: unknown };

function isObject(value: unknown): value is JsonObject {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnly(value: JsonObject, keys: readonly string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

const DETAILS = new Set(['auto', 'low', 'high']);

/**
 * The data URL of a provider user-message content part that is an image, or undefined when the
 * part is not an image part. Chat Completions sends `{type: 'image_url', image_url: {url}}` in
 * `messages`; Responses sends `{type: 'input_image', image_url}` in `input`. A part of either
 * type in any other shape, a remote URL, a file reference or an unsupported or malformed image
 * throws: it is never inspected as text, skipped or forwarded.
 */
export function providerImage(part: unknown, key: string): string | undefined {
  if (!isObject(part) || (part.type !== 'image_url' && part.type !== 'input_image')) {
    return undefined;
  }
  let url: unknown;
  let detail: unknown;
  if (key === 'messages' && part.type === 'image_url' && hasOnly(part, ['type', 'image_url'])) {
    const image = part.image_url;
    if (isObject(image) && hasOnly(image, ['url', 'detail'])) {
      ({ url, detail } = image);
    }
  } else if (
    key === 'input' &&
    part.type === 'input_image' &&
    hasOnly(part, ['type', 'image_url', 'detail'])
  ) {
    ({ image_url: url, detail } = part);
  }
  if (typeof url !== 'string' || (detail !== undefined && !DETAILS.has(String(detail)))) {
    throw rejected('unsupported_image');
  }
  return validImage(url);
}

/** An exact, bounded, canonical base64 PNG, JPEG or WebP data URL; nothing remote. */
function validImage(url: string): string {
  if (url.length > MAX_DATA_URL_LENGTH) {
    throw rejected('image_limit');
  }
  const match = DATA_URL.exec(url);
  if (!match) {
    throw rejected('unsupported_image');
  }
  const data = Buffer.from(match[2], 'base64');
  if (
    data.length === 0 ||
    data.length > MAX_GUARDRAIL_IMAGE_BYTES ||
    data.toString('base64') !== match[2] ||
    !SIGNATURES[match[1]](data)
  ) {
    throw rejected(data.length > MAX_GUARDRAIL_IMAGE_BYTES ? 'image_limit' : 'invalid_image');
  }
  return url;
}

/** The request-wide count and decoded-size bounds; the service enforces them again. */
export function assertGuardrailImageBounds(images: readonly GuardrailImage[]): void {
  let total = 0;
  for (const image of images) {
    total += Buffer.byteLength(image.dataUrl.slice(image.dataUrl.indexOf(',') + 1), 'base64');
  }
  if (images.length > MAX_GUARDRAIL_IMAGES || total > MAX_GUARDRAIL_TOTAL_IMAGE_BYTES) {
    throw rejected('image_limit');
  }
}
