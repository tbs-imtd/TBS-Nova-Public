import { useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Button, Spinner } from '@librechat/client';
import { useRecoilValue } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import { DashboardHeader } from '~/components/ui';
import { useNotificationsInfiniteQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import store from '~/store';
import {
  getLocalizedNotificationBody,
  getLocalizedNotificationTitle,
  getNotificationDisplayDate,
  getNotificationVersion,
  isFrenchNotificationLocale,
} from './notificationUtils';

const RELEASE_NOTES_QUERY_PARAMS = { type: 'release_note' as const, limit: 20 };

const slugifyVersion = (version: string) =>
  version
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '');

const formatReleaseDate = (value: string | null | undefined, lang?: string) => {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const locale = isFrenchNotificationLocale(lang) ? 'fr-CA' : 'en-CA';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
};

type ReleaseEntry = {
  notification: TNotification;
  version: string;
  title: string;
  body: string;
  date: string;
  anchor: string;
};

export default function ReleaseNotesView() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const releaseNotesQuery = useNotificationsInfiniteQuery(RELEASE_NOTES_QUERY_PARAMS, {
    staleTime: 30000,
  });

  const entries = useMemo<ReleaseEntry[]>(() => {
    const notifications = releaseNotesQuery.data?.pages.flatMap((page) => page.notifications) ?? [];

    return notifications.reduce<ReleaseEntry[]>((acc, notification) => {
      const version = getNotificationVersion(notification);
      const body = getLocalizedNotificationBody(notification, lang);
      if (!version || !body) {
        return acc;
      }

      acc.push({
        notification,
        version,
        title: getLocalizedNotificationTitle(notification, lang),
        body,
        date: formatReleaseDate(getNotificationDisplayDate(notification), lang),
        anchor: slugifyVersion(version),
      });
      return acc;
    }, []);
  }, [releaseNotesQuery.data, lang]);

  useEffect(() => {
    if (releaseNotesQuery.isFetching || entries.length === 0) {
      return;
    }
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) {
      return;
    }
    const target = document.getElementById(hash);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [entries, releaseNotesQuery.isFetching]);

  let content: ReactNode;

  if (releaseNotesQuery.isLoading) {
    content = (
      <div className="flex items-center justify-center py-16">
        <Spinner className="text-text-primary" />
      </div>
    );
  } else if (entries.length === 0) {
    content = (
      <div className="bg-surface-secondary/40 mx-auto max-w-2xl rounded-xl border border-dashed border-border-light px-6 py-12 text-center text-sm text-text-secondary">
        {localize('com_ui_release_notes_empty')}
      </div>
    );
  } else {
    content = (
      <ol className="flex flex-col">
        {entries.map((entry, index) => (
          <li
            key={entry.notification.id}
            id={entry.anchor}
            className={
              index > 0 ? 'scroll-mt-20 border-t border-border-light pt-12' : 'scroll-mt-20'
            }
          >
            <div className="grid gap-6 pb-14 lg:grid-cols-[180px,minmax(0,1fr)] lg:gap-10">
              <aside className="flex flex-col gap-1 lg:sticky lg:top-20 lg:self-start">
                {entry.date ? (
                  <span className="text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {entry.date}
                  </span>
                ) : null}
                <a
                  href={`#${entry.anchor}`}
                  className="font-mono text-base font-semibold text-text-primary transition hover:text-gc-navy dark:hover:text-gc-navy-light"
                >
                  {entry.version}
                </a>
              </aside>
              <article className="min-w-0">
                {entry.title ? (
                  <h2 className="mb-4 text-2xl font-semibold tracking-tight text-text-primary">
                    {entry.title}
                  </h2>
                ) : null}
                <div className="markdown prose light dark:prose-invert max-w-none break-words">
                  <MarkdownLite content={entry.body} codeExecution={false} />
                </div>
              </article>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  return (
    <div className="flex h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      <DashboardHeader title={localize('com_ui_release_notes_title')} />

      <div className="flex w-full flex-1 flex-col overflow-hidden px-4 pb-4 pt-3">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary">
          <header className="border-b border-border-light px-6 py-6 lg:px-10">
            <h1 className="text-xl font-semibold text-text-primary">
              {localize('com_ui_release_notes_title')}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-text-secondary">
              {localize('com_ui_release_notes_description')}
            </p>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-8 lg:px-10 lg:py-12">{content}</div>

          {releaseNotesQuery.hasNextPage ? (
            <div className="border-t border-border-light px-6 py-4 lg:px-10">
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => releaseNotesQuery.fetchNextPage()}
                disabled={releaseNotesQuery.isFetchingNextPage}
              >
                {releaseNotesQuery.isFetchingNextPage ? (
                  <Spinner className="text-text-primary" />
                ) : (
                  localize('com_ui_load_more')
                )}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
