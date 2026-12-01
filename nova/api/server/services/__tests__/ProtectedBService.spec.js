jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
    clear: jest.fn(),
  })),
}));

jest.mock('~/models/ProtectedBConfig', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

jest.mock('~/server/controllers/ModelController', () => ({
  getModelsConfig: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));

const {
  buildChatWorkClassificationPolicies,
  formatProtectedBConfig,
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedClassificationModel,
  isAllowedClassificationToolSet,
  sanitizeProtectedBRequestBody,
  sanitizeUnclassifiedRequestBody,
  validateProtectedBAgent,
} = require('../ProtectedBService');
const { Tools } = require('librechat-data-provider');
const ProtectedBConfig = require('~/models/ProtectedBConfig');

describe('ProtectedBService classification defaults', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('always keeps unclassified enabled after normalization', () => {
    expect(
      getClassificationPolicy(
        {
          policies: {
            unclassified: {
              enabled: false,
              allowedModels: {},
              allowedTools: [],
              allowActions: false,
              defaultAgentId: null,
            },
          },
        },
        'unclassified',
      ),
    ).toMatchObject({
      enabled: true,
    });
  });

  it('normalizes web search as Unclassified-only', () => {
    expect(
      getClassificationPolicy(
        {
          policies: {
            protected_b: {
              enabled: true,
              allowedModels: {},
              allowedTools: [Tools.web_search, Tools.file_search],
              allowActions: false,
              defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
            },
          },
        },
        'protected_b',
      ).allowedTools,
    ).toEqual([Tools.file_search]);

    expect(
      getClassificationPolicy(
        {
          policies: {
            unclassified: {
              enabled: true,
              allowedModels: {},
              allowedTools: [Tools.web_search],
              allowActions: false,
              defaultAgentId: null,
            },
          },
        },
        'unclassified',
      ).allowedTools,
    ).toEqual([Tools.web_search]);
  });

  it('adds Chat and Work capabilities without enabling Protected B web search', () => {
    const policies = buildChatWorkClassificationPolicies({
      protected_b: {
        enabled: true,
        allowedModels: { azureOpenAI: ['gpt-5'] },
        allowedTools: ['calculator', Tools.web_search],
        allowActions: true,
        defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
      },
      unclassified: {
        enabled: true,
        allowedModels: {},
        allowedTools: ['calculator'],
        allowActions: true,
        defaultAgentId: null,
      },
    });

    expect(policies.protected_b.allowedTools).toEqual(
      expect.arrayContaining([
        'calculator',
        Tools.file_search,
        Tools.execute_code,
        'artifacts',
        'skills',
        'sys__all__sys_mcp_classified-m365',
      ]),
    );
    expect(policies.protected_b.allowedTools).not.toContain(Tools.web_search);
    expect(policies.unclassified.allowedTools).toEqual(
      expect.arrayContaining([
        'calculator',
        Tools.file_search,
        Tools.execute_code,
        Tools.web_search,
        'artifacts',
        'skills',
      ]),
    );
  });

  it('allows classified M365 only when the classification policy explicitly permits it', () => {
    const body = {
      ephemeralAgent: {
        dataClassification: 'protected_b',
        mcp: ['classified-m365', 'generic-graph', 'sys__all__sys'],
        tools: ['classified-mail-open_mcp_classified-m365', 'execute-tool_mcp_generic-graph'],
      },
      tools: ['classified-mail-open_mcp_classified-m365', 'execute-tool_mcp_generic-graph'],
    };

    sanitizeProtectedBRequestBody(
      {
        enabled: true,
        allowedModels: {},
        allowedTools: ['sys__all__sys_mcp_classified-m365'],
        allowActions: false,
        defaultAgentId: null,
      },
      body,
    );

    expect(body.ephemeralAgent.mcp).toEqual(['classified-m365']);
    expect(body.ephemeralAgent.dataClassification).toBeUndefined();
    expect(body.ephemeralAgent.tools).toEqual(['classified-mail-open_mcp_classified-m365']);
    expect(body.tools).toEqual(['classified-mail-open_mcp_classified-m365']);

    const untrustedBody = {
      ephemeralAgent: { mcp: ['classified-m365'] },
      tools: ['classified-mail-open_mcp_classified-m365'],
    };
    sanitizeProtectedBRequestBody(
      {
        enabled: true,
        allowedModels: {},
        allowedTools: [],
        allowActions: false,
        defaultAgentId: null,
      },
      untrustedBody,
    );
    expect(untrustedBody.ephemeralAgent.mcp).toEqual([]);
    expect(untrustedBody.tools).toEqual([]);
  });

  it('allows the dedicated Teams MCP server only in Protected B conversations', () => {
    const protectedBPolicy = {
      enabled: true,
      allowedModels: {},
      allowedTools: ['sys__all__sys_mcp_protected-b-teams'],
      allowActions: false,
      defaultAgentId: null,
    };
    const unclassifiedBody = {
      ephemeralAgent: { mcp: ['m365', 'protected-b-teams'] },
    };
    const protectedBBody = {
      ephemeralAgent: { mcp: ['m365', 'protected-b-teams'] },
    };

    sanitizeUnclassifiedRequestBody({ ...protectedBPolicy, allowedTools: [] }, unclassifiedBody);
    sanitizeProtectedBRequestBody(protectedBPolicy, protectedBBody);

    expect(unclassifiedBody.ephemeralAgent.mcp).toEqual([]);
    expect(protectedBBody.ephemeralAgent.mcp).toEqual(['protected-b-teams']);
    expect(
      isAllowedClassificationToolSet(protectedBPolicy, [
        'list-joined-teams_mcp_protected-b-teams',
        'list-team-channels_mcp_protected-b-teams',
      ]),
    ).toBe(true);
    expect(
      isAllowedClassificationToolSet(protectedBPolicy, [
        'list-joined-teams_mcp_protected-b-teams-evil',
      ]),
    ).toBe(false);
    expect(
      isAllowedClassificationToolSet({ ...protectedBPolicy, allowedTools: [] }, [
        'list-joined-teams_mcp_protected-b-teams',
      ]),
    ).toBe(false);
  });

  it('allows all unclassified models when an endpoint has no explicit override', () => {
    expect(
      isAllowedClassificationModel(
        {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
        'openAI',
        'gpt-5',
        'unclassified',
      ),
    ).toBe(true);
  });

  it('respects explicit unclassified endpoint restrictions', () => {
    expect(
      isAllowedClassificationModel(
        {
          enabled: true,
          allowedModels: {
            openAI: [],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
        'openAI',
        'gpt-5',
        'unclassified',
      ),
    ).toBe(false);
  });

  it('still requires explicit Protected B model allow-lists', () => {
    expect(
      isAllowedClassificationModel(
        {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        'openAI',
        'gpt-5',
        'protected_b',
      ),
    ).toBe(false);
  });

  it('always reads the latest classification policies from the database', async () => {
    const firstDoc = {
      singletonKey: 'default',
      policies: {
        protected_b: {
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
      },
    };
    const secondDoc = {
      singletonKey: 'default',
      policies: {
        protected_b: {
          enabled: true,
          allowedModels: {
            azureOpenAI: ['gpt-5'],
          },
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
      },
    };

    ProtectedBConfig.findOne
      .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue(firstDoc) })
      .mockReturnValueOnce({ lean: jest.fn().mockResolvedValue(secondDoc) });

    const firstConfig = await getClassificationPoliciesConfig();
    const secondConfig = await getClassificationPoliciesConfig();

    expect(firstConfig.policies.protected_b.enabled).toBe(false);
    expect(secondConfig.policies.protected_b.enabled).toBe(true);
    expect(ProtectedBConfig.findOne).toHaveBeenCalledTimes(2);
  });

  it('validates a Protected B agent when passed a direct policy object', () => {
    expect(
      validateProtectedBAgent(
        {
          enabled: true,
          allowedModels: {
            azureOpenAI: ['gpt-5'],
          },
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        {
          dataClassification: 'protected_b',
          provider: 'azureOpenAI',
          model: 'gpt-5',
          tools: [],
        },
      ),
    ).toEqual({ ok: true });
  });
});

describe('ProtectedBService Cabinet Confidence caveat flag', () => {
  it.each([
    ['on', true, true],
    ['off', false, false],
    ['missing', undefined, false],
    ['not a boolean', 'true', false],
  ])('formats a stored flag that is %s', (_label, storedValue, expected) => {
    expect(
      formatProtectedBConfig({
        singletonKey: 'default',
        cabinetConfidenceCaveatEnabled: storedValue,
      }).cabinetConfidenceCaveatEnabled,
    ).toBe(expected);
  });

  it('keeps the flag out of the classification policies', () => {
    const config = formatProtectedBConfig({ cabinetConfidenceCaveatEnabled: true });

    expect(config.policies.protected_b).not.toHaveProperty('cabinetConfidenceCaveatEnabled');
    expect(getClassificationPolicy(config, 'protected_b')).not.toHaveProperty(
      'cabinetConfidenceCaveatEnabled',
    );
  });
});

describe('ProtectedBService file-attachment resource markers', () => {
  const policy = {
    enabled: true,
    allowedModels: { azureOpenAI: ['gpt-5'] },
    allowedTools: ['file_search'],
    allowActions: false,
    defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
  };
  const agentWith = (tools) => ({
    dataClassification: 'protected_b',
    provider: 'azureOpenAI',
    model: 'gpt-5',
    tools,
  });

  it('permits context/ocr markers since admins cannot grant or revoke them', () => {
    expect(isAllowedClassificationToolSet(policy, ['context', 'ocr'])).toBe(true);
    expect(validateProtectedBAgent(policy, agentWith(['context', 'ocr']))).toEqual({ ok: true });
  });

  it('permits an allowed tool alongside context/ocr markers', () => {
    expect(validateProtectedBAgent(policy, agentWith(['file_search', 'context']))).toEqual({
      ok: true,
    });
  });

  it('still blocks web_search for Protected B', () => {
    expect(validateProtectedBAgent(policy, agentWith(['web_search']))).toMatchObject({
      ok: false,
      code: 'classification_tool_not_permitted',
      classification: 'protected_b',
      disallowedTools: ['web_search'],
    });
  });

  it('still gates configured tools the admin has not allowed', () => {
    expect(validateProtectedBAgent(policy, agentWith(['some_mcp_tool'])).ok).toBe(false);
  });
});
