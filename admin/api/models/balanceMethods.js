const { ViolationTypes } = require('librechat-data-provider');
const { logViolation } = require('~/cache');
const { getCadMultiplier } = require('@librechat/data-schemas');
const { checkUsage } = require('./MonthlyUsage');
const { resolveModelBillingPolicy } = require('~/server/services/ModelBillingService');

/**
 * Simple check method that calculates token cost and returns balance info.
 * The auto-refill logic has been moved to balanceMethods.js to prevent circular dependencies.
 */
const checkBalanceRecord = async function ({
  user,
  model,
  endpoint,
  valueKey,
  tokenType,
  amount,
  provider,
  endpointTokenConfig,
}) {
  const billingPolicy = await resolveModelBillingPolicy({ model, endpoint, provider });
  const multiplier = getCadMultiplier({
    valueKey,
    tokenType,
    model,
    endpoint,
    endpointTokenConfig,
  });
  const adjustedMultiplier = multiplier * billingPolicy.userMultiplier;
  const tokenCost = amount * adjustedMultiplier;
  const usageCheck = await checkUsage({ userId: user, amount: tokenCost });

  return {
    canSpend: usageCheck.canSpend,
    usage: usageCheck.currentUsage,
    tokenCost,
    remaining: usageCheck.remaining,
    quota: usageCheck.quota,
  };
};

/**
 * Checks the balance for a user and determines if they can spend a certain amount.
 * If the user cannot spend the amount, it logs a violation and denies the request.
 *
 * @async
 * @function
 * @param {Object} params - The function parameters.
 * @param {ServerRequest} params.req - The Express request object.
 * @param {Express.Response} params.res - The Express response object.
 * @param {Object} params.txData - The transaction data.
 * @param {string} params.txData.user - The user ID or identifier.
 * @param {('prompt' | 'completion')} params.txData.tokenType - The type of token.
 * @param {number} params.txData.amount - The amount of tokens.
 * @param {string} params.txData.model - The model name or identifier.
 * @param {string} [params.txData.endpointTokenConfig] - The token configuration for the endpoint.
 * @returns {Promise<boolean>} Throws error if the user cannot spend the amount.
 * @throws {Error} Throws an error if there's an issue with the balance check.
 */
const checkBalance = async ({ req, res, txData }) => {
  const { canSpend, usage, tokenCost, remaining, quota } = await checkBalanceRecord(txData);
  if (canSpend) {
    return true;
  }

  const type = ViolationTypes.TOKEN_BALANCE;
  const errorMessage = {
    type,
    usage,
    remaining,
    quota,
    tokenCost,
    promptTokens: txData.amount,
  };

  if (txData.generations && txData.generations.length > 0) {
    errorMessage.generations = txData.generations;
  }

  await logViolation(req, res, type, errorMessage, 0);
  throw new Error(JSON.stringify(errorMessage));
};

module.exports = {
  checkBalance,
};
