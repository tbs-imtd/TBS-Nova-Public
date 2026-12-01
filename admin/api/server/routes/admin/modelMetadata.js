const express = require('express');
const ModelMetadataAdminController = require('~/server/controllers/ModelMetadataAdminController');

const router = express.Router();

router.get('/', ModelMetadataAdminController.getModelMetadata);
router.post('/', ModelMetadataAdminController.createModelMetadata);
router.put('/:modelKey', ModelMetadataAdminController.updateModelMetadata);
router.delete('/:modelKey', ModelMetadataAdminController.deleteModelMetadata);

module.exports = router;
