const crypto = require('crypto');
const {
  guardrailsEnabled,
  guardrailSettings,
  withGuardrailContext,
  withGuardrailScreeningOff,
  withGuardrailReviewerRequest,
  evaluateWholeGuardrailText,
  guardrailChatPayloadText,
  newGuardrailCorrelationId,
  getGuardrailError,
  GuardrailError,
  requiresGuardrailPreparation,
  assertGuardrailMessageSize,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  getGuardrailJailbreakPolicy,
  getGuardrailScreeningEnabled,
  readGuardrailThresholdsConfig,
  getGuardrailContentSafetyThresholds,
} = require('~/server/services/GuardrailThresholdsService');

const messages = {
  guardrail_harm: {
    en: 'This request raises a safety concern. If someone may be in immediate danger, contact local emergency services. You can ask for help staying safe.',
    fr: 'Cette demande soulève une préoccupation de sécurité. Si une personne est en danger immédiat, contactez les services d’urgence locaux. Vous pouvez demander de l’aide pour rester en sécurité.',
  },
  guardrail_blocked: {
    en: 'A safety check stopped this request. Try rephrasing it.',
    fr: 'Une vérification de sécurité a arrêté cette demande. Essayez de la reformuler.',
  },
  guardrail_evaluation_failed: {
    en: 'Nova could not obtain a valid safety evaluation for this request. Please try again or contact support with the error reference.',
    fr: 'Nova n’a pas pu obtenir une évaluation de sécurité valide pour cette demande. Réessayez ou contactez le soutien en indiquant la référence de l’erreur.',
  },
  guardrail_unavailable: {
    en: 'The required safety checks are unavailable for this request. Please try again later or contact support.',
    fr: 'Les vérifications de sécurité requises ne sont pas disponibles pour cette demande. Réessayez plus tard ou contactez le soutien.',
  },
};

const reasonMessages = {
  azure_content_filter: {
    en: 'Microsoft Azure blocked a required safety evaluation for this request. Nova could not complete its safety checks. Try rephrasing your request or contact support with the error reference.',
    fr: 'Microsoft Azure a bloqué une évaluation de sécurité requise pour cette demande. Nova n’a pas pu terminer ses vérifications de sécurité. Essayez de reformuler votre demande ou contactez le soutien en indiquant la référence de l’erreur.',
  },
  invalid_evaluator_decision: {
    en: 'The safety evaluator returned an inconsistent result, so Nova could not complete its safety checks. Please try again or contact support with the error reference.',
    fr: 'L’évaluateur de sécurité a renvoyé un résultat incohérent. Nova n’a donc pas pu terminer ses vérifications de sécurité. Réessayez ou contactez le soutien en indiquant la référence de l’erreur.',
  },
};

const BRANCH_FIELDS = [
  'parentMessageId',
  'messageId',
  'overrideParentMessageId',
  'responseMessageId',
];

/**
 * The request's position in its conversation, from validated identifiers only. Bound into
 * prepared guardrail contexts, so readiness never transfers between branches, edits,
 * regenerations or continuations.
 */
function guardrailBranchId(body) {
  return JSON.stringify([
    ...BRANCH_FIELDS.map((field) =>
      typeof body[field] === 'string' && body[field].length <= 128 ? body[field] : null,
    ),
    body.isRegenerate === true,
    body.isContinued === true,
    body.editedContent != null,
  ]);
}

/**
 * The conversation guardrail records are scoped to. A chat request with no conversation, or
 * the client's `new` placeholder, gets its server-generated ID here, once, on the request
 * rather than the client-writable body: the controller persists and streams under that same
 * ID, so the next turn finds this turn's records. Existing IDs, including the OpenAI-compatible
 * `conversation_id`, are kept as sent; the controllers validate them.
 */
function guardrailConversationId(req) {
  const { conversationId, conversation_id: compatibleId } = req.body;
  if (conversationId != null || compatibleId == null) {
    if (!conversationId || conversationId === 'new') {
      req.generatedConversationId = crypto.randomUUID();
      return req.generatedConversationId;
    }
    return conversationId;
  }
  return compatibleId;
}

