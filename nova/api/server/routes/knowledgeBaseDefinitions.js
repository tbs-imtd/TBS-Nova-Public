const express = require('express');
const { requireJwtAuth } = require('~/server/middleware');
const { logger } = require('@librechat/data-schemas');
const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
const { getConvo } = require('~/models/Conversation');
const { getAgent } = require('~/models/Agent');
const {
  getProtectedBConfig,
  isProtectedBClassification,
  resolveConversationClassificationState,
} = require('~/server/services/ProtectedBService');
const { isFrenchLocale } = require('~/server/utils/locale');
const {
  buildKnowledgeBaseClassificationAccessFilter,
} = require('~/server/utils/knowledgeBaseClassifications');

const router = express.Router();
const getRecordId = (value) => value?._id?.toString?.() ?? value?._id ?? '';

router.get('/', requireJwtAuth, async (req, res) => {
  try {
    const protectedBConfig = await getProtectedBConfig();
    const conversationId =
      typeof req.query?.conversationId === 'string' ? req.query.conversationId : null;
    const agentId = typeof req.query?.agentId === 'string' ? req.query.agentId : null;
    const conversation =
      conversationId && conversationId !== 'new'
        ? await getConvo(req.user.id, conversationId)
        : null;
    const agent = agentId ? await getAgent({ id: agentId }) : null;
    const classificationState = resolveConversationClassificationState({
      body: { agent_id: agentId },
      conversation,
      agent,
      protectedBConfig,
      allowRequestedProtectedB: false,
    });
    const requestedClassification = isProtectedBClassification(
      classificationState.dataClassification,
    )
      ? 'protected_b'
      : 'unclassified';

    const knowledgeBases = await KnowledgeBaseDisplayName.find({
      $and: [
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        buildKnowledgeBaseClassificationAccessFilter(requestedClassification),
      ],
    })
      .select('kbId displayNameEn displayNameFr dataClassification')
      .sort({ kbId: 1, updatedAt: -1, _id: 1 })
      .lean();

    const useFrench = isFrenchLocale(req);
    const definitions = knowledgeBases.map((kb) => {
      const preferredDisplayName = useFrench
        ? kb.displayNameFr || kb.displayNameEn
        : kb.displayNameEn || kb.displayNameFr;
      const resolvedName = preferredDisplayName || kb.kbId;

      return {
        id: getRecordId(kb),
        kbId: kb.kbId,
        name: resolvedName,
        description: '',
        nameKey: resolvedName,
        descriptionKey: '',
        category: 'private',
        global: true,
        // Chat client is still two-valued; report the chat context this KB was filtered for.
        dataClassification: requestedClassification,
      };
    });

    return res.status(200).json(definitions);
  } catch (error) {
    logger.error('[API] Error fetching knowledge bases:', error);
    res.status(500).json({ message: 'Error fetching knowledge base definitions' });
  }
});

module.exports = router;
