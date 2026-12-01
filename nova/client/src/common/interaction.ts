import { InteractionMode } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';

export { InteractionMode };

export function getInteractionMode(conversation: TConversation | null): InteractionMode {
  return conversation?.interactionMode ?? InteractionMode.chat;
}
