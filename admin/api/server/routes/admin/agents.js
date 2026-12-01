const express = require('express');
const controller = require('~/server/controllers/AgentGovernanceAdminController');

const router = express.Router();

router.get('/categories', controller.listCategories);
router.post('/categories', controller.createCategory);
router.patch('/categories/:categoryValue', controller.patchCategory);
router.get('/model-usage', controller.listAgentModelUsage);
router.get('/', controller.listAgents);
router.post('/bulk/model-migration', controller.bulkMigrateAgentModels);
router.get('/:agentId/details', controller.getAgentSensitiveDetails);
router.get('/:agentId', controller.getAgentDetail);
router.post('/:agentId/restore', controller.restoreAgent);
router.patch('/:agentId', controller.updateAgentDetails);
router.patch('/:agentId/governance', controller.updateGovernance);
router.patch('/:agentId/ownership', controller.transferOwnership);

module.exports = router;
