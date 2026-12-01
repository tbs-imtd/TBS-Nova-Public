import {
  CodeArtifactGenerationStatuses,
  CodeFileRoles,
  PUBLISH_ARTIFACT_TOOL_NAME,
  appendArtifactVersionHistory,
  buildCodeArtifactLifecycleMetadata,
  displayNameFromArtifactPath,
  hydrateConversationCodeAttachments,
  isTemporaryArtifactPath,
  matchFilesToPublishPaths,
  mergePublishCandidateFiles,
  nextArtifactVersion,
  normalizeArtifactLookupPath,
  overlayCodeFileLifecycle,
  pathsMatch,
  resolveCanonicalWorkspacePath,
  sortFilesForPublish,
  toSandboxWorkspacePath,
} from './lifecycle';

describe('code artifact lifecycle helpers', () => {
  it('builds sandbox paths from executor-relative names', () => {
    expect(toSandboxWorkspacePath('report.pptx')).toBe('/mnt/data/report.pptx');
    expect(toSandboxWorkspacePath('/mnt/data/report.pptx')).toBe('/mnt/data/report.pptx');
    expect(toSandboxWorkspacePath('tmp/scratch.csv')).toBe('/tmp/scratch.csv');
  });

  it('normalizes lookup paths so publish_artifact can match either form', () => {
    expect(normalizeArtifactLookupPath('/mnt/data/deck.pptx')).toBe('deck.pptx');
    expect(normalizeArtifactLookupPath('mnt/data/deck.pptx')).toBe('deck.pptx');
    expect(pathsMatch('deck.pptx', '/mnt/data/deck.pptx')).toBe(true);
    expect(pathsMatch('reports/v1/deck.pptx', 'reports/v1/deck.pptx')).toBe(true);
  });

  it('recognizes scratch paths and stamps generated scratch files temporary', () => {
    expect(isTemporaryArtifactPath('/tmp/chart.png')).toBe(true);
    expect(isTemporaryArtifactPath('tmp/chart.png')).toBe(true);
    expect(isTemporaryArtifactPath('/mnt/data/.nova-tmp/chart.png')).toBe(true);
    expect(isTemporaryArtifactPath('.nova-tmp/chart.png')).toBe(true);
    expect(isTemporaryArtifactPath('/mnt/data/.nova-tmp-no-chart-title.xlsx')).toBe(true);
    expect(isTemporaryArtifactPath('.nova-tmp_preview.xlsx')).toBe(true);
    expect(isTemporaryArtifactPath('/mnt/data/.nova-tmpest.xlsx')).toBe(false);
    expect(isTemporaryArtifactPath('/mnt/data/chart.png')).toBe(false);

    const metadata = buildCodeArtifactLifecycleMetadata({
      artifactPath: '/mnt/data/.nova-tmp/chart.png',
      buffer: Buffer.from('scratch'),
    });
    expect(metadata.fileRole).toBe(CodeFileRoles.temporary);
  });

  it('prefers workspacePath then artifactPath over sanitized filename', () => {
    expect(
      resolveCanonicalWorkspacePath({
        filename: 'safe_name.pptx',
        metadata: { artifactPath: 'Q1 Review.pptx', workspacePath: 'Q1 Review.pptx' },
      }),
    ).toBe('Q1 Review.pptx');
  });

  it('deduplicates unchanged bytes and increments on content change', () => {
    expect(nextArtifactVersion(undefined, 'aaa')).toBe(1);
    expect(nextArtifactVersion({ artifactVersion: 2, contentHash: 'aaa' }, 'aaa')).toBe(2);
    expect(nextArtifactVersion({ artifactVersion: 2, contentHash: 'aaa' }, 'bbb')).toBe(3);
  });

  it('demotes a published file when the bytes change, and keeps it when they do not', () => {
    const first = buildCodeArtifactLifecycleMetadata({
      artifactPath: 'brief.docx',
      buffer: Buffer.from('v1'),
    });
    expect(first.fileRole).toBe(CodeFileRoles.supporting);
    expect(first.displayName).toBe('brief.docx');

    const rewritten = buildCodeArtifactLifecycleMetadata({
      artifactPath: 'brief.docx',
      buffer: Buffer.from('v2'),
      previousMetadata: { ...first, fileRole: CodeFileRoles.deliverable },
    });
    expect(rewritten.fileRole).toBe(CodeFileRoles.supporting);
    expect(rewritten.artifactId).toBe(first.artifactId);
    expect(rewritten.artifactVersion).toBe(2);
    expect(rewritten.versions).toHaveLength(2);

    const unchanged = buildCodeArtifactLifecycleMetadata({
      artifactPath: 'brief.docx',
      buffer: Buffer.from('v2'),
      previousMetadata: { ...rewritten, fileRole: CodeFileRoles.deliverable },
    });
    expect(unchanged.fileRole).toBe(CodeFileRoles.deliverable);
    expect(unchanged.artifactVersion).toBe(2);
    expect(unchanged.versions).toHaveLength(2);
  });

  it('marks failed execution output incomplete and demotes an unchanged deliverable', () => {
    const metadata = buildCodeArtifactLifecycleMetadata({
      artifactPath: 'brief.docx',
      buffer: Buffer.from('v1'),
      previousMetadata: {
        fileRole: CodeFileRoles.deliverable,
        contentHash: '3bfc269594ef649228e9a74bab00f042efc91d5acc6fbee31a382e80d42388fe',
        artifactVersion: 1,
        publishedMessageId: 'publish-message',
        publishedToolCallId: 'publish-call',
      },
      generationStatus: CodeArtifactGenerationStatuses.incomplete,
    });

    expect(metadata.fileRole).toBe(CodeFileRoles.supporting);
    expect(metadata.generationStatus).toBe(CodeArtifactGenerationStatuses.incomplete);
    expect(metadata.publishedMessageId).toBeUndefined();
    expect(metadata.publishedToolCallId).toBeUndefined();
  });

  it('does not append a duplicate version record for identical bytes', () => {
    const history = appendArtifactVersionHistory(
      [{ version: 1, contentHash: 'abc', bytes: 3, createdAt: '2026-01-01T00:00:00.000Z' }],
      { version: 1, contentHash: 'abc', bytes: 3, createdAt: '2026-01-02T00:00:00.000Z' },
    );
    expect(history).toHaveLength(1);
  });

  it('matches publish paths against canonical metadata and reports misses', () => {
    const files = [
      { filename: 'safe.pptx', metadata: { artifactPath: 'deck.pptx' } },
      { filename: 'notes.py', metadata: { artifactPath: 'notes.py' } },
    ];
    const result = matchFilesToPublishPaths(files, ['/mnt/data/deck.pptx', 'missing.xlsx']);
    expect(result.matched).toEqual([files[0]]);
    expect(result.missing).toEqual(['missing.xlsx']);
  });

  it('overlays persisted deliverable roles onto supporting message attachments', () => {
    const attachments = [
      {
        file_id: 'budget',
        filename: 'budget.xlsx',
        metadata: { fileRole: CodeFileRoles.supporting, workspacePath: 'budget.xlsx' },
      },
      {
        file_id: 'notes',
        filename: 'notes.txt',
        metadata: { fileRole: CodeFileRoles.supporting, workspacePath: 'notes.txt' },
      },
    ];
    const result = overlayCodeFileLifecycle(attachments, [
      {
        file_id: 'budget',
        metadata: {
          fileRole: CodeFileRoles.deliverable,
          artifactVersion: 2,
          displayName: 'budget.xlsx',
        },
      },
    ]);
    expect(result).toHaveLength(2);
    expect(result[0].metadata?.fileRole).toBe(CodeFileRoles.deliverable);
    expect(result[0].metadata).toMatchObject({ artifactVersion: 2 });
    expect(result[1].metadata?.fileRole).toBe(CodeFileRoles.supporting);
  });

  it('dedupes by file_id so a later publish replaces the supporting snapshot', () => {
    const attachments = [
      { file_id: 'budget', metadata: { fileRole: CodeFileRoles.supporting } },
      { file_id: 'notes', metadata: { fileRole: CodeFileRoles.supporting } },
      { file_id: 'budget', metadata: { fileRole: CodeFileRoles.deliverable } },
    ];
    const result = overlayCodeFileLifecycle(attachments, []);
    expect(result).toHaveLength(2);
    expect(result[0].metadata?.fileRole).toBe(CodeFileRoles.deliverable);
    expect(result[1].file_id).toBe('notes');
  });

  it('hydrates a published artifact onto its publish turn and removes superseded copies', () => {
    const messages = [
      {
        messageId: 'execute-message',
        createdAt: '2026-01-01T00:00:00.000Z',
        attachments: [
          {
            file_id: 'budget',
            toolCallId: 'execute-call',
            metadata: { fileRole: CodeFileRoles.supporting },
          },
        ],
        content: [
          {
            type: 'tool_call',
            tool_call: { id: 'execute-call', name: 'bash_tool' },
          },
        ],
      },
      {
        messageId: 'publish-message',
        createdAt: '2026-01-02T00:00:00.000Z',
        attachments: [
          {
            file_id: 'budget',
            metadata: { fileRole: CodeFileRoles.deliverable },
          },
        ],
        content: [
          {
            type: 'tool_call',
            tool_call: { id: 'publish-call', name: PUBLISH_ARTIFACT_TOOL_NAME },
          },
        ],
      },
    ];
    const hydrated = hydrateConversationCodeAttachments(messages, [
      {
        file_id: 'budget',
        metadata: {
          fileRole: CodeFileRoles.deliverable,
          publishedMessageId: 'publish-message',
          publishedToolCallId: 'publish-call',
        },
      },
    ]);

    expect(hydrated[0]?.attachments).toEqual([]);
    expect(hydrated[1]?.attachments).toEqual([
      expect.objectContaining({
        file_id: 'budget',
        toolCallId: 'publish-call',
        metadata: expect.objectContaining({ fileRole: CodeFileRoles.deliverable }),
      }),
    ]);
  });

  it('infers a legacy publish owner without mutating the stored messages', () => {
    const messages = [
      {
        messageId: 'execute-message',
        createdAt: '2026-01-01T00:00:00.000Z',
        attachments: [{ file_id: 'budget', metadata: { fileRole: CodeFileRoles.supporting } }],
      },
      {
        messageId: 'publish-message',
        createdAt: '2026-01-02T00:00:00.000Z',
        attachments: [{ file_id: 'budget', metadata: { fileRole: CodeFileRoles.deliverable } }],
        content: [
          {
            type: 'tool_call',
            tool_call: { id: 'publish-call', name: PUBLISH_ARTIFACT_TOOL_NAME },
          },
        ],
      },
    ];
    const hydrated = hydrateConversationCodeAttachments(messages, [
      { file_id: 'budget', metadata: { fileRole: CodeFileRoles.deliverable } },
    ]);

    expect(messages[0]?.attachments).toHaveLength(1);
    expect(hydrated[0]?.attachments).toEqual([]);
    expect(hydrated[1]?.attachments?.[0]).toMatchObject({ toolCallId: 'publish-call' });
  });

  it('uses the artifact leaf as the display name', () => {
    expect(displayNameFromArtifactPath('exports/final/Q1 Review.xlsx')).toBe('Q1 Review.xlsx');
  });

  it('overlays pending run files onto persisted records by file_id', () => {
    const persisted = [
      {
        file_id: 'budget',
        messageId: 'old-run',
        filename: 'budget.xlsx',
        metadata: { artifactPath: 'budget.xlsx' },
      },
    ];
    const pending = [
      {
        file_id: 'budget',
        messageId: 'current-run',
        filename: 'budget.xlsx',
        metadata: { artifactPath: 'budget.xlsx', fileRole: CodeFileRoles.supporting },
      },
      {
        file_id: 'notes',
        messageId: 'current-run',
        filename: 'notes.txt',
        metadata: { artifactPath: 'notes.txt' },
      },
    ];
    const merged = mergePublishCandidateFiles(persisted, pending);
    expect(merged).toHaveLength(2);
    expect(merged[0].messageId).toBe('current-run');
    expect(merged[1].file_id).toBe('notes');
  });

  it('prefers the current run, then the newest file, when publishing a shared path', () => {
    const olderCurrent = {
      file_id: 'current-old',
      messageId: 'run-2',
      updatedAt: '2026-01-01T00:00:00.000Z',
      metadata: { artifactPath: 'report.xlsx' },
    };
    const newerSibling = {
      file_id: 'sibling-new',
      messageId: 'run-1',
      updatedAt: '2026-06-01T00:00:00.000Z',
      metadata: { artifactPath: 'report.xlsx' },
    };
    const sorted = sortFilesForPublish([newerSibling, olderCurrent], 'run-2');
    const result = matchFilesToPublishPaths(sorted, ['/mnt/data/report.xlsx']);
    expect(result.matched[0]?.file_id).toBe('current-old');
  });

  it('still publishes an earlier-turn file when the current run has no match', () => {
    const earlier = {
      file_id: 'earlier',
      messageId: 'run-1',
      updatedAt: '2026-03-01T00:00:00.000Z',
      metadata: { artifactPath: 'report.xlsx' },
    };
    const sorted = sortFilesForPublish([earlier], 'run-3');
    const result = matchFilesToPublishPaths(sorted, ['/mnt/data/report.xlsx']);
    expect(result.matched[0]?.file_id).toBe('earlier');
  });
});
