import { logger } from '@librechat/data-schemas';
import { EModelEndpoint, Providers } from 'librechat-data-provider';
import type {
  TCustomConfig,
  TResponseUsage,
  TTokenUsageEvent,
  TContextUsageEvent,
  TTransactionsConfig,
} from 'librechat-data-provider';
import type { BillingPolicy } from '@librechat/data-schemas';
import type { TransactionAttribution } from '@librechat/data-schemas';
import type {
  StructuredTokenUsage,
  BulkWriteDeps,
  PreparedEntry,
  TxMetadata,
  TokenUsage,
  PricingFns,
} from './transactions';
import type { UsageMetadata } from '~/stream/interfaces/IJobStore';
import type { EndpointTokenConfig } from '~/types/tokens';
import {
  prepareStructuredTokenSpend,
  bulkWriteTransactions,
  prepareTokenSpend,
} from './transactions';

type SpendTokensFn = (txData: TxMetadata, tokenUsage: TokenUsage) => Promise<unknown>;
type SpendStructuredTokensFn = (
  txData: TxMetadata,
  tokenUsage: StructuredTokenUsage,
) => Promise<unknown>;

/** Structural mirror of the agents SDK event to support compatible SDK releases. */
export interface SubagentUsageEvent {
  usage: UsageMetadata;
  model?: string;
  provider?: string;
  subagentType: string;
  subagentRunId: string;
  subagentAgentId: string;
  runId: string;
}

/**
 * Collects child-run model usage exactly once into the host turn's billing array.
 * Child graphs execute outside the parent's stream event loop, so this does not
 * overlap with ModelEndHandler collection. The child agent tag preserves its
 * endpoint pricing while the host's record call supplies tenant attribution.
 */
export function createSubagentUsageSink(
  collectedUsage: UsageMetadata[],
): (event: SubagentUsageEvent) => void {
  if (!Array.isArray(collectedUsage)) {
    throw new Error('collectedUsage must be an array');
  }
  return ({ usage, model, provider, subagentAgentId }) => {
    collectedUsage.push({
      ...usage,
      ...(model ? { model } : {}),
      ...(provider ? { provider } : {}),
      usage_type: 'subagent',
      agentId: subagentAgentId,
    });
  };
}

export interface OpenAIResponsesUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  input_tokens_details?: {
    cached_tokens?: number;
    /**
     * Azure/OpenAI cache-write tokens. Reported on Standard deployments only
     * (PTU-M omits it). Billed at the cache-write rate — see `splitUsage`.
     */
    cache_write_tokens?: number;
  };
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
}

export interface OpenAIResponsesUsageContext {
  model?: string;
  endpoint?: string;
  provider?: string;
}

function getNonNegativeUsageValue(value: number | undefined): number | undefined {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : undefined;
}

