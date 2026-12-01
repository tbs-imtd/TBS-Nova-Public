const { ContentTypes } = require('librechat-data-provider');

const MAX_CHAR = 255;
const TOOL_OUTPUT_CHAR_LIMITS = [4000, 1000, MAX_CHAR, 0];

/**
 * Truncates a given text to a specified maximum length, appending ellipsis and a notification
 * if the original text exceeds the maximum length.
 *
 * @param {string} text - The text to be truncated.
 * @param {number} [maxLength=MAX_CHAR] - The maximum length of the text after truncation. Defaults to MAX_CHAR.
 * @returns {string} The truncated text if the original text length exceeds maxLength, otherwise returns the original text.
 */
function truncateText(text, maxLength = MAX_CHAR) {
  if (text.length > maxLength) {
    return `${text.slice(0, maxLength)}... [text truncated for brevity]`;
  }
  return text;
}

/**
 * Truncates a given text to a specified maximum length by showing the first half and the last half of the text,
 * separated by ellipsis. This method ensures the output does not exceed the maximum length, including the addition
 * of ellipsis and notification if the original text exceeds the maximum length.
 *
 * @param {string} text - The text to be truncated.
 * @param {number} [maxLength=MAX_CHAR] - The maximum length of the output text after truncation. Defaults to MAX_CHAR.
 * @returns {string} The truncated text showing the first half and the last half, or the original text if it does not exceed maxLength.
 */
function smartTruncateText(text, maxLength = MAX_CHAR) {
  const ellipsis = '...';
  const notification = ' [text truncated for brevity]';
  const halfMaxLength = Math.floor((maxLength - ellipsis.length - notification.length) / 2);

  if (text.length > maxLength) {
    const startLastHalf = text.length - halfMaxLength;
    return `${text.slice(0, halfMaxLength)}${ellipsis}${text.slice(startLastHalf)}${notification}`;
  }

  return text;
}

function getMessagesTokenCount(messages, getTokenCountForMessage) {
  return messages.reduce((count, message) => count + getTokenCountForMessage(message), 0);
}

function getTruncatedToolOutput(output, maxLength) {
  if (maxLength === 0) {
    return '[tool output truncated for brevity]';
  }

  return smartTruncateText(output, maxLength);
}

function truncateToolCallOutputs(messages, maxContextTokens, getTokenCountForMessage) {
  if (
    !Array.isArray(messages) ||
    !Number.isFinite(maxContextTokens) ||
    typeof getTokenCountForMessage !== 'function'
  ) {
    return { dbMessages: messages, editedIndices: [] };
  }

  let dbMessages = messages;
  const editedIndices = new Set();
  let tokenCount = getMessagesTokenCount(dbMessages, getTokenCountForMessage);

  if (tokenCount <= maxContextTokens) {
    return { dbMessages, editedIndices: [] };
  }

  for (const maxLength of TOOL_OUTPUT_CHAR_LIMITS) {
    let changed = false;
    dbMessages = dbMessages.map((message, index) => {
      if (!Array.isArray(message?.content)) {
        return message;
      }

      let messageChanged = false;
      const content = message.content.map((part) => {
        const output = part?.tool_call?.output;
        if (
          part?.type !== ContentTypes.TOOL_CALL ||
          typeof output !== 'string' ||
          output.length <= maxLength
        ) {
          return part;
        }

        const truncatedOutput = getTruncatedToolOutput(output, maxLength);
        if (truncatedOutput === output) {
          return part;
        }

        messageChanged = true;
        return {
          ...part,
          tool_call: {
            ...part.tool_call,
            output: truncatedOutput,
          },
        };
      });

      if (!messageChanged) {
        return message;
      }

      changed = true;
      editedIndices.add(index);
      return { ...message, content };
    });

    if (!changed) {
      continue;
    }

    tokenCount = getMessagesTokenCount(dbMessages, getTokenCountForMessage);
    if (tokenCount <= maxContextTokens) {
      break;
    }
  }

  return { dbMessages, editedIndices: Array.from(editedIndices) };
}

module.exports = { truncateText, smartTruncateText, truncateToolCallOutputs };
