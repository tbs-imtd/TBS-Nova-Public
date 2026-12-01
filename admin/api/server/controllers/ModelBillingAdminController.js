const { logger } = require('@librechat/data-schemas');
const {
  getModelBillingSettings,
  upsertModelBillingSettings,
} = require('~/server/services/ModelBillingService');

const getModelBilling = async (_req, res) => {
  try {
    const settings = await getModelBillingSettings();
    return res.status(200).json(settings);
  } catch (error) {
    logger.error('[ModelBillingAdminController.getModelBilling] Error:', error);
    return res.status(500).json({ message: 'Error fetching model billing settings' });
  }
};

const updateModelBilling = async (req, res) => {
  try {
    let ptuBillingEntries = [];

    if (Array.isArray(req.body?.ptuBillingEntries)) {
      ptuBillingEntries = req.body.ptuBillingEntries;
    } else if (req.body?.ptuModelKey != null || req.body?.ptuCreditMultiplier != null) {
      ptuBillingEntries = [
        {
          modelKey: req.body?.ptuModelKey,
          creditMultiplier: req.body?.ptuCreditMultiplier,
        },
      ];
    } else {
      return res.status(400).json({
        message: 'PTU billing entries must be provided',
      });
    }

    const hasInvalidEntry = ptuBillingEntries.some((entry) => {
      const modelKey = entry?.modelKey;
      const creditMultiplier = Number(entry?.creditMultiplier);

      return (
        typeof modelKey !== 'string' ||
        modelKey.trim() === '' ||
        !Number.isFinite(creditMultiplier) ||
        creditMultiplier < 0 ||
        creditMultiplier > 1
      );
    });

    if (hasInvalidEntry) {
      return res.status(400).json({
        message: 'Each PTU billing row must include a model key and a credit multiplier between 0 and 1',
      });
    }

    const updated = await upsertModelBillingSettings({
      ptuBillingEntries,
      updatedBy: req.user?._id,
    });

    return res.status(200).json(updated);
  } catch (error) {
    logger.error('[ModelBillingAdminController.updateModelBilling] Error:', error);
    return res.status(500).json({ message: 'Error updating model billing settings' });
  }
};

module.exports = {
  getModelBilling,
  updateModelBilling,
};
