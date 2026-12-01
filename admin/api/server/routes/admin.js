const express = require('express');
const { requireJwtAuth, checkAdmin } = require('~/server/middleware');
const attachAdminRequestAbortSignal = require('~/server/middleware/adminRequestAbort');
const { createNovaProxyAuthMiddleware } = require('~/server/utils/novaProxyAuth');
const AdminController = require('~/server/controllers/AdminController');
const LearningController = require('~/server/controllers/LearningController');
const knowledgeBasesRoutes = require('~/server/routes/admin/knowledgeBases');
const adminAgentsRoutes = require('~/server/routes/admin/agents');
const modelBillingRoutes = require('~/server/routes/admin/modelBilling');
const modelMetadataRoutes = require('~/server/routes/admin/modelMetadata');
const modelPolicyRoutes = require('~/server/routes/admin/modelPolicy');
const azureRetailPricesRoutes = require('~/server/routes/admin/azureRetailPrices');
const finOpsPolicyRoutes = require('~/server/routes/admin/finOpsPolicy');
const protectedBRoutes = require('~/server/routes/admin/protectedB');
const contentSafetyThresholdsRoutes = require('~/server/routes/admin/contentSafetyThresholds');
const jailbreakPolicyRoutes = require('~/server/routes/admin/jailbreakPolicy');
const guardrailsEnablementRoutes = require('~/server/routes/admin/guardrailsEnablement');
const guardrailReviewerModelsRoutes = require('~/server/routes/admin/guardrailReviewerModels');
const notificationCapabilities = require('~/server/routes/admin/notificationCapabilities');
const notificationsRoutes = require('~/server/routes/admin/notifications');
const retentionPolicyRoutes = require('~/server/routes/admin/retentionPolicy');
const usageLimitAdjustmentsRoutes = require('~/server/routes/admin/usageLimitAdjustments');
const commandCenterRoutes = require('~/server/routes/admin/commandCenter');
const emailRoutes = require('~/server/routes/admin/email');
const webServicesRoutes = require('~/server/routes/admin/webServices');
const guardrailsRoutes = require('~/server/routes/admin/guardrails');
const {
  buildSafeChangedMetadata,
  createResponseAuditMiddleware,
} = require('~/server/services/AuditService');
const { generateToken } = require('~/models');

// Preview renders a draft on every edit and does not change application state.
const READ_ONLY_POST_ROUTES = new Set(['/api/admin/email/preview']);
const router = express.Router();
const prepareNovaProxyAuth = createNovaProxyAuthMiddleware(generateToken);

router.use(requireJwtAuth);
router.use(checkAdmin);
router.use(
  createResponseAuditMiddleware({
    eventName: 'audit.admin.changed',
    category: 'admin',
    shouldTrack: (req) =>
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !(
        req.method === 'POST' &&
        READ_ONLY_POST_ROUTES.has(req.originalUrl?.split('?')[0].replace(/\/$/, ''))
      ),
    metadataBuilder: (req, res) => ({
      method: req.method,
      route: req.originalUrl?.split('?')[0],
      statusCode: res.statusCode,
      resourceType: 'admin',
      ...buildSafeChangedMetadata(req.body),
    }),
  }),
);

router.get('/users', AdminController.getUsers);

// Bulk operations (must be before :userId routes to avoid conflicts)
router.post('/users/bulk/reset-usage', AdminController.bulkResetUsage);
router.post('/users/bulk/ban', AdminController.bulkBanUsers);
router.post('/users/bulk/unban', AdminController.bulkUnbanUsers);

router.get('/users/:userId', AdminController.getUser);
router.post('/users/:userId/sessions/revoke', AdminController.revokeUserSessions);
router.post('/users/:userId/2fa/reset', AdminController.resetUserTwoFactor);
router.post('/users/:userId/ban', AdminController.banUser);
router.delete('/users/:userId/ban', AdminController.unbanUser);
router.post('/users/usage/reset-all', AdminController.resetAllUsage);
router.post('/users/:userId/usage/reset', AdminController.resetUsage);
router.put('/users/:userId/quota', AdminController.setCustomQuota);
router.put('/users/:userId/account-type', AdminController.setUserAccountType);
router.get('/overview', AdminController.getOverview);
router.get(
  '/analytics/overview',
  attachAdminRequestAbortSignal,
  AdminController.getAnalyticsOverview,
);
router.get('/usage/summary', AdminController.getUsageSummary);
router.get(
  '/usage/limits',
  attachAdminRequestAbortSignal,
  prepareNovaProxyAuth,
  AdminController.getUsageLimits,
);
router.use(
  '/usage-limit-adjustments',
  attachAdminRequestAbortSignal,
  prepareNovaProxyAuth,
  usageLimitAdjustmentsRoutes,
);
router.get('/learning/summary', LearningController.getAdminLearningSummary);
router.get('/entra/principals', AdminController.searchEntraPrincipals);
router.post('/entra/groups/import', AdminController.importEntraGroups);
router.post('/entra/groups/:groupId/sync-members', AdminController.syncEntraGroupMembers);

// Imported groups management
router.get('/groups', AdminController.getImportedGroups);
router.get('/groups/:groupId/members', AdminController.getGroupMembers);

// Security
router.get('/security/overview', AdminController.getSecurityOverview);
router.use('/guardrails', guardrailsRoutes);
router.use('/security/protected-b', prepareNovaProxyAuth, protectedBRoutes);
// Reads and writes the shared singleton directly; no Nova proxy identity is needed.
router.use('/security/content-safety-thresholds', contentSafetyThresholdsRoutes);
router.use('/security/jailbreak-policy', jailbreakPolicyRoutes);
router.use('/security/guardrails-enablement', guardrailsEnablementRoutes);
// Eligibility comes from Nova's model catalogue, so this route needs the Nova proxy identity.
router.use(
  '/security/guardrail-reviewer-models',
  prepareNovaProxyAuth,
  guardrailReviewerModelsRoutes,
);

// FinOps
router.get('/finops/overview', attachAdminRequestAbortSignal, AdminController.getFinOpsOverview);
router.use('/finops-policy', prepareNovaProxyAuth, finOpsPolicyRoutes);

// Knowledge bases
router.use('/knowledge-bases', knowledgeBasesRoutes);
router.get('/notifications/capabilities', prepareNovaProxyAuth, notificationCapabilities);
router.use('/notifications', notificationsRoutes);
router.use('/agents', prepareNovaProxyAuth, adminAgentsRoutes);

// Model metadata
router.use('/model-billing', modelBillingRoutes);
router.use('/model-metadata', modelMetadataRoutes);
router.use('/model-policy', prepareNovaProxyAuth, modelPolicyRoutes);
router.use('/azure-retail-prices', azureRetailPricesRoutes);
router.use('/retention-policy', retentionPolicyRoutes);
router.use('/web-services', prepareNovaProxyAuth, webServicesRoutes);
router.use('/command-center', commandCenterRoutes);
router.use('/email', emailRoutes);

module.exports = router;
