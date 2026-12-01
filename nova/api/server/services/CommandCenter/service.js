const {
  defaultCommandCenterPreferences,
  commandCenterPreferencesSchema,
  commandCenterActionCreateSchema,
  commandCenterActionPatchSchema,
  commandCenterCalendarSourceSchema,
} = require('librechat-data-provider');
const mongoose = require('mongoose');
const {
  CommandCenterAction,
  CommandCenterCredential,
  CommandCenterJob,
  CommandCenterPreference,
  CommandCenterSnapshot,
} = require('~/db/models');
const { enqueueManualDailyJob, cancelUserJobs } = require('./queue');
const { refreshCalendarSnapshot } = require('./processor');
const { requestM365 } = require('./m365');

const SNAPSHOT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const COMPLETED_ACTION_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const GRID_ROW_HEIGHT = 40;

function getConnectionReason(credential) {
  if (credential?.state === 'connected') return null;
  const configured = [
    process.env.COMMAND_CENTER_DELEGATED_SCOPES,
    process.env.COMMAND_CENTER_USER_ASSERTION_SCOPE,
    process.env.COMMAND_CENTER_M365_URL,
    process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID,
  ].every((value) => Boolean(value?.trim()));
  if (!configured) return 'server_configuration_required';
  return credential?.state === 'reconnect_required'
    ? 'reconnect_required'
    : 'user_consent_required';
}

function getOwner(req) {
  const tenantId = req.user?.tenantId || req.user?.entraTenantId;
  const userId = req.user?.id;
  if (!tenantId || !userId) {
    const error = new Error('Verified tenant context is required');
    error.code = 'COMMAND_CENTER_TENANT_REQUIRED';
    error.status = userId ? 403 : 401;
    throw error;
  }
  return { tenantId, userId };
}

function assertLocalDate(value) {
  const date =
    typeof value === 'string' && DATE_PATTERN.test(value)
      ? new Date(`${value}T00:00:00.000Z`)
      : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    const error = new Error('Invalid date');
    error.status = 400;
    throw error;
  }
  return value;
}

function assertObjectId(value) {
  if (!mongoose.isObjectIdOrHexString(value)) {
    const error = new Error('Invalid identifier');
    error.status = 400;
    throw error;
  }
  return value;
}

function serializeLocalized(value) {
  return value ? { en: value.en, fr: value.fr } : null;
}

function serializeAction(action) {
  return {
    id: action._id.toString(),
    title: serializeLocalized(action.title),
    note: serializeLocalized(action.note) ?? undefined,
    status: action.status,
    dueAt: action.dueAt?.toISOString() ?? null,
    snoozedUntil: action.snoozedUntil?.toISOString() ?? null,
    source: action.source,
    sourceLabel: action.sourceLabel ?? null,
    createdAt: action.createdAt.toISOString(),
  };
}

