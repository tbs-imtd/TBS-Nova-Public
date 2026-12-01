import { z } from 'zod';

export const NOTIFICATION_IMAGE_LIMIT = 10 * 1024 * 1024;
export const NOTIFICATION_VIDEO_LIMIT = 100 * 1024 * 1024;
export const NOTIFICATION_FILE_LIMIT = 20;
export const NOTIFICATION_MEDIA_LIMIT = 10;
export const notificationFileSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(['image', 'video']),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'video/mp4']),
    bytes: z.number().int().positive().max(NOTIFICATION_VIDEO_LIMIT),
  })
  .strict();

export const notificationMediaVariantSchema = z
  .object({
    fileId: z.union([z.string().uuid(), z.literal('')]),
    description: z.string().max(2000),
    transcript: z.string().max(20000).default(''),
    captions: z.string().max(64000).default(''),
  })
  .strict();

export const notificationMediaSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(['image', 'video']),
    en: notificationMediaVariantSchema.optional(),
    fr: notificationMediaVariantSchema.optional(),
  })
  .strict();
export const notificationMediaListSchema = z
  .array(notificationMediaSchema)
  .max(NOTIFICATION_MEDIA_LIMIT);
export type NotificationMedia = z.infer<typeof notificationMediaSchema>;
export type NotificationMediaVariant = z.infer<typeof notificationMediaVariantSchema>;
export type NotificationMediaFile = z.infer<typeof notificationFileSchema>;

// A standalone line is deliberately distinct from executable HTML and Markdown URLs.
export const notificationMediaReference = (id: string): string => `[[nova-media:${id}]]`;
export const notificationMediaPattern = /^\[\[nova-media:([0-9a-f-]{36})\]\]$/i;

export function splitNotificationContent(body: string) {
  const blocks: Array<{ text: string } | { mediaId: string }> = [];
  let text: string[] = [];
  let fence = '';
  let references = 0;
  for (const line of body.split(/\r?\n/)) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (!fence) {
        fence = fenceMatch[1];
      } else if (fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) {
        fence = '';
      }
    }
    const match =
      fence || references > NOTIFICATION_MEDIA_LIMIT
        ? null
        : notificationMediaPattern.exec(line.trim());
    if (!match) {
      text.push(line);
      continue;
    }
    if (text.length) {
      blocks.push({ text: text.join('\n') });
      text = [];
    }
    references++;
    blocks.push({ mediaId: match[1] });
  }
  if (text.length) {
    blocks.push({ text: text.join('\n') });
  }
  return blocks;
}

export function hasValidNotificationCaptions(captions: string): boolean {
  if (captions.length > 64000) {
    return false;
  }
  for (let index = 0; index < captions.length; index++) {
    if (captions.startsWith('-->', index)) {
      index += 2;
      continue;
    }
    const character = captions[index];
    if (
      character === '<' ||
      character === '>' ||
      (character.charCodeAt(0) < 32 && !'\r\n\t'.includes(character))
    ) {
      return false;
    }
  }
  const blocks = captions
    .replace(/\r/g, '')
    .trim()
    .split(/\n{2,}/);
  if (blocks.shift() !== 'WEBVTT' || blocks.length === 0) {
    return false;
  }
  const timestamp = '(?:[0-9]{2,}:)?[0-5][0-9]:[0-5][0-9]\\.[0-9]{3}';
  const timing = new RegExp(`^(${timestamp}) --> (${timestamp})$`);
  const seconds = (value: string) =>
    value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  for (const block of blocks) {
    const lines = block.split('\n');
    if (!lines[0].includes('-->')) {
      lines.shift();
    }
    const match = timing.exec(lines.shift() ?? '');
    if (!match || seconds(match[2]) <= seconds(match[1]) || !lines.join('').trim()) {
      return false;
    }
  }
  return true;
}

/** Incomplete language metadata is allowed in drafts; unbounded/foreign insertions are not. */
export function isNotificationMediaDraftValid(notification: {
  bodyEn: string;
  bodyFr: string;
  media?: NotificationMedia[];
}): boolean {
  const parsed = notificationMediaListSchema.safeParse(notification.media ?? []);
  if (!parsed.success) {
    return false;
  }
  const ids = new Set(parsed.data.map((item) => item.id));
  if (ids.size !== parsed.data.length) {
    return false;
  }
  for (const body of [notification.bodyEn, notification.bodyFr]) {
    let count = 0;
    for (const block of splitNotificationContent(body)) {
      if ('mediaId' in block && (!ids.has(block.mediaId) || ++count > NOTIFICATION_MEDIA_LIMIT)) {
        return false;
      }
    }
  }
  return true;
}

/** Both direct API publishing and edits to published notes use this validator. */
export function isNotificationMediaPublishable(notification: {
  bodyEn: string;
  bodyFr: string;
  media?: NotificationMedia[];
  mediaFiles?: NotificationMediaFile[];
}): boolean {
  const parsed = notificationMediaListSchema.safeParse(notification.media ?? []);
  if (!parsed.success) {
    return false;
  }
  const files = new Map((notification.mediaFiles ?? []).map((file) => [file.id, file]));
  const items = new Map(parsed.data.map((item) => [item.id, item]));
  if (items.size !== parsed.data.length) {
    return false;
  }
  const references = { en: new Set<string>(), fr: new Set<string>() };
  for (const lang of ['en', 'fr'] as const) {
    const body = lang === 'en' ? notification.bodyEn : notification.bodyFr;
    let count = 0;
    for (const block of splitNotificationContent(body)) {
      if ('mediaId' in block) {
        if (!items.has(block.mediaId) || ++count > NOTIFICATION_MEDIA_LIMIT) {
          return false;
        }
        references[lang].add(block.mediaId);
      }
    }
  }
  for (const item of parsed.data) {
    for (const lang of ['en', 'fr'] as const) {
      const variant = item[lang];
      const file = variant ? files.get(variant.fileId) : undefined;
      if (
        !variant?.description.trim() ||
        !file ||
        file.kind !== item.kind ||
        !references[lang].has(item.id)
      ) {
        return false;
      }
      if (
        item.kind === 'video' &&
        (!variant.transcript.trim() || !hasValidNotificationCaptions(variant.captions))
      ) {
        return false;
      }
    }
  }
  return true;
}

export const notificationCapabilitiesSchema = z
  .object({
    version: z.literal(1),
    media: z.literal(true),
    automatic: z.literal(true),
  })
  .strict();
