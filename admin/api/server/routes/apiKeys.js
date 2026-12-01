const express = require('express');
const { generateCheckAccess, createApiKeyHandlers } = require('@librechat/api');
const { PermissionTypes, Permissions } = require('librechat-data-provider');
const {
  getAgentApiKeyById,
  createAgentApiKey,
  deleteAgentApiKey,
  listAgentApiKeys,
  getRoleByName,
} = require('~/models');
const { createResponseAuditMiddleware } = require('~/server/services/AuditService');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();

const handlers = createApiKeyHandlers({
  createAgentApiKey,
  listAgentApiKeys,
  deleteAgentApiKey,
  getAgentApiKeyById,
});

const checkRemoteAgentsUse = generateCheckAccess({
  permissionType: PermissionTypes.REMOTE_AGENTS,
  permissions: [Permissions.USE],
  getRoleByName,
});

router.post(
  '/',
  requireJwtAuth,
  checkRemoteAgentsUse,
  createResponseAuditMiddleware({
    eventName: 'audit.user.api_key_created',
    category: 'user',
    metadataBuilder: (_req, res) => ({
      statusCode: res.statusCode,
    }),
  }),
  handlers.createApiKey,
);

router.get('/', requireJwtAuth, checkRemoteAgentsUse, handlers.listApiKeys);

router.get('/:id', requireJwtAuth, checkRemoteAgentsUse, handlers.getApiKey);

router.delete(
  '/:id',
  requireJwtAuth,
  checkRemoteAgentsUse,
  createResponseAuditMiddleware({
    eventName: 'audit.user.api_key_deleted',
    category: 'user',
    metadataBuilder: (req, res) => ({
      apiKeyId: req.params.id,
      statusCode: res.statusCode,
    }),
  }),
  handlers.deleteApiKey,
);

module.exports = router;
