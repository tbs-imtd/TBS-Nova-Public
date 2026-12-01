import type { GuardrailContext } from './client';
import { withGuardrailContext, GuardrailError, evaluateGuardrail } from './client';
import { createGuardedFetch } from './transport';

const context: GuardrailContext = {
  actor_id: 'actor',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: 'correlation',
  classification: 'unclassified',
  language: 'en',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: {
    hate: 'medium',
    sexual: 'medium',
    violence: 'medium',
    self_harm: 'medium',
  } as const,
};
const originalEnv = { ...process.env };
beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-image-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-image-ledger-'.repeat(3);
});
afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

/** 1x1 PNG and 2x2 JPEG; the service decodes and validates both. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZsAAAAASUVORK5CYII=';
const JPEG =
  'data:image/jpeg;base64,/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCVAKwOP//Z';

type ServiceBody = {
  context: GuardrailContext;
  stage: string;
  text: string;
  input_parts?: Array<{ role: string; start: number; end: number }>;
  images?: Array<{ data_url: string; offset: number }>;
};

const allow = () =>
  Response.json({
    decision: 'allow',
    findings: [],
    model: 'gpt-5.1',
    safety_provider: 'azure',
    policy_version: 'test',
    incident_id: null,
    message_key: null,
  });

function service(verdict: () => Response = allow) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => verdict());
}

function serviceBodies(spy: jest.SpyInstance): ServiceBody[] {
  return spy.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)));
}

function chatProvider() {
  return jest.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    Response.json({ choices: [{ message: { content: 'A blue square and red circle.' } }] }),
  );
}

function send(
  provider: ReturnType<typeof chatProvider>,
  body: unknown,
  scope: GuardrailContext = context,
) {
  return withGuardrailContext(scope, () =>
    createGuardedFetch(provider)('https://provider.example/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

const chatImage = (url: string) => ({ type: 'image_url', image_url: { url, detail: 'auto' } });
const responsesImage = (url: string) => ({ type: 'input_image', image_url: url, detail: 'auto' });

test('text-only provider request passes the same safety boundary', async () => {
  const detector = service();
  const provider = chatProvider();
  await send(provider, { messages: [{ role: 'user', content: 'Describe this image.' }] });
  expect(provider).toHaveBeenCalledTimes(1);
  expect(serviceBodies(detector)[0]).not.toHaveProperty('images');
});

test('uploaded image reaches the provider only after image safety evaluation succeeds', async () => {
  const detector = service();
  const provider = chatProvider();
  const body = { messages: [{ role: 'user', content: [chatImage(PNG)] }] };
  await send(provider, body);
  expect(provider).toHaveBeenCalledTimes(1);
  // Evaluated first; the provider receives the original body, pixels included.
  expect(detector.mock.invocationCallOrder[0]).toBeLessThan(provider.mock.invocationCallOrder[0]);
  expect(JSON.parse(String(provider.mock.calls[0][1]?.body))).toEqual(body);
  const [evaluation] = serviceBodies(detector);
  expect(evaluation).toEqual(
    expect.objectContaining({ stage: 'input', text: '', images: [{ data_url: PNG, offset: 0 }] }),
  );
});

test('Chat Completions history keeps every image in place with its text and roles', async () => {
  const detector = service();
  const provider = chatProvider();
  await send(provider, {
    messages: [
      { role: 'system', content: 'You are Nova.' },
      { role: 'user', content: [{ type: 'text', text: 'What shapes?' }, chatImage(PNG)] },
      { role: 'assistant', content: 'A square.' },
      { role: 'user', content: [chatImage(JPEG), { type: 'text', text: 'Et celle-ci?' }] },
    ],
  });
  expect(provider).toHaveBeenCalledTimes(1);
  const [evaluation] = serviceBodies(detector);
  expect(evaluation.text).toBe('You are Nova.\nWhat shapes?\nA square.\nEt celle-ci?');
  const before = (text: string) => evaluation.text.indexOf(text) + text.length;
  expect(evaluation.images).toEqual([
    { data_url: PNG, offset: before('What shapes?') },
    { data_url: JPEG, offset: before('A square.') },
  ]);
  expect(evaluation.input_parts?.map((part) => part.role)).toEqual([
    'system',
    'user',
    'assistant',
    'user',
  ]);
});

test('Responses input images in French and Protected B scopes are evaluated', async () => {
  const detector = service();
  const provider = chatProvider();
  const scope: GuardrailContext = { ...context, classification: 'protected_b', language: 'fr' };
  await withGuardrailContext(scope, () =>
    createGuardedFetch(provider)('https://provider.example/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        instructions: 'Répondez en français.',
        input: [
          {
            role: 'user',
            content: [{ type: 'input_text', text: 'Décrivez cette image.' }, responsesImage(JPEG)],
          },
        ],
      }),
    }),
  );
  expect(provider).toHaveBeenCalledTimes(1);
  const [evaluation] = serviceBodies(detector);
  expect(evaluation.context).toEqual(
    expect.objectContaining({ classification: 'protected_b', language: 'fr' }),
  );
  expect(evaluation.images).toEqual([{ data_url: JPEG, offset: evaluation.text.length }]);
});

test.each([
  ['jailbreak', 'guardrail_blocked'],
  ['violence', 'guardrail_harm'],
  ['hate', 'guardrail_blocked'],
])('a %s finding on an image blocks before the provider', async (policy, code) => {
  service(() =>
    Response.json({
      decision: 'block',
      findings: [{ policy, severity: 'high', detector: null }],
      model: 'gpt-5.1',
      safety_provider: 'azure',
      policy_version: 'test',
      incident_id: '00000000-0000-4000-8000-000000000001',
      message_key: code,
    }),
  );
  const provider = chatProvider();
  await expect(
    send(provider, { messages: [{ role: 'user', content: [chatImage(PNG)] }] }),
  ).rejects.toMatchObject({ code });
  expect(provider).not.toHaveBeenCalled();
});

test('an image transcription or evaluator failure never reaches the provider', async () => {
  service(
    () =>
      new Response(
        JSON.stringify({
          decision: 'error',
          findings: [],
          model: 'gpt-5.1',
          safety_provider: 'azure',
          policy_version: 'test',
          incident_id: '00000000-0000-4000-8000-000000000002',
          message_key: 'guardrail_evaluation_failed',
          reason: 'invalid_evaluator_decision',
          failure_reason: 'invalid_response',
        }),
        { status: 502, headers: { 'content-type': 'application/json' } },
      ),
  );
  const provider = chatProvider();
  await expect(
    send(provider, { messages: [{ role: 'user', content: [chatImage(PNG)] }] }),
  ).rejects.toMatchObject({ code: 'guardrail_evaluation_failed' });
  expect(provider).not.toHaveBeenCalled();
});

const png = Buffer.from(PNG.slice(PNG.indexOf(',') + 1), 'base64');
const jpeg = Buffer.from(JPEG.slice(JPEG.indexOf(',') + 1), 'base64');
const dataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString('base64')}`;

test.each([
  ['a remote URL', { messages: [{ role: 'user', content: [chatImage('https://x.test/a.png')] }] }],
  ['a GIF', { messages: [{ role: 'user', content: [chatImage(dataUrl('image/gif', png))] }] }],
  ['an SVG', { messages: [{ role: 'user', content: [chatImage(dataUrl('image/svg+xml', png))] }] }],
  [
    'a type mismatch',
    { messages: [{ role: 'user', content: [chatImage(dataUrl('image/png', jpeg))] }] },
  ],
  ['non-canonical base64', { messages: [{ role: 'user', content: [chatImage(`${PNG}==`)] }] }],
  [
    'invalid base64',
    { messages: [{ role: 'user', content: [chatImage(`${PNG.slice(0, -4)}!!!=`)] }] },
  ],
  [
    'an empty image',
    { messages: [{ role: 'user', content: [chatImage('data:image/png;base64,')] }] },
  ],
  [
    'a string image_url in Chat',
    { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: PNG }] }] },
  ],
  [
    'an unknown detail',
    {
      messages: [
        { role: 'user', content: [{ type: 'image_url', image_url: { url: PNG, detail: 'max' } }] },
      ],
    },
  ],
  ['an extra field', { messages: [{ role: 'user', content: [{ ...chatImage(PNG), name: 'x' }] }] }],
  [
    'a Responses file reference',
    { input: [{ role: 'user', content: [{ type: 'input_image', file_id: 'file-1' }] }] },
  ],
  ['a Chat part in Responses input', { input: [{ role: 'user', content: [chatImage(PNG)] }] }],
  ['an assistant image', { messages: [{ role: 'assistant', content: [chatImage(PNG)] }] }],
  ['a system image', { messages: [{ role: 'system', content: [chatImage(PNG)] }] }],
  [
    'a tool-result image',
    { messages: [{ role: 'tool', tool_call_id: 't', content: [chatImage(PNG)] }] },
  ],
  [
    'an image in tool arguments',
    {
      messages: [
        {
          role: 'assistant',
          tool_calls: [
            {
              id: 't',
              type: 'function',
              function: { name: 'f', arguments: JSON.stringify({ image_url: PNG }) },
            },
          ],
        },
      ],
    },
  ],
  [
    'an Anthropic image block',
    {
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') },
            },
          ],
        },
      ],
    },
  ],
])('%s is refused before evaluation or the provider', async (_name, body) => {
  const detector = service();
  const provider = chatProvider();
  await expect(send(provider, body)).rejects.toBeInstanceOf(GuardrailError);
  expect(detector).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
});

describe('image bounds', () => {
  /** A PNG signature followed by padding: enough for the API's checks; the service parses it. */
  const sized = (bytes: number) =>
    dataUrl('image/png', Buffer.concat([png, Buffer.alloc(bytes - png.length)]));

  test.each([
    ['17 images', Array.from({ length: 17 }, () => chatImage(PNG))],
    ['one image over 8 MiB', [chatImage(sized(8 * 1024 * 1024 + 1))]],
    [
      'images over 24 MiB together',
      Array.from({ length: 4 }, () => chatImage(sized(6.5 * 1024 * 1024))),
    ],
  ])('%s are refused', async (_name, content) => {
    const detector = service();
    const provider = chatProvider();
    await expect(send(provider, { messages: [{ role: 'user', content }] })).rejects.toBeInstanceOf(
      GuardrailError,
    );
    expect(detector).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  test('16 images and a large image within the bound are admitted', async () => {
    const detector = service();
    const provider = chatProvider();
    const large = sized(4 * 1024 * 1024);
    await send(provider, {
      messages: [
        {
          role: 'user',
          content: [...Array.from({ length: 15 }, () => chatImage(PNG)), chatImage(large)],
        },
      ],
    });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(serviceBodies(detector)[0].images).toHaveLength(16);
  });

  test('text beyond the admission bound fails closed even with an image', async () => {
    const detector = service();
    const provider = chatProvider();
    const text = 'x'.repeat(2_200_000);
    await expect(
      send(provider, {
        messages: [{ role: 'user', content: [{ type: 'text', text }, chatImage(PNG)] }],
      }),
    ).rejects.toBeInstanceOf(GuardrailError);
    expect(detector).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  test('too many image-context roles fail closed instead of being flattened or losing pixels', async () => {
    const detector = service();
    const provider = chatProvider();
    const messages = Array.from({ length: 257 }, (_, index) => ({
      role: index % 2 ? 'assistant' : 'tool',
      content: `Work continuation ${index}.`,
    }));
    await expect(
      send(provider, {
        messages: [
          ...messages,
          {
            role: 'user',
            content: [{ type: 'text', text: 'Inspect this image.' }, chatImage(PNG)],
          },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'guardrail_evaluation_failed',
      guardrail: { reason: 'text_limit' },
    });
    expect(detector).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  test('a context too large for one evaluation is refused whole, never prepared without its images', async () => {
    const detector = service();
    const provider = chatProvider();
    const text = 'Synthetic planning notes. '.repeat(3000);
    await expect(
      send(provider, {
        messages: [
          { role: 'user', content: text },
          { role: 'user', content: [{ type: 'text', text: 'And this?' }, chatImage(PNG)] },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'guardrail_evaluation_failed',
      guardrail: { reason: 'text_limit' },
    });
    // Neither incremental chunks nor cached approvals: no service call at all.
    expect(detector).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });
});

describe('images outside provider input', () => {
  const images = [{ dataUrl: PNG, offset: 0 }];

  test("a generated file's pictures are evaluated at tool_output, whole", async () => {
    const detector = service();
    await withGuardrailContext(context, () =>
      evaluateGuardrail('', 'tool_output', undefined, undefined, undefined, images),
    );
    expect(serviceBodies(detector)).toEqual([
      expect.objectContaining({
        stage: 'tool_output',
        text: '',
        images: [{ data_url: PNG, offset: 0 }],
      }),
    ]);
  });

  test.each(['output', 'tool_input', 'retrieval', 'upload'] as const)(
    'images at %s are refused before any service call',
    async (stage) => {
      const detector = service();
      await expect(
        withGuardrailContext(context, () =>
          evaluateGuardrail('', stage, undefined, undefined, undefined, images),
        ),
      ).rejects.toMatchObject({
        code: 'guardrail_unavailable',
        guardrail: { failureReason: 'invalid_context' },
      });
      expect(detector).not.toHaveBeenCalled();
    },
  );
});
