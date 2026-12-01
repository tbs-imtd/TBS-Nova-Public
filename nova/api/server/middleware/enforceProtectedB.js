const { EModelEndpoint, isEphemeralAgentId } = require('librechat-data-provider');
const { getConvo } = require('~/models/Conversation');
const { getAgent } = require('~/models/Agent');
const {
  getEffectiveModelAssignment,
  getModelAssignmentParameters,
} = require('~/server/services/ModelPolicyService');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedClassificationModel,
  isAllowedProtectedBModel,
  isProtectedBClassification,
  resolveConversationClassificationState,
  sanitizeProtectedBRequestBody,
  sanitizeUnclassifiedRequestBody,
  validateClassificationAgent,
} = require('~/server/services/ProtectedBService');
const { trackChatRejected } = require('~/server/services/AuditService');

const RESOLVED_CLASSIFICATION_SYMBOL = Symbol.for('tbs-nova.resolved-classification-context');

const sendProtectedBError = async (req, res, status, error, details = {}) => {
  await trackChatRejected(req, {
    reason: 'protected_b_enforcement',
    errorCode: error,
    httpStatus: status,
  });
  return res.status(status).json({ error, ...details });
};

const getValidationErrorDetails = (validation) => {
  if (!validation.code) {
    return {};
  }
  return {
    code: validation.code,
    classification: validation.classification,
    disallowedTools: validation.disallowedTools,
  };
};

const getRequestModelTarget = (body) => {
  const endpointOption = body?.endpointOption;
  if (endpointOption?.endpoint && endpointOption.endpoint !== EModelEndpoint.agents) {
    return {
      provider: endpointOption.endpoint,
      model: endpointOption.model_parameters?.model,
    };
  }

  if (body?.endpoint && body.endpoint !== EModelEndpoint.agents) {
    return {
      provider: body.endpoint,
      model: body.model ?? body.model_parameters?.model,
    };
  }

  return null;
};

const normalizeResolvedAgentClassification = ({
  agent,
  isProtectedB,
  isProtectedBDefaultAgent,
}) => {
  if (isProtectedBDefaultAgent) {
    return { ...agent, dataClassification: 'protected_b' };
  }

  if (!isProtectedB && agent.dataClassification == null) {
    return { ...agent, dataClassification: 'unclassified' };
  }

  return agent;
};

const synchronizeResolvedAgentId = (req, _res, next) => {
  const endpointOption = req.body?.endpointOption;
  req.body.agent_id =
    endpointOption?.endpoint === EModelEndpoint.agents ? endpointOption.agent_id : undefined;
  next();
};

async function enforceProtectedBChatRequest(req, res, next) {
  try {
    const conversationId = req.body?.conversationId;
    const conversation =
      conversationId && conversationId !== 'new'
        ? await getConvo(req.user.id, conversationId)
        : null;

    const requestedAgentId =
      req.body?.endpoint === EModelEndpoint.agents ? req.body?.agent_id : null;
    const conversationAgentId =
      conversation?.endpoint === EModelEndpoint.agents ? conversation.agent_id : null;
    const effectiveAgentId = requestedAgentId ?? conversationAgentId;
    const agent =
      effectiveAgentId && !isEphemeralAgentId(effectiveAgentId)
        ? await getAgent({ id: effectiveAgentId })
        : null;
    const policiesConfig = await getClassificationPoliciesConfig();
    const protectedBConfig = getClassificationPolicy(policiesConfig, 'protected_b');
    const unclassifiedConfig = getClassificationPolicy(policiesConfig, 'unclassified');
    const isProtectedBDefaultAgent = effectiveAgentId === protectedBConfig.defaultAgentId;
    req.classificationPoliciesConfig = policiesConfig;

    let classificationState = resolveConversationClassificationState({
      body: req.body,
      conversation,
    });

    if (
      !isProtectedBClassification(classificationState.dataClassification) &&
      !req.body?.spec &&
      (isProtectedBClassification(agent?.dataClassification) || isProtectedBDefaultAgent)
    ) {
      classificationState = {
        ...classificationState,
        dataClassification: 'protected_b',
      };
    }

    req.body.classificationMode = classificationState.classificationMode;
    req.body.dataClassification = classificationState.dataClassification;
    Object.defineProperty(req.body, RESOLVED_CLASSIFICATION_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: false,
      writable: false,
    });

    if (!isProtectedBClassification(classificationState.dataClassification)) {
      if (!unclassifiedConfig.enabled) {
        return sendProtectedBError(req, res, 403, 'Unclassified is currently disabled');
      }

      sanitizeUnclassifiedRequestBody(policiesConfig, req.body);
      return next();
    }

    if (!protectedBConfig.enabled) {
      return sendProtectedBError(req, res, 403, 'Protected B is currently disabled');
    }

    sanitizeProtectedBRequestBody(policiesConfig, req.body);

    return next();
  } catch (error) {
    await trackChatRejected(req, {
      reason: 'protected_b_enforcement',
      errorCode: error instanceof Error ? error.message : 'protected_b_enforcement_failed',
      httpStatus: 500,
    });
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to enforce Protected B policy',
    });
  }
}

