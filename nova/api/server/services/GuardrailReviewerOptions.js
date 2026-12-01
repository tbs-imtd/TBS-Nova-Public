const { getEffectiveModelPolicyContext } = require('~/server/services/ModelPolicyService');
const { getClassificationPoliciesConfig } = require('~/server/services/ProtectedBService');
const {
  authorizedReviewerEntry,
  GuardrailReviewerUnavailableError,
} = require('~/server/services/GuardrailReviewerService');

/** Mirrors `guardrailReviewerModelClassifications` in the Admin Center contract. */
const GUARDRAIL_REVIEWER_CLASSIFICATIONS = ['unclassified', 'protected_b'];

const emptyOptions = () => ({ unclassified: [], protected_b: [] });

const byLabelThenId = (left, right) =>
  left.label.localeCompare(right.label) || left.id.localeCompare(right.id);

/**
 * The catalogue models a guardrail reviewer may use now, per classification, as the Admin Center
 * lists and accepts them. Each candidate is checked by the runtime's own `authorizedReviewerEntry`
 * (availability, effective-policy pricing, chat endpoint, classification tag, saved classification
 * policy, and a single unambiguous catalogue id), so the Admin list can never admit a model the
 * runtime would refuse. Without the deployment model policy there are no stable ids: none listed.
 * Errors other than an ineligible model (catalogue or configuration unreadable) are thrown.
 */
async function listGuardrailReviewerOptions({ appConfig }) {
  if (!appConfig?.config?.modelPolicy) {
    return emptyOptions();
  }
  // One server-resolved snapshot checks every candidate, so the listing reflects a single
  // catalogue and effective policy rather than one resolution per model and classification.
  const [policyContext, config] = await Promise.all([
    getEffectiveModelPolicyContext({ appConfig }),
    getClassificationPoliciesConfig(),
  ]);

  const labels = new Map();
  for (const entry of policyContext.catalogue.models) {
    if (!labels.has(entry.id)) {
      labels.set(entry.id, entry);
    }
  }

  const options = emptyOptions();
  for (const classification of GUARDRAIL_REVIEWER_CLASSIFICATIONS) {
    for (const modelId of labels.keys()) {
      let entry;
      try {
        entry = await authorizedReviewerEntry({
          appConfig,
          config,
          classification,
          modelId,
          policyContext,
        });
      } catch (error) {
        if (error instanceof GuardrailReviewerUnavailableError) {
          continue;
        }
        throw error;
      }
      options[classification].push(
        entry.labelFr
          ? { id: entry.id, label: entry.label, labelFr: entry.labelFr }
          : { id: entry.id, label: entry.label },
      );
    }
    options[classification].sort(byLabelThenId);
  }
  return options;
}

module.exports = { GUARDRAIL_REVIEWER_CLASSIFICATIONS, listGuardrailReviewerOptions };
