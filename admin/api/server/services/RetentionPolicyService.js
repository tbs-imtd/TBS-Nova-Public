const { CacheKeys, Time } = require('librechat-data-provider');
const { getLogStores } = require('~/cache');
const RetentionPolicyConfig = require('~/models/RetentionPolicyConfig');

const DEFAULT_STANDARD_CONVERSATION_RETENTION_DAYS = 30;
const MIN_STANDARD_CONVERSATION_RETENTION_DAYS = 1;
const MAX_STANDARD_CONVERSATION_RETENTION_DAYS = 365;
const SETTINGS_CACHE_KEY = 'standard_chat_retention_policy';

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);
const getAppConfigStore = () => getLogStores(CacheKeys.APP_CONFIG);

const normalizeRetentionDays = (value) => {
  if (!Number.isFinite(value)) {
    return DEFAULT_STANDARD_CONVERSATION_RETENTION_DAYS;
  }

  const rounded = Math.trunc(value);
  if (rounded < MIN_STANDARD_CONVERSATION_RETENTION_DAYS) {
    return MIN_STANDARD_CONVERSATION_RETENTION_DAYS;
  }
  if (rounded > MAX_STANDARD_CONVERSATION_RETENTION_DAYS) {
    return MAX_STANDARD_CONVERSATION_RETENTION_DAYS;
  }
  return rounded;
};

const formatRetentionPolicy = (doc) => ({
  standardConversationRetentionDays: normalizeRetentionDays(
    doc?.standardConversationRetentionDays,
  ),
  updatedAt: doc?.updatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
});

const invalidateRetentionCaches = async () => {
  const configStore = getConfigStore();
  const appConfigStore = getAppConfigStore();

  await Promise.allSettled([
    configStore.delete(SETTINGS_CACHE_KEY),
    configStore.delete(CacheKeys.STARTUP_CONFIG),
    typeof appConfigStore.clear === 'function' ? appConfigStore.clear() : Promise.resolve(false),
  ]);
};

const getRetentionPolicy = async () => {
  const cache = getConfigStore();
  const cached = await cache.get(SETTINGS_CACHE_KEY);
  if (cached) {
    return cached;
  }

  const doc = await RetentionPolicyConfig.findOne({ singletonKey: 'default' }).lean();
  const policy = formatRetentionPolicy(doc);
  await cache.set(SETTINGS_CACHE_KEY, policy, Time.FIVE_MINUTES);
  return policy;
};

const getStandardConversationRetentionDays = async () =>
  (await getRetentionPolicy()).standardConversationRetentionDays;

const upsertRetentionPolicy = async ({ standardConversationRetentionDays, updatedBy }) => {
  const updated = await RetentionPolicyConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: {
        standardConversationRetentionDays: normalizeRetentionDays(standardConversationRetentionDays),
        updatedBy,
      },
      $setOnInsert: {
        singletonKey: 'default',
      },
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
    },
  ).lean();

  await invalidateRetentionCaches();
  return formatRetentionPolicy(updated);
};

module.exports = {
  DEFAULT_STANDARD_CONVERSATION_RETENTION_DAYS,
  MIN_STANDARD_CONVERSATION_RETENTION_DAYS,
  MAX_STANDARD_CONVERSATION_RETENTION_DAYS,
  getRetentionPolicy,
  getStandardConversationRetentionDays,
  upsertRetentionPolicy,
  invalidateRetentionCaches,
};