/** Converts an OpenAI Responses usage payload into Nova's provider-neutral accounting shape. */
export function normalizeOpenAIResponsesUsage(
  usage: OpenAIResponsesUsage | null | undefined,
  context: OpenAIResponsesUsageContext = {},
): UsageMetadata | undefined {
  if (usage == null || typeof usage !== 'object') {
    return;
  }

  const inputTokens = getNonNegativeUsageValue(usage.input_tokens);
  const outputTokens = getNonNegativeUsageValue(usage.output_tokens);
  if (inputTokens == null || outputTokens == null) {
    return;
  }

  const cachedTokens = getNonNegativeUsageValue(usage.input_tokens_details?.cached_tokens);
  const reasoningTokens = getNonNegativeUsageValue(usage.output_tokens_details?.reasoning_tokens);
  if (
    (usage.input_tokens_details?.cached_tokens != null && cachedTokens == null) ||
    (usage.output_tokens_details?.reasoning_tokens != null && reasoningTokens == null) ||
    (cachedTokens != null && cachedTokens > inputTokens) ||
    (reasoningTokens != null && reasoningTokens > outputTokens)
  ) {
    return;
  }

  const reportedTotal = getNonNegativeUsageValue(usage.total_tokens);
  if (usage.total_tokens != null && reportedTotal == null) {
    return;
  }

  /**
   * A malformed value is dropped rather than invalidating the whole usage
   * payload; the tokens then stay inside `inputOnly` and are billed at the
   * plain input rate, which is the conservative outcome.
   */
  const cacheWriteTokens = getNonNegativeUsageValue(usage.input_tokens_details?.cache_write_tokens);
  const inputTokenDetails = {
    ...(cachedTokens != null ? { cache_read: cachedTokens } : {}),
    ...(cacheWriteTokens != null ? { cache_write: cacheWriteTokens } : {}),
  };

  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: reportedTotal ?? inputTokens + outputTokens,
    ...(context.model ? { model: context.model } : {}),
    ...(context.endpoint ? { endpoint: context.endpoint } : {}),
    ...(context.provider ? { provider: context.provider } : {}),
    ...(Object.keys(inputTokenDetails).length > 0
      ? { input_token_details: inputTokenDetails }
      : {}),
    ...(reasoningTokens != null ? { output_token_details: { reasoning: reasoningTokens } } : {}),
  };
}

/**
 * Providers whose `usage_metadata.input_tokens` ALREADY INCLUDES cached tokens
 * (i.e. `input_token_details.cache_*` is a subset, not an additional charge):
 *
 *   - Google / Vertex AI: `input_tokens` = `promptTokenCount` (includes `cachedContentTokenCount`)
 *   - OpenAI / Azure OpenAI: `input_tokens` = `prompt_tokens` (includes `prompt_tokens_details.cached_tokens`)
 *   - Anthropic: native usage metadata reports cache creation/read as subsets of `input_tokens`
 *   - xAI, DeepSeek, OpenRouter, Moonshot: extend `ChatOpenAI`, same semantics
 *
 * Bedrock keeps cache values separate from `input_tokens`, so they must be added
 * back to compute the total prompt size. Unclassified providers retain that
 * historical additive default.
 */
const SUBSET_PROVIDERS: ReadonlySet<string> = new Set([
  Providers.OPENAI,
  Providers.AZURE,
  Providers.GOOGLE,
  Providers.VERTEXAI,
  Providers.ANTHROPIC,
  Providers.XAI,
  Providers.DEEPSEEK,
  Providers.OPENROUTER,
  Providers.MOONSHOT,
]);

function inputTokensIncludesCache(provider?: string): boolean {
  return provider != null && SUBSET_PROVIDERS.has(provider);
}

function resolveBillingProvider(
  usageProvider?: string,
  fallbackProvider?: string,
): string | undefined {
  if (fallbackProvider === EModelEndpoint.azureOpenAI && usageProvider === Providers.OPENAI) {
    return fallbackProvider;
  }

  return usageProvider ?? fallbackProvider;
}

function isUsageCoveredByBillingPolicy(
  usage: UsageMetadata,
  model: string | undefined,
  provider: string | undefined,
  billingPolicy: BillingPolicy | undefined,
): boolean {
  if (!billingPolicy) {
    return false;
  }

  if (billingPolicy.source !== 'model_policy') {
    return true;
  }

  if (usage.usage_type === 'summarization') {
    return false;
  }

  const separatorIndex = billingPolicy.modelId?.indexOf(':') ?? -1;
  const policyProvider =
    separatorIndex === -1 ? undefined : billingPolicy.modelId?.slice(0, separatorIndex);
  const policyModel =
    separatorIndex === -1 ? undefined : billingPolicy.modelId?.slice(separatorIndex + 1);
  const requestProvider = resolveBillingProvider(undefined, provider) ?? policyProvider;
  const usageProvider = resolveBillingProvider(usage.provider, requestProvider);

  return (
    policyProvider != null &&
    policyModel != null &&
    requestProvider === policyProvider &&
    usageProvider === policyProvider &&
    model === policyModel &&
    (usage.model == null || usage.model === policyModel)
  );
}

