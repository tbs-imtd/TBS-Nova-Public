import type { TAgentsEndpoint } from 'librechat-data-provider';
import { AGENT_DRAFT_V1_MAX_RECURSION_LIMIT } from 'librechat-data-provider';

const DEFAULT_RECURSION_LIMIT = 50;

/**
 * `configurable` key carrying the run's resolved recursion limit to the tool handler. AgentClient
 * sets it under this literal name (it cannot import this constant without a package rebuild).
 */
export const STEP_LIMIT_CONFIGURABLE_KEY = 'nova_step_limit';
/** Share of the step limit after which the model is told, once, to finish. */
export const STEP_BUDGET_NOTE_RATIO = 0.7;
export const STEP_BUDGET_NOTE_PREFIX = '[step-budget] ';

/**
 * Builds the one-time note that tells the model its turn is close to the step limit, or null
 * before ~70% of the limit is used.
 *
 * LangGraph counts every node run as a step: a model call is one step and the tool batch it
 * requests is the next, and a model call past the limit is refused with no answer at all. So
 * after the tool batch at `step`, a further tool round still leaves room for the final answer
 * only while its tool step stays below the limit: floor((limit - 1 - step) / 2) rounds remain.
 */
export function buildStepBudgetNote(step: unknown, limit: unknown): string | null {
  if (
    typeof step !== 'number' ||
    typeof limit !== 'number' ||
    !Number.isInteger(step) ||
    !Number.isInteger(limit) ||
    limit <= 0 ||
    step < Math.ceil(limit * STEP_BUDGET_NOTE_RATIO)
  ) {
    return null;
  }
  const remaining = Math.max(0, Math.floor((limit - 1 - step) / 2));
  if (remaining === 0) {
    return (
      `${STEP_BUDGET_NOTE_PREFIX}This turn has reached its step limit. Do not call any more ` +
      'tools: write the final answer now, say what is finished and what is not, and name any ' +
      'generated file that is not published.'
    );
  }
  return (
    `${STEP_BUDGET_NOTE_PREFIX}This turn has used about ${Math.round((step / limit) * 100)}% ` +
    `of its step limit: about ${remaining} more tool-call ` +
    `${remaining === 1 ? 'round remains' : 'rounds remain'} before it stops. ` +
    'Finish the deliverable now: complete it, call publish_artifact for the finished file, ' +
    'then write the final answer. Do not start optional work.'
  );
}

/**
 * Resolves the effective recursion limit for an agent run via a 3-step cascade:
 * 1. YAML endpoint config default (falls back to 50)
 * 2. Per-agent DB override (if set and positive), capped at the custom-agent maximum
 * 3. Global max cap from YAML (if set and positive)
 */
export function resolveRecursionLimit(
  agentsEConfig: TAgentsEndpoint | undefined,
  agent: { recursion_limit?: number } | undefined,
): number {
  let limit = agentsEConfig?.recursionLimit ?? DEFAULT_RECURSION_LIMIT;

  if (typeof agent?.recursion_limit === 'number' && agent.recursion_limit > 0) {
    limit = Math.min(agent.recursion_limit, AGENT_DRAFT_V1_MAX_RECURSION_LIMIT);
  }

  if (
    typeof agentsEConfig?.maxRecursionLimit === 'number' &&
    agentsEConfig.maxRecursionLimit > 0 &&
    limit > agentsEConfig.maxRecursionLimit
  ) {
    limit = agentsEConfig.maxRecursionLimit;
  }

  return limit;
}