async function enforceResolvedClassificationModel(req, res, next) {
  try {
    const endpointOption = req.body?.endpointOption;
    const effectiveAgentId =
      endpointOption?.endpoint === EModelEndpoint.agents ? endpointOption.agent_id : null;
    const policiesConfig =
      req.classificationPoliciesConfig ?? (await getClassificationPoliciesConfig());
    const builtAgent = await endpointOption?.agent;
    let resolvedAgent =
      effectiveAgentId && !isEphemeralAgentId(effectiveAgentId)
        ? (builtAgent ?? (await getAgent({ id: effectiveAgentId })))
        : null;
    const protectedBPolicy = getClassificationPolicy(policiesConfig, 'protected_b');
    const isProtectedBDefaultAgent = effectiveAgentId === protectedBPolicy.defaultAgentId;
    const isProtectedB =
      isProtectedBClassification(req.body?.dataClassification) ||
      isProtectedBDefaultAgent ||
      isProtectedBClassification(resolvedAgent?.dataClassification);
    const classification = isProtectedB ? 'protected_b' : 'unclassified';
    let policy = getClassificationPolicy(policiesConfig, classification);
    if (isProtectedBDefaultAgent && resolvedAgent && req.config?.config?.modelPolicy) {
      const assignment = await getEffectiveModelAssignment({
        req,
        assignmentKey: 'protected_b_default_agent',
      });
      const modelParameters = getModelAssignmentParameters(assignment);
      resolvedAgent = {
        ...resolvedAgent,
        provider: assignment.model.endpoint,
        endpoint: assignment.model.endpoint,
        model: assignment.model.model,
        reasoning_effort: modelParameters.reasoning_effort,
        allow_reasoning_effort_override: assignment.assignment.preset.allowUserReasoningOverride,
        model_parameters: {
          ...resolvedAgent.model_parameters,
          ...modelParameters,
        },
      };
      endpointOption.agent = Promise.resolve(resolvedAgent);
      req.modelPolicyBillingModel = assignment.model.model;
      endpointOption.model_parameters = {
        ...endpointOption.model_parameters,
        ...modelParameters,
      };
      const allowedModels = policy.allowedModels?.[assignment.model.endpoint] ?? [];
      policy = {
        ...policy,
        allowedModels: {
          ...policy.allowedModels,
          [assignment.model.endpoint]: [...new Set([...allowedModels, assignment.model.model])],
        },
      };
    }
    if (isProtectedB) {
      req.body.classificationMode = 'protected_b';
      req.body.dataClassification = 'protected_b';
    }
    const sanitizeResolvedModel = isProtectedB
      ? sanitizeProtectedBRequestBody
      : sanitizeUnclassifiedRequestBody;
    sanitizeResolvedModel(policy, {
      model_parameters: endpointOption?.model_parameters,
    });

    if (effectiveAgentId && !isEphemeralAgentId(effectiveAgentId)) {
      if (!resolvedAgent) {
        return sendProtectedBError(req, res, 404, `${classification} agent not found`);
      }

      const validatedAgent = normalizeResolvedAgentClassification({
        agent: resolvedAgent,
        isProtectedB,
        isProtectedBDefaultAgent,
      });
      const validation = validateClassificationAgent(policy, classification, validatedAgent);
      if (!validation.ok) {
        return sendProtectedBError(
          req,
          res,
          validation.status,
          validation.message,
          getValidationErrorDetails(validation),
        );
      }

      return next();
    }

    const modelTarget = getRequestModelTarget(req.body);
    const isAllowed = isProtectedB
      ? isAllowedProtectedBModel(policy, modelTarget?.provider, modelTarget?.model)
      : isAllowedClassificationModel(
          policy,
          modelTarget?.provider,
          modelTarget?.model,
          'unclassified',
        );

    if (!isAllowed) {
      return sendProtectedBError(
        req,
        res,
        403,
        `This model is not permitted for ${isProtectedB ? 'Protected B' : 'Unclassified'}`,
      );
    }

    if (!builtAgent) {
      return next();
    }

    const validation = validateClassificationAgent(policy, classification, builtAgent);
    if (!validation.ok) {
      return sendProtectedBError(
        req,
        res,
        validation.status,
        validation.message,
        getValidationErrorDetails(validation),
      );
    }

    return next();
  } catch (error) {
    await trackChatRejected(req, {
      reason: 'protected_b_enforcement',
      errorCode: error instanceof Error ? error.message : 'classification_model_enforcement_failed',
      httpStatus: 500,
    });
    return res.status(500).json({
      error:
        error instanceof Error ? error.message : 'Failed to enforce classification model policy',
    });
  }
}

module.exports = enforceProtectedBChatRequest;
module.exports.enforceResolvedClassificationModel = enforceResolvedClassificationModel;
module.exports.synchronizeResolvedAgentId = synchronizeResolvedAgentId;
