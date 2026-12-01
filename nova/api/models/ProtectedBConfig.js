const mongoose = require('mongoose');

const { Schema } = mongoose;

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

/**
 * Azure AI Content Safety blocking level of one category, the minimum blocked score on the
 * 0-7 scale: `'1'` (the strictest), `low` (2), `'3'`, `medium` (4), `'5'`, `high` (6) and `'7'`.
 * The legacy names keep their scores so existing documents stay valid; odd scores are stored as
 * decimal strings. There is no "off". Optional and
 * without a default: a category an administrator has not saved is not stored, so the guardrail
 * service's fixed default, `medium`, applies to it. This setting is the only source of
 * thresholds; any level may be saved, and every change is audited by the Admin Center.
 */
const contentSafetyThreshold = {
  type: String,
  enum: ['1', 'low', '3', 'medium', '5', 'high', '7'],
};

const ContentSafetyThresholdSettingsSchema = new Schema(
  {
    hate: contentSafetyThreshold,
    sexual: contentSafetyThreshold,
    violence: contentSafetyThreshold,
    selfHarm: contentSafetyThreshold,
  },
  {
    _id: false,
  },
);

/**
 * Admin Center Prompt Shields (jailbreak) policy per classification, owned and written by the
 * Admin Center. A missing or invalid value is `standard`, Nova's enforcement before the setting
 * existed (`guardrailJailbreakPolicy` in @librechat/api).
 */
const jailbreakPolicyLevel = {
  type: String,
  enum: ['standard', 'strict'],
};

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
     * Security-relevant Admin Center caveat switch. `true` shows the "+ Caveats" label on the
     * Protected B toggle and makes Nova admit uploads carrying the four caveat MSIP labels
     * (Cabinet confidences, solicitor-client privilege, litigation privilege, negotiations
     * confidence) as Protected B. Off, missing or non-boolean blocks those uploads.
     * Kept outside `policies` so policy-only `$set` writes never reset it.
     */
    cabinetConfidenceCaveatEnabled: {
      type: Boolean,
      default: false,
    },
    /**
     * Admin Center Content Safety thresholds, one optional level per category per
     * classification. Nova sends the saved, valid levels of each request's authenticated
     * classification to the guardrail service with every evaluation; a missing or invalid level
     * is omitted, so the service's fixed default, `medium`, applies to that category
     * (`guardrailContentSafetyThresholds` in @librechat/api). Kept outside `policies`, for
     * the same reason as `cabinetConfidenceCaveatEnabled`.
     */
    contentSafetyThresholds: {
      unclassified: {
        type: ContentSafetyThresholdSettingsSchema,
        default: () => ({}),
      },
      protected_b: {
        type: ContentSafetyThresholdSettingsSchema,
        default: () => ({}),
      },
    },
    jailbreakPolicy: {
      unclassified: jailbreakPolicyLevel,
      protected_b: jailbreakPolicyLevel,
    },
    /**
     * Admin Center switch for Nova-managed guardrail screening per classification, owned and
     * written by the Admin Center. Optional and without a default: an unsaved classification,
     * like any value other than the literal `false`, screens (`guardrailScreeningEnabledFor` in
     * @librechat/api). Nova reads it once per request for the request's server-resolved
     * classification. It never changes `GUARDRAILS_ENABLED` or deployment-wide behaviour. Kept
     * outside `policies`, for the same reason as `cabinetConfidenceCaveatEnabled`.
     */
    guardrailsEnabledByClassification: {
      unclassified: { type: Boolean },
      protected_b: { type: Boolean },
    },
    /**
     * Admin Center reviewer model per classification, owned and written by the Admin Center: the
     * stable deployment model catalogue entry `id` (`DeploymentModelCatalogueEntry.id`) asked to
     * review a guardrail policy hit before it blocks, or `null`/absent for none. Optional and
     * without a default. Nova re-checks, at every use, that the entry is available, carries the
     * classification and is allowed by that classification's policy; otherwise the hit's block
     * stands (`unavailable`). See GuardrailReviewerService.
     */
    guardrailReviewerModels: {
      unclassified: { type: String, default: undefined, maxlength: 200, trim: true },
      protected_b: { type: String, default: undefined, maxlength: 200, trim: true },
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
