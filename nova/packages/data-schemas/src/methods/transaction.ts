import logger from '~/config/winston';
import { EModelEndpoint } from 'librechat-data-provider';
import type { ModelAssignmentKey, ModelCadPricing } from 'librechat-data-provider';
import type { FilterQuery, Model, Types } from 'mongoose';
import type {
  IBalance,
  IBalanceUpdate,
  IModelBillingConfig,
  IModelBillingEntry,
  IMonthlyUsage,
  IUser,
  TransactionData,
} from '~/types';
import type { ITransaction } from '~/schema/transaction';
import { getValueKey } from './tx';
import { CREDITS_PER_CAD } from './currency';

const cancelRate = 1.15;
const DEFAULT_PLUS_QUOTA = 10_000_000;
const DEFAULT_PRO_QUOTA = 50_000_000;
const DEFAULT_PTU_CREDIT_MULTIPLIER = 0.1;
const DEFAULT_SCOPED_ENDPOINTS = [EModelEndpoint.azureOpenAI];
const BILLING_ENDPOINT_ALIASES: Record<string, string> = Object.freeze({
  [EModelEndpoint.assistants]: EModelEndpoint.openAI,
  [EModelEndpoint.azureAssistants]: EModelEndpoint.azureOpenAI,
});
const BILLING_PROVIDER_ALIASES: Record<string, string> = Object.freeze({
  azure: EModelEndpoint.azureOpenAI,
  openai: EModelEndpoint.openAI,
});

const getMonthlyRemaining = (quota: number | null | undefined, usage: number) =>
  quota == null ? null : Math.max(0, quota - usage);

type MultiplierParams = {
  model?: string;
  endpoint?: string;
  valueKey?: string;
  tokenType?: 'prompt' | 'completion' | 'text_prompt' | 'image_prompt';
  inputTokenCount?: number;
  endpointTokenConfig?: Record<string, Record<string, number>>;
};

type CacheMultiplierParams = {
  cacheType?: 'write' | 'read';
  model?: string;
  endpoint?: string;
  endpointTokenConfig?: Record<string, Record<string, number>>;
};

/** Fields read/written by the internal token value calculators */
interface InternalTxDoc {
  valueKey?: string;
  tokenType?: 'prompt' | 'completion' | 'credits' | 'image_generation';
  model?: string;
  endpoint?: string;
  provider?: string;
  endpointTokenConfig?: Record<string, Record<string, number>> | null;
  inputTokenCount?: number;
  rawAmount?: number;
  context?: string;
  rate?: number;
  tokenValue?: number;
  finopsTokenValue?: number;
  userCredits?: number;
  estimatedCadCost?: number;
  pricingSource?: 'legacy' | 'model_policy';
  pricingPolicyVersion?: number;
  pricingCatalogueVersion?: string;
  assignmentRole?: ModelAssignmentKey;
  billingModelId?: string;
  isPtuBacked?: boolean;
  pricingSnapshot?: ModelCadPricing;
  rateDetail?: Record<string, number>;
  inputTokens?: number;
  writeTokens?: number;
  readTokens?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
}

/** Input data for creating a transaction */
export interface TxData {
  user: string | Types.ObjectId;
  conversationId?: string;
  model?: string;
  endpoint?: string;
  provider?: string;
  agent_id?: string;
  context?: string;
  tokenType?: 'prompt' | 'completion' | 'credits' | 'image_generation';
  rawAmount?: number;
  valueKey?: string;
  endpointTokenConfig?: Record<string, Record<string, number>> | null;
  inputTokenCount?: number;
  inputTokens?: number;
  writeTokens?: number;
  readTokens?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
  messageId?: string;
  tenantId?: string;
  balance?: { enabled?: boolean };
  transactions?: { enabled?: boolean };
  billingPolicy?: BillingPolicy;
}

/** Return value from a successful transaction that also updates the balance */
export interface TransactionResult {
  rate: number;
  user: string;
  balance?: number;
  usage?: number;
  remaining?: number | null;
  quota?: number | null;
  monthlyIncrement?: number;
  prompt?: number;
  completion?: number;
  credits?: number;
  rateDetail?: Record<string, number>;
  image_generation_cost?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
  transaction?: ITransaction;
}

export interface BillingPolicy {
  source: 'legacy' | 'model_policy';
  policyVersion: number | null;
  catalogueVersion: string | null;
  assignmentRole?: ModelAssignmentKey;
  modelId?: string;
  pricing?: ModelCadPricing;
  isPtuBacked: boolean;
  userMultiplier: number;
  finopsMultiplier: number;
}

export type ResolveBillingPolicy = (params: {
  endpoint?: string;
  model?: string;
  provider?: string;
  context?: string;
}) => Promise<BillingPolicy | null>;

