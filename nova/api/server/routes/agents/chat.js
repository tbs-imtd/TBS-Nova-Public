const express = require('express');
const {
  skipAgentCheck,
  generateCheckAccess,
  startProcessingTiming,
  validateGuardrailSkillRetry,
} = require('@librechat/api');
const { PermissionTypes, Permissions, PermissionBits } = require('librechat-data-provider');
const {
  moderateText,
  sanitizeAgentChatRequestUnicode,
  // validateModel,
  validateConvoAccess,
  buildEndpointOption,
  canAccessAgentFromBody,
} = require('~/server/middleware');
const enforceProtectedBChatRequest = require('~/server/middleware/enforceProtectedB');
const enforceModelImageInput = require('~/server/middleware/enforceModelImageInput');
const guardrails = require('~/server/middleware/guardrails');
const { createAgentBuilderAccessMiddleware } = require('~/server/middleware/agentBuilderAccess');
const {
  applyInteractionModeModelPolicy,
  enforceInteractionModeReasoningPolicy,
} = require('~/server/services/ModelPolicyService');
const { enforceResolvedClassificationModel, synchronizeResolvedAgentId } =
  enforceProtectedBChatRequest;
const { initializeClient } = require('~/server/services/Endpoints/agents');
const AgentController = require('~/server/controllers/agents/request');
const addTitle = require('~/server/services/Endpoints/agents/title');
const { getRoleByName } = require('~/models');

const router = express.Router();

const checkAgentAccess = generateCheckAccess({
  permissionType: PermissionTypes.AGENTS,
  permissions: [Permissions.USE],
  skipCheck: skipAgentCheck,
  getRoleByName,
});
const checkAgentResourceAccess = canAccessAgentFromBody({
  requiredPermission: PermissionBits.VIEW,
});
const checkAgentCreate = generateCheckAccess({
  permissionType: PermissionTypes.AGENTS,
  permissions: [Permissions.USE, Permissions.CREATE],
  getRoleByName,
});
const checkAgentBuilderAccess = createAgentBuilderAccessMiddleware(checkAgentCreate);
const applyModelPolicyDefaults = async (req, _res, next) => {
  try {
    req.config = await applyInteractionModeModelPolicy({ req });
    next();
  } catch (error) {
    next(error);
  }
};
const enforceModelPolicyParameters = async (req, _res, next) => {
  try {
    await enforceInteractionModeReasoningPolicy({ req });
    next();
  } catch (error) {
    next(error);
  }
};

router.use(sanitizeAgentChatRequestUnicode);
// A malformed guardrail skill retry is refused before screening; a valid one moves off the body.
router.use(validateGuardrailSkillRetry);
router.use(moderateText);
router.use(checkAgentAccess);
router.use(checkAgentBuilderAccess);
router.use(validateConvoAccess);
router.use(applyModelPolicyDefaults);
router.use(enforceProtectedBChatRequest);
router.use(buildEndpointOption);
router.use(enforceModelPolicyParameters);
router.use(synchronizeResolvedAgentId);
router.use(checkAgentResourceAccess);
router.use(enforceResolvedClassificationModel);
// Unsupported image input is refused for the resolved model before any screening or provider call.
router.use(enforceModelImageInput);
// Processing time starts after authorization and before the input guardrail.
router.use(startProcessingTiming);
router.use(guardrails);

const controller = async (req, res, next) => {
  await AgentController(req, res, next, initializeClient, addTitle);
};

/**
 * @route POST / (regular endpoint)
 * @desc Chat with an assistant
 * @access Public
 * @param {express.Request} req - The request object, containing the request data.
 * @param {express.Response} res - The response object, used to send back a response.
 * @returns {void}
 */
router.post('/', controller);

/**
 * @route POST /:endpoint (ephemeral agents)
 * @desc Chat with an assistant
 * @access Public
 * @param {express.Request} req - The request object, containing the request data.
 * @param {express.Response} res - The response object, used to send back a response.
 * @returns {void}
 */
router.post('/:endpoint', controller);

module.exports = router;