function serializeJob(job) {
  if (!job) return null;
  return {
    id: job._id.toString(),
    type: job.type,
    status: job.status,
    attempts: job.attempts,
    failureCode: job.failureCode ?? null,
    availableAt: job.availableAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}

function legacyHeightRows(heights, id, fallback) {
  if (!heights) return fallback;
  const value = heights instanceof Map ? heights.get(id) : heights[id];
  if (!Number.isFinite(value)) return fallback;
  return Math.min(24, Math.max(5, Math.ceil(value / GRID_ROW_HEIGHT)));
}

function migrateLegacyPreferences(preference) {
  if (Array.isArray(preference?.layout)) {
    return {
      layout: preference.layout.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
      hidden: preference.hidden ?? [],
      widgetSettings: preference.widgetSettings ?? defaultCommandCenterPreferences.widgetSettings,
    };
  }
  if (!preference) return defaultCommandCenterPreferences;
  if (!Array.isArray(preference.left) && !Array.isArray(preference.right)) {
    return preference.hidden?.length === 5
      ? {
          layout: [],
          hidden: preference.hidden,
          widgetSettings: defaultCommandCenterPreferences.widgetSettings,
        }
      : defaultCommandCenterPreferences;
  }

  const defaults = new Map(defaultCommandCenterPreferences.layout.map((item) => [item.id, item]));
  const buildColumn = (ids, x, width) => {
    let y = 0;
    return (ids ?? []).map((id) => {
      const fallback = defaults.get(id)?.h ?? 5;
      const item = { id, x, y, w: width, h: legacyHeightRows(preference.heights, id, fallback) };
      y += item.h;
      return item;
    });
  };
  return {
    layout: [...buildColumn(preference.left, 0, 7), ...buildColumn(preference.right, 7, 5)],
    hidden: preference.hidden ?? [],
    widgetSettings: preference.widgetSettings ?? defaultCommandCenterPreferences.widgetSettings,
  };
}

async function getCalendarSources(req, localDate) {
  const owner = getOwner(req);
  const date = assertLocalDate(localDate);
  const user = await getConnectedUser(req, owner);
  const result = await requestM365(user, date, '/internal/command-center/calendars');
  return commandCenterCalendarSourceSchema.array().parse(result.calendars);
}

async function getConnectedUser(req, owner) {
  const credential = await CommandCenterCredential.findOne({
    tenantId: owner.tenantId,
    user: owner.userId,
    state: 'connected',
  })
    .select('entraTenantId entraUserId')
    .lean();
  if (!credential) {
    const error = new Error('Microsoft 365 connection required');
    error.status = 409;
    error.code = 'M365_RECONNECT_REQUIRED';
    throw error;
  }
  const entraUserMatches =
    !req.user.idOnTheSource || req.user.idOnTheSource === credential.entraUserId;
  if (!entraUserMatches || credential.entraTenantId !== req.user.entraTenantId) {
    const error = new Error('Microsoft 365 identity mismatch');
    error.status = 403;
    error.code = 'M365_IDENTITY_MISMATCH';
    throw error;
  }
  const user = {
    ...req.user,
    _id: owner.userId,
    id: req.user.id || owner.userId,
    tenantId: owner.tenantId,
    entraTenantId: credential.entraTenantId,
    idOnTheSource: credential.entraUserId,
  };
  return user;
}

function serializeSnapshot(snapshot) {
  if (!snapshot) {
    return {
      yesterday: null,
      yesterdayMetrics: [],
      calendar: [],
      calendarWorkingHours: null,
      deadlines: [],
      inBrief: [],
      generatedAt: null,
      calendarUpdatedAt: null,
    };
  }
  return {
    yesterday: serializeLocalized(snapshot.yesterday),
    yesterdayMetrics: snapshot.yesterdayMetrics.map(serializeLocalized),
    calendar: snapshot.calendar.map((event) => ({
      id: event.id,
      title: event.isPrivate ? 'Private appointment / Rendez-vous privé' : event.title,
      start: event.start.toISOString(),
      end: event.end.toISOString(),
      isAllDay: event.isAllDay,
      isPrivate: event.isPrivate,
      location: event.isPrivate ? null : (event.location ?? null),
      joinUrl: event.isPrivate ? null : (event.joinUrl ?? null),
      showAs: event.showAs ?? 'busy',
      responseStatus: event.responseStatus ?? 'none',
      isCancelled: event.isCancelled ?? false,
      conflict: event.conflict,
    })),
    calendarWorkingHours: snapshot.calendarWorkingHours
      ? {
          daysOfWeek: snapshot.calendarWorkingHours.daysOfWeek,
          startTime: snapshot.calendarWorkingHours.startTime,
          endTime: snapshot.calendarWorkingHours.endTime,
          timeZone: snapshot.calendarWorkingHours.timeZone ?? null,
        }
      : null,
    deadlines: snapshot.deadlines.map((deadline) => ({
      id: deadline.id,
      title: serializeLocalized(deadline.title),
      dueAt: deadline.dueAt.toISOString(),
      sourceLabel: deadline.sourceLabel ?? null,
    })),
    inBrief: snapshot.inBrief.map((item) => ({
      id: item.id,
      title: serializeLocalized(item.title),
      summary: serializeLocalized(item.summary),
      category: serializeLocalized(item.category),
      publishedAt: item.publishedAt.toISOString(),
      isMock: item.isMock,
    })),
    generatedAt: snapshot.generatedAt?.toISOString() ?? null,
    calendarUpdatedAt: snapshot.calendarUpdatedAt?.toISOString() ?? null,
  };
}

async function getDashboard(req, localDate) {
  const { tenantId, userId } = getOwner(req);
  const date = assertLocalDate(localDate);
  const [credential, preference, snapshot, actions, latestDailyJob] = await Promise.all([
    CommandCenterCredential.findOne({ tenantId, user: userId }).select('state').lean(),
    CommandCenterPreference.findOne({ tenantId, user: userId }).lean(),
    CommandCenterSnapshot.findOne({ tenantId, user: userId, localDate: date }).lean(),
    CommandCenterAction.find({
      tenantId,
      user: userId,
      status: { $in: ['open', 'snoozed'] },
      $or: [{ snoozedUntil: { $exists: false } }, { snoozedUntil: { $lte: new Date() } }],
    })
      .sort({ dueAt: 1, createdAt: 1 })
      .lean(),
    CommandCenterJob.findOne({
      tenantId,
      user: userId,
      localDate: date,
      type: 'daily_refresh',
    })
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  return {
    date,
    firstName: (req.user.name || req.user.username || '')
      .trim()
      .split('@')[0]
      .split(/[.\s_-]+/)[0],
    connectionState: credential?.state === 'connected' ? 'connected' : 'connection_required',
    connectionReason: getConnectionReason(credential),
    preferences: migrateLegacyPreferences(preference),
    ...serializeSnapshot(snapshot),
    actions: actions.map(serializeAction),
    latestDailyJob: serializeJob(latestDailyJob),
  };
}

async function updatePreferences(req, payload) {
  const owner = getOwner(req);
  const parsed = commandCenterPreferencesSchema.safeParse(payload);
  if (!parsed.success) {
    const error = new Error('Each widget must appear exactly once');
    error.status = 400;
    throw error;
  }
  const preferences = parsed.data;
  await CommandCenterPreference.findOneAndUpdate(
    { tenantId: owner.tenantId, user: owner.userId },
    {
      $set: preferences,
      $unset: { left: 1, right: 1, heights: 1 },
      $inc: { revision: 1 },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return preferences;
}

async function resetPreferences(req) {
  const owner = getOwner(req);
  await CommandCenterPreference.findOneAndUpdate(
    { tenantId: owner.tenantId, user: owner.userId },
    {
      $set: defaultCommandCenterPreferences,
      $unset: { left: 1, right: 1, heights: 1 },
      $inc: { revision: 1 },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return defaultCommandCenterPreferences;
}

async function createAction(req, payload) {
  const owner = getOwner(req);
  const input = commandCenterActionCreateSchema.parse(payload);
  const action = await CommandCenterAction.create({
    ...owner,
    user: owner.userId,
    title: { en: input.title, fr: input.title },
    note: input.note ? { en: input.note, fr: input.note } : undefined,
    dueAt: input.dueAt ? new Date(input.dueAt) : undefined,
    source: 'manual',
    status: 'open',
  });
  return serializeAction(action);
}

async function updateAction(req, actionId, payload) {
  const owner = getOwner(req);
  const input = commandCenterActionPatchSchema.parse(payload);
  const now = new Date();
  const action = await CommandCenterAction.findOneAndUpdate(
    { _id: assertObjectId(actionId), tenantId: owner.tenantId, user: owner.userId },
    {
      $set: {
        ...input,
        ...(input.dueAt !== undefined && { dueAt: input.dueAt ? new Date(input.dueAt) : null }),
        ...(input.snoozedUntil !== undefined && {
          snoozedUntil: input.snoozedUntil ? new Date(input.snoozedUntil) : null,
        }),
        ...(input.status === 'completed' && {
          completedAt: now,
          expiresAt: new Date(now.getTime() + COMPLETED_ACTION_RETENTION_MS),
        }),
      },
    },
    { new: true, runValidators: true },
  );
  if (!action) {
    const error = new Error('Action not found');
    error.status = 404;
    throw error;
  }
  return serializeAction(action);
}

async function refreshCalendar(req, localDate) {
  const owner = getOwner(req);
  const date = assertLocalDate(localDate);
  const [user, preference] = await Promise.all([
    getConnectedUser(req, owner),
    CommandCenterPreference.findOne({ tenantId: owner.tenantId, user: owner.userId })
      .select('widgetSettings.calendar.calendarId')
      .lean(),
  ]);
  await refreshCalendarSnapshot({
    tenantId: owner.tenantId,
    userId: owner.userId,
    user,
    calendarId: preference?.widgetSettings?.calendar?.calendarId,
    localDate: date,
  });
  return getDashboard(req, date);
}

async function enqueueDailyRefresh(req, localDate) {
  const owner = getOwner(req);
  const date = assertLocalDate(localDate);
  const credential = await CommandCenterCredential.exists({
    tenantId: owner.tenantId,
    user: owner.userId,
    state: 'connected',
  });
  if (!credential) {
    const error = new Error('Microsoft 365 connection required');
    error.status = 409;
    error.code = 'M365_RECONNECT_REQUIRED';
    throw error;
  }
  return enqueueManualDailyJob({
    ...owner,
    localDate: date,
  });
}

async function getJob(req, id) {
  const owner = getOwner(req);
  const job = await CommandCenterJob.findOne({
    _id: assertObjectId(id),
    tenantId: owner.tenantId,
    user: owner.userId,
  }).lean();
  if (!job) {
    const error = new Error('Job not found');
    error.status = 404;
    throw error;
  }
  return serializeJob(job);
}

async function disconnectM365(req) {
  const owner = getOwner(req);
  await Promise.all([
    CommandCenterCredential.deleteOne({ tenantId: owner.tenantId, user: owner.userId }),
    cancelUserJobs(owner.tenantId, owner.userId),
  ]);
}

function createBrief(dashboard, language) {
  const isFrench = language === 'fr';
  const text = (value) => value[language];
  const actionLines = dashboard.actions.map((action) => `- ${text(action.title)}`).join('\n');
  const deadlineLines = dashboard.deadlines
    .map((deadline) => `- ${text(deadline.title)} (${deadline.dueAt})`)
    .join('\n');
  return {
    endpoint: 'agents',
    agentId: 'agent_NOVA_PROTECTED_B_v1_2026',
    prompt: isFrench
      ? `Présente-moi un briefing pour aujourd'hui à partir de ce contexte Protégé B du Centre de commandement. Vérifie les priorités, relève les conflits et propose un plan concis.\n\nHier :\n${dashboard.yesterday?.fr || 'Aucun résumé disponible.'}\n\nMesures à prendre :\n${actionLines || '- Aucune'}\n\nÉchéances :\n${deadlineLines || '- Aucune'}`
      : `Brief me on today using this Protected B Command Center context. Verify priorities, identify conflicts, and propose a concise plan.\n\nYesterday:\n${dashboard.yesterday?.en || 'No summary available.'}\n\nActions:\n${actionLines || '- None'}\n\nDeadlines:\n${deadlineLines || '- None'}`,
  };
}

module.exports = {
  SNAPSHOT_RETENTION_MS,
  getDashboard,
  updatePreferences,
  resetPreferences,
  createAction,
  updateAction,
  enqueueDailyRefresh,
  refreshCalendar,
  getCalendarSources,
  getJob,
  disconnectM365,
  createBrief,
  migrateLegacyPreferences,
};
