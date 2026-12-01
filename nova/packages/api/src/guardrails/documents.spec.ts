import { FileSources } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { MCPManager } from '~/mcp/MCPManager';
import type { GuardrailInputPart } from './segments';
import type { GuardrailContext } from './client';
import type { ServerRequest } from '~/types';
import { buildAgentScopedContext, agentScopedDocumentContext } from '~/agents/attachments';
import { extractFileContext, extractFileContextDocuments } from '~/files/context';
import { invalidateGuardrailCapabilities } from './incremental/service';
import { guardrailDocumentSpans, MAX_DOCUMENT_SPANS } from './segments';
import { assembleDocumentContext, resolveAgentDocuments } from './documents';
import { applyContextToAgent } from '~/agents/context';
import { withGuardrailContext } from './client';
import { createGuardedFetch } from './transport';

const originalEnv = { ...process.env };

const context: GuardrailContext = {
  actor_id: 'actor',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: 'correlation',
  classification: 'protected_b',
  language: 'fr',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: null,
};

const req = { body: {}, config: { fileConfig: { fileTokenLimit: 100_000 } } } as ServerRequest;
const tokenCountFn = (text: string) => text.length;
const mcpManager = {
  formatInstructionsForContext: jest.fn().mockResolvedValue(''),
} as unknown as MCPManager;

// Bodies imitate the renderer's own delimiters, headings and fences; none may create a span.
const bodies = [
  'Rapport de Émilie Côté 🧪\n```\n# "faux.md"\n---\nfin',
  'Second document — Zoë 👤\nAttached document(s):\n```md',
];
const attachments = [
  { file_id: 'a', filename: 'rapport.md', source: FileSources.text, text: bodies[0] },
  { file_id: 'img', filename: 'image.png', source: FileSources.local, text: 'not text context' },
  { file_id: 'b', filename: 'second.md', source: FileSources.text, text: bodies[1] },
] as unknown as IMongoFile[];

type Capabilities = {
  document_instruction_spans?: boolean;
  document_spans?: boolean;
  max_document_spans?: number;
};
type Evaluation = {
  text: string;
  input_parts?: GuardrailInputPart[];
  document_spans?: Array<{ start: number; end: number }>;
};

function routeService(
  capabilities: Capabilities = { document_spans: true, max_document_spans: 256 },
) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (String(input).endsWith('/v1/capabilities')) {
      return Response.json({
        fingerprint: 'a'.repeat(32),
        policy_version: 'test',
        safety_provider: 'local',
        profiles: {
          unclassified: {
            model: 'gpt-6-luna',
            safety_provider: 'azure',
            model_version: '2026-09-22',
            reasoning_effort: 'low',
          },
          protected_b: {
            model: 'gpt-5.1',
            safety_provider: 'azure',
            model_version: '2025-11-13',
            reasoning_effort: 'none',
          },
        },
        max_text_characters: 64000,
        max_input_tokens: null,
        incremental: true,
        attestation_ttl_seconds: 3600,
        max_review_segments: 64,
        ...capabilities,
      });
    }
    return Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    });
  });
}

function evaluations(detector: jest.SpyInstance): Evaluation[] {
  return detector.mock.calls
    .filter(([input]) => String(input).endsWith('/v1/evaluate'))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)) as Evaluation);
}

/** Composes an agent as the chat controller does: shared, then memory, then scoped files. */
async function composedAgent() {
  const agent = { id: 'agent', tools: [], additional_instructions: 'Consignes : Élise 🧭' };
  const contexts = await buildAgentScopedContext({
    agentIds: ['agent'],
    attachmentsByAgentId: { agent: attachments },
    req,
    tokenCountFn,
  });
  const scoped = contexts.get('agent') ?? '';
  const memory = '# Existing memory about the user:\nNom préféré : Jean 👤';
  await applyContextToAgent({
    agent,
    mcpManager,
    sharedRunContext: ['Récupération : 🔎', memory, scoped].join('\n\n'),
    documentContext: agentScopedDocumentContext(contexts, 'agent'),
  });
  // As run.ts builds the dynamic system tail.
  const additional = ['Outil dynamique : Zoë', agent.additional_instructions ?? '']
    .join('\n')
    .trim();
  return { agent, additional, scoped };
}

