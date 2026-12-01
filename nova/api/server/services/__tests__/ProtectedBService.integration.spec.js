const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
    clear: jest.fn(),
  })),
}));

jest.mock('~/server/controllers/ModelController', () => ({
  getModelsConfig: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));

const ProtectedBConfig = require('~/models/ProtectedBConfig');
const {
  getClassificationPoliciesConfig,
  upsertClassificationPoliciesConfig,
  upsertProtectedBConfig,
} = require('../ProtectedBService');

const protectedBPolicy = {
  enabled: true,
  allowedModels: { azureOpenAI: ['gpt-5'] },
  allowedTools: ['file_search'],
  allowActions: false,
  defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
};

/**
 * The Admin Center owns `cabinetConfidenceCaveatEnabled`; Nova's policy writers (config scripts,
 * e2e seeding, legacy helper) share the singleton and must never reset it.
 */
describe('ProtectedBService Cabinet Confidence caveat persistence', () => {
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    await ProtectedBConfig.deleteMany({});
  });

  it('preserves an Admin-enabled flag across policy-only writes', async () => {
    await ProtectedBConfig.create({
      singletonKey: 'default',
      cabinetConfidenceCaveatEnabled: true,
    });

    const updated = await upsertClassificationPoliciesConfig({
      policies: { protected_b: protectedBPolicy },
    });
    expect(updated.cabinetConfidenceCaveatEnabled).toBe(true);
    expect(updated.policies.protected_b.enabled).toBe(true);

    await upsertProtectedBConfig({ ...protectedBPolicy, enabled: false });
    const current = await getClassificationPoliciesConfig();
    expect(current.cabinetConfidenceCaveatEnabled).toBe(true);
    expect(current.policies.protected_b.enabled).toBe(false);
  });

  it('defaults the flag off and treats a non-boolean stored value as off', async () => {
    const created = await upsertClassificationPoliciesConfig({
      policies: { protected_b: protectedBPolicy },
    });
    expect(created.cabinetConfidenceCaveatEnabled).toBe(false);

    // Bypass schema casting to mimic a malformed document written outside Mongoose.
    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { cabinetConfidenceCaveatEnabled: 'true' } },
    );
    expect((await getClassificationPoliciesConfig()).cabinetConfidenceCaveatEnabled).toBe(false);
  });
});

/**
 * The Admin Center owns `contentSafetyThresholds` too: one optional level per category per
 * classification, read fresh for every guardrail context. Nova sends only the saved, valid
 * levels; every other category takes the guardrail service's fixed default, medium.
 */
