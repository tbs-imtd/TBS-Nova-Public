const { isEphemeralAgentId } = require('librechat-data-provider');
const { getConvo } = require('~/models/Conversation');
const { getAgent } = require('~/models/Agent');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedProtectedBModel,
  isProtectedBClassification,
  resolveConversationClassificationState,
  sanitizeProtectedBRequestBody,
  sanitizeUnclassifiedRequestBody,
  validateProtectedBAgent,
} = require('~/server/services/ProtectedBService');
const { trackChatRejected } = require('~/server/services/AuditService');

const sendProtectedBError = (req, res, status, error) => {
  trackChatRejected(req, {
    reason: 'protected_b_enforcement',
    errorCode: error,
    httpStatus: status,
  });
  return res.status(status).json({ error });
};

async function enforceProtectedBChatRequest(req, res, next) {
  try {
    const conversationId = req.body?.conversationId;
    const conversation =
      conversationId && conversationId !== 'new'
        ? await getConvo(req.user.id, conversationId)
        : null;

    const requestedAgentId = req.body?.agent_id;
    const effectiveAgentId = requestedAgentId ?? conversation?.agent_id;
    const agent =
      effectiveAgentId && !isEphemeralAgentId(effectiveAgentId)
        ? await getAgent({ id: effectiveAgentId })
        : null;
    const policiesConfig = await getClassificationPoliciesConfig();
    const protectedBConfig = getClassificationPolicy(policiesConfig, 'protected_b');
    const unclassifiedConfig = getClassificationPolicy(policiesConfig, 'unclassified');
    const isProtectedBDefaultAgent = effectiveAgentId === protectedBConfig.defaultAgentId;

    let classificationState = resolveConversationClassificationState({
      body: req.body,
      conversation,
    });

    if (
      !isProtectedBClassification(classificationState.dataClassification) &&
      (isProtectedBClassification(agent?.dataClassification) || isProtectedBDefaultAgent)
    ) {
      classificationState = {
        ...classificationState,
        dataClassification: 'protected_b',
      };
    }

    req.body.classificationMode = classificationState.classificationMode;
    req.body.dataClassification = classificationState.dataClassification;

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

    const agentId = effectiveAgentId;
    if (agentId && !isEphemeralAgentId(agentId)) {
      if (!agent) {
        return sendProtectedBError(req, res, 404, 'Protected B agent not found');
      }

      const validatedAgent =
        isProtectedBDefaultAgent && !isProtectedBClassification(agent?.dataClassification)
          ? { ...agent, dataClassification: 'protected_b' }
          : agent;

      const validation = validateProtectedBAgent(protectedBConfig, validatedAgent);
      if (!validation.ok) {
        return sendProtectedBError(req, res, validation.status, validation.message);
      }

      return next();
    }

    const endpoint = req.body?.endpoint;
    const model = req.body?.model ?? req.body?.model_parameters?.model;
    if (!isAllowedProtectedBModel(protectedBConfig, endpoint, model)) {
      return sendProtectedBError(req, res, 403, 'This model is not permitted for Protected B');
    }

    return next();
  } catch (error) {
    trackChatRejected(req, {
      reason: 'protected_b_enforcement',
      errorCode: error instanceof Error ? error.message : 'protected_b_enforcement_failed',
      httpStatus: 500,
    });
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to enforce Protected B policy',
    });
  }
}

module.exports = enforceProtectedBChatRequest;
