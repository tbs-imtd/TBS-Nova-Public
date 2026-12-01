import { useEffect, useMemo, useState } from 'react';
import { notificationMediaContent, splitNotificationContent } from 'librechat-data-provider';

import type { NotificationMedia, TNotification } from 'librechat-data-provider';
import type { ReactNode } from 'react';

import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import { useNotificationMediaSession } from '~/data-provider';
import { useLocalize } from '~/hooks';

function MediaItem({
  item,
  lang,
  notificationId,
  preview,
  ready,
  loading,
  refresh,
}: {
  item: NotificationMedia;
  lang: 'en' | 'fr';
  notificationId: string;
  preview: boolean;
  ready: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
}) {
  const localize = useLocalize();
  const variant = item[lang];
  const [failed, setFailed] = useState(false);
  const [captionsUrl, setCaptionsUrl] = useState('');
  useEffect(() => {
    setFailed(false);
    if (!variant?.captions) {
      setCaptionsUrl('');
      return;
    }
    const url = URL.createObjectURL(new Blob([variant.captions], { type: 'text/vtt' }));
    setCaptionsUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [variant]);
  if (!variant) {
    return <p role="status">{localize('com_ui_notification_media_error')}</p>;
  }
  const src = notificationMediaContent(notificationId, variant.fileId, preview);
  let element: ReactNode;
  if (!ready || failed || !variant.fileId) {
    element = (
      <>
        <p role="status">
          {localize(
            loading ? 'com_ui_notification_media_loading' : 'com_ui_notification_media_error',
          )}
        </p>
        {item.kind === 'image' && <p>{variant.description}</p>}
        {!loading && (
          <button
            type="button"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded underline focus-visible:outline focus-visible:outline-2"
            onClick={() => void refresh().then(() => setFailed(false))}
          >
            {localize('com_ui_retry')}
          </button>
        )}
      </>
    );
  } else if (item.kind === 'image') {
    element = (
      <img
        src={src}
        alt={variant.description}
        loading="lazy"
        className="h-auto max-w-full rounded-md"
        onError={() => setFailed(true)}
      />
    );
  } else {
    element = (
      <>
        <video
          src={src}
          controls
          playsInline
          preload="none"
          aria-label={variant.description}
          className="max-h-[65vh] w-full max-w-full rounded-md"
          onError={() => setFailed(true)}
        >
          <track
            key={captionsUrl}
            kind="captions"
            src={captionsUrl || undefined}
            srcLang={lang}
            label={localize('com_ui_notification_media_captions')}
            default
          />
        </video>
      </>
    );
  }
  return (
    <figure className="not-prose my-4 min-w-0 max-w-full text-text-primary">
      {element}
      {item.kind === 'video' && (
        <>
          <figcaption className="mt-2 text-sm text-text-primary">{variant.description}</figcaption>
          <details className="mt-2">
            <summary className="min-h-11 cursor-pointer rounded py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              {localize('com_ui_notification_media_transcript')}
            </summary>
            <p className="whitespace-pre-wrap">{variant.transcript}</p>
          </details>
        </>
      )}
    </figure>
  );
}

function MediaBody({
  notification,
  lang,
  preview = false,
}: {
  notification: Pick<TNotification, 'id' | 'bodyEn' | 'bodyFr' | 'media'>;
  lang: string;
  preview?: boolean;
}) {
  const localize = useLocalize();
  const language = lang.toLowerCase().startsWith('fr') ? 'fr' : 'en';
  const body = language === 'fr' ? notification.bodyFr : notification.bodyEn;
  const blocks = useMemo(() => splitNotificationContent(body), [body]);
  const media = useMemo(
    () => new Map((notification.media ?? []).map((item) => [item.id, item])),
    [notification.media],
  );
  const session = useNotificationMediaSession(media.size > 0);
  return (
    <>
      {blocks.map((block, index) => {
        if ('text' in block) {
          return <MarkdownLite key={index} content={block.text} codeExecution={false} />;
        }
        const item = media.get(block.mediaId);
        if (!item) {
          return (
            <p key={index} role="status">
              {localize('com_ui_notification_media_error')}
            </p>
          );
        }
        return (
          <MediaItem
            key={`${index}-${language}-${item.id}`}
            ready={session.isSuccess}
            loading={session.isLoading}
            refresh={async () => {
              await session.refetch();
            }}
            item={item}
            lang={language}
            notificationId={notification.id}
            preview={preview}
          />
        );
      })}
    </>
  );
}

export default function NotificationBody(props: {
  notification: Pick<TNotification, 'id' | 'bodyEn' | 'bodyFr' | 'media'>;
  lang: string;
  preview?: boolean;
}) {
  if (!props.notification.media?.length) {
    const body = props.lang.toLowerCase().startsWith('fr')
      ? props.notification.bodyFr || props.notification.bodyEn
      : props.notification.bodyEn || props.notification.bodyFr;
    return <MarkdownLite content={body} codeExecution={false} />;
  }
  return <MediaBody {...props} />;
}
