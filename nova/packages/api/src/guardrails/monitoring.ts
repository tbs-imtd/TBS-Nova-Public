import { logger } from '@librechat/data-schemas';
import type { GuardrailBlockRecord } from '@librechat/data-schemas';
import type { GuardrailContext } from './client';
import type { GuardrailError } from './errors';

let saveBlock: ((record: GuardrailBlockRecord) => Promise<void>) | undefined;

function writeFailed(reason: 'unconfigured' | 'storage' | 'indexes'): void {
  try {
    logger.warn(`guardrails.monitoring.write_failed reason=${reason}`);
  } catch {
    // A logging transport failure must also preserve the original safety refusal.
  }
}

/** Configured after Mongo connects; separate from the Security audit destination. */
export function configureGuardrailMonitoring(save: typeof saveBlock): void {
  saveBlock = save;
}

/** Disable this optional projection when its deduplication/expiry indexes cannot be ensured. */
export async function initializeGuardrailMonitoring(
  ensureIndexes: () => Promise<void>,
  save: NonNullable<typeof saveBlock>,
): Promise<void> {
  configureGuardrailMonitoring(undefined);
  try {
    await ensureIndexes();
    configureGuardrailMonitoring(save);
  } catch {
    writeFailed('indexes');
  }
}

export async function recordGuardrailBlock(
  context: GuardrailContext,
  failure: GuardrailError,
): Promise<void> {
  if (!['guardrail_blocked', 'guardrail_harm'].includes(failure.code)) {
    return;
  }
  const rules = [...new Set(failure.guardrail.ruleIds)];
  if (rules.length === 0 && failure.guardrail.reason !== 'azure_content_filter') {
    return;
  }
  if (!saveBlock) {
    writeFailed('unconfigured');
    return;
  }
  try {
    // Enumerate fields: never spread a context, request, verdict or error into storage.
    await saveBlock({
      tenantId: context.tenant_id,
      eventId: failure.guardrail.errorId,
      userId: context.actor_id,
      occurredAt: new Date(failure.guardrail.occurredAt ?? new Date().toISOString()),
      rules: rules.length > 0 ? rules : ['azure_content_filter'],
    });
  } catch {
    // Monitoring failure must neither allow a refused operation nor leak a DB diagnostic.
    writeFailed('storage');
  }
}
