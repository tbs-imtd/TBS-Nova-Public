// file deepcode ignore HardcodedNonCryptoSecret: No hardcoded secrets
import {
  ViolationTypes,
  ErrorTypes,
  alternateName,
  guardrailErrorDetailsSchema,
} from 'librechat-data-provider';
import type { GuardrailErrorDetails } from 'librechat-data-provider';
import type { GuardrailSkillRetryState } from './GuardrailErrorContent';
import type { LocalizeFunction } from '~/common';
import UsageLimitAdjustmentLink from '~/components/Nav/UsageLimitAdjustmentLink';
import { formatJSON, extractJson, isJson } from '~/utils/json';
import { useLocalize } from '~/hooks';
import GuardrailErrorContent from './GuardrailErrorContent';
import CodeBlock from './CodeBlock';

const localizedErrorPrefix = 'com_error';
const guardrailMessages = {
  guardrail_blocked: 'com_error_guardrail_blocked',
  guardrail_harm: 'com_error_guardrail_harm',
  guardrail_unavailable: 'com_error_guardrail_unavailable',
  guardrail_evaluation_failed: 'com_error_guardrail_evaluation_failed',
} as const;

export function guardrailMessage(text: string) {
  let code = text;
  if (!Object.prototype.hasOwnProperty.call(guardrailMessages, code)) {
    const jsonString = extractJson(text);
    if (!jsonString) {
      return undefined;
    }
    try {
      const error: { code?: string; error?: string; message?: string } | null =
        JSON.parse(jsonString);
      const candidate = error?.code ?? error?.error ?? error?.message;
      if (typeof candidate !== 'string') {
        return undefined;
      }
      code = candidate;
    } catch {
      return undefined;
    }
  }
  return Object.prototype.hasOwnProperty.call(guardrailMessages, code)
    ? guardrailMessages[code as keyof typeof guardrailMessages]
    : undefined;
}

/** Closed, content-free reasons explain failures independently of service availability. */
const guardrailReasonMessages = {
  text_limit: 'com_error_guardrail_text_limit',
  file_withheld: 'com_error_guardrail_file_withheld',
  message_too_large: 'com_error_guardrail_message_too_large',
  azure_content_filter: 'com_error_guardrail_azure_content_filter',
  invalid_evaluator_decision: 'com_error_guardrail_invalid_evaluator_decision',
  provider_unreachable: 'com_error_guardrail_provider_unreachable',
} as const;

function guardrailReasonMessage(
  message: (typeof guardrailMessages)[keyof typeof guardrailMessages],
  reason: GuardrailErrorDetails['reason'],
) {
  return reason != null &&
    [
      'com_error_guardrail_unavailable',
      'com_error_guardrail_evaluation_failed',
      'com_error_guardrail_blocked',
    ].includes(message)
    ? guardrailReasonMessages[reason]
    : message;
}

type TConcurrent = {
  limit: number;
};

type TMessageLimit = {
  max: number;
  windowInMinutes: number;
};

type TTokenBalance = {
  type: ViolationTypes | ErrorTypes;
  balance: number;
  tokenCost: number;
  promptTokens: number;
  prev_count: number;
  violation_count: number;
  date: Date;
  generations?: unknown[];
  limitScope?: 'user' | 'organization';
};

type TExpiredKey = {
  expiredAt: string;
  endpoint: string;
};

type TGenericError = {
  info: string;
};

type TStepLimitReached = {
  unpublishedFiles?: unknown;
};

type TClassificationToolError = {
  classification: 'protected_b' | 'unclassified';
  disallowedTools?: string[];
};

const getCapabilityLabel = (tool: string, localize: LocalizeFunction): string => {
  if (tool === 'execute_code') {
    return localize('com_ui_analyse_data_create_files');
  }
  if (tool === 'web_search') {
    return localize('com_ui_web_search');
  }
  if (tool === 'file_search') {
    return localize('com_ui_attached_files');
  }
  if (tool === 'artifacts') {
    return localize('com_ui_interactive_previews');
  }
  if (tool === 'skills') {
    return localize('com_ui_skills');
  }
  return tool;
};

