import Tokenizer from '~/utils/tokenizer';
import { getGuardrailError } from '../errors';
import {
  assertGuardrailMessageSize,
  GUARDRAIL_MESSAGE_MAX_BYTES,
  guardrailChatBodyLimit,
} from './input';

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { error: jest.fn(), warn: jest.fn(), debug: jest.fn(), info: jest.fn() },
}));

jest.setTimeout(300_000);

/** The default incremental admission bound in characters, which bytes must not be inferred from. */
const MAX_CHARACTERS = 6_000_000;
const ENGLISH = 'The program review covers budget, staffing and service results for the year. ';
const FRENCH = 'L’évaluation du programme porte sur le budget, le personnel et les résultats. ';
/** Common Chinese characters, each three UTF-8 bytes in the Basic Multilingual Plane. */
const CHINESE = '政府财政预算报告服务管理评估结果部门工作计划人员数据安全政策年度项目分析';

function rejection(body: unknown) {
  try {
    assertGuardrailMessageSize(body);
  } catch (error) {
    return getGuardrailError(error);
  }
  return undefined;
}

/**
 * At least `tokens` Nova tokenizer tokens of repeated `unit`. Tokenizing megabytes of
 * repetitive text is slow, so the count of one sample is measured exactly and the text gets
 * a tenth more samples than needed, covering any merge across sample boundaries.
 */
function ofTokens(unit: string, tokens: number): string {
  const sample = unit.repeat(200);
  const twice = Tokenizer.getExactTokenCount(sample + sample, 'o200k_base');
  const perSample = twice - Tokenizer.getExactTokenCount(sample, 'o200k_base');
  return sample.repeat(Math.ceil((1.1 * tokens) / perSample));
}

beforeAll(async () => {
  await Tokenizer.initEncoding('o200k_base');
});

describe('chat message size admission', () => {
  test.each([
    ['English', ENGLISH],
    ['French', FRENCH],
    ['Chinese', CHINESE],
  ])('admits a one-million-token %s message with its request wrapper', (_label, unit) => {
    const text = ofTokens(unit, 1_000_000);
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(GUARDRAIL_MESSAGE_MAX_BYTES);
    expect(
      rejection({ text, conversationId: 'conversation-1', parentMessageId: 'parent-1' }),
    ).toBeUndefined();
  });

  test('refuses three-byte text within the character bound but beyond a storable message', () => {
    const text = CHINESE.repeat(Math.ceil(2_500_000 / CHINESE.length));
    expect(text.length).toBeLessThan(MAX_CHARACTERS);
    const failure = rejection({ text });
    expect(failure?.code).toBe('guardrail_evaluation_failed');
    expect(failure?.guardrail).toMatchObject({
      reason: 'message_too_large',
      stage: 'input',
      occurredAt: expect.any(String),
    });
  });

  test('refuses six million Chinese characters, beyond a 16 MiB document, before anything else', () => {
    const text = CHINESE.repeat(Math.ceil(MAX_CHARACTERS / CHINESE.length)).slice(
      0,
      MAX_CHARACTERS,
    );
    expect(text.length).toBe(MAX_CHARACTERS);
    expect(Buffer.byteLength(text, 'utf8')).toBeGreaterThan(16 * 1024 * 1024);
    expect(rejection({ text })?.guardrail.reason).toBe('message_too_large');
  });

  test('counts surrogate pairs as four bytes and lone surrogates as replaced', () => {
    const emoji = '🧪';
    const fits = emoji.repeat(GUARDRAIL_MESSAGE_MAX_BYTES / 4);
    expect(fits.length).toBeLessThan(MAX_CHARACTERS);
    expect(rejection({ text: fits })).toBeUndefined();
    expect(rejection({ text: `${fits}${emoji}` })?.guardrail.reason).toBe('message_too_large');
    // A lone surrogate is stored as U+FFFD, three bytes.
    const lone = '\ud83e'.repeat(Math.floor(GUARDRAIL_MESSAGE_MAX_BYTES / 3));
    expect(rejection({ text: lone })).toBeUndefined();
    expect(rejection({ text: `${lone}\ud83e` })?.guardrail.reason).toBe('message_too_large');
  });

  test('checks an edited part as well as new text, and ignores other shapes', () => {
    const text = CHINESE.repeat(Math.ceil(2_500_000 / CHINESE.length));
    expect(rejection({ text: 'Short.', editedContent: { index: 0, text } })?.code).toBe(
      'guardrail_evaluation_failed',
    );
    expect(rejection(undefined)).toBeUndefined();
    expect(rejection({ text: 42 })).toBeUndefined();
  });
});

describe('chat request body bound', () => {
  const originalEnv = { ...process.env };
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test('disabled guardrails keep the server default and need no ledger secret', () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    delete process.env.GUARDRAILS_LEDGER_SECRET;
    process.env.GUARDRAILS_INCREMENTAL_MAX_CHARACTERS = 'invalid';
    expect(guardrailChatBodyLimit()).toBeUndefined();
  });

  test('enabled guardrails admit the largest context, whatever a retired strategy says', () => {
    Object.assign(process.env, {
      GUARDRAILS_ENABLED: 'true',
      GUARDRAILS_SERVICE_TOKEN: 'fake-input-spec-service-token-0123456789',
      GUARDRAILS_LEDGER_SECRET: 'fake-input-spec-ledger-secret-0123456789',
      GUARDRAILS_CONTEXT_STRATEGY: 'whole',
    });
    expect(guardrailChatBodyLimit()).toBe(6 * MAX_CHARACTERS + 1_048_576);
    process.env.GUARDRAILS_INCREMENTAL_MAX_CHARACTERS = '64000';
    expect(guardrailChatBodyLimit()).toBe(6 * 64_000 + 1_048_576);
  });

  test('enabled guardrails without a ledger secret throw rather than keep a default', () => {
    Object.assign(process.env, {
      GUARDRAILS_ENABLED: 'true',
      GUARDRAILS_SERVICE_TOKEN: 'fake-input-spec-service-token-0123456789',
    });
    delete process.env.GUARDRAILS_LEDGER_SECRET;
    expect(() => guardrailChatBodyLimit()).toThrow();
  });
});
