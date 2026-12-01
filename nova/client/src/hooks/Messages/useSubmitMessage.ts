import { useCallback } from 'react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import type { TConversation } from 'librechat-data-provider';
import { replaceSpecialVars } from 'librechat-data-provider';
import type { TOptions } from '~/common';
import { useChatContext, useChatFormContext, useAddedChatContext } from '~/Providers';
import { useAuthContext } from '~/hooks/AuthContext';
import { useLatestMessage } from '~/hooks/Messages/useLatestMessage';
import { mainTextareaId } from '~/common';
import { ensureAgentsEndpointAgentId } from '~/utils';
import store from '~/store';

export default function useSubmitMessage() {
  const { user } = useAuthContext();
  const methods = useChatFormContext();
  const { conversation: addedConvo } = useAddedChatContext();
  const { ask, conversation, index, getMessages, setMessages } = useChatContext();
  const latestMessage = useLatestMessage(index);
  const autoSendPrompts = useRecoilValue(store.autoSendPrompts);
  const setActivePrompt = useSetRecoilState(store.activePromptByIndex(index));

  const submitMessage = useCallback(
    (data?: { text: string }, options?: TOptions) => {
      if (!data) {
        return console.warn('No data provided to submitMessage');
      }
      const rootMessages = getMessages();
      const isLatestInRootMessages = rootMessages?.some(
        (message) => message.messageId === latestMessage?.messageId,
      );
      if (!isLatestInRootMessages && latestMessage) {
        setMessages([...(rootMessages || []), latestMessage]);
      }

      const conversationWithOverride = options?.conversationOverride
        ? ({
            ...(conversation ?? {}),
            ...options.conversationOverride,
          } as TConversation)
        : conversation;
      const normalizedConversation = conversationWithOverride
        ? ensureAgentsEndpointAgentId(conversationWithOverride)
        : null;
      const normalizedAddedConvo = ensureAgentsEndpointAgentId(options?.addedConvo ?? addedConvo);
      let resolvedConversationOverride = options?.conversationOverride;

      if (options?.conversationOverride != null) {
        resolvedConversationOverride = normalizedConversation ?? options.conversationOverride;
      } else if (normalizedConversation !== conversation) {
        resolvedConversationOverride = normalizedConversation ?? undefined;
      }

      const submitted = ask(
        {
          text: data.text,
        },
        {
          ...options,
          addedConvo: normalizedAddedConvo ?? undefined,
          conversationOverride: resolvedConversationOverride,
        },
      );
      if (submitted === false) {
        return false;
      }
      methods.reset();

      // Return focus to the textarea after sending so keyboard users can
      // continue typing without needing to manually re-focus the input.
      requestAnimationFrame(() => {
        document.getElementById(mainTextareaId)?.focus();
      });
    },
    [addedConvo, ask, conversation, getMessages, latestMessage, methods, setMessages],
  );

  const submitPrompt = useCallback(
    (text: string) => {
      const parsedText = replaceSpecialVars({ text, user });
      if (autoSendPrompts) {
        submitMessage({ text: parsedText });
        return;
      }

      const textarea = document.getElementById(mainTextareaId) as HTMLTextAreaElement | null;
      const currentText = textarea?.value ?? methods.getValues('text');
      const newText = currentText.trim().length > 1 ? `\n${parsedText}` : parsedText;
      setActivePrompt(newText);
    },
    [autoSendPrompts, submitMessage, setActivePrompt, methods, user],
  );

  return { submitMessage, submitPrompt };
}
