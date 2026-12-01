import { FileSources } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types';
import {
  collectFileIds,
  buildAgentScopedContext,
  getAgentContextAttachments,
  buildAgentContextAttachmentsByAgentId,
} from './attachments';

const makeTextFile = (file_id: string, filename: string, text: string): IMongoFile =>
  ({
    file_id,
    filename,
    text,
    source: FileSources.text,
  }) as IMongoFile;

describe('agent attachment helpers', () => {
  it('collects file ids from attachment-like files', () => {
    const fileIds = collectFileIds([
      { file_id: 'file-1' },
      null,
      { file_id: '' },
      { file_id: 'file-2' },
      { file_id: 'file-1' },
    ]);

    expect(Array.from(fileIds)).toEqual(['file-1', 'file-2']);
  });

  it('builds an agent context attachment map from initialized configs', () => {
    const file = makeTextFile('context-file', 'context.txt', 'context');
    const attachmentsByAgentId = buildAgentContextAttachmentsByAgentId([
      { id: 'agent-a', agentContextAttachments: [file] },
      { id: 'agent-b', agentContextAttachments: [] },
      { id: null, agentContextAttachments: [file] },
      undefined,
    ]);

    expect(attachmentsByAgentId.size).toBe(1);
    expect(attachmentsByAgentId.get('agent-a')).toEqual([file]);
  });

  it('filters shared request files out of scoped context attachments', () => {
    const shared = makeTextFile('shared-file', 'shared.txt', 'shared');
    const scoped = makeTextFile('scoped-file', 'scoped.txt', 'scoped');

    const attachments = getAgentContextAttachments({
      agentId: 'agent-a',
      attachmentsByAgentId: new Map([['agent-a', [shared, scoped]]]),
      excludeFileIds: new Set(['shared-file']),
    });

    expect(attachments).toEqual([scoped]);
  });

  it('builds scoped context only from non-shared context documents', async () => {
    const shared = makeTextFile('shared-file', 'shared.txt', 'Shared duplicate context');
    const scoped = makeTextFile('scoped-file', 'scoped.txt', 'Scoped private context');
    const req = {
      body: { fileTokenLimit: 1000 },
      config: {},
    } as ServerRequest;

    const scopedContext = await buildAgentScopedContext({
      agentIds: ['agent-a', 'agent-b'],
      attachmentsByAgentId: new Map([
        ['agent-a', [shared, scoped]],
        ['agent-b', [shared]],
      ]),
      sharedRunAttachmentIds: new Set(['shared-file']),
      req,
      tokenCountFn: (text) => text.length,
    });

    expect(scopedContext.get('agent-a')).toContain('Scoped private context');
    expect(scopedContext.get('agent-a')).not.toContain('Shared duplicate context');
    expect(scopedContext.has('agent-b')).toBe(false);
  });

  it('keeps every file of an existing agent past the configured upload ceiling', async () => {
    const files = [
      makeTextFile('first', 'first.txt', 'q'.repeat(500)),
      makeTextFile('second', 'second.txt', 'z'.repeat(500)),
    ];
    const req = {
      body: { fileTokenLimit: 100000 },
      config: { fileConfig: { agentContextTokenLimit: 100 } },
    } as ServerRequest;

    const scopedContext = await buildAgentScopedContext({
      agentIds: ['agent-a'],
      attachmentsByAgentId: new Map([['agent-a', files]]),
      maxContextTokensByAgentId: new Map([['agent-a', 200000]]),
      req,
      tokenCountFn: (text) => text.length,
    });

    const injected = scopedContext.get('agent-a') ?? '';
    expect(injected.match(/q/g)?.length).toBe(500);
    expect(injected.match(/z/g)?.length).toBe(500);
  });

  it('holds context documents to a share of the agent input budget', async () => {
    const oversized = makeTextFile('big-file', 'big.txt', 'x'.repeat(5000));
    const req = {
      body: { fileTokenLimit: 100000 },
      config: { fileConfig: { agentContextTokenLimit: 0 } },
    } as ServerRequest;

    const scopedContext = await buildAgentScopedContext({
      agentIds: ['agent-a'],
      attachmentsByAgentId: new Map([['agent-a', [oversized]]]),
      maxContextTokensByAgentId: new Map([['agent-a', 1000]]),
      req,
      tokenCountFn: (text) => text.length,
    });

    const injected = scopedContext.get('agent-a') ?? '';
    const keptChars = injected.match(/x/g)?.length ?? 0;
    expect(keptChars).toBeGreaterThan(0);
    expect(keptChars).toBeLessThanOrEqual(600);
  });
});
