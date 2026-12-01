import type { TMessage } from 'librechat-data-provider';
import { reconcileAssistantResponses } from '../messageReconciliation';

const message = ({
  messageId,
  parentMessageId,
  isCreatedByUser = false,
  text = messageId,
}: {
  messageId: string;
  parentMessageId: string;
  isCreatedByUser?: boolean;
  text?: string;
}) =>
  ({
    messageId,
    parentMessageId,
    isCreatedByUser,
    text,
  }) as TMessage;

describe('reconcileAssistantResponses', () => {
  it('restores original branches and descendants after a truncated regenerate run', () => {
    const user = message({ messageId: 'user-1', parentMessageId: 'root', isCreatedByUser: true });
    const original = message({ messageId: 'response-1', parentMessageId: 'user-1' });
    const followUp = message({
      messageId: 'user-2',
      parentMessageId: 'response-1',
      isCreatedByUser: true,
    });
    const followUpResponse = message({ messageId: 'response-3', parentMessageId: 'user-2' });
    const regenerated = message({ messageId: 'response-2', parentMessageId: 'user-1' });
    const history = [user, original, followUp, followUpResponse];

    const restored = reconcileAssistantResponses([user, regenerated], 'response-1_', history);

    expect(restored).toEqual([user, original, followUp, followUpResponse, regenerated]);
    expect(history).toEqual([user, original, followUp, followUpResponse]);
  });

  it('prefers authoritative final records when restoring regenerate history', () => {
    const original = message({ messageId: 'response-1', parentMessageId: 'user-1', text: 'old' });
    const updated = message({ messageId: 'response-1', parentMessageId: 'user-1', text: 'new' });
    const regenerated = message({ messageId: 'response-2', parentMessageId: 'user-1' });

    expect(reconcileAssistantResponses([updated, regenerated], 'response-1_', [original])).toEqual([
      updated,
      regenerated,
    ]);
  });
  it('removes a superseded optimistic assistant response', () => {
    const user = message({
      messageId: 'user-1',
      parentMessageId: 'root',
      isCreatedByUser: true,
    });
    const placeholder = message({ messageId: 'user-1_', parentMessageId: 'user-1' });
    const serverResponse = message({ messageId: 'response-1', parentMessageId: 'user-1' });

    expect(reconcileAssistantResponses([user, placeholder, serverResponse])).toEqual([
      user,
      serverResponse,
    ]);
  });

  it('preserves genuine regenerated assistant siblings', () => {
    const firstResponse = message({ messageId: 'response-1', parentMessageId: 'user-1' });
    const regeneratedResponse = message({ messageId: 'response-2', parentMessageId: 'user-1' });

    expect(reconcileAssistantResponses([firstResponse, regeneratedResponse])).toEqual([
      firstResponse,
      regeneratedResponse,
    ]);
  });

  it('removes a regenerate placeholder whose id is based on the replaced response', () => {
    const placeholder = message({
      messageId: 'previous-response_',
      parentMessageId: 'user-1',
    });
    const serverResponse = message({ messageId: 'response-2', parentMessageId: 'user-1' });

    expect(
      reconcileAssistantResponses([placeholder, serverResponse], placeholder.messageId),
    ).toEqual([serverResponse]);
  });

  it('keeps the latest copy when a stream publishes the same message id twice', () => {
    const earlier = message({
      messageId: 'response-1',
      parentMessageId: 'user-1',
      text: 'partial',
    });
    const latest = message({
      messageId: 'response-1',
      parentMessageId: 'user-1',
      text: 'complete',
    });

    expect(reconcileAssistantResponses([earlier, latest])).toEqual([latest]);
  });

  it('keeps an optimistic response until its server replacement exists', () => {
    const placeholder = message({ messageId: 'user-1_', parentMessageId: 'user-1' });

    expect(reconcileAssistantResponses([placeholder])).toEqual([placeholder]);
  });
});
