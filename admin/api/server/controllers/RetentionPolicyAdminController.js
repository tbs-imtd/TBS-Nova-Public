const { logger } = require('@librechat/data-schemas');
const {
  getRetentionPolicy,
  upsertRetentionPolicy,
} = require('~/server/services/RetentionPolicyService');

const getRetentionPolicyController = async (_req, res) => {
  try {
    const policy = await getRetentionPolicy();
    return res.status(200).json(policy);
  } catch (error) {
    logger.error('[RetentionPolicyAdminController.getRetentionPolicy] Error:', error);
    return res.status(500).json({ message: 'Error fetching retention policy' });
  }
};

const updateRetentionPolicyController = async (req, res) => {
  try {
    const retentionDays = Number(req.body?.standardConversationRetentionDays);
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 365) {
      return res.status(400).json({
        message: 'Standard conversation retention must be an integer between 1 and 365',
      });
    }

    const updated = await upsertRetentionPolicy({
      standardConversationRetentionDays: retentionDays,
      updatedBy: req.user?._id,
    });

    return res.status(200).json(updated);
  } catch (error) {
    logger.error('[RetentionPolicyAdminController.updateRetentionPolicy] Error:', error);
    return res.status(500).json({ message: 'Error updating retention policy' });
  }
};

module.exports = {
  getRetentionPolicy: getRetentionPolicyController,
  updateRetentionPolicy: updateRetentionPolicyController,
};
