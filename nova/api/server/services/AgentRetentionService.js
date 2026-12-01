const { logger } = require('@librechat/data-schemas');
const { AgentGovernanceStatus, deleteAgent } = require('~/models/Agent');
const { Agent } = require('~/db/models');
const RetentionJobStatus = require('~/models/RetentionJobStatus');
const {
  getStandardConversationRetentionDays,
} = require('~/server/services/RetentionPolicyService');

const JOB_NAME = 'agent_soft_delete_retention';
const STARTUP_DELAY_MS = 15 * 1000;
const RUN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const OVERDUE_AFTER_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;
const REDIS_LOCK_TTL_SECONDS = 15 * 60;
const REDIS_LOCK_KEY = `${
  process.env.REDIS_KEY_PREFIX ? `${process.env.REDIS_KEY_PREFIX}::` : ''
}${JOB_NAME}_lock`;

let schedulerStarted = false;
let intervalHandle = null;
let startupHandle = null;
let runInFlight = null;

const serializeDate = (date) => (date instanceof Date ? date.toISOString() : null);

const defaultStatus = Object.freeze({
  jobName: JOB_NAME,
  lastStartedAt: null,
  lastSucceededAt: null,
  lastFailedAt: null,
  lastStatus: 'idle',
  lastSummary: null,
  lastError: null,
});

const toSerializableStatus = (doc) => ({
  jobName: doc?.jobName ?? JOB_NAME,
  lastStartedAt: serializeDate(doc?.lastStartedAt),
  lastSucceededAt: serializeDate(doc?.lastSucceededAt),
  lastFailedAt: serializeDate(doc?.lastFailedAt),
  lastStatus: doc?.lastStatus ?? 'idle',
  lastSummary: doc?.lastSummary ?? null,
  lastError: doc?.lastError ?? null,
});

const isOverdue = (lastSucceededAt) => {
  if (!lastSucceededAt) {
    return false;
  }
  return Date.now() - new Date(lastSucceededAt).getTime() > OVERDUE_AFTER_MS;
};

const getAgentRetentionJobStatus = async () => {
  const doc = await RetentionJobStatus.findOne({ jobName: JOB_NAME }).lean();
  return doc ? toSerializableStatus(doc) : { ...defaultStatus };
};

const updateAgentRetentionJobStatus = async (update) => {
  const doc = await RetentionJobStatus.findOneAndUpdate(
    { jobName: JOB_NAME },
    {
      $set: update,
      $setOnInsert: { jobName: JOB_NAME },
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
    },
  ).lean();

  return toSerializableStatus(doc);
};

const buildCutoffDate = (retentionDays) =>
  new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

const redisEnabled = () => String(process.env.USE_REDIS).toLowerCase() === 'true';

const createRedisLockClient = () => {
  let createClient;
  let createCluster;

  try {
    ({ createClient, createCluster } = require('redis'));
  } catch (error) {
    logger.error('[AgentRetentionService] Redis package is not installed', {
      error: error.message,
    });
    return null;
  }

  const redisUri = process.env.REDIS_URI;
  if (!redisUri) {
    return null;
  }

  const urls = redisUri
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);

  if (!urls.length) {
    return null;
  }

  const credentials = {
    ...(process.env.REDIS_USERNAME ? { username: process.env.REDIS_USERNAME } : {}),
    ...(process.env.REDIS_PASSWORD ? { password: process.env.REDIS_PASSWORD } : {}),
  };

  if (String(process.env.USE_REDIS_CLUSTER).toLowerCase() === 'true' || urls.length > 1) {
    return createCluster({
      rootNodes: urls.map((url) => ({ url })),
      defaults: credentials,
    });
  }

  return createClient({ url: urls[0], ...credentials });
};

const canRunAgentRetentionJob = async () => {
  if (!redisEnabled()) {
    return true;
  }

  const client = createRedisLockClient();
  if (!client) {
    logger.error('[AgentRetentionService] Redis retention lock unavailable: REDIS_URI missing');
    return false;
  }

  try {
    await client.connect();
    const result = await client.set(REDIS_LOCK_KEY, `${process.pid}:${Date.now()}`, {
      NX: true,
      EX: REDIS_LOCK_TTL_SECONDS,
    });

    return result === 'OK';
  } catch (error) {
    logger.error('[AgentRetentionService] Failed to acquire Redis retention lock', {
      error: error.message,
    });
    return false;
  } finally {
    try {
      await client.disconnect();
    } catch (error) {
      logger.warn('[AgentRetentionService] Failed to disconnect Redis retention lock client', {
        error: error.message,
      });
    }
  }
};

