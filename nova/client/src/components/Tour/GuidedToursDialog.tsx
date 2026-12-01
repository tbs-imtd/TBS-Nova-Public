import {
  Bot,
  Clock3,
  Command,
  Compass,
  FileOutput,
  FlaskConical,
  GraduationCap,
  Library,
  LockKeyhole,
} from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogDescription,
  OGDialogTitle,
} from '@librechat/client';

import type { LucideIcon } from 'lucide-react';
import type { GuidedTourCatalogItem, GuidedTourId } from './registry';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface GuidedToursDialogProps {
  catalog: GuidedTourCatalogItem[];
  onOpenChange: (open: boolean) => void;
  onStart: (tourId: GuidedTourId) => void;
  open: boolean;
}

interface TourLibraryEntry {
  available: boolean;
  completed: boolean;
  descriptionKey: string;
  dismissed: boolean;
  durationKey: string;
  enabled: boolean;
  id: string;
  iconId: GuidedTourId;
  progress?: { completed: number; total: number };
  reasonKey?: string;
  replayAllowed: boolean;
  startId?: GuidedTourId;
  titleKey: string;
}

interface TourLibraryGroup {
  descriptionKey?: string;
  durationKey?: string;
  ids: GuidedTourId[];
  key: string;
  titleKey?: string;
}

const libraryGroups: TourLibraryGroup[] = [
  { key: 'nova', ids: ['nova-primary'] },
  { key: 'deep-research', ids: ['deep-research-setup', 'deep-research-results'] },
  {
    key: 'source-analysis',
    ids: ['source-analysis-setup', 'source-analysis-results'],
  },
  { key: 'skills', ids: ['skills-library'] },
  { key: 'agent-builder', ids: ['agent-builder'] },
  { key: 'work-artifacts', ids: ['work-artifacts'] },
  { key: 'learning-hub', ids: ['learning-hub'] },
  {
    key: 'composer-shortcuts',
    ids: ['composer-slash', 'composer-at', 'composer-dollar'],
    titleKey: 'com_ui_tour_composer_shortcuts_title',
    descriptionKey: 'com_ui_tour_composer_shortcuts_description',
    durationKey: 'com_ui_tour_composer_duration',
  },
];

const icons: Partial<Record<GuidedTourId, LucideIcon>> = {
  'nova-primary': Compass,
  'deep-research-setup': FlaskConical,
  'deep-research-results': FlaskConical,
  'source-analysis-setup': LockKeyhole,
  'source-analysis-results': LockKeyhole,
  'skills-library': Library,
  'agent-builder': Bot,
  'work-artifacts': FileOutput,
  'learning-hub': GraduationCap,
  'composer-slash': Command,
  'composer-at': Command,
  'composer-dollar': Command,
};

const statusKeyFor = (entry: TourLibraryEntry): string => {
  if (entry.completed) {
    return 'com_ui_tour_library_completed';
  }
  if (entry.dismissed) {
    return 'com_ui_tour_library_ready_to_replay';
  }
  return 'com_ui_tour_library_new';
};

const unavailableKeyFor = (entry: TourLibraryEntry): string => {
  if (entry.reasonKey) {
    return entry.reasonKey;
  }
  if (!entry.enabled) {
    return 'com_ui_tour_library_not_enabled';
  }
  if (!entry.replayAllowed) {
    return 'com_ui_tour_library_replay_disabled';
  }
  return 'com_ui_tour_library_context_required';
};

function TourRow({
  entry,
  onStart,
}: {
  entry: TourLibraryEntry;
  onStart: (tourId: GuidedTourId) => void;
}) {
  const localize = useLocalize();
  const Icon = icons[entry.iconId] ?? Compass;
  const canStart = entry.enabled && entry.replayAllowed && entry.available && entry.startId != null;

  return (
    <li className="flex min-h-24 items-start gap-4 border-b border-border-light px-5 py-4 last:border-b-0">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-secondary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-sm font-semibold text-text-primary">{localize(entry.titleKey)}</h3>
          {entry.enabled && canStart && (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[11px] font-medium',
                entry.completed
                  ? 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300'
                  : 'bg-surface-active-alt text-text-secondary',
              )}
            >
              {localize(statusKeyFor(entry))}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-5 text-text-secondary">
          {localize(entry.descriptionKey)}
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-xs text-text-secondary">
            <Clock3 className="size-3.5" aria-hidden="true" />
            {localize(entry.durationKey)}
            {entry.progress && (
              <span>
                · {entry.progress.completed}/{entry.progress.total}{' '}
                {localize('com_ui_tour_library_viewed')}
              </span>
            )}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canStart}
            onClick={() => entry.startId && onStart(entry.startId)}
          >
            {localize(
              entry.completed || entry.dismissed ? 'com_ui_tour_replay' : 'com_ui_tour_start',
            )}
          </Button>
        </div>
        {!canStart && (
          <p className="mt-2 text-xs leading-5 text-text-secondary">
            {localize(unavailableKeyFor(entry))}
          </p>
        )}
      </div>
    </li>
  );
}

