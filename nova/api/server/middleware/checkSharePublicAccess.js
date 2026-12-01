const { createSharePolicyMiddleware } = require('@librechat/api');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { getEffectivePermissionDetails } = require('~/server/services/PermissionService');
const { getRoleByName } = require('~/models');

module.exports = createSharePolicyMiddleware({
  getEffectivePermissionDetails,
  getRoleByName,
  hasCapability,
});