/**
 * Resolves `completionTokens` for billing, repairing providers whose
 * `usage_metadata.output_tokens` undercounts.
 *
 * The documented `UsageMetadata` contract (`@langchain/core`) is
 * `total_tokens === input_tokens + output_tokens`. Compliant providers
 * (OpenAI, Anthropic, Google API via agents' `CustomChatGoogleGenerativeAI`)
 * include any reasoning/thinking tokens inside `output_tokens` already,
 * so the invariant holds.
 *
 * Vertex AI Gemini through `@langchain/google-common`'s streaming path
 * emits `output_tokens = candidatesTokenCount` and drops `thoughtsTokenCount`,
 * leaving `total - input > output`. When that gap shows up we use the
 * invariant to recover the correct billable output (`total - input`).
 * Compliant providers have a zero gap, so this is a no-op for them.
 *
 * Tracked in: https://github.com/danny-avila/LibreChat/issues/13006
 */
function resolveCompletionTokens(usage: UsageMetadata): number {
  const output = Number(usage.output_tokens) || 0;
  const total = Number(usage.total_tokens) || 0;
  const input = Number(usage.input_tokens) || 0;
  if (total > input + output) {
    return total - input;
  }
  return output;
}

interface SplitUsage {
  /** Non-cached input portion — what gets billed at the standard input rate */
  inputOnly: number;
  cacheCreation: number;
  cacheRead: number;
  /** Total prompt tokens including cached portion */
  totalInput: number;
  /** Output tokens for billing (includes reasoning when omitted from `output_tokens`) */
  completion: number;
  /**
   * Provider-reported cache-write tokens, `null` when not reported.
   * Reporting-only mirror of what the provider said. For providers whose
   * `input_tokens` already contains the write (Azure/OpenAI
   * `prompt_tokens_details.cache_write_tokens`) the same count is carved out of
   * `inputOnly` into `cacheCreation` so it is billed at the cache-write rate;
   * this field stays untouched so attribution keeps reporting the raw value.
   */
  cacheWrite: number | null;
  /**
   * Provider-reported reasoning tokens, `null` when not reported. Already
   * folded into `completion` for billing; surfaced separately for reporting.
   */
  reasoning: number | null;
}

/** Reads an optional provider-reported token count without inventing a zero. */
function optionalTokenCount(...values: unknown[]): number | null {
  for (const value of values) {
    if (value == null) {
      continue;
    }
    const count = Number(value);
    if (Number.isFinite(count) && count >= 0) {
      return count;
    }
  }
  return null;
}

function splitUsage(usage: UsageMetadata): SplitUsage {
  const cacheCreation =
    Number(usage.input_token_details?.cache_creation) ||
    Number(usage.cache_creation_input_tokens) ||
    0;
  const cacheRead =
    Number(usage.input_token_details?.cache_read) || Number(usage.cache_read_input_tokens) || 0;
  const rawInput = Number(usage.input_tokens) || 0;
  const completion = resolveCompletionTokens(usage);
  const cacheWrite = optionalTokenCount(usage.input_token_details?.cache_write);
  const reasoning = optionalTokenCount(usage.output_token_details?.reasoning);
  if (inputTokensIncludesCache(usage.provider)) {
    /**
     * Anthropic/Bedrock name their write tokens `cache_creation`; OpenAI-compatible
     * providers report the same thing as `cache_write` inside `input_tokens`.
     * Both must land in `cacheCreation` so `spendStructuredTokens` charges them at
     * the cache-write rate (Azure bills GPT-5.6 writes at 1.25x input) instead of
     * the plain input rate. `cache_creation` wins when a provider reports both.
     *
     * The clamp keeps `inputOnly + cacheRead + cacheCreation === rawInput`: since
     * this provider's `input_tokens` is the whole prompt, an over-reported write
     * count must never inflate the billed total.
     */
    const billableCacheCreation = Math.max(
      0,
      Math.min(cacheCreation || cacheWrite || 0, rawInput - cacheRead),
    );
    return {
      inputOnly: Math.max(0, rawInput - billableCacheCreation - cacheRead),
      cacheCreation: billableCacheCreation,
      cacheRead,
      totalInput: rawInput,
      completion,
      cacheWrite,
      reasoning,
    };
  }
  return {
    inputOnly: rawInput,
    cacheCreation,
    cacheRead,
    totalInput: rawInput + cacheCreation + cacheRead,
    completion,
    cacheWrite,
    reasoning,
  };
}

