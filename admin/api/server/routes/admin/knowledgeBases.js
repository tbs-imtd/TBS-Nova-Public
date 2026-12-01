const express = require('express');
const { requireJwtAuth, checkAdmin } = require('~/server/middleware');
const KnowledgeBaseAdminController = require('~/server/controllers/KnowledgeBaseAdminController');

const router = express.Router();

router.use(requireJwtAuth);
router.use(checkAdmin);

router.get('/', KnowledgeBaseAdminController.getKnowledgeBases);
router.post('/', KnowledgeBaseAdminController.createKnowledgeBase);
router.put('/:kbId', KnowledgeBaseAdminController.updateKnowledgeBase);
router.delete('/:kbId', KnowledgeBaseAdminController.deleteKnowledgeBase);

module.exports = router;
