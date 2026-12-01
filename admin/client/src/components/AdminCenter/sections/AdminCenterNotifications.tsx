import { useMemo, useRef, useState } from 'react';
import {
  notificationMediaReference,
  isNotificationMediaPublishable,
} from 'librechat-data-provider';
import type { NotificationMedia } from 'librechat-data-provider';
import NotificationMediaEditor from './NotificationMediaEditor';
import type { ReactNode } from 'react';
import { Button, Input, Label, Spinner, Textarea, useToastContext } from '@librechat/client';
import type {
  TNotification,
  TNotificationStatus,
  TNotificationType,
} from 'librechat-data-provider';
import {
  useDeleteNotificationMediaMutation,
  useNotificationCapabilitiesQuery,
  useAdminArchiveNotificationMutation,
  useAdminCreateNotificationMutation,
  useAdminPublishNotificationMutation,
  useAdminUpdateNotificationMutation,
  useGetAdminNotificationsQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';
import {
  formatNotificationDate,
  fromDateTimeLocalValue,
  getNotificationTypeBadgeClassName,
  getNotificationTypeLabelKey,
  getNotificationVersion,
  toDateTimeLocalValue,
} from '~/components/Notifications/notificationUtils';
import { cn } from '~/utils';

type NotificationDraft = {
  autoShow: boolean;
  media: NotificationMedia[];
  type: TNotificationType;
  version: string;
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  scheduledFor: string;
  expiresAt: string;
};

const EMPTY_DRAFT: NotificationDraft = {
  autoShow: false,
  media: [],
  type: 'general',
  version: '',
  titleEn: '',
  titleFr: '',
  bodyEn: '',
  bodyFr: '',
  scheduledFor: '',
  expiresAt: '',
};

const STATUS_FILTERS: Array<'all' | TNotificationStatus> = [
  'all',
  'draft',
  'published',
  'archived',
];
const TYPE_FILTERS: Array<'all' | TNotificationType> = ['all', 'general', 'release_note'];

const statusBadgeClasses: Record<TNotificationStatus, string> = {
  draft: 'bg-surface-secondary text-text-secondary',
  published: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  archived: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
};

const getStatusFilterLabel = (
  localize: ReturnType<typeof useLocalize>,
  status: 'all' | TNotificationStatus,
) => {
  if (status === 'all') {
    return localize('com_ui_admin_notifications_status_all');
  }

  return localize(`com_ui_notification_status_${status}` as const);
};

const getTypeFilterLabel = (
  localize: ReturnType<typeof useLocalize>,
  type: 'all' | TNotificationType,
) => {
  if (type === 'all') {
    return localize('com_ui_admin_notifications_type_all');
  }

  return localize(
    type === 'release_note'
      ? 'com_ui_notification_type_release_note'
      : 'com_ui_notification_type_general',
  );
};

const toDraft = (notification: TNotification): NotificationDraft => ({
  autoShow: notification.autoShow === true,
  media: notification.media ?? [],
  type: notification.type ?? 'general',
  version: notification.version ?? '',
  titleEn: notification.titleEn ?? '',
  titleFr: notification.titleFr ?? '',
  bodyEn: notification.bodyEn ?? '',
  bodyFr: notification.bodyFr ?? '',
  scheduledFor: toDateTimeLocalValue(notification.scheduledFor),
  expiresAt: toDateTimeLocalValue(notification.expiresAt),
});

export default function AdminCenterNotifications() {
  const pendingRemoval = useRef(new Set<string>());
  const removeMedia = useDeleteNotificationMediaMutation();
  const bodyEnRef = useRef<HTMLTextAreaElement>(null);
  const bodyFrRef = useRef<HTMLTextAreaElement>(null);
  const mediaCapabilities = useNotificationCapabilitiesQuery();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [statusFilter, setStatusFilter] = useState<'all' | TNotificationStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | TNotificationType>('all');
  const [search, setSearch] = useState('');
  const [selectedNotification, setSelectedNotification] = useState<TNotification | null>(null);
  const [draft, setDraft] = useState<NotificationDraft>(EMPTY_DRAFT);

  const listQuery = useGetAdminNotificationsQuery({
    status: statusFilter === 'all' ? undefined : statusFilter,
    type: typeFilter === 'all' ? undefined : typeFilter,
    search: search.trim() || undefined,
    limit: 50,
  });
  const createMutation = useAdminCreateNotificationMutation();
  const updateMutation = useAdminUpdateNotificationMutation();
  const publishMutation = useAdminPublishNotificationMutation();
  const archiveMutation = useAdminArchiveNotificationMutation();

  const notifications = listQuery.data?.notifications ?? [];
  const isSaving = createMutation.isLoading || updateMutation.isLoading;
  const isPublishing = publishMutation.isLoading;
  const isArchiving = archiveMutation.isLoading;
  let listContent: ReactNode;

  if (listQuery.isLoading) {
    listContent = (
      <div className="flex items-center justify-center py-12">
        <Spinner className="text-text-primary" />
      </div>
    );
  } else if (notifications.length === 0) {
    listContent = (
      <div className="bg-surface-secondary/40 rounded-xl border border-dashed border-border-light px-4 py-10 text-center text-sm text-text-secondary">
        {localize('com_ui_admin_notifications_empty')}
      </div>
    );
  } else {
    listContent = (
      <div className="flex max-h-[680px] flex-col gap-3 overflow-y-auto pr-1">
        {notifications.map((notification) => (
          <button
            key={notification.id}
            type="button"
            onClick={() => selectNotification(notification)}
            className={cn(
              'rounded-xl border border-border-light bg-surface-primary px-4 py-4 text-left transition hover:border-border-medium hover:bg-surface-hover',
              selectedNotification?.id === notification.id &&
                'border-gc-navy ring-1 ring-gc-navy dark:border-gc-navy-light dark:ring-gc-navy-light',
            )}
          >
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-text-primary">
                    {notification.titleEn || localize('com_ui_admin_notifications_untitled')}
                  </p>
                  <p className="truncate text-xs text-text-secondary">
                    {notification.titleFr || localize('com_ui_admin_notifications_untitled')}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-full px-2 py-1 text-[11px] font-medium',
                        getNotificationTypeBadgeClassName(notification),
                      )}
                    >
                      {localize(getNotificationTypeLabelKey(notification))}
                    </span>
                    {getNotificationVersion(notification) ? (
                      <span className="text-xs font-medium text-text-secondary">
                        {getNotificationVersion(notification)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-1 text-[11px] font-medium capitalize',
                    statusBadgeClasses[notification.status],
                  )}
                >
                  {localize(`com_ui_notification_status_${notification.status}` as const)}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-text-secondary">
                <span>
                  {localize('com_ui_admin_notifications_published_at')}:{' '}
                  {notification.publishedAt
                    ? formatNotificationDate(notification.publishedAt)
                    : localize('com_ui_admin_notifications_not_published')}
                </span>
                {notification.scheduledFor ? (
                  <span>
                    {localize('com_ui_admin_notifications_scheduled_for')}:{' '}
                    {formatNotificationDate(notification.scheduledFor)}
                  </span>
                ) : null}
                <span>
                  {localize('com_ui_admin_notifications_expires_at')}:{' '}
                  {notification.expiresAt
                    ? formatNotificationDate(notification.expiresAt)
                    : localize('com_ui_admin_notifications_no_expiry')}
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  }

  const formTitle = useMemo(
    () =>
      selectedNotification
        ? localize('com_ui_admin_notifications_edit_title')
        : localize('com_ui_admin_notifications_create_title'),
    [localize, selectedNotification],
  );

  const updateDraft = (key: keyof NotificationDraft, value: string) => {
    setDraft((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const updateType = (value: TNotificationType) => {
    setDraft((current) => ({
      ...current,
      type: value,
      version: value === 'release_note' ? current.version : '',
    }));
  };

  const selectNotification = (notification: TNotification) => {
    pendingRemoval.current.clear();
    setSelectedNotification(notification);
    setDraft(toDraft(notification));
  };

  const resetForm = () => {
    pendingRemoval.current.clear();
    setSelectedNotification(null);
    setDraft(EMPTY_DRAFT);
  };

  const getPayload = () => ({
    autoShow: draft.type === 'release_note' && draft.autoShow,
    media: draft.type === 'release_note' ? draft.media : [],
    type: draft.type,
    version: draft.type === 'release_note' ? draft.version.trim() || null : null,
    titleEn: draft.titleEn,
    titleFr: draft.titleFr,
    bodyEn: draft.bodyEn,
    bodyFr: draft.bodyFr,
    scheduledFor: fromDateTimeLocalValue(draft.scheduledFor),
    expiresAt: fromDateTimeLocalValue(draft.expiresAt),
  });

  const saveDraft = async () => {
    try {
      const payload = getPayload();
      const saved = selectedNotification
        ? await updateMutation.mutateAsync({
            id: selectedNotification.id,
            ...payload,
          })
        : await createMutation.mutateAsync(payload);

      if (!saved.publishedAt) {
        for (const fileId of pendingRemoval.current) {
          try {
            await removeMedia.mutateAsync({ notificationId: saved.id, fileId });
            pendingRemoval.current.delete(fileId);
          } catch {
            /* A concurrent reference keeps the private file; a later save can retry. */
          }
        }
      }
      setSelectedNotification(saved);
      setDraft(toDraft(saved));
      showToast({
        message: localize('com_ui_admin_notifications_saved'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_notifications_save_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const publishNow = async () => {
    if (
      !isNotificationMediaPublishable({
        ...draft,
        mediaFiles: selectedNotification?.mediaFiles ?? [],
      })
    ) {
      showToast({
        message: localize('com_ui_notification_media_publish_required'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }
    if (draft.type === 'release_note' && draft.version.trim().length === 0) {
      showToast({
        message: localize('com_ui_admin_notifications_version_required'),
        severity: NotificationSeverity.ERROR,
      });
      return;
    }

    try {
      const payload = getPayload();
      const current = selectedNotification
        ? await updateMutation.mutateAsync({
            id: selectedNotification.id,
            ...payload,
          })
        : await createMutation.mutateAsync(payload);

      const published = await publishMutation.mutateAsync(current.id);
      setSelectedNotification(published.notification);
      setDraft(toDraft(published.notification));
      showToast({
        message: localize('com_ui_admin_notifications_published_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_notifications_publish_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  const archiveSelected = async () => {
    if (!selectedNotification) {
      return;
    }

    if (!window.confirm(localize('com_ui_admin_notifications_archive_confirm'))) {
      return;
    }

    try {
      await archiveMutation.mutateAsync(selectedNotification.id);
      resetForm();
      showToast({
        message: localize('com_ui_admin_notifications_archived_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (_error) {
      showToast({
        message: localize('com_ui_admin_notifications_archive_error'),
        severity: NotificationSeverity.ERROR,
      });
    }
  };

  return (
    <div className="flex flex-col gap-5 text-sm text-text-primary">
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          {localize('com_ui_admin_notifications')}
        </h2>
        <p className="text-sm text-text-secondary">
          {localize('com_ui_admin_notifications_description')}
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr),minmax(340px,0.85fr)]">
        <div className="rounded-xl border border-border-light bg-surface-primary-alt p-4">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-text-primary">{formTitle}</h3>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_notifications_markdown_supported')}
              </p>
            </div>
            {selectedNotification ? (
              <span
                className={cn(
                  'rounded-full px-2 py-1 text-xs font-medium capitalize',
                  statusBadgeClasses[selectedNotification.status],
                )}
              >
                {localize(`com_ui_notification_status_${selectedNotification.status}` as const)}
              </span>
            ) : null}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-type">
                {localize('com_ui_admin_notifications_type')}
              </Label>
              <select
                id="notification-type"
                value={draft.type}
                onChange={(event) => updateType(event.target.value as TNotificationType)}
                className="flex h-10 w-full rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              >
                {TYPE_FILTERS.filter((type) => type !== 'all').map((type) => (
                  <option key={type} value={type}>
                    {getTypeFilterLabel(localize, type)}
                  </option>
                ))}
              </select>
            </div>
            {draft.type === 'release_note' ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="notification-version">
                  {localize('com_ui_admin_notifications_version')}
                </Label>
                <Input
                  id="notification-version"
                  value={draft.version}
                  onChange={(event) => updateDraft('version', event.target.value)}
                  placeholder={localize('com_ui_admin_notifications_version_placeholder')}
                />
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_admin_notifications_version_help')}
                </p>
              </div>
            ) : null}
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-title-en">
                {localize('com_ui_admin_notifications_title_en')}
              </Label>
              <Input
                id="notification-title-en"
                value={draft.titleEn}
                onChange={(event) => updateDraft('titleEn', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-title-fr">
                {localize('com_ui_admin_notifications_title_fr')}
              </Label>
              <Input
                id="notification-title-fr"
                value={draft.titleFr}
                onChange={(event) => updateDraft('titleFr', event.target.value)}
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-body-en">
                {localize('com_ui_admin_notifications_body_en')}
              </Label>
              <Textarea
                id="notification-body-en"
                ref={bodyEnRef}
                value={draft.bodyEn}
                rows={10}
                onChange={(event) => updateDraft('bodyEn', event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-body-fr">
                {localize('com_ui_admin_notifications_body_fr')}
              </Label>
              <Textarea
                id="notification-body-fr"
                ref={bodyFrRef}
                value={draft.bodyFr}
                rows={10}
                onChange={(event) => updateDraft('bodyFr', event.target.value)}
              />
            </div>
          </div>

          {draft.type === 'release_note' && !mediaCapabilities.isSuccess && (
            <section
              className="mt-5 flex flex-col gap-3 text-text-primary"
              aria-label={localize('com_ui_notification_media_title')}
            >
              <h3 className="text-base font-semibold">
                {localize('com_ui_notification_media_title')}
              </h3>
              <p role={mediaCapabilities.isLoading ? 'status' : 'alert'}>
                {localize(
                  mediaCapabilities.isLoading
                    ? 'com_ui_notification_media_checking'
                    : 'com_ui_notification_media_unavailable',
                )}
              </p>
              {!mediaCapabilities.isLoading && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 self-start"
                  disabled={mediaCapabilities.isFetching}
                  onClick={() => void mediaCapabilities.refetch()}
                >
                  {localize('com_ui_retry')}
                </Button>
              )}
            </section>
          )}

          {draft.type === 'release_note' && mediaCapabilities.isSuccess && (
            <>
              <label className="mt-4 flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.autoShow}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, autoShow: event.target.checked }))
                  }
                />
                {localize('com_ui_notification_auto_show')}
              </label>
              <NotificationMediaEditor
                key={selectedNotification?.id ?? 'new'}
                id={selectedNotification?.id}
                files={selectedNotification?.mediaFiles ?? []}
                allowDiscard={!selectedNotification?.publishedAt}
                onDiscard={(fileId) =>
                  setSelectedNotification((current) =>
                    current
                      ? {
                          ...current,
                          mediaFiles: current.mediaFiles?.filter((file) => file.id !== fileId),
                        }
                      : current,
                  )
                }
                media={draft.media}
                bodyEn={draft.bodyEn}
                bodyFr={draft.bodyFr}
                onChange={(update) =>
                  setDraft((current) => ({ ...current, media: update(current.media) }))
                }
                onFile={(file) =>
                  setSelectedNotification((current) =>
                    current && current.id === selectedNotification?.id
                      ? {
                          ...current,
                          mediaFiles: [...(current.mediaFiles ?? []), file],
                        }
                      : current,
                  )
                }
                onInsert={(id, lang) => {
                  const field = lang === 'en' ? 'bodyEn' : 'bodyFr';
                  const textarea = lang === 'en' ? bodyEnRef.current : bodyFrRef.current;
                  const start = textarea?.selectionStart ?? draft[field].length;
                  const end = textarea?.selectionEnd ?? start;
                  const reference = `\n\n${notificationMediaReference(id)}\n\n`;
                  setDraft((current) => ({
                    ...current,
                    [field]: current[field].slice(0, start) + reference + current[field].slice(end),
                  }));
                  window.requestAnimationFrame(() => {
                    textarea?.focus();
                    textarea?.setSelectionRange(start + reference.length, start + reference.length);
                  });
                }}
                onRemove={(id) => {
                  const item = draft.media.find((entry) => entry.id === id);
                  for (const fileId of [item?.en?.fileId, item?.fr?.fileId]) {
                    if (fileId) {
                      pendingRemoval.current.add(fileId);
                    }
                  }
                  setDraft((current) => ({
                    ...current,
                    media: current.media.filter((item) => item.id !== id),
                    bodyEn: current.bodyEn
                      .split(/\r?\n/)
                      .filter((line) => line.trim() !== notificationMediaReference(id))
                      .join('\n'),
                    bodyFr: current.bodyFr
                      .split(/\r?\n/)
                      .filter((line) => line.trim() !== notificationMediaReference(id))
                      .join('\n'),
                  }));
                }}
              />
            </>
          )}

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-scheduled-for">
                {localize('com_ui_admin_notifications_scheduled_for')}
              </Label>
              <Input
                id="notification-scheduled-for"
                type="datetime-local"
                value={draft.scheduledFor}
                onChange={(event) => updateDraft('scheduledFor', event.target.value)}
              />
              <p className="text-xs text-text-secondary">
                {localize('com_ui_admin_notifications_scheduled_help')}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="notification-expires-at">
                {localize('com_ui_admin_notifications_expires_at')}
              </Label>
              <Input
                id="notification-expires-at"
                type="datetime-local"
                value={draft.expiresAt}
                onChange={(event) => updateDraft('expiresAt', event.target.value)}
              />
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="outline" onClick={saveDraft} disabled={isSaving || isPublishing}>
              {isSaving ? <Spinner /> : localize('com_ui_save_draft')}
            </Button>
            <Button onClick={publishNow} disabled={isSaving || isPublishing}>
              {isPublishing ? <Spinner /> : localize('com_ui_publish_now')}
            </Button>
            <Button variant="ghost" onClick={resetForm} disabled={isSaving || isPublishing}>
              {localize('com_ui_clear')}
            </Button>
            {selectedNotification ? (
              <Button
                variant="destructive"
                onClick={archiveSelected}
                disabled={isArchiving || isSaving || isPublishing}
              >
                {isArchiving ? <Spinner /> : localize('com_ui_archive')}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-border-light bg-surface-primary-alt p-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="notification-search">{localize('com_ui_search')}</Label>
              <Input
                id="notification-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={localize('com_ui_admin_notifications_search_placeholder')}
              />
            </div>
            <div className="flex min-w-[180px] flex-col gap-2">
              <Label htmlFor="notification-type-filter">
                {localize('com_ui_admin_notifications_type_filter')}
              </Label>
              <select
                id="notification-type-filter"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value as 'all' | TNotificationType)}
                className="flex h-10 w-full rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              >
                {TYPE_FILTERS.map((type) => (
                  <option key={type} value={type}>
                    {getTypeFilterLabel(localize, type)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-[180px] flex-col gap-2">
              <Label htmlFor="notification-status-filter">
                {localize('com_ui_admin_notifications_status_filter')}
              </Label>
              <select
                id="notification-status-filter"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as 'all' | TNotificationStatus)
                }
                className="flex h-10 w-full rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              >
                {STATUS_FILTERS.map((status) => (
                  <option key={status} value={status}>
                    {getStatusFilterLabel(localize, status)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4">{listContent}</div>
        </div>
      </div>
    </div>
  );
}
