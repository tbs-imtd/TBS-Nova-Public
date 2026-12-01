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
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedClassificationModel,
  isAllowedClassificationToolSet,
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
    expect(validateProtectedBAgent(policy, agentWith(['web_search'])).ok).toBe(false);
  });

  it('still gates configured tools the admin has not allowed', () => {
    expect(validateProtectedBAgent(policy, agentWith(['some_mcp_tool'])).ok).toBe(false);
  });
});
