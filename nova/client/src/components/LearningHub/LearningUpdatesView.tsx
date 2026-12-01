import { ArrowRight, CalendarClock, ExternalLink, History, ShieldCheck } from 'lucide-react';

import type { LearningHubContent, LearningModule } from '~/content/learning/types';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function LearningUpdatesView({
  content,
  onSelectModule,
  onOpenHref,
}: {
  content: LearningHubContent;
  onSelectModule: (module: LearningModule) => void;
  onOpenHref: (href: string) => void;
}) {
  const localize = useLocalize();
  const recentlyVerified = [...content.modules]
    .sort((left, right) =>
      right.governance.lastVerifiedAt.localeCompare(left.governance.lastVerifiedAt),
    )
    .slice(0, 6);

  return (
    <div className="mx-auto w-full max-w-5xl pb-10">
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {localize('com_ui_learning_nav_updates')}
        </p>
        <h2 className="mt-2 text-2xl font-semibold text-text-primary">
          {localize('com_ui_learning_updates_title')}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
          {localize('com_ui_learning_updates_description')}
        </p>
      </header>

      <section className="grid gap-6 border-b border-border-light py-7 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-gc-navy dark:text-gc-navy-light">
            <History className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_learning_product_release_notes')}
            </h3>
            <p className="mt-1 max-w-2xl text-sm leading-5 text-text-secondary">
              {localize('com_ui_learning_product_release_notes_description')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenHref('/d/release-notes')}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border-medium px-4 py-2 text-sm font-medium text-text-primary transition hover:bg-surface-hover"
        >
          {localize('com_ui_release_notes')}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </section>

      <section className="border-b border-border-light py-7">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              {localize('com_ui_learning_recently_reviewed')}
            </h3>
            <p className="mt-1 text-sm text-text-secondary">
              {localize('com_ui_learning_recently_reviewed_description')}
            </p>
          </div>
          <span className="text-xs text-text-secondary">
            {localize('com_ui_learning_content_version')} {content.contentVersion}
          </span>
        </div>

        <div className="mt-4 divide-y divide-border-light border-y border-border-light">
          {recentlyVerified.map((module) => (
            <button
              key={module.id}
              type="button"
              onClick={() => onSelectModule(module)}
              className="group grid w-full gap-2 py-4 text-left lg:grid-cols-[minmax(0,1fr)_190px_190px_20px] lg:items-center"
            >
              <span>
                <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                  {module.title}
                </span>
                <span className="mt-0.5 block text-xs text-text-secondary">
                  {module.governance.owner}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-text-secondary">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {content.labels.lastVerifiedLabel} {module.governance.lastVerifiedAt}
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-text-secondary">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                {localize('com_ui_learning_review_by')} {module.governance.reviewBy}
              </span>
              <ArrowRight
                className="hidden h-4 w-4 text-text-secondary lg:block"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>

      <section className="py-7">
        <h3 className="text-base font-semibold text-text-primary">{content.labels.sourcesLabel}</h3>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_learning_sources_description')}
        </p>
        <div className="mt-4 grid border-y border-border-light sm:grid-cols-2">
          {content.sources.map((source, index) => (
            <button
              key={source.id}
              type="button"
              onClick={() => onOpenHref(source.href)}
              className={cn(
                'group flex min-h-20 items-start justify-between gap-4 border-border-light py-4 text-left sm:px-4',
                index % 2 === 0 ? 'sm:border-r sm:pl-0' : 'sm:pr-0',
                index > 0 && 'border-t',
                index === 1 && 'sm:border-t-0',
              )}
            >
              <span>
                <span className="block text-sm font-medium text-text-primary group-hover:text-gc-navy dark:group-hover:text-gc-navy-light">
                  {source.label}
                </span>
                <span className="mt-1 block text-xs text-text-secondary">
                  {source.publisher} · {localize('com_ui_learning_reviewed')}{' '}
                  {source.lastReviewedAt}
                </span>
              </span>
              {!source.href.startsWith('/') && !source.href.startsWith('#') && (
                <ExternalLink
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary"
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
