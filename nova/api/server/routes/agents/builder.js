const express = require('express');
const builder = require('~/server/controllers/agents/builder');

const router = express.Router();

router.get('/manifest', builder.getAgentBuilderManifest);
router.get('/catalog/search', builder.searchAgentBuilderCatalog);
router.post('/resolve', builder.resolveAgentBuilderDraft);
router.post('/clusters', builder.createAgentCluster);

module.exports = router;
