import { tMessageSchema } from './schemas';
import {
  parseProcessingTiming,
  processingTimingSchema,
  PROCESSING_TIMING_MAX_SPANS,
  sanitizeProcessingTimingLabel,
} from './processingTiming';
import type { ProcessingTiming } from './processingTiming';

const valid: ProcessingTiming = {
  version: 1,
  totalMs: 1500,
  status: 'completed',
  mode: 'response',
  complete: true,
  droppedSpans: 0,
  spans: [
    {
      id: 's1',
      category: 'guardrail',
      stage: 'input',
      startMs: 0,
      durationMs: 80,
      attempt: 1,
      outcome: 'success',
    },
    {
      id: 's2',
      category: 'model',
      label: 'gpt-4o',
      startMs: 90,
      durationMs: 1200,
      attempt: 1,
      outcome: 'success',
    },
    {
      id: 's3',
      parentId: 's2',
      category: 'tool',
      label: 'web_search',
      startMs: 100,
      durationMs: 300,
      attempt: 2,
      outcome: 'error',
    },
  ],
};

describe('processingTimingSchema', () => {
  it('accepts a bounded snapshot with overlapping spans', () => {
    expect(parseProcessingTiming(valid)).toEqual(valid);
  });

  it.each([
    ['negative total', { ...valid, totalMs: -1 }],
    ['non-finite total', { ...valid, totalMs: Number.POSITIVE_INFINITY }],
    ['unknown status', { ...valid, status: 'done' }],
    ['unknown version', { ...valid, version: 2 }],
    ['unexpected field', { ...valid, prompt: 'secret' }],
    ['span beyond total', { ...valid, totalMs: 1000 }],
    ['incomplete marked complete', { ...valid, droppedSpans: 1 }],
    [
      'incomplete span with duration',
      { ...valid, complete: false, spans: [{ ...valid.spans[0], outcome: 'incomplete' }] },
    ],
    ['stage on a non-guardrail span', { ...valid, spans: [{ ...valid.spans[1], stage: 'input' }] }],
    ['unknown parent', { ...valid, spans: [{ ...valid.spans[2] }] }],
    ['duplicate ids', { ...valid, spans: [valid.spans[0], valid.spans[0]] }],
    ['unsafe label', { ...valid, spans: [{ ...valid.spans[1], label: 'https://x.test/?k=v' }] }],
    ['span content field', { ...valid, spans: [{ ...valid.spans[1], input: 'Jane Doe' }] }],
    [
      'too many spans',
      {
        ...valid,
        spans: Array.from({ length: PROCESSING_TIMING_MAX_SPANS + 1 }, (_, i) => ({
          ...valid.spans[0],
          id: `s${i + 1}`,
        })),
      },
    ],
  ])('rejects %s', (_name, value) => {
    expect(processingTimingSchema.safeParse(value).success).toBe(false);
    expect(parseProcessingTiming(value)).toBeUndefined();
  });

  it('accepts an incomplete span without a duration when marked partial', () => {
    const partial = {
      ...valid,
      complete: false,
      spans: [{ id: 's1', category: 'model', startMs: 10, attempt: 1, outcome: 'incomplete' }],
    };
    expect(parseProcessingTiming(partial)).toEqual(partial);
  });

  it('treats malformed message timing as absent instead of failing the message', () => {
    const message = tMessageSchema.parse({
      messageId: 'm',
      conversationId: 'c',
      parentMessageId: 'p',
      text: 'hello',
      isCreatedByUser: false,
      processingTiming: { ...valid, totalMs: 'soon' },
    });
    expect(message.processingTiming).toBeUndefined();
    expect(
      tMessageSchema.parse({
        messageId: 'm',
        conversationId: 'c',
        parentMessageId: 'p',
        text: '',
        isCreatedByUser: false,
        processingTiming: valid,
      }).processingTiming,
    ).toEqual(valid);
  });
});

describe('sanitizeProcessingTimingLabel', () => {
  it.each([
    ['claude-sonnet-4-5', 'claude-sonnet-4-5'],
    ['anthropic.claude-3-sonnet-20240229-v1:0', 'anthropic.claude-3-sonnet-20240229-v1:0'],
    ['arn:aws:bedrock:ca-central-1:123456789012:model', undefined],
    ['models/gemini', undefined],
    ['has space', undefined],
    ['', undefined],
    [42, undefined],
  ])('maps %p to %p', (value, expected) => {
    expect(sanitizeProcessingTimingLabel(value)).toBe(expected);
  });
});