/**
 * Assembles the persisted per-call attribution: what the
 * `chat_model_start` handler measured, plus the token counts only the
 * provider's response can supply. Returns `undefined` when nothing was
 * observed, so transactions outside the agent graph stay untouched.
 */
function buildTransactionAttribution(
  usage: UsageMetadata,
  split: SplitUsage,
): TransactionAttribution | undefined {
  const observed = usage.attribution;
  if (observed == null && split.cacheWrite == null && split.reasoning == null) {
    return;
  }
  return {
    /** `-1` marks a call the graph never observed (non-agent usage paths). */
    iteration: observed?.iteration ?? -1,
    triggeringTools: observed?.triggeringTools ?? [],
    inputBytes: observed?.inputBytes ?? {
      system: 0,
      tools: 0,
      skills: 0,
      history: 0,
      total: 0,
    },
    cacheWriteTokens: split.cacheWrite,
    reasoningTokens: split.reasoning,
  };
}

/** Uses the billing split for response events, including provider-specific cache-write bounds. */
export function getUsageInputTokenDetails(
  usage: UsageMetadata,
): TTokenUsageEvent['input_token_details'] {
  if (
    usage.input_token_details?.cache_creation == null &&
    usage.cache_creation_input_tokens == null &&
    usage.input_token_details?.cache_write == null &&
    usage.input_token_details?.cache_read == null &&
    usage.cache_read_input_tokens == null
  ) {
    return;
  }
  const { cacheCreation, cacheRead } = splitUsage(usage);
  return { cache_creation: cacheCreation, cache_read: cacheRead };
}

/** Computes the authoritative USD cost using the same pricing path as balance charging. */
export function computeUsageCostUSD(
  usage: UsageMetadata,
  pricing: PricingFns,
  endpointTokenConfig?: EndpointTokenConfig,
): number {
  const { inputOnly, cacheCreation, cacheRead, completion } = splitUsage(usage);
  const txData: TxMetadata = {
    user: '',
    context: 'message',
    conversationId: '',
    model: usage.model,
    endpointTokenConfig,
  };
  const entries =
    cacheCreation > 0 || cacheRead > 0
      ? prepareStructuredTokenSpend(
          txData,
          {
            promptTokens: { input: inputOnly, write: cacheCreation, read: cacheRead },
            completionTokens: completion,
          },
          pricing,
        )
      : prepareTokenSpend(
          txData,
          { promptTokens: inputOnly, completionTokens: completion },
          pricing,
        );
  const credits = entries.reduce((sum, entry) => sum + Math.abs(entry.tokenValue), 0);
  return credits / 1e6;
}

function normalizeEventUnits(event: TTokenUsageEvent): {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
} {
  const rawInput = event.input_tokens ?? 0;
  const rawOutput = event.output_tokens ?? 0;
  const total = event.total_tokens ?? 0;
  const cacheWrite = event.input_token_details?.cache_creation ?? 0;
  const cacheRead = event.input_token_details?.cache_read ?? 0;
  const includesCache =
    event.provider != null
      ? inputTokensIncludesCache(event.provider)
      : cacheWrite + cacheRead <= rawInput;
  const cacheAdjustment = includesCache ? 0 : cacheRead + cacheWrite;
  const output =
    total > rawInput + rawOutput + cacheAdjustment ? total - rawInput - cacheAdjustment : rawOutput;
  return {
    input: includesCache ? Math.max(0, rawInput - cacheRead - cacheWrite) : rawInput,
    output,
    cacheWrite,
    cacheRead,
  };
}

