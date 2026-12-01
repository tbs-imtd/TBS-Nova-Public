import type { ProcessingTiming, ProcessingTimingSpan } from 'librechat-data-provider';
import { getProcessingTimeline } from '../timeline';

function span(
  id: string,
  startMs: number,
  durationMs: number | undefined,
  patch: Partial<ProcessingTimingSpan> = {},
): ProcessingTimingSpan {
  return {
    id,
    category: 'model',
    startMs,
    ...(durationMs === undefined ? {} : { durationMs }),
    attempt: 1,
    outcome: durationMs === undefined ? 'incomplete' : 'success',
    ...patch,
  };
}

function timeline(totalMs: number, spans: ProcessingTimingSpan[]) {
  const timing: ProcessingTiming = {
    version: 1,
    totalMs,
    status: 'completed',
    mode: 'response',
    complete: true,
    droppedSpans: 0,
    spans,
  };
  return getProcessingTimeline(timing);
}

describe('getProcessingTimeline', () => {
  it('positions every row on the same 0-to-total axis', () => {
    const { rows } = timeline(2_000, [span('s1', 0, 500), span('s2', 1_500, 500)]);
    expect(rows.map((row) => [row.offsetPercent, row.widthPercent, row.endMs])).toEqual([
      [0, 25, 500],
      [75, 25, 2_000],
    ]);
  });

  it('keeps sequential calls and gaps apart, including calls that touch', () => {
    const result = timeline(1_000, [span('s1', 0, 300), span('s2', 300, 200), span('s3', 800, 0)]);
    expect(result.hasOverlap).toBe(false);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([0, 0, 0]);
    // The 300 ms gap between s2 and s3 stays visible on the axis.
    expect(result.rows[1].offsetPercent + result.rows[1].widthPercent).toBe(50);
    expect(result.rows[2].offsetPercent).toBe(80);
  });

  it('counts calls that ran at the same time without asserting a relationship', () => {
    const result = timeline(1_000, [
      span('s1', 0, 600),
      span('s2', 100, 200),
      span('s3', 500, 400),
    ]);
    expect(result.hasOverlap).toBe(true);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([2, 1, 1]);
  });

  it('marks measured containment separately from concurrency', () => {
    const result = timeline(1_000, [
      span('s1', 0, 900),
      span('s2', 50, 100, { category: 'guardrail', parentId: 's1', stage: 'input' }),
      span('s3', 60, 20, { category: 'guardrail', parentId: 's2', stage: 'input' }),
      span('s4', 100, 100, { category: 'tool' }),
    ]);
    expect(result.hasOverlap).toBe(true);
    expect(result.rows.map((row) => [row.depth, row.parent?.id])).toEqual([
      [0, undefined],
      [1, 's1'],
      [2, 's2'],
      [0, undefined],
    ]);
    // s4 overlaps s1 and s2 in time but is not nested in either; s3 ends before s4 starts.
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([1, 1, 0, 2]);
  });

  it('does not invent an end or an overlap for unfinished calls', () => {
    const result = timeline(1_000, [span('s1', 400, undefined), span('s2', 900, 50)]);
    expect(result.rows[0].endMs).toBeUndefined();
    // No end was recorded: the uncertain range reaches the end of the axis.
    expect(result.rows[0].offsetPercent).toBe(40);
    expect(result.rows[0].widthPercent).toBe(60);
    // s1 may have ended before s2 started, so no overlap is claimed.
    expect(result.hasOverlap).toBe(false);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([0, 0]);
  });

  it('never counts a zero-duration call inside a longer call as concurrent', () => {
    const result = timeline(1_000, [span('s1', 0, 100), span('s2', 50, 0)]);
    expect(result.hasOverlap).toBe(false);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([0, 0]);
    // The tick and its start/end stay in place.
    expect(result.rows[1]).toMatchObject({ offsetPercent: 5, widthPercent: 0, endMs: 50 });
  });

  it('never counts zero-duration calls at the same instant as concurrent', () => {
    const result = timeline(1_000, [span('s1', 200, 0), span('s2', 200, 0)]);
    expect(result.hasOverlap).toBe(false);
    expect(result.rows.map((row) => [row.offsetPercent, row.endMs, row.concurrentCount])).toEqual([
      [20, 200, 0],
      [20, 200, 0],
    ]);
  });

  it('treats calls rounded to 0 ms as empty but keeps tiny positive calls', () => {
    // Durations arrive rounded to whole milliseconds; a sub-millisecond call rounds to 0.
    const result = timeline(1_000_000, [
      span('s1', 0, 1_000),
      span('s2', 500, 0),
      span('s3', 600, 1),
    ]);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([1, 0, 1]);
    expect(result.rows[2].widthPercent).toBeGreaterThan(0);
    expect(result.rows[2].widthPercent).toBeLessThan(0.001);
  });

  it('handles a zero total and zero-duration calls without dividing by zero', () => {
    const result = timeline(0, [span('s1', 0, 0), span('s2', 0, 0), span('s3', 0, undefined)]);
    expect(result.rows.map((row) => [row.offsetPercent, row.widthPercent, row.endMs])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [0, 100, undefined],
    ]);
    expect(result.hasOverlap).toBe(false);
    expect(result.rows.map((row) => row.concurrentCount)).toEqual([0, 0, 0]);
  });

  it('caps indentation for deeply nested calls', () => {
    const spans = Array.from({ length: 6 }, (_, index) =>
      span(`s${index + 1}`, index, 10, index === 0 ? {} : { parentId: `s${index}` }),
    );
    expect(timeline(100, spans).rows.map((row) => row.depth)).toEqual([0, 1, 2, 3, 3, 3]);
  });
});