/** Mount only AFTER authentication, conversation access and classification resolution. */
async function guardrails(req, res, next) {
  try {
    if (!guardrailsEnabled()) {
      return next();
    }
    guardrailSettings();
    // A message that could not be saved is refused before anything is screened.
    assertGuardrailMessageSize(req.body);
    const classification =
      req.classificationPoliciesConfig && req.body.dataClassification === 'protected_b'
        ? 'protected_b'
        : 'unclassified';
    // One settings version for the whole request: the policies config the classification was
    // resolved from, or one read now (a failed read refuses the request, never screens less).
    const policyConfig =
      req.classificationPoliciesConfig ?? (await readGuardrailThresholdsConfig());
    if (!(await getGuardrailScreeningEnabled(classification, policyConfig))) {
      /* The Admin Center turned screening off for this server-resolved classification. The
       * decision is bound to this request (and every job it starts) as a snapshot; nothing the
       * client sends can select it, and deployment-wide controls still apply downstream. */
      return withGuardrailScreeningOff(classification, () => next());
    }
    const context = {
      actor_id: req.user.id ?? req.user._id?.toString(),
      tenant_id: req.tenantId ?? req.user.tenantId ?? process.env.GUARDRAILS_TENANT_ID,
      conversation_id: guardrailConversationId(req),
      correlation_id: newGuardrailCorrelationId(),
      classification,
      // The Admin Center thresholds of this request's classification, from the policies
      // config this request already read, so every stage of the request uses the same values.
      content_safety_thresholds: await getGuardrailContentSafetyThresholds(
        classification,
        policyConfig,
      ),
      jailbreak_policy: await getGuardrailJailbreakPolicy(classification, policyConfig),
      language: req.user.language === 'fr' ? 'fr' : 'en',
      source_ip: req.ip ?? '',
      // req.ips is Express's trusted-proxy interpretation, not the raw forwarded header.
      forwarded_ip: req.ips?.[0] ?? '',
    };
    // The authenticated request (its user, tenant and resolved config) is the only identity a
    // reviewer model call may use; it also scopes the request's review state and status count.
    await withGuardrailReviewerRequest(req, () =>
      withGuardrailContext(
        context,
        async () => {
          const text = guardrailChatPayloadText(JSON.stringify(req.body));
          if (await requiresGuardrailPreparation(text)) {
            // Beyond one evaluation: prepared in the generation job, with visible progress, before
            // the request is initialized, saved or sent anywhere. Never evaluated in part here.
            req.guardrailPreparation = { text };
            return next();
          }
          // The preparation check already established fit, including the token budget.
          await evaluateWholeGuardrailText({ text }, 'input');
          next();
        },
        guardrailBranchId(req.body),
      ),
    );
  } catch (error) {
    return rejectGuardrailRequest(res, error);
  }
}

/**
 * Responds to a request refused by a guardrail check, or by an unexpected failure while
 * screening it, without saving or echoing any inspected content.
 */
function rejectGuardrailRequest(res, error) {
  const failure = getGuardrailError(error) ?? new GuardrailError();
  const code = failure.code;
  logger.warn(`guardrails.request.rejected ${JSON.stringify(failure.toLogJSON())}`);
  // Never use denyRequest here: it saves/echoes the rejected user message.
  const status = { guardrail_unavailable: 503, guardrail_evaluation_failed: 502 }[code] ?? 422;
  return res.status(status).json({
    error: code,
    code,
    message:
      ['guardrail_unavailable', 'guardrail_evaluation_failed', 'guardrail_blocked'].includes(
        code,
      ) && Object.hasOwn(reasonMessages, failure.guardrail.reason)
        ? reasonMessages[failure.guardrail.reason]
        : messages[code],
    guardrail: failure.guardrail,
  });
}

module.exports = guardrails;
module.exports.rejectGuardrailRequest = rejectGuardrailRequest;
