const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({ delete: jest.fn(), clear: jest.fn() })),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));

const ProtectedBConfig = require('~/models/ProtectedBConfig');
const {
  GuardrailsEnablementConflictError,
  ContentSafetyThresholdsConflictError,
  getJailbreakPolicyConfig,
  getGuardrailsEnablementConfig,
  getClassificationPoliciesConfig,
  getContentSafetyThresholdsConfig,
  upsertJailbreakPolicyConfig,
  upsertGuardrailsEnablementConfig,
  upsertClassificationPoliciesConfig,
  upsertContentSafetyThresholdsConfig,
  upsertProtectedBConfig,
} = require('../ProtectedBService');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await ProtectedBConfig.deleteMany({});
});

describe('ProtectedBService cabinet confidence caveat persistence', () => {
  const readStoredFlag = async () =>
    (await ProtectedBConfig.findOne({ singletonKey: 'default' }).lean())
      .cabinetConfidenceCaveatEnabled;

  it('defaults to hidden when the singleton is first created without the flag', async () => {
    const created = await upsertClassificationPoliciesConfig({ policies: {} });

    expect(created.cabinetConfidenceCaveatEnabled).toBe(false);
    expect(await readStoredFlag()).toBe(false);
  });

  it.each([true, false])('overwrites the stored flag with an explicit %s', async (value) => {
    await upsertClassificationPoliciesConfig({
      policies: {},
      cabinetConfidenceCaveatEnabled: !value,
    });

    const updated = await upsertClassificationPoliciesConfig({
      policies: {},
      cabinetConfidenceCaveatEnabled: value,
    });

    expect(updated.cabinetConfidenceCaveatEnabled).toBe(value);
    expect(await readStoredFlag()).toBe(value);
  });

  it('preserves the stored flag across policies-only and legacy writes', async () => {
    await upsertClassificationPoliciesConfig({
      policies: {},
      cabinetConfidenceCaveatEnabled: true,
    });

    await upsertClassificationPoliciesConfig({
      policies: { protected_b: { enabled: true } },
      cabinetConfidenceCaveatEnabled: 'false',
    });
    await upsertProtectedBConfig({ enabled: false, allowedModels: {}, allowedTools: [] });

    expect(await readStoredFlag()).toBe(true);
    expect((await getClassificationPoliciesConfig()).cabinetConfidenceCaveatEnabled).toBe(true);
  });

  it('treats a non-boolean stored value as hidden', async () => {
    await ProtectedBConfig.collection.insertOne({
      singletonKey: 'default',
      cabinetConfidenceCaveatEnabled: 'true',
    });

    expect((await getClassificationPoliciesConfig()).cabinetConfidenceCaveatEnabled).toBe(false);
  });
});

