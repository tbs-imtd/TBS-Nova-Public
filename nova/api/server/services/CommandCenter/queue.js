const { getCommandCenterSettings } = require('./settings');
const crypto = require('crypto');
const { CommandCenterJob } = require('~/db/models');

const JOB_LEASE_MS = Number(process.env.COMMAND_CENTER_JOB_LEASE_MS) || 5 * 60 * 1000;
const JOB_HEARTBEAT_MS = Math.max(1000, Math.min(60_000, Math.floor(JOB_LEASE_MS / 3)));
const MAX_BACKOFF_MS = 60 * 60 * 1000;
const SUCCESS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const DEAD_LETTER_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

function dailyJobKey(tenantId, userId, localDate) {
  return `daily-refresh:${tenantId}:${userId}:${localDate}`;
}

function calendarJobKey(tenantId, userId, localDate, bucket) {
  return `calendar-refresh:${tenantId}:${userId}:${localDate}:${bucket}`;
}

async function enqueueJob({ tenantId, userId, localDate, type, priority = 0, bucket = 'daily' }) {
  const jobKey =
    type === 'daily_refresh'
      ? dailyJobKey(tenantId, userId, localDate)
      : calendarJobKey(tenantId, userId, localDate, bucket);
  const now = new Date();
  try {
    return await CommandCenterJob.findOneAndUpdate(
      { jobKey },
      {
        $setOnInsert: {
          tenantId,
          user: userId,
          localDate,
          type,
          status: 'queued',
          priority,
          availableAt: now,
          attempts: 0,
          maxAttempts: 5,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    return CommandCenterJob.findOne({ jobKey });
  }
}

async function enqueueManualDailyJob(input) {
  const job = await enqueueJob({ ...input, type: 'daily_refresh', priority: 200 });
  // A completed day's model result is reused, so completed requests remain idempotent.
  // The UI must show that completion instead of announcing another queued briefing.
  if (!['dead_letter', 'cancelled'].includes(job.status)) return job;
  const now = new Date();
  return CommandCenterJob.findOneAndUpdate(
    { _id: job._id, status: { $in: ['dead_letter', 'cancelled'] } },
    {
      $set: { status: 'queued', priority: 200, availableAt: now, attempts: 0 },
      $unset: {
        completedAt: 1,
        expiresAt: 1,
        failureCode: 1,
        retryAfterMs: 1,
        leaseOwner: 1,
        leaseUntil: 1,
      },
    },
    { new: true },
  );
}

async function claimJob(workerId, now = new Date(), excludedTenantIds = []) {
  if (!(await getCommandCenterSettings()).enabled) return null;
  const leaseUntil = new Date(now.getTime() + JOB_LEASE_MS);
  return CommandCenterJob.findOneAndUpdate(
    {
      status: { $in: ['queued', 'retry', 'running'] },
      availableAt: { $lte: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
      ...(excludedTenantIds.length > 0 && { tenantId: { $nin: excludedTenantIds } }),
    },
    {
      $set: { status: 'running', leaseOwner: workerId, leaseUntil },
      $inc: { attempts: 1 },
      $unset: { failureCode: 1, retryAfterMs: 1 },
    },
    { new: true, sort: { priority: -1, availableAt: 1 } },
  );
}

async function heartbeatJob(jobId, workerId) {
  return CommandCenterJob.updateOne(
    { _id: jobId, status: 'running', leaseOwner: workerId },
    { $set: { leaseUntil: new Date(Date.now() + JOB_LEASE_MS) } },
  );
}

async function completeJob(jobId, workerId) {
  const now = new Date();
  return CommandCenterJob.updateOne(
    { _id: jobId, status: 'running', leaseOwner: workerId },
    {
      $set: {
        status: 'succeeded',
        completedAt: now,
        expiresAt: new Date(now.getTime() + SUCCESS_RETENTION_MS),
      },
      $unset: { leaseOwner: 1, leaseUntil: 1 },
    },
  );
}

function calculateBackoffMs(attempts, retryAfterMs) {
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(retryAfterMs, MAX_BACKOFF_MS);
  }
  const base = Math.min(1000 * 2 ** Math.max(0, attempts - 1), MAX_BACKOFF_MS);
  return Math.floor(base / 2 + crypto.randomInt(Math.max(1, Math.ceil(base / 2))));
}

async function failJob(job, workerId, failureCode, retryAfterMs) {
  const now = new Date();
  const isDeadLetter = job.attempts >= job.maxAttempts;
  const set = isDeadLetter
    ? {
        status: 'dead_letter',
        completedAt: now,
        expiresAt: new Date(now.getTime() + DEAD_LETTER_RETENTION_MS),
        failureCode,
      }
    : {
        status: 'retry',
        availableAt: new Date(now.getTime() + calculateBackoffMs(job.attempts, retryAfterMs)),
        retryAfterMs,
        failureCode,
      };
  return CommandCenterJob.updateOne(
    { _id: job._id, status: 'running', leaseOwner: workerId },
    { $set: set, $unset: { leaseOwner: 1, leaseUntil: 1 } },
  );
}

async function cancelUserJobs(tenantId, userId) {
  const now = new Date();
  return CommandCenterJob.updateMany(
    { tenantId, user: userId, status: { $in: ['queued', 'retry', 'running'] } },
    {
      $set: {
        status: 'cancelled',
        completedAt: now,
        expiresAt: new Date(now.getTime() + SUCCESS_RETENTION_MS),
      },
      $unset: { leaseOwner: 1, leaseUntil: 1 },
    },
  );
}

module.exports = {
  enqueueJob,
  enqueueManualDailyJob,
  claimJob,
  heartbeatJob,
  completeJob,
  failJob,
  cancelUserJobs,
  calculateBackoffMs,
  dailyJobKey,
  JOB_HEARTBEAT_MS,
};
