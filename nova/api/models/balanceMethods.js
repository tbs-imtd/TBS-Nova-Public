const { ViolationTypes } = require('librechat-data-provider');
const { logViolation } = require('~/cache');
const { getCadMultiplier } = require('@librechat/data-schemas');
const { checkUsage } = require('./MonthlyUsage');
const { resolveModelBillingPolicy } = require('~/server/services/ModelBillingService');

const getPolicyRate = (billingPolicy, tokenType) => {
  if (billingPolicy.source !== 'model_policy') {
    return null;
  }
  if (tokenType === 'completion') {
    return billingPolicy.pricing.outputCadPerMillion;
  }
  return billingPolicy.pricing.inputCadPerMillion;
};

/**
 * Simple check method that calculates token cost and returns balance info.
 * The auto-refill logic has been moved to balanceMethods.js to prevent circular dependencies.
 */
const checkBalanceRecord = async function ({
  req,
  user,
  model,
  endpoint,
  valueKey,
  tokenType,
  amount,
  provider,
  endpointTokenConfig,
  context = 'message',
  assignmentRole,
}) {
  const billingPolicy = await resolveModelBillingPolicy({
    req,
    model,
    endpoint,
    provider,
    context,
    assignmentRole,
  });
  const policyRate = getPolicyRate(billingPolicy, tokenType);
  const multiplier =
    policyRate ??
    getCadMultiplier({
      valueKey,
      tokenType,
      model,
      endpoint,
      endpointTokenConfig,
    });
  const adjustedMultiplier = multiplier * billingPolicy.userMultiplier;
  // A free model remains free even when the client cannot estimate prompt tokens.
  const tokenCost = billingPolicy.userMultiplier === 0 ? 0 : amount * adjustedMultiplier;
  const usageCheck = await checkUsage({ userId: user, amount: tokenCost, req });

  return {
    billingPolicy,
    canSpend: usageCheck.canSpend,
    usage: usageCheck.currentUsage,
    tokenCost,
    remaining: usageCheck.remaining,
    quota: usageCheck.quota,
    limitScope: usageCheck.limitScope,
    envelopeScope: usageCheck.envelopeScope,
    enforcementMode: usageCheck.enforcementMode,
    finOpsPolicyVersion: usageCheck.policyVersion,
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
  const {
    billingPolicy,
    canSpend,
    usage,
    tokenCost,
    remaining,
    quota,
    limitScope,
    envelopeScope,
    enforcementMode,
    finOpsPolicyVersion,
  } = await checkBalanceRecord({ ...txData, req });
  if (canSpend) {
    req.modelBillingPolicy = billingPolicy;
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
    limitScope,
    envelopeScope,
    enforcementMode,
    finOpsPolicyVersion,
  };

  if (txData.generations && txData.generations.length > 0) {
    errorMessage.generations = txData.generations;
  }

  await logViolation(req, res, type, errorMessage, 0);
  throw new Error(JSON.stringify(errorMessage));
};

module.exports = {
  checkBalance,
  checkBalanceRecord,
};