/** Aggregates emitted per-call usage into the response metadata display units. */
export function aggregateEmittedUsage(
  events: ReadonlyArray<TTokenUsageEvent>,
): TResponseUsage | null {
  if (events.length === 0) {
    return null;
  }
  let input = 0;
  let output = 0;
  let cacheWrite = 0;
  let cacheRead = 0;
  let cost = 0;
  let allHaveCost = true;
  for (const event of events) {
    const units = normalizeEventUnits(event);
    input += units.input;
    output += units.output;
    cacheWrite += units.cacheWrite;
    cacheRead += units.cacheRead;
    if (event.cost != null) {
      cost += event.cost;
    } else {
      allHaveCost = false;
    }
  }
  const rollup: TResponseUsage = { input, output, cacheWrite, cacheRead };
  if (allHaveCost) {
    rollup.cost = cost;
  }
  return rollup;
}

function finalCallOutputTokens(events: ReadonlyArray<TTokenUsageEvent>, runId?: string): number {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.usage_type != null) {
      continue;
    }
    if (runId != null && event.runId != null && event.runId !== runId) {
      continue;
    }
    return normalizeEventUnits(event).output;
  }
  return 0;
}

/** Trims a live snapshot for persistence and records only its final call output delta. */
export function buildPersistedContextUsage(
  snapshot: TContextUsageEvent,
  usageEvents: ReadonlyArray<TTokenUsageEvent> = [],
): TContextUsageEvent {
  const { breakdown } = snapshot;
  const completedOutputTokens = finalCallOutputTokens(usageEvents, snapshot.runId);
  let toolTokenCounts = breakdown.toolTokenCounts;
  if (toolTokenCounts != null) {
    const trimmed: Record<string, number> = {};
    for (const [name, count] of Object.entries(toolTokenCounts)) {
      if (count > 0) {
        trimmed[name] = count;
      }
    }
    toolTokenCounts = Object.keys(trimmed).length > 0 ? trimmed : undefined;
  }
  return {
    ...snapshot,
    breakdown: { ...breakdown, toolTokenCounts },
    ...(completedOutputTokens > 0 && { completedOutputTokens }),
  };
}

/** Returns output already present in the latest snapshot so callers avoid double counting. */
export function priorRunOutputTokens(
  events: ReadonlyArray<TTokenUsageEvent>,
  beforeIndex: number,
  runId?: string,
): number {
  let total = 0;
  const end = Math.min(beforeIndex, events.length);
  for (let i = 0; i < end; i++) {
    const event = events[i];
    if (event.usage_type != null && event.usage_type !== 'summarization') {
      continue;
    }
    if (runId != null && event.runId != null && event.runId !== runId) {
      continue;
    }
    total += normalizeEventUnits(event).output;
  }
  return total;
}

/** Returns the compacted pre-invoke context marker for summarized turns. */
export function computeSummaryUsedTokens(
  snapshot: TContextUsageEvent | null | undefined,
  priorOutputTokens = 0,
): number | undefined {
  const summaryTokens = snapshot?.breakdown?.summaryTokens ?? 0;
  if (!snapshot || summaryTokens <= 0) {
    return undefined;
  }
  const maxTokens = snapshot.contextBudget ?? snapshot.breakdown.maxContextTokens ?? 0;
  const baseUsed =
    snapshot.remainingContextTokens != null
      ? maxTokens - snapshot.remainingContextTokens
      : (snapshot.effectiveInstructionTokens ?? snapshot.breakdown.instructionTokens ?? 0) +
        summaryTokens +
        (snapshot.breakdown.messageTokens ?? 0);
  const adjusted = baseUsed - Math.max(0, priorOutputTokens);
  return adjusted > 0 ? Math.round(adjusted) : undefined;
}

