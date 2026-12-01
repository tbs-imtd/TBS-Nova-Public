import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createModels, runAsSystem, tenantStorage } from '@librechat/data-schemas';
import {
  adminUsageEmailUpdateSchema,
  DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
} from 'librechat-data-provider';
import type { FinOpsPolicySettings } from 'librechat-data-provider';
import type { IMonthlyUsage } from '@librechat/data-schemas';
import type { AdminEmailOutgoingMessage } from './types';
import type { AdminUsageEmailRunnerDeps } from './usageNotification';
import {
  createAdminUsageEmailRunner,
  getAdminUsageEmailSettings,
  saveAdminUsageEmailSettings,
} from './usageNotification';

const { User, MonthlyUsage, AdminUsageEmailSettings, AdminUsageEmailDelivery } =
  createModels(mongoose);
const models = { AdminUsageEmailSettings, AdminUsageEmailDelivery };
const actor = new mongoose.Types.ObjectId();
const month = new Date().toISOString().slice(0, 7);
const enabled = { ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS, enabled: true };
let mongo: MongoMemoryServer;
let messages: AdminEmailOutgoingMessage[];
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([AdminUsageEmailSettings.init(), AdminUsageEmailDelivery.init()]);
});
beforeEach(() => {
  messages = [];
});
afterEach(async () => {
  await runAsSystem(async () =>
    Promise.all([
      User.deleteMany({}),
      MonthlyUsage.deleteMany({}),
      AdminUsageEmailSettings.deleteMany({}),
      AdminUsageEmailDelivery.deleteMany({}),
    ]),
  );
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
const configure = () => saveAdminUsageEmailSettings(models, enabled, actor);
const addUsage = async (
  email: string,
  usage = 80,
  customQuota: number | null = 100,
  accountType = 'Plus',
) => {
  const user = await User.create({ email, name: 'Recipient', accountType });
  const record = await MonthlyUsage.create({ user: user._id, month, usage, customQuota });
  return { user, record };
};
const runner = (overrides: Partial<AdminUsageEmailRunnerDeps> = {}) =>
  createAdminUsageEmailRunner({
    ...models,
    User,
    MonthlyUsage,
    loadPublishedPolicy: async () => null,
    loadResetLimit: async () => 1,
    creditsPerCAD: 1_000_000,
    legacyQuota: (accountType) => (accountType === 'Pro' ? 500 : 100),
    isEmailConfigured: () => true,
    createSender: () => ({
      send: async (message) => {
        messages.push(message);
      },
      close: () => undefined,
    }),
    renderDocument: async () => '<p>Safe</p>',
    createUnsubscribeUrl: async () => 'https://nova.example/usage-email/unsubscribe#test',
    sleep: async () => undefined,
    ...overrides,
  });

it('defaults to disabled and sends nothing without configuration or transport', async () => {
  expect((await getAdminUsageEmailSettings(models)).settings).toEqual(
    DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
  );
  await addUsage('user@example.com');
  await runner().runOnce();
  await configure();
  await runner({ isEmailConfigured: () => false }).runOnce();
  expect(messages).toHaveLength(0);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
});

it('sends once at the threshold, catches up above it, and excludes ineligible accounts', async () => {
  await configure();
  await addUsage('boundary@example.com');
  await addUsage('above@example.com', 125);
  await addUsage('under@example.com', 79.9);
  await addUsage('zero@example.com', 100, 0);
  await addUsage('pro-above@example.com', 500, null, 'Pro');
  const invalid = await addUsage('invalid@example.com');
  await User.updateOne({ _id: invalid.user._id }, { $set: { email: 'invalid' } });
  const deleted = await addUsage('deleted@example.com');
  await User.deleteOne({ _id: deleted.user._id });
  const old = await addUsage('old@example.com');
  await MonthlyUsage.updateOne({ _id: old.record._id }, { $set: { month: '2000-01' } });
  await runner().runOnce();
  await runner().runOnce();
  expect(messages.map((message) => message.to.address).sort()).toEqual([
    'above@example.com',
    'boundary@example.com',
  ]);
  expect(messages[0].subject).toContain('80%');
  expect(messages[0].text).toContain('80 %');
  expect(messages.find((message) => message.to.address === 'above@example.com')?.subject).toContain(
    '125%',
  );
  const activity = (await getAdminUsageEmailSettings(models)).activity;
  expect(activity).toMatchObject({ month, sent: 2, failed: 0, unconfirmed: 0 });
});

it('uses published tier budgets and user overrides instead of legacy custom quotas', async () => {
  await configure();
  const override = await addUsage('override@example.com', 160, 10_000);
  await addUsage('unlimited@example.com', 900_000, 1);
  await addUsage('pro@example.com', 80, 10_000, 'Pro');
  const policy: FinOpsPolicySettings = {
    currency: 'CAD',
    enforcementMode: 'soft_request_boundary',
    organizationMonthlyBudgetCAD: null,
    tiers: { plus: { monthlyBudgetCAD: null }, pro: { monthlyBudgetCAD: 0.0001 } },
    userOverrides: [{ userId: override.user.id, monthlyBudgetCAD: 0.0002 }],
    alerts: {
      thresholdsPercent: [75, 90, 100],
      forecastOverrunEnabled: false,
      recipientEmails: [],
    },
  };
  await runner({ loadPublishedPolicy: async () => policy }).runOnce();
  expect(messages.map((message) => message.to.address)).toEqual(['override@example.com']);
});

it('claims atomically across instances and settings edits do not resend an existing period', async () => {
  await configure();
  await addUsage('user@example.com');
  await Promise.all([runner().runOnce(), runner().runOnce()]);
  await saveAdminUsageEmailSettings(models, { ...enabled, thresholdPercent: 70 }, actor);
  await runner().runOnce();
  expect(messages).toHaveLength(1);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(1);
});

it('reads older settings with auto reset off and leaves notification-only usage unchanged', async () => {
  await configure();
  await AdminUsageEmailSettings.collection.updateOne({}, { $unset: { autoResetEnabled: '' } });
  expect((await getAdminUsageEmailSettings(models)).settings.autoResetEnabled).toBe(false);
  const { record } = await addUsage('user@example.com');
  await runner().runOnce();
  expect(messages).toHaveLength(1);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 0,
    lastResetDate: record.lastResetDate,
  });
});

