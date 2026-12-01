import { randomUUID } from 'crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  MOCK_ENDPOINTS,
  NEW_CHAT_PATH,
  getAccessToken,
  replyPrompt,
  replyText,
  requestJson,
} from './helpers';

const NO_PARENT = '00000000-0000-0000-0000-000000000000';
const ENFORCED_SPEC_NAME = 'e2e-mock-provider-a';

type AgentStartResponse = {
  conversationId: string;
  streamId: string;
  status: string;
};

const uniqueName = (prefix: string) => `${prefix} ${Date.now()}-${Math.floor(Math.random() * 1e4)}`;

async function waitForStreamReply(page: Page, token: string, streamId: string, expected: string) {
  await page.evaluate(
    async ({ accessToken, expectedText, currentStreamId }) => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 60000);
      let buffered = '';

      try {
        const response = await fetch(
          `/api/agents/chat/stream/${encodeURIComponent(currentStreamId)}?resume=true`,
          {
            method: 'GET',
            credentials: 'include',
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          },
        );

        if (!response.ok || !response.body) {
          throw new Error(`Expected stream to return 2xx, got ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }

          buffered += decoder.decode(value, { stream: true });
          if (buffered.includes(expectedText)) {
            await reader.cancel();
            return;
          }

          if (buffered.includes('event: error')) {
            await reader.cancel();
            throw new Error(`Stream emitted an error before ${expectedText}:\n${buffered}`);
          }
        }
      } finally {
        window.clearTimeout(timeout);
      }

      throw new Error(`Timed out waiting for ${expectedText}. Latest stream:\n${buffered}`);
    },
    { accessToken: token, currentStreamId: streamId, expectedText: expected },
  );
}

test.describe('enforced model specs', () => {
  test.skip(
    process.env.E2E_MODEL_SPECS_ENFORCE !== 'true',
    'requires E2E_MODEL_SPECS_ENFORCE=true',
  );

  test('rebuilds a valid enforced spec from the backend preset when the request is stale', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const label = uniqueName('reported-spec').replace(/\s+/g, '-');

    await page.goto(NEW_CHAT_PATH, { timeout: 10000 });
    const token = await getAccessToken(page);
    const userMessageId = randomUUID();
    const start = await requestJson<AgentStartResponse>(page, {
      path: `/api/agents/chat/${encodeURIComponent(MOCK_ENDPOINTS[0].label)}`,
      token,
      method: 'POST',
      body: {
        text: replyPrompt(label),
        sender: 'User',
        clientTimestamp: new Date().toLocaleString('sv').replace(' ', 'T'),
        isCreatedByUser: true,
        parentMessageId: NO_PARENT,
        conversationId: 'new',
        messageId: userMessageId,
        responseMessageId: `${userMessageId}_`,
        endpoint: MOCK_ENDPOINTS[0].label,
        endpointType: 'custom',
        model: { stale: 'cached-client-value' },
        agent_id: 'agent_from_cached_client_state',
        spec: ENFORCED_SPEC_NAME,
        isTemporary: false,
        isRegenerate: false,
        error: false,
      },
    });

    expect(start.status).toBe('started');
    expect(start.conversationId).toBeTruthy();

    await waitForStreamReply(page, token, start.streamId, replyText(label));
  });

  test('rejects an invalid enforced spec without creating a conversation', async ({ page }) => {
    await page.goto(NEW_CHAT_PATH, { timeout: 10000 });
    const token = await getAccessToken(page);
    const conversationId = randomUUID();
    const userMessageId = randomUUID();
    const response = await page.request.post(
      `/api/agents/chat/${encodeURIComponent(MOCK_ENDPOINTS[0].label)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          text: replyPrompt('invalid-spec'),
          sender: 'User',
          isCreatedByUser: true,
          parentMessageId: NO_PARENT,
          conversationId,
          messageId: userMessageId,
          responseMessageId: `${userMessageId}_`,
          endpoint: MOCK_ENDPOINTS[0].label,
          endpointType: 'custom',
          model: MOCK_ENDPOINTS[0].model,
          spec: 'e2e-nonexistent-model-spec',
          isTemporary: false,
          isRegenerate: false,
          error: false,
        },
      },
    );

    // Chat validation errors use the SSE error envelope before a run can start.
    const body = await response.text();
    expect(body).toContain('event: error');
    expect(body).toContain('Invalid model spec');
    expect(body).not.toContain('streamId');
    const conversation = await page.request.get(
      `/api/convos/${encodeURIComponent(conversationId)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(conversation.status()).toBe(404);
  });
});
