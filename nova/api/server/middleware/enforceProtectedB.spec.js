const mockGetConvo = jest.fn();
const mockGetAgent = jest.fn();
const mockIsAllowedClassificationModel = jest.fn();
const mockSanitizeProtectedBRequestBody = jest.fn();
const mockSanitizeUnclassifiedRequestBody = jest.fn();
const mockTrackChatRejected = jest.fn();
const mockValidateClassificationAgent = jest.fn();
const mockGetEffectiveModelAssignment = jest.fn();
const mockGetModelAssignmentParameters = jest.fn();

jest.mock('~/models/Conversation', () => ({
  getConvo: (...args) => mockGetConvo(...args),
}));

jest.mock('~/models/Agent', () => ({
  getAgent: (...args) => mockGetAgent(...args),
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: jest.fn(async () => ({
    policies: {
      unclassified: { enabled: true, allowedModels: {} },
      protected_b: { enabled: true, allowedModels: {}, defaultAgentId: 'agent_protected' },
    },
  })),
  getClassificationPolicy: (config, classification) => config.policies[classification],
  isAllowedClassificationModel: (...args) => mockIsAllowedClassificationModel(...args),
  isAllowedProtectedBModel: jest.fn(() => true),
  isProtectedBClassification: (value) => value === 'protected_b',
  resolveConversationClassificationState: ({ body, conversation }) => ({
    classificationMode:
      conversation?.classificationMode ?? body.classificationMode ?? 'unclassified',
    dataClassification:
      conversation?.dataClassification ?? body.dataClassification ?? 'unclassified',
  }),
  sanitizeProtectedBRequestBody: (...args) => mockSanitizeProtectedBRequestBody(...args),
  sanitizeUnclassifiedRequestBody: (...args) => mockSanitizeUnclassifiedRequestBody(...args),
  validateClassificationAgent: (...args) => mockValidateClassificationAgent(...args),
  validateProtectedBAgent: jest.fn(() => ({ ok: true })),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackChatRejected: (...args) => mockTrackChatRejected(...args),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelAssignment: (...args) => mockGetEffectiveModelAssignment(...args),
  getModelAssignmentParameters: (...args) => mockGetModelAssignmentParameters(...args),
}));

const enforceProtectedBChatRequest = require('./enforceProtectedB');
const { enforceResolvedClassificationModel, synchronizeResolvedAgentId } =
  enforceProtectedBChatRequest;

const createResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
});

const createRequest = (body) => ({
  body: {
    classificationMode: 'unclassified',
    dataClassification: 'unclassified',
    ...body,
  },
  user: { id: 'user-1' },
});