const errorMessages = {
  [ErrorTypes.MODERATION]: 'com_error_moderation',
  [ErrorTypes.NO_USER_KEY]: 'com_error_no_user_key',
  [ErrorTypes.INVALID_USER_KEY]: 'com_error_invalid_user_key',
  [ErrorTypes.NO_BASE_URL]: 'com_error_no_base_url',
  [ErrorTypes.INVALID_BASE_URL]: 'com_error_invalid_base_url',
  [ErrorTypes.INVALID_ACTION]: `com_error_${ErrorTypes.INVALID_ACTION}`,
  [ErrorTypes.INVALID_REQUEST]: `com_error_${ErrorTypes.INVALID_REQUEST}`,
  [ErrorTypes.REFUSAL]: 'com_error_refusal',
  [ErrorTypes.MISSING_MODEL]: (json: TGenericError, localize: LocalizeFunction) => {
    const { info: endpoint } = json;
    const provider = (alternateName[endpoint ?? ''] as string | undefined) ?? endpoint ?? 'unknown';
    return localize('com_error_missing_model', { 0: provider });
  },
  [ErrorTypes.MODELS_NOT_LOADED]: 'com_error_models_not_loaded',
  [ErrorTypes.ENDPOINT_MODELS_NOT_LOADED]: (json: TGenericError, localize: LocalizeFunction) => {
    const { info: endpoint } = json;
    const provider = (alternateName[endpoint ?? ''] as string | undefined) ?? endpoint ?? 'unknown';
    return localize('com_error_endpoint_models_not_loaded', { 0: provider });
  },
  [ErrorTypes.NO_SYSTEM_MESSAGES]: `com_error_${ErrorTypes.NO_SYSTEM_MESSAGES}`,
  [ErrorTypes.EXPIRED_USER_KEY]: (json: TExpiredKey, localize: LocalizeFunction) => {
    const { expiredAt, endpoint } = json;
    return localize('com_error_expired_user_key', { 0: endpoint, 1: expiredAt });
  },
  [ErrorTypes.INPUT_LENGTH]: (json: TGenericError, localize: LocalizeFunction) => {
    const { info } = json;
    return localize('com_error_input_length', { 0: info });
  },
  [ErrorTypes.INVALID_AGENT_PROVIDER]: (json: TGenericError, localize: LocalizeFunction) => {
    const { info } = json;
    const provider = (alternateName[info] as string | undefined) ?? info;
    return localize('com_error_invalid_agent_provider', { 0: provider });
  },
  [ErrorTypes.GOOGLE_ERROR]: (json: TGenericError) => {
    const { info } = json;
    return info;
  },
  [ErrorTypes.GOOGLE_TOOL_CONFLICT]: 'com_error_google_tool_conflict',
  classification_tool_not_permitted: (
    json: TClassificationToolError,
    localize: LocalizeFunction,
  ) => {
    const classificationKey =
      json.classification === 'protected_b'
        ? 'com_ui_classification_protected_b'
        : 'com_ui_classification_unclassified';
    const capabilities = (json.disallowedTools ?? [])
      .map((tool) => getCapabilityLabel(tool, localize))
      .join(', ');
    return localize('com_error_classification_tools_not_permitted', {
      0: capabilities || localize('com_ui_selected_capabilities'),
      1: localize(classificationKey),
    });
  },
  /** Server-side only (AgentClient, agent step limit); not an `ErrorTypes` member. */
  step_limit_reached: (json: TStepLimitReached, localize: LocalizeFunction) => {
    const files = Array.isArray(json.unpublishedFiles)
      ? json.unpublishedFiles.filter(
          (name): name is string => typeof name === 'string' && name.length > 0,
        )
      : [];
    if (files.length === 0) {
      return localize('com_error_step_limit_reached');
    }
    return localize('com_error_step_limit_reached_unpublished', { 0: files.join(', ') });
  },
  [ErrorTypes.STREAM_EXPIRED]: 'com_error_stream_expired',
  [ErrorTypes.MODEL_IMAGE_INPUT_UNSUPPORTED]: 'com_error_model_image_input_unsupported',
  [ErrorTypes.MODEL_CAPABILITY_CHECK_FAILED]: 'com_error_model_capability_check_failed',
  /** Client-side only (see `useResumableSSE`); not an `ErrorTypes` member. */
  stream_finalize_failed: 'com_error_stream_finalize_failed',
  [ViolationTypes.BAN]:
    'Your account has been temporarily banned due to violations of our service.',
  [ViolationTypes.ILLEGAL_MODEL_REQUEST]: (json: TGenericError, localize: LocalizeFunction) => {
    const { info } = json;
    const [endpoint, model = 'unknown'] = info?.split('|') ?? [];
    const provider = (alternateName[endpoint ?? ''] as string | undefined) ?? endpoint ?? 'unknown';
    return localize('com_error_illegal_model_request', { 0: model, 1: provider });
  },
  invalid_api_key:
    'Invalid API key. Please check your API key and try again. You can do this by clicking on the model logo in the left corner of the textbox and selecting "Set Token" for the current selected endpoint. Thank you for your understanding.',
  insufficient_quota:
    'We apologize for any inconvenience caused. The default API key has reached its limit. To continue using this service, please set up your own API key. You can do this by clicking on the model logo in the left corner of the textbox and selecting "Set Token" for the current selected endpoint. Thank you for your understanding.',
  concurrent: (json: TConcurrent, localize: LocalizeFunction) => {
    const { limit } = json;
    const key = limit > 1 ? 'com_error_concurrent_messages' : 'com_error_concurrent_message';
    return localize(key, { 0: limit });
  },
  message_limit: (json: TMessageLimit, localize: LocalizeFunction) => {
    const { max, windowInMinutes } = json;
    const messageKey = max > 1 ? 'messages' : 'message';
    const minuteKey = windowInMinutes > 1 ? 'minutes' : 'minute';
    return localize(`com_error_message_limit_${messageKey}_${minuteKey}`, {
      0: max,
      1: windowInMinutes,
    });
  },
  token_balance: (json: TTokenBalance, localize: LocalizeFunction) => {
    const { generations, limitScope } = json;
    const message = localize(
      limitScope === 'organization'
        ? 'com_error_monthly_envelope_organization'
        : 'com_error_monthly_envelope_user',
    );
    return (
      <>
        {message}
        {limitScope !== 'organization' && (
          <>
            {' '}
            <UsageLimitAdjustmentLink />
            <span className="mt-1 block text-sm">
              {localize('com_ui_usage_reset_or_free_models')}
            </span>
          </>
        )}
        {generations && (
          <>
            <br />
            <br />
          </>
        )}
        {generations && (
          <CodeBlock
            lang="Generations"
            error={true}
            codeChildren={formatJSON(JSON.stringify(generations))}
          />
        )}
      </>
    );
  },
};

