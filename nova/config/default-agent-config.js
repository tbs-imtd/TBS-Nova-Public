function resolveDefaultAgentModel(env = process.env) {
  return (
    env.DEFAULT_AGENT_MODEL ||
    env.AZGPT61TERRA_DEPLOY_NAME ||
    env.AZGPT61TERRA_DEPLY_NAME ||
    'gpt-6.1-terra'
  );
}

function resolveProtectedBAgentModel(env = process.env) {
  return (
    env.PROTECTED_B_AGENT_MODEL || env.AZGPT51_DEPLOY_NAME || env.AZGPT51_DEPLY_NAME || 'gpt-5.1'
  );
}

function buildProtectedBAgentDefaults({ model, fileSearchTool, executeCodeTool }) {
  return {
    model,
    tools: [fileSearchTool, executeCodeTool],
    skills_enabled: true,
    skills: [],
  };
}

function buildDefaultAgentUpdate(agentConfig) {
  return {
    name: agentConfig.name,
    description: agentConfig.description,
    instructions: agentConfig.instructions,
    provider: agentConfig.provider,
    model: agentConfig.model,
    model_parameters: agentConfig.model_parameters,
    artifacts: agentConfig.artifacts,
    avatar: agentConfig.avatar,
    conversation_starters: [],
    conversation_starters_fr: [],
    tools: agentConfig.tools,
    skills_enabled: agentConfig.skills_enabled,
    skills: agentConfig.skills,
    category: agentConfig.category,
    dataClassification: agentConfig.dataClassification,
  };
}

module.exports = {
  resolveDefaultAgentModel,
  buildDefaultAgentUpdate,
  buildProtectedBAgentDefaults,
  resolveProtectedBAgentModel,
};
