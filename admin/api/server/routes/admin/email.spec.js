const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const {
  User,
  MonthlyUsage,
  UsageEmailUnsubscribe,
  AdminEmail,
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
} = require('~/db/models');
const { DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS } = require('librechat-data-provider');
const checkAdmin = require('~/server/middleware/roles/admin');
let mockConfigured = true;
const mockSend = jest.fn(async () => undefined);
const mockClose = jest.fn();
jest.mock('~/server/utils/bulkEmailSender', () => ({
  isEmailConfigured: () => mockConfigured,
  createBulkEmailSender: () => ({ send: mockSend, close: mockClose }),
}));
const { runner } = require('~/server/services/AdminEmailService');
const {
  runner: usageRunner,
  loadPublishedPolicy,
  loadResetLimit,
} = require('~/server/services/AdminUsageEmailService');
const router = require('./email');
const adminId = new mongoose.Types.ObjectId();
let mongo;
const previousAppUrl = process.env.DOMAIN_CLIENT;
const content = { subject: 'Notice / Avis', body: '**Hello** / Bonjour' };
function app(role = 'ADMIN', email = 'admin@example.com') {
  const server = express();
  server.use(express.json());
  server.use((req, _res, next) => {
    req.user = {
      _id: adminId,
      id: adminId.toString(),
      name: 'Admin',
      role,
      email,
      provider: 'local',
    };
    next();
  });
  server.use('/email', checkAdmin, router);
  return server;
}
beforeAll(async () => {
  process.env.DOMAIN_CLIENT = 'https://nova.example';
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
beforeEach(() => {
  mockConfigured = true;
  mockSend.mockReset().mockResolvedValue();
});
afterEach(async () => {
  await runner.whenIdle();
  await User.deleteMany({});
  await AdminEmail.deleteMany({});
  await AdminUsageEmailSettings.deleteMany({});
  await AdminUsageEmailDelivery.deleteMany({});
  await MonthlyUsage.deleteMany({});
  await UsageEmailUnsubscribe.deleteMany({});
  await mongoose.connection.collection('finopspolicies').deleteMany({});
  await mongoose.connection.collection('usagelimitadjustmentconfigs').deleteMany({});
  jest.restoreAllMocks();
});
afterAll(async () => {
  if (previousAppUrl == null) delete process.env.DOMAIN_CLIENT;
  else process.env.DOMAIN_CLIENT = previousAppUrl;
  await mongoose.disconnect();
  await mongo.stop();
});
it('rejects non-administrators for every email operation', async () => {
  const server = app('USER');
  for (const path of [
    '/config',
    '/',
    '/users/search?search=jo',
    '/recipients/count?type=all',
    '/507f1f77bcf86cd799439011',
  ])
    await request(server).get(`/email${path}`).expect(403);
  for (const path of ['', '/test', '/preview', '/507f1f77bcf86cd799439011/cancel'])
    await request(server)
      .post(`/email${path}`)
      .send({ content, audience: { type: 'all' } })
      .expect(403);
  expect(mockSend).not.toHaveBeenCalled();
});

it('restricts usage notification configuration to administrators', async () => {
  await request(app('USER')).get('/email/usage-notification').expect(403);
  await request(app('USER'))
    .put('/email/usage-notification')
    .send({ settings: DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS })
    .expect(403);
  expect(await AdminUsageEmailSettings.countDocuments()).toBe(0);
});

it('loads defaults, validates settings, and saves bilingual automation without sending emails', async () => {
  const initial = await request(app()).get('/email/usage-notification').expect(200);
  expect(initial.body.settings).toEqual(DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS);
  const settings = {
    ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
    enabled: true,
    autoResetEnabled: true,
    thresholdPercent: 70,
  };
  await request(app())
    .put('/email/usage-notification')
    .send({ settings: { ...settings, tenantId: 'other' } })
    .expect(400);
  await request(app())
    .put('/email/usage-notification')
    .send({ settings: { ...settings, thresholdPercent: 101 } })
    .expect(400);
  const saved = await request(app())
    .put('/email/usage-notification')
    .send({ settings })
    .expect(200);
  expect(saved.body.settings).toEqual(settings);
  expect((await request(app()).get('/email/usage-notification')).body.settings).toEqual(settings);
  expect(mockSend).not.toHaveBeenCalled();
});

it('uses Nova’s configured reset allowance and updates the shared self-service counter', async () => {
  expect(await loadResetLimit()).toBe(1);
  const configs = mongoose.connection.collection('usagelimitadjustmentconfigs');
  await configs.insertOne({ singletonKey: 'default', maxUsageResetsPerMonth: 2 });
  expect(await loadResetLimit()).toBe(2);
  const user = await User.create({ email: 'plus@example.com', accountType: 'Plus' });
  const pro = await User.create({ email: 'pro@example.com', accountType: 'Pro' });
  const month = new Date().toISOString().slice(0, 7);
  const usage = await MonthlyUsage.create({
    user: user._id,
    month,
    usage: 70,
    customQuota: 100,
    selfServiceResetCount: 1,
  });
  await MonthlyUsage.create({ user: pro._id, month, usage: 100, customQuota: 100 });
  await request(app())
    .put('/email/usage-notification')
    .send({
      settings: {
        ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
        enabled: true,
        autoResetEnabled: true,
        thresholdPercent: 70,
      },
    })
    .expect(200);
  await usageRunner.runOnce();
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][0].to.address).toBe(user.email);
  expect(await MonthlyUsage.findById(usage._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 2,
    customQuota: 100,
  });
  await MonthlyUsage.updateOne({ _id: usage._id }, { $set: { usage: 80 } });
  await usageRunner.runOnce();
  expect(mockSend).toHaveBeenCalledTimes(1);
  await configs.updateOne({}, { $set: { maxUsageResetsPerMonth: 'invalid' } });
  await expect(loadResetLimit()).rejects.toThrow();
});