it.each([false, true])(
  'skips exhausted users and Pro users with auto reset %s',
  async (autoResetEnabled) => {
    await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled }, actor);
    const exhausted = await addUsage('exhausted@example.com');
    await MonthlyUsage.updateOne(
      { _id: exhausted.record._id },
      { $set: { selfServiceResetCount: 1 } },
    );
    const pro = await addUsage('pro@example.com', 500, 500, 'Pro');
    await runner().runOnce();
    expect(messages).toHaveLength(0);
    expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
    expect(await MonthlyUsage.findById(exhausted.record._id).lean()).toMatchObject({
      usage: 80,
      selfServiceResetCount: 1,
    });
    expect(await MonthlyUsage.findById(pro.record._id).lean()).toMatchObject({
      usage: 500,
      selfServiceResetCount: 0,
    });
  },
);

it('resets at the configured threshold, uses the self-service counter, and stops at the shared limit', async () => {
  await saveAdminUsageEmailSettings(
    models,
    { ...enabled, autoResetEnabled: true, thresholdPercent: 70 },
    actor,
  );
  const { record } = await addUsage('user@example.com', 70);
  const worker = runner({ loadResetLimit: async () => 2 });
  await worker.runOnce();
  const first = await MonthlyUsage.findById(record._id).lean<IMonthlyUsage>();
  expect(first).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
    customQuota: 100,
    resetCount: 0,
  });
  expect(first!.lastResetDate!.getTime()).toBeGreaterThan(record.lastResetDate!.getTime());
  await MonthlyUsage.updateOne({ _id: record._id }, { $set: { usage: 70 } });
  await worker.runOnce();
  await MonthlyUsage.updateOne({ _id: record._id }, { $set: { usage: 70 } });
  await worker.runOnce();
  expect(messages).toHaveLength(2);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 70,
    selfServiceResetCount: 2,
  });
  expect(
    await AdminUsageEmailDelivery.countDocuments({ resetAt: { $type: 'date' }, status: 'sent' }),
  ).toBe(2);
});