const Error = ({ text, skillRetry }: { text: string; skillRetry?: GuardrailSkillRetryState }) => {
  const localize = useLocalize();
  const jsonString = extractJson(text);
  const directGuardrailMessage = guardrailMessage(text);
  if (directGuardrailMessage) {
    let details: GuardrailErrorDetails | undefined;
    if (jsonString) {
      try {
        const parsed: { guardrail?: unknown } | null = JSON.parse(jsonString);
        const result = guardrailErrorDetailsSchema.safeParse(parsed?.guardrail);
        if (result.success) {
          details = result.data;
        }
      } catch {
        // Legacy and malformed metadata must not expose raw server errors.
      }
    }
    return (
      <GuardrailErrorContent
        message={guardrailReasonMessage(directGuardrailMessage, details?.reason)}
        details={details}
        skillRetry={skillRetry}
      />
    );
  }
  const errorMessage = text.length > 512 && !jsonString ? text.slice(0, 512) + '...' : text;
  const defaultResponse = `Something went wrong. Here's the specific error message we encountered: ${errorMessage}`;

  if (!isJson(jsonString)) {
    return defaultResponse;
  }

  const json = JSON.parse(jsonString);
  const errorKey = json.code || json.type;
  const keyExists = errorKey && errorMessages[errorKey];

  if (keyExists && typeof errorMessages[errorKey] === 'function') {
    return errorMessages[errorKey](json, localize);
  } else if (keyExists && keyExists.startsWith(localizedErrorPrefix)) {
    return localize(errorMessages[errorKey]);
  } else if (keyExists) {
    return errorMessages[errorKey];
  } else {
    return defaultResponse;
  }
};

export default Error;
