import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  apiBaseUrl,
  ClassificationMode,
  Constants,
  DataClassification,
  request,
} from 'librechat-data-provider';
import type { Dispatch, SetStateAction } from 'react';
import type {
  AgentBuilderClarificationToolInputV1,
  AgentDraftBundleV1,
  TConversation,
  TEndpointOption,
  TMessage,
  TSubmission,
} from 'librechat-data-provider';
import { useResumableSSE } from '~/hooks/SSE';
import { useLocalize } from '~/hooks';
import { getAllContentText } from '~/utils';
import { extractAgentClarificationFromPayload } from './agentClarification';
import { extractAgentPlanFromPayload } from './agentPlan';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  isIncomplete?: boolean;
  clarification?: AgentBuilderClarificationToolInputV1;
  agentPlan?: AgentDraftBundleV1;
}

interface UseAgentCreatorChatOptions {
  provider: string;
  model: string;
  dataClassification: 'unclassified' | 'protected_b';
}

interface UseAgentCreatorChatReturn {
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<boolean>;
  stopGeneration: () => Promise<void>;
  isStreaming: boolean;
  error: string | null;
  clearChat: () => Promise<void>;
}

const BUILDER_RUN_INDEX = 2;

async function abortBuilderStream({
  streamId,
  conversationId,
}: {
  streamId?: string;
  conversationId?: string;
}) {
  if (!streamId && (!conversationId || conversationId === Constants.NEW_CONVO)) {
    return;
  }

  await request.post(`${apiBaseUrl()}/api/agents/chat/abort`, {
    streamId,
    conversationId,
    isTemporary: true,
  });
}

function toChatMessage(message: TMessage): ChatMessage {
  const role = message.isCreatedByUser === true ? 'user' : 'assistant';
  return {
    id: message.messageId,
    role,
    content: getAllContentText(message),
    isIncomplete: message.unfinished === true,
    clarification:
      role === 'assistant'
        ? (extractAgentClarificationFromPayload(message) ?? undefined)
        : undefined,
    agentPlan:
      role === 'assistant' ? (extractAgentPlanFromPayload(message) ?? undefined) : undefined,
  };
}

