const mongoose = require('mongoose');
const {
  jailbreakPolicyLevels,
  DEFAULT_JAILBREAK_POLICY,
  contentSafetySeverityLevels,
  DEFAULT_CONTENT_SAFETY_THRESHOLD,
} = require('librechat-data-provider');

const { Schema } = mongoose;

const contentSafetyLevel = {
  type: String,
  enum: contentSafetySeverityLevels,
  default: DEFAULT_CONTENT_SAFETY_THRESHOLD,
};

/**
 * Minimum Azure AI Content Safety text severity Nova blocks for each category: legacy `low`,
 * `medium` and `high` keep cutoffs 2, 4 and 6; odd cutoffs are stored as '1', '3', '5', '7'.
 */
const ContentSafetyCategoryThresholdsSchema = new Schema(
  {
    hate: contentSafetyLevel,
    sexual: contentSafetyLevel,
    violence: contentSafetyLevel,
    selfHarm: contentSafetyLevel,
  },
  {
    _id: false,
  },
);

const jailbreakPolicyLevel = {
  type: String,
  enum: jailbreakPolicyLevels,
  default: DEFAULT_JAILBREAK_POLICY,
};

/**
 * Nova-managed guardrail screening per classification. No schema default: an unsaved field must
 * stay absent so Nova and the Admin Center read it as on (`true`); only a saved `false` turns
 * screening off. Writes are validated as strict booleans before they reach Mongoose casting.
 */
const GuardrailsEnabledByClassificationSchema = new Schema(
  {
    unclassified: { type: Boolean },
    protected_b: { type: Boolean },
  },
  {
    _id: false,
  },
);

/**
 * Deployment model catalogue `id` Nova may use to review a guardrail block, per classification.
 * No defaults: a missing value reads as `null` (no reviewer; the block is kept). Writes are
 * validated against the live catalogue and the classification's own policy before they get here.
 */
const GuardrailReviewerModelsSchema = new Schema(
  {
    unclassified: { type: String, default: undefined },
    protected_b: { type: String, default: undefined },
  },
  {
    _id: false,
  },
);

/** Prompt Shields enforcement scope per classification (`standard` or `strict`). */
const JailbreakPolicySchema = new Schema(
  {
    unclassified: jailbreakPolicyLevel,
    protected_b: jailbreakPolicyLevel,
  },
  {
    _id: false,
  },
);

const ClassificationPolicySchema = new Schema(
  {
    enabled: {
      type: Boolean,
      required: true,
      default: false,
    },
    allowedModels: {
      type: Map,
      of: [String],
      default: {},
    },
    allowedTools: {
      type: [String],
      default: [],
    },
    allowActions: {
      type: Boolean,
      required: true,
      default: false,
    },
    defaultAgentId: {
      type: String,
      default: null,
    },
  },
  {
    _id: false,
  },
);

const ProtectedBConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    policies: {
      protected_b: {
        type: ClassificationPolicySchema,
        default: () => ({
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        }),
      },
      unclassified: {
        type: ClassificationPolicySchema,
        default: () => ({
          enabled: false,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        }),
      },
    },
    /**
     * Shows Nova's "+ Caveats" label and lets Nova accept caveat-labelled uploads (Cabinet
     * Confidences, Solicitor-Client Privilege, Litigation Privilege, Negotiations Confidence) as
     * Protected B; off blocks them. Top-level so policies-only `$set` writes (Nova config scripts)
     * never reset it.
     */
    cabinetConfidenceCaveatEnabled: {
      type: Boolean,
      default: false,
    },
    /**
     * Read by Nova's guardrails integration, the only source of these thresholds (there are no
     * deployment environment thresholds). Top-level, like the caveat flag, so policies-only
     * `$set` writes never reset it. Unsaved categories read as `medium`, Nova's fixed default.
     */
    contentSafetyThresholds: {
      unclassified: {
        type: ContentSafetyCategoryThresholdsSchema,
        default: () => ({}),
      },
      protected_b: {
        type: ContentSafetyCategoryThresholdsSchema,
        default: () => ({}),
      },
    },
    /** Tracked separately so the Security panel attributes each card to its own last change. */
    contentSafetyThresholdsUpdatedAt: {
      type: Date,
      required: false,
    },
    contentSafetyThresholdsUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    /**
     * Read by Nova's guardrails integration, the only source of this policy. Top-level so
     * policies-only `$set` writes never reset it. Unsaved classifications read as `standard`,
     * Nova's current enforcement; `strict` also blocks Prompt Shields detections in Nova's
     * sandboxed skill and Bash tools, which `standard` may report as alerts only.
     */
    jailbreakPolicy: {
      type: JailbreakPolicySchema,
      default: () => ({}),
    },
    jailbreakPolicyUpdatedAt: {
      type: Date,
      required: false,
    },
    jailbreakPolicyUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    /**
     * Read by Nova to decide whether its own guardrail screening runs for each classification.
     * Top-level so policies-only `$set` writes never reset it. Turning it off never touches the
     * saved Content Safety thresholds or jailbreak policy; it does not affect provider-native
     * filters, classification or access rules, or RAG's own controls.
     */
    guardrailsEnabledByClassification: {
      type: GuardrailsEnabledByClassificationSchema,
      required: false,
    },
    guardrailsEnabledByClassificationUpdatedAt: {
      type: Date,
      required: false,
    },
    guardrailsEnabledByClassificationUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    /**
     * Read by Nova to pick the model that reviews a guardrail block for each classification.
     * Top-level so policies-only `$set` writes never reset it. `null` keeps the block; a choice
     * never falls back to the other classification's model.
     */
    guardrailReviewerModels: {
      type: GuardrailReviewerModelsSchema,
      required: false,
    },
    guardrailReviewerModelsUpdatedAt: {
      type: Date,
      required: false,
    },
    guardrailReviewerModelsUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  {
    timestamps: true,
  },
);

module.exports =
  mongoose.models.ProtectedBConfig || mongoose.model('ProtectedBConfig', ProtectedBConfigSchema);
