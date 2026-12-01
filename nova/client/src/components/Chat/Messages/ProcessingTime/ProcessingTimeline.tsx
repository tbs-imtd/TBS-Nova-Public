import { useId, useMemo, useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { Brain, Library, Settings2, Sparkles, ShieldCheck, Wrench } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ProcessingTiming, ProcessingTimingCategory } from 'librechat-data-provider';
import type { TimelineRow } from './timeline';
import { formatProcessingDuration, getSpanName, getSpanShortName } from './format';
import { getProcessingTimeline } from './timeline';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Bar and icon colors keep at least 3:1 contrast against the popover and track surfaces in both
 * themes (WCAG 1.4.11). Each category also has its own icon shape, and the full category name is
 * in every row's accessible name and the detail panel, so color is never the only cue.
 */
const categoryStyles: Record<
  ProcessingTimingCategory,
  { Icon: LucideIcon; icon: string; bar: string }
> = {
  setup: {
    Icon: Settings2,
    icon: 'text-slate-600 dark:text-slate-300',
    bar: 'border-slate-600 bg-slate-600 dark:border-slate-300 dark:bg-slate-300',
  },
  guardrail: {
    Icon: ShieldCheck,
    icon: 'text-amber-700 dark:text-amber-300',
    bar: 'border-amber-700 bg-amber-700 dark:border-amber-300 dark:bg-amber-300',
  },
  model: {
    Icon: Sparkles,
    icon: 'text-blue-700 dark:text-blue-300',
    bar: 'border-blue-700 bg-blue-700 dark:border-blue-300 dark:bg-blue-300',
  },
  tool: {
    Icon: Wrench,
    icon: 'text-violet-700 dark:text-violet-300',
    bar: 'border-violet-700 bg-violet-700 dark:border-violet-300 dark:bg-violet-300',
  },
  retrieval: {
    Icon: Library,
    icon: 'text-teal-700 dark:text-teal-300',
    bar: 'border-teal-700 bg-teal-700 dark:border-teal-300 dark:bg-teal-300',
  },
  memory: {
    Icon: Brain,
    icon: 'text-rose-700 dark:text-rose-300',
    bar: 'border-rose-700 bg-rose-700 dark:border-rose-300 dark:bg-rose-300',
  },
};

/**
 * Name, duration, and track columns. Fixed and `minmax(0, …)` sizes never depend on a row's
 * content, so every row's track (and the axis above them) shares the same horizontal position.
 */
const columns = cn(
  'grid grid-cols-[minmax(0,1fr)_4rem_minmax(0,1fr)] items-center gap-x-2',
  // Wider popovers give the extra width to the track; narrow ones keep names readable.
  'sm:grid-cols-[minmax(0,2fr)_4rem_minmax(0,3fr)]',
);

type BarStyle = CSSProperties & Record<'--bar-offset' | '--bar-width' | '--bar-min', string>;

/**
 * Exact axis position as custom properties. The minimum width keeps zero and sub-pixel
 * durations visible as a tick (and an unfinished call's solid start edge plus a short dashed
 * run); a bar at the very end shifts left by at most that minimum so it stays on the track.
 */
function barStyle(offsetPercent: number, widthPercent: number, open: boolean): BarStyle {
  return {
    '--bar-offset': `${offsetPercent}%`,
    '--bar-width': `${widthPercent}%`,
    '--bar-min': open ? '0.75rem' : '2px',
    ...(open && { borderLeftStyle: 'solid' }),
  };
}

/** Quarter gridlines repeated on every track so rows can be compared against the same axis. */
function Gridlines() {
  return (
    <>
      {[25, 50, 75].map((percent) => (
        <span
          key={percent}
          className="absolute inset-y-0 w-px bg-border-medium"
          style={{ left: `${percent}%` }}
        />
      ))}
    </>
  );
}

/**
 * Network-panel-style waterfall: one compact row per measured call (category icon, short name,
 * duration, bar) on a shared 0-to-total axis. Rows form a single-select listbox with roving
 * focus (arrow keys, Home, End); hovering, focusing, or tapping a row shows its start, end,
 * outcome, attempt, containment, and concurrency in one detail panel below the chart, so that
 * text is not repeated under every row. Each option's accessible name (full name and duration)
 * and description (the same details) give screen readers everything the bars show, so the
 * axis and bars are decorative. Containment ("measured inside") and a missing end stay in the
 * panel and descriptions; the only visible note is a one-line overlap reminder when needed.
 */
