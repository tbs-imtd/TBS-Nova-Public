const { getCommandCenterSettings } = require('./settings');
const { CommandCenterCredential, CommandCenterSchedulerLease } = require('~/db/models');
const { enqueueJob } = require('./queue');

const SCHEDULER_LEASE_MS = 10 * 60 * 1000;

function torontoClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    localDate: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

async function acquireDailyLease(owner, localDate) {
  const leaseKey = `command-center-daily:${localDate}`;
  const now = new Date();
  try {
    const lease = await CommandCenterSchedulerLease.findOneAndUpdate(
      {
        leaseKey,
        $or: [{ leaseUntil: { $lte: now } }, { owner }],
      },
      {
        $set: {
          owner,
          localDate,
          leaseUntil: new Date(now.getTime() + SCHEDULER_LEASE_MS),
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
        $setOnInsert: { leaseKey },
      },
      { upsert: true, new: true },
    );
    return lease?.owner === owner;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
}

async function enqueueDailyJobs(owner, localDate) {
  if (!(await getCommandCenterSettings()).enabled) return 0;
  if (!(await acquireDailyLease(owner, localDate))) return 0;
  let count = 0;
  const credentials = CommandCenterCredential.find({ state: 'connected' })
    .select('tenantId user')
    .lean()
    .cursor();
  for await (const credential of credentials) {
    await enqueueJob({
      tenantId: credential.tenantId,
      userId: credential.user,
      localDate,
      type: 'daily_refresh',
    });
    count += 1;
  }
  return count;
}

module.exports = { torontoClock, acquireDailyLease, enqueueDailyJobs };
