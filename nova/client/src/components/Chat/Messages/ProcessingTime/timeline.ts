import type { ProcessingTiming, ProcessingTimingSpan } from 'librechat-data-provider';

/** Nested calls are indented at most this many levels so labels keep usable width. */
export const MAX_TIMELINE_DEPTH = 3;

export interface TimelineRow {
  span: ProcessingTimingSpan;
  /** Measured containment depth from `parentId`; 0 for top-level calls. */
  depth: number;
  parent?: ProcessingTimingSpan;
  /** Measured end offset; undefined for calls with no recorded end. */
  endMs?: number;
  /** Position on the shared 0-to-total axis, as percentages of the total. */
  offsetPercent: number;
  /**
   * Finished calls: duration share of the total. Calls with no recorded end: the remaining axis,
   * drawn as an uncertain range (the call may have ended anywhere in it), not as a duration.
   */
  widthPercent: number;
  /**
   * Finished calls whose measured intervals intersect this one, excluding the calls it is nested
   * in or contains. Zero-duration and unfinished calls never count: an empty interval runs
   * alongside nothing, and an unfinished call's end is unknown, so any overlap is unproven.
   */
  concurrentCount: number;
}

export interface Timeline {
  rows: TimelineRow[];
  /** Any two finished calls with positive durations overlapped, including nested ones. */
  hasOverlap: boolean;
}

function toPercent(ms: number, totalMs: number): number {
  if (totalMs <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (ms / totalMs) * 100));
}

/**
 * Lays out spans on one axis from 0 to the response total, in their recorded execution order.
 * Intervals are half-open, so a call that starts exactly when another ends is sequential.
 * An unfinished call has no recorded end, which does not prove it ran until the total, so it is
 * drawn as an uncertain range and left out of overlap.
 */
export function getProcessingTimeline(timing: ProcessingTiming): Timeline {
  const { spans, totalMs } = timing;
  const byId = new Map<string, ProcessingTimingSpan>();
  for (const span of spans) {
    byId.set(span.id, span);
  }

  const ancestors: Set<string>[] = [];
  /** Measured end for finished calls with a positive duration; undefined otherwise. */
  const ends: (number | undefined)[] = [];
  const rows: TimelineRow[] = [];

  for (const span of spans) {
    const chain = new Set<string>();
    let parentId = span.parentId;
    // Bounded by the span count, so a malformed cycle cannot loop forever.
    while (parentId !== undefined && !chain.has(parentId) && chain.size < spans.length) {
      chain.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
    ancestors.push(chain);

    const open = span.durationMs === undefined;
    const endMs = open ? undefined : span.startMs + (span.durationMs ?? 0);
    ends.push(endMs !== undefined && endMs > span.startMs ? endMs : undefined);

    const offsetPercent = toPercent(span.startMs, totalMs);
    rows.push({
      span,
      depth: Math.min(chain.size, MAX_TIMELINE_DEPTH),
      parent: span.parentId === undefined ? undefined : byId.get(span.parentId),
      endMs,
      offsetPercent,
      widthPercent: open
        ? 100 - offsetPercent
        : Math.min(100 - offsetPercent, toPercent(span.durationMs ?? 0, totalMs)),
      concurrentCount: 0,
    });
  }

  let hasOverlap = false;
  for (let i = 0; i < rows.length; i++) {
    const endA = ends[i];
    if (endA === undefined) {
      continue;
    }
    const a = rows[i].span;
    for (let j = i + 1; j < rows.length; j++) {
      const endB = ends[j];
      const b = rows[j].span;
      if (endB === undefined || !(a.startMs < endB && b.startMs < endA)) {
        continue;
      }
      hasOverlap = true;
      if (ancestors[i].has(b.id) || ancestors[j].has(a.id)) {
        continue;
      }
      rows[i].concurrentCount++;
      rows[j].concurrentCount++;
    }
  }

  return { rows, hasOverlap };
}
