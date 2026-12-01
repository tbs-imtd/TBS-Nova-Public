const {
  logger,
  CANCEL_RATE,
  getCadMultiplier,
  getCadCacheMultiplier,
} = require('@librechat/data-schemas');
const { Transaction, Balance } = require('~/db/models');
const { incrementUsage } = require('./MonthlyUsage');
const { resolveModelBillingPolicy } = require('~/server/services/ModelBillingService');

const CREDITS_PER_CAD = 1_000_000;

const normalizeSignedZero = (value) => (Object.is(value, -0) ? 0 : value);
const getMonthlyRemaining = (quota, usage) => (quota == null ? null : Math.max(0, quota - usage));

function normalizeTransactionValues(txn) {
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

function getPolicyTokenRate(billingPolicy, tokenType) {
  if (billingPolicy.source !== 'model_policy' || !billingPolicy.pricing) {
    return null;
  }
  return tokenType === 'completion'
    ? billingPolicy.pricing.outputCadPerMillion
    : billingPolicy.pricing.inputCadPerMillion;
}

function getPolicyCacheRate(billingPolicy, cacheType) {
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

function applyBillingAttribution(txn, billingPolicy) {
  txn.pricingSource = billingPolicy.source;
  txn.isPtuBacked = billingPolicy.isPtuBacked;
  txn.userCredits = Math.abs(txn.tokenValue ?? 0);
  txn.estimatedCadCost = Math.abs(txn.finopsTokenValue ?? 0) / CREDITS_PER_CAD;

  if (billingPolicy.source !== 'model_policy') {
    return;
  }

  txn.pricingPolicyVersion = billingPolicy.policyVersion;
  txn.pricingCatalogueVersion = billingPolicy.catalogueVersion;
  txn.assignmentRole = billingPolicy.assignmentRole;
  txn.billingModelId = billingPolicy.modelId;
  txn.pricingSnapshot = billingPolicy.pricing;
}
/**
 * Updates a user's token balance based on a transaction using optimistic concurrency control
 * without schema changes. Compatible with DocumentDB.
 * @async
 * @function
 * @param {Object} params - The function parameters.
 * @param {string|mongoose.Types.ObjectId} params.user - The user ID.
 * @param {number} params.incrementValue - The value to increment the balance by (can be negative).
 * @param {import('mongoose').UpdateQuery<import('@librechat/data-schemas').IBalance>['$set']} [params.setValues] - Optional additional fields to set.
 * @returns {Promise<Object>} Returns the updated balance document (lean).
 * @throws {Error} Throws an error if the update fails after multiple retries.
 */
const updateBalance = async ({ user, incrementValue, setValues }) => {
  let maxRetries = 10; // Number of times to retry on conflict
  let delay = 50; // Initial retry delay in ms
  let lastError = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    let currentBalanceDoc;
    try {
      // 1. Read the current document state
      currentBalanceDoc = await Balance.findOne({ user }).lean();
      const currentCredits = currentBalanceDoc ? currentBalanceDoc.tokenCredits : 0;

      // 2. Calculate the desired new state
      const potentialNewCredits = currentCredits + incrementValue;
      const newCredits = Math.max(0, potentialNewCredits); // Ensure balance doesn't go below zero

      // 3. Prepare the update payload
      const updatePayload = {
        $set: {
          tokenCredits: newCredits,
          ...(setValues || {}), // Merge other values to set
        },
      };

      // 4. Attempt the conditional update or upsert
      let updatedBalance = null;
      if (currentBalanceDoc) {
        // --- Document Exists: Perform Conditional Update ---
        // Try to update only if the tokenCredits match the value we read (currentCredits)
        updatedBalance = await Balance.findOneAndUpdate(
          {
            user: user,
            tokenCredits: currentCredits, // Optimistic lock: condition based on the read value
          },
          updatePayload,
          {
            new: true, // Return the modified document
            // lean: true, // .lean() is applied after query execution in Mongoose >= 6
          },
        ).lean(); // Use lean() for plain JS object

        if (updatedBalance) {
          // Success! The update was applied based on the expected current state.
          return updatedBalance;
        }
        // If updatedBalance is null, it means tokenCredits changed between read and write (conflict).
        lastError = new Error(`Concurrency conflict for user ${user} on attempt ${attempt}.`);
        // Proceed to retry logic below.
      } else {
        // --- Document Does Not Exist: Perform Conditional Upsert ---
        // Try to insert the document, but only if it still doesn't exist.
        // Using tokenCredits: {$exists: false} helps prevent race conditions where
        // another process creates the doc between our findOne and findOneAndUpdate.
        try {
          updatedBalance = await Balance.findOneAndUpdate(
            {
              user: user,
              // Attempt to match only if the document doesn't exist OR was just created
              // without tokenCredits (less likely but possible). A simple { user } filter
              // might also work, relying on the retry for conflicts.
              // Let's use a simpler filter and rely on retry for races.
              // tokenCredits: { $exists: false } // This condition might be too strict if doc exists with 0 credits
            },
            updatePayload,
            {
              upsert: true, // Create if doesn't exist
              new: true, // Return the created/updated document
              // setDefaultsOnInsert: true, // Ensure schema defaults are applied on insert
              // lean: true,
            },
          ).lean();

          if (updatedBalance) {
            // Upsert succeeded (likely created the document)
            return updatedBalance;
          }
          // If null, potentially a rare race condition during upsert. Retry should handle it.
          lastError = new Error(
            `Upsert race condition suspected for user ${user} on attempt ${attempt}.`,
          );
        } catch (error) {
          if (error.code === 11000) {
            // E11000 duplicate key error on index
            // This means another process created the document *just* before our upsert.
            // It's a concurrency conflict during creation. We should retry.
            lastError = error; // Store the error
            // Proceed to retry logic below.
          } else {
            // Different error, rethrow
            throw error;
          }
        }
      } // End if/else (document exists?)
    } catch (error) {
      // Catch errors from findOne or unexpected findOneAndUpdate errors
      logger.error(`[updateBalance] Error during attempt ${attempt} for user ${user}:`, error);
      lastError = error; // Store the error
      // Consider stopping retries for non-transient errors, but for now, we retry.
    }

    // If we reached here, it means the update failed (conflict or error), wait and retry
    if (attempt < maxRetries) {
      const jitter = Math.random() * delay * 0.5; // Add jitter to delay
      await new Promise((resolve) => setTimeout(resolve, delay + jitter));
      delay = Math.min(delay * 2, 2000); // Exponential backoff with cap
    }
  } // End for loop (retries)

  // If loop finishes without success, throw the last encountered error or a generic one
  logger.error(
    `[updateBalance] Failed to update balance for user ${user} after ${maxRetries} attempts.`,
  );
  throw (
    lastError ||
    new Error(
      `Failed to update balance for user ${user} after maximum retries due to persistent conflicts.`,
    )
  );
};

function applyCompletionCancelRate(txn) {
  if (!(txn.context && txn.tokenType === 'completion' && txn.context === 'incomplete')) {
    return;
  }

  txn.tokenValue = Math.ceil(txn.tokenValue * CANCEL_RATE);
  if (typeof txn.finopsTokenValue === 'number') {
    txn.finopsTokenValue = Math.ceil(txn.finopsTokenValue * CANCEL_RATE);
  }
  txn.rate *= CANCEL_RATE;
}

/** Method to calculate and set the tokenValue for a transaction */
function calculateTokenValue(txn, billingPolicy) {
  /**
   * Credit top-ups/refills are already denominated in credits.
   * Do not apply model/token pricing multipliers.
   */
  if (txn.tokenType === 'credits') {
    txn.rate = 1;
    txn.tokenValue = txn.rawAmount;
    txn.finopsTokenValue = txn.rawAmount;
    return;
  }

  // If we can't price it, fall back to raw amount.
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
      getCadMultiplier({
        valueKey,
        tokenType,
        model,
        endpoint,
        endpointTokenConfig,
        inputTokenCount,
      }),
  );
  const userMultiplier = baseMultiplier * billingPolicy.userMultiplier;
  const finopsMultiplier = baseMultiplier * billingPolicy.finopsMultiplier;
  txn.rate = userMultiplier;
  txn.tokenValue = txn.rawAmount * userMultiplier;
  txn.finopsTokenValue = txn.rawAmount * finopsMultiplier;
  applyCompletionCancelRate(txn);
  applyBillingAttribution(txn, billingPolicy);
}