it('allows the next month to start with a fresh reset allowance', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { user, record } = await addUsage('user@example.com');
  await MonthlyUsage.updateOne({ _id: record._id }, { $set: { selfServiceResetCount: 1 } });
  await runner().runOnce();
  const nextMonth = new Date(`${month}-01T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const next = await MonthlyUsage.create({
    user: user._id,
    month: nextMonth.toISOString().slice(0, 7),
    usage: 80,
    customQuota: 100,
    lastResetDate: nextMonth,
  });
  await runner({ now: () => nextMonth }).runOnce();
  expect(messages).toHaveLength(1);
  expect(await MonthlyUsage.findById(next._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 1,
  });
});

it('handles legacy records without a counter and never double-resets across workers', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  await MonthlyUsage.collection.updateOne(
    { _id: record._id },
    { $unset: { selfServiceResetCount: '' } },
  );
  await Promise.all([runner().runOnce(), runner().runOnce(), runner().runOnce()]);
  expect(messages).toHaveLength(1);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
});

it('loses safely to a self-service reservation made after the delivery claim', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  // Perform the actual conditional reservation Nova uses at the last possible moment.
  const insert = AdminUsageEmailDelivery.collection.insertOne.bind(
    AdminUsageEmailDelivery.collection,
  );
  jest
    .spyOn(AdminUsageEmailDelivery.collection, 'insertOne')
    .mockImplementationOnce(async (...args) => {
      const delivery = await insert(...args);
      await MonthlyUsage.findOneAndUpdate(
        { _id: record._id, selfServiceResetCount: { $lt: 1 } },
        { $inc: { selfServiceResetCount: 1 } },
      );
      return delivery;
    });
  await runner().runOnce();
  expect(messages).toHaveLength(0);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 1,
  });
});

it('retains the applied reset if SMTP fails and never repeats it on later polls', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  const send = jest.fn(async () => {
    throw Object.assign(new Error('private transport detail'), { responseCode: 550 });
  });
  await runner({ createSender: () => ({ send, close: () => undefined }) }).runOnce();
  await runner().runOnce();
  expect(send).toHaveBeenCalledTimes(1);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
  expect(await AdminUsageEmailDelivery.findOne().lean()).toMatchObject({
    status: 'failed',
    errorCode: 'SMTP_550',
    resetAt: expect.any(Date),
  });
});

it('sends nothing after an uncertain reset write and retains its durable claim', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  const update = MonthlyUsage.collection.findOneAndUpdate.bind(MonthlyUsage.collection);
  jest
    .spyOn(MonthlyUsage.collection, 'findOneAndUpdate')
    .mockImplementationOnce(async (...args) => {
      await update(...args);
      throw new Error('write result unavailable');
    });
  await expect(runner().runOnce()).rejects.toThrow('write result unavailable');
  await runner().runOnce();
  expect(messages).toHaveLength(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
  expect(await AdminUsageEmailDelivery.findOne().lean()).toMatchObject({ status: 'sending' });
});

it('starts a new notification period after a usage reset and after a monthly renewal', async () => {
  await configure();
  const { user, record } = await addUsage('user@example.com');
  await runner().runOnce();
  await MonthlyUsage.updateOne(
    { _id: record._id },
    { $set: { lastResetDate: new Date('2001-01-01'), usage: 0 } },
  );
  await runner().runOnce();
  expect(messages).toHaveLength(1);
  await MonthlyUsage.updateOne({ _id: record._id }, { $set: { usage: 80 } });
  await runner().runOnce();
  const nextMonth = new Date(`${month}-01T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  await MonthlyUsage.create({
    user: user._id,
    month: nextMonth.toISOString().slice(0, 7),
    usage: 80,
    customQuota: 100,
  });
  await runner({ now: () => nextMonth }).runOnce();
  expect(messages).toHaveLength(3);
});

it('keeps automatic resets, recipients, and activity isolated including the default tenant', async () => {
  const configureTenant = () =>
    saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const defaultUsage = await addUsage('default@example.com');
  await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
    await configureTenant();
    await addUsage('a@example.com');
  });
  await tenantStorage.run({ tenantId: 'tenant-b' }, async () => {
    await addUsage('b@example.com');
    expect((await getAdminUsageEmailSettings(models)).settings.enabled).toBe(false);
  });
  await runner().runOnce();
  expect(messages.map((message) => message.to.address)).toEqual(['a@example.com']);
  expect((await getAdminUsageEmailSettings(models)).activity.sent).toBe(0);
  expect(await MonthlyUsage.findById(defaultUsage.record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 0,
  });
  await configureTenant();
  await runner().runOnce();
  expect(messages.map((message) => message.to.address)).toEqual([
    'a@example.com',
    'default@example.com',
  ]);
});