describe('ProtectedBService Content Safety thresholds', () => {
  const { logger } = require('@librechat/data-schemas');
  const {
    readGuardrailThresholdsConfig,
    getGuardrailContentSafetyThresholds,
  } = require('../GuardrailThresholdsService');
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await ProtectedBConfig.deleteMany({});
  });

  it('stores no level until one is saved, so the default (medium) applies', async () => {
    const created = await ProtectedBConfig.create({ singletonKey: 'default' });
    // Empty settings are not even stored (Mongoose minimizes empty objects).
    expect(created.toObject().contentSafetyThresholds).toBeUndefined();
    expect(await getGuardrailContentSafetyThresholds('protected_b')).toBeNull();
    expect(await getGuardrailContentSafetyThresholds('unclassified')).toBeNull();
  });

  it('reads the Admin Center jailbreak policy per classification, standard when unsaved', async () => {
    const { getGuardrailJailbreakPolicy } = require('../GuardrailThresholdsService');
    await ProtectedBConfig.create({ singletonKey: 'default' });
    expect(await getGuardrailJailbreakPolicy('protected_b')).toBe('standard');

    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { jailbreakPolicy: { protected_b: 'strict', unclassified: 'off' } } },
    );
    const config = await readGuardrailThresholdsConfig();
    expect(await getGuardrailJailbreakPolicy('protected_b', config)).toBe('strict');
    // A value written outside the Admin Center contract never weakens enforcement.
    expect(await getGuardrailJailbreakPolicy('unclassified', config)).toBe('standard');
    await expect(
      ProtectedBConfig.create({ singletonKey: 'other', jailbreakPolicy: { unclassified: 'off' } }),
    ).rejects.toThrow();
  });

  it('reads the per-classification screening switch; only a stored literal false disables', async () => {
    const {
      getGuardrailScreeningEnabled,
      getGeneratedFileScreeningPolicy,
    } = require('../GuardrailThresholdsService');
    await ProtectedBConfig.create({ singletonKey: 'default' });
    // Never saved: both screened, and a policy-only write keeps it unsaved.
    expect(await getGuardrailScreeningEnabled('unclassified')).toBe(true);
    expect(await getGuardrailScreeningEnabled('protected_b')).toBe(true);

    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      {
        $set: { guardrailsEnabledByClassification: { protected_b: false, unclassified: 'false' } },
      },
    );
    await upsertClassificationPoliciesConfig({ policies: {} });
    const config = await readGuardrailThresholdsConfig();
    expect(await getGuardrailScreeningEnabled('protected_b', config)).toBe(false);
    // A value written outside the Admin Center contract never turns screening off.
    expect(await getGuardrailScreeningEnabled('unclassified', config)).toBe(true);
    // The policies config the chat route resolves carries the stored switch unchanged.
    expect((await getClassificationPoliciesConfig()).guardrailsEnabledByClassification).toEqual({
      protected_b: false,
      unclassified: 'false',
    });
    const unscreened = { metadata: { guardrailUnscreened: {} } };
    const deployment = process.env.GUARDRAILS_ENABLED;
    process.env.GUARDRAILS_ENABLED = 'true';
    try {
      expect(await getGeneratedFileScreeningPolicy([unscreened])).toEqual({
        unclassified: true,
        protected_b: false,
      });
      // No unscreened record: nothing is read and the fail-closed default applies.
      expect(await getGeneratedFileScreeningPolicy([{ metadata: {} }])).toBeUndefined();
    } finally {
      process.env.GUARDRAILS_ENABLED = deployment;
      if (deployment === undefined) {
        delete process.env.GUARDRAILS_ENABLED;
      }
    }
  });

  it('accepts only the seven levels: low, medium, high and the odd scores 1, 3, 5, 7', async () => {
    for (const level of ['1', 'low', '3', 'medium', '5', 'high', '7']) {
      const saved = await ProtectedBConfig.create({
        singletonKey: `level-${level}`,
        contentSafetyThresholds: { unclassified: { violence: level } },
      });
      expect(saved.contentSafetyThresholds.unclassified.violence).toBe(level);
    }
    for (const level of ['off', 'none', 'MEDIUM', '', 4, '0', '2', '8']) {
      await expect(
        ProtectedBConfig.create({
          singletonKey: 'default',
          contentSafetyThresholds: { protected_b: { hate: level } },
        }),
      ).rejects.toThrow(mongoose.Error.ValidationError);
    }
  });

  it('sends each classification only its saved levels and applies a change to the next context', async () => {
    await ProtectedBConfig.create({
      singletonKey: 'default',
      contentSafetyThresholds: {
        unclassified: { hate: 'high', violence: 'low' },
        protected_b: { sexual: 'low', selfHarm: 'low' },
      },
    });
    expect(await getGuardrailContentSafetyThresholds('unclassified')).toEqual({
      hate: 'high',
      violence: 'low',
    });
    expect(await getGuardrailContentSafetyThresholds('protected_b')).toEqual({
      sexual: 'low',
      self_harm: 'low',
    });

    // An Admin Center write (direct, as the other repository makes it) applies immediately.
    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { 'contentSafetyThresholds.protected_b.hate': 'low' } },
    );
    expect((await getGuardrailContentSafetyThresholds('protected_b')).hate).toBe('low');
  });

  it('survives policy-only writes and omits malformed stored values', async () => {
    await ProtectedBConfig.create({
      singletonKey: 'default',
      contentSafetyThresholds: { unclassified: { violence: 'low', hate: 'high' } },
    });
    await upsertClassificationPoliciesConfig({ policies: { protected_b: protectedBPolicy } });
    await upsertProtectedBConfig({ ...protectedBPolicy, enabled: false });
    expect((await getGuardrailContentSafetyThresholds('unclassified')).violence).toBe('low');

    // Bypass schema casting to mimic a malformed document written outside Mongoose.
    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { 'contentSafetyThresholds.unclassified.violence': 'off' } },
    );
    expect(await getGuardrailContentSafetyThresholds('unclassified')).toEqual({ hate: 'high' });
    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $unset: { contentSafetyThresholds: '' } },
    );
    expect(await getGuardrailContentSafetyThresholds('unclassified')).toBeNull();
  });

  it('reads the policies config silently; only the guardrail lookup logs an invalid level', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    await ProtectedBConfig.create({ singletonKey: 'default' });
    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { 'contentSafetyThresholds.protected_b.sexual': 'off' } },
    );
    const config = await getClassificationPoliciesConfig();
    await getClassificationPoliciesConfig();
    expect(warn).not.toHaveBeenCalled();
    // The request's config carries the stored setting to the lookup, which omits and logs it.
    expect(await getGuardrailContentSafetyThresholds('protected_b', config)).toBeNull();
    expect(await getGuardrailContentSafetyThresholds('protected_b')).toBeNull();
    const invalid = warn.mock.calls.filter(([line]) =>
      String(line).startsWith('guardrails.content_safety_thresholds.invalid'),
    );
    expect(invalid).toEqual([
      [
        'guardrails.content_safety_thresholds.invalid classification=protected_b categories=sexual resolved=service_default',
      ],
    ]);
    // One read serves every context of a response.
    expect(await readGuardrailThresholdsConfig()).toEqual({
      contentSafetyThresholds: { protected_b: { sexual: 'off' } },
    });
  });
});
