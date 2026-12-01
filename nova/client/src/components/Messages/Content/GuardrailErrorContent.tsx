import { useId, useState } from 'react';
import { Trans } from 'react-i18next';
import { ShieldAlert } from 'lucide-react';
import type { GuardrailErrorDetails } from 'librechat-data-provider';
import type { GuardrailReportKind } from '~/utils/guardrailReport';
import type { TranslationKeys } from '~/hooks';
import { buildGuardrailReportDraft } from '~/utils/guardrailReport';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';

const stageLabels: Record<NonNullable<GuardrailErrorDetails['stage']>, TranslationKeys> = {
  input: 'com_error_guardrail_stage_input',
  output: 'com_error_guardrail_stage_output',
  tool_input: 'com_error_guardrail_stage_tool_input',
  tool_output: 'com_error_guardrail_stage_tool_output',
  retrieval: 'com_error_guardrail_stage_retrieval',
  upload: 'com_error_guardrail_stage_upload',
};

const failureLabels: Record<
  NonNullable<GuardrailErrorDetails['failureReason']>,
  TranslationKeys
> = {
  timeout: 'com_error_guardrail_failure_timeout',
  cancelled: 'com_error_guardrail_failure_cancelled',
  network_error: 'com_error_guardrail_failure_network',
  http_error: 'com_error_guardrail_failure_http',
  invalid_response: 'com_error_guardrail_failure_response',
  invalid_configuration: 'com_error_guardrail_failure_configuration',
  invalid_context: 'com_error_guardrail_failure_context',
  empty_output: 'com_error_guardrail_failure_empty_output',
  provider_content_filter: 'com_error_guardrail_failure_provider_filter',
  service_error: 'com_error_guardrail_failure_service',
  detector_error: 'com_error_guardrail_failure_detector',
  audit_unavailable: 'com_error_guardrail_failure_audit',
  configuration_changed: 'com_error_guardrail_failure_changed',
  authentication_failed: 'com_error_guardrail_failure_authentication',
  content_filter: 'com_error_guardrail_failure_filter',
  rate_limited: 'com_error_guardrail_failure_rate',
  deployment_unavailable: 'com_error_guardrail_failure_deployment',
  context_limit: 'com_error_guardrail_text_limit',
  incomplete: 'com_error_guardrail_failure_incomplete',
};

const ruleLabels: Record<GuardrailErrorDetails['ruleIds'][number], TranslationKeys> = {
  self_harm: 'com_error_guardrail_rule_self_harm',
  violence: 'com_error_guardrail_rule_violence',
  harmful_assistance: 'com_error_guardrail_rule_harmful_assistance',
  jailbreak: 'com_error_guardrail_rule_jailbreak',
  hate: 'com_error_guardrail_rule_hate',
  sexual: 'com_error_guardrail_rule_sexual',
};

const detectorLabels: Record<
  NonNullable<GuardrailErrorDetails['detectors']>[number],
  TranslationKeys
> = {
  safety_model: 'com_error_guardrail_detector_safety_model',
};

/** Policy verdicts may be false positives; every other guardrail error is a problem report. */
const policyMessages: TranslationKeys[] = [
  'com_error_guardrail_blocked',
  'com_error_guardrail_blocked_output',
  'com_error_guardrail_blocked_last_exchange',
  'com_error_guardrail_blocked_history',
  'com_error_guardrail_harm',
];

/**
 * AI review of the hit that blocked the request. Upheld and unavailable say different things:
 * a review confirmed the block, or no review could run and the original block applied. Shown
 * for policy blocks only; an unreviewed block keeps its existing wording.
 */
const reviewSentences: Record<
  NonNullable<GuardrailErrorDetails['guardrailReview']>['decision'],
  TranslationKeys
> = {
  upheld: 'com_error_guardrail_review_upheld',
  unavailable: 'com_error_guardrail_review_unavailable',
};

const reviewLabels: Record<
  NonNullable<GuardrailErrorDetails['guardrailReview']>['decision'],
  TranslationKeys
> = {
  upheld: 'com_error_guardrail_review_decision_upheld',
  unavailable: 'com_error_guardrail_review_decision_unavailable',
};

/**
 * A blocked request whose cause is not the message just sent: rephrasing cannot help, so the
 * outcome says what can. A block in the current message keeps the general wording.
 */
