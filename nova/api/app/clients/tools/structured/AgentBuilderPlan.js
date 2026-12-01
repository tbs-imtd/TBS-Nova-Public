const { Tool } = require('@librechat/agents/langchain/tools');
const {
  AGENT_BUILDER_PLAN_TOOL,
  agentBuilderPlanToolInputV1Schema,
} = require('librechat-data-provider');

class AgentBuilderPlan extends Tool {
  name = AGENT_BUILDER_PLAN_TOOL;

  description =
    'Submit the complete governed Agent Builder plan for review in the Nova interface. ' +
    'Call this only after the user has provided enough information for a complete plan. ' +
    'The tool validates the full plan contract and does not create or modify agents.';

  schema = agentBuilderPlanToolInputV1Schema;

  constructor(fields = {}) {
    super();
    this.dataClassification =
      fields.req?.body?.dataClassification === 'protected_b' ? 'protected_b' : 'unclassified';
  }

  async _call(input) {
    const { bundle } = agentBuilderPlanToolInputV1Schema.parse(input);
    if (bundle.data_classification !== this.dataClassification) {
      throw new Error(
        `The plan classification must be ${this.dataClassification} for this conversation.`,
      );
    }

    return JSON.stringify({
      status: 'accepted',
      schema_version: bundle.schema_version,
      root_draft_key: bundle.root_draft_key,
      draft_count: bundle.drafts.length,
      relationship_count: bundle.relationships.length,
    });
  }
}

module.exports = AgentBuilderPlan;
