/**
 * useAgentCreatorChat – Manages the chat interface for AI-powered agent creation.
 *
 * Uses the real LibreChat agents chat API with the resumable SSE pattern:
 *   1. POST to /api/agents/chat/{provider} → returns { streamId, conversationId }
 *   2. GET SSE on /api/agents/chat/stream/{streamId} to receive streamed events
 *
 * The caller controls which provider + model to use for the governed builder
 * request. Server-side enforcement may override those values for non-admin
 * users based on admin-configured builder defaults.
 *
 * Key implementation details:
 *   - The endpoint in the body must be the provider name (e.g. 'openAI'), NOT 'agents',
 *     so that loadAgent falls through to loadEphemeralAgent.
 *   - `builder: true` tells the server to apply the governed Nova/TBS prompt
 *     and builder model policy instead of trusting any client-authored prompt.
 *   - Conversation threading is handled server-side via conversationId + parentMessageId,
 *     so we only send the current user message text (not the full history).
 */
import { useState, useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { SSE } from 'sse.js';
import { request, Constants, apiBaseUrl } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { useAuthContext } from '~/hooks/AuthContext';
import { getAllContentText } from '~/utils';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface UseAgentCreatorChatOptions {
  /** The provider endpoint name (e.g. 'openAI', 'anthropic') */
  provider: string;
  /** The model name (e.g. 'gpt-4o', 'claude-3-opus') */
  model: string;
}

interface UseAgentCreatorChatReturn {
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<boolean>;
  isStreaming: boolean;
  error: string | null;
  clearChat: () => void;
}

/**
 * Extracts text from agent stream events across the different payload shapes
 * used by resumable SSE chunks.
 */
function extractStreamText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return '';
  }

  const record = payload as Record<string, unknown>;

  // Direct text payloads (legacy/simple mode)
  if (typeof record.text === 'string' && record.text.length > 0) {
    return record.text;
  }
  if (typeof record.response === 'string' && record.response.length > 0) {
    return record.response;
  }

  // on_message_delta / on_reasoning_delta payloads: { event, data: { delta: { content } } }
  const eventData = (record.data ?? record) as Record<string, unknown>;
  const delta = (eventData.delta ?? {}) as Record<string, unknown>;
  const content = delta.content;

  const extractTextPart = (part: unknown): string => {
    if (!part || typeof part !== 'object') {
      return '';
    }
    const p = part as Record<string, unknown>;
    if (p.type !== 'text' || p.text == null) {
      return '';
    }
    if (typeof p.text === 'string') {
      return p.text;
    }
    if (typeof p.text === 'object' && p.text != null) {
      const textObj = p.text as Record<string, unknown>;
      if (typeof textObj.value === 'string') {
        return textObj.value;
      }
    }
    return '';
  };

  if (Array.isArray(content)) {
    return content.map(extractTextPart).filter(Boolean).join('');
  }
  if (typeof content === 'object' && content != null) {
    return extractTextPart(content);
  }
  if (typeof content === 'string') {
    return content;
  }

  return '';
}

/**
 * Manages the chat state and communication for the agent creator.
 * Uses the real LibreChat agents API with proper auth and SSE streaming.
 *
 * @param options.provider - Which provider to send requests through
 * @param options.model    - Which model to use for generation
 */
