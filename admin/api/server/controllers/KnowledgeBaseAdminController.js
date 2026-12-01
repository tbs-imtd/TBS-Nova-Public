const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
const {
  ALLOWED_DATA_CLASSIFICATIONS,
  normalizeDataClassifications,
  parseDataClassifications,
} = require('~/server/utils/knowledgeBaseClassifications');

const normalizeName = (value) => (typeof value === 'string' ? value.trim() : '');
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj ?? {}, key);
const isRecordId = (value) => /^[a-f0-9]{24}$/i.test(value);
const DATA_CLASSIFICATION_ERROR = `dataClassification must be a non-empty array of: ${ALLOWED_DATA_CLASSIFICATIONS.join(', ')}`;
let knowledgeBaseIndexSyncPromise;

const DEFAULT_MAX_QUERY_PARAMS_CHARS = 20000;
const getMaxQueryParamsChars = () => {
  const parsed = Number(process.env.KB_QUERY_PARAMS_MAX_CHARS ?? DEFAULT_MAX_QUERY_PARAMS_CHARS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_QUERY_PARAMS_CHARS;
};

const parseVisibility = (value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  return null;
};

const validateQueryParamsJson = (kbId, queryParamsJson) => {
  const normalized = normalizeName(queryParamsJson);
  if (!normalized) {
    return { value: '' };
  }

  const maxChars = getMaxQueryParamsChars();
  if (normalized.length > maxChars) {
    return { error: `queryParamsJson exceeds ${maxChars} characters` };
  }

  try {
    JSON.parse(normalized);
    return { value: normalized };
  } catch (error) {
    return { error: `Invalid queryParamsJson for ${kbId}: ${error.message}` };
  }
};

const ensureKnowledgeBaseIndexes = async () => {
  if (!knowledgeBaseIndexSyncPromise) {
    knowledgeBaseIndexSyncPromise = KnowledgeBaseDisplayName.syncIndexes().catch((error) => {
      knowledgeBaseIndexSyncPromise = null;
      throw error;
    });
  }

  return knowledgeBaseIndexSyncPromise;
};

const resolveKnowledgeBaseSelector = async (value) => {
  const normalized = normalizeName(value);
  if (!normalized) {
    return { error: 'Knowledge base ID is required', status: 400 };
  }

  if (isRecordId(normalized) && mongoose.Types.ObjectId.isValid(normalized)) {
    return { selector: { _id: normalized } };
  }

  const matches = await KnowledgeBaseDisplayName.find({ kbId: normalized })
    .select('_id')
    .limit(2)
    .lean();
  if (matches.length > 1) {
    return {
      error: 'Multiple knowledge base variants share this KB ID. Use the record ID.',
      status: 409,
    };
  }

  if (matches.length === 1) {
    return { selector: { _id: matches[0]._id } };
  }

  return { selector: { kbId: normalized } };
};

const formatKnowledgeBase = (kb) => ({
  id: kb?._id?.toString?.() ?? kb?.id ?? '',
  kbId: kb.kbId,
  displayNameEn: kb.displayNameEn ?? '',
  displayNameFr: kb.displayNameFr ?? '',
  isVisible: kb.isVisible !== false,
  dataClassification: normalizeDataClassifications(kb.dataClassification) ?? ['unclassified'],
  queryParamsJson: kb.queryParamsJson ?? '',
  updatedAt: kb.updatedAt,
});

const getKnowledgeBases = async (_req, res) => {
  try {
    const knowledgeBases = await KnowledgeBaseDisplayName.find({})
      .select(
        'kbId displayNameEn displayNameFr isVisible dataClassification queryParamsJson updatedAt',
      )
      .sort({ kbId: 1, updatedAt: -1, _id: 1 })
      .lean();

    return res.status(200).json({
      knowledgeBases: knowledgeBases.map(formatKnowledgeBase),
    });
  } catch (error) {
    logger.error('[KnowledgeBaseAdminController.getKnowledgeBases] Error:', error);
    return res.status(500).json({ message: 'Error fetching knowledge bases' });
  }
};

const createKnowledgeBase = async (req, res) => {
  try {
    const kbId = normalizeName(req.body?.kbId);
    const displayNameEn = normalizeName(req.body?.displayNameEn);
    const displayNameFr = normalizeName(req.body?.displayNameFr);

    if (!kbId) {
      return res.status(400).json({ message: 'Knowledge base ID is required' });
    }

    const visibilityInput = hasOwn(req.body, 'isVisible') ? req.body.isVisible : true;
    const isVisible = parseVisibility(visibilityInput);
    if (isVisible === null) {
      return res.status(400).json({ message: 'isVisible must be a boolean' });
    }

    const dataClassificationInput = hasOwn(req.body, 'dataClassification')
      ? req.body.dataClassification
      : ['unclassified'];
    const dataClassification = parseDataClassifications(dataClassificationInput);
    if (dataClassification === null) {
      return res.status(400).json({
        message: DATA_CLASSIFICATION_ERROR,
      });
    }

    const { value: queryParamsJson, error: queryParamsError } = validateQueryParamsJson(
      kbId,
      req.body?.queryParamsJson,
    );
    if (queryParamsError) {
      return res.status(400).json({ message: queryParamsError });
    }

    await ensureKnowledgeBaseIndexes();

    const existing = await KnowledgeBaseDisplayName.findOne({ kbId, queryParamsJson })
      .select('_id')
      .lean();
    if (existing) {
      return res.status(409).json({ message: 'Knowledge base already exists' });
    }

    const created = await KnowledgeBaseDisplayName.create({
      kbId,
      displayNameEn,
      displayNameFr,
      isVisible,
      dataClassification,
      queryParamsJson,
      updatedBy: req.user?._id,
    });

    return res.status(201).json(formatKnowledgeBase(created.toObject()));
  } catch (error) {
    logger.error('[KnowledgeBaseAdminController.createKnowledgeBase] Error:', error);
    return res.status(500).json({ message: 'Error creating knowledge base' });
  }
};

const updateKnowledgeBase = async (req, res) => {
  try {
    const resolved = await resolveKnowledgeBaseSelector(req.params?.kbId);
    if (resolved.error) {
      return res.status(resolved.status ?? 400).json({ message: resolved.error });
    }

    const existingKnowledgeBase = await KnowledgeBaseDisplayName.findOne(resolved.selector)
      .select('_id kbId')
      .lean();
    if (!existingKnowledgeBase) {
      return res.status(404).json({ message: 'Knowledge base not found' });
    }

    const update = {};
    if (hasOwn(req.body, 'displayNameEn')) {
      update.displayNameEn = normalizeName(req.body?.displayNameEn);
    }
    if (hasOwn(req.body, 'displayNameFr')) {
      update.displayNameFr = normalizeName(req.body?.displayNameFr);
    }
    if (hasOwn(req.body, 'isVisible')) {
      const isVisible = parseVisibility(req.body?.isVisible);
      if (isVisible === null) {
        return res.status(400).json({ message: 'isVisible must be a boolean' });
      }
      update.isVisible = isVisible;
    }
    if (hasOwn(req.body, 'dataClassification')) {
      const dataClassification = parseDataClassifications(req.body?.dataClassification);
      if (dataClassification === null) {
        return res.status(400).json({
          message: DATA_CLASSIFICATION_ERROR,
        });
      }
      update.dataClassification = dataClassification;
    }
    if (hasOwn(req.body, 'queryParamsJson')) {
      const { value: queryParamsJson, error: queryParamsError } = validateQueryParamsJson(
        existingKnowledgeBase.kbId,
        req.body?.queryParamsJson,
      );
      if (queryParamsError) {
        return res.status(400).json({ message: queryParamsError });
      }
      const duplicate = await KnowledgeBaseDisplayName.findOne({
        kbId: existingKnowledgeBase.kbId,
        queryParamsJson,
        _id: { $ne: existingKnowledgeBase._id },
      })
        .select('_id')
        .lean();
      if (duplicate) {
        return res.status(409).json({ message: 'Knowledge base already exists' });
      }
      update.queryParamsJson = queryParamsJson;
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ message: 'No fields provided for update' });
    }
    update.updatedBy = req.user?._id;

    const updated = await KnowledgeBaseDisplayName.findOneAndUpdate(
      { _id: existingKnowledgeBase._id },
      {
        $set: update,
      },
      {
        new: true,
        runValidators: true,
      },
    ).lean();

    if (!updated) {
      return res.status(404).json({ message: 'Knowledge base not found' });
    }

    return res.status(200).json(formatKnowledgeBase(updated));
  } catch (error) {
    logger.error('[KnowledgeBaseAdminController.updateKnowledgeBase] Error:', error);
    return res.status(500).json({ message: 'Error updating knowledge base' });
  }
};

const deleteKnowledgeBase = async (req, res) => {
  try {
    const resolved = await resolveKnowledgeBaseSelector(req.params?.kbId);
    if (resolved.error) {
      return res.status(resolved.status ?? 400).json({ message: resolved.error });
    }

    const deleted = await KnowledgeBaseDisplayName.findOneAndDelete(resolved.selector).lean();
    if (!deleted) {
      return res.status(404).json({ message: 'Knowledge base not found' });
    }

    return res.status(200).json({
      id: deleted._id.toString(),
      kbId: deleted.kbId,
      removed: true,
    });
  } catch (error) {
    logger.error('[KnowledgeBaseAdminController.deleteKnowledgeBase] Error:', error);
    return res.status(500).json({ message: 'Error deleting knowledge base' });
  }
};

module.exports = {
  getKnowledgeBases,
  createKnowledgeBase,
  updateKnowledgeBase,
  deleteKnowledgeBase,
};
