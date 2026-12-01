import type { NotificationMedia, NotificationMediaFile } from './notificationMedia';

import {
  isNotificationMediaPublishable,
  notificationMediaReference,
  notificationMediaListSchema,
  hasValidNotificationCaptions,
} from './notificationMedia';

const id = 'f324acdb-96f5-4abc-8c98-e20e8a48be21';
const fileId = '0a0d6218-5cf6-4d93-b048-ae2ca4318502';
const variant = { fileId, description: 'A blue square', transcript: '', captions: '' };
const media: NotificationMedia = {
  id,
  kind: 'image',
  en: variant,
  fr: { ...variant, description: 'Un carré bleu' },
};
const file: NotificationMediaFile = {
  id: fileId,
  kind: 'image',
  mimeType: 'image/png',
  bytes: 100,
};
const note = () => ({
  bodyEn: notificationMediaReference(id),
  bodyFr: notificationMediaReference(id),
  media: [media],
  mediaFiles: [file],
});

describe('notification media publishing contract', () => {
  it('preserves text-only notes and allows shared bytes with bilingual descriptions', () => {
    expect(isNotificationMediaPublishable({ bodyEn: 'Hello', bodyFr: 'Bonjour' })).toBe(true);
    expect(isNotificationMediaPublishable(note())).toBe(true);
  });

  it('permits incomplete bounded drafts but refuses to publish missing language content', () => {
    expect(notificationMediaListSchema.safeParse([{ id, kind: 'image' }]).success).toBe(true);
    expect(
      isNotificationMediaPublishable({ ...note(), media: [{ ...media, fr: undefined }] }),
    ).toBe(false);
    expect(isNotificationMediaPublishable({ ...note(), bodyFr: 'No media reference' })).toBe(false);
  });

  it('rejects foreign/missing file references, duplicate logical IDs and malformed insertions', () => {
    expect(isNotificationMediaPublishable({ ...note(), mediaFiles: [] })).toBe(false);
    expect(isNotificationMediaPublishable({ ...note(), media: [media, media] })).toBe(false);
    expect(isNotificationMediaPublishable({ ...note(), bodyEn: '[[nova-media:not-an-id]]' })).toBe(
      false,
    );
    expect(notificationMediaListSchema.safeParse([{ ...media, arbitrary: true }]).success).toBe(
      false,
    );
  });

  it('requires localized video transcripts and safe WebVTT captions', () => {
    const captions = 'WEBVTT\n\n00:00.000 --> 00:01.000\nBlue square\n';
    const video: NotificationMedia = {
      ...media,
      kind: 'video',
      en: { ...variant, transcript: 'Blue square', captions },
      fr: { ...variant, transcript: 'Carré bleu', captions },
    };
    const files: NotificationMediaFile[] = [{ ...file, kind: 'video', mimeType: 'video/mp4' }];
    expect(isNotificationMediaPublishable({ ...note(), media: [video], mediaFiles: files })).toBe(
      true,
    );
    expect(
      isNotificationMediaPublishable({
        ...note(),
        media: [{ ...video, en: variant }],
        mediaFiles: files,
      }),
    ).toBe(false);
    expect(hasValidNotificationCaptions(captions + '<script>alert(1)</script>')).toBe(false);
    expect(hasValidNotificationCaptions(captions + '<SCRIPT>alert(1)</SCRIPT>')).toBe(false);
    expect(hasValidNotificationCaptions(captions + '<!--comment--!>')).toBe(false);
    expect(hasValidNotificationCaptions(captions + '--!>')).toBe(false);
  });
});