export function useAgentCreatorChat({
  provider,
  model,
}: UseAgentCreatorChatOptions): UseAgentCreatorChatReturn {
  const { token } = useAuthContext();
  const localize = useLocalize();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // SSE reference for cleanup
  const sseRef = useRef<SSE | null>(null);
  // Tracks the real conversation ID assigned by the server after the first message
  const conversationIdRef = useRef<string>(Constants.NEW_CONVO as string);
  // Tracks the latest response message ID for parent threading
  const parentMessageIdRef = useRef<string>(Constants.NO_PARENT as string);

  const sendMessage = useCallback(
    async (text: string) => {
      if (!text.trim() || isStreaming) {
        return false;
      }
      if (!provider || !model) {
        setError(localize('com_agents_builder_chat_no_model_selected'));
        return false;
      }

      setError(null);

      // Add user message + empty assistant placeholder to UI
      const userMsg: ChatMessage = { id: uuidv4(), role: 'user', content: text.trim() };
      const assistantMsgId = uuidv4();

      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantMsgId, role: 'assistant', content: '' },
      ]);

      setIsStreaming(true);

      try {
        // Close any previous SSE connection
        sseRef.current?.close();

        const messageId = uuidv4();

        // POST URL: /api/agents/chat/{provider}
        // The provider in the path triggers the ephemeral agent code path
        const serverUrl = `${apiBaseUrl()}/api/agents/chat/${encodeURIComponent(provider)}`;

        // Build payload matching LibreChat's expected format.
        //   - endpoint: must be the provider name (NOT 'agents') so buildOptions
        //     falls through to loadEphemeralAgent
        //   - builder: enables the governed builder mode server-side
        //   - conversationId + parentMessageId: server handles message history
        const payload = {
          text: text.trim(),
          endpoint: provider,
          model,
          builder: true,
          messageId,
          conversationId: conversationIdRef.current,
          parentMessageId: parentMessageIdRef.current,
        };

        // Phase 1: POST to start generation — returns { streamId, conversationId }
        const startResponse = (await request.post(serverUrl, payload)) as {
          streamId: string;
          conversationId?: string;
        };

        const { streamId } = startResponse;

        // Persist the real conversation ID for subsequent messages
        if (startResponse.conversationId) {
          conversationIdRef.current = startResponse.conversationId;
        }

        // Phase 2: Subscribe to the SSE stream for streamed output
        const streamUrl = `${apiBaseUrl()}/api/agents/chat/stream/${encodeURIComponent(streamId)}`;

        const sse = new SSE(streamUrl, {
          headers: { Authorization: `Bearer ${token}` },
          method: 'GET',
        });
        sseRef.current = sse;

        let accumulatedContent = '';

        sse.addEventListener('message', (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data);

            // ── Final event: generation complete ──
            if (data.final != null) {
              // Some providers/flows emit little or no delta text; ensure we still
              // render the final assistant message content from the final payload.
              const finalText =
                getAllContentText(data.responseMessage) ||
                (typeof data.responseMessage?.text === 'string' ? data.responseMessage.text : '');
              if (finalText && !accumulatedContent) {
                accumulatedContent = finalText;
              }
              if (accumulatedContent) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulatedContent } : m,
                  ),
                );
              }

              if (data.responseMessage?.messageId) {
                parentMessageIdRef.current = data.responseMessage.messageId;
              }
              if (data.conversation?.conversationId) {
                conversationIdRef.current = data.conversation.conversationId;
              }
              sse.close();
              setIsStreaming(false);
              return;
            }

            // ── Created event: server acknowledged the request ──
            if (data.created != null) {
              return;
            }

            // ── Content chunks (the actual streamed text) ──
            if (data.type != null && data.text != null) {
              accumulatedContent += data.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: accumulatedContent } : m,
                ),
              );
              return;
            }

            // ── Step events (tool calls etc.) — skip for chat creator ──
            if (data.event != null) {
              const streamText = extractStreamText(data);
              if (streamText) {
                accumulatedContent += streamText;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulatedContent } : m,
                  ),
                );
              }
              return;
            }

            // ── Legacy message format fallback ──
            if (data.message != null) {
              const responseText = data.text ?? data.response ?? '';
              if (responseText) {
                accumulatedContent += responseText;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: accumulatedContent } : m,
                  ),
                );
              }
            }
          } catch {
            // Skip unparseable SSE frames
          }
        });

        sse.addEventListener('error', (e: MessageEvent) => {
          // @ts-expect-error -- sse.js types don't expose responseCode
          const responseCode = e.responseCode;
          console.error('[AgentCreatorChat] SSE error:', { responseCode, data: e.data });

          sse.close();
          setIsStreaming(false);

          // Show a helpful error in the assistant bubble if nothing was streamed
          if (!accumulatedContent) {
            const errorContent = responseCode
              ? localize('com_agents_builder_chat_request_failed', { code: String(responseCode) })
              : localize('com_agents_builder_chat_connection_lost');

            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: errorContent } : m)),
            );
          }
        });

        sse.addEventListener('abort', () => {
          setIsStreaming(false);
        });

        // Open the SSE connection
        sse.stream();
        return true;
      } catch (err) {
        console.error('[AgentCreatorChat] Error starting generation:', err);

        const errorMessage =
          err instanceof Error
            ? err.message
            : localize('com_agents_builder_chat_generation_failed');
        setError(errorMessage);

        // Show error in the assistant bubble
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content:
                    m.content ||
                    localize('com_agents_builder_chat_error_with_message', {
                      message: errorMessage,
                    }),
                }
              : m,
          ),
        );
        setIsStreaming(false);
        return true;
      }
    },
    [isStreaming, model, provider, token, localize],
  );

  const clearChat = useCallback(() => {
    sseRef.current?.close();
    // Reset conversation tracking for a fresh start
    conversationIdRef.current = Constants.NEW_CONVO as string;
    parentMessageIdRef.current = Constants.NO_PARENT as string;
    setMessages([]);
    setError(null);
    setIsStreaming(false);
  }, []);

  return { messages, sendMessage, isStreaming, error, clearChat };
}