/**
 * Static method to create an auto-refill credits transaction and update the user's balance.
 * Note: this does not affect monthly usage/quota tracking.
 * @param {object} txData - Transaction data.
 * @param {string} txData.user - The user ID.
 * @param {string} txData.tokenType - The type of token.
 * @param {string} txData.context - The context of the transaction.
 * @param {number} txData.rawAmount - The raw amount of tokens.
 * @returns {Promise<object>} - The created transaction.
 */
async function createAutoRefillTransaction(txData) {
  if (txData.rawAmount != null && isNaN(txData.rawAmount)) {
    return;
  }
  const transaction = new Transaction(txData);
  transaction.endpointTokenConfig = txData.endpointTokenConfig;
  transaction.inputTokenCount = txData.inputTokenCount;
  calculateTokenValue(transaction, { userMultiplier: 1, finopsMultiplier: 1 });
  normalizeTransactionValues(transaction);
  await transaction.save();

  const balanceResponse = await updateBalance({
    user: transaction.user,
    incrementValue: txData.rawAmount,
    setValues: { lastRefill: new Date() },
  });
  const result = {
    rate: transaction.rate,
    user: transaction.user.toString(),
    balance: balanceResponse.tokenCredits,
  };
  logger.debug('[Balance.check] Auto-refill performed', result);
  result.transaction = transaction;
  return result;
}

