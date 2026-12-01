const mongoose = require('mongoose');
const { logger, supportsTransactions } = require('@librechat/data-schemas');
const {
  FileContext,
  FileSources,
  EModelEndpoint,
  checkOpenAIStorage,
} = require('librechat-data-provider');
const { getAppConfig } = require('~/server/services/Config');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { getOpenAIClient } = require('~/server/controllers/assistants/helpers');
const { Conversation, Message, ToolCall, SharedLink, File } = require('~/db/models');
const { createDeleteFileWithSecondaryStorage } = require('./Files/delete');
const RetentionJobStatus = require('~/models/RetentionJobStatus');
const {
  getStandardConversationRetentionDays,
} = require('~/server/services/RetentionPolicyService');

const JOB_NAME = 'standard_chat_retention';
const STARTUP_DELAY_MS = 10 * 1000;
const RUN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const OVERDUE_AFTER_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;
const STANDARD_FILE_CONTEXTS = [
  FileContext.unknown,
  FileContext.execute_code,
  FileContext.image_generation,
  FileContext.assistants_output,
  FileContext.message_attachment,
  null,
];
const REDIS_LOCK_TTL_SECONDS = 15 * 60;
const REDIS_LOCK_KEY = `${
  process.env.REDIS_KEY_PREFIX ? `${process.env.REDIS_KEY_PREFIX}::` : ''
}standard_chat_retention_lock`;

let schedulerStarted = false;
let intervalHandle = null;
let startupHandle = null;
let runInFlight = null;
let transactionsSupportedCache = null;

const defaultStatus = Object.freeze({
  jobName: JOB_NAME,
  lastStartedAt: null,
  lastSucceededAt: null,
  lastFailedAt: null,
  lastStatus: 'idle',
  lastSummary: null,
  lastError: null,
  pendingFileCleanup: [],
});

const serializeDate = (date) => (date instanceof Date ? date.toISOString() : null);

const toSerializableFileCleanupEntry = (file) => ({
  user: file.user != null ? String(file.user) : null,
  conversationId: file.conversationId ?? null,
  file_id: file.file_id,
  filepath: file.filepath,
  storageKey: file.storageKey,
  storageRegion: file.storageRegion,
  source: file.source ?? FileSources.local,
  embedded: file.embedded === true,
  tenantId: file.tenantId ?? null,
  metadata: file.metadata?.codeEnvRef ? { codeEnvRef: file.metadata.codeEnvRef } : undefined,
  renderedPreview: file.renderedPreview,
});

const toSerializableStatus = (doc) => ({
  jobName: doc?.jobName ?? JOB_NAME,
  lastStartedAt: serializeDate(doc?.lastStartedAt),
  lastSucceededAt: serializeDate(doc?.lastSucceededAt),
  lastFailedAt: serializeDate(doc?.lastFailedAt),
  lastStatus: doc?.lastStatus ?? 'idle',
  lastSummary: doc?.lastSummary ?? null,
  lastError: doc?.lastError ?? null,
  pendingFileCleanup: Array.isArray(doc?.pendingFileCleanup) ? doc.pendingFileCleanup : [],
});

const isOverdue = (lastSucceededAt) => {
  if (!lastSucceededAt) {
    return false;
  }
  return Date.now() - new Date(lastSucceededAt).getTime() > OVERDUE_AFTER_MS;
};

const getRetentionJobStatus = async () => {
  const doc = await RetentionJobStatus.findOne({ jobName: JOB_NAME }).lean();
  return doc ? toSerializableStatus(doc) : { ...defaultStatus };
};