describe('ProtectedBService Content Safety threshold persistence', () => {
  const allMedium = { hate: 'medium', sexual: 'medium', violence: 'medium', selfHarm: 'medium' };
  const thresholds = {
    unclassified: { hate: 'high', sexual: '5', violence: 'medium', selfHarm: 'low' },
    protected_b: { hate: 'low', sexual: '1', violence: '3', selfHarm: '7' },
  };
  const adminId = new mongoose.Types.ObjectId();
  const readStored = async () =>
    (await ProtectedBConfig.findOne({ singletonKey: 'default' }).lean()).contentSafetyThresholds;

  it("reads unsaved cells as medium, Nova's fixed default, when no singleton or value exists", async () => {
    expect(await getContentSafetyThresholdsConfig()).toEqual({
      thresholds: { unclassified: allMedium, protected_b: allMedium },
      updatedAt: null,
      updatedBy: null,
    });

    await ProtectedBConfig.collection.insertOne({
      singletonKey: 'default',
      // Odd cutoffs are strings; a numeric score is not a stored level.
      contentSafetyThresholds: {
        unclassified: { hate: 'low', sexual: 'off', violence: '3', selfHarm: 3 },
      },
    });
    expect((await getContentSafetyThresholdsConfig()).thresholds).toEqual({
      unclassified: { ...allMedium, hate: 'low', violence: '3' },
      protected_b: allMedium,
    });
  });

  const firstSave = (values = thresholds) =>
    upsertContentSafetyThresholdsConfig({
      thresholds: values,
      updatedBy: adminId,
      expectedUpdatedAt: null,
    });

  it('writes only thresholds and their attribution, preserving policies and their attribution', async () => {
    const policyAdminId = new mongoose.Types.ObjectId();
    await upsertClassificationPoliciesConfig({
      policies: { protected_b: { enabled: true, allowedTools: ['file_search'] } },
      cabinetConfidenceCaveatEnabled: true,
      updatedBy: policyAdminId,
    });
    const policiesBefore = await getClassificationPoliciesConfig();

    const saved = await firstSave();

    expect(saved.thresholds).toEqual(thresholds);
    expect(saved.updatedBy).toBe(String(adminId));
    expect(saved.updatedAt).toEqual(expect.any(String));
    const policies = await getClassificationPoliciesConfig();
    expect(policies.cabinetConfidenceCaveatEnabled).toBe(true);
    expect(policies.policies.protected_b).toEqual(
      expect.objectContaining({ enabled: true, allowedTools: ['file_search'] }),
    );
    // The Classification Policies card's "last updated" line must not move.
    expect(policies.updatedBy).toBe(String(policyAdminId));
    expect(policies.updatedAt).toBe(policiesBefore.updatedAt);
  });

  it('saves only against the loaded version and never overwrites a newer save', async () => {
    const first = await firstSave();
    const stale = { unclassified: allMedium, protected_b: allMedium };

    await expect(firstSave(stale)).rejects.toBeInstanceOf(ContentSafetyThresholdsConflictError);
    await expect(
      upsertContentSafetyThresholdsConfig({
        thresholds: stale,
        updatedBy: adminId,
        expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ContentSafetyThresholdsConflictError);
    expect(await readStored()).toEqual(thresholds);
    expect(await ProtectedBConfig.countDocuments()).toBe(1);

    const next = await upsertContentSafetyThresholdsConfig({
      thresholds: stale,
      updatedBy: adminId,
      expectedUpdatedAt: first.updatedAt,
    });
    expect(next.thresholds).toEqual(stale);
    expect(next.updatedAt).not.toBe(first.updatedAt);
  });

  it('accepts a first save against a singleton created by a policies write', async () => {
    await upsertClassificationPoliciesConfig({ policies: {} });

    expect((await firstSave()).thresholds).toEqual(thresholds);
    expect(await ProtectedBConfig.countDocuments()).toBe(1);
  });

  it('rejects a stale version without creating the singleton', async () => {
    await expect(
      upsertContentSafetyThresholdsConfig({
        thresholds,
        updatedBy: adminId,
        expectedUpdatedAt: '2026-11-02T14:30:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ContentSafetyThresholdsConflictError);
    expect(await ProtectedBConfig.countDocuments()).toBe(0);
  });

  it('keeps thresholds across policies-only and legacy Protected B writes', async () => {
    await firstSave();

    await upsertClassificationPoliciesConfig({ policies: { protected_b: { enabled: true } } });
    await upsertProtectedBConfig({ enabled: false, allowedModels: {}, allowedTools: [] });

    expect(await readStored()).toEqual(thresholds);
    const config = await getContentSafetyThresholdsConfig();
    expect(config.thresholds).toEqual(thresholds);
    expect(config.updatedBy).toBe(String(adminId));
  });

  it('stores medium defaults when a policies write creates the singleton', async () => {
    await upsertClassificationPoliciesConfig({ policies: {} });
    expect(await readStored()).toEqual({ unclassified: allMedium, protected_b: allMedium });
  });

  it.each([
    { ...thresholds, unclassified: { ...thresholds.unclassified, hate: 'off' } },
    { unclassified: thresholds.unclassified },
    { ...thresholds, protected_b: { ...thresholds.protected_b, jailbreak: 'low' } },
  ])('rejects values outside the shared contract without writing: %j', async (invalid) => {
    await expect(
      upsertContentSafetyThresholdsConfig({
        thresholds: invalid,
        updatedBy: adminId,
        expectedUpdatedAt: null,
      }),
    ).rejects.toThrow();
    expect(await ProtectedBConfig.countDocuments()).toBe(0);
  });

  it('enforces the severity enum at the model level', async () => {
    await expect(
      ProtectedBConfig.create({
        contentSafetyThresholds: { unclassified: { ...allMedium, hate: 'off' } },
      }),
    ).rejects.toThrow(/hate/);
  });
});

describe('ProtectedBService guardrail screening enablement persistence', () => {
  const allOn = { unclassified: true, protected_b: true };
  const adminId = new mongoose.Types.ObjectId();
  const save = (enabled, expectedUpdatedAt = null) =>
    upsertGuardrailsEnablementConfig({ enabled, updatedBy: adminId, expectedUpdatedAt });

  it('reads on when no singleton, no field or a damaged value exists', async () => {
    expect(await getGuardrailsEnablementConfig()).toEqual({
      enabled: allOn,
      updatedAt: null,
      updatedBy: null,
    });

    // A policies write creating the singleton must not store a value that reads as off.
    await upsertClassificationPoliciesConfig({ policies: {} });
    expect(
      (await ProtectedBConfig.findOne({ singletonKey: 'default' }).lean())
        .guardrailsEnabledByClassification,
    ).toBeUndefined();
    expect((await getGuardrailsEnablementConfig()).enabled).toEqual(allOn);

    await ProtectedBConfig.collection.updateOne(
      { singletonKey: 'default' },
      { $set: { guardrailsEnabledByClassification: { unclassified: 'false', protected_b: 0 } } },
    );
    expect((await getGuardrailsEnablementConfig()).enabled).toEqual(allOn);
  });

  it('keeps saved thresholds and jailbreak policy while off and after turning back on', async () => {
    const thresholds = {
      unclassified: { hate: 'high', sexual: '5', violence: 'medium', selfHarm: 'low' },
      protected_b: { hate: 'low', sexual: '1', violence: '3', selfHarm: '7' },
    };
    const policy = { unclassified: 'strict', protected_b: 'standard' };
    const savedThresholds = await upsertContentSafetyThresholdsConfig({
      thresholds,
      updatedBy: adminId,
      expectedUpdatedAt: null,
    });
    const savedPolicy = await upsertJailbreakPolicyConfig({
      policy,
      updatedBy: adminId,
      expectedUpdatedAt: null,
    });

    const off = await save({ unclassified: true, protected_b: false });
    expect(off.enabled).toEqual({ unclassified: true, protected_b: false });
    expect(await getContentSafetyThresholdsConfig()).toEqual(savedThresholds);
    expect(await getJailbreakPolicyConfig()).toEqual(savedPolicy);

    const on = await save(allOn, off.updatedAt);
    expect(on.enabled).toEqual(allOn);
    expect(await getContentSafetyThresholdsConfig()).toEqual(savedThresholds);
    expect(await getJailbreakPolicyConfig()).toEqual(savedPolicy);
  });

  it('keeps the switches across policies-only and legacy Protected B writes', async () => {
    const enabled = { unclassified: false, protected_b: true };
    await save(enabled);

    await upsertClassificationPoliciesConfig({ policies: { protected_b: { enabled: true } } });
    await upsertProtectedBConfig({ enabled: false, allowedModels: {}, allowedTools: [] });

    const config = await getGuardrailsEnablementConfig();
    expect(config.enabled).toEqual(enabled);
    expect(config.updatedBy).toBe(String(adminId));
  });

  it('saves only against the loaded version and never overwrites a newer save', async () => {
    const first = await save({ unclassified: false, protected_b: false });

    await expect(save(allOn)).rejects.toBeInstanceOf(GuardrailsEnablementConflictError);
    await expect(save(allOn, '2020-01-01T00:00:00.000Z')).rejects.toBeInstanceOf(
      GuardrailsEnablementConflictError,
    );
    expect((await getGuardrailsEnablementConfig()).enabled).toEqual({
      unclassified: false,
      protected_b: false,
    });
    expect(await ProtectedBConfig.countDocuments()).toBe(1);
    expect((await save(allOn, first.updatedAt)).enabled).toEqual(allOn);
  });

  it('rejects a stale version without creating the singleton', async () => {
    await expect(save(allOn, '2026-11-02T14:30:00.000Z')).rejects.toBeInstanceOf(
      GuardrailsEnablementConflictError,
    );
    expect(await ProtectedBConfig.countDocuments()).toBe(0);
  });

  it.each([
    { unclassified: 'false', protected_b: true },
    { unclassified: 0, protected_b: true },
    { unclassified: false },
    { unclassified: false, protected_b: true, protected_c: false },
  ])('rejects values outside the shared contract without writing: %j', async (invalid) => {
    await expect(save(invalid)).rejects.toThrow();
    expect(await ProtectedBConfig.countDocuments()).toBe(0);
  });
});