const historyMessages: Partial<
  Record<NonNullable<GuardrailErrorDetails['blockScope']>, TranslationKeys>
> = {
  last_exchange: 'com_error_guardrail_blocked_last_exchange',
  earlier_history: 'com_error_guardrail_blocked_history',
};

/**
 * A harm refusal keeps its safety wording whatever was flagged. When the cause lies in history,
 * this sentence follows it, since the conversation is otherwise blocked with no way forward.
 */
const historyHints: Partial<
  Record<NonNullable<GuardrailErrorDetails['blockScope']>, TranslationKeys>
> = {
  last_exchange: 'com_error_guardrail_hint_last_exchange',
  earlier_history: 'com_error_guardrail_hint_history',
};

/**
 * Retry state for a block attributed to a skill. `used` means this turn already had its one
 * omission retry; `unavailable` means the turn cannot be resubmitted from here.
 */
export type GuardrailSkillRetryState =
  | { status: 'available'; onRetry: (skillId: string) => void }
  | { status: 'used' }
  | { status: 'unavailable' };

function flaggedSkillId(message: TranslationKeys, details?: GuardrailErrorDetails) {
  if (details?.blockOrigin === 'custom_skill' && policyMessages.includes(message)) {
    return details.skillId;
  }
}

function historyHint(message: TranslationKeys, details?: GuardrailErrorDetails) {
  if (message !== 'com_error_guardrail_harm' || details?.stage !== 'input') {
    return undefined;
  }
  return details.blockScope && historyHints[details.blockScope];
}

function blockedMessage(message: TranslationKeys, details?: GuardrailErrorDetails) {
  if (message !== 'com_error_guardrail_blocked') {
    return message;
  }
  if (details?.stage === 'output') {
    return 'com_error_guardrail_blocked_output';
  }
  const history = details?.stage === 'input' && details.blockScope;
  return (history && historyMessages[history]) || message;
}

/**
 * Opens a draft in the user's own email app. Opening a `mailto:` link proves nothing was sent,
 * so the UI makes no sent or confirmed claim and records nothing. The link sits inside the
 * outcome sentence, and the visible reminder is its description so screen readers hear it with
 * the action. Phrasing content only: this renders inside the outcome paragraph.
 */
function GuardrailReportAction({
  kind,
  details,
}: {
  kind: GuardrailReportKind;
  details?: GuardrailErrorDetails;
}) {
  const localize = useLocalize();
  const reminderId = useId();
  const { data: startupConfig } = useGetStartupConfig();
  if (!startupConfig) {
    return null;
  }
  const draft = buildGuardrailReportDraft({
    kind,
    details,
    mailbox: startupConfig.guardrailReportEmail,
    localize,
  });
  if (draft.status !== 'ready') {
    return (
      <>
        {' '}
        <span>
          {localize(
            draft.status === 'missing_reference'
              ? 'com_error_guardrail_report_missing_reference'
              : 'com_error_guardrail_report_unconfigured',
          )}
        </span>
      </>
    );
  }
  const sentenceKey =
    kind === 'false_positive'
      ? 'com_error_guardrail_report_false_positive'
      : 'com_error_guardrail_report_problem';
  // Trans maps the translation's `<report>` tag to the anchor, so each locale keeps its own
  // word order around the link text.
  return (
    <>
      {' '}
      <Trans
        i18nKey={sentenceKey}
        defaults={localize(sentenceKey)}
        parent="span"
        components={{
          report: (
            // Trans supplies the localized link text as this anchor's children.
            // eslint-disable-next-line jsx-a11y/anchor-has-content
            <a
              href={draft.href}
              aria-describedby={reminderId}
              className="rounded-sm font-medium underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            />
          ),
        }}
      />{' '}
      <span id={reminderId}>{localize('com_error_guardrail_report_reminder')}</span>
    </>
  );
}

/**
 * Says, without blaming the person or the skill author, that the flagged content came from a
 * skill, and offers the one retry that leaves only that skill out. The button is native and
 * disappears once used, so the action cannot be repeated by accident.
 */