/**
 * Static method to create a transaction and update the balance
 * @param {txData} _txData - Transaction data.
 */
async function createTransaction(_txData) {
  const { balance, transactions, billingPolicy: providedBillingPolicy, ...txData } = _txData;
  if (txData.rawAmount != null && isNaN(txData.rawAmount)) {
    logger.debug('[createTransaction] Skipping - invalid rawAmount:', txData.rawAmount);
    return;
  }

  if (transactions?.enabled === false) {
    logger.debug('[createTransaction] Skipping - transactions disabled');
    return;
  }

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

  const incrementValue = Math.abs(transaction.tokenValue);

  const usageResult = await incrementUsage({
    userId: transaction.user,
    amount: incrementValue,
  });

  const usage = usageResult.record?.usage ?? 0;
  const remaining = getMonthlyRemaining(usageResult.quota, usage);

  return {
    rate: transaction.rate,
    user: transaction.user.toString(),
    usage,
    remaining,
    quota: usageResult.quota,
    monthlyIncrement: incrementValue,
    [transaction.tokenType]: incrementValue,
  };
}

/**
 * Static method to create a structured transaction and update the balance
 * @param {txData} _txData - Transaction data.
 */
async function createStructuredTransaction(_txData) {
  const { balance, transactions, billingPolicy: providedBillingPolicy, ...txData } = _txData;
  if (transactions?.enabled === false) {
    return;
  }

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

  const incrementValue = Math.abs(transaction.tokenValue);
  const usageResult = await incrementUsage({
    userId: transaction.user,
    amount: incrementValue,
  });

  const usage = usageResult.record?.usage ?? 0;
  const remaining = getMonthlyRemaining(usageResult.quota, usage);

  return {
    rate: transaction.rate,
    user: transaction.user.toString(),
    usage,
    remaining,
    quota: usageResult.quota,
    monthlyIncrement: incrementValue,
    [transaction.tokenType]: incrementValue,
  };
}

/** Method to calculate token value for detailed image generation tokens */
function calculateImageTokenValue(txn, billingPolicy) {
  const { model, endpoint, endpointTokenConfig } = txn;

  const textPromptTokens = Math.abs(txn.textPromptTokens || 0);
  const imagePromptTokens = Math.abs(txn.imagePromptTokens || 0);
  const completionTokens = Math.abs(txn.completionTokens || 0);

  const policyInputRate = getPolicyTokenRate(billingPolicy, 'prompt');
  const policyOutputRate = getPolicyTokenRate(billingPolicy, 'completion');
  const textPromptBaseMultiplier =
    policyInputRate ??
    getCadMultiplier({ tokenType: 'text_prompt', model, endpoint, endpointTokenConfig });
  const imagePromptBaseMultiplier =
    policyInputRate ??
    getCadMultiplier({ tokenType: 'image_prompt', model, endpoint, endpointTokenConfig });
  const completionBaseMultiplier =
    policyOutputRate ??
    getCadMultiplier({ tokenType: 'completion', model, endpoint, endpointTokenConfig });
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

  if (totalRawTokens > 0) {
    txn.rate = Math.abs(txn.tokenValue) / totalRawTokens;
  } else {
    txn.rate = (textPromptMultiplier + imagePromptMultiplier + completionMultiplier) / 3;
  }
  applyBillingAttribution(txn, billingPolicy);
}

/**
 * Static method to create an image generation transaction and update monthly usage.
 * @param {txData & { textPromptTokens: number, imagePromptTokens: number, completionTokens: number }} _txData
 */
