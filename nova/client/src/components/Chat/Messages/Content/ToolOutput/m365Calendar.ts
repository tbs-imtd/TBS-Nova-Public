import { Constants } from 'librechat-data-provider';

export interface M365CalendarEvent {
  id: string;
  subject: string;
  bodyPreview?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  location?: { displayName?: string; locationUri?: string };
  isAllDay: boolean;
  isCancelled: boolean;
  showAs?: string;
  webLink?: string;
  onlineMeetingUrl?: string;
}

export interface M365CalendarView {
  effectiveToolName: string;
  events: M365CalendarEvent[];
  rangeStart?: string;
  rangeEnd?: string;
  timeZone?: string;
}

export function mergeM365CalendarViews(
  views: readonly M365CalendarView[],
): M365CalendarView | null {
  const latest = views[views.length - 1];
  if (!latest) {
    return null;
  }

  const events = new Map<string, M365CalendarEvent>();
  let rangeStart: string | undefined;
  let rangeEnd: string | undefined;
  let timeZone: string | undefined;

  for (const view of views) {
    if (view.rangeStart && (!rangeStart || view.rangeStart < rangeStart)) {
      rangeStart = view.rangeStart;
    }
    if (view.rangeEnd && (!rangeEnd || view.rangeEnd > rangeEnd)) {
      rangeEnd = view.rangeEnd;
    }
    timeZone = view.timeZone ?? timeZone;
    for (const event of view.events) {
      events.set(event.id, event);
    }
  }

  return {
    effectiveToolName: latest.effectiveToolName,
    events: [...events.values()].sort(
      (left, right) =>
        left.start.dateTime.localeCompare(right.start.dateTime) || left.id.localeCompare(right.id),
    ),
    rangeStart,
    rangeEnd,
    timeZone,
  };
}

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
interface JsonObject {
  [key: string]: JsonValue;
}

const CALENDAR_TOOL_NAMES = new Set([
  'classified-calendar-view',
  'list-calendar-events',
  'list-specific-calendar-events',
  'get-calendar-view',
  'get-specific-calendar-view',
  'list-shared-calendar-events',
  'get-shared-calendar-view',
  'get-group-calendar-view',
  'list-group-events',
  'list-calendar-events-delta',
  'list-calendar-view-delta',
]);

const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(value: string): JsonValue | null {
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    return null;
  }
}

function normalizeToolName(value: string): string {
  const delimiterIndex = value.indexOf(Constants.mcp_delimiter);
  const unqualified = delimiterIndex === -1 ? value : value.slice(0, delimiterIndex);
  return unqualified.trim().toLowerCase().replaceAll('_', '-');
}

