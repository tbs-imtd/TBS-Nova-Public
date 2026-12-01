import { z } from 'zod';

export const monitoringRuleSchema = z.enum([
  'self_harm',
  'violence',
  'harmful_assistance',
  'jailbreak',
  'hate',
  'sexual',
  'azure_content_filter',
]);
const count = z.number().int().nonnegative();
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });
/** Reports interpret dates and times as America/Toronto wall-clock values, including DST. */
export const GUARDRAIL_REPORT_TIME_ZONE = 'America/Toronto';
const easternParts = new Intl.DateTimeFormat('en-US', {
  timeZone: GUARDRAIL_REPORT_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** Milliseconds to add to a UTC instant to obtain Eastern wall-clock time at that instant. */
function easternOffset(instant: number): number {
  const parts: Record<string, number> = {};
  for (const part of easternParts.formatToParts(new Date(instant))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const wall = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/** Which instant a repeated fall-back wall-clock minute denotes: daylight (earlier) or standard. */
export const guardrailTimeOccurrenceSchema = z.enum(['earlier', 'later']);
export type GuardrailTimeOccurrence = z.infer<typeof guardrailTimeOccurrenceSchema>;
const DAY = 86400000;

/**
 * Converts a real Eastern minute to UTC. Skipped spring-forward minutes return null. A minute
 * repeated at fall-back resolves to its earlier (daylight-time) instant unless `later` is asked.
 */
export function easternWallTimeToUtc(
  date: string,
  time: string,
  occurrence: GuardrailTimeOccurrence = 'earlier',
): Date | null {
  const wall = Date.parse(`${date}T${time}:00.000Z`);
  if (!Number.isFinite(wall)) return null;
  // Toronto transitions are months apart, so the offsets a day either side are the only
  // candidates. Daylight time has the larger offset and therefore the earlier instant.
  const offsets = [easternOffset(wall - DAY), easternOffset(wall + DAY)].sort((a, b) => b - a);
  const instants = offsets
    .map((offset) => ({ offset, instant: wall - offset }))
    .filter(({ offset, instant }) => easternOffset(instant) === offset)
    .map(({ instant }) => instant);
  const instant = occurrence === 'later' ? instants.at(-1) : instants[0];
  return instant === undefined ? null : new Date(instant);
}

/** True when an Eastern minute occurs twice because clocks fall back at its date. */
export function isRepeatedEasternWallTime(date: string, time: string): boolean {
  const earlier = easternWallTimeToUtc(date, time);
  const later = easternWallTimeToUtc(date, time, 'later');
  return earlier !== null && later !== null && earlier.getTime() !== later.getTime();
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const search = z
  .string()
  .trim()
  .max(100)
  .transform((value) => value || undefined);
const window = {
  from: date,
  to: date,
  /** Inclusive Eastern start minute; defaults to 00:00. */
  fromTime: time.optional(),
  /** Inclusive Eastern end minute; defaults to 23:59. */
  toTime: time.optional(),
  /** Selects the standard-time instant when the start minute repeats at fall-back. */
  fromOccurrence: guardrailTimeOccurrenceSchema.optional(),
  /** Selects the standard-time instant when the end minute repeats at fall-back. */
  toOccurrence: guardrailTimeOccurrenceSchema.optional(),
  rule: monitoringRuleSchema.optional(),
  // A name cursor can contain up to 200 Unicode code points before JSON and base64 encoding.
  cursor: z.string().max(4096).optional(),
};
function isValidWindow({
  from,
  to,
  fromTime = '00:00',
  toTime = '23:59',
  fromOccurrence,
  toOccurrence,
}: {
  from: string;
  to: string;
  fromTime?: string;
  toTime?: string;
  fromOccurrence?: GuardrailTimeOccurrence;
  toOccurrence?: GuardrailTimeOccurrence;
}) {
  const days = (Date.parse(to) - Date.parse(from)) / DAY;
  if (
    days < 0 ||
    days >= 366 ||
    !time.safeParse(fromTime).success ||
    !time.safeParse(toTime).success
  ) {
    return false;
  }
  const start = easternWallTimeToUtc(from, fromTime, fromOccurrence);
  const end = easternWallTimeToUtc(to, toTime, toOccurrence);
  return start !== null && end !== null && start <= end;
}
export const guardrailUserSortSchema = z.enum([
  'blocks_desc',
  'blocks_asc',
  'name_asc',
  'name_desc',
  'latest_desc',
  'latest_asc',
]);
export const guardrailEventSortSchema = z.enum(['newest', 'oldest']);
export const guardrailMonitoringQuerySchema = z
  .object({
    ...window,
    period: z.enum(['day', 'month']).default('day'),
    sort: guardrailUserSortSchema.default('blocks_desc'),
    /** Case-insensitive user name substring or exact user ID; filters the user roster only. */
    search: search.optional(),
  })
  .strict()
  .refine(isValidWindow);
export const guardrailEventsQuerySchema = z
  .object({
    ...window,
    userId: z.string().min(1).max(128),
    sort: guardrailEventSortSchema.default('newest'),
  })
  .strict()
  .refine(isValidWindow);
export const guardrailMonitoringResponseSchema = z
  .object({
    totalBlocks: count,
    totalUsers: count,
    trend: z.array(z.object({ date: z.string(), count }).strict()).max(366),
    rules: z.array(z.object({ rule: monitoringRuleSchema, count }).strict()).max(7),
    users: z
      .array(
        z
          .object({
            userId: z.string(),
            name: z.string().nullable(),
            count,
            latestBlockAt: z.string().datetime(),
          })
          .strict(),
      )
      .max(25),
    nextCursor: z.string().nullable(),
  })
  .strict();
export const guardrailEventsResponseSchema = z
  .object({
    /** User totals for all rules in the date range, independent of event filtering/pagination. */
    totalBlocks: count,
    rules: z.array(z.object({ rule: monitoringRuleSchema, count }).strict()).max(7),
    events: z
      .array(
        z
          .object({
            occurredAt: z.string().datetime(),
            rules: z.array(monitoringRuleSchema).max(7),
          })
          .strict(),
      )
      .max(25),
    nextCursor: z.string().nullable(),
  })
  .strict();

export type GuardrailMonitoringParams = z.input<typeof guardrailMonitoringQuerySchema>;
export type GuardrailEventsParams = z.input<typeof guardrailEventsQuerySchema>;
export type GuardrailMonitoringResponse = z.infer<typeof guardrailMonitoringResponseSchema>;
export type GuardrailEventsResponse = z.infer<typeof guardrailEventsResponseSchema>;
export type MonitoringRule = z.infer<typeof monitoringRuleSchema>;
export type GuardrailUserSort = z.infer<typeof guardrailUserSortSchema>;
export type GuardrailEventSort = z.infer<typeof guardrailEventSortSchema>;
