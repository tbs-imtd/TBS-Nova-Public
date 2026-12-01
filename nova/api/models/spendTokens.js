const { logger } = require('@librechat/data-schemas');
const {
  createTransaction,
  createStructuredTransaction,
  createImageTransaction,
} = require('./Transaction');
/**
 * Creates up to two transactions to record the spending of tokens.
 *
 * @function
 * @async
 * @param {txData} txData - Transaction data.
 * @param {Object} tokenUsage - The number of tokens used.
 * @param {Number} [tokenUsage.promptTokens] - The number of prompt tokens used.
 * @param {Number} [tokenUsage.completionTokens] - The number of completion tokens used.
 * @param {Number} [tokenUsage.textPromptTokens] - The number of text prompt tokens used for image models.
 * @param {Number} [tokenUsage.imagePromptTokens] - The number of image prompt tokens used for image models.
 * @returns {Promise<void>} - Returns nothing.
 * @throws {Error} - Throws an error if there's an issue creating the transactions.
 */
const spendTokens = async (txData, tokenUsage = {}) => {
  const { promptTokens, completionTokens, textPromptTokens, imagePromptTokens } = tokenUsage;
  const { throwOnError = false, ...transactionData } = txData;
  const isDetailedImageUsage =
    typeof textPromptTokens === 'number' || typeof imagePromptTokens === 'number';
  logger.debug(
    `[spendTokens] conversationId: ${txData.conversationId}${
      txData?.context ? ` | Context: ${txData?.context}` : ''
    } | Token usage: `,
    {
      promptTokens,
      completionTokens,
      textPromptTokens,
      imagePromptTokens,
    },
  );
  const normalizedPromptTokens = Math.max(promptTokens ?? 0, 0);
  try {
    if (isDetailedImageUsage) {
      const imageTxResult = await createImageTransaction({
        ...transactionData,
        textPromptTokens: -(textPromptTokens || 0),
        imagePromptTokens: -(imagePromptTokens || 0),
        completionTokens: -(completionTokens || 0),
      });

      if (imageTxResult) {
        return imageTxResult;
      }

      return;
    }

    if (promptTokens !== undefined) {
      await createTransaction({
        ...transactionData,
        tokenType: 'prompt',
        rawAmount: promptTokens === 0 ? 0 : -normalizedPromptTokens,
        inputTokenCount: normalizedPromptTokens,
      });
    }

    if (completionTokens !== undefined) {
      await createTransaction({
        ...transactionData,
        tokenType: 'completion',
        rawAmount: completionTokens === 0 ? 0 : -Math.max(completionTokens, 0),
        inputTokenCount: normalizedPromptTokens,
      });
    }
  } catch (err) {
    logger.error('[spendTokens]', err);
    if (throwOnError) {
      throw err;
    }
  }
};

/**
 * Creates transactions to record the spending of structured tokens.
 *
 * @function
 * @async
 * @param {txData} txData - Transaction data.
 * @param {Object} tokenUsage - The number of tokens used.
 * @param {Object} tokenUsage.promptTokens - The number of prompt tokens used.
 * @param {Number} tokenUsage.promptTokens.input - The number of input tokens.
 * @param {Number} tokenUsage.promptTokens.write - The number of write tokens.
 * @param {Number} tokenUsage.promptTokens.read - The number of read tokens.
 * @param {Number} tokenUsage.completionTokens - The number of completion tokens used.
 * @returns {Promise<void>} - Returns nothing.
 * @throws {Error} - Throws an error if there's an issue creating the transactions.
 */
const spendStructuredTokens = async (txData, tokenUsage) => {
  const { promptTokens, completionTokens } = tokenUsage;
  const { throwOnError = false, ...transactionData } = txData;
  let prompt, completion;
  try {
    if (promptTokens) {
      const input = Math.max(promptTokens.input ?? 0, 0);
      const write = Math.max(promptTokens.write ?? 0, 0);
      const read = Math.max(promptTokens.read ?? 0, 0);
      const totalInputTokens = input + write + read;
      prompt = await createStructuredTransaction({
        ...transactionData,
        tokenType: 'prompt',
        inputTokens: -input,
        writeTokens: -write,
        readTokens: -read,
        inputTokenCount: totalInputTokens,
      });
    }

    if (completionTokens) {
      const totalInputTokens = promptTokens
        ? Math.max(promptTokens.input ?? 0, 0) +
          Math.max(promptTokens.write ?? 0, 0) +
          Math.max(promptTokens.read ?? 0, 0)
        : undefined;
      completion = await createTransaction({
        ...transactionData,
        tokenType: 'completion',
        rawAmount: -Math.max(completionTokens, 0),
        inputTokenCount: totalInputTokens,
      });
    }
  } catch (err) {
    logger.error('[spendStructuredTokens]', err);
    if (throwOnError) {
      throw err;
    }
  }

  return { prompt, completion };
};

module.exports = { spendTokens, spendStructuredTokens };
