const { logger } = require('@librechat/data-schemas');
const { finOpsPolicyPublishedSchema } = require('librechat-data-provider');
const { FinOpsPolicy, User } = require('~/db/models');
const { CREDITS_PER_CAD } = require('~/models/currency');

const requestPublishedPolicyCache = new WeakMap();

const toTimestamp = (value) => (value instanceof Date ? value.toISOString() : value);

const normalizePublishedPolicy = (document) => {
  if (!document) {
    return null;
  }

  return {
    schemaVersion: document.schemaVersion,
    scope: document.scope,
    version: document.version,
    status: document.status,
    changeSummary: document.changeSummary,
    settings: document.settings,
    createdBy: document.createdBy,
    createdAt: toTimestamp(document.createdAt),
    updatedBy: document.updatedBy,
    updatedAt: toTimestamp(document.updatedAt),
    publishedBy: document.publishedBy,
    publishedAt: toTimestamp(document.publishedAt),
  };
};

const loadPublishedGlobalFinOpsPolicy = async () => {
  let document;
  try {
    document = await FinOpsPolicy.findOne({
      'scope.kind': 'global',
      'scope.key': 'global',
      status: 'published',
    })
      .select({
        _id: 0,
        schemaVersion: 1,
        scope: 1,
        version: 1,
        status: 1,
        changeSummary: 1,
        settings: 1,
        createdBy: 1,
        createdAt: 1,
        updatedBy: 1,
        updatedAt: 1,
        publishedBy: 1,
        publishedAt: 1,
      })
      .lean();
  } catch (error) {
    logger.error('[finOpsEnvelope] Failed to load the published global policy', { error });
    return null;
  }

  const parsed = finOpsPolicyPublishedSchema.safeParse(normalizePublishedPolicy(document));
  if (parsed.success) {
    return parsed.data;
  }
  if (document) {
    logger.error('[finOpsEnvelope] Ignoring malformed published global policy', {
      issues: parsed.error.issues.map((issue) => ({ path: issue.path, code: issue.code })),
    });
  }
  return null;
};

const getPublishedGlobalFinOpsPolicy = (req) => {
  if (!req || typeof req !== 'object') {
    return loadPublishedGlobalFinOpsPolicy();
  }

  const cached = requestPublishedPolicyCache.get(req);
  if (cached) {
    return cached;
  }

  const pending = loadPublishedGlobalFinOpsPolicy();
  requestPublishedPolicyCache.set(req, pending);
  return pending;
};

const cadToCredits = (value) => (value == null ? null : Math.round(value * CREDITS_PER_CAD));

const resolvePublishedFinOpsEnvelope = async ({ userId, req }) => {
  const policy = await getPublishedGlobalFinOpsPolicy(req);
  if (!policy) {
    return null;
  }

  const normalizedUserId = userId.toString();
  const override = policy.settings.userOverrides.find((entry) => entry.userId === normalizedUserId);
  const user = override ? null : await User.findById(userId, 'accountType').lean();
  const tier = user?.accountType === 'Pro' ? 'pro' : 'plus';
  const monthlyBudgetCAD =
    override?.monthlyBudgetCAD ?? policy.settings.tiers[tier].monthlyBudgetCAD;

  return {
    source: 'published',
    policyVersion: policy.version,
    currency: policy.settings.currency,
    enforcementMode: policy.settings.enforcementMode,
    envelopeScope: override ? 'user_override' : tier,
    monthlyBudgetCAD,
    monthlyBudgetCredits: cadToCredits(monthlyBudgetCAD),
    organizationMonthlyBudgetCAD: policy.settings.organizationMonthlyBudgetCAD,
    organizationMonthlyBudgetCredits: cadToCredits(policy.settings.organizationMonthlyBudgetCAD),
  };
};

module.exports = {
  cadToCredits,
  loadPublishedGlobalFinOpsPolicy,
  resolvePublishedFinOpsEnvelope,
};