/** Resolves a producing agent's endpoint config while preserving known built-in configs. */
export function resolveAgentTokenConfig({
  agentId,
  byAgentId,
  fallback,
}: {
  agentId?: string | null;
  byAgentId?: Map<string, EndpointTokenConfig | undefined>;
  fallback?: EndpointTokenConfig;
}): EndpointTokenConfig | undefined {
  if (agentId != null && byAgentId?.has(agentId)) {
    return byAgentId.get(agentId);
  }
  return fallback;
}

export interface RecordUsageDeps {
  spendTokens: SpendTokensFn;
  spendStructuredTokens: SpendStructuredTokensFn;
  pricing?: PricingFns;
  bulkWriteOps?: BulkWriteDeps;
}

export interface RecordUsageParams {
  user: string;
  conversationId: string;
  collectedUsage: UsageMetadata[];
  model?: string;
  endpoint?: string;
  provider?: string;
  agent_id?: string;
  context?: string;
  messageId?: string;
  tenantId?: string;
  balance?: Partial<TCustomConfig['balance']> | null;
  transactions?: Partial<TTransactionsConfig>;
  endpointTokenConfig?: EndpointTokenConfig;
  billingPolicy?: BillingPolicy;
  /** Wait for every transaction write and reject if any charge is not persisted. */
  awaitWrites?: boolean;
}

export interface RecordUsageResult {
  input_tokens: number;
  output_tokens: number;
}

export interface BillableUsage {
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
}

/** Aggregates every non-summarization model call in a single assistant turn for display billing. */
export function aggregateBillableUsage(collectedUsage: UsageMetadata[]): BillableUsage {
  const billableUsage: BillableUsage = {
    input_tokens: 0,
    cached_input_tokens: 0,
    output_tokens: 0,
  };

  for (const usage of collectedUsage) {
    if (usage == null || usage.usage_type === 'summarization') {
      continue;
    }

    const { inputOnly, cacheCreation, cacheRead, completion } = splitUsage(usage);
    billableUsage.input_tokens += inputOnly + cacheCreation;
    billableUsage.cached_input_tokens += cacheRead;
    billableUsage.output_tokens += completion;
  }

  return billableUsage;
}

/**
 * Records token usage for collected LLM calls and spends tokens against balance.
 * This handles both sequential execution (tool calls) and parallel execution (multiple agents).
 *
 * When `pricing` and `bulkWriteOps` deps are provided, prepares all transaction documents
 * in-memory first, then writes them in a single `insertMany` + one `updateBalance` call.
 */
