const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { runAsSystem } = require('@librechat/data-schemas');
const { CommandCenterJob, CommandCenterConfig } = require('~/db/models');
const {
  enqueueJob,
  enqueueManualDailyJob,
  claimJob,
  heartbeatJob,
  completeJob,
  failJob,
  calculateBackoffMs,
} = require('./queue');

describe('Command Center durable queue', () => {
  let mongoServer;
  const tenantId = 'tenant-a';
  const userId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await CommandCenterJob.syncIndexes();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () =>
    runAsSystem(() =>
      Promise.all([CommandCenterJob.deleteMany({}), CommandCenterConfig.deleteMany({})]),
    ),
  );

  it('deduplicates daily work and claims it atomically', async () => {
    const input = {
      tenantId,
      userId,
      localDate: '2026-09-02',
      type: 'daily_refresh',
    };
    const [first, duplicate] = await runAsSystem(() =>
      Promise.all([enqueueJob(input), enqueueJob(input)]),
    );
    expect(first._id.toString()).toBe(duplicate._id.toString());
    await expect(runAsSystem(() => CommandCenterJob.countDocuments({}))).resolves.toBe(1);

    const [claimed, unavailable] = await runAsSystem(() =>
      Promise.all([claimJob('worker-a'), claimJob('worker-b')]),
    );
    expect([claimed, unavailable].filter(Boolean)).toHaveLength(1);
  });

  it('recovers expired leases, heartbeats, and retains successful records', async () => {
    await runAsSystem(() =>
      enqueueJob({ tenantId, userId, localDate: '2026-09-02', type: 'daily_refresh' }),
    );
    const claimed = await runAsSystem(() => claimJob('worker-a'));
    await runAsSystem(() =>
      CommandCenterJob.updateOne({ _id: claimed._id }, { $set: { leaseUntil: new Date(0) } }),
    );
    const recovered = await runAsSystem(() => claimJob('worker-b'));
    expect(recovered.leaseOwner).toBe('worker-b');
    await runAsSystem(() => heartbeatJob(recovered._id, 'worker-b'));
    await runAsSystem(() => completeJob(recovered._id, 'worker-b'));
    const completed = await runAsSystem(() => CommandCenterJob.findById(recovered._id).lean());
    expect(completed.status).toBe('succeeded');
    expect(completed.expiresAt).toBeInstanceOf(Date);
  });

  it('allows an explicit manual request to requeue dead-lettered daily work', async () => {
    const input = { tenantId, userId, localDate: '2026-09-02' };
    const created = await runAsSystem(() => enqueueJob({ ...input, type: 'daily_refresh' }));
    await runAsSystem(() =>
      CommandCenterJob.updateOne(
        { _id: created._id },
        {
          $set: {
            status: 'dead_letter',
            attempts: 5,
            failureCode: 'SAFE_FAILURE',
            completedAt: new Date(),
            expiresAt: new Date(),
          },
        },
      ),
    );

    const retried = await runAsSystem(() => enqueueManualDailyJob(input));

    expect(retried).toMatchObject({ status: 'queued', attempts: 0, priority: 200 });
    expect(retried.failureCode).toBeUndefined();
    expect(retried.expiresAt).toBeUndefined();
  });

  it('keeps a completed daily briefing idempotent for manual and scheduled requests', async () => {
    const input = { tenantId, userId, localDate: '2026-09-02' };
    await runAsSystem(() => enqueueJob({ ...input, type: 'daily_refresh' }));
    const claimed = await runAsSystem(() => claimJob('worker-a'));
    await runAsSystem(() => completeJob(claimed._id, 'worker-a'));
    const [manual, scheduled] = await runAsSystem(() =>
      Promise.all([enqueueManualDailyJob(input), enqueueJob({ ...input, type: 'daily_refresh' })]),
    );
    for (const job of [manual, scheduled]) {
      expect(job._id).toEqual(claimed._id);
      expect(job.status).toBe('succeeded');
      expect(job.completedAt).toBeInstanceOf(Date);
    }
    await expect(runAsSystem(() => claimJob('worker-b'))).resolves.toBeNull();
    await expect(runAsSystem(() => CommandCenterJob.countDocuments({}))).resolves.toBe(1);
  });

  it('backs off retries and dead-letters the fifth failed attempt', async () => {
    expect(calculateBackoffMs(1)).toBeGreaterThanOrEqual(500);
    expect(calculateBackoffMs(1, 42_000)).toBe(42_000);
    const created = await runAsSystem(() =>
      enqueueJob({ tenantId, userId, localDate: '2026-09-02', type: 'daily_refresh' }),
    );
    await runAsSystem(() =>
      CommandCenterJob.updateOne(
        { _id: created._id },
        { $set: { status: 'running', leaseOwner: 'worker-a', attempts: 5 } },
      ),
    );
    const job = await runAsSystem(() => CommandCenterJob.findById(created._id));
    await runAsSystem(() => failJob(job, 'worker-a', 'SAFE_FAILURE'));
    const failed = await runAsSystem(() => CommandCenterJob.findById(created._id).lean());
    expect(failed.status).toBe('dead_letter');
    expect(failed.failureCode).toBe('SAFE_FAILURE');
    expect(failed.expiresAt).toBeInstanceOf(Date);
  });

  it('skips tenants whose configured concurrency is saturated', async () => {
    await runAsSystem(() =>
      enqueueJob({ tenantId, userId, localDate: '2026-09-02', type: 'daily_refresh' }),
    );
    await expect(
      runAsSystem(() => claimJob('worker-a', new Date(), [tenantId])),
    ).resolves.toBeNull();
  });
  it('pauses scheduled work and job claims while disabled, then resumes queued work', async () => {
    const { enqueueDailyJobs } = require('./scheduler');
    const { CommandCenterSchedulerLease } = require('~/db/models');
    await runAsSystem(async () => {
      await CommandCenterConfig.create({ enabled: false });
      const job = await enqueueJob({
        tenantId: 'tenant-a',
        userId: new mongoose.Types.ObjectId(),
        localDate: '2026-09-18',
        type: 'daily_refresh',
      });
      expect(await claimJob('worker-a')).toBeNull();
      expect(await enqueueDailyJobs('worker-a', '2026-09-18')).toBe(0);
      expect(await CommandCenterSchedulerLease.countDocuments()).toBe(0);
      expect((await CommandCenterJob.findById(job._id)).status).toBe('queued');
      await CommandCenterConfig.updateOne({}, { enabled: true });
      expect((await claimJob('worker-a'))._id).toEqual(job._id);
    });
  });
});
