import type { TNotification } from 'librechat-data-provider';

const MARKDOWN_LINK_PATTERN = /\[([^\]]+)\]\(([^)]+)\)/g;
const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)]+)\)/g;

export const isFrenchNotificationLocale = (lang?: string) =>
  (lang ?? '').toLowerCase().startsWith('fr');

export const getLocalizedNotificationTitle = (notification: TNotification, lang?: string) => {
  const isFrench = isFrenchNotificationLocale(lang);
  const primary = isFrench ? notification.titleFr : notification.titleEn;
  const fallback = isFrench ? notification.titleEn : notification.titleFr;
  return primary.trim() || fallback.trim();
};

export const getLocalizedNotificationBody = (notification: TNotification, lang?: string) => {
  const isFrench = isFrenchNotificationLocale(lang);
  const primary = isFrench ? notification.bodyFr : notification.bodyEn;
  const fallback = isFrench ? notification.bodyEn : notification.bodyFr;
  return primary.trim() || fallback.trim();
};

export const getNotificationType = (notification: TNotification) => notification.type ?? 'general';

export const isReleaseNoteNotification = (notification: TNotification) =>
  getNotificationType(notification) === 'release_note';

export const getNotificationVersion = (notification: TNotification) =>
  typeof notification.version === 'string' ? notification.version.trim() : '';

export const getNotificationTypeLabelKey = (notification: TNotification) =>
  isReleaseNoteNotification(notification)
    ? 'com_ui_notification_type_release_note'
    : 'com_ui_notification_type_general';

export const getNotificationTypeBadgeClassName = (notification: TNotification) =>
  isReleaseNoteNotification(notification)
    ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100'
    : 'bg-amber-100 text-amber-900 dark:bg-amber-900/35 dark:text-amber-100';

export const stripMarkdown = (value: string) =>
  value
    .replace(MARKDOWN_IMAGE_PATTERN, ' ')
    .replace(MARKDOWN_LINK_PATTERN, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~#-]/g, ' ')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const getNotificationExcerpt = (
  notification: TNotification,
  lang?: string,
  maxLength = 140,
) => {
  const body = stripMarkdown(getLocalizedNotificationBody(notification, lang));
  if (body.length <= maxLength) {
    return body;
  }
  return `${body.slice(0, maxLength).trimEnd()}...`;
};

export const getNotificationDisplayDate = (notification: TNotification) =>
  notification.scheduledFor ?? notification.publishedAt ?? notification.updatedAt;

export const formatNotificationDate = (value?: string | null) => {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
};

export const toDateTimeLocalValue = (value?: string | null) => {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return offsetDate.toISOString().slice(0, 16);
};

export const fromDateTimeLocalValue = (value: string) => {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
};
