import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Button, Input, Label, Textarea } from '@librechat/client';
import {
  notificationMediaContent,
  NOTIFICATION_IMAGE_LIMIT,
  NOTIFICATION_VIDEO_LIMIT,
} from 'librechat-data-provider';

import type {
  NotificationMedia,
  NotificationMediaFile,
  NotificationMediaVariant,
} from 'librechat-data-provider';

import {
  useNotificationMediaSession,
  useDeleteNotificationMediaMutation,
  useUploadNotificationMediaMutation,
} from '~/data-provider';
import NotificationBody from '~/components/Notifications/NotificationBody';
import { useLocalize } from '~/hooks';

const uploadErrorKeys = {
  file: 'com_ui_notification_media_upload_error',
  storage: 'com_ui_notification_media_storage_error',
  retry: 'com_ui_notification_media_upload_retry',
} as const;

export default function NotificationMediaEditor({
  id,
  files,
  allowDiscard,
  onDiscard,
  media,
  bodyEn,
  bodyFr,
  onChange,
  onInsert,
  onRemove,
  onFile,
}: {
  id?: string;
  files: NotificationMediaFile[];
  allowDiscard: boolean;
  onDiscard: (fileId: string) => void;
  media: NotificationMedia[];
  bodyEn: string;
  bodyFr: string;
  onChange: (update: (current: NotificationMedia[]) => NotificationMedia[]) => void;
  onInsert: (id: string, lang: 'en' | 'fr') => void;
  onRemove: (id: string) => void;
  onFile: (file: NotificationMediaFile) => void;
}) {
  const localize = useLocalize();
  const mediaSession = useNotificationMediaSession(files.length > 0);
  const discard = useDeleteNotificationMediaMutation();
  const usedFiles = new Set(media.flatMap((item) => [item.en?.fileId, item.fr?.fileId]));
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<keyof typeof uploadErrorKeys | null>(null);
  const upload = useUploadNotificationMediaMutation();
  const startUpload = (file: File, item: NotificationMedia, lang: 'en' | 'fr') => {
    if (
      !id ||
      file.size > (item.kind === 'image' ? NOTIFICATION_IMAGE_LIMIT : NOTIFICATION_VIDEO_LIMIT)
    ) {
      setError('file');
      return;
    }
    controller.current = new AbortController();
    setProgress(0);
    setError(null);
    upload.mutate(
      { notificationId: id, file, signal: controller.current.signal, onProgress: setProgress },
      {
        onSuccess: ({ file: uploadedFile }) => {
          onFile(uploadedFile);
          onChange((current) =>
            current.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    [lang]: {
                      description: '',
                      transcript: '',
                      captions: '',
                      ...entry[lang],
                      fileId: uploadedFile.id,
                    },
                  }
                : entry,
            ),
          );
        },
        onError: (failure) => {
          const status = axios.isAxiosError(failure) ? failure.response?.status : undefined;
          if (status === 503) {
            setError('storage');
            return;
          }
          setError(status === 400 || status === 413 ? 'file' : 'retry');
        },
      },
    );
  };
  useEffect(() => () => controller.current?.abort(), []);

  const languageLabel = (lang: 'en' | 'fr') =>
    localize(
      lang === 'en'
        ? 'com_ui_notification_media_language_en'
        : 'com_ui_notification_media_language_fr',
    );
  const changeVariant = (
    id: string,
    lang: 'en' | 'fr',
    field: keyof NotificationMediaVariant,
    value: string,
  ) => {
    onChange((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              [lang]: {
                fileId: '',
                description: '',
                transcript: '',
                captions: '',
                ...item[lang],
                [field]: value,
              },
            }
          : item,
      ),
    );
  };
  return (
    <section
      className="mt-5 flex flex-col gap-4"
      aria-label={localize('com_ui_notification_media_title')}
    >
      <h3 className="text-base font-semibold">{localize('com_ui_notification_media_title')}</h3>
      <p className="text-sm text-text-secondary">{localize('com_ui_notification_media_limits')}</p>
      {!id && <p role="status">{localize('com_ui_notification_media_save_first')}</p>}
      <div className="flex flex-wrap gap-2">
        {(['image', 'video'] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            className="min-h-11"
            variant="outline"
            disabled={!id || media.length >= 10 || upload.isLoading}
            onClick={() => onChange((current) => [...current, { id: crypto.randomUUID(), kind }])}
          >
            {localize(
              kind === 'image'
                ? 'com_ui_notification_media_add_image'
                : 'com_ui_notification_media_add_video',
            )}
          </Button>
        ))}
      </div>
      {upload.isLoading && (
        <div className="flex items-center gap-3">
          <p role="status">{localize('com_ui_notification_media_uploading', { progress })}</p>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => controller.current?.abort()}
          >
            {localize('com_ui_cancel')}
          </Button>
        </div>
      )}
      {error && <p role="alert">{localize(uploadErrorKeys[error])}</p>}
      {media.map((item, index) => (
        <fieldset
          key={item.id}
          disabled={upload.isLoading}
          className="rounded-md border border-border-light p-4"
        >
          <legend className="px-1 font-medium">
            {localize(
              item.kind === 'image'
                ? 'com_ui_notification_media_image'
                : 'com_ui_notification_media_video',
              { number: index + 1 },
            )}
          </legend>
          <div className="grid gap-4 md:grid-cols-2">
            {(['en', 'fr'] as const).map((lang) => {
              const prefix = `notification-media-${item.id}-${lang}`;
              return (
                <div key={lang} className="flex min-w-0 flex-col gap-2">
                  <Label htmlFor={`${prefix}-file`}>
                    {localize('com_ui_notification_media_file', { language: languageLabel(lang) })}
                  </Label>
                  <Input
                    id={`${prefix}-file`}
                    type="file"
                    className="min-h-11"
                    accept={item.kind === 'image' ? 'image/png,image/jpeg,image/webp' : 'video/mp4'}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        startUpload(file, item, lang);
                      }
                      event.target.value = '';
                    }}
                  />
                  {item[lang]?.fileId && (
                    <p className="text-sm" role="status">
                      {localize('com_ui_notification_media_uploaded')}
                    </p>
                  )}
                  {lang === 'fr' && item.en?.fileId && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() => changeVariant(item.id, 'fr', 'fileId', item.en!.fileId)}
                    >
                      {localize('com_ui_notification_media_reuse')}
                    </Button>
                  )}
                  <Label htmlFor={`${prefix}-description`}>
                    {localize('com_ui_notification_media_description', {
                      language: languageLabel(lang),
                    })}
                  </Label>
                  <Textarea
                    id={`${prefix}-description`}
                    rows={2}
                    maxLength={2000}
                    value={item[lang]?.description ?? ''}
                    onChange={(event) =>
                      changeVariant(item.id, lang, 'description', event.target.value)
                    }
                  />
                  {item.kind === 'video' && (
                    <>
                      <Label htmlFor={`${prefix}-captions`}>
                        {localize('com_ui_notification_media_caption_input', {
                          language: languageLabel(lang),
                        })}
                      </Label>
                      <Textarea
                        id={`${prefix}-captions`}
                        placeholder={localize('com_ui_notification_media_caption_example')}
                        rows={4}
                        maxLength={64000}
                        value={item[lang]?.captions ?? ''}
                        onChange={(event) =>
                          changeVariant(item.id, lang, 'captions', event.target.value)
                        }
                      />
                      <Label htmlFor={`${prefix}-transcript`}>
                        {localize('com_ui_notification_media_text_input', {
                          language: languageLabel(lang),
                        })}
                      </Label>
                      <Textarea
                        id={`${prefix}-transcript`}
                        rows={4}
                        maxLength={20000}
                        value={item[lang]?.transcript ?? ''}
                        onChange={(event) =>
                          changeVariant(item.id, lang, 'transcript', event.target.value)
                        }
                      />
                    </>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => onInsert(item.id, lang)}
                  >
                    {localize('com_ui_notification_media_insert', {
                      language: languageLabel(lang),
                    })}
                  </Button>
                </div>
              );
            })}
          </div>
          <Button
            type="button"
            variant="ghost"
            className="mt-3 min-h-11"
            onClick={() => onRemove(item.id)}
          >
            {localize('com_ui_notification_media_remove')}
          </Button>
        </fieldset>
      ))}
      {id && allowDiscard && files.some((file) => !usedFiles.has(file.id)) && (
        <fieldset className="rounded-md border border-border-light p-3">
          <legend>{localize('com_ui_notification_media_unused')}</legend>
          <p className="text-sm">{localize('com_ui_notification_media_discard_help')}</p>
          {files
            .filter((file) => !usedFiles.has(file.id))
            .map((file, index) => (
              <div key={file.id} className="mt-2 flex flex-wrap items-center gap-2">
                <span id={`unused-${file.id}`}>
                  {localize(
                    file.kind === 'image'
                      ? 'com_ui_notification_media_image'
                      : 'com_ui_notification_media_video',
                    { number: index + 1 },
                  )}
                </span>
                {mediaSession.isSuccess && (
                  <a
                    href={notificationMediaContent(id, file.id, true)}
                    target="_blank"
                    rel="noreferrer"
                    aria-describedby={`unused-${file.id}`}
                    className="inline-flex min-h-11 items-center rounded underline focus-visible:outline focus-visible:outline-2"
                  >
                    {localize('com_ui_preview')}
                  </a>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  aria-describedby={`unused-${file.id}`}
                  disabled={discard.isLoading}
                  onClick={() =>
                    discard.mutate(
                      { notificationId: id, fileId: file.id },
                      {
                        onSuccess: () => onDiscard(file.id),
                        onError: () => setError(true),
                      },
                    )
                  }
                >
                  {localize('com_ui_notification_media_discard')}
                </Button>
              </div>
            ))}
        </fieldset>
      )}
      {id && media.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {(['en', 'fr'] as const).map((lang) => (
            <section key={lang} className="min-w-0 rounded-md border border-border-light p-4">
              <h4 className="mb-3 font-semibold">
                {localize('com_ui_notification_media_preview', { language: languageLabel(lang) })}
              </h4>
              <NotificationBody notification={{ id, bodyEn, bodyFr, media }} lang={lang} preview />
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
