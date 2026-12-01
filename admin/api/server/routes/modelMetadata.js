const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const ModelMetadata = require('~/models/ModelMetadata');
const { formatModelMetadata } = require('~/server/controllers/ModelMetadataAdminController');
const { logger } = require('@librechat/data-schemas');

const router = express.Router();

router.use(requireJwtAuth);

router.get('/', async (_req, res) => {
  try {
    const records = await ModelMetadata.find({})
      .select('modelKey qualityTier costTier capabilities descriptionEn descriptionFr')
      .sort({ modelKey: 1 })
      .lean();

    return res.status(200).json({
      modelMetadata: records.map((record) => formatModelMetadata(record)),
    });
  } catch (error) {
    logger.error('[modelMetadata] Error fetching model metadata:', error);
    return res.status(500).json({ message: 'Error fetching model metadata' });
  }
});

module.exports = router;
