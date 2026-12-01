import mongoose from 'mongoose';
import { MODEL_POLICY_SCHEMA_VERSION } from 'librechat-data-provider';
import type { ModelAssignment } from 'librechat-data-provider';
import modelPolicySchema from './modelPolicy';

const ModelPolicy = mongoose.model('ModelPolicySchemaTest', modelPolicySchema);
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
  agent_builder_describe: assignment,
  agent_builder_runtime: assignment,
};

const createPolicy = (status: 'draft' | 'published') =>
  new ModelPolicy({
    schemaVersion: MODEL_POLICY_SCHEMA_VERSION,
    scope: { kind: 'global', key: 'global' },
    version: 1,
    status,
    catalogueVersion: 'a'.repeat(64),
    changeSummary: 'Initial policy',
    assignments,
    billing: [
      {
        modelId: assignment.modelId,
        ptuBacked: true,
        pricing: {
          inputCadPerMillion: 0,
          outputCadPerMillion: 0,
          cachedInputCadPerMillion: 0,
          cacheWriteCadPerMillion: 0,
        },
      },
    ],
    createdBy: author,
    createdAt: timestamp,
    updatedBy: author,
    updatedAt: timestamp,
    ...(status === 'published' ? { publishedBy: author, publishedAt: timestamp } : {}),
  });

describe('modelPolicySchema', () => {
  it('accepts a fully assigned published global policy', async () => {
    const policy = createPolicy('published');

    await expect(policy.validate()).resolves.toBeUndefined();
  });

  it('accepts an existing published policy without transitional Agent Builder assignments', async () => {
    const policy = createPolicy('published');
    policy.assignments.agent_builder_describe = undefined;
    policy.assignments.agent_builder_runtime = undefined;

    await expect(policy.validate()).resolves.toBeUndefined();
  });

  it('allows partial assignments only while a policy is a draft', async () => {
    const draft = createPolicy('draft');
    draft.assignments = { chat_default: assignment };
    const published = createPolicy('published');
    published.assignments = { chat_default: assignment };

    await expect(draft.validate()).resolves.toBeUndefined();
    await expect(published.validate()).rejects.toThrow(
      'Published model policy versions require every registered assignment',
    );
  });

  it('rejects unsupported schema and catalogue versions', async () => {
    const policy = createPolicy('draft');
    policy.schemaVersion = 2 as 1;
    policy.catalogueVersion = 'not-a-hash';

    await expect(policy.validate()).rejects.toThrow();
  });
});