export async function recordCollectedUsage(
  deps: RecordUsageDeps,
  params: RecordUsageParams,
): Promise<RecordUsageResult | undefined> {
  const {
    user,
    model,
    endpoint,
    provider,
    agent_id,
    balance,
    messageId,
    tenantId,
    transactions,
    conversationId,
    collectedUsage,
    endpointTokenConfig,
    billingPolicy,
    awaitWrites = false,
    context = 'message',
  } = params;

  if (!collectedUsage || !collectedUsage.length) {
    return;
  }

  const messageUsages: UsageMetadata[] = [];
  const summarizationUsages: UsageMetadata[] = [];
  for (const usage of collectedUsage) {
    if (usage == null) {
      continue;
    }
    (usage.usage_type === 'summarization' ? summarizationUsages : messageUsages).push(usage);
  }

  const firstUsage = messageUsages[0];
  const input_tokens = firstUsage == null ? 0 : splitUsage(firstUsage).totalInput;

  let total_output_tokens = 0;

  const { pricing, bulkWriteOps } = deps;
  const useBulk = pricing && bulkWriteOps;
  const pendingWrites: Promise<unknown>[] = [];

  const processUsageGroup = (
    usages: UsageMetadata[],
    usageContext: string,
    docs: PreparedEntry[],
  ): void => {
    for (const usage of usages) {
      if (!usage) {
        continue;
      }

      const split = splitUsage(usage);
      const { inputOnly, cacheCreation, cacheRead, completion } = split;
      const usageBillingPolicy = isUsageCoveredByBillingPolicy(
        usage,
        model,
        provider,
        billingPolicy,
      )
        ? billingPolicy
        : undefined;

      total_output_tokens += completion;

      const attribution = buildTransactionAttribution(usage, split);

      const txMetadata: TxMetadata = {
        user,
        balance,
        messageId,
        transactions,
        conversationId,
        endpointTokenConfig,
        context: usageContext,
        endpoint: usage.endpoint ?? endpoint,
        provider: resolveBillingProvider(usage.provider, provider),
        agent_id,
        tenantId,
        ...(usageBillingPolicy && { billingPolicy: usageBillingPolicy }),
        ...(awaitWrites && { throwOnError: true }),
        ...(attribution && { attribution }),
        model: usageBillingPolicy?.source === 'model_policy' ? model : (usage.model ?? model),
      };

      if (attribution) {
        /** Sizes and tool names only — never prompt text or user content. */
        logger.debug('[packages/api #recordCollectedUsage] model call attribution %o', {
          conversationId,
          messageId,
          context: usageContext,
          provider: txMetadata.provider,
          model: txMetadata.model,
          iteration: attribution.iteration,
          triggeringTools: attribution.triggeringTools,
          inputBytes: attribution.inputBytes,
          cacheWriteTokens: attribution.cacheWriteTokens,
          reasoningTokens: attribution.reasoningTokens,
          promptTokens: inputOnly + cacheCreation + cacheRead,
          cachedReadTokens: cacheRead,
          completionTokens: completion,
        });
      }

      if (useBulk) {
        const entries =
          cacheCreation > 0 || cacheRead > 0
            ? prepareStructuredTokenSpend(
                txMetadata,
                {
                  promptTokens: {
                    input: inputOnly,
                    write: cacheCreation,
                    read: cacheRead,
                  },
                  completionTokens: completion,
                },
                pricing,
              )
            : prepareTokenSpend(
                txMetadata,
                {
                  promptTokens: inputOnly,
                  completionTokens: completion,
                },
                pricing,
              );
        docs.push(...entries);
        continue;
      }

      if (cacheCreation > 0 || cacheRead > 0) {
        const spend = deps.spendStructuredTokens(txMetadata, {
          promptTokens: {
            input: inputOnly,
            write: cacheCreation,
            read: cacheRead,
          },
          completionTokens: completion,
        });
        if (awaitWrites) {
          pendingWrites.push(spend);
        } else {
          spend.catch((err) => {
            logger.error(
              `[packages/api #recordCollectedUsage] Error spending structured ${usageContext} tokens`,
              err,
            );
          });
        }
        continue;
      }

      const spend = deps.spendTokens(txMetadata, {
        promptTokens: inputOnly,
        completionTokens: completion,
      });
      if (awaitWrites) {
        pendingWrites.push(spend);
      } else {
        spend.catch((err) => {
          logger.error(
            `[packages/api #recordCollectedUsage] Error spending ${usageContext} tokens`,
            err,
          );
        });
      }
    }
  };

  const allDocs: PreparedEntry[] = [];
  processUsageGroup(messageUsages, context, allDocs);
  processUsageGroup(summarizationUsages, 'summarization', allDocs);
  if (useBulk && allDocs.length > 0) {
    try {
      await bulkWriteTransactions({ user, docs: allDocs }, bulkWriteOps);
    } catch (err) {
      logger.error('[packages/api #recordCollectedUsage] Error in bulk write', err);
      if (awaitWrites) {
        throw err;
      }
    }
  }
  if (awaitWrites && pendingWrites.length > 0) {
    await Promise.all(pendingWrites);
  }

  return {
    input_tokens,
    output_tokens: total_output_tokens,
  };
}