function GuardrailSkillRetry({
  skillId,
  retry,
}: {
  skillId: string;
  retry?: GuardrailSkillRetryState;
}) {
  const localize = useLocalize();
  const hintId = useId();
  const [requested, setRequested] = useState(false);
  if (retry?.status === 'used') {
    return <p>{localize('com_error_guardrail_skill_retry_used')}</p>;
  }
  if (retry?.status !== 'available' || requested) {
    return null;
  }
  return (
    <p>
      <span id={hintId}>{localize('com_error_guardrail_skill_retry_hint')}</span>{' '}
      <button
        type="button"
        aria-describedby={hintId}
        className="rounded-sm font-medium underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        onClick={() => {
          setRequested(true);
          retry.onRetry(skillId);
        }}
      >
        {localize('com_ui_guardrail_retry_without_skill')}
      </button>
    </p>
  );
}

/**
 * A policy refusal or unavailable safety check. One compact paragraph holds the outcome, the
 * report sentence and its privacy reminder; the validated, allowlisted metadata is in a
 * native disclosure, which keeps keyboard and screen-reader expanded-state behavior. Response
 * timing is shown by the processing-time footer, so it is not repeated here.
 */
export default function GuardrailErrorContent({
  message,
  details,
  skillRetry,
}: {
  message: TranslationKeys;
  details?: GuardrailErrorDetails;
  skillRetry?: GuardrailSkillRetryState;
}) {
  const localize = useLocalize();
  const skillId = flaggedSkillId(message, details);
  // A skill's content, not the message, was flagged: rephrasing advice would mislead, while a
  // harm refusal keeps its safety wording and gains the neutral origin sentence.
  const blockedOutput =
    skillId && message === 'com_error_guardrail_blocked'
      ? 'com_error_guardrail_blocked_skill'
      : blockedMessage(message, details);
  const hint = skillId ? 'com_error_guardrail_skill_origin' : historyHint(message, details);
  const isPolicyBlock = skillId != null || policyMessages.includes(blockedOutput);
  const review = isPolicyBlock ? details?.guardrailReview?.decision : undefined;

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-medium">{localize(blockedOutput)}</span>
          {hint && (
            <>
              {' '}
              <span>{localize(hint)}</span>
            </>
          )}
          {review && (
            <>
              {' '}
              <span data-testid="guardrail-review-outcome" data-decision={review}>
                {localize(reviewSentences[review])}
              </span>
            </>
          )}
          <GuardrailReportAction
            kind={isPolicyBlock ? 'false_positive' : 'problem'}
            details={details}
          />
        </p>
      </div>
      {skillId && <GuardrailSkillRetry skillId={skillId} retry={skillRetry} />}
      {details && (
        <details className="text-xs">
          <summary className="w-fit cursor-pointer underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary">
            {localize('com_error_guardrail_details')}
          </summary>
          <dl className="mt-2 space-y-1">
            {details.failureReason && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_failure')}</dt>
                <dd>{localize(failureLabels[details.failureReason])}</dd>
              </div>
            )}
            {details.httpStatus && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_http_status')}</dt>
                <dd>{details.httpStatus}</dd>
              </div>
            )}
            {details.ruleIds.length > 0 && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_policy')}</dt>
                <dd>
                  {details.ruleIds
                    .map((rule) =>
                      // Flagged skill text is not the person's attempt to bypass anything.
                      localize(
                        skillId && rule === 'jailbreak'
                          ? 'com_error_guardrail_rule_jailbreak_skill'
                          : ruleLabels[rule],
                      ),
                    )
                    .join(', ')}
                </dd>
              </div>
            )}
            {details.detectors && details.detectors.length > 0 && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_detected')}</dt>
                <dd>
                  {details.detectors
                    .map((detector) => localize(detectorLabels[detector]))
                    .join(', ')}
                </dd>
              </div>
            )}
            {review && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_review')}</dt>
                <dd>{localize(reviewLabels[review])}</dd>
              </div>
            )}
            {details.stage && (
              <div>
                <dt className="font-medium">{localize('com_error_guardrail_stage')}</dt>
                <dd>{localize(stageLabels[details.stage])}</dd>
              </div>
            )}
            <div>
              <dt className="font-medium">{localize('com_error_guardrail_reference')}</dt>
              <dd className="break-all">{details.errorId}</dd>
            </div>
          </dl>
        </details>
      )}
    </div>
  );
}