export type ResolveMonthlyUsageQuota = (params: {
  userId: string | Types.ObjectId;
}) => Promise<{ quota: number | null } | null>;

interface UsageIncrementResult {
  record: IMonthlyUsage | null;
  quota: number | null;
}

const defaultBillingPolicy: BillingPolicy = Object.freeze({
  source: 'legacy',
  policyVersion: null,
  catalogueVersion: null,
  isPtuBacked: false,
  userMultiplier: 1,
  finopsMultiplier: 1,
});

const normalizeSignedZero = (value: number) => (Object.is(value, -0) ? 0 : value);

function normalizeTransactionValues(txn: InternalTxDoc) {
  if (typeof txn.rate === 'number') {
    txn.rate = normalizeSignedZero(txn.rate);
  }
  if (typeof txn.tokenValue === 'number') {
    txn.tokenValue = normalizeSignedZero(txn.tokenValue);
  }
  if (typeof txn.finopsTokenValue === 'number') {
    txn.finopsTokenValue = normalizeSignedZero(txn.finopsTokenValue);
  }
}

function getPolicyTokenRate(billingPolicy: BillingPolicy, tokenType?: string) {
  if (billingPolicy.source !== 'model_policy' || !billingPolicy.pricing) {
    return null;
  }
  return tokenType === 'completion'
    ? billingPolicy.pricing.outputCadPerMillion
    : billingPolicy.pricing.inputCadPerMillion;
}

function getPolicyCacheRate(billingPolicy: BillingPolicy, cacheType: 'write' | 'read') {
  if (billingPolicy.source !== 'model_policy' || !billingPolicy.pricing) {
    return null;
  }
  if (cacheType === 'read') {
    return (
      billingPolicy.pricing.cachedInputCadPerMillion ?? billingPolicy.pricing.inputCadPerMillion
    );
  }
  return billingPolicy.pricing.cacheWriteCadPerMillion ?? billingPolicy.pricing.inputCadPerMillion;
}

function applyBillingAttribution(txn: InternalTxDoc, billingPolicy: BillingPolicy) {
  txn.pricingSource = billingPolicy.source;
  txn.isPtuBacked = billingPolicy.isPtuBacked;
  txn.userCredits = Math.abs(txn.tokenValue ?? 0);
  txn.estimatedCadCost = Math.abs(txn.finopsTokenValue ?? 0) / CREDITS_PER_CAD;

  if (billingPolicy.source !== 'model_policy') {
    return;
  }

  txn.pricingPolicyVersion = billingPolicy.policyVersion ?? undefined;
  txn.pricingCatalogueVersion = billingPolicy.catalogueVersion ?? undefined;
  txn.assignmentRole = billingPolicy.assignmentRole;
  txn.billingModelId = billingPolicy.modelId;
  txn.pricingSnapshot = billingPolicy.pricing;
}

function getCurrentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function getQuotaForAccountType(accountType?: string) {
  const plusQuota = parseInt(process.env.QUOTA_PLUS || `${DEFAULT_PLUS_QUOTA}`, 10);
  const proQuota = parseInt(process.env.QUOTA_PRO || `${DEFAULT_PRO_QUOTA}`, 10);
  return accountType === 'Pro' ? proQuota : plusQuota;
}

function normalizeScopedEndpoints(value?: unknown) {
  if (!Array.isArray(value) || value.length === 0) {
    return [...DEFAULT_SCOPED_ENDPOINTS];
  }

  const endpoints = value.filter(
    (item): item is string => typeof item === 'string' && item.length > 0,
  );
  return endpoints.length > 0 ? endpoints : [...DEFAULT_SCOPED_ENDPOINTS];
}

function normalizeModelKey(value?: unknown) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeBillingModelKey(value?: unknown) {
  const normalizedModel = normalizeModelKey(value);
  if (!normalizedModel) {
    return null;
  }

  return getValueKey(normalizedModel, undefined) ?? normalizedModel;
}

function normalizeBillingEndpoint({
  endpoint,
  provider,
}: {
  endpoint?: string;
  provider?: string;
}) {
  const normalizedProvider = typeof provider === 'string' ? provider.trim() : '';
  const normalizedProviderEndpoint =
    BILLING_PROVIDER_ALIASES[normalizedProvider.toLowerCase()] ?? normalizedProvider;
  const endpointToNormalize =
    endpoint === EModelEndpoint.agents && normalizedProviderEndpoint
      ? normalizedProviderEndpoint
      : endpoint;

  return endpointToNormalize
    ? (BILLING_ENDPOINT_ALIASES[endpointToNormalize] ?? endpointToNormalize)
    : '';
}

