import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { FileSources } from 'librechat-data-provider';
import type {
  DeploymentModelPolicyConfig,
  ModelAssignment,
  ModelPolicyAuthor,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { createModels } from '@librechat/data-schemas';
import { buildDeploymentModelCatalogue } from './catalogue';
import { createModelPolicyLifecycleService } from './lifecycle';

const author: ModelPolicyAuthor = { id: 'admin-1', displayName: 'Nova Administrator' };
const terraId = 'azureOpenAI:gpt-5.6-terra';
const protectedBId = 'azureOpenAI:gpt-5.1';

const createAssignment = (modelId: string): ModelAssignment => ({
  modelId,
  preset: {
    reasoningEffort: 'low',
    verbosity: 'low',
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed',
  },
});

const terraAssignment = createAssignment(terraId);
const protectedBAssignment = createAssignment(protectedBId);
const assignments = {
  chat_default: terraAssignment,
  work_default: terraAssignment,
  title_generation: protectedBAssignment,
  memory_agent: protectedBAssignment,
  protected_b_default_agent: protectedBAssignment,
  protected_b_source_analysis: protectedBAssignment,
  protected_b_knowledge_base: protectedBAssignment,
  deep_research: terraAssignment,
  agent_translation: terraAssignment,
  agent_builder_describe: terraAssignment,
  agent_builder_runtime: terraAssignment,
};
const billing = [
  {
    modelId: terraId,
    ptuBacked: false,
    pricing: { inputCadPerMillion: 2.25, outputCadPerMillion: 18 },
  },
  {
    modelId: protectedBId,
    ptuBacked: true,
    pricing: { inputCadPerMillion: 1.5, outputCadPerMillion: 12 },
  },
];

const modelPolicy: DeploymentModelPolicyConfig = {
  models: [
    {
      id: terraId,
      label: 'TBS Nova Terra',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-terra',
      capabilities: {
        classifications: ['unclassified'],
        reasoningEfforts: ['low', 'medium', 'high'],
        verbosityLevels: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsVision: true,
        supportsCodeInterpreter: true,
        supportsWebSearch: true,
        supportsDeepResearch: true,
      },
    },
    {
      id: protectedBId,
      label: 'GPT-5.1',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.1',
      capabilities: {
        classifications: ['unclassified', 'protected_b'],
        reasoningEfforts: ['low', 'medium', 'high'],
        verbosityLevels: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsVision: false,
        supportsCodeInterpreter: false,
        supportsWebSearch: false,
        supportsDeepResearch: false,
      },
    },
  ],
  fallbackAssignments: assignments,
};

const appConfig: AppConfig = {
  config: { modelPolicy },
  fileStrategy: FileSources.local,
  imageOutputType: 'png',
  endpoints: {
    azureOpenAI: {
      isValid: true,
      errors: [],
      modelNames: ['gpt-5.1', 'gpt-5.6-terra'],
      modelGroupMap: {
        'gpt-5.1': { group: 'protected-b' },
        'gpt-5.6-terra': { group: 'terra' },
      },
      groupMap: {
        'protected-b': {
          apiKey: 'test-key',
          baseURL: 'https://models.internal.example',
          serverless: true,
          models: { 'gpt-5.1': true },
        },
        terra: {
          apiKey: 'test-key',
          baseURL: 'https://models.internal.example',
          serverless: true,
          models: { 'gpt-5.6-terra': true },
        },
      },
    },
  },
};

const catalogueVersion = buildDeploymentModelCatalogue(appConfig).catalogue.catalogueVersion;
const createDraftPayload = (changeSummary: string) => ({
  catalogueVersion,
  changeSummary,
  assignments,
  billing,
});

let replicaSet: MongoMemoryReplSet;
let ModelPolicy: ReturnType<typeof createModels>['ModelPolicy'];
let currentTime: Date;

beforeAll(async () => {
  replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replicaSet.getUri());
  ModelPolicy = createModels(mongoose).ModelPolicy;
  await ModelPolicy.syncIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await replicaSet.stop();
});

beforeEach(async () => {
  await ModelPolicy.deleteMany({});
  currentTime = new Date('2026-08-07T14:00:00.000Z');
});

const getService = () =>
  createModelPolicyLifecycleService({
    mongoose,
    ModelPolicy,
    now: () => new Date(currentTime),
  });

