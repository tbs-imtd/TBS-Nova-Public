const {
  resolveDefaultAgentModel,
  buildDefaultAgentUpdate,
  buildProtectedBAgentDefaults,
  resolveProtectedBAgentModel,
} = require('../default-agent-config');

describe('default agent configuration', () => {
  it.each([
    [{}, 'gpt-6.1-terra'],
    [{ AZGPT54_DEPLY_NAME: 'gpt-5.4' }, 'gpt-6.1-terra'],
    [{ AZGPT61TERRA_DEPLY_NAME: 'terra-deployment' }, 'terra-deployment'],
    [{ AZGPT61TERRA_DEPLOY_NAME: 'terra-deployment' }, 'terra-deployment'],
    [{ AZGPT6SOL_DEPLY_NAME: 'legacy-sol' }, 'gpt-6.1-terra'],
    [{ DEFAULT_AGENT_MODEL: 'custom', AZGPT61TERRA_DEPLY_NAME: 'terra-deployment' }, 'custom'],
  ])('uses the current Nova model unless explicitly overridden', (env, expected) => {
    expect(resolveDefaultAgentModel(env)).toBe(expected);
  });
  it('clears conversation starters when updating an existing default agent', () => {
    const agentConfig = {
      name: 'TBS Nova',
      description: 'Description',
      instructions: 'Instructions',
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      model_parameters: {},
      artifacts: 'default',
      avatar: { filepath: '/nova.png', source: 'local' },
      conversation_starters: ['Legacy English prompt'],
      conversation_starters_fr: ['Ancienne invite française'],
      tools: ['file_search'],
      skills_enabled: true,
      skills: [],
      category: 'general',
      dataClassification: undefined,
    };

    expect(buildDefaultAgentUpdate(agentConfig)).toEqual({
      ...agentConfig,
      conversation_starters: [],
      conversation_starters_fr: [],
    });
  });

  it('uses the dedicated Protected B model override before GPT-5.1 deployment names', () => {
    expect(
      resolveProtectedBAgentModel({
        PROTECTED_B_AGENT_MODEL: 'protected-b-override',
        AZGPT51_DEPLOY_NAME: 'gpt-5.1-primary',
        AZGPT51_DEPLY_NAME: 'gpt-5.1-legacy',
      }),
    ).toBe('protected-b-override');
  });

  it.each([
    [{ AZGPT51_DEPLOY_NAME: 'gpt-5.1-primary' }, 'gpt-5.1-primary'],
    [{ AZGPT51_DEPLY_NAME: 'gpt-5.1-legacy' }, 'gpt-5.1-legacy'],
    [{}, 'gpt-5.1'],
  ])('resolves the Protected B model independently from the Nova default', (env, expected) => {
    expect(resolveProtectedBAgentModel(env)).toBe(expected);
  });

  it('builds the Protected B seed with source analysis, code execution, and skills', () => {
    expect(
      buildProtectedBAgentDefaults({
        model: 'gpt-5.1',
        fileSearchTool: 'file_search',
        executeCodeTool: 'execute_code',
      }),
    ).toEqual({
      model: 'gpt-5.1',
      tools: ['file_search', 'execute_code'],
      skills_enabled: true,
      skills: [],
    });
  });
});