async function createImageTransaction(_txData) {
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

  const incrementValue = Math.abs(transaction.tokenValue);
  const usageResult = await incrementUsage({
    userId: transaction.user,
    amount: incrementValue,
  });

  const usage = usageResult.record?.usage ?? 0;
  const remaining = getMonthlyRemaining(usageResult.quota, usage);

  return {
    rate: transaction.rate,
    rateDetail: transaction.rateDetail,
    user: transaction.user.toString(),
    usage,
    remaining,
    quota: usageResult.quota,
    monthlyIncrement: incrementValue,
    image_generation_cost: incrementValue,
    textPromptTokens: transaction.textPromptTokens,
    imagePromptTokens: transaction.imagePromptTokens,
    completionTokens: transaction.completionTokens,
  };
}

/** Method to calculate token value for structured tokens */
function calculateStructuredTokenValue(txn, billingPolicy) {
  if (!txn.tokenType) {
    txn.tokenValue = txn.rawAmount;
    txn.finopsTokenValue = txn.rawAmount;
    return;
  }

  const { model, endpoint, endpointTokenConfig, inputTokenCount } = txn;

  if (txn.tokenType === 'prompt') {
    const policyInputRate = getPolicyTokenRate(billingPolicy, 'prompt');
    const inputBaseMultiplier =
      policyInputRate ??
      getCadMultiplier({
        tokenType: 'prompt',
        model,
        endpoint,
        endpointTokenConfig,
        inputTokenCount,
      });
    const writeBaseMultiplier =
      getPolicyCacheRate(billingPolicy, 'write') ??
      getCadCacheMultiplier({ cacheType: 'write', model, endpoint, endpointTokenConfig }) ??
      inputBaseMultiplier;
    const readBaseMultiplier =
      getPolicyCacheRate(billingPolicy, 'read') ??
      getCadCacheMultiplier({ cacheType: 'read', model, endpoint, endpointTokenConfig }) ??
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
      Math.abs(txn.inputTokens || 0) +
      Math.abs(txn.writeTokens || 0) +
      Math.abs(txn.readTokens || 0);

    if (totalPromptTokens > 0) {
      txn.rate =
        (Math.abs(inputMultiplier * (txn.inputTokens || 0)) +
          Math.abs(writeMultiplier * (txn.writeTokens || 0)) +
          Math.abs(readMultiplier * (txn.readTokens || 0))) /
        totalPromptTokens;
    } else {
      txn.rate = Math.abs(inputMultiplier); // Default to input rate if no tokens
    }

    txn.tokenValue = -(
      Math.abs(txn.inputTokens || 0) * inputMultiplier +
      Math.abs(txn.writeTokens || 0) * writeMultiplier +
      Math.abs(txn.readTokens || 0) * readMultiplier
    );
    txn.finopsTokenValue = -(
      Math.abs(txn.inputTokens || 0) * inputFinopsMultiplier +
      Math.abs(txn.writeTokens || 0) * writeFinopsMultiplier +
      Math.abs(txn.readTokens || 0) * readFinopsMultiplier
    );

    txn.rawAmount = -totalPromptTokens;
  } else if (txn.tokenType === 'completion') {
    const baseMultiplier =
      getPolicyTokenRate(billingPolicy, txn.tokenType) ??
      getCadMultiplier({
        tokenType: txn.tokenType,
        model,
        endpoint,
        endpointTokenConfig,
        inputTokenCount,
      });
    const userMultiplier = baseMultiplier * billingPolicy.userMultiplier;
    const finopsMultiplier = baseMultiplier * billingPolicy.finopsMultiplier;
    txn.rate = Math.abs(userMultiplier);
    txn.tokenValue = -Math.abs(txn.rawAmount) * userMultiplier;
    txn.finopsTokenValue = -Math.abs(txn.rawAmount) * finopsMultiplier;
    txn.rawAmount = -Math.abs(txn.rawAmount);
  }

  if (txn.context && txn.tokenType === 'completion' && txn.context === 'incomplete') {
    applyCompletionCancelRate(txn);
    if (txn.rateDetail) {
      txn.rateDetail = Object.fromEntries(
        Object.entries(txn.rateDetail).map(([k, v]) => [k, v * CANCEL_RATE]),
      );
    }
  }
  applyBillingAttribution(txn, billingPolicy);
}

/**
 * Queries and retrieves transactions based on a given filter.
 * @async
 * @function getTransactions
 * @param {Object} filter - MongoDB filter object to apply when querying transactions.
 * @returns {Promise<Array>} A promise that resolves to an array of matched transactions.
 * @throws {Error} Throws an error if querying the database fails.
 */
async function getTransactions(filter) {
  try {
    return await Transaction.find(filter).lean();
  } catch (error) {
    logger.error('Error querying transactions:', error);
    throw error;
  }
}

module.exports = {
  getTransactions,
  createTransaction,
  createAutoRefillTransaction,
  createStructuredTransaction,
  createImageTransaction,
};