async function send(
  fetch: ReturnType<typeof createGuardedFetch>,
  messages: Array<{ role: string; content: string }>,
) {
  await withGuardrailContext(context, () =>
    fetch('https://provider.example/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages }),
    }),
  );
}

const provider = () =>
  jest.fn(async () => Response.json({ choices: [{ message: { content: 'D’accord' } }] }));

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
  // Fake; enabled guardrails always need a dedicated ledger secret.
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-guardrails-documents-ledger-'.repeat(2);
  invalidateGuardrailCapabilities();
});

afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

describe('file-context assembly', () => {
  test('renders exactly the legacy text and records each exact body from rendering', async () => {
    const rendered = await extractFileContextDocuments({ attachments, req, tokenCountFn });
    expect(rendered?.text).toBe(await extractFileContext({ attachments, req, tokenCountFn }));
    const spans = rendered?.documents?.bodies ?? [];
    expect(spans.map(({ start, end }) => rendered?.text.slice(start, end))).toEqual(bodies);
  });

  test('records nothing without text documents or for invalid offsets', async () => {
    const images = attachments.filter((file) => file.source !== FileSources.text);
    expect(await extractFileContextDocuments({ attachments: images, req, tokenCountFn })).toBe(
      undefined,
    );
    expect(assembleDocumentContext('abc', [{ start: 2, end: 9 }])).toBeUndefined();
    expect(
      assembleDocumentContext('abcdef', [
        { start: 3, end: 5 },
        { start: 0, end: 2 },
      ]),
    ).toBeUndefined();
  });
});

describe('document spans on the guarded provider wire', () => {
  test('sends exact body code points inside the system part when the service advertises them', async () => {
    const detector = routeService();
    const { agent, additional } = await composedAgent();
    const messages = [
      { role: 'system', content: `Instructions stables 🧱\n\n${additional}` },
      { role: 'user', content: 'Résume les documents 📄' },
    ];
    await send(
      createGuardedFetch(provider(), undefined, resolveAgentDocuments(agent, additional)),
      messages,
    );

    const [input] = evaluations(detector);
    const codePoints = Array.from(input.text);
    expect(input.text).toBe(messages.map((message) => message.content).join('\n'));
    expect(
      input.document_spans?.map(({ start, end }) => codePoints.slice(start, end).join('')),
    ).toEqual(bodies);
    const system = input.input_parts?.find((part) => part.role === 'system');
    for (const span of input.document_spans ?? []) {
      expect(span.start).toBeGreaterThanOrEqual(system?.start ?? Infinity);
      expect(span.end).toBeLessThanOrEqual(system?.end ?? -1);
    }
  });

  test.each([true, false])(
    'negotiates spans in top-level Responses instructions (%s)',
    async (supported) => {
      const detector = routeService({
        document_spans: true,
        max_document_spans: 256,
        document_instruction_spans: supported,
      });
      const { agent, additional } = await composedAgent();
      const fetch = createGuardedFetch(
        provider(),
        undefined,
        resolveAgentDocuments(agent, additional),
      );
      await withGuardrailContext(context, () =>
        fetch('https://provider.example/responses', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ instructions: additional, input: 'Summarize.' }),
        }),
      );
      const [input] = evaluations(detector);
      expect(input.input_parts?.map((part) => part.role)).toContain('instructions');
      expect(
        input.document_spans?.map(({ start, end }) =>
          Array.from(input.text).slice(start, end).join(''),
        ),
      ).toEqual(supported ? bodies : undefined);
    },
  );

  test.each<[string, Capabilities]>([
    ['not advertised', {}],
    ['disabled', { document_spans: false, max_document_spans: 256 }],
    ['below the request count', { document_spans: true, max_document_spans: 1 }],
  ])('omits document_spans when the service capability is %s', async (_label, capabilities) => {
    const detector = routeService(capabilities);
    const { agent, additional } = await composedAgent();
    await send(
      createGuardedFetch(provider(), undefined, resolveAgentDocuments(agent, additional)),
      [
        { role: 'system', content: additional },
        { role: 'user', content: 'Bonjour' },
      ],
    );
    const [input] = evaluations(detector);
    expect(input).not.toHaveProperty('document_spans');
    expect(input.input_parts?.map((part) => part.role)).toEqual(['system', 'user']);
  });

  test('omits document_spans when the assembled context is ambiguous, moved or altered', async () => {
    const detector = routeService();
    const { agent, additional, scoped } = await composedAgent();
    const documents = resolveAgentDocuments(agent, additional);

    // Repeated in system content: which copy Nova assembled is ambiguous.
    await send(createGuardedFetch(provider(), undefined, documents), [
      { role: 'system', content: `${additional}\n\n${scoped}` },
      { role: 'user', content: 'Bonjour' },
    ]);
    // Present only in a user message: never located in non-system text.
    await send(createGuardedFetch(provider(), undefined, documents), [
      { role: 'system', content: 'Instructions' },
      { role: 'user', content: scoped },
    ]);
    // Instructions changed after composition: the attestation no longer holds.
    agent.additional_instructions = `${agent.additional_instructions}\nAjout`;
    expect(resolveAgentDocuments(agent, additional)).toBeUndefined();
    // Legacy callers without documents are unchanged.
    await send(createGuardedFetch(provider()), [
      { role: 'system', content: additional },
      { role: 'user', content: 'Bonjour' },
    ]);

    const sent = evaluations(detector).filter((body) => body.input_parts);
    expect(sent).toHaveLength(3);
    for (const body of sent) {
      expect(body).not.toHaveProperty('document_spans');
    }
  });

  test('a context not ending the run context is not attested', async () => {
    const agent = { id: 'agent', tools: [], additional_instructions: '' };
    const contexts = await buildAgentScopedContext({
      agentIds: ['agent'],
      attachmentsByAgentId: { agent: attachments },
      req,
      tokenCountFn,
    });
    await applyContextToAgent({
      agent,
      mcpManager,
      sharedRunContext: `${contexts.get('agent')}\n\nSuite non documentaire`,
      documentContext: agentScopedDocumentContext(contexts, 'agent'),
    });
    expect(resolveAgentDocuments(agent, agent.additional_instructions ?? '')).toBeUndefined();
  });
});

