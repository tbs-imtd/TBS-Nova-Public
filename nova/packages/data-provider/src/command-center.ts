import { z } from 'zod';

export const commandCenterWidgetIds = [
  'yesterday',
  'actions',
  'inbrief',
  'calendar',
  'deadlines',
] as const;

export const commandCenterWidgetIdSchema = z.enum(commandCenterWidgetIds);
export type CommandCenterWidgetId = z.infer<typeof commandCenterWidgetIdSchema>;

export const COMMAND_CENTER_GRID_COLUMNS = 12;
export const COMMAND_CENTER_GRID_ROW_HEIGHT = 40;
export const COMMAND_CENTER_GRID_GAP = 16;
export const COMMAND_CENTER_GRID_MIN_WIDTH = 3;
export const COMMAND_CENTER_GRID_MIN_HEIGHT = 5;
export const COMMAND_CENTER_GRID_MAX_HEIGHT = 24;

export const commandCenterGridItemSchema = z
  .object({
    id: commandCenterWidgetIdSchema,
    x: z
      .number()
      .int()
      .min(0)
      .max(COMMAND_CENTER_GRID_COLUMNS - 1),
    y: z.number().int().min(0).max(255),
    w: z.number().int().min(COMMAND_CENTER_GRID_MIN_WIDTH).max(COMMAND_CENTER_GRID_COLUMNS),
    h: z.number().int().min(COMMAND_CENTER_GRID_MIN_HEIGHT).max(COMMAND_CENTER_GRID_MAX_HEIGHT),
  })
  .refine((item) => item.x + item.w <= COMMAND_CENTER_GRID_COLUMNS, {
    message: 'Widget must fit within the Command Center grid',
  });
export type CommandCenterGridItem = z.infer<typeof commandCenterGridItemSchema>;

function gridItemsOverlap(first: CommandCenterGridItem, second: CommandCenterGridItem): boolean {
  return (
    first.x < second.x + second.w &&
    first.x + first.w > second.x &&
    first.y < second.y + second.h &&
    first.y + first.h > second.y
  );
}

export const commandCenterPreferencesSchema = z
  .object({
    layout: z.array(commandCenterGridItemSchema).max(commandCenterWidgetIds.length),
    hidden: z.array(commandCenterWidgetIdSchema).max(commandCenterWidgetIds.length),
    widgetSettings: z
      .object({
        calendar: z.object({ calendarId: z.string().min(1).max(512).nullable() }),
      })
      .default({ calendar: { calendarId: null } }),
  })
  .superRefine((preferences, context) => {
    const ids = [...preferences.layout.map(({ id }) => id), ...preferences.hidden];
    if (ids.length !== commandCenterWidgetIds.length || new Set(ids).size !== ids.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Each Command Center widget must appear exactly once',
      });
    }
    for (let first = 0; first < preferences.layout.length; first += 1) {
      for (let second = first + 1; second < preferences.layout.length; second += 1) {
        if (gridItemsOverlap(preferences.layout[first], preferences.layout[second])) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Command Center widgets cannot overlap',
            path: ['layout', second],
          });
        }
      }
    }
  });

export type CommandCenterPreferences = z.infer<typeof commandCenterPreferencesSchema>;

export const defaultCommandCenterPreferences: CommandCenterPreferences = {
  layout: [
    { id: 'yesterday', x: 0, y: 0, w: 7, h: 5 },
    { id: 'calendar', x: 7, y: 0, w: 5, h: 14 },
    { id: 'actions', x: 0, y: 5, w: 7, h: 9 },
    { id: 'inbrief', x: 0, y: 14, w: 7, h: 8 },
    { id: 'deadlines', x: 7, y: 14, w: 5, h: 5 },
  ],
  hidden: [],
  widgetSettings: { calendar: { calendarId: null } },
};

export const localizedTextSchema = z.object({ en: z.string(), fr: z.string() });
export type LocalizedText = z.infer<typeof localizedTextSchema>;

export const commandCenterActionStatusSchema = z.enum([
  'open',
  'completed',
  'dismissed',
  'snoozed',
]);
export type CommandCenterActionStatus = z.infer<typeof commandCenterActionStatusSchema>;

export const commandCenterActionSchema = z.object({
  id: z.string(),
  title: localizedTextSchema,
  note: localizedTextSchema.optional(),
  status: commandCenterActionStatusSchema,
  dueAt: z.string().datetime().nullable(),
  snoozedUntil: z.string().datetime().nullable(),
  source: z.enum(['generated', 'manual']),
  sourceLabel: z.string().max(80).nullable(),
  createdAt: z.string().datetime(),
});
export type CommandCenterAction = z.infer<typeof commandCenterActionSchema>;

