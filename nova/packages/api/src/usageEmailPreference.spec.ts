import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createModels, runAsSystem, tenantStorage } from '@librechat/data-schemas';
import {
  getUsageEmailPreference,
  setUsageEmailPreference,
  issueUsageEmailUnsubscribe,
  unsubscribeUsageEmails,
} from './usageEmailPreference';

const { User, UsageEmailUnsubscribe } = createModels(mongoose);
const models = { User, UsageEmailUnsubscribe };
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await UsageEmailUnsubscribe.init();
});
afterEach(async () => {
  await runAsSystem(async () => {
    await User.deleteMany({});
    await UsageEmailUnsubscribe.deleteMany({});
  });
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
const createUser = async () => {
  const user = await User.create({ email: 'user@example.com' });
  return { userId: user._id, tenantId: null };
};

it('defaults older users to subscribed and persists both preference values', async () => {
  const identity = await createUser();
  await User.collection.updateOne({ _id: identity.userId }, { $unset: { usageEmailsEnabled: '' } });
  expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: true });
  expect(await setUsageEmailPreference(User, identity, false)).toEqual({ enabled: false });
  expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: false });
  expect(await setUsageEmailPreference(User, identity, true)).toEqual({ enabled: true });
  expect(
    (await User.findById(identity.userId).lean())?.usageEmailPreferenceVersion,
  ).toBeUndefined();
});

it('issues a scoped opaque link, stores only a hash, and opts out idempotently', async () => {
  const identity = await createUser();
  const other = await User.create({ email: 'other@example.com' });
  const link = await issueUsageEmailUnsubscribe(
    models,
    identity,
    'https://nova.example/base/?ignored=1',
  );
  const url = new URL(link!);
  const token = url.hash.slice(1);
  expect(url.pathname).toBe('/base/usage-email/unsubscribe');
  expect(url.search).toBe('');
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  const stored = await UsageEmailUnsubscribe.findOne().lean();
  expect(JSON.stringify(stored)).not.toContain(token);
  expect(JSON.stringify(stored)).not.toContain('user@example.com');
  expect(await unsubscribeUsageEmails(models, token)).toBe(true);
  expect(await unsubscribeUsageEmails(models, token)).toBe(true);
  expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: false });
  expect(await getUsageEmailPreference(User, { userId: other._id, tenantId: null })).toEqual({
    enabled: true,
  });
  expect(await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example')).toBeNull();
});

it('revokes all previous links when users re-enable emails and accepts new links', async () => {
  const identity = await createUser();
  const first = await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example');
  const second = await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example');
  await unsubscribeUsageEmails(models, new URL(first!).hash.slice(1));
  await setUsageEmailPreference(User, identity, true);
  expect(await unsubscribeUsageEmails(models, new URL(first!).hash.slice(1))).toBe(false);
  expect(await unsubscribeUsageEmails(models, new URL(second!).hash.slice(1))).toBe(false);
  expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: true });
  const fresh = await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example');
  expect(await unsubscribeUsageEmails(models, new URL(fresh!).hash.slice(1))).toBe(true);
});

it('rejects malformed, unknown, expired, and deleted-user links without changing settings', async () => {
  const identity = await createUser();
  const link = await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example');
  expect(await unsubscribeUsageEmails(models, 'bad')).toBe(false);
  expect(await unsubscribeUsageEmails(models, 'a'.repeat(64))).toBe(false);
  await UsageEmailUnsubscribe.updateMany({}, { $set: { expiresAt: new Date(0) } });
  expect(await unsubscribeUsageEmails(models, new URL(link!).hash.slice(1))).toBe(false);
  expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: true });
  const fresh = await issueUsageEmailUnsubscribe(models, identity, 'https://nova.example');
  await User.deleteOne({ _id: identity.userId });
  expect(await unsubscribeUsageEmails(models, new URL(fresh!).hash.slice(1))).toBe(false);
});

it('enforces tenant boundaries for settings and uses only the token tenant when unsubscribing', async () => {
  const identity = await tenantStorage.run({ tenantId: 'a' }, async () => {
    const user = await User.create({ email: 'user@example.com' });
    return { userId: user._id, tenantId: 'a' };
  });
  const link = await tenantStorage.run({ tenantId: 'a' }, () =>
    issueUsageEmailUnsubscribe(models, identity, 'https://nova.example'),
  );
  await tenantStorage.run({ tenantId: 'b' }, async () => {
    expect(await setUsageEmailPreference(User, identity, false)).toBeNull();
    expect(await getUsageEmailPreference(User, identity)).toBeNull();
    expect(await unsubscribeUsageEmails(models, new URL(link!).hash.slice(1))).toBe(true);
  });
  await tenantStorage.run({ tenantId: 'a' }, async () => {
    expect(await getUsageEmailPreference(User, identity)).toEqual({ enabled: false });
  });
});