describe('enforceProtectedBChatRequest Unclassified model policy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetConvo.mockResolvedValue(null);
    mockGetAgent.mockResolvedValue(null);
    mockIsAllowedClassificationModel.mockReturnValue(true);
    mockValidateClassificationAgent.mockReturnValue({ ok: true });
  });

  it('validates the backing model of a stored Unclassified agent', async () => {
    const agent = {
      id: 'agent_unclassified',
      provider: 'azureOpenAI',
      model: 'gpt-5.6-sol',
      dataClassification: 'unclassified',
    };
    const req = createRequest({
      endpointOption: {
        endpoint: 'agents',
        agent_id: agent.id,
        agent: Promise.resolve(agent),
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockValidateClassificationAgent).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'unclassified',
      agent,
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('rejects a stored Unclassified agent whose model is no longer permitted', async () => {
    const agent = {
      id: 'agent_unclassified',
      provider: 'azureOpenAI',
      model: 'retired-model',
      dataClassification: 'unclassified',
    };
    mockValidateClassificationAgent.mockReturnValue({
      ok: false,
      status: 403,
      message: 'This model is not permitted for Unclassified',
    });
    const req = createRequest({
      endpointOption: {
        endpoint: 'agents',
        agent_id: agent.id,
        agent: Promise.resolve(agent),
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'This model is not permitted for Unclassified',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a disallowed direct Unclassified model', async () => {
    mockIsAllowedClassificationModel.mockReturnValue(false);
    const req = createRequest({
      endpointOption: {
        endpoint: 'azureOpenAI',
        model_parameters: { model: 'retired-model' },
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockIsAllowedClassificationModel).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'azureOpenAI',
      'retired-model',
      'unclassified',
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('validates direct models independently from ephemeral tool settings', async () => {
    const req = createRequest({
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-sol',
      agent_id: 'agent_stale',
      endpointOption: {
        endpoint: 'azureOpenAI',
        model_parameters: { model: 'gpt-5.6-sol' },
      },
      ephemeralAgent: {
        execute_code: true,
        web_search: false,
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockIsAllowedClassificationModel).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'azureOpenAI',
      'gpt-5.6-sol',
      'unclassified',
    );
    expect(mockValidateClassificationAgent).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('rejects tools restored by a resolved ephemeral agent', async () => {
    const ephemeralAgent = {
      id: 'ephemeral_agent',
      provider: 'azureOpenAI',
      model: 'gpt-5.6-sol',
      tools: ['web_search'],
      dataClassification: 'protected_b',
    };
    mockValidateClassificationAgent.mockReturnValue({
      ok: false,
      status: 403,
      message: 'This tool set is not permitted for Protected B',
      code: 'classification_tool_not_permitted',
      classification: 'protected_b',
      disallowedTools: ['web_search'],
    });
    const req = createRequest({
      classificationMode: 'protected_b',
      dataClassification: 'protected_b',
      endpointOption: {
        endpoint: 'azureOpenAI',
        model_parameters: { model: 'gpt-5.6-sol' },
        agent: Promise.resolve(ephemeralAgent),
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockValidateClassificationAgent).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'protected_b',
      ephemeralAgent,
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'This tool set is not permitted for Protected B',
      code: 'classification_tool_not_permitted',
      classification: 'protected_b',
      disallowedTools: ['web_search'],
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('does not resolve a stale agent id on a direct-model request', async () => {
    const req = createRequest({
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-sol',
      agent_id: 'agent_stale',
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceProtectedBChatRequest(req, res, next);

    expect(mockGetAgent).not.toHaveBeenCalled();
    expect(mockSanitizeUnclassifiedRequestBody).toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('uses persisted conversation classification instead of a client downgrade', async () => {
    mockGetConvo.mockResolvedValue({
      conversationId: 'conversation-protected',
      classificationMode: 'protected_b',
      dataClassification: 'protected_b',
    });
    const req = createRequest({
      conversationId: 'conversation-protected',
      classificationMode: 'unclassified',
      dataClassification: 'unclassified',
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceProtectedBChatRequest(req, res, next);

    expect(req.body).toMatchObject({
      classificationMode: 'protected_b',
      dataClassification: 'protected_b',
    });
    expect(req.body[Symbol.for('tbs-nova.resolved-classification-context')]).toBe(true);
    expect(mockSanitizeProtectedBRequestBody).toHaveBeenCalledTimes(1);
    expect(mockSanitizeUnclassifiedRequestBody).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('synchronizes resource authorization to the resolved endpoint target', () => {
    const directRequest = createRequest({
      agent_id: 'agent_stale',
      endpointOption: {
        endpoint: 'azureOpenAI',
        model_parameters: { model: 'gpt-5.6-sol' },
      },
    });
    const resolvedAgentRequest = createRequest({
      agent_id: 'agent_client_value',
      endpointOption: {
        endpoint: 'agents',
        agent_id: 'agent_resolved',
      },
    });
    const next = jest.fn();

    synchronizeResolvedAgentId(directRequest, createResponse(), next);
    synchronizeResolvedAgentId(resolvedAgentRequest, createResponse(), next);

    expect(directRequest.body.agent_id).toBeUndefined();
    expect(resolvedAgentRequest.body.agent_id).toBe('agent_resolved');
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('defers model-spec agent authorization until the resolved phase', async () => {
    mockGetAgent.mockResolvedValue({
      id: 'agent_raw',
      provider: 'azureOpenAI',
      model: 'gpt-retired',
      dataClassification: 'protected_b',
    });
    const req = createRequest({
      endpoint: 'agents',
      agent_id: 'agent_raw',
      spec: 'approved-agent-spec',
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceProtectedBChatRequest(req, res, next);

    expect(req.body.dataClassification).toBe('unclassified');
    expect(mockValidateClassificationAgent).not.toHaveBeenCalled();
    expect(mockIsAllowedClassificationModel).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('validates the model resolved into the endpoint option', async () => {
    mockIsAllowedClassificationModel.mockReturnValue(false);
    const req = createRequest({
      endpoint: 'azureOpenAI',
      model: 'gpt-approved',
      spec: 'restricted-spec',
      endpointOption: {
        endpoint: 'azureOpenAI',
        model_parameters: {
          model: 'gpt-restricted',
        },
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockIsAllowedClassificationModel).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'azureOpenAI',
      'gpt-restricted',
      'unclassified',
    );
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('validates a stored agent resolved by an enforced model spec', async () => {
    const resolvedAgent = {
      id: 'agent_resolved',
      provider: 'azureOpenAI',
      model: 'gpt-5.6-sol',
      dataClassification: 'unclassified',
    };
    const req = createRequest({
      endpoint: 'agents',
      agent_id: 'agent_client_value',
      spec: 'resolved-agent-spec',
      endpointOption: {
        endpoint: 'agents',
        agent_id: resolvedAgent.id,
        agent: Promise.resolve(resolvedAgent),
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockValidateClassificationAgent).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      'unclassified',
      resolvedAgent,
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('reclassifies a resolved Protected B default before validating its policy', async () => {
    const resolvedAgent = {
      id: 'agent_protected',
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      dataClassification: 'unclassified',
    };
    const req = createRequest({
      endpoint: 'agents',
      agent_id: 'agent_client_value',
      spec: 'protected-default-spec',
      endpointOption: {
        endpoint: 'agents',
        agent_id: resolvedAgent.id,
        agent: Promise.resolve(resolvedAgent),
      },
    });
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(req.body.classificationMode).toBe('protected_b');
    expect(req.body.dataClassification).toBe('protected_b');
    expect(mockValidateClassificationAgent).toHaveBeenCalledWith(
      expect.objectContaining({ defaultAgentId: 'agent_protected' }),
      'protected_b',
      expect.objectContaining({
        id: resolvedAgent.id,
        dataClassification: 'protected_b',
      }),
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('overrides the Protected B default agent with its effective model assignment', async () => {
    const resolvedAgent = {
      id: 'agent_protected',
      provider: 'azureOpenAI',
      model: 'legacy-model',
      model_parameters: { temperature: 0.2 },
      dataClassification: 'protected_b',
    };
    mockGetEffectiveModelAssignment.mockResolvedValue({
      assignment: {
        preset: {
          reasoningEffort: 'high',
          verbosity: 'auto',
          allowUserReasoningOverride: false,
          onUnavailable: 'fail_closed',
        },
      },
      model: { endpoint: 'azureOpenAI', model: 'gpt-5.1' },
    });
    mockGetModelAssignmentParameters.mockReturnValue({
      model: 'gpt-5.1',
      reasoning_effort: 'high',
    });
    const req = createRequest({
      endpoint: 'agents',
      agent_id: 'agent_protected',
      endpointOption: {
        endpoint: 'agents',
        agent_id: resolvedAgent.id,
        agent: Promise.resolve(resolvedAgent),
        model_parameters: { temperature: 0.2 },
      },
    });
    req.config = { config: { modelPolicy: {} } };
    const res = createResponse();
    const next = jest.fn();

    await enforceResolvedClassificationModel(req, res, next);

    expect(mockGetEffectiveModelAssignment).toHaveBeenCalledWith({
      req,
      assignmentKey: 'protected_b_default_agent',
    });
    expect(mockValidateClassificationAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        allowedModels: { azureOpenAI: ['gpt-5.1'] },
      }),
      'protected_b',
      expect.objectContaining({
        provider: 'azureOpenAI',
        model: 'gpt-5.1',
        reasoning_effort: 'high',
        allow_reasoning_effort_override: false,
        model_parameters: {
          temperature: 0.2,
          model: 'gpt-5.1',
          reasoning_effort: 'high',
        },
      }),
    );
    await expect(req.body.endpointOption.agent).resolves.toMatchObject({ model: 'gpt-5.1' });
    expect(req.modelPolicyBillingModel).toBe('gpt-5.1');
    expect(req.body.endpointOption.model_parameters).toEqual({
      temperature: 0.2,
      model: 'gpt-5.1',
      reasoning_effort: 'high',
    });
    expect(next).toHaveBeenCalledTimes(1);
  });
});
