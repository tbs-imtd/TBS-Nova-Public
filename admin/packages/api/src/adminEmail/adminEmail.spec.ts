import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createModels, runAsSystem, tenantStorage } from '@librechat/data-schemas';
import { adminEmailSendRequestSchema } from 'librechat-data-provider';
import type { AdminEmailRunnerDeps, AdminEmailOutgoingMessage } from './types';
import {
  createAdminEmail,
  cancelAdminEmail,
  listAdminEmails,
  countAdminEmailRecipients,
  searchAdminEmailUsers,
} from './service';
import { createAdminEmailRunner, toAdminEmailFailureCode } from './runner';
import { renderAdminEmailBodyHtml } from './markdown';

const { User, AdminEmail } = createModels(mongoose);
const actor = { userId: new mongoose.Types.ObjectId(), name: 'Admin' };
const content = { subject: 'Service notice', body: '**Hello** / Bonjour' };
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterEach(async () => {
  await runAsSystem(async () => {
    await User.deleteMany({});
    await AdminEmail.deleteMany({});
  });
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
const addUser = (email: string, extra = {}) => User.create({ email, name: 'Recipient', ...extra });
const queue = (audience: object = { type: 'all' }) =>
  createAdminEmail({ AdminEmail, User }, { content, audience }, actor);
const makeRunner = (overrides: Partial<AdminEmailRunnerDeps> = {}) =>
  createAdminEmailRunner({
    AdminEmail,
    User,
    isEmailConfigured: () => true,
    renderDocument: async () => '<p>Safe</p>',
    createSender: () => ({ send: async () => undefined, close: () => undefined }),
    ...overrides,
  });

it.each([
  {
    content: { subject: 'Hello\r\nBcc: other@example.com', body: 'Hi' },
    audience: { type: 'all' },
  },
  { content: { subject: '', body: 'Hi' }, audience: { type: 'all' } },
  { content, audience: { type: 'all', userIds: [] } },
  {
    content,
    audience: { type: 'users', userIds: [actor.userId.toString(), actor.userId.toString()] },
  },
  { content, audience: { type: 'all' }, tenantId: 'other' },
])('rejects malformed or extra send fields', (input) => {
  expect(adminEmailSendRequestSchema.safeParse(input).success).toBe(false);
});

it('counts default Plus accounts, escapes searches, and restricts selected recipients', async () => {
  const selected = await addUser('selected@example.com', { accountType: 'Plus', name: 'A.*' });
  await addUser('pro@example.com', { accountType: 'Pro' });
  const legacy = await addUser('legacy@example.com');
  await User.updateOne({ _id: legacy._id }, { $unset: { accountType: 1 } });
  expect(
    await countAdminEmailRecipients(User, { type: 'accountType', accountType: 'Plus' }),
  ).toEqual({ count: 2 });
  expect((await searchAdminEmailUsers(User, { search: '.*' })).users.map((u) => u.id)).toEqual([
    selected._id.toString(),
  ]);
  const messages: AdminEmailOutgoingMessage[] = [];
  const runner = makeRunner({
    createSender: () => ({
      send: async (m) => {
        messages.push(m);
      },
      close: () => undefined,
    }),
  });
  const { record } = await queue({ type: 'users', userIds: [selected._id.toString()] });
  runner.kick();
  runner.kick();
  await runner.whenIdle();
  expect(messages.map((m) => m.to.address)).toEqual(['selected@example.com']);
  expect((await AdminEmail.findById(record._id))?.status).toBe('completed');
});

it('sends with bounded concurrency, records only safe failures, and closes once', async () => {
  await Promise.all(['a', 'b', 'c', 'd'].map((name) => addUser(`${name}@example.com`)));
  const { record } = await queue();
  let active = 0;
  let maxActive = 0;
  let closed = 0;
  const runner = makeRunner({
    concurrency: 2,
    batchSize: 3,
    createSender: () => ({
      send: async (message) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise<void>((resolve) => setImmediate(resolve));
        active--;
        if (message.to.address.startsWith('b'))
          throw Object.assign(new Error('private contents'), { responseCode: 550 });
      },
      close: () => {
        closed++;
      },
    }),
  });
  runner.kick();
  await runner.whenIdle();
  const result = await AdminEmail.findById(record._id).lean();
  expect(maxActive).toBe(2);
  expect(closed).toBe(1);
  expect(result).toMatchObject({
    status: 'completed_with_errors',
    recipientCount: 4,
    sentCount: 3,
    failedCount: 1,
  });
  expect(result?.failures).toHaveLength(1);
  expect(result?.failures[0].code).toBe('SMTP_550');
  expect(JSON.stringify(result)).not.toContain('private contents');
});

it('cancels queued sends and stops an in-flight send after its batch', async () => {
  await Promise.all(['a', 'b', 'c'].map((name) => addUser(`${name}@example.com`)));
  const queued = await queue();
  expect((await cancelAdminEmail(AdminEmail, queued.record._id.toString())).status).toBe(
    'cancelled',
  );
  const sending = await queue();
  let delivered = 0;
  const runner = makeRunner({
    batchSize: 1,
    createSender: () => ({
      send: async () => {
        delivered++;
        await cancelAdminEmail(AdminEmail, sending.record._id.toString());
      },
      close: () => undefined,
    }),
  });
  runner.kick();
  await runner.whenIdle();
  expect(delivered).toBe(1);
  expect(await AdminEmail.findById(sending.record._id).lean()).toMatchObject({
    status: 'cancelled',
    sentCount: 1,
  });
  await expect(cancelAdminEmail(AdminEmail, queued.record._id.toString())).rejects.toMatchObject({
    status: 409,
  });
});

it('honours cancellation accepted between the last progress update and finalization', async () => {
  await addUser('recipient@example.com');
  const { record } = await queue();
  const updateJob = AdminEmail.findOneAndUpdate.bind(AdminEmail);
  const updateSpy = jest.spyOn(AdminEmail, 'findOneAndUpdate').mockImplementation((...args) => {
    const query = updateJob(...args);
    const update = query.getUpdate();
    if (!Array.isArray(update) && update?.$inc?.sentCount) {
      // Run the real cancellation immediately after MongoDB commits the progress update.
      query.post(async () => {
        expect(await cancelAdminEmail(AdminEmail, record._id.toString())).toMatchObject({
          status: 'sending',
          cancelRequested: true,
        });
      });
    }
    return query;
  });
  const settled: string[] = [];
  const runner = makeRunner({
    onJobSettled: (job) => {
      settled.push(job.status);
    },
  });
  try {
    runner.kick();
    await runner.whenIdle();
    expect(await AdminEmail.findById(record._id).lean()).toMatchObject({
      status: 'cancelled',
      sentCount: 1,
    });
    expect(settled).toEqual(['cancelled']);
  } finally {
    updateSpy.mockRestore();
  }
});

it.each(['cancel', 'stop'] as const)(
  'does not start delivery when %s is requested during rendering',
  async (action) => {
    await addUser('recipient@example.com');
    const { record } = await queue();
    let renderStarted: (() => void) | undefined;
    let finishRendering: (() => void) | undefined;
    const rendering = new Promise<void>((resolve) => {
      renderStarted = resolve;
    });
    const rendered = new Promise<void>((resolve) => {
      finishRendering = resolve;
    });
    let delivered = 0;
    const runner = makeRunner({
      renderDocument: async () => {
        renderStarted?.();
        await rendered;
        return '<p>Safe</p>';
      },
      createSender: () => ({
        send: async () => {
          delivered++;
        },
        close: () => undefined,
      }),
    });
    runner.kick();
    await rendering;
    const stopping = action === 'stop' ? runner.stop() : null;
    if (action === 'cancel') {
      await cancelAdminEmail(AdminEmail, record._id.toString());
    }
    finishRendering?.();
    await stopping;
    await runner.whenIdle();
    expect(delivered).toBe(0);
    expect(await AdminEmail.findById(record._id).lean()).toMatchObject({
      status: action === 'cancel' ? 'cancelled' : 'interrupted',
      sentCount: 0,
    });
  },
);

it('marks interrupted sends at restart without redelivering them', async () => {
  await addUser('a@example.com');
  const { record } = await queue();
  await AdminEmail.updateOne({ _id: record._id }, { $set: { status: 'sending' } });
  let sent = 0;
  const runner = makeRunner({
    createSender: () => ({
      send: async () => {
        sent++;
      },
      close: () => undefined,
    }),
  });
  expect(await runner.recoverInterrupted()).toBe(1);
  runner.kick();
  await runner.whenIdle();
  expect(sent).toBe(0);
  expect((await AdminEmail.findById(record._id))?.status).toBe('interrupted');
});

it('keeps history and recipients within the creating tenant even when kicked from another tenant', async () => {
  await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
    await addUser('a@example.com');
    await queue();
  });
  await tenantStorage.run({ tenantId: 'tenant-b' }, async () => {
    await addUser('b@example.com');
    expect((await listAdminEmails(AdminEmail, {})).emails).toHaveLength(0);
  });
  const addresses: string[] = [];
  const runner = makeRunner({
    createSender: () => ({
      send: async (m) => {
        addresses.push(m.to.address);
      },
      close: () => undefined,
    }),
  });
  await tenantStorage.run({ tenantId: 'tenant-b' }, async () => {
    runner.kick();
    await runner.whenIdle();
  });
  expect(addresses).toEqual(['a@example.com']);
});

