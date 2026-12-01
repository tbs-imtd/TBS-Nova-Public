const ResearchRun = require('~/models/ResearchRun');

function normalizeUserId(value) {
  return value?.toString?.() ?? String(value || '');
}

function isActiveResearchStatus(status) {
  return status === 'queued' || status === 'running';
}

function serializeResearchRun(run) {
  if (!run) {
    return null;
  }

  return {
    id: run.runId,
    userId: normalizeUserId(run.user),
    status: run.status,
    conversationId: run.conversationId,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    requestMessageId: run.requestMessageId,
    responseMessageId: run.responseMessageId,
    events: run.events ?? [],
    result: run.result ?? undefined,
    metadata: run.metadata ?? undefined,
    error: run.error ?? undefined,
  };
}

function buildResearchRunUpdate(run) {
  const active = isActiveResearchStatus(run.status);
  return {
    user: run.userId,
    conversationId: run.conversationId,
    status: run.status,
    active,
    ...(active ? {} : { activeUserSlot: null, activeOrgSlot: null }),
    ...(run.startedAt !== undefined ? { startedAt: run.startedAt } : {}),
    ...(run.completedAt !== undefined ? { completedAt: run.completedAt } : {}),
    ...(run.requestMessageId !== undefined ? { requestMessageId: run.requestMessageId } : {}),
    ...(run.responseMessageId !== undefined ? { responseMessageId: run.responseMessageId } : {}),
    ...(run.result !== undefined ? { result: run.result } : {}),
    ...(run.metadata !== undefined ? { metadata: run.metadata } : {}),
    ...(run.error !== undefined ? { error: run.error } : {}),
  };
}

async function saveResearchRun(run) {
  const update = buildResearchRunUpdate(run);

  const saved = await ResearchRun.findOneAndUpdate(
    { runId: run.id },
    { $set: update },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    },
  ).lean();

  return serializeResearchRun(saved);
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

function createActiveRunLimitError({ scope, activeRuns, maxActiveRuns }) {
  const scopeText = scope === 'organization' ? ' for this organization' : ' for this user';
  const code =
    scope === 'organization'
      ? 'deep_research_org_active_run_limit'
      : 'deep_research_active_run_limit';
  const error = new Error(
    `Deep Research already has ${activeRuns} active run${activeRuns === 1 ? '' : 's'}${scopeText}.`,
  );
  error.statusCode = 429;
  error.code = code;
  error.metadata =
    scope === 'organization'
      ? { activeOrgRuns: activeRuns, maxActiveOrgRuns: maxActiveRuns }
      : { activeRuns, maxActiveRuns };
  return error;
}

async function reserveResearchRun({
  run,
  organizationId,
  maxActiveRuns,
  maxActiveOrgRuns,
  expireBefore,
}) {
  if (expireBefore) {
    await expireStaleResearchRunsForUser(run.userId, expireBefore);
    if (organizationId) {
      await expireStaleResearchRunsForOrg(organizationId, expireBefore);
    }
  }

  const userSlotCount = Math.max(1, Number(maxActiveRuns) || 1);
  const orgSlotCount = organizationId ? Math.max(1, Number(maxActiveOrgRuns) || 1) : 1;
  const update = buildResearchRunUpdate({ ...run, status: 'queued' });

  for (let activeUserSlot = 0; activeUserSlot < userSlotCount; activeUserSlot += 1) {
    for (let activeOrgSlot = 0; activeOrgSlot < orgSlotCount; activeOrgSlot += 1) {
      try {
        const saved = await ResearchRun.create({
          runId: run.id,
          ...update,
          active: true,
          activeUserSlot,
          ...(organizationId ? { activeOrgSlot } : {}),
        });
        return serializeResearchRun(saved);
      } catch (error) {
        if (!isDuplicateKeyError(error) || error?.keyPattern?.runId) {
          throw error;
        }
      }
    }
  }

  if (organizationId) {
    const activeOrgRuns = await countActiveResearchRunsForOrg(organizationId);
    if (activeOrgRuns >= orgSlotCount) {
      throw createActiveRunLimitError({
        scope: 'organization',
        activeRuns: activeOrgRuns,
        maxActiveRuns: orgSlotCount,
      });
    }
  }

  const activeRuns = await countActiveResearchRunsForUser(run.userId);
  throw createActiveRunLimitError({
    scope: 'user',
    activeRuns,
    maxActiveRuns: userSlotCount,
  });
}

async function appendResearchRunEvent(runId, event) {
  await ResearchRun.updateOne(
    { runId },
    {
      $push: { events: event },
    },
  );
}

async function getResearchRun(runId) {
  return serializeResearchRun(await ResearchRun.findOne({ runId }).lean());
}

async function getResearchRunForResponseMessage({ userId, responseMessageId }) {
  return serializeResearchRun(
    await ResearchRun.findOne({
      user: userId,
      responseMessageId,
    })
      .sort({ startedAt: -1, createdAt: -1 })
      .lean(),
  );
}

async function getLatestResearchRunForConversation({ userId, conversationId }) {
  return serializeResearchRun(
    await ResearchRun.findOne({
      user: userId,
      conversationId,
    })
      .sort({ startedAt: -1, createdAt: -1 })
      .lean(),
  );
}

async function countActiveResearchRunsForUser(userId) {
  return ResearchRun.countDocuments({
    user: userId,
    status: { $in: ['queued', 'running'] },
  });
}

async function countActiveResearchRunsForOrg(organizationId) {
  return ResearchRun.countDocuments({
    'metadata.organizationId': organizationId,
    status: { $in: ['queued', 'running'] },
  });
}

async function expireStaleResearchRunsForUser(userId, before) {
  return ResearchRun.updateMany(
    {
      user: userId,
      status: { $in: ['queued', 'running'] },
      startedAt: { $lt: before },
    },
    {
      $set: {
        status: 'expired',
        active: false,
        activeUserSlot: null,
        activeOrgSlot: null,
        completedAt: new Date(),
        error: 'Deep Research run expired after exceeding the configured runtime limit.',
      },
    },
  );
}

async function expireStaleResearchRunsForOrg(organizationId, before) {
  return ResearchRun.updateMany(
    {
      'metadata.organizationId': organizationId,
      status: { $in: ['queued', 'running'] },
      startedAt: { $lt: before },
    },
    {
      $set: {
        status: 'expired',
        active: false,
        activeUserSlot: null,
        activeOrgSlot: null,
        completedAt: new Date(),
        error: 'Deep Research run expired after exceeding the configured runtime limit.',
      },
    },
  );
}

module.exports = {
  saveResearchRun,
  reserveResearchRun,
  appendResearchRunEvent,
  getResearchRun,
  getResearchRunForResponseMessage,
  getLatestResearchRunForConversation,
  countActiveResearchRunsForUser,
  countActiveResearchRunsForOrg,
  expireStaleResearchRunsForUser,
  expireStaleResearchRunsForOrg,
  serializeResearchRun,
};