it('delivers a configured notification using Nova’s published budget and the branded renderer', async () => {
  const user = await User.create({ name: 'Recipient', email: 'recipient@example.com' });
  const { MonthlyUsage } = require('~/db/models');
  const month = new Date().toISOString().slice(0, 7);
  await MonthlyUsage.create({ user: user._id, month, usage: 8_000_000, customQuota: 100_000_000 });
  const settings = {
    currency: 'CAD',
    enforcementMode: 'soft_request_boundary',
    organizationMonthlyBudgetCAD: null,
    tiers: { plus: { monthlyBudgetCAD: 10 }, pro: { monthlyBudgetCAD: null } },
    userOverrides: [],
    alerts: {
      thresholdsPercent: [75, 90, 100],
      forecastOverrunEnabled: false,
      recipientEmails: [],
    },
  };
  await mongoose.connection.collection('finopspolicies').insertOne({
    scope: { kind: 'global', key: 'global' },
    status: 'published',
    settings,
  });
  expect(await loadPublishedPolicy()).toEqual(settings);
  await request(app())
    .put('/email/usage-notification')
    .send({ settings: { ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS, enabled: true } })
    .expect(200);
  await usageRunner.runOnce();
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][0]).toMatchObject({
    to: { address: user.email },
    subject: 'Your Nova usage is at 80% / Votre utilisation de Nova atteint 80 %',
  });
  expect(mockSend.mock.calls[0][0].html).toContain('cid:nova-star-white.png');
  expect(mockSend.mock.calls[0][0].html).toContain('Vous avez utilisé');
  const { unsubscribeUsageEmails } = require('@librechat/api');
  const link = mockSend.mock.calls[0][0].text.match(
    /https:\/\/nova\.example\/usage-email\/unsubscribe#[a-f0-9]{64}/,
  )?.[0];
  expect(link).toBeDefined();
  expect(mockSend.mock.calls[0][0].html).toContain(link);
  expect(mockSend.mock.calls[0][0].html).toContain('Turn off usage email notifications');
  expect(
    await unsubscribeUsageEmails({ User, UsageEmailUnsubscribe }, new URL(link).hash.slice(1)),
  ).toBe(true);
  expect((await User.findById(user._id).lean()).usageEmailsEnabled).toBe(false);

  const result = await request(app()).get('/email/usage-notification').expect(200);
  expect(result.body.activity.sent).toBe(1);
  await mongoose.connection
    .collection('finopspolicies')
    .updateOne({}, { $set: { 'settings.tiers.plus.monthlyBudgetCAD': 'invalid' } });
  await expect(loadPublishedPolicy()).rejects.toThrow();
  await MonthlyUsage.deleteMany({});
});
it('queues individual sends, tracks progress, and audits without content or addresses', async () => {
  const user = await User.create({ name: 'Recipient', email: 'recipient@example.com' });
  const { logger } = require('@librechat/data-schemas');
  const log = jest.spyOn(logger, 'info');
  const response = await request(app())
    .post('/email')
    .send({ content, audience: { type: 'users', userIds: [user._id.toString()] } })
    .expect(202);
  await runner.whenIdle();
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls[0][0]).toMatchObject({
    to: { address: user.email },
    subject: content.subject,
  });
  const detail = await request(app()).get(`/email/${response.body.email.id}`).expect(200);
  expect(detail.body.email).toMatchObject({
    status: 'completed',
    sentCount: 1,
    body: content.body,
  });
  const entries = log.mock.calls.filter(([event]) =>
    ['audit.admin.email_queued', 'audit.admin.email_settled'].includes(event),
  );
  expect(entries).toHaveLength(2);
  expect(JSON.stringify(entries)).not.toMatch(/recipient@example.com|Notice \/ Avis|\*\*Hello\*\*/);
});
it('renders previews without configured mail and sends tests only to the administrator', async () => {
  mockConfigured = false;
  const preview = await request(app())
    .post('/email/preview')
    .send({ content: { subject: '<img src=x>', body: '<script>secret</script>' } })
    .expect(200);
  expect(preview.body.html).toContain('data:image/png;base64,');
  expect(preview.body.html).toContain('&lt;script&gt;');
  expect(preview.body.html).not.toContain('<script>');
  await request(app())
    .post('/email')
    .send({ content, audience: { type: 'all' } })
    .expect(503, { code: 'ADMIN_EMAIL_NOT_CONFIGURED' });
  mockConfigured = true;
  await request(app()).post('/email/test').send({ content }).expect(200, { sent: true });
  expect(mockSend.mock.calls[0][0].to.address).toBe('admin@example.com');
  await request(app('ADMIN', ''))
    .post('/email/test')
    .send({ content })
    .expect(400, { code: 'ADMIN_EMAIL_TEST_NO_ADDRESS' });
  await request(app())
    .post('/email/test')
    .send({ content, email: 'other@example.com' })
    .expect(400);
});
it('rejects invalid input, empty audiences and unknown records with stable codes', async () => {
  await request(app())
    .post('/email')
    .send({ content: { ...content, subject: 'x\r\nBcc: attack' }, audience: { type: 'all' } })
    .expect(400, { code: 'INVALID_ADMIN_EMAIL_REQUEST' });
  await request(app())
    .post('/email')
    .send({ content, audience: { type: 'all' } })
    .expect(422, { code: 'ADMIN_EMAIL_NO_RECIPIENTS' });
  await request(app()).get('/email/not-an-id').expect(400, { code: 'INVALID_ADMIN_EMAIL_REQUEST' });
  const response = await request(app()).get('/email/507f1f77bcf86cd799439011').expect(404);
  expect(response.body).toEqual({ code: 'ADMIN_EMAIL_NOT_FOUND' });
});
it('returns no transport details when a test delivery fails', async () => {
  mockSend.mockRejectedValueOnce(new Error('private SMTP host and recipient@example.com'));
  await request(app())
    .post('/email/test')
    .send({ content })
    .expect(502, { code: 'ADMIN_EMAIL_TEST_FAILED' });
  expect(mockClose).toHaveBeenCalled();
});

it('renders the real document', async () => {
  const { renderDocument } = require('~/server/services/AdminEmailService');
  await expect(renderDocument(content)).resolves.toContain('<strong>Hello</strong>');
});

it('reports a successful cancellation even if its audit lookup fails', async () => {
  const queued = await AdminEmail.create({
    subject: content.subject,
    body: content.body,
    audience: { type: 'all' },
    createdBy: adminId,
    status: 'queued',
    recipientCount: 1,
  });
  jest.spyOn(AdminEmail, 'findById').mockImplementationOnce(() => {
    throw new Error('private audit database details');
  });
  const response = await request(app()).post(`/email/${queued._id}/cancel`).expect(200);
  expect(response.body.email).toMatchObject({ id: queued._id.toString(), status: 'cancelled' });
  expect((await AdminEmail.findOne({ _id: queued._id }).lean()).status).toBe('cancelled');
  expect(JSON.stringify(response.body)).not.toContain('private audit database details');
});