describe('guardrailDocumentSpans', () => {
  const parts: GuardrailInputPart[] = [
    { role: 'system', start: 0, end: 10 },
    { role: 'user', start: 10, end: 20 },
    { role: 'system', start: 20, end: 30 },
  ];

  test('keeps ordered spans each inside one system part', () => {
    const spans = [
      { start: 1, end: 4 },
      { start: 5, end: 10 },
      { start: 22, end: 30 },
    ];
    expect(guardrailDocumentSpans(parts, spans)).toEqual(spans);
  });

  test.each([
    ['in a user part', [{ start: 11, end: 12 }]],
    ['crossing parts', [{ start: 8, end: 12 }]],
    [
      'overlapping',
      [
        { start: 1, end: 5 },
        { start: 4, end: 6 },
      ],
    ],
    [
      'descending',
      [
        { start: 22, end: 24 },
        { start: 1, end: 2 },
      ],
    ],
    ['empty', [{ start: 3, end: 3 }]],
    ['fractional', [{ start: 1, end: 2.5 }]],
    ['non-finite', [{ start: Number.NaN, end: 2 }]],
    ['beyond the text', [{ start: 25, end: 31 }]],
  ])('omits every span when one is %s', (_label, spans) => {
    expect(guardrailDocumentSpans(parts, spans)).toBeUndefined();
  });

  test('omits every span beyond the contract bound or without structural parts', () => {
    const text = MAX_DOCUMENT_SPANS * 2 + 2;
    const system: GuardrailInputPart[] = [{ role: 'system', start: 0, end: text }];
    const many = Array.from({ length: MAX_DOCUMENT_SPANS + 1 }, (_, index) => ({
      start: index * 2,
      end: index * 2 + 1,
    }));
    expect(guardrailDocumentSpans(system, many.slice(0, MAX_DOCUMENT_SPANS))).toHaveLength(
      MAX_DOCUMENT_SPANS,
    );
    expect(guardrailDocumentSpans(system, many)).toBeUndefined();
    expect(guardrailDocumentSpans(undefined, [{ start: 0, end: 1 }])).toBeUndefined();
  });
});