function readString(object: JsonObject, key: string): string | undefined {
  const value = object[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function readObject(object: JsonObject, key: string): JsonObject | undefined {
  const value = object[key];
  if (isObject(value)) {
    return value;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  const parsed = parseJson(value);
  return parsed !== null && isObject(parsed) ? parsed : undefined;
}

function parseInput(input: string): JsonObject | null {
  const parsed = parseJson(input);
  if (parsed === null || !isObject(parsed)) {
    return null;
  }
  return parsed;
}

export function getEffectiveM365ToolName(functionName: string, input = ''): string | null {
  const direct = normalizeToolName(functionName);
  if (CALENDAR_TOOL_NAMES.has(direct)) {
    return direct;
  }
  if (direct !== 'execute-tool') {
    return null;
  }
  const parsedInput = parseInput(input);
  if (!parsedInput) {
    return null;
  }
  const discoveredName =
    readString(parsedInput, 'tool_name') ??
    readString(parsedInput, 'toolName') ??
    readString(parsedInput, 'name');
  if (!discoveredName) {
    return null;
  }
  const normalized = normalizeToolName(discoveredName);
  return CALENDAR_TOOL_NAMES.has(normalized) ? normalized : null;
}

function unwrapPayload(value: JsonValue, depth = 0): JsonValue | null {
  if (depth > 4) {
    return null;
  }
  if (Array.isArray(value)) {
    const textBlocks = value.filter(
      (entry): entry is JsonObject => isObject(entry) && typeof entry.text === 'string',
    );
    if (textBlocks.length === value.length && textBlocks.length > 0) {
      const joined = textBlocks.map((entry) => entry.text).join('\n');
      const parsed = parseJson(joined);
      return parsed === null ? null : unwrapPayload(parsed, depth + 1);
    }
    return value;
  }
  if (!isObject(value)) {
    return null;
  }
  const content = value.content;
  if (Array.isArray(content)) {
    return unwrapPayload(content, depth + 1);
  }
  for (const key of ['data', 'result']) {
    const nested = value[key];
    if (nested !== undefined && (Array.isArray(nested) || isObject(nested))) {
      const unwrapped = unwrapPayload(nested, depth + 1);
      if (unwrapped !== null) {
        return unwrapped;
      }
    }
  }
  return value;
}

function parseDateTime(
  value: JsonValue | undefined,
  fallbackTimeZone?: string,
): { dateTime: string; timeZone: string } | null {
  if (!isObject(value)) {
    return null;
  }
  const rawDateTime = readString(value, 'dateTime') ?? readString(value, 'date');
  const dateTime =
    rawDateTime && DATE_PATTERN.test(rawDateTime) ? `${rawDateTime}T00:00` : rawDateTime;
  const timeZone = readString(value, 'timeZone') ?? fallbackTimeZone;
  if (!dateTime || !timeZone || !DATE_TIME_PATTERN.test(dateTime)) {
    return null;
  }
  return { dateTime, timeZone };
}

function parseLocation(value: JsonValue | undefined): M365CalendarEvent['location'] {
  if (typeof value === 'string') {
    return value.trim() ? { displayName: value } : undefined;
  }
  if (!isObject(value)) {
    return undefined;
  }
  const displayName = readString(value, 'displayName');
  const locationUri = readString(value, 'locationUri');
  return displayName || locationUri ? { displayName, locationUri } : undefined;
}

function safeUrl(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function parseCalendarEvent(value: JsonValue, fallbackTimeZone?: string): M365CalendarEvent | null {
  if (!isObject(value)) {
    return null;
  }
  const id = readString(value, 'id');
  const start = parseDateTime(value.start, fallbackTimeZone);
  const end = parseDateTime(value.end, fallbackTimeZone);
  if (!id || !start || !end) {
    return null;
  }
  const onlineMeeting = isObject(value.onlineMeeting) ? value.onlineMeeting : undefined;
  return {
    id,
    subject: readString(value, 'subject') ?? '',
    bodyPreview: readString(value, 'bodyPreview'),
    start,
    end,
    location: parseLocation(value.location),
    isAllDay: value.isAllDay === true,
    isCancelled: value.isCancelled === true,
    showAs: readString(value, 'showAs'),
    webLink: safeUrl(readString(value, 'webLink')),
    onlineMeetingUrl: safeUrl(
      readString(value, 'onlineMeetingUrl') ??
        readString(value, 'joinWebUrl') ??
        (onlineMeeting ? readString(onlineMeeting, 'joinUrl') : undefined),
    ),
  };
}

function getEventArray(payload: JsonValue): JsonValue[] | null {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (!isObject(payload) || typeof payload.error === 'string') {
    return null;
  }
  if (Array.isArray(payload.value)) {
    return payload.value;
  }
  if (Array.isArray(payload.events)) {
    return payload.events;
  }
  return null;
}

function readRange(input: string): {
  rangeStart?: string;
  rangeEnd?: string;
  timeZone?: string;
} {
  const parsed = parseInput(input);
  if (!parsed) {
    return {};
  }
  const parameters =
    readObject(parsed, 'parameters') ??
    readObject(parsed, 'arguments') ??
    readObject(parsed, 'args') ??
    parsed;
  return {
    rangeStart:
      readString(parameters, 'startDateTime') ?? readString(parameters, 'start_date_time'),
    rangeEnd: readString(parameters, 'endDateTime') ?? readString(parameters, 'end_date_time'),
    timeZone: readString(parameters, 'timeZone') ?? readString(parameters, 'timezone'),
  };
}

export function parseM365CalendarView({
  functionName,
  input = '',
  output,
}: {
  functionName: string;
  input?: string;
  output: string;
}): M365CalendarView | null {
  const effectiveToolName = getEffectiveM365ToolName(functionName, input);
  if (!effectiveToolName) {
    return null;
  }
  const parsedOutput = parseJson(output.trim());
  if (parsedOutput === null) {
    return null;
  }
  const payload = unwrapPayload(parsedOutput);
  if (payload === null) {
    return null;
  }
  const rawEvents = getEventArray(payload);
  if (!rawEvents) {
    return null;
  }
  const range = readRange(input);
  const events: M365CalendarEvent[] = [];
  for (const rawEvent of rawEvents) {
    const event = parseCalendarEvent(rawEvent, range.timeZone);
    if (event) {
      events.push(event);
    }
  }
  if (rawEvents.length > 0 && events.length === 0) {
    return null;
  }
  const timeZone = range.timeZone ?? events.find((event) => event.start.timeZone)?.start.timeZone;
  return {
    effectiveToolName,
    events: events.sort(
      (left, right) =>
        left.start.dateTime.localeCompare(right.start.dateTime) || left.id.localeCompare(right.id),
    ),
    ...range,
    timeZone,
  };
}

export function isSuccessfulM365CalendarResult(
  functionName: string,
  input: string,
  output?: string | null,
): boolean {
  return (
    typeof output === 'string' && parseM365CalendarView({ functionName, input, output }) !== null
  );
}

export function isSafeM365CalendarUrl(value: string | undefined): boolean {
  return safeUrl(value) !== undefined;
}