it('paces starts and fails safely when configuration or rendering fails', async () => {
  await Promise.all(['a', 'b', 'c'].map((name) => addUser(`${name}@example.com`)));
  let clock = 0;
  const starts: number[] = [];
  await queue();
  const runner = makeRunner({
    concurrency: 1,
    maxMessagesPerMinute: 60,
    now: () => new Date(clock),
    sleep: async (ms) => {
      clock += ms;
    },
    createSender: () => ({
      send: async () => {
        starts.push(clock);
      },
      close: () => undefined,
    }),
  });
  runner.kick();
  await runner.whenIdle();
  expect(starts).toEqual([0, 1000, 2000]);
  const unconfigured = await queue();
  const offline = makeRunner({ isEmailConfigured: () => false });
  offline.kick();
  await offline.whenIdle();
  expect(await AdminEmail.findById(unconfigured.record._id).lean()).toMatchObject({
    status: 'failed',
    errorCode: 'NOT_CONFIGURED',
  });
  const broken = await queue();
  const failing = makeRunner({
    renderDocument: async () => {
      throw new Error('private data');
    },
  });
  failing.kick();
  await failing.whenIdle();
  expect(await AdminEmail.findById(broken.record._id).lean()).toMatchObject({
    status: 'failed',
    errorCode: 'PROCESSING_ERROR',
  });
});

