import { logger } from '@librechat/data-schemas';
import { guardrailIncrementalSettings } from './settings';
import { guardrailCapabilities } from './service';
import { guardrailsDeploymentEnabled } from '../client';

/**
 * Validates the guardrail settings when the server starts, so an operator sees the cause once,
 * at startup, rather than as a generic refusal on every chat. An invalid or missing setting
 * stops startup; the setting is named, never its value. The service's capabilities are checked
 * too, but only reported: the service may start after Nova, and every request that needs them
 * still fails closed until they match.
 */
export async function checkGuardrailStartup(): Promise<void> {
  if (!guardrailsDeploymentEnabled()) {
    return;
  }
  if (process.env.GUARDRAILS_CONTEXT_STRATEGY != null) {
    // Retired; any value, `whole` included, is ignored. Named only, never its value.
    logger.warn('guardrails.startup retired_setting=GUARDRAILS_CONTEXT_STRATEGY effect=none');
  }
  try {
    guardrailIncrementalSettings();
  } catch {
    // settings.ts has logged the setting's name.
    throw new Error(
      'Invalid guardrail configuration. Enabled guardrails need a dedicated ' +
        'GUARDRAILS_LEDGER_SECRET of at least 32 characters, different from ' +
        'GUARDRAILS_SERVICE_TOKEN, and valid GUARDRAILS_INCREMENTAL_* bounds. ' +
        'See docs/NEMO_GUARDRAILS.md.',
    );
  }
  try {
    const capabilities = await guardrailCapabilities(AbortSignal.timeout(10_000));
    const { unclassified, protected_b: protectedB } = capabilities.profiles;
    logger.info(
      `guardrails.startup service=ready safety_provider=${capabilities.safety_provider} unclassified_model=${unclassified.model} unclassified_model_version=${unclassified.model_version} unclassified_reasoning_effort=${unclassified.reasoning_effort} protected_b_model=${protectedB.model} protected_b_model_version=${protectedB.model_version} protected_b_reasoning_effort=${protectedB.reasoning_effort} fingerprint=${capabilities.fingerprint}`,
    );
  } catch {
    logger.warn(
      'guardrails.startup service=not_ready action="the guardrail service must run a version with /v1/capabilities and GUARDRAILS_ATTESTATION_SECRET set; contexts larger than one evaluation fail closed until it does"',
    );
  }
}
