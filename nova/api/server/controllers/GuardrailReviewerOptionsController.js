const { logger } = require('@librechat/data-schemas');
const { listGuardrailReviewerOptions } = require('~/server/services/GuardrailReviewerOptions');

/**
 * `GET /api/admin/model-policy/guardrail-reviewer-options`: the Admin Center's single source for
 * which models it lists and accepts as guardrail reviewers. Returns only catalogue ids and labels.
 */
async function getGuardrailReviewerOptions(req, res) {
  try {
    const options = await listGuardrailReviewerOptions({ appConfig: req.config });
    return res.status(200).json({ options });
  } catch (error) {
    // Eligibility is unknown, not empty; the Admin Center then accepts only None.
    logger.error('[GuardrailReviewerOptionsController] Unable to resolve reviewer options', {
      name: error?.name,
    });
    return res.status(503).json({
      error_code: 'GUARDRAIL_REVIEWER_OPTIONS_UNAVAILABLE',
      message:
        'Unable to determine eligible review models / Impossible de déterminer les modèles de révision admissibles',
    });
  }
}

module.exports = { getGuardrailReviewerOptions };