function normalizeBillingEntry(entry: IModelBillingEntry | null | undefined) {
  if (!entry) {
    return null;
  }

  const modelKey = normalizeModelKey(entry.modelKey);
  const creditMultiplier = Number(entry.creditMultiplier);

  if (
    !modelKey ||
    !Number.isFinite(creditMultiplier) ||
    creditMultiplier < 0 ||
    creditMultiplier > 1
  ) {
    return null;
  }

  return {
    modelKey,
    creditMultiplier,
  };
}

function normalizeBillingEntries(
  entries: IModelBillingEntry[] | undefined,
  legacyDoc?: Partial<IModelBillingConfig> | null,
) {
  const seen = new Map<string, IModelBillingEntry>();
  const addEntry = (entry: IModelBillingEntry | null | undefined) => {
    const normalizedEntry = normalizeBillingEntry(entry);
    if (!normalizedEntry) {
      return;
    }

    const dedupeKey =
      normalizeBillingModelKey(normalizedEntry.modelKey) ?? normalizedEntry.modelKey;
    seen.set(dedupeKey, normalizedEntry);
  };

  entries?.forEach(addEntry);

  if (seen.size === 0) {
    addEntry({
      modelKey: legacyDoc?.ptuModelKey ?? '',
      creditMultiplier: legacyDoc?.ptuCreditMultiplier ?? DEFAULT_PTU_CREDIT_MULTIPLIER,
    });
  }

  return Array.from(seen.values());
}