export default function GuidedToursDialog({
  catalog,
  onOpenChange,
  onStart,
  open,
}: GuidedToursDialogProps) {
  const localize = useLocalize();
  const catalogById = new Map(catalog.map((item) => [item.definition.id, item]));
  const entries = libraryGroups.reduce<TourLibraryEntry[]>((result, group) => {
    const items = group.ids.reduce<GuidedTourCatalogItem[]>((matches, id) => {
      const item = catalogById.get(id);
      if (item) {
        matches.push(item);
      }
      return matches;
    }, []);
    const primary = items[0];
    if (!primary) {
      return result;
    }

    const enabledItems = items.filter((item) => item.enabled);
    const replayableItems = enabledItems.filter((item) => item.replayAllowed);
    const availableItems = replayableItems.filter((item) => item.availability.available);
    const startItem =
      availableItems.find((item) => !item.completed && !item.dismissed) ?? availableItems[0];
    const completedCount = enabledItems.filter((item) => item.completed).length;
    result.push({
      available: startItem != null,
      completed: enabledItems.length > 0 && completedCount === enabledItems.length,
      descriptionKey: group.descriptionKey ?? primary.definition.descriptionKey,
      dismissed:
        completedCount < enabledItems.length &&
        enabledItems.some((item) => item.dismissed || item.completed),
      durationKey: group.durationKey ?? primary.definition.durationKey,
      enabled: enabledItems.length > 0,
      id: group.key,
      iconId: primary.definition.id,
      progress:
        group.ids.length > 2
          ? { completed: completedCount, total: enabledItems.length || group.ids.length }
          : undefined,
      replayAllowed: replayableItems.length > 0,
      reasonKey:
        replayableItems.length === 0
          ? 'com_ui_tour_library_replay_disabled'
          : (items.find((item) => !item.availability.available)?.availability.reasonKey ??
            primary.availability.reasonKey),
      startId: startItem?.definition.id,
      titleKey: group.titleKey ?? primary.definition.titleKey,
    });
    return result;
  }, []);
  const ready = entries.filter((entry) => entry.enabled && entry.available);
  const contextual = entries.filter((entry) => !entry.enabled || !entry.available);

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogContent
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col overflow-hidden rounded-2xl border-border-light bg-surface-primary p-0 text-text-primary shadow-2xl"
        data-testid="guided-tours-library"
        data-tour-surface="library"
      >
        <header className="shrink-0 border-b border-border-light px-6 py-5">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary">
            {localize('com_ui_help')}
          </p>
          <OGDialogTitle className="mt-1 text-2xl font-semibold">
            {localize('com_ui_tour_library_title')}
          </OGDialogTitle>
          <OGDialogDescription className="mt-2 max-w-xl text-sm leading-6 text-text-secondary">
            {localize('com_ui_tour_library_description')}
          </OGDialogDescription>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {ready.length > 0 && (
            <section aria-labelledby="guided-tours-ready">
              <h2
                id="guided-tours-ready"
                className="bg-surface-secondary/95 sticky top-0 z-10 border-b border-border-light px-5 py-2 text-xs font-semibold uppercase tracking-wide text-text-secondary backdrop-blur"
              >
                {localize('com_ui_tour_library_available')}
              </h2>
              <ul>
                {ready.map((entry) => (
                  <TourRow key={entry.id} entry={entry} onStart={onStart} />
                ))}
              </ul>
            </section>
          )}

          {contextual.length > 0 && (
            <section aria-labelledby="guided-tours-context">
              <h2
                id="guided-tours-context"
                className="bg-surface-secondary/95 sticky top-0 z-10 border-b border-border-light px-5 py-2 text-xs font-semibold uppercase tracking-wide text-text-secondary backdrop-blur"
              >
                {localize('com_ui_tour_library_in_context')}
              </h2>
              <ul>
                {contextual.map((entry) => (
                  <TourRow key={entry.id} entry={entry} onStart={onStart} />
                ))}
              </ul>
            </section>
          )}
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
