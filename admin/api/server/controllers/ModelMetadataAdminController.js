const { logger } = require('@librechat/data-schemas');
const { QualityTiers, CostTiers, CapabilityTags } = require('~/server/constants/modelMetadata');
const ModelMetadata = require('~/models/ModelMetadata');

const normalizeName = (value) => (typeof value === 'string' ? value.trim() : '');

const formatModelMetadata = (doc, options = {}) => ({
  id: doc?._id?.toString?.() ?? doc?.id ?? '',
  modelKey: doc.modelKey,
  qualityTier: doc.qualityTier ?? null,
  costTier: doc.costTier ?? null,
  capabilities: doc.capabilities ?? [],
  descriptionEn: doc.descriptionEn ?? '',
  descriptionFr: doc.descriptionFr ?? '',
  ...(options.includeRagLlmCode === true ? { ragLlmCode: doc.ragLlmCode ?? '' } : {}),
});

const getModelMetadata = async (_req, res) => {
  try {
    const records = await ModelMetadata.find({})
      .select('modelKey qualityTier costTier capabilities descriptionEn descriptionFr ragLlmCode')
      .sort({ modelKey: 1 })
      .lean();

    return res.status(200).json({
      modelMetadata: records.map((record) =>
        formatModelMetadata(record, { includeRagLlmCode: true }),
      ),
    });
  } catch (error) {
    logger.error('[ModelMetadataAdminController.getModelMetadata] Error:', error);
    return res.status(500).json({ message: 'Error fetching model metadata' });
  }
};

const createModelMetadata = async (req, res) => {
  try {
    const modelKey = normalizeName(req.body?.modelKey);
    if (!modelKey) {
      return res.status(400).json({ message: 'Model key is required' });
    }

    const qualityTier = req.body?.qualityTier ?? null;
    if (qualityTier !== null && !QualityTiers.includes(qualityTier)) {
      return res
        .status(400)
        .json({ message: `Invalid quality tier. Must be one of: ${QualityTiers.join(', ')}` });
    }

    const costTier = req.body?.costTier ?? null;
    if (costTier !== null && !CostTiers.includes(costTier)) {
      return res
        .status(400)
        .json({ message: `Invalid cost tier. Must be one of: ${CostTiers.join(', ')}` });
    }

    const capabilities = req.body?.capabilities ?? [];
    if (!Array.isArray(capabilities) || !capabilities.every((c) => CapabilityTags.includes(c))) {
      return res.status(400).json({
        message: `Invalid capabilities. Must be from: ${CapabilityTags.join(', ')}`,
      });
    }

    const existing = await ModelMetadata.findOne({ modelKey }).select('_id').lean();
    if (existing) {
      return res.status(409).json({ message: 'Model metadata already exists for this key' });
    }

    const created = await ModelMetadata.create({
      modelKey,
      qualityTier,
      costTier,
      capabilities,
      descriptionEn: normalizeName(req.body?.descriptionEn),
      descriptionFr: normalizeName(req.body?.descriptionFr),
      ragLlmCode: normalizeName(req.body?.ragLlmCode),
      updatedBy: req.user?._id,
    });

    return res
      .status(201)
      .json(formatModelMetadata(created.toObject(), { includeRagLlmCode: true }));
  } catch (error) {
    logger.error('[ModelMetadataAdminController.createModelMetadata] Error:', error);
    return res.status(500).json({ message: 'Error creating model metadata' });
  }
};

const updateModelMetadata = async (req, res) => {
  try {
    const modelKey = normalizeName(req.params?.modelKey);
    if (!modelKey) {
      return res.status(400).json({ message: 'Model key is required' });
    }

    const update = {};

    if (req.body?.qualityTier !== undefined) {
      const qualityTier = req.body.qualityTier;
      if (qualityTier !== null && !QualityTiers.includes(qualityTier)) {
        return res.status(400).json({
          message: `Invalid quality tier. Must be one of: ${QualityTiers.join(', ')}`,
        });
      }
      update.qualityTier = qualityTier;
    }

    if (req.body?.costTier !== undefined) {
      const costTier = req.body.costTier;
      if (costTier !== null && !CostTiers.includes(costTier)) {
        return res.status(400).json({
          message: `Invalid cost tier. Must be one of: ${CostTiers.join(', ')}`,
        });
      }
      update.costTier = costTier;
    }

    if (req.body?.capabilities !== undefined) {
      const capabilities = req.body.capabilities;
      if (!Array.isArray(capabilities) || !capabilities.every((c) => CapabilityTags.includes(c))) {
        return res.status(400).json({
          message: `Invalid capabilities. Must be from: ${CapabilityTags.join(', ')}`,
        });
      }
      update.capabilities = capabilities;
    }

    if (req.body?.descriptionEn !== undefined) {
      update.descriptionEn = normalizeName(req.body.descriptionEn);
    }

    if (req.body?.descriptionFr !== undefined) {
      update.descriptionFr = normalizeName(req.body.descriptionFr);
    }

    if (req.body?.ragLlmCode !== undefined) {
      update.ragLlmCode = normalizeName(req.body.ragLlmCode);
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ message: 'No fields provided for update' });
    }

    update.updatedBy = req.user?._id;

    const updated = await ModelMetadata.findOneAndUpdate(
      { modelKey },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();

    if (!updated) {
      return res.status(404).json({ message: 'Model metadata not found' });
    }

    return res.status(200).json(formatModelMetadata(updated, { includeRagLlmCode: true }));
  } catch (error) {
    logger.error('[ModelMetadataAdminController.updateModelMetadata] Error:', error);
    return res.status(500).json({ message: 'Error updating model metadata' });
  }
};

const deleteModelMetadata = async (req, res) => {
  try {
    const modelKey = normalizeName(req.params?.modelKey);
    if (!modelKey) {
      return res.status(400).json({ message: 'Model key is required' });
    }

    const deleted = await ModelMetadata.findOneAndDelete({ modelKey }).lean();
    if (!deleted) {
      return res.status(404).json({ message: 'Model metadata not found' });
    }

    return res.status(200).json({
      modelKey: deleted.modelKey,
      removed: true,
    });
  } catch (error) {
    logger.error('[ModelMetadataAdminController.deleteModelMetadata] Error:', error);
    return res.status(500).json({ message: 'Error deleting model metadata' });
  }
};

module.exports = {
  getModelMetadata,
  createModelMetadata,
  updateModelMetadata,
  deleteModelMetadata,
  formatModelMetadata,
};