export function createTransactionMethods(
  mongoose: typeof import('mongoose'),
  txMethods: {
    getMultiplier: (params: MultiplierParams) => number;
    getCacheMultiplier: (params: CacheMultiplierParams) => number | null;
    resolveBillingPolicy?: ResolveBillingPolicy;
    resolveMonthlyUsageQuota?: ResolveMonthlyUsageQuota;
  },
) {
  function applyCompletionCancelRate(txn: InternalTxDoc) {
    if (!(txn.context && txn.tokenType === 'completion' && txn.context === 'incomplete')) {
      return;
    }

    txn.tokenValue = Math.ceil((txn.tokenValue ?? 0) * cancelRate);
    if (typeof txn.finopsTokenValue === 'number') {
      txn.finopsTokenValue = Math.ceil(txn.finopsTokenValue * cancelRate);
    }
    txn.rate = (txn.rate ?? 0) * cancelRate;
  }

  function calculateTokenValue(txn: InternalTxDoc, billingPolicy: BillingPolicy) {
    if (txn.tokenType === 'credits') {
      txn.rate = 1;
      txn.tokenValue = txn.rawAmount;
      txn.finopsTokenValue = txn.rawAmount;
      return;
    }

    if (!txn.tokenType) {
      txn.rate = 1;
      txn.tokenValue = txn.rawAmount;
      txn.finopsTokenValue = txn.rawAmount;
      return;
    }

    const { valueKey, tokenType, model, endpoint, endpointTokenConfig, inputTokenCount } = txn;
    const policyRate = getPolicyTokenRate(billingPolicy, tokenType);
    const baseMultiplier = Math.abs(
      policyRate ??
        txMethods.getMultiplier({
          valueKey,
          tokenType: tokenType as 'prompt' | 'completion' | undefined,
          model,
          endpoint,
          endpointTokenConfig: endpointTokenConfig ?? undefined,
          inputTokenCount,
        }),
    );
    const userMultiplier = baseMultiplier * billingPolicy.userMultiplier;
    const finopsMultiplier = baseMultiplier * billingPolicy.finopsMultiplier;
    txn.rate = userMultiplier;
    txn.tokenValue = (txn.rawAmount ?? 0) * userMultiplier;
    txn.finopsTokenValue = (txn.rawAmount ?? 0) * finopsMultiplier;
    applyCompletionCancelRate(txn);
    applyBillingAttribution(txn, billingPolicy);
  }

  function calculateImageTokenValue(txn: InternalTxDoc, billingPolicy: BillingPolicy) {
    const { model, endpoint, endpointTokenConfig } = txn;
    const etConfig = endpointTokenConfig ?? undefined;
    const textPromptTokens = Math.abs(txn.textPromptTokens ?? 0);
    const imagePromptTokens = Math.abs(txn.imagePromptTokens ?? 0);
    const completionTokens = Math.abs(txn.completionTokens ?? 0);

    const policyInputRate = getPolicyTokenRate(billingPolicy, 'prompt');
    const policyOutputRate = getPolicyTokenRate(billingPolicy, 'completion');
    const textPromptBaseMultiplier =
      policyInputRate ??
      txMethods.getMultiplier({
        tokenType: 'text_prompt',
        model,
        endpoint,
        endpointTokenConfig: etConfig,
      });
    const imagePromptBaseMultiplier =
      policyInputRate ??
      txMethods.getMultiplier({
        tokenType: 'image_prompt',
        model,
        endpoint,
        endpointTokenConfig: etConfig,
      });
    const completionBaseMultiplier =
      policyOutputRate ??
      txMethods.getMultiplier({
        tokenType: 'completion',
        model,
        endpoint,
        endpointTokenConfig: etConfig,
      });
    const textPromptMultiplier = textPromptBaseMultiplier * billingPolicy.userMultiplier;
    const imagePromptMultiplier = imagePromptBaseMultiplier * billingPolicy.userMultiplier;
    const completionMultiplier = completionBaseMultiplier * billingPolicy.userMultiplier;
    const textPromptFinopsMultiplier = textPromptBaseMultiplier * billingPolicy.finopsMultiplier;
    const imagePromptFinopsMultiplier = imagePromptBaseMultiplier * billingPolicy.finopsMultiplier;
    const completionFinopsMultiplier = completionBaseMultiplier * billingPolicy.finopsMultiplier;

    txn.rateDetail = {
      text_prompt: textPromptMultiplier,
      image_prompt: imagePromptMultiplier,
      completion: completionMultiplier,
    };

    const textPromptCost = textPromptTokens * textPromptMultiplier;
    const imagePromptCost = imagePromptTokens * imagePromptMultiplier;
    const completionCost = completionTokens * completionMultiplier;
    const textPromptFinopsCost = textPromptTokens * textPromptFinopsMultiplier;
    const imagePromptFinopsCost = imagePromptTokens * imagePromptFinopsMultiplier;
    const completionFinopsCost = completionTokens * completionFinopsMultiplier;

    txn.tokenValue = -(textPromptCost + imagePromptCost + completionCost);
    txn.finopsTokenValue = -(textPromptFinopsCost + imagePromptFinopsCost + completionFinopsCost);

    const totalRawTokens = textPromptTokens + imagePromptTokens + completionTokens;
    txn.rawAmount = -totalRawTokens;
    txn.rate =
      totalRawTokens > 0
        ? Math.abs(txn.tokenValue) / totalRawTokens
        : (textPromptMultiplier + imagePromptMultiplier + completionMultiplier) / 3;
    applyBillingAttribution(txn, billingPolicy);
  }

  /** Calculate token value for structured tokens */
  function calculateStructuredTokenValue(txn: InternalTxDoc, billingPolicy: BillingPolicy) {
    if (!txn.tokenType) {
      txn.tokenValue = txn.rawAmount;
      txn.finopsTokenValue = txn.rawAmount;
      return;
    }

    const { model, endpoint, endpointTokenConfig, inputTokenCount } = txn;
    const etConfig = endpointTokenConfig ?? undefined;

    if (txn.tokenType === 'prompt') {
      const inputBaseMultiplier =
        getPolicyTokenRate(billingPolicy, 'prompt') ??
        txMethods.getMultiplier({
          tokenType: 'prompt',
          model,
          endpoint,
          endpointTokenConfig: etConfig,
          inputTokenCount,
        });
      const writeBaseMultiplier =
        getPolicyCacheRate(billingPolicy, 'write') ??
        txMethods.getCacheMultiplier({
          cacheType: 'write',
          model,
          endpoint,
          endpointTokenConfig: etConfig,
        }) ??
        inputBaseMultiplier;
      const readBaseMultiplier =
        getPolicyCacheRate(billingPolicy, 'read') ??
        txMethods.getCacheMultiplier({
          cacheType: 'read',
          model,
          endpoint,
          endpointTokenConfig: etConfig,
        }) ??
        inputBaseMultiplier;
      const inputMultiplier = inputBaseMultiplier * billingPolicy.userMultiplier;
      const writeMultiplier = writeBaseMultiplier * billingPolicy.userMultiplier;
      const readMultiplier = readBaseMultiplier * billingPolicy.userMultiplier;
      const inputFinopsMultiplier = inputBaseMultiplier * billingPolicy.finopsMultiplier;
      const writeFinopsMultiplier = writeBaseMultiplier * billingPolicy.finopsMultiplier;
      const readFinopsMultiplier = readBaseMultiplier * billingPolicy.finopsMultiplier;

      txn.rateDetail = {
        input: inputMultiplier,
        write: writeMultiplier,
        read: readMultiplier,
      };

      const totalPromptTokens =
        Math.abs(txn.inputTokens ?? 0) +
        Math.abs(txn.writeTokens ?? 0) +
        Math.abs(txn.readTokens ?? 0);

      if (totalPromptTokens > 0) {
        txn.rate =
          (Math.abs(inputMultiplier * (txn.inputTokens ?? 0)) +
            Math.abs(writeMultiplier * (txn.writeTokens ?? 0)) +
            Math.abs(readMultiplier * (txn.readTokens ?? 0))) /
          totalPromptTokens;
      } else {
        txn.rate = Math.abs(inputMultiplier);
      }

      txn.tokenValue = -(
        Math.abs(txn.inputTokens ?? 0) * inputMultiplier +
        Math.abs(txn.writeTokens ?? 0) * writeMultiplier +
        Math.abs(txn.readTokens ?? 0) * readMultiplier
      );
      txn.finopsTokenValue = -(
        Math.abs(txn.inputTokens ?? 0) * inputFinopsMultiplier +
        Math.abs(txn.writeTokens ?? 0) * writeFinopsMultiplier +
        Math.abs(txn.readTokens ?? 0) * readFinopsMultiplier
      );

      txn.rawAmount = -totalPromptTokens;
    } else if (txn.tokenType === 'completion') {
      const baseMultiplier =
        getPolicyTokenRate(billingPolicy, txn.tokenType) ??
        txMethods.getMultiplier({
          tokenType: txn.tokenType,
          model,
          endpoint,
          endpointTokenConfig: etConfig,
          inputTokenCount,
        });
      const userMultiplier = baseMultiplier * billingPolicy.userMultiplier;
      const finopsMultiplier = baseMultiplier * billingPolicy.finopsMultiplier;
      txn.rate = Math.abs(userMultiplier);
      txn.tokenValue = -Math.abs(txn.rawAmount ?? 0) * userMultiplier;
      txn.finopsTokenValue = -Math.abs(txn.rawAmount ?? 0) * finopsMultiplier;
      txn.rawAmount = -Math.abs(txn.rawAmount ?? 0);
    }

    if (txn.context && txn.tokenType === 'completion' && txn.context === 'incomplete') {
      applyCompletionCancelRate(txn);
      if (txn.rateDetail) {
        txn.rateDetail = Object.fromEntries(
          Object.entries(txn.rateDetail).map(([k, v]) => [k, v * cancelRate]),
        );
      }
    }
    applyBillingAttribution(txn, billingPolicy);
  }

  async function getUserAccountType(userId: string | Types.ObjectId) {
    const User = mongoose.models.User as Model<IUser> | undefined;
    if (!User) {
      return 'Plus';
    }

    const user = await User.findById(userId, 'accountType').lean<Pick<IUser, 'accountType'>>();
    return user?.accountType ?? 'Plus';
  }

  async function ensureMonthlyUsageRecord(
    userId: string | Types.ObjectId,
  ): Promise<UsageIncrementResult | null> {
    const MonthlyUsage = mongoose.models.MonthlyUsage as Model<IMonthlyUsage> | undefined;
    if (!MonthlyUsage) {
      return null;
    }

    const currentMonth = getCurrentMonth();
    let record = await MonthlyUsage.findOne({
      user: userId,
      month: currentMonth,
    }).lean<IMonthlyUsage>();
    let quota: number | undefined;

    if (!record || record.customQuota == null) {
      const accountType = await getUserAccountType(userId);
      quota = getQuotaForAccountType(accountType);
    }

    if (!record) {
      record = await MonthlyUsage.findOneAndUpdate(
        { user: userId, month: currentMonth },
        {
          $setOnInsert: {
            usage: 0,
            customQuota: quota,
            lastResetDate: new Date(),
          },
        },
        { upsert: true, new: true },
      ).lean<IMonthlyUsage>();
    } else if (record.customQuota == null && quota != null) {
      record = await MonthlyUsage.findOneAndUpdate(
        { user: userId, month: currentMonth },
        { $set: { customQuota: quota } },
        { new: true },
      ).lean<IMonthlyUsage>();
    }

    return {
      record,
      quota: record?.customQuota ?? quota ?? 0,
    };
  }

  async function incrementUsage({
    userId,
    amount,
  }: {
    userId: string | Types.ObjectId;
    amount: number;
  }): Promise<UsageIncrementResult | null> {
    const MonthlyUsage = mongoose.models.MonthlyUsage as Model<IMonthlyUsage> | undefined;
    if (!MonthlyUsage) {
      return null;
    }

    const ensured = await ensureMonthlyUsageRecord(userId);
    if (!ensured) {
      return null;
    }

    const currentMonth = getCurrentMonth();
    const updatedRecord = await MonthlyUsage.findOneAndUpdate(
      { user: userId, month: currentMonth },
      { $inc: { usage: amount } },
      { new: true },
    ).lean<IMonthlyUsage>();
    const resolvedEnvelope = await txMethods.resolveMonthlyUsageQuota?.({ userId });

    return {
      record: updatedRecord,
      quota: resolvedEnvelope ? resolvedEnvelope.quota : ensured.quota,
    };
  }

  async function resolveModelBillingPolicy({
    endpoint,
    model,
    provider,
    context,
  }: {
    endpoint?: string;
    model?: string;
    provider?: string;
    context?: string;
  }): Promise<BillingPolicy> {
    const injectedPolicy = await txMethods.resolveBillingPolicy?.({
      endpoint,
      model,
      provider,
      context,
    });
    if (injectedPolicy) {
      return injectedPolicy;
    }

    const ModelBillingConfig = mongoose.models.ModelBillingConfig as
      | Model<IModelBillingConfig>
      | undefined;
    const billableEndpoint = normalizeBillingEndpoint({ endpoint, provider });
    const normalizedModel = normalizeModelKey(model);

    if (!ModelBillingConfig || !billableEndpoint || !normalizedModel) {
      return defaultBillingPolicy;
    }

    const doc = await ModelBillingConfig.findOne({
      singletonKey: 'default',
    }).lean<IModelBillingConfig>();
    const scopedEndpoints = normalizeScopedEndpoints(doc?.scopedEndpoints);
    if (!scopedEndpoints.includes(billableEndpoint)) {
      return defaultBillingPolicy;
    }

    const ptuBillingEntries = normalizeBillingEntries(doc?.ptuBillingEntries, doc);
    const matchingEntry = ptuBillingEntries.find(
      (entry) => normalizeModelKey(entry.modelKey) === normalizedModel,
    );

    if (!matchingEntry) {
      return defaultBillingPolicy;
    }

    return {
      ...defaultBillingPolicy,
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    };
  }

  /**
   * Updates a user's token balance using optimistic concurrency control.
   * Always returns an IBalance or throws after exhausting retries.
   */
  async function updateBalance({
    user,
    incrementValue,
    setValues,
  }: {
    user: string;
    incrementValue: number;
    setValues?: IBalanceUpdate;
  }): Promise<IBalance> {
    const Balance = mongoose.models.Balance as Model<IBalance>;
    const maxRetries = 10;
    let delay = 50;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      let currentBalanceDoc: IBalance | null;
      try {
        currentBalanceDoc = await Balance.findOne({ user }).lean<IBalance>();
        const currentCredits = currentBalanceDoc ? currentBalanceDoc.tokenCredits : 0;
        const potentialNewCredits = currentCredits + incrementValue;
        const newCredits = Math.max(0, potentialNewCredits);

        const updatePayload = {
          $set: {
            tokenCredits: newCredits,
            ...(setValues ?? {}),
          },
        };

        let updatedBalance: IBalance | null = null;
        if (currentBalanceDoc) {
          updatedBalance = await Balance.findOneAndUpdate(
            { user, tokenCredits: currentCredits },
            updatePayload,
            { new: true },
          ).lean<IBalance>();

          if (updatedBalance) {
            return updatedBalance;
          }
          lastError = new Error(`Concurrency conflict for user ${user} on attempt ${attempt}.`);
        } else {
          try {
            updatedBalance = await Balance.findOneAndUpdate({ user }, updatePayload, {
              upsert: true,
              new: true,
            }).lean<IBalance>();

            if (updatedBalance) {
              return updatedBalance;
            }
            lastError = new Error(
              `Upsert race condition suspected for user ${user} on attempt ${attempt}.`,
            );
          } catch (error: unknown) {
            if (
              error instanceof Error &&
              'code' in error &&
              (error as { code: number }).code === 11000
            ) {
              lastError = error;
            } else {
              throw error;
            }
          }
        }
      } catch (error) {
        logger.error(`[updateBalance] Error during attempt ${attempt} for user ${user}:`, error);
        lastError = error instanceof Error ? error : new Error(String(error));
      }

      if (attempt < maxRetries) {
        const jitter = Math.random() * delay * 0.5;
        await new Promise((resolve) => setTimeout(resolve, delay + jitter));
        delay = Math.min(delay * 2, 2000);
      }
    }

    logger.error(
      `[updateBalance] Failed to update balance for user ${user} after ${maxRetries} attempts.`,
    );
    throw (
      lastError ??
      new Error(
        `Failed to update balance for user ${user} after maximum retries due to persistent conflicts.`,
      )
    );
  }

  /**
   * Creates an auto-refill transaction that also updates balance.
   */
  async function createAutoRefillTransaction(txData: TxData) {
    if (txData.rawAmount != null && isNaN(txData.rawAmount)) {
      return;
    }
    const Transaction = mongoose.models.Transaction;
    const transaction = new Transaction(txData);
    transaction.endpointTokenConfig = txData.endpointTokenConfig;
    transaction.inputTokenCount = txData.inputTokenCount;
    calculateTokenValue(transaction, defaultBillingPolicy);
    normalizeTransactionValues(transaction);
    await transaction.save();

    const balanceResponse = await updateBalance({
      user: transaction.user as string,
      incrementValue: txData.rawAmount ?? 0,
      setValues: { lastRefill: new Date() },
    });
    const result = {
      rate: transaction.rate as number,
      user: transaction.user.toString() as string,
      balance: balanceResponse.tokenCredits,
      transaction,
    };
    logger.debug('[Balance.check] Auto-refill performed', result);
    return result;
  }

  /**
   * Creates a transaction and updates the balance.
   */
  async function createTransaction(_txData: TxData): Promise<TransactionResult | undefined> {
    const { balance, transactions, billingPolicy: providedBillingPolicy, ...txData } = _txData;
    if (txData.rawAmount != null && isNaN(txData.rawAmount)) {
      return;
    }

    if (transactions?.enabled === false) {
      return;
    }

    const Transaction = mongoose.models.Transaction;
    const transaction = new Transaction(txData);
    transaction.endpointTokenConfig = txData.endpointTokenConfig;
    transaction.inputTokenCount = txData.inputTokenCount;
    const billingPolicy =
      providedBillingPolicy ??
      (await resolveModelBillingPolicy({
        model: transaction.model,
        endpoint: transaction.endpoint,
        provider: txData.provider,
        context: transaction.context,
      }));
    calculateTokenValue(transaction, billingPolicy);
    normalizeTransactionValues(transaction);

    await transaction.save();
    if (!balance?.enabled) {
      return;
    }

    const incrementValue = transaction.tokenValue as number;
    const monthlyIncrement = Math.abs(incrementValue);
    const balanceResponse = await updateBalance({
      user: transaction.user.toString() as string,
      incrementValue,
    });
    const usageResult = await incrementUsage({
      userId: transaction.user as string | Types.ObjectId,
      amount: monthlyIncrement,
    });
    const usage = usageResult?.record?.usage;
    const result: TransactionResult = {
      rate: transaction.rate as number,
      user: transaction.user.toString() as string,
      balance: balanceResponse.tokenCredits,
      usage,
      remaining: usage == null ? undefined : getMonthlyRemaining(usageResult?.quota, usage),
      quota: usageResult?.quota,
      monthlyIncrement,
    };

    if (transaction.tokenType === 'prompt') {
      result.prompt = monthlyIncrement;
    } else if (transaction.tokenType === 'completion') {
      result.completion = monthlyIncrement;
    } else if (transaction.tokenType === 'credits') {
      result.credits = monthlyIncrement;
    }

    return result;
  }

  /**
   * Creates a structured transaction and updates the balance.
   */
  async function createStructuredTransaction(
    _txData: TxData,
  ): Promise<TransactionResult | undefined> {
    const { balance, transactions, billingPolicy: providedBillingPolicy, ...txData } = _txData;
    if (transactions?.enabled === false) {
      return;
    }

    const Transaction = mongoose.models.Transaction;
    const transaction = new Transaction(txData);
    transaction.endpointTokenConfig = txData.endpointTokenConfig;
    transaction.inputTokenCount = txData.inputTokenCount;

    const billingPolicy =
      providedBillingPolicy ??
      (await resolveModelBillingPolicy({
        model: transaction.model,
        endpoint: transaction.endpoint,
        provider: txData.provider,
        context: transaction.context,
      }));
    calculateStructuredTokenValue(transaction, billingPolicy);
    normalizeTransactionValues(transaction);

    await transaction.save();

    if (!balance?.enabled) {
      return;
    }

    const incrementValue = transaction.tokenValue as number;
    const monthlyIncrement = Math.abs(incrementValue);

    const balanceResponse = await updateBalance({
      user: transaction.user.toString() as string,
      incrementValue,
    });
    const usageResult = await incrementUsage({
      userId: transaction.user as string | Types.ObjectId,
      amount: monthlyIncrement,
    });
    const usage = usageResult?.record?.usage;
    const result: TransactionResult = {
      rate: transaction.rate as number,
      user: transaction.user.toString() as string,
      balance: balanceResponse.tokenCredits,
      usage,
      remaining: usage == null ? undefined : getMonthlyRemaining(usageResult?.quota, usage),
      quota: usageResult?.quota,
      monthlyIncrement,
    };

    if (transaction.tokenType === 'prompt') {
      result.prompt = monthlyIncrement;
    } else if (transaction.tokenType === 'completion') {
      result.completion = monthlyIncrement;
    }

    return result;
  }

  async function createImageTransaction(_txData: TxData): Promise<TransactionResult | undefined> {
    const { balance, transactions, billingPolicy: providedBillingPolicy, ...txData } = _txData;
    if (transactions?.enabled === false) {
      return;
    }

    if (
      (txData.textPromptTokens != null && isNaN(txData.textPromptTokens)) ||
      (txData.imagePromptTokens != null && isNaN(txData.imagePromptTokens)) ||
      (txData.completionTokens != null && isNaN(txData.completionTokens))
    ) {
      logger.warn('[createImageTransaction] Invalid token counts provided', txData);
      return;
    }

    const Transaction = mongoose.models.Transaction;
    const transaction = new Transaction({
      ...txData,
      tokenType: 'image_generation',
      endpointTokenConfig: txData.endpointTokenConfig,
    });
    const billingPolicy =
      providedBillingPolicy ??
      (await resolveModelBillingPolicy({
        model: transaction.model,
        endpoint: transaction.endpoint,
        provider: txData.provider,
        context: transaction.context,
      }));
    calculateImageTokenValue(transaction, billingPolicy);
    normalizeTransactionValues(transaction);
    await transaction.save();

    if (!balance?.enabled) {
      return;
    }

    const incrementValue = transaction.tokenValue as number;
    const monthlyIncrement = Math.abs(incrementValue);
    const balanceResponse = await updateBalance({
      user: transaction.user.toString() as string,
      incrementValue,
    });
    const usageResult = await incrementUsage({
      userId: transaction.user as string | Types.ObjectId,
      amount: monthlyIncrement,
    });
    const usage = usageResult?.record?.usage;

    return {
      rate: transaction.rate as number,
      rateDetail: transaction.rateDetail as Record<string, number> | undefined,
      user: transaction.user.toString() as string,
      balance: balanceResponse.tokenCredits,
      usage,
      remaining: usage == null ? undefined : getMonthlyRemaining(usageResult?.quota, usage),
      quota: usageResult?.quota,
      monthlyIncrement,
      image_generation_cost: monthlyIncrement,
      textPromptTokens: transaction.textPromptTokens as number | undefined,
      imagePromptTokens: transaction.imagePromptTokens as number | undefined,
      completionTokens: transaction.completionTokens as number | undefined,
    };
  }

  /**
   * Queries and retrieves transactions based on a given filter.
   */
  async function getTransactions(filter: FilterQuery<ITransaction>) {
    try {
      const Transaction = mongoose.models.Transaction;
      return await Transaction.find(filter).lean();
    } catch (error) {
      logger.error('Error querying transactions:', error);
      throw error;
    }
  }

  /** Retrieves a user's balance record. */
  async function findBalanceByUser(user: string): Promise<IBalance | null> {
    const Balance = mongoose.models.Balance as Model<IBalance>;
    return Balance.findOne({ user }).lean<IBalance>();
  }

  /** Upserts balance fields for a user. */
  async function upsertBalanceFields(
    user: string,
    fields: IBalanceUpdate,
  ): Promise<IBalance | null> {
    const Balance = mongoose.models.Balance as Model<IBalance>;
    return Balance.findOneAndUpdate(
      { user },
      { $set: fields },
      { upsert: true, new: true },
    ).lean<IBalance>();
  }

  /** Deletes transactions matching a filter. */
  async function deleteTransactions(filter: FilterQuery<ITransaction>) {
    const Transaction = mongoose.models.Transaction;
    return Transaction.deleteMany(filter);
  }

  /** Deletes balance records matching a filter. */
  async function deleteBalances(filter: FilterQuery<IBalance>) {
    const Balance = mongoose.models.Balance as Model<IBalance>;
    return Balance.deleteMany(filter);
  }

  async function bulkInsertTransactions(docs: TransactionData[]): Promise<void> {
    if (!docs.length) {
      return;
    }
    try {
      const Transaction = mongoose.models.Transaction;
      await Transaction.insertMany(docs);
    } catch (error) {
      logger.error('[bulkInsertTransactions] Error inserting transaction docs:', error);
      throw error;
    }
  }

  return {
    updateBalance,
    bulkInsertTransactions,
    findBalanceByUser,
    upsertBalanceFields,
    getTransactions,
    deleteTransactions,
    deleteBalances,
    createTransaction,
    createAutoRefillTransaction,
    createStructuredTransaction,
    createImageTransaction,
  };
}

export type TransactionMethods = ReturnType<typeof createTransactionMethods>;
