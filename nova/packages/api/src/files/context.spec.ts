import { FileSources } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types';
import {
  extractFileContext,
  assertAgentContextBudget,
  AgentContextBudgetError,
  AGENT_CONTEXT_BUDGET_RATIO,
  resolveAgentContextTokenLimit,
  resolveRuntimeContextTokenLimit,
} from './context';

/** One token per whitespace-separated word keeps budgets easy to reason about. */
const countWords = (text: string): number =>
  text.trim() === '' ? 0 : text.trim().split(/\s+/).length;

const words = (count: number, word = 'w'): string => Array(count).fill(word).join(' ');

const textFile = (file_id: string, text: string, extra: Partial<IMongoFile> = {}): IMongoFile =>
  ({ file_id, filename: `${file_id}.txt`, source: FileSources.text, text, ...extra }) as IMongoFile;

const makeReq = (fileConfig: Record<string, number> = {}): ServerRequest =>
  ({ config: { fileConfig }, body: {} }) as unknown as ServerRequest;

describe('resolveAgentContextTokenLimit', () => {
  it('uses the configured ceiling when the agent budget is unknown', () => {
    expect(resolveAgentContextTokenLimit({ req: makeReq({ agentContextTokenLimit: 500 }) })).toBe(
      500,
    );
  });

  it('tightens the ceiling to a share of a smaller agent budget', () => {
    const limit = resolveAgentContextTokenLimit({
      req: makeReq({ agentContextTokenLimit: 60000 }),
      maxContextTokens: 50000,
    });
    expect(limit).toBe(Math.floor(50000 * AGENT_CONTEXT_BUDGET_RATIO));
  });

  it('still bounds by the agent budget when the configured ceiling is disabled', () => {
    const limit = resolveAgentContextTokenLimit({
      req: makeReq({ agentContextTokenLimit: 0 }),
      maxContextTokens: 1000,
    });
    expect(limit).toBe(600);
  });

  it('returns undefined when neither bound applies', () => {
    expect(
      resolveAgentContextTokenLimit({ req: makeReq({ agentContextTokenLimit: 0 }) }),
    ).toBeUndefined();
  });
});

describe('resolveRuntimeContextTokenLimit', () => {
  it('bounds a run by the model budget alone, ignoring the configured upload ceiling', () => {
    expect(resolveRuntimeContextTokenLimit(1000)).toBe(600);
  });

  it('leaves a run unbounded when the model budget is unknown', () => {
    expect(resolveRuntimeContextTokenLimit(undefined)).toBeUndefined();
    expect(resolveRuntimeContextTokenLimit(0)).toBeUndefined();
    expect(resolveRuntimeContextTokenLimit(Number.NaN)).toBeUndefined();
  });
});

describe('extractFileContext total ceiling', () => {
  const req = makeReq({ fileTokenLimit: 1000 });

  it('leaves files untouched when they fit under the ceiling', async () => {
    const context = await extractFileContext({
      attachments: [textFile('f1', words(10, 'alpha')), textFile('f2', words(10, 'beta'))],
      req,
      tokenCountFn: countWords,
      totalTokenLimit: 100,
    });
    expect(countWords(context ?? '')).toBeGreaterThanOrEqual(20);
    expect(context).toContain(words(10, 'alpha'));
    expect(context).toContain(words(10, 'beta'));
  });

  it('truncates the file that crosses the ceiling and leaves out later files', async () => {
    const context = await extractFileContext({
      attachments: [
        textFile('f1', words(60, 'alpha')),
        textFile('f2', words(60, 'beta')),
        textFile('f3', words(60, 'gamma')),
      ],
      req,
      tokenCountFn: countWords,
      totalTokenLimit: 100,
    });
    const body = context ?? '';
    expect(body.match(/alpha/g)).toHaveLength(60);
    const keptFromB = body.match(/beta/g)?.length ?? 0;
    expect(countWords(body)).toBeLessThanOrEqual(100);
    expect(keptFromB).toBeGreaterThan(0);
    expect(keptFromB).toBeLessThanOrEqual(40);
    expect(body).not.toContain('"f3.txt"');
  });

  it('keeps the per-file limit as the only bound when no ceiling is given', async () => {
    const context = await extractFileContext({
      attachments: [textFile('f1', words(600, 'alpha')), textFile('f2', words(600, 'beta'))],
      req,
      tokenCountFn: countWords,
    });
    expect((context ?? '').match(/alpha/g)).toHaveLength(600);
    expect((context ?? '').match(/beta/g)).toHaveLength(600);
  });
});

describe('assertAgentContextBudget', () => {
  it('allows an upload that fits the remaining budget', async () => {
    const result = await assertAgentContextBudget({
      textTokens: 30,
      existingFiles: [textFile('a', '', { textTokens: 50 })],
      tokenLimit: 100,
      tokenCountFn: countWords,
    });
    expect(result).toBeUndefined();
  });

  it('rejects an upload that would exceed the ceiling', async () => {
    const attempt = assertAgentContextBudget({
      textTokens: 60,
      existingFiles: [textFile('a', '', { textTokens: 50 })],
      tokenLimit: 100,
      tokenCountFn: countWords,
    });
    await expect(attempt).rejects.toBeInstanceOf(AgentContextBudgetError);
    await expect(attempt).rejects.toMatchObject({
      code: 'upload_agent_context_over_budget',
      limitTokens: 100,
      usedTokens: 50,
      fileTokens: 60,
    });
  });

  it('measures existing files that have no stored count, so they cannot hide usage', async () => {
    await expect(
      assertAgentContextBudget({
        textTokens: 10,
        existingFiles: [textFile('legacy', words(95))],
        tokenLimit: 100,
        tokenCountFn: countWords,
      }),
    ).rejects.toMatchObject({ usedTokens: 95 });
  });

  it('ignores files that are not injected as text', async () => {
    const result = await assertAgentContextBudget({
      textTokens: 10,
      existingFiles: [textFile('v', words(500), { source: FileSources.vectordb })],
      tokenLimit: 100,
      tokenCountFn: countWords,
    });
    expect(result).toBeUndefined();
  });

  it('allows an upload when the ceiling is disabled', async () => {
    const result = await assertAgentContextBudget({
      textTokens: 500,
      existingFiles: [],
      tokenLimit: 0,
      tokenCountFn: countWords,
    });
    expect(result).toBeUndefined();
  });
});