export default function ProcessingTimeline({
  timing,
  locale,
}: {
  timing: ProcessingTiming;
  locale: string;
}) {
  const localize = useLocalize();
  const baseId = useId();
  const composite = Ariakit.useCompositeStore({ orientation: 'vertical', focusLoop: false });
  const [selectedId, setSelectedId] = useState<string>();
  const [hoveredId, setHoveredId] = useState<string>();
  const timeline = useMemo(() => getProcessingTimeline(timing), [timing]);
  const format = (ms: number) => formatProcessingDuration(ms, locale, localize);

  const describe = (row: TimelineRow) => {
    const { span, endMs, parent, concurrentCount } = row;
    const open = endMs === undefined;
    const timingParts = [
      localize('com_ui_processing_time_started_at', { 0: format(span.startMs) }),
      open ? undefined : localize('com_ui_processing_time_ended_at', { 0: format(endMs) }),
      span.attempt > 1
        ? localize('com_ui_processing_time_attempt', { 0: span.attempt })
        : undefined,
      span.outcome === 'incomplete'
        ? undefined
        : localize(`com_ui_processing_time_outcome_${span.outcome}`),
    ];
    const relationParts = [
      parent
        ? localize('com_ui_processing_time_inside', { 0: getSpanName(parent, localize) })
        : undefined,
      concurrentCount > 0
        ? localize('com_ui_processing_time_concurrent', { 0: concurrentCount })
        : undefined,
    ];
    return {
      name: getSpanName(span, localize),
      duration: open
        ? localize('com_ui_processing_time_outcome_incomplete')
        : format(span.durationMs ?? 0),
      timing: timingParts.filter(Boolean).join(' · '),
      relations: relationParts.filter(Boolean).join(' · '),
    };
  };

  const activeId = hoveredId ?? selectedId;
  const activeRow = timeline.rows.find((row) => row.span.id === activeId);
  const active = activeRow ? describe(activeRow) : undefined;
  const panelId = `${baseId}-details`;

  return (
    <>
      {/* `relative` makes the list the containing block of the visually hidden (absolutely
          positioned) row descriptions, so they scroll and clip with their rows instead of
          extending the popover below the viewport. */}
      <div className="relative max-h-80 min-h-32 shrink overflow-y-auto">
        <div
          aria-hidden="true"
          data-testid="processing-time-axis"
          className={cn(
            columns,
            'sticky top-0 z-10 border-b border-border-medium bg-surface-secondary pb-1 text-xs tabular-nums text-text-secondary',
          )}
        >
          <span className="col-start-3 flex justify-between gap-1 whitespace-nowrap">
            <span>{format(0)}</span>
            {/* Narrow tracks keep only the ends; the quarter gridlines still mark the middle. */}
            <span className="hidden sm:inline">{format(timing.totalMs / 2)}</span>
            <span>{format(timing.totalMs)}</span>
          </span>
        </div>
        <Ariakit.Composite
          store={composite}
          role="listbox"
          aria-label={localize('com_ui_processing_time_calls')}
          className="pt-1"
          onPointerLeave={() => setHoveredId(undefined)}
        >
          {timeline.rows.map((row) => {
            const { span, depth, endMs, offsetPercent, widthPercent } = row;
            const open = endMs === undefined;
            const text = describe(row);
            const descriptionId = `${baseId}-${span.id}-description`;
            const { Icon, icon, bar } = categoryStyles[span.category];
            return (
              <Ariakit.CompositeItem
                key={span.id}
                render={<div />}
                role="option"
                aria-selected={span.id === selectedId}
                aria-label={`${text.name}, ${text.duration}`}
                aria-describedby={descriptionId}
                aria-controls={panelId}
                data-testid="processing-time-row"
                onFocus={() => setSelectedId(span.id)}
                onClick={() => setSelectedId(span.id)}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setHoveredId(span.id)}
                className={cn(
                  columns,
                  'min-h-6 cursor-default scroll-mt-6 rounded-sm px-1 text-xs text-text-primary',
                  'hover:bg-surface-hover aria-selected:bg-surface-hover',
                  // Selection is also shown by shape, not only by the background.
                  'aria-selected:shadow-[inset_3px_0_0_0_currentColor]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring-primary',
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex min-w-0 items-center gap-1"
                  style={{ paddingInlineStart: `${depth * 0.75}rem` }}
                >
                  <Icon className={cn('size-3.5 shrink-0', icon)} aria-hidden="true" />
                  <span data-testid="processing-time-label" className="truncate">
                    {getSpanShortName(span, localize)}
                  </span>
                </span>
                <span aria-hidden="true" className="whitespace-nowrap text-end tabular-nums">
                  {open ? '—' : text.duration}
                </span>
                <span
                  aria-hidden="true"
                  data-testid="processing-time-track"
                  className="relative h-4 rounded-sm bg-surface-tertiary"
                >
                  <Gridlines />
                  <span
                    data-testid="processing-time-bar"
                    data-open={open || undefined}
                    className={cn(
                      'absolute inset-y-1 box-border rounded-sm',
                      'left-[min(var(--bar-offset),calc(100%_-_var(--bar-min)))] w-[max(var(--bar-min),var(--bar-width))]',
                      bar,
                      // No recorded end: solid start edge, dashed uncertain range to the end of the axis, no fill.
                      open && 'border-2 border-l-4 border-dashed !bg-transparent',
                    )}
                    style={barStyle(offsetPercent, widthPercent, open)}
                  />
                </span>
                <span id={descriptionId} className="sr-only">
                  {[text.timing, text.relations].filter(Boolean).join(' · ')}
                </span>
              </Ariakit.CompositeItem>
            );
          })}
        </Ariakit.Composite>
      </div>
      <div
        id={panelId}
        data-testid="processing-time-call-details"
        className="min-h-16 shrink-0 rounded-md border border-border-medium p-2 text-xs text-text-primary"
      >
        {active ? (
          <>
            <p className="font-medium [overflow-wrap:anywhere]">{active.name}</p>
            <p>{[active.duration, active.timing].join(' · ')}</p>
            {active.relations && <p>{active.relations}</p>}
          </>
        ) : (
          <p className="text-text-secondary">{localize('com_ui_processing_time_select_hint')}</p>
        )}
      </div>
      {timeline.hasOverlap && (
        <p className="shrink-0 text-xs text-text-secondary">
          {localize('com_ui_processing_time_overlap_note')}
        </p>
      )}
    </>
  );
}
