const { Tool } = require('@librechat/agents/langchain/tools');
const {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  agentBuilderClarificationToolInputV1Schema,
} = require('librechat-data-provider');

class AgentBuilderClarification extends Tool {
  name = AGENT_BUILDER_CLARIFICATION_TOOL;

  description =
    'Ask the user one or two focused multiple-choice questions in the Nova Agent Builder. ' +
    'Use this only when the answers would materially change the agent plan, then end the turn.';

  schema = agentBuilderClarificationToolInputV1Schema;

  async _call(input) {
    const { questions } = agentBuilderClarificationToolInputV1Schema.parse(input);
    return JSON.stringify({
      status: 'waiting_for_user',
      question_count: questions.length,
    });
  }
}

module.exports = AgentBuilderClarification;
