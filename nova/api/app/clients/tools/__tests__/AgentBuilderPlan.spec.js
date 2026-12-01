const {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
} = require('librechat-data-provider');
const AgentBuilderPlan = require('../structured/AgentBuilderPlan');

const createBundle = (classification = 'unclassified') => ({
  schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
  data_classification: classification,
  root_draft_key: AGENT_DRAFT_V1_EXAMPLE.draft_key,
  drafts: [
    {
      ...AGENT_DRAFT_V1_EXAMPLE,
      direct: {
        ...AGENT_DRAFT_V1_EXAMPLE.direct,
        data_classification: classification,
      },
    },
  ],
  relationships: [],
});

describe('AgentBuilderPlan', () => {
  it('accepts a valid plan without creating an agent', async () => {
    const tool = new AgentBuilderPlan({
      req: { body: { dataClassification: 'unclassified' } },
    });

    const result = JSON.parse(await tool._call({ bundle: createBundle() }));

    expect(result).toEqual(
      expect.objectContaining({
        status: 'accepted',
        draft_count: 1,
        relationship_count: 0,
      }),
    );
  });

  it('rejects a plan from a different classification', async () => {
    const tool = new AgentBuilderPlan({
      req: { body: { dataClassification: 'protected_b' } },
    });

    await expect(tool._call({ bundle: createBundle() })).rejects.toThrow(
      'The plan classification must be protected_b',
    );
  });
});