const updateRetentionJobStatus = async (update) => {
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

const getRetentionOverview = async () => {
  const [policy, status] = await Promise.all([
    getStandardConversationRetentionDays(),
    getRetentionJobStatus(),
  ]);

  const overdue = isOverdue(status.lastSucceededAt);
  if (overdue) {
    logger.error('[StandardChatRetentionService] Retention job is overdue', {
      jobName: JOB_NAME,
      lastSucceededAt: status.lastSucceededAt,
    });
  }

  return {
    standardConversationRetentionDays: policy,
    lastStatus: status.lastStatus,
    lastStartedAt: status.lastStartedAt,
    lastSucceededAt: status.lastSucceededAt,
    lastFailedAt: status.lastFailedAt,
    lastSummary: status.lastSummary,
    lastError: status.lastError,
    isOverdue: overdue,
  };
};

const findRetentionConversationCandidates = async ({ cutoff, limit = BATCH_SIZE }) =>
  Conversation.find({
    updatedAt: { $lte: cutoff },
    $or: [{ expiredAt: null }, { expiredAt: { $exists: false } }],
  })
    .select('conversationId createdAt updatedAt')
    .sort({ updatedAt: 1 })
    .limit(limit)
    .lean();

const findRetentionFileCandidates = async ({ cutoff, limit = BATCH_SIZE }) =>
  File.find({
    updatedAt: { $lte: cutoff },
    context: { $in: STANDARD_FILE_CONTEXTS },
    $or: [{ expiredAt: null }, { expiredAt: { $exists: false } }],
  })
    .select('_id file_id updatedAt')
    .sort({ updatedAt: 1 })
    .limit(limit)
    .lean();

const queueExpiredStandardFiles = async ({ cutoff }) => {
  let queued = 0;

  while (true) {
    const candidates = await findRetentionFileCandidates({ cutoff });
    if (!candidates.length) {
      return queued;
    }

    const result = await File.updateMany(
      {
        _id: { $in: candidates.map((file) => file._id) },
        updatedAt: { $lte: cutoff },
        $or: [{ expiredAt: null }, { expiredAt: { $exists: false } }],
      },
      { $set: { expiredAt: cutoff } },
    );
    const modifiedCount = result.modifiedCount ?? 0;
    queued += modifiedCount;
    if (modifiedCount === 0) {
      return queued;
    }
  }
};

const getOrCheckTransactionSupport = async () => {
  if (transactionsSupportedCache == null) {
    transactionsSupportedCache = await supportsTransactions(mongoose);
  }
  return transactionsSupportedCache;
};

const initializeOpenAIClient = async ({ appConfig, source, userId }) => {
  const req = {
    baseUrl: '/api/retention-policy',
    body: {
      endpoint:
        source === FileSources.azure ? EModelEndpoint.azureAssistants : EModelEndpoint.assistants,
    },
    query: {},
    user: { id: userId, role: 'ADMIN' },
    config: appConfig,
  };

  const client = await getOpenAIClient({
    req,
    overrideEndpoint:
      source === FileSources.azure ? EModelEndpoint.azureAssistants : EModelEndpoint.assistants,
  });

  return client?.openai;
};

const isUserCodeEnvironmentFile = (file) => file?.metadata?.codeEnvRef?.kind === 'user';

const isSharedCodeEnvironmentFile = (file) =>
  file?.metadata?.codeEnvRef != null && !isUserCodeEnvironmentFile(file);

const cleanupFileAssets = async ({ files, appConfig }) => {
  if (!files.length) {
    return { cleanedUpCount: 0, failedFiles: [] };
  }

  const openAIClients = new Map();
  const deletionMethods = {};
  const failedFiles = [];
  let cleanedUpCount = 0;

  for (const file of files) {
    const source = file.source ?? FileSources.local;
    const hasUserCodeEnvironmentFile = isUserCodeEnvironmentFile(file);
    const hasSecondaryStorage =
      hasUserCodeEnvironmentFile || file.embedded === true || !!file.renderedPreview?.filepath;
    if (source === FileSources.text && !hasSecondaryStorage) {
      continue;
    }

    try {
      const req = {
        baseUrl: '/api/retention-policy',
        body: {},
        query: {},
        config: appConfig,
        user: {
          id: String(file.user ?? 'system'),
          tenantId: file.tenantId,
          role: 'ADMIN',
        },
      };

      let client;
      let cleanedUp = false;
      const skipPrimaryCleanup =
        source === FileSources.text ||
        (source === FileSources.execute_code && isSharedCodeEnvironmentFile(file));
      const strategy = skipPrimaryCleanup ? null : getStrategyFunctions(source);
      if (!skipPrimaryCleanup && typeof strategy?.deleteFile !== 'function') {
        throw new Error(`Delete function not implemented for ${source}`);
      }
      if (strategy?.deleteFile && checkOpenAIStorage(source)) {
        const clientKey = `${source}:${req.user.id}`;
        if (!openAIClients.has(clientKey)) {
          openAIClients.set(
            clientKey,
            initializeOpenAIClient({ appConfig, source, userId: req.user.id }),
          );
        }
        client = await openAIClients.get(clientKey);
      }

      if (strategy?.deleteFile || hasSecondaryStorage) {
        const cleanupFile = isSharedCodeEnvironmentFile(file)
          ? { ...file, metadata: undefined }
          : file;
        const deleteAssets = createDeleteFileWithSecondaryStorage({
          source,
          deleteFile: strategy?.deleteFile ?? (async () => {}),
          deletionMethods,
        });
        await deleteAssets(req, cleanupFile, client);
        cleanedUp = true;
      }

      if (cleanedUp) {
        cleanedUpCount += 1;
      }
    } catch (error) {
      logger.error('[StandardChatRetentionService] File asset cleanup failed', {
        fileId: file.file_id,
        source: file.source,
        error: error.message,
      });
      failedFiles.push(toSerializableFileCleanupEntry(file));
    }
  }

  return { cleanedUpCount, failedFiles };
};

const attemptPendingFileCleanup = async ({ appConfig, pendingFileCleanup = [] }) => {
  if (!pendingFileCleanup.length) {
    return { cleanedUpCount: 0, failedFiles: [] };
  }

  return cleanupFileAssets({ files: pendingFileCleanup, appConfig });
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
    logger.error('[StandardChatRetentionService] Redis package is not installed', {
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
  const useCluster =
    String(process.env.USE_REDIS_CLUSTER).toLowerCase() === 'true' || urls.length > 1;

  if (useCluster) {
    return createCluster({
      rootNodes: urls.map((url) => ({ url })),
      defaults: credentials,
    });
  }

  return createClient({ url: urls[0], ...credentials });
};

const canRunRetentionJob = async () => {
  if (!redisEnabled()) {
    return true;
  }

  const client = createRedisLockClient();
  if (!client) {
    logger.error(
      '[StandardChatRetentionService] Redis retention lock unavailable: REDIS_URI missing',
    );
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
    logger.error('[StandardChatRetentionService] Failed to acquire Redis retention lock', {
      error: error.message,
    });
    return false;
  } finally {
    try {
      await client.disconnect();
    } catch (error) {
      logger.warn(
        '[StandardChatRetentionService] Failed to disconnect Redis retention lock client',
        {
          error: error.message,
        },
      );
    }
  }
};

const getDeletedCount = (result) => result?.deletedCount ?? 0;

const deleteConversationBatchWithoutTransaction = async (conversationIds) => {
  const deletedMessages = await Message.deleteMany({ conversationId: { $in: conversationIds } });
  const deletedToolCalls = await ToolCall.deleteMany({ conversationId: { $in: conversationIds } });
  const deletedSharedLinks = await SharedLink.deleteMany({
    conversationId: { $in: conversationIds },
  });
  const deletedFiles = await File.deleteMany({ conversationId: { $in: conversationIds } });
  const deletedConversations = await Conversation.deleteMany({
    conversationId: { $in: conversationIds },
  });

  return {
    deletedConversations: getDeletedCount(deletedConversations),
    deletedMessages: getDeletedCount(deletedMessages),
    deletedToolCalls: getDeletedCount(deletedToolCalls),
    deletedSharedLinks: getDeletedCount(deletedSharedLinks),
    deletedFiles: getDeletedCount(deletedFiles),
  };
};

const deleteConversationBatchWithTransaction = async (conversationIds) => {
  const session = await mongoose.startSession();
  let batchResult;

  try {
    await session.withTransaction(async () => {
      // MongoDB transactions do not support concurrent operations on the same session.
      const deletedMessages = await Message.deleteMany(
        { conversationId: { $in: conversationIds } },
        { session },
      );
      const deletedToolCalls = await ToolCall.deleteMany(
        { conversationId: { $in: conversationIds } },
        { session },
      );
      const deletedSharedLinks = await SharedLink.deleteMany(
        { conversationId: { $in: conversationIds } },
        { session },
      );
      const deletedFiles = await File.deleteMany(
        { conversationId: { $in: conversationIds } },
        { session },
      );
      const deletedConversations = await Conversation.deleteMany(
        { conversationId: { $in: conversationIds } },
        { session },
      );

      batchResult = {
        deletedConversations: getDeletedCount(deletedConversations),
        deletedMessages: getDeletedCount(deletedMessages),
        deletedToolCalls: getDeletedCount(deletedToolCalls),
        deletedSharedLinks: getDeletedCount(deletedSharedLinks),
        deletedFiles: getDeletedCount(deletedFiles),
      };
    });
  } finally {
    await session.endSession();
  }

  return batchResult;
};

const deleteConversationBatch = async ({ conversationIds, hasTransactions }) => {
  if (!hasTransactions) {
    return deleteConversationBatchWithoutTransaction(conversationIds);
  }

  return deleteConversationBatchWithTransaction(conversationIds);
};

const buildRetentionCompletionLogMessage = ({ summary, durationMs, status }) =>
  [
    '[StandardChatRetentionService] Retention job completed:',
    `conversations=${summary.deletedConversations}`,
    `messages=${summary.deletedMessages}`,
    `toolCalls=${summary.deletedToolCalls}`,
    `sharedLinks=${summary.deletedSharedLinks}`,
    `files=${summary.deletedFiles}`,
    `fileAssets=${summary.deletedFileAssets}`,
    `queuedExpiredFiles=${summary.queuedExpiredFiles}`,
    `failedFileCleanup=${summary.failedFileCleanupCount}`,
    `batches=${summary.batchesProcessed}`,
    `mode=${summary.transactionMode}`,
    `status=${status}`,
    `durationMs=${durationMs}`,
  ].join(' ');

const resetRetentionServiceState = () => {
  schedulerStarted = false;
  intervalHandle = null;
  startupHandle = null;
  runInFlight = null;
  transactionsSupportedCache = null;
};

const runStandardChatRetentionJob = async () => {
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
      deletedConversations: 0,
      deletedMessages: 0,
      deletedToolCalls: 0,
      deletedSharedLinks: 0,
      deletedFiles: 0,
      deletedFileAssets: 0,
      failedFileCleanupCount: 0,
      queuedExpiredFiles: 0,
      batchesProcessed: 0,
    };
    let pendingCleanup = [];
    let cleanupStateLoaded = false;
    let appConfig;

    try {
      const canRun = await canRunRetentionJob();
      if (!canRun) {
        summary.skipped = redisEnabled() ? 'lock_not_acquired' : 'not_eligible';
        logger.info(
          '[StandardChatRetentionService] Skipped retention run on this instance',
          summary,
        );
        return summary;
      }

      const previousStatus = await getRetentionJobStatus();
      pendingCleanup = previousStatus.pendingFileCleanup;
      cleanupStateLoaded = true;
      appConfig = await getAppConfig();

      await updateRetentionJobStatus({
        lastStartedAt: startedAt,
        lastStatus: 'running',
        lastError: null,
      });

      const pendingCleanupResult = await attemptPendingFileCleanup({
        appConfig,
        pendingFileCleanup: previousStatus.pendingFileCleanup,
      });

      pendingCleanup = [...pendingCleanupResult.failedFiles];
      summary.deletedFileAssets += pendingCleanupResult.cleanedUpCount;
      summary.failedFileCleanupCount += pendingCleanupResult.failedFiles.length;

      const hasTransactions = await getOrCheckTransactionSupport();
      summary.transactionMode = hasTransactions ? 'transactional' : 'non_transaction_fallback';
      if (!hasTransactions) {
        logger.warn(
          '[StandardChatRetentionService] MongoDB transactions are not supported; using non-transaction retention fallback',
        );
      }

      while (true) {
        const candidates = await findRetentionConversationCandidates({ cutoff, limit: BATCH_SIZE });
        if (!candidates.length) {
          break;
        }

        const conversationIds = candidates.map((conversation) => conversation.conversationId);
        const files = await File.find({ conversationId: { $in: conversationIds } }).lean();
        // Persist recovery data before deleting the only durable file locators.
        const batchCleanupStart = pendingCleanup.length;
        pendingCleanup.push(...files.map(toSerializableFileCleanupEntry));
        await updateRetentionJobStatus({ pendingFileCleanup: pendingCleanup });
        const batchResult = await deleteConversationBatch({ conversationIds, hasTransactions });

        summary.deletedConversations += batchResult.deletedConversations;
        summary.deletedMessages += batchResult.deletedMessages;
        summary.deletedToolCalls += batchResult.deletedToolCalls;
        summary.deletedSharedLinks += batchResult.deletedSharedLinks;
        summary.deletedFiles += batchResult.deletedFiles;
        summary.batchesProcessed += 1;

        const cleanupResult = await cleanupFileAssets({ files, appConfig });
        summary.deletedFileAssets += cleanupResult.cleanedUpCount;
        summary.failedFileCleanupCount += cleanupResult.failedFiles.length;
        pendingCleanup.splice(batchCleanupStart, files.length, ...cleanupResult.failedFiles);
        await updateRetentionJobStatus({ pendingFileCleanup: pendingCleanup });
      }

      summary.queuedExpiredFiles = await queueExpiredStandardFiles({ cutoff });

      const lastStatus = pendingCleanup.length > 0 ? 'failed' : 'success';
      const finishedAt = new Date();
      await updateRetentionJobStatus({
        lastStatus,
        ...(lastStatus === 'success' ? { lastSucceededAt: finishedAt } : {}),
        ...(lastStatus === 'failed' ? { lastFailedAt: finishedAt } : {}),
        lastSummary: summary,
        lastError:
          pendingCleanup.length > 0
            ? 'Some file assets could not be deleted and will be retried on the next run'
            : null,
        pendingFileCleanup: pendingCleanup,
      });

      const durationMs = Date.now() - startedAt.getTime();
      logger.info('[StandardChatRetentionService] Retention job completed', {
        ...summary,
        durationMs,
        status: lastStatus,
      });
      logger.info(buildRetentionCompletionLogMessage({ summary, durationMs, status: lastStatus }));

      return summary;
    } catch (error) {
      await updateRetentionJobStatus({
        lastStatus: 'failed',
        lastFailedAt: new Date(),
        lastSummary: summary,
        lastError: error.message,
        ...(cleanupStateLoaded ? { pendingFileCleanup: pendingCleanup } : {}),
      });
      logger.error('[StandardChatRetentionService] Retention job failed', {
        error: error.message,
        durationMs: Date.now() - startedAt.getTime(),
        summary,
      });
      throw error;
    } finally {
      runInFlight = null;
    }
  })();

  return runInFlight;
};

const startStandardChatRetentionJob = () => {
  if (schedulerStarted) {
    return;
  }

  schedulerStarted = true;
  startupHandle = setTimeout(() => {
    runStandardChatRetentionJob().catch((error) => {
      logger.error('[StandardChatRetentionService] Startup retention run failed', error);
    });
  }, STARTUP_DELAY_MS);
  startupHandle.unref?.();

  intervalHandle = setInterval(() => {
    runStandardChatRetentionJob().catch((error) => {
      logger.error('[StandardChatRetentionService] Scheduled retention run failed', error);
    });
  }, RUN_INTERVAL_MS);
  intervalHandle.unref?.();
};

module.exports = {
  JOB_NAME,
  BATCH_SIZE,
  STARTUP_DELAY_MS,
  RUN_INTERVAL_MS,
  findRetentionConversationCandidates,
  findRetentionFileCandidates,
  getRetentionJobStatus,
  getRetentionOverview,
  resetRetentionServiceState,
  runStandardChatRetentionJob,
  startStandardChatRetentionJob,
};
