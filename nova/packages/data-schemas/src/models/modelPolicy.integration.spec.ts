import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MODEL_POLICY_SCHEMA_VERSION } from 'librechat-data-provider';
import type { ModelAssignment } from 'librechat-data-provider';
import { createModelPolicyModel } from './modelPolicy';

type ModelPolicyModel = ReturnType<typeof createModelPolicyModel>;

let mongoServer: MongoMemoryServer;
let ModelPolicy: ModelPolicyModel;

const timestamp = new Date('2026-08-07T12:00:00.000Z');
const author = { id: 'admin-1', displayName: 'Nova Admin' };
const assignment: ModelAssignment = {
  modelId: 'azure-openai:gpt-5.1-ptu',
  preset: {
    reasoningEffort: 'low',
    verbosity: 'low',
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed',
  },
};
const assignments = {
  chat_default: assignment,
  work_default: assignment,
  title_generation: assignment,
  memory_agent: assignment,
  protected_b_default_agent: assignment,
  protected_b_source_analysis: assignment,
  protected_b_knowledge_base: assignment,
  deep_research: assignment,
  agent_translation: assignment,
};

const createPolicyInput = ({
  version,
  status,
}: {
  version: number;
  status: 'draft' | 'published';
}) => ({
  schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
  scope: { kind: 'global' as const, key: 'global' as const },
  version,
  status,
  catalogueVersion: 'a'.repeat(64),
  changeSummary: `Policy version ${version}`,
  assignments,
  billing: [
    {
      modelId: assignment.modelId,
      ptuBacked: true,
      pricing: {
        inputCadPerMillion: 0,
        outputCadPerMillion: 0,
        cachedInputCadPerMillion: 0,
      },
    },
  ],
  createdBy: author,
  createdAt: timestamp,
  updatedBy: author,
  updatedAt: timestamp,
  ...(status === 'published' ? { publishedBy: author, publishedAt: timestamp } : {}),
});

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  ModelPolicy = createModelPolicyModel(mongoose);
  await ModelPolicy.syncIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await ModelPolicy.deleteMany({});
});

describe('ModelPolicy persistence', () => {
  it('stores distinct immutable policy versions', async () => {
    await ModelPolicy.create(createPolicyInput({ version: 1, status: 'draft' }));
    await ModelPolicy.create(createPolicyInput({ version: 2, status: 'published' }));

    await expect(ModelPolicy.countDocuments({ 'scope.kind': 'global' })).resolves.toBe(2);
    await expect(
      ModelPolicy.create(createPolicyInput({ version: 2, status: 'draft' })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('allows only one published version for a scope', async () => {
    await ModelPolicy.create(createPolicyInput({ version: 1, status: 'published' }));

    await expect(
      ModelPolicy.create(createPolicyInput({ version: 2, status: 'published' })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('allows only one editable draft for a scope', async () => {
    await ModelPolicy.create(createPolicyInput({ version: 1, status: 'draft' }));

    await expect(
      ModelPolicy.create(createPolicyInput({ version: 2, status: 'draft' })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('supports superseding the active version before publishing its replacement', async () => {
    const active = await ModelPolicy.create(createPolicyInput({ version: 1, status: 'published' }));
    active.status = 'superseded';
    active.supersededAt = new Date('2026-08-07T13:00:00.000Z');
    active.supersededByVersion = 2;
    await active.save();

    await expect(
      ModelPolicy.create(createPolicyInput({ version: 2, status: 'published' })),
    ).resolves.toBeDefined();
    await expect(ModelPolicy.countDocuments({ status: 'published' })).resolves.toBe(1);
  });
});
