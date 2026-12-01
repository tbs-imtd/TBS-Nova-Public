const { getConvo } = require('~/models/Conversation');
const { getAgent } = require('~/models/Agent');
const {
  getProtectedBConfig,
  isProtectedBClassification,
  resolveConversationClassificationState,
} = require('~/server/services/ProtectedBService');
const { trackChatRejected } = require('~/server/services/AuditService');

const resolveConversation = async (req, conversationId) => {
  if (typeof conversationId !== 'string' || conversationId === '' || conversationId === 'new') {
    return null;
  }

  return getConvo(req.user.id, conversationId);
};

const resolveAgent = async (agentId) => {
  if (typeof agentId !== 'string' || agentId === '') {
    return null;
  }

  return getAgent({ id: agentId });
};

const rejectUnsupportedProtectedB = ({
  getConversationId,
  getAgentId,
  error = 'Protected B is not supported for this route',
}) => {
  return async (req, res, next) => {
    try {
      const protectedBConfig = await getProtectedBConfig();
      const conversation = await resolveConversation(req, getConversationId?.(req));
      const agent = await resolveAgent(getAgentId?.(req));
      const classificationState = resolveConversationClassificationState({
        body: req.body,
        conversation,
        agent,
        protectedBConfig,
        allowRequestedProtectedB: true,
      });

      if (!isProtectedBClassification(classificationState.dataClassification)) {
        return next();
      }

      await trackChatRejected(req, {
        reason: 'unsupported_protected_b_route',
        errorCode: error,
        httpStatus: 403,
      });
      return res.status(403).json({ error });
    } catch (routeError) {
      await trackChatRejected(req, {
        reason: 'unsupported_protected_b_route',
        errorCode:
          routeError instanceof Error ? routeError.message : 'protected_b_restrictions_failed',
        httpStatus: 500,
      });
      return res.status(500).json({
        error:
          routeError instanceof Error
            ? routeError.message
            : 'Failed to enforce Protected B restrictions',
      });
    }
  };
};

module.exports = rejectUnsupportedProtectedB;