export function useAgentCreatorChat({
  provider,
  model,
  dataClassification,
}: UseAgentCreatorChatOptions): UseAgentCreatorChatReturn {
  const localize = useLocalize();
  const messagesRef = useRef<TMessage[]>([]);
  const conversationIdRef = useRef<string>(Constants.NEW_CONVO as string);
  const streamIdRef = useRef<string | null>(null);
  const isStreamingRef = useRef(false);
  const [messages, setRenderedMessages] = useState<TMessage[]>([]);
  const [submission, setSubmission] = useState<TSubmission | null>(null);
  const [isStreaming, setIsStreamingState] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setMessages = useCallback((nextMessages: TMessage[]) => {
    messagesRef.current = nextMessages;
    setRenderedMessages(nextMessages);
    const latestMessage = nextMessages.at(-1);
    if (latestMessage?.error === true) {
      setError(getAllContentText(latestMessage));
    }
  }, []);

  const getMessages = useCallback(() => messagesRef.current, []);

  const setIsStreaming = useCallback<Dispatch<SetStateAction<boolean>>>((value) => {
    setIsStreamingState((current) => {
      const resolved = typeof value === 'function' ? value(current) : value;
      isStreamingRef.current = resolved;
      return resolved;
    });
  }, []);

  const onConversationStarted = useCallback((conversationId: string) => {
    conversationIdRef.current = conversationId;
  }, []);

  const chatHelpers = useMemo(
    () => ({
      getMessages,
      setMessages,
      setIsSubmitting: setIsStreaming,
    }),
    [getMessages, setIsStreaming, setMessages],
  );

  const { streamId } = useResumableSSE(submission, chatHelpers, true, BUILDER_RUN_INDEX, {
    embedded: true,
    onConversationStarted,
  });

  useEffect(() => {
    streamIdRef.current = streamId;
  }, [streamId]);

  useEffect(
    () => () => {
      if (!isStreamingRef.current) {
        return;
      }
      void abortBuilderStream({
        streamId: streamIdRef.current ?? undefined,
        conversationId: conversationIdRef.current,
      }).catch((abortError) => {
        console.error('[AgentCreatorChat] Failed to abort generation during cleanup:', abortError);
      });
    },
    [],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isStreamingRef.current) {
        return false;
      }
      if (!provider || !model) {
        setError(localize('com_agents_builder_chat_no_model_selected'));
        return false;
      }

      const currentMessages = messagesRef.current;
      const latestMessage = currentMessages.at(-1);
      const userMessageId = uuidv4();
      const responseMessageId = `${userMessageId}_`;
      const conversationId = conversationIdRef.current;
      const classificationMode =
        dataClassification === DataClassification.protected_b
          ? ClassificationMode.protected_b
          : ClassificationMode.unclassified;
      const userMessage: TMessage = {
        text,
        sender: 'User',
        isCreatedByUser: true,
        parentMessageId: latestMessage?.messageId ?? Constants.NO_PARENT,
        conversationId,
        messageId: userMessageId,
        error: false,
      };
      const initialResponse: TMessage = {
        text: '',
        sender: localize('com_agents_builder_page_describe_title'),
        isCreatedByUser: false,
        parentMessageId: userMessageId,
        conversationId,
        messageId: responseMessageId,
        endpoint: provider,
        model,
        content: [],
        unfinished: false,
        error: false,
      };
      const conversation: Partial<TConversation> = {
        conversationId,
        endpoint: provider,
        model,
        classification: dataClassification,
        classificationMode,
        dataClassification,
      };
      const endpointOption = {
        endpoint: provider,
        model,
        classification: dataClassification,
        classificationMode,
        dataClassification,
      } as TEndpointOption;

      setError(null);
      setIsStreaming(true);
      setMessages([...currentMessages, userMessage, initialResponse]);
      setSubmission({
        builder: true,
        conversation,
        endpointOption,
        userMessage,
        initialResponse,
        messages: currentMessages,
        isTemporary: true,
      });
      return true;
    },
    [dataClassification, localize, model, provider, setIsStreaming, setMessages],
  );

  const stopGeneration = useCallback(async () => {
    const activeStreamId = streamIdRef.current ?? undefined;
    const activeConversationId = conversationIdRef.current;
    const currentMessages = messagesRef.current;
    const latestMessage = currentMessages.at(-1);

    setSubmission(null);
    setIsStreaming(false);
    if (latestMessage?.isCreatedByUser === false) {
      const completedMessages = currentMessages.slice(0, -1);
      setMessages(
        getAllContentText(latestMessage).trim().length === 0
          ? completedMessages
          : [
              ...completedMessages,
              {
                ...latestMessage,
                unfinished: true,
              },
            ],
      );
    }

    await abortBuilderStream({
      streamId: activeStreamId,
      conversationId: activeConversationId,
    }).catch((abortError) => {
      console.error('[AgentCreatorChat] Failed to stop generation:', abortError);
    });
  }, [setIsStreaming, setMessages]);

  const clearChat = useCallback(async () => {
    const wasStreaming = isStreamingRef.current;
    const activeStreamId = streamIdRef.current ?? undefined;
    const activeConversationId = conversationIdRef.current;
    setSubmission(null);
    setMessages([]);
    setError(null);
    setIsStreaming(false);
    streamIdRef.current = null;
    conversationIdRef.current = Constants.NEW_CONVO as string;

    if (!wasStreaming || (!activeStreamId && activeConversationId === Constants.NEW_CONVO)) {
      return;
    }
    await abortBuilderStream({
      streamId: activeStreamId,
      conversationId: activeConversationId,
    }).catch((abortError) => {
      console.error('[AgentCreatorChat] Failed to abort generation during reset:', abortError);
    });
  }, [setIsStreaming, setMessages]);

  const renderedMessages = useMemo(() => messages.map(toChatMessage), [messages]);

  return {
    messages: renderedMessages,
    sendMessage,
    stopGeneration,
    isStreaming,
    error,
    clearChat,
  };
}
