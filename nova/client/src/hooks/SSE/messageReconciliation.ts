import type { TMessage } from 'librechat-data-provider';

/**
 * Streaming starts with an optimistic assistant message whose id is normally
 * derived from its parent (`${parentMessageId}_`). Regeneration instead derives
 * it from the response being replaced, so callers can provide that id explicitly.
 * Once the server-assigned response arrives, both records can briefly coexist in
 * the query cache. The message tree treats them as real siblings and renders a
 * misleading "2 / 2" branch switcher until the next server refresh replaces the
 * cache.
 *
 * Keep genuine response branches intact: only the reserved optimistic id is
 * removed, and only when a server-assigned assistant response for the same
 * parent is present. Duplicate ids are also collapsed in favour of the latest
 * record, which contains the newest streamed content.
 */
export function reconcileAssistantResponses(
  messages: TMessage[],
  preliminaryResponseId?: string | null,
  previousMessages?: TMessage[],
): TMessage[] {
  // Preserve branch positions as well as history: sibling selection uses their array order.
  let combinedMessages = messages;
  if (previousMessages?.length) {
    combinedMessages = [...previousMessages];
    const indexByMessageId = new Map<string, number>();
    for (let index = 0; index < combinedMessages.length; index++) {
      indexByMessageId.set(combinedMessages[index].messageId, index);
    }
    for (const message of messages) {
      const previousIndex = indexByMessageId.get(message.messageId);
      if (previousIndex != null) {
        combinedMessages[previousIndex] = message;
      } else {
        indexByMessageId.set(message.messageId, combinedMessages.length);
        combinedMessages.push(message);
      }
    }
  }
  const lastIndexByMessageId = new Map<string, number>();
  const parentsWithServerResponse = new Set<string>();

  const isOptimisticResponse = (message: TMessage) => {
    const parentMessageId = message.parentMessageId;
    return (
      message.isCreatedByUser !== true &&
      !!parentMessageId &&
      (message.messageId === `${parentMessageId}_` || message.messageId === preliminaryResponseId)
    );
  };

  for (let index = 0; index < combinedMessages.length; index++) {
    const message = combinedMessages[index];
    lastIndexByMessageId.set(message.messageId, index);

    const parentMessageId = message.parentMessageId;
    if (message.isCreatedByUser !== true && parentMessageId && !isOptimisticResponse(message)) {
      parentsWithServerResponse.add(parentMessageId);
    }
  }

  const reconciled = combinedMessages.filter((message, index) => {
    if (lastIndexByMessageId.get(message.messageId) !== index) {
      return false;
    }

    const parentMessageId = message.parentMessageId;
    const isSupersededPlaceholder =
      isOptimisticResponse(message) &&
      !!parentMessageId &&
      parentsWithServerResponse.has(parentMessageId);

    return !isSupersededPlaceholder;
  });

  return reconciled.length === combinedMessages.length ? combinedMessages : reconciled;
}