const findAgentRetentionCandidates = async ({ cutoff, limit = BATCH_SIZE }) =>
  Agent.find({
    'governance.status': AgentGovernanceStatus.DELETED,
    'deletion.deletedAt': { $lte: cutoff },
  })
    .select('id deletion.deletedAt')
    .sort({ 'deletion.deletedAt': 1, _id: 1 })
    .limit(limit)
    .lean();

const runAgentRetentionJob = async () => {
  if (runInFlight) {
    return runInFlight;
  }

  runInFlight = (async () => {
    const startedAt = new Date();
    const retentionDays = await getStandardConversationRetentionDays();
    const cutoff = buildCutoffDate(retentionDays);
    const summary = {
      retentionDays,
      cutoff: cutoff.toISOString(),
      deletedAgents: 0,
      batchesProcessed: 0,
    };

    try {
      const canRun = await canRunAgentRetentionJob();
      if (!canRun) {
        summary.skipped = redisEnabled() ? 'lock_not_acquired' : 'not_eligible';
        logger.info('[AgentRetentionService] Skipped retention run on this instance', summary);
        return summary;
      }

      await updateAgentRetentionJobStatus({
        lastStartedAt: startedAt,
        lastStatus: 'running',
        lastError: null,
      });

      while (true) {
        const candidates = await findAgentRetentionCandidates({ cutoff, limit: BATCH_SIZE });
        if (!candidates.length) {
          break;
        }

        for (const candidate of candidates) {
          await deleteAgent({ id: candidate.id });
          summary.deletedAgents += 1;
        }
        summary.batchesProcessed += 1;
      }

      const finishedAt = new Date();
      await updateAgentRetentionJobStatus({
        lastStatus: 'success',
        lastSucceededAt: finishedAt,
        lastSummary: summary,
        lastError: null,
      });

      logger.info('[AgentRetentionService] Retention job completed', {
        ...summary,
        durationMs: Date.now() - startedAt.getTime(),
      });

      return summary;
    } catch (error) {
      await updateAgentRetentionJobStatus({
        lastStatus: 'failed',
        lastFailedAt: new Date(),
        lastSummary: summary,
        lastError: error.message,
      });
      logger.error('[AgentRetentionService] Retention job failed', {
        error: error.message,
        summary,
      });
      throw error;
    } finally {
      runInFlight = null;
    }
  })();

  return runInFlight;
};

const getAgentRetentionOverview = async () => {
  const [retentionDays, status] = await Promise.all([
    getStandardConversationRetentionDays(),
    getAgentRetentionJobStatus(),
  ]);
  const overdue = isOverdue(status.lastSucceededAt);

  if (overdue) {
    logger.error('[AgentRetentionService] Retention job is overdue', {
      jobName: JOB_NAME,
      lastSucceededAt: status.lastSucceededAt,
    });
  }

  return {
    agentSoftDeleteRetentionDays: retentionDays,
    lastStatus: status.lastStatus,
    lastStartedAt: status.lastStartedAt,
    lastSucceededAt: status.lastSucceededAt,
    lastFailedAt: status.lastFailedAt,
    lastSummary: status.lastSummary,
    lastError: status.lastError,
    isOverdue: overdue,
  };
};

const resetAgentRetentionServiceState = () => {
  schedulerStarted = false;
  intervalHandle = null;
  startupHandle = null;
  runInFlight = null;
};

const startAgentRetentionJob = () => {
  if (schedulerStarted) {
    return;
  }

  schedulerStarted = true;
  startupHandle = setTimeout(() => {
    runAgentRetentionJob().catch((error) => {
      logger.error('[AgentRetentionService] Startup retention run failed', error);
    });
  }, STARTUP_DELAY_MS);
  startupHandle.unref?.();

  intervalHandle = setInterval(() => {
    runAgentRetentionJob().catch((error) => {
      logger.error('[AgentRetentionService] Scheduled retention run failed', error);
    });
  }, RUN_INTERVAL_MS);
  intervalHandle.unref?.();
};

module.exports = {
  JOB_NAME,
  BATCH_SIZE,
  STARTUP_DELAY_MS,
  RUN_INTERVAL_MS,
  findAgentRetentionCandidates,
  getAgentRetentionJobStatus,
  getAgentRetentionOverview,
  resetAgentRetentionServiceState,
  runAgentRetentionJob,
  startAgentRetentionJob,
};
