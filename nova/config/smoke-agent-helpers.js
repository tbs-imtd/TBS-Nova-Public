const DEFAULT_BASE_URL = process.env.NOVA_QA_BASE_URL ?? 'http://localhost:3081';
const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36 NovaAgentSmoke/1.0';
const NO_PARENT = '00000000-0000-0000-0000-000000000000';

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    cleanup: true,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--no-cleanup') {
      options.cleanup = false;
      continue;
    }
    if (arg === '--base-url') {
      options.baseUrl = argv[index + 1] ?? options.baseUrl;
      index += 1;
      continue;
    }
    if (arg.startsWith('--base-url=')) {
      options.baseUrl = arg.slice('--base-url='.length);
      continue;
    }
    if (arg === '--timeout-ms') {
      options.timeoutMs = Number(argv[index + 1] ?? options.timeoutMs);
      index += 1;
      continue;
    }
    if (arg.startsWith('--timeout-ms=')) {
      options.timeoutMs = Number(arg.slice('--timeout-ms='.length));
    }
  }

  options.baseUrl = options.baseUrl.replace(/\/+$/, '');
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    throw new Error('--timeout-ms must be a positive number');
  }

  return options;
}

function buildHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': DEFAULT_USER_AGENT,
  };
}

function compactBody(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 2000);
}

function parseMaybeJson(text, context) {
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    const body = compactBody(text);
    throw new Error(`${context} returned non-JSON: ${body || error.message}`);
  }
}

async function requestJson(baseUrl, path, { token, method = 'GET', body, timeoutMs } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs ?? DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: token
        ? buildHeaders(token)
        : {
            'Content-Type': 'application/json',
            'User-Agent': DEFAULT_USER_AGENT,
          },
      method,
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${method} ${path} failed: HTTP ${response.status} ${compactBody(text)}`);
    }
    return parseMaybeJson(text, `${method} ${path}`);
  } finally {
    clearTimeout(timeout);
  }
}

function parseSseEvent(block) {
  const event = { event: 'message', data: '' };
  const lines = block.split('\n');
  for (const line of lines) {
    if (line.startsWith('event:')) {
      event.event = line.slice('event:'.length).trim();
    } else if (line.startsWith('data:')) {
      event.data += line.slice('data:'.length).trim();
    }
  }
  return event;
}

async function waitForFinalEvent(baseUrl, token, streamId, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(
      `${baseUrl}/api/agents/chat/stream/${encodeURIComponent(streamId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'User-Agent': DEFAULT_USER_AGENT,
        },
        signal: controller.signal,
      },
    );
    if (!response.ok || !response.body) {
      throw new Error(`Stream subscribe failed: HTTP ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separatorIndex = buffer.indexOf('\n\n');
      while (separatorIndex !== -1) {
        const block = buffer.slice(0, separatorIndex);
        buffer = buffer.slice(separatorIndex + 2);
        const event = parseSseEvent(block);
        if (event.data) {
          const data = JSON.parse(event.data);
          if (event.event === 'error') {
            throw new Error(`Stream error: ${JSON.stringify(data)}`);
          }
          if (data.final === true) {
            return data;
          }
        }
        separatorIndex = buffer.indexOf('\n\n');
      }
    }
  } finally {
    clearTimeout(timeout);
  }

  throw new Error(`Stream ${streamId} ended without a final event`);
}

function walk(value, visit) {
  const stack = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current == null || typeof current !== 'object') {
      continue;
    }
    visit(current);
    if (Array.isArray(current)) {
      for (let index = current.length - 1; index >= 0; index -= 1) {
        stack.push(current[index]);
      }
      continue;
    }
    for (const nested of Object.values(current)) {
      stack.push(nested);
    }
  }
}

async function registerAndLogin({ baseUrl, email, name, password, timeoutMs }) {
  await requestJson(baseUrl, '/api/auth/register', {
    body: {
      confirm_password: password,
      email,
      name,
      password,
    },
    method: 'POST',
    timeoutMs,
  });

  const login = await requestJson(baseUrl, '/api/auth/login', {
    body: { email, password },
    method: 'POST',
    timeoutMs,
  });
  const token = login?.token;
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('Login did not return a bearer token');
  }
  return token;
}

async function assertNovaConfig(baseUrl, token, timeoutMs) {
  const config = await requestJson(baseUrl, '/api/config', {
    token,
    timeoutMs,
  });
  if (config?.appTitle !== 'TBS Nova') {
    throw new Error(`Unexpected appTitle from /api/config: ${config?.appTitle}`);
  }
  return config;
}

async function startAgentChat({ baseUrl, token, agentId, messageId, text, timeoutMs }) {
  const chat = await requestJson(baseUrl, '/api/agents/chat/agents', {
    body: {
      agent_id: agentId,
      conversationId: null,
      dataClassification: 'unclassified',
      endpoint: 'agents',
      endpointType: 'agents',
      isContinued: false,
      isRegenerate: false,
      isTemporary: false,
      messages: [],
      messageId,
      model: agentId,
      parentMessageId: NO_PARENT,
      text,
    },
    method: 'POST',
    timeoutMs,
    token,
  });

  if (typeof chat?.streamId !== 'string' || typeof chat?.conversationId !== 'string') {
    throw new Error(`Chat start did not return stream metadata: ${JSON.stringify(chat)}`);
  }

  return chat;
}

async function deleteAgentIfPresent(baseUrl, token, agentId, timeoutMs) {
  if (!agentId) {
    return;
  }
  try {
    await requestJson(baseUrl, `/api/agents/${encodeURIComponent(agentId)}`, {
      method: 'DELETE',
      timeoutMs,
      token,
    });
  } catch (error) {
    if (!String(error?.message ?? '').includes('HTTP 404')) {
      throw error;
    }
  }
}

module.exports = {
  NO_PARENT,
  assertNovaConfig,
  deleteAgentIfPresent,
  parseArgs,
  registerAndLogin,
  requestJson,
  startAgentChat,
  waitForFinalEvent,
  walk,
};
