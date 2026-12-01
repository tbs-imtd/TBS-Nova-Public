const {
  checkModelImageInput,
  collectImageInputAgents,
  loadAddedAgent,
  applyAgentInteractionModeCapabilities,
  haveCompatibleAgentClassifications,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  ErrorTypes,
  ResourceType,
  PermissionBits,
  isAgentRuntimeActive,
} = require('librechat-data-provider');
const { getEffectiveModelPolicyContext } = require('~/server/services/ModelPolicyService');
const { trackChatRejected } = require('~/server/services/AuditService');
const { getFiles, getMessages, getAgent } = require('~/models');
const { checkPermission } = require('~/server/services/PermissionService');
const { getMCPServerTools } = require('~/server/services/Config');

const CODE = ErrorTypes.MODEL_IMAGE_INPUT_UNSUPPORTED;
const CHECK_FAILED = ErrorTypes.MODEL_CAPABILITY_CHECK_FAILED;

const message = {
  en: 'The selected model can’t read images. Remove the images, or choose a model that supports images, then send again.',
  fr: 'Le modèle sélectionné ne peut pas lire les images. Retirez les images ou choisissez un modèle qui prend en charge les images, puis envoyez de nouveau.',
};
const checkFailedMessage = {
  en: 'Nova could not confirm that the selected model can read images. Please try again or contact support.',
  fr: 'Nova n’a pas pu confirmer que le modèle sélectionné peut lire les images. Réessayez ou contactez le soutien.',
};

/**
 * Mount after authorization and model/classification resolution, before guardrails: a request
 * the resolved model cannot serve is refused without screening it or calling the provider.
 * Supported image requests continue through every existing safety check unchanged.
 */
async function enforceModelImageInput(req, res, next) {
  try {
    if (!req.config?.config?.modelPolicy) {
      return next();
    }
    const agent = await req.body?.endpointOption?.agent;
    if (!agent) {
      // Agent loading failures are refused by the controller with their existing error.
      return next();
    }

    const { catalogue } = await getEffectiveModelPolicyContext({ req });
    const roots = [agent];
    if (req.body.endpointOption.addedConvo) {
      const added = await loadAddedAgent(
        {
          // loadAddedAgent stamps an execution suffix on cached agents; preflight must not
          // mutate the agent that the later run initialization will consume.
          req: {
            ...req,
            resolvedAddedAgent: req.resolvedAddedAgent ? { ...req.resolvedAddedAgent } : undefined,
          },
          conversation: req.body.endpointOption.addedConvo,
          primaryAgent: agent,
        },
        { getAgent, getMCPServerTools },
      );
      if (
        added &&
        isAgentRuntimeActive(added) &&
        haveCompatibleAgentClassifications(agent, added)
      ) {
        roots.push(added);
      }
    }
    const agents = await collectImageInputAgents(roots, async (id) => {
      const loaded = await getAgent({ id });
      if (!loaded) {
        return null;
      }
      const connected = applyAgentInteractionModeCapabilities(loaded, req.body);
      if (
        !isAgentRuntimeActive(connected) ||
        !haveCompatibleAgentClassifications(agent, connected)
      ) {
        return null;
      }
      const allowed = await checkPermission({
        userId: req.user.id,
        role: req.user.role,
        resourceType: ResourceType.AGENT,
        resourceId: connected._id,
        requiredPermission: PermissionBits.VIEW,
      });
      return allowed ? connected : null;
    });
    let unsupported = false;
    for (const candidate of agents) {
      const result = await checkModelImageInput({
        catalogue,
        agent: candidate,
        user: { id: req.user.id, tenantId: req.user.tenantId },
        body: req.body,
        deps: { getFiles, getMessages },
      });
      if (!result.allowed) {
        unsupported = true;
        break;
      }
    }
    if (!unsupported) {
      return next();
    }

    await trackChatRejected(req, { reason: 'validation_denied', errorCode: CODE, httpStatus: 422 });
    return res.status(422).json({ error: CODE, code: CODE, message });
  } catch (error) {
    logger.error('[enforceModelImageInput] Failed to check model image input', error);
    await trackChatRejected(req, {
      reason: 'validation_denied',
      errorCode: CHECK_FAILED,
      httpStatus: 500,
    });
    return res
      .status(500)
      .json({ error: CHECK_FAILED, code: CHECK_FAILED, message: checkFailedMessage });
  }
}

module.exports = enforceModelImageInput;