export const commandCenterCalendarEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  start: z.string().datetime(),
  end: z.string().datetime(),
  isAllDay: z.boolean(),
  isPrivate: z.boolean(),
  location: z.string().max(160).nullable(),
  joinUrl: z.string().url().nullable(),
  showAs: z.enum(['free', 'tentative', 'busy', 'oof', 'workingElsewhere', 'unknown']),
  responseStatus: z.enum([
    'none',
    'organizer',
    'tentativelyAccepted',
    'accepted',
    'declined',
    'notResponded',
  ]),
  isCancelled: z.boolean(),
  conflict: z.boolean(),
});
export type CommandCenterCalendarEvent = z.infer<typeof commandCenterCalendarEventSchema>;

export const commandCenterWorkingHoursSchema = z.object({
  daysOfWeek: z.array(z.string()),
  startTime: z.string(),
  endTime: z.string(),
  timeZone: z.string().nullable(),
});
export type CommandCenterWorkingHours = z.infer<typeof commandCenterWorkingHoursSchema>;

export const commandCenterCalendarSourceSchema = z.object({
  id: z.string().min(1).max(512),
  name: z.string().min(1).max(160),
  color: z.string().max(40).nullable(),
  isDefault: z.boolean(),
  canEdit: z.boolean(),
  ownerName: z.string().max(160).nullable(),
});
export type CommandCenterCalendarSource = z.infer<typeof commandCenterCalendarSourceSchema>;

export const commandCenterDeadlineSchema = z.object({
  id: z.string(),
  title: localizedTextSchema,
  dueAt: z.string().datetime(),
  sourceLabel: z.string().max(80).nullable(),
});
export type CommandCenterDeadline = z.infer<typeof commandCenterDeadlineSchema>;

export const commandCenterInBriefItemSchema = z.object({
  id: z.string(),
  title: localizedTextSchema,
  summary: localizedTextSchema,
  category: localizedTextSchema,
  publishedAt: z.string().datetime(),
  isMock: z.boolean(),
});
export type CommandCenterInBriefItem = z.infer<typeof commandCenterInBriefItemSchema>;

export const commandCenterConnectionStateSchema = z.enum([
  'connected',
  'connection_required',
  'refreshing',
]);
export const commandCenterConnectionReasonSchema = z.enum([
  'server_configuration_required',
  'reconnect_required',
  'user_consent_required',
]);

export const commandCenterJobStatusSchema = z.enum([
  'queued',
  'running',
  'succeeded',
  'retry',
  'dead_letter',
  'cancelled',
]);
export type CommandCenterJobStatus = z.infer<typeof commandCenterJobStatusSchema>;

export const commandCenterJobResponseSchema = z.object({
  id: z.string(),
  type: z.enum(['daily_refresh', 'calendar_refresh']),
  status: commandCenterJobStatusSchema,
  attempts: z.number().int().nonnegative(),
  failureCode: z.string().nullable(),
  availableAt: z.string().datetime(),
  completedAt: z.string().datetime().nullable(),
});
export type CommandCenterJobResponse = z.infer<typeof commandCenterJobResponseSchema>;

export const commandCenterResponseSchema = z.object({
  date: z.string().date(),
  firstName: z.string(),
  connectionState: commandCenterConnectionStateSchema,
  connectionReason: commandCenterConnectionReasonSchema.nullable(),
  preferences: commandCenterPreferencesSchema,
  yesterday: localizedTextSchema.nullable(),
  yesterdayMetrics: z.array(localizedTextSchema),
  actions: z.array(commandCenterActionSchema),
  calendar: z.array(commandCenterCalendarEventSchema),
  calendarWorkingHours: commandCenterWorkingHoursSchema.nullable(),
  deadlines: z.array(commandCenterDeadlineSchema),
  inBrief: z.array(commandCenterInBriefItemSchema),
  generatedAt: z.string().datetime().nullable(),
  calendarUpdatedAt: z.string().datetime().nullable(),
  latestDailyJob: commandCenterJobResponseSchema.nullable(),
});
export type CommandCenterResponse = z.infer<typeof commandCenterResponseSchema>;

export const commandCenterActionCreateSchema = z.object({
  title: z.string().trim().min(1).max(240),
  note: z.string().trim().max(1000).optional(),
  dueAt: z.string().datetime().nullable().optional(),
});
export type CommandCenterActionCreate = z.infer<typeof commandCenterActionCreateSchema>;

export const commandCenterActionPatchSchema = z
  .object({
    status: commandCenterActionStatusSchema.optional(),
    dueAt: z.string().datetime().nullable().optional(),
    snoozedUntil: z.string().datetime().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export type CommandCenterActionPatch = z.infer<typeof commandCenterActionPatchSchema>;

export interface CommandCenterBriefResponse {
  endpoint: 'agents';
  agentId: string;
  prompt: string;
}
