import type {
  DeploymentModelCatalogueEntry,
  ModelClassification,
  ModelPolicyValidationIssueCode,
  ModelReasoningEffort,
  ModelVerbosity,
} from 'librechat-data-provider';
import type { useLocalize } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

export const modelDisplayLabel = (
  model: DeploymentModelCatalogueEntry,
  isFrench: boolean,
): string => (isFrench && model.labelFr ? model.labelFr : model.label);

export const reasoningEffortLabel = (effort: ModelReasoningEffort, localize: Localize): string => {
  switch (effort) {
    case 'auto':
      return localize('com_ui_admin_model_policy_value_auto');
    case 'none':
      return localize('com_ui_admin_model_policy_value_none');
    case 'minimal':
      return localize('com_ui_admin_model_policy_value_minimal');
    case 'low':
      return localize('com_ui_admin_model_policy_value_low');
    case 'medium':
      return localize('com_ui_admin_model_policy_value_medium');
    case 'high':
      return localize('com_ui_admin_model_policy_value_high');
    case 'xhigh':
      return localize('com_ui_admin_model_policy_value_xhigh');
  }
};

export const verbosityLabel = (verbosity: ModelVerbosity, localize: Localize): string => {
  if (verbosity === 'auto') {
    return localize('com_ui_admin_model_policy_value_auto');
  }
  if (verbosity === 'low') {
    return localize('com_ui_admin_model_policy_value_low');
  }
  if (verbosity === 'medium') {
    return localize('com_ui_admin_model_policy_value_medium');
  }
  return localize('com_ui_admin_model_policy_value_high');
};

export const classificationLabel = (
  classification: ModelClassification,
  localize: Localize,
): string =>
  classification === 'protected_b'
    ? localize('com_ui_admin_model_policy_classification_protected_b')
    : localize('com_ui_admin_model_policy_classification_unclassified');

export const availabilityLabel = (
  availability: DeploymentModelCatalogueEntry['availability'],
  localize: Localize,
): string => {
  if (availability === 'available') {
    return localize('com_ui_admin_model_policy_status_available');
  }
  if (availability === 'misconfigured') {
    return localize('com_ui_admin_model_policy_status_misconfigured');
  }
  return localize('com_ui_admin_model_policy_status_unavailable');
};

export const validationIssueLabel = (
  code: ModelPolicyValidationIssueCode,
  localize: Localize,
): string => {
  switch (code) {
    case 'catalogue_version_mismatch':
      return localize('com_ui_admin_model_policy_issue_catalogue_version_mismatch');
    case 'duplicate_catalogue_model':
      return localize('com_ui_admin_model_policy_issue_duplicate_catalogue_model');
    case 'duplicate_billing_model':
      return localize('com_ui_admin_model_policy_issue_duplicate_billing_model');
    case 'multiple_ptu_models':
      return localize('com_ui_admin_model_policy_issue_multiple_ptu_models');
    case 'unknown_model':
      return localize('com_ui_admin_model_policy_issue_unknown_model');
    case 'model_unavailable':
      return localize('com_ui_admin_model_policy_issue_model_unavailable');
    case 'missing_assignment':
      return localize('com_ui_admin_model_policy_issue_missing_assignment');
    case 'missing_model_pricing':
      return localize('com_ui_admin_model_policy_issue_missing_model_pricing');
    case 'unsupported_reasoning_effort':
      return localize('com_ui_admin_model_policy_issue_unsupported_reasoning');
    case 'unsupported_verbosity':
      return localize('com_ui_admin_model_policy_issue_unsupported_verbosity');
    case 'protected_b_model_required':
      return localize('com_ui_admin_model_policy_issue_protected_b_required');
    case 'deep_research_model_required':
      return localize('com_ui_admin_model_policy_issue_deep_research_required');
    case 'policy_not_published':
      return localize('com_ui_admin_model_policy_issue_policy_not_published');
    case 'invalid_catalogue_fallback':
      return localize('com_ui_admin_model_policy_issue_invalid_catalogue_fallback');
  }
};