describe('model policy lifecycle', () => {
  it('creates one draft and rejects stale updates without overwriting newer work', async () => {
    const service = getService();
    const created = await service.saveDraft(createDraftPayload('Initial policy'), author);

    expect(created.policy).toMatchObject({ version: 1, status: 'draft' });
    await expect(
      service.saveDraft(
        {
          ...createDraftPayload('Stale update'),
          expectedVersion: created.policy.version,
          expectedUpdatedAt: '2026-08-07T13:00:00.000Z',
        },
        author,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'MODEL_POLICY_DRAFT_CONFLICT',
    });

    currentTime = new Date('2026-08-07T14:05:00.000Z');
    const updated = await service.saveDraft(
      {
        ...createDraftPayload('Reviewed policy'),
        expectedVersion: created.policy.version,
        expectedUpdatedAt: created.policy.updatedAt,
      },
      author,
    );
    expect(updated.policy).toMatchObject({
      version: 1,
      changeSummary: 'Reviewed policy',
      updatedAt: currentTime.toISOString(),
    });
    await expect(ModelPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);
  });

  it('discards only the exact draft version requested', async () => {
    const service = getService();
    const draft = await service.saveDraft(createDraftPayload('Disposable policy'), author);

    await expect(
      service.discardDraft({
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: '2026-08-07T13:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'MODEL_POLICY_DRAFT_CONFLICT',
    });
    await expect(ModelPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);

    await expect(
      service.discardDraft({
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: draft.policy.updatedAt,
      }),
    ).resolves.toEqual({ discardedVersion: draft.policy.version });
    await expect(ModelPolicy.countDocuments({ status: 'draft' })).resolves.toBe(0);
  });

  it('publishes a valid draft atomically and returns it in history', async () => {
    const service = getService();
    const draft = await service.saveDraft(createDraftPayload('Initial policy'), author);
    currentTime = new Date('2026-08-07T14:10:00.000Z');

    const published = await service.publish(
      {
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: draft.policy.updatedAt,
      },
      appConfig,
      author,
    );

    expect(published.policy).toMatchObject({
      version: 1,
      status: 'published',
      publishedBy: author,
      publishedAt: currentTime.toISOString(),
    });
    await expect(service.getState()).resolves.toMatchObject({
      draft: null,
      published: { version: 1, status: 'published' },
    });
    await expect(service.getHistory()).resolves.toMatchObject({
      policies: [{ version: 1, status: 'published' }],
    });
  });

  it('publishes the initial policy with one atomic update when transactions are unavailable', async () => {
    const service = getService();
    const draft = await service.saveDraft(createDraftPayload('Initial standalone policy'), author);
    const session = await mongoose.startSession();
    const unavailable = Object.assign(
      new Error('Transaction numbers are only allowed on a replica set member or mongos'),
      { code: 20 },
    );
    jest.spyOn(session, 'withTransaction').mockRejectedValueOnce(unavailable);
    jest.spyOn(mongoose, 'startSession').mockResolvedValueOnce(session);
    currentTime = new Date('2026-08-07T14:10:00.000Z');

    const published = await service.publish(
      {
        expectedVersion: draft.policy.version,
        expectedUpdatedAt: draft.policy.updatedAt,
      },
      appConfig,
      author,
    );

    expect(published.policy).toMatchObject({
      version: 1,
      status: 'published',
      publishedBy: author,
      publishedAt: currentTime.toISOString(),
    });
    await expect(service.getState()).resolves.toMatchObject({
      draft: null,
      published: { version: 1, status: 'published' },
    });
  });

  it('leaves an invalid draft untouched and does not create a published policy', async () => {
    const service = getService();
    const draft = await service.saveDraft(
      { ...createDraftPayload('Incomplete prices'), billing: billing.slice(0, 1) },
      author,
    );

    await expect(
      service.publish(
        {
          expectedVersion: draft.policy.version,
          expectedUpdatedAt: draft.policy.updatedAt,
        },
        appConfig,
        author,
      ),
    ).rejects.toMatchObject({
      status: 422,
      code: 'MODEL_POLICY_DRAFT_INVALID',
      details: { validation: { valid: false } },
    });
    await expect(ModelPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);
    await expect(ModelPolicy.countDocuments({ status: 'published' })).resolves.toBe(0);
  });

  it('supersedes the active policy and rolls back by publishing a new version', async () => {
    const service = getService();
    const firstDraft = await service.saveDraft(createDraftPayload('Version one'), author);
    const first = await service.publish(
      {
        expectedVersion: firstDraft.policy.version,
        expectedUpdatedAt: firstDraft.policy.updatedAt,
      },
      appConfig,
      author,
    );

    currentTime = new Date('2026-08-07T14:20:00.000Z');
    const secondDraft = await service.saveDraft(
      {
        ...createDraftPayload('Version two'),
        assignments: { ...assignments, chat_default: protectedBAssignment },
      },
      author,
    );
    const second = await service.publish(
      {
        expectedVersion: secondDraft.policy.version,
        expectedUpdatedAt: secondDraft.policy.updatedAt,
      },
      appConfig,
      author,
    );

    currentTime = new Date('2026-08-07T14:30:00.000Z');
    const rolledBack = await service.rollback(
      {
        targetVersion: first.policy.version,
        expectedPublishedVersion: second.policy.version,
        changeSummary: 'Restore version one assignments',
      },
      appConfig,
      author,
    );

    expect(rolledBack.policy).toMatchObject({
      version: 3,
      status: 'published',
      changeSummary: 'Restore version one assignments',
      assignments: first.policy.assignments,
    });
    const history = await service.getHistory();
    expect(history.policies.map(({ version, status }) => ({ version, status }))).toEqual([
      { version: 3, status: 'published' },
      { version: 2, status: 'superseded' },
      { version: 1, status: 'superseded' },
    ]);
    expect(history.policies.find(({ version }) => version === 1)).toMatchObject({
      supersededByVersion: 2,
    });
    expect(history.policies.find(({ version }) => version === 2)).toMatchObject({
      supersededByVersion: 3,
    });
  });

  it('does not discard an existing draft to perform a rollback', async () => {
    const service = getService();
    const firstDraft = await service.saveDraft(createDraftPayload('Version one'), author);
    const first = await service.publish(
      {
        expectedVersion: firstDraft.policy.version,
        expectedUpdatedAt: firstDraft.policy.updatedAt,
      },
      appConfig,
      author,
    );
    await service.saveDraft(createDraftPayload('Unsaved operator work'), author);

    await expect(
      service.rollback(
        {
          targetVersion: first.policy.version,
          expectedPublishedVersion: first.policy.version,
          changeSummary: 'Unsafe rollback',
        },
        appConfig,
        author,
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'MODEL_POLICY_DRAFT_EXISTS',
    });
    await expect(ModelPolicy.countDocuments({ status: 'draft' })).resolves.toBe(1);
  });
});
