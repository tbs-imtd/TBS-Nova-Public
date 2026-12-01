require('dotenv').config();
// Before anything can open a TLS connection: see the module for the production failure it prevents.
require('./outboundTls');
const os = require('os');
const fs = require('fs');
const path = require('path');
require('module-alias')({ base: path.resolve(__dirname, '..') });
const mongoose = require('mongoose');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const { runWithSecurityContext } = require('@librechat/api');
const { initializeSecurityLogs } = require('./services/SecurityLogService');
const { connectDb } = require('~/db');
const { setupOpenId } = require('~/strategies');
const {
  JOB_HEARTBEAT_MS,
  claimJob,
  completeJob,
  failJob,
  heartbeatJob,
} = require('./services/CommandCenter/queue');
const { processJob, retryAfterMs } = require('./services/CommandCenter/processor');
const { getCommandCenterSettings } = require('./services/CommandCenter/settings');
const { enqueueDailyJobs, torontoClock } = require('./services/CommandCenter/scheduler');

const workerId = `${os.hostname()}:${process.pid}`;
const concurrency = Math.max(1, Number(process.env.COMMAND_CENTER_WORKER_CONCURRENCY) || 4);
const tenantConcurrency = Math.max(1, Number(process.env.COMMAND_CENTER_TENANT_CONCURRENCY) || 2);
const pollMs = Math.max(250, Number(process.env.COMMAND_CENTER_WORKER_POLL_MS) || 2000);
const activeByTenant = new Map();
let active = 0;
let stopping = false;
let lastSchedulerDate;
let lastHealthWrite = 0;
const heartbeatPath = path.join(os.tmpdir(), 'command-center-heartbeat');

function failureCode(error) {
  return String(error.code || error.response?.data?.code || 'JOB_FAILED')
    .replace(/[^A-Z0-9_-]/gi, '_')
    .slice(0, 80);
}

async function runJob(job) {
  active += 1;
  activeByTenant.set(job.tenantId, (activeByTenant.get(job.tenantId) || 0) + 1);
  const heartbeat = setInterval(() => {
    runAsSystem(() => heartbeatJob(job._id, workerId)).catch(() => undefined);
  }, JOB_HEARTBEAT_MS);
  try {
    await runWithSecurityContext({ securityRequestId: String(job._id) }, () =>
      runAsSystem(() => processJob(job)),
    );
    await runAsSystem(() => completeJob(job._id, workerId));
  } catch (error) {
    await runAsSystem(() => failJob(job, workerId, failureCode(error), retryAfterMs(error)));
  } finally {
    clearInterval(heartbeat);
    active -= 1;
    const remaining = (activeByTenant.get(job.tenantId) || 1) - 1;
    if (remaining > 0) activeByTenant.set(job.tenantId, remaining);
    else activeByTenant.delete(job.tenantId);
  }
}

async function scheduleIfDue(forceCatchUp = false) {
  const clock = torontoClock();
  if ((!forceCatchUp && clock.hour < 2) || lastSchedulerDate === clock.localDate) return;
  if (!(await getCommandCenterSettings()).enabled) return;
  await runAsSystem(() => enqueueDailyJobs(workerId, clock.localDate));
  lastSchedulerDate = clock.localDate;
}

async function tick() {
  await scheduleIfDue(false);
  while (!stopping && active < concurrency) {
    const saturatedTenants = [...activeByTenant]
      .filter(([, count]) => count >= tenantConcurrency)
      .map(([tenantId]) => tenantId);
    const job = await runAsSystem(() => claimJob(workerId, new Date(), saturatedTenants));
    if (!job) break;
    void runJob(job);
  }
}

async function start() {
  await connectDb();
  const stopSecurityLogs = await initializeSecurityLogs();
  const openIdConfig = await setupOpenId();
  if (!openIdConfig) {
    const error = new Error('Command Center worker could not initialize OpenID');
    error.code = 'OPENID_CONFIGURATION_FAILED';
    throw error;
  }
  await scheduleIfDue(true);
  logger.info('[CommandCenterWorker] Worker started', { concurrency, tenantConcurrency });
  while (!stopping) {
    try {
      await tick();
      if (Date.now() - lastHealthWrite >= 30000) {
        fs.writeFileSync(heartbeatPath, '', { mode: 0o600 });
        lastHealthWrite = Date.now();
      }
    } catch (error) {
      logger.error('[CommandCenterWorker] Tick failed', { code: failureCode(error) });
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  while (active > 0) await new Promise((resolve) => setTimeout(resolve, 100));
  await stopSecurityLogs?.();
  await mongoose.disconnect();
}

function stop() {
  stopping = true;
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

start().catch((error) => {
  logger.error('[CommandCenterWorker] Startup failed', { code: failureCode(error) });
  process.exitCode = 1;
});