it.each(['disable', 'reset', 'shutdown', 'upgrade', 'exhaust'] as const)(
  'does not send when %s happens during rendering',
  async (action) => {
    await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
    const { user, record } = await addUsage('user@example.com');
    let markRendering: () => void = () => undefined;
    let finishRendering: () => void = () => undefined;
    const rendering = new Promise<void>((resolve) => {
      markRendering = resolve;
    });
    const resume = new Promise<void>((resolve) => {
      finishRendering = resolve;
    });
    const worker = runner({
      renderDocument: async () => {
        markRendering();
        await resume;
        return '<p>Safe</p>';
      },
    });
    const running = worker.runOnce();
    await rendering;
    let stopping: Promise<void> | undefined;
    if (action === 'disable')
      await saveAdminUsageEmailSettings(models, DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS, actor);
    if (action === 'reset')
      await MonthlyUsage.updateOne(
        { _id: record._id },
        { $set: { usage: 0, lastResetDate: new Date('2001-01-01') } },
      );
    if (action === 'shutdown') stopping = worker.stop();
    if (action === 'upgrade')
      await User.updateOne({ _id: user._id }, { $set: { accountType: 'Pro' } });
    if (action === 'exhaust')
      await MonthlyUsage.updateOne({ _id: record._id }, { $set: { selfServiceResetCount: 1 } });
    finishRendering();
    await running;
    await stopping;
    expect(
      (await MonthlyUsage.findById(record._id).lean<IMonthlyUsage>())?.selfServiceResetCount,
    ).toBe(action === 'exhaust' ? 1 : 0);
    expect(messages).toHaveLength(0);
    expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
  },
);

it('records only sanitized failure codes and never retries failed or ambiguous attempts', async () => {
  await configure();
  await addUsage('failed@example.com');
  const send = jest.fn(async () => {
    throw Object.assign(new Error('secret server detail'), { responseCode: 550 });
  });
  await runner({ createSender: () => ({ send, close: () => undefined }) }).runOnce();
  await runner().runOnce();
  expect(send).toHaveBeenCalledTimes(1);
  const attempt = await AdminUsageEmailDelivery.findOne().lean();
  expect(attempt).toMatchObject({ status: 'failed', errorCode: 'SMTP_550' });
  expect(JSON.stringify(attempt)).not.toContain('secret');
  await AdminUsageEmailDelivery.updateOne({ _id: attempt?._id }, { $set: { status: 'sending' } });
  await runner().runOnce();
  expect(messages).toHaveLength(0);
  expect((await getAdminUsageEmailSettings(models)).activity.unconfirmed).toBe(1);
});

it('fails closed on policy read failures', async () => {
  await configure();
  await addUsage('user@example.com');
  await expect(
    runner({
      loadPublishedPolicy: async () => {
        throw new Error('unavailable');
      },
    }).runOnce(),
  ).rejects.toThrow('unavailable');
  expect(messages).toHaveLength(0);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
});

it('fails closed on unavailable or invalid monthly reset limits', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  await expect(
    runner({
      loadResetLimit: async () => {
        throw new Error('unavailable');
      },
    }).runOnce(),
  ).rejects.toThrow('unavailable');
  await expect(runner({ loadResetLimit: async () => 0 }).runOnce()).rejects.toThrow();
  expect(messages).toHaveLength(0);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 0,
  });
});

it('rechecks a reduced monthly limit after rendering', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { record } = await addUsage('user@example.com');
  await MonthlyUsage.updateOne({ _id: record._id }, { $set: { selfServiceResetCount: 1 } });
  let limit = 2;
  await runner({
    loadResetLimit: async () => limit,
    renderDocument: async () => {
      limit = 1;
      return '<p>Safe</p>';
    },
  }).runOnce();
  expect(messages).toHaveLength(0);
  expect(await AdminUsageEmailDelivery.countDocuments()).toBe(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 1,
  });
});

it('keeps resets independent of email transport but respects the automation switch', async () => {
  const { record } = await addUsage('user@example.com');
  await saveAdminUsageEmailSettings(
    models,
    { ...enabled, enabled: false, autoResetEnabled: true },
    actor,
  );
  await runner().runOnce();
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 80,
    selfServiceResetCount: 0,
  });
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  await runner({ isEmailConfigured: () => false }).runOnce();
  expect(messages).toHaveLength(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
  expect((await getAdminUsageEmailSettings(models)).activity.suppressed).toBe(1);
});