it('escapes raw HTML and strips unsafe URLs, images and user styles with the real renderer', async () => {
  const html = await renderAdminEmailBodyHtml(
    '## Notice\n\n**Hello** [safe](https://example.com) [bad](javascript:alert) ![image](https://example.com/pixel.png)\n\n<script>alert(1)</script><img src=x onerror=alert(1)>',
  );
  expect(html).toContain('<h2');
  expect(html).toContain('<strong>Hello</strong>');
  expect(html).toContain('href="https://example.com"');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toMatch(/<script|<img|href="javascript:/);
  expect(await renderAdminEmailBodyHtml('  ')).toBe('');
  expect(toAdminEmailFailureCode(new Error('address@example.com'))).toBe('SEND_FAILED');
  expect(toAdminEmailFailureCode({ code: 'address@example.com' })).toBe('SEND_FAILED');
});

it('caps retained failures while keeping the full failed-delivery count', async () => {
  await User.insertMany(
    Array.from({ length: 103 }, (_, index) => ({
      name: 'Recipient',
      email: `user-${index}@example.com`,
    })),
  );
  const { record } = await queue();
  const runner = makeRunner({
    batchSize: 25,
    createSender: () => ({
      send: async () => {
        throw Object.assign(new Error('private data'), { code: 'user@example.com' });
      },
      close: () => undefined,
    }),
  });
  runner.kick();
  await runner.whenIdle();
  const result = await AdminEmail.findById(record._id).lean();
  expect(result).toMatchObject({ status: 'failed', failedCount: 103, sentCount: 0 });
  expect(result?.failures).toHaveLength(100);
  expect(result?.failures.every((failure) => failure.code === 'SEND_FAILED')).toBe(true);
});

it('stops gracefully after the in-flight batch and leaves later queued jobs pending', async () => {
  await addUser('first@example.com');
  await addUser('second@example.com');
  const active = await queue();
  const pending = await queue();
  let release: (() => void) | undefined;
  let started: (() => void) | undefined;
  const began = new Promise<void>((resolve) => {
    started = resolve;
  });
  const finish = new Promise<void>((resolve) => {
    release = resolve;
  });
  let closed = false;
  const runner = makeRunner({
    batchSize: 1,
    createSender: () => ({
      send: async () => {
        started?.();
        await finish;
      },
      close: () => {
        closed = true;
      },
    }),
  });
  runner.kick();
  await began;
  const stopping = runner.stop();
  release?.();
  await stopping;
  expect(await AdminEmail.findById(active.record._id).lean()).toMatchObject({
    status: 'interrupted',
    sentCount: 1,
  });
  expect((await AdminEmail.findById(pending.record._id))?.status).toBe('queued');
  expect(closed).toBe(true);
});
