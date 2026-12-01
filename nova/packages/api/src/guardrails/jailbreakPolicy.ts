import { z } from 'zod';
import { logger } from '@librechat/data-schemas';
import { GuardrailError } from './errors';

/**
 * Where an Azure AI Content Safety Prompt Shields detection blocks, set per classification by an
 * administrator in the Admin Center (`ProtectedBConfig.jailbreakPolicy`). Prompt Shields returns
 * only a binary `attackDetected`, so this is an enforcement scope, not a severity threshold:
 *
 * - `standard` (default): the enforcement Nova had before the setting existed. A detection blocks
 *   as `jailbreak`, except in the calls to and results of the sandboxed skill and Bash tools when
 *   the deployment labels them (`GUARDRAILS_SANDBOX_TOOL_ATTACKS=alert`), where it only alerts.
 * - `strict`: those sandboxed tool detections block too.
 *
 * Nothing blocks less than `standard`. The Foundry and local evaluators already block jailbreak
 * findings in every source, so the setting changes nothing there.
 */
export const GUARDRAIL_JAILBREAK_POLICIES = ['standard', 'strict'] as const;
export type GuardrailJailbreakPolicy = (typeof GUARDRAIL_JAILBREAK_POLICIES)[number];

export const guardrailJailbreakPolicySchema = z.enum(GUARDRAIL_JAILBREAK_POLICIES);

export type JailbreakPolicyClassification = 'unclassified' | 'protected_b';

/** Classifications stored with an invalid value already logged by this process. */
const loggedInvalid = new Set<JailbreakPolicyClassification>();

/**
 * The policy the guardrail service receives for a request of `classification`, from the stored
 * Admin Center setting. A missing classification, or one stored with any value other than
 * `standard` or `strict`, resolves to `standard`, the enforcement in force before the setting
 * existed: an invalid value can never weaken enforcement below it. Invalid values are logged once
 * per process per classification with fixed names only; the stored value is never logged.
 */
export function guardrailJailbreakPolicy(
  stored: unknown,
  classification: JailbreakPolicyClassification,
): GuardrailJailbreakPolicy {
  const value =
    stored != null && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)[classification]
      : undefined;
  const parsed = guardrailJailbreakPolicySchema.safeParse(value);
  if (parsed.success || value == null) {
    loggedInvalid.delete(classification);
    return parsed.success ? parsed.data : 'standard';
  }
  if (!loggedInvalid.has(classification)) {
    loggedInvalid.add(classification);
    logger.warn(
      `guardrails.jailbreak_policy.invalid classification=${classification} resolved=standard`,
    );
  }
  return 'standard';
}

type JailbreakPolicySupport = (signal?: AbortSignal) => Promise<boolean>;

let support: JailbreakPolicySupport | undefined;

/**
 * Registered by the incremental service module, which owns the capabilities request, so the
 * client never imports it. Reports whether the deployed service accepts `jailbreak_policy`.
 */
export function registerGuardrailJailbreakPolicySupport(check: JailbreakPolicySupport): void {
  support = check;
}

/**
 * Refuses a `strict` request unless the deployed service advertises `jailbreak_policy`. An older
 * service would refuse the field anyway; this names the cause and guarantees that `strict` is
 * never silently decided as `standard`. A failed capabilities read, or no registered check, also
 * fails closed. `standard` needs no check: it is what every service applies without the field.
 */
export async function assertGuardrailJailbreakPolicySupported(
  policy: GuardrailJailbreakPolicy | undefined,
  signal?: AbortSignal,
): Promise<void> {
  if (policy !== 'strict') {
    return;
  }
  let supported = false;
  try {
    supported = support != null && (await support(signal));
  } catch {
    supported = false;
  }
  if (!supported) {
    logger.error('guardrails.jailbreak_policy.rejected reason=service_unsupported policy=strict');
    throw new GuardrailError();
  }
}
