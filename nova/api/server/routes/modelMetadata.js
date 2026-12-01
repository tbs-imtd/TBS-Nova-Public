const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const ModelMetadata = require('~/models/ModelMetadata');
const { logger } = require('@librechat/data-schemas');

const router = express.Router();

router.use(requireJwtAuth);

const formatModelMetadata = (doc) => {
  const displayNameEn = typeof doc?.displayNameEn === 'string' ? doc.displayNameEn.trim() : '';
  const displayNameFr = typeof doc?.displayNameFr === 'string' ? doc.displayNameFr.trim() : '';

  return {
    id: doc?._id?.toString?.() ?? doc?.id ?? '',
    modelKey: doc.modelKey,
    qualityTier: doc.qualityTier ?? null,
    costTier: doc.costTier ?? null,
    capabilities: doc.capabilities ?? [],
    descriptionEn: doc.descriptionEn ?? '',
    descriptionFr: doc.descriptionFr ?? '',
    ...(displayNameEn ? { displayNameEn } : {}),
    ...(displayNameFr ? { displayNameFr } : {}),
  };
};

router.get('/', async (_req, res) => {
  try {
    const records = await ModelMetadata.find({})
      .select(
        'modelKey qualityTier costTier capabilities descriptionEn descriptionFr displayNameEn displayNameFr',
      )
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