it.each([false, true])(
  'honors opt-out before a scan with auto reset %s',
  async (autoResetEnabled) => {
    await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled }, actor);
    const { user, record } = await addUsage('user@example.com');
    await User.updateOne({ _id: user._id }, { $set: { usageEmailsEnabled: false } });
    await runner().runOnce();
    await runner().runOnce();
    expect(messages).toHaveLength(0);
    expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
      usage: autoResetEnabled ? 0 : 80,
      selfServiceResetCount: autoResetEnabled ? 1 : 0,
    });
    expect((await getAdminUsageEmailSettings(models)).activity.suppressed).toBe(
      autoResetEnabled ? 1 : 0,
    );
  },
);

it.each([false, true])(
  'rechecks an opt-out during rendering with auto reset %s',
  async (autoResetEnabled) => {
    await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled }, actor);
    const { user, record } = await addUsage('user@example.com');
    await runner({
      renderDocument: async () => {
        await User.updateOne({ _id: user._id }, { $set: { usageEmailsEnabled: false } });
        return '<p>Safe</p>';
      },
    }).runOnce();
    expect(messages).toHaveLength(0);
    expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
      usage: autoResetEnabled ? 0 : 80,
      selfServiceResetCount: autoResetEnabled ? 1 : 0,
    });
    expect((await getAdminUsageEmailSettings(models)).activity.suppressed).toBe(1);
  },
);

it('checks the preference after the reset itself, immediately before sending', async () => {
  await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
  const { user, record } = await addUsage('user@example.com');
  const update = MonthlyUsage.collection.findOneAndUpdate.bind(MonthlyUsage.collection);
  jest
    .spyOn(MonthlyUsage.collection, 'findOneAndUpdate')
    .mockImplementationOnce(async (...args) => {
      const result = await update(...args);
      await User.updateOne({ _id: user._id }, { $set: { usageEmailsEnabled: false } });
      return result;
    });
  await runner().runOnce();
  expect(messages).toHaveLength(0);
  expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
    usage: 0,
    selfServiceResetCount: 1,
  });
});

it('adds the recipient unsubscribe URL to plain text and the document renderer', async () => {
  await configure();
  const { user } = await addUsage('user@example.com');
  const url = 'https://nova.example/usage-email/unsubscribe#opaque';
  const renderDocument = jest.fn(async () => '<p>Safe</p>');
  const createUnsubscribeUrl = jest.fn(async () => url);
  await runner({ createUnsubscribeUrl, renderDocument }).runOnce();
  expect(createUnsubscribeUrl).toHaveBeenCalledWith(user._id, null);
  expect(renderDocument).toHaveBeenCalledWith(expect.any(Object), { unsubscribeUrl: url });
  expect(messages[0].text).toContain(url);
});

it('continues delivery when the audit sink fails', async () => {
  await configure();
  await addUsage('first@example.com');
  await addUsage('second@example.com');
  await runner({
    onDelivery: async () => {
      throw new Error('private audit failure');
    },
  }).runOnce();
  expect(messages).toHaveLength(2);
  expect((await getAdminUsageEmailSettings(models)).activity.sent).toBe(2);
});

it.each([
  { settings: { ...enabled, thresholdPercent: 0 } },
  { settings: { ...enabled, autoResetEnabled: 'true' } },
  { settings: { ...enabled, thresholdPercent: 100.5 } },
  { settings: { ...enabled, tenantId: 'other' } },
  { settings: { ...enabled, content: { en: enabled.content.en } } },
  {
    settings: {
      ...enabled,
      content: {
        ...enabled.content,
        en: { subject: 'Hi\r\nBcc: other@example.com', body: 'Hello' },
      },
    },
  },
  {
    settings: {
      ...enabled,
      content: { ...enabled.content, en: { subject: 'Hi', body: '{{unsupported}}' } },
    },
  },
])('rejects invalid or untrusted configuration fields', (input) => {
  expect(adminUsageEmailUpdateSchema.safeParse(input).success).toBe(false);
});

it.each(['missing', 'null'] as const)(
  'includes legacy Plus users with a %s account type for notification and auto-reset',
  async (storedType) => {
    await saveAdminUsageEmailSettings(models, { ...enabled, autoResetEnabled: true }, actor);
    const { user, record } = await addUsage('legacy-plus@example.test');
    await User.collection.updateOne(
      { _id: user._id },
      storedType === 'missing' ? { $unset: { accountType: '' } } : { $set: { accountType: null } },
    );
    await runner().runOnce();
    expect(messages.map((message) => message.to.address)).toEqual(['legacy-plus@example.test']);
    expect(await MonthlyUsage.findById(record._id).lean()).toMatchObject({
      usage: 0,
      selfServiceResetCount: 1,
    });
  },
);
