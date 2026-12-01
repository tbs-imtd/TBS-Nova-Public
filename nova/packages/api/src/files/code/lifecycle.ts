import { createHash, randomUUID } from 'crypto';

export const CodeFileRoles = {
  deliverable: 'deliverable',
  supporting: 'supporting',
  temporary: 'temporary',
  unclassified: 'unclassified',
} as const;

export type CodeFileRole = (typeof CodeFileRoles)[keyof typeof CodeFileRoles];

export const CodeArtifactGenerationStatuses = {
  complete: 'complete',
  incomplete: 'incomplete',
} as const;

export type CodeArtifactGenerationStatus =
  (typeof CodeArtifactGenerationStatuses)[keyof typeof CodeArtifactGenerationStatuses];

export const PUBLISH_ARTIFACT_TOOL_NAME = 'publish_artifact';

/** Hash ledger for change detection. Previous file bytes are not retained. */
export type CodeArtifactVersionRecord = {
  version: number;
  contentHash: string;
  bytes: number;
  createdAt: string;
};

export type CodeArtifactLifecycleMetadata = {
  artifactPath: string;
  workspacePath: string;
  displayName: string;
  fileRole: CodeFileRole;
  artifactId: string;
  artifactVersion: number;
  contentHash: string;
  versions: CodeArtifactVersionRecord[];
  generationStatus: CodeArtifactGenerationStatus;
  publishedMessageId?: string;
  publishedToolCallId?: string;
};

type PreviousLifecycleMetadata = {
  artifactId?: string;
  artifactVersion?: number;
  contentHash?: string;
  fileRole?: CodeFileRole;
  versions?: CodeArtifactVersionRecord[];
  generationStatus?: CodeArtifactGenerationStatus;
  publishedMessageId?: string;
  publishedToolCallId?: string;
};

const MNT_DATA_PREFIX = '/mnt/data/';

export function hashFileBytes(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function displayNameFromArtifactPath(artifactPath: string): string {
  const posix = artifactPath.replace(/\\/g, '/');
  const leaf = posix.split('/').pop();
  return leaf && leaf.length > 0 ? leaf : posix;
}

export function toSandboxWorkspacePath(artifactPath: string): string {
  const posix = artifactPath.replace(/\\/g, '/');
  if (posix.startsWith('/')) {
    return posix;
  }
  if (posix.startsWith('mnt/data/')) {
    return `/${posix}`;
  }
  if (posix.startsWith('tmp/') || posix === 'tmp') {
    return `/${posix}`;
  }
  return `${MNT_DATA_PREFIX}${posix.replace(/^\/+/, '')}`;
}

export function normalizeArtifactLookupPath(inputPath: string): string {
  const posix = inputPath.replace(/\\/g, '/').trim();
  if (posix.startsWith(MNT_DATA_PREFIX)) {
    return posix.slice(MNT_DATA_PREFIX.length);
  }
  if (posix.startsWith('mnt/data/')) {
    return posix.slice('mnt/data/'.length);
  }
  return posix.replace(/^\/+/, '');
}

export function isTemporaryArtifactPath(inputPath: string): boolean {
  const posix = inputPath.replace(/\\/g, '/').trim().replace(/\/+$/, '');
  if (
    posix === '/tmp' ||
    posix.startsWith('/tmp/') ||
    posix === 'tmp' ||
    posix.startsWith('tmp/')
  ) {
    return true;
  }
  const workspacePath = normalizeArtifactLookupPath(posix);
  return /^\.nova-tmp(?:$|[./_-])/.test(workspacePath);
}

export function pathsMatch(storedPath: string | undefined, requestedPath: string): boolean {
  if (!storedPath) {
    return false;
  }
  const stored = normalizeArtifactLookupPath(storedPath);
  const requested = normalizeArtifactLookupPath(requestedPath);
  return (
    stored === requested ||
    storedPath.replace(/\\/g, '/') === requestedPath.replace(/\\/g, '/') ||
    toSandboxWorkspacePath(storedPath) === requestedPath.replace(/\\/g, '/')
  );
}

export function resolveCanonicalWorkspacePath(file: {
  filename?: string;
  metadata?: { artifactPath?: string; workspacePath?: string };
}): string {
  return file.metadata?.workspacePath || file.metadata?.artifactPath || file.filename || '';
}

export function nextArtifactVersion(
  previous: { contentHash?: string; artifactVersion?: number } | undefined,
  contentHash: string,
): number {
  const current = previous?.artifactVersion;
  if (current == null || current < 1) {
    return 1;
  }
  if (previous?.contentHash === contentHash) {
    return current;
  }
  return current + 1;
}

export function appendArtifactVersionHistory(
  previous: CodeArtifactVersionRecord[] | undefined,
  next: CodeArtifactVersionRecord,
): CodeArtifactVersionRecord[] {
  const history = Array.isArray(previous) ? [...previous] : [];
  const last = history[history.length - 1];
  if (last?.contentHash === next.contentHash && last.version === next.version) {
    return history;
  }
  history.push(next);
  return history;
}

export function isDeliverableRole(role: CodeFileRole | undefined): boolean {
  return role === CodeFileRoles.deliverable;
}

function resolveGeneratedFileRole(isTemporary: boolean, retainsPublication: boolean): CodeFileRole {
  if (isTemporary) {
    return CodeFileRoles.temporary;
  }
  if (retainsPublication) {
    return CodeFileRoles.deliverable;
  }
  return CodeFileRoles.supporting;
}

export function buildCodeArtifactLifecycleMetadata({
  artifactPath,
  buffer,
  previousMetadata,
  generationStatus = CodeArtifactGenerationStatuses.complete,
}: {
  artifactPath: string;
  buffer: Buffer;
  previousMetadata?: PreviousLifecycleMetadata;
  generationStatus?: CodeArtifactGenerationStatus;
}): CodeArtifactLifecycleMetadata {
  const contentHash = hashFileBytes(buffer);
  const artifactVersion = nextArtifactVersion(previousMetadata, contentHash);
  const isTemporary = isTemporaryArtifactPath(artifactPath);
  const retainsPublication =
    !isTemporary &&
    generationStatus === CodeArtifactGenerationStatuses.complete &&
    isDeliverableRole(previousMetadata?.fileRole) &&
    previousMetadata?.contentHash === contentHash;
  return {
    artifactPath,
    workspacePath: artifactPath,
    displayName: displayNameFromArtifactPath(artifactPath),
    fileRole: resolveGeneratedFileRole(isTemporary, retainsPublication),
    artifactId: previousMetadata?.artifactId || randomUUID(),
    artifactVersion,
    contentHash,
    generationStatus,
    ...(retainsPublication &&
      previousMetadata?.publishedMessageId && {
        publishedMessageId: previousMetadata.publishedMessageId,
      }),
    ...(retainsPublication &&
      previousMetadata?.publishedToolCallId && {
        publishedToolCallId: previousMetadata.publishedToolCallId,
      }),
    versions: appendArtifactVersionHistory(previousMetadata?.versions, {
      version: artifactVersion,
      contentHash,
      bytes: buffer.length,
      createdAt: new Date().toISOString(),
    }),
  };
}

type LifecycleAttachment = {
  file_id?: string;
  metadata?: Partial<CodeArtifactLifecycleMetadata>;
};

function overlayLifecycleMetadata<T extends LifecycleAttachment>(
  attachment: T,
  persisted?: { metadata?: Partial<CodeArtifactLifecycleMetadata> },
): T {
  const persistedMetadata = persisted?.metadata;
  if (!persistedMetadata?.fileRole) {
    return attachment;
  }

  return {
    ...attachment,
    metadata: {
      ...(attachment.metadata ?? {}),
      fileRole: persistedMetadata.fileRole,
      artifactId: persistedMetadata.artifactId ?? attachment.metadata?.artifactId,
      artifactVersion: persistedMetadata.artifactVersion ?? attachment.metadata?.artifactVersion,
      versions: persistedMetadata.versions ?? attachment.metadata?.versions,
      displayName: persistedMetadata.displayName ?? attachment.metadata?.displayName,
      workspacePath: persistedMetadata.workspacePath ?? attachment.metadata?.workspacePath,
      artifactPath: persistedMetadata.artifactPath ?? attachment.metadata?.artifactPath,
      contentHash: persistedMetadata.contentHash ?? attachment.metadata?.contentHash,
      generationStatus: persistedMetadata.generationStatus ?? attachment.metadata?.generationStatus,
      publishedMessageId:
        persistedMetadata.publishedMessageId ?? attachment.metadata?.publishedMessageId,
      publishedToolCallId:
        persistedMetadata.publishedToolCallId ?? attachment.metadata?.publishedToolCallId,
    },
  };
}

/**
 * Message attachments are snapshotted when execute_code persists files as
 * supporting. `publish_artifact` later updates the File document only, so
 * the saved message would otherwise keep the stale supporting role. Overlay
 * the persisted lifecycle fields and keep one attachment per `file_id`
 * (last write wins, first-seen order).
 */
export function overlayCodeFileLifecycle<T extends LifecycleAttachment>(
  attachments: T[],
  files:
    | Array<{ file_id?: string; metadata?: Partial<CodeArtifactLifecycleMetadata> }>
    | null
    | undefined,
): T[] {
  const filesById = new Map<
    string,
    { file_id?: string; metadata?: Partial<CodeArtifactLifecycleMetadata> }
  >();
  for (const file of files ?? []) {
    if (file?.file_id) {
      filesById.set(file.file_id, file);
    }
  }

  const lastIndexByFileId = new Map<string, number>();
  const result: T[] = [];

  for (const attachment of attachments) {
    const fileId = attachment?.file_id;
    const next = overlayLifecycleMetadata(attachment, fileId ? filesById.get(fileId) : undefined);
    if (!fileId) {
      result.push(next);
      continue;
    }
    const existingIndex = lastIndexByFileId.get(fileId);
    if (existingIndex != null) {
      result[existingIndex] = next;
      continue;
    }
    lastIndexByFileId.set(fileId, result.length);
    result.push(next);
  }

  return result;
}

type LifecycleToolCallPart = {
  type?: string;
  tool_call?: {
    id?: string;
    name?: string;
  };
};

type ConversationLifecycleMessage<TAttachment extends LifecycleAttachment> = {
  messageId?: string;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  attachments?: TAttachment[];
  content?: LifecycleToolCallPart[];
};

type ConversationLifecycleFile = {
  file_id?: string;
  metadata?: Partial<CodeArtifactLifecycleMetadata>;
};

function getPublishToolCallIds(content: LifecycleToolCallPart[] | undefined): string[] {
  const ids: string[] = [];
  for (const part of content ?? []) {
    const toolCall = part?.type === 'tool_call' ? part.tool_call : undefined;
    if (toolCall?.name === PUBLISH_ARTIFACT_TOOL_NAME && toolCall.id) {
      ids.push(toolCall.id);
    }
  }
  return ids;
}

/**
 * Projects current File lifecycle state onto conversation messages without
 * rewriting historical Message documents. A published artifact is owned by
 * its publish turn and removed from superseded attachment snapshots.
 */
export function hydrateConversationCodeAttachments<
  TAttachment extends LifecycleAttachment & { toolCallId?: string },
  TMessage extends ConversationLifecycleMessage<TAttachment>,
>(messages: TMessage[], files: ConversationLifecycleFile[] | null | undefined): TMessage[] {
  const lifecycleFiles = (files ?? []).filter((file) => file?.file_id && file.metadata?.fileRole);
  if (lifecycleFiles.length === 0) {
    return messages;
  }

  const filesById = new Map<string, ConversationLifecycleFile>();
  for (const file of lifecycleFiles) {
    filesById.set(file.file_id as string, file);
  }

  const legacyOwnerByFileId = new Map<
    string,
    {
      messageId: string;
      toolCallId?: string;
      isPublishAttachment: boolean;
      timestamp: number;
      index: number;
    }
  >();
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message?.messageId) {
      continue;
    }
    const publishToolCallIds = getPublishToolCallIds(message.content);
    const timestamp = toMillis(message.updatedAt ?? message.createdAt);
    for (const attachment of message.attachments ?? []) {
      const fileId = attachment?.file_id;
      if (
        !fileId ||
        filesById.get(fileId)?.metadata?.fileRole !== CodeFileRoles.deliverable ||
        attachment.metadata?.fileRole !== CodeFileRoles.deliverable
      ) {
        continue;
      }
      const inferredToolCallId =
        attachment.toolCallId ??
        (publishToolCallIds.length === 1 ? publishToolCallIds[0] : undefined);
      const isPublishAttachment =
        inferredToolCallId != null && publishToolCallIds.includes(inferredToolCallId);
      const previous = legacyOwnerByFileId.get(fileId);
      if (
        !previous ||
        (isPublishAttachment && !previous.isPublishAttachment) ||
        (isPublishAttachment === previous.isPublishAttachment &&
          (timestamp > previous.timestamp ||
            (timestamp === previous.timestamp && index > previous.index)))
      ) {
        legacyOwnerByFileId.set(fileId, {
          messageId: message.messageId,
          toolCallId: inferredToolCallId,
          isPublishAttachment,
          timestamp,
          index,
        });
      }
    }
  }

  return messages.map((message) => {
    if (!message.attachments?.length) {
      return message;
    }
    const publishToolCallIds = getPublishToolCallIds(message.content);
    const hydrated = overlayCodeFileLifecycle(message.attachments, lifecycleFiles);
    const attachments: TAttachment[] = [];
    for (const attachment of hydrated) {
      const fileId = attachment?.file_id;
      const lifecycleFile = fileId ? filesById.get(fileId) : undefined;
      if (lifecycleFile?.metadata?.fileRole !== CodeFileRoles.deliverable || !fileId) {
        attachments.push(attachment);
        continue;
      }
      const legacyOwner = legacyOwnerByFileId.get(fileId);
      const ownerMessageId = lifecycleFile.metadata?.publishedMessageId ?? legacyOwner?.messageId;
      if (ownerMessageId && ownerMessageId !== message.messageId) {
        continue;
      }
      const toolCallId =
        lifecycleFile.metadata?.publishedToolCallId ??
        legacyOwner?.toolCallId ??
        (publishToolCallIds.length === 1 ? publishToolCallIds[0] : attachment.toolCallId);
      attachments.push(toolCallId ? { ...attachment, toolCallId } : attachment);
    }
    return { ...message, attachments };
  });
}

export function matchFilesToPublishPaths<
  T extends {
    filename?: string;
    metadata?: { artifactPath?: string; workspacePath?: string };
  },
>(files: T[], paths: string[]): { matched: T[]; missing: string[] } {
  const remaining = [...files];
  const matched: T[] = [];
  const missing: string[] = [];

  for (const requestedPath of paths) {
    const index = remaining.findIndex((file) => {
      const canonical = resolveCanonicalWorkspacePath(file);
      return (
        pathsMatch(canonical, requestedPath) ||
        pathsMatch(file.filename, requestedPath) ||
        pathsMatch(file.metadata?.artifactPath, requestedPath)
      );
    });
    if (index < 0) {
      missing.push(requestedPath);
      continue;
    }
    matched.push(remaining[index] as T);
    remaining.splice(index, 1);
  }

  return { matched, missing };
}

type PublishCandidateFile = {
  file_id?: string;
  messageId?: string;
  updatedAt?: string | Date;
  createdAt?: string | Date;
};

function toMillis(value: string | Date | undefined): number {
  if (value == null) {
    return 0;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function mergePublishCandidateFiles<T extends { file_id?: string }>(
  persisted: T[],
  pending: T[],
): T[] {
  const byId = new Map<string, T>();
  for (const file of persisted) {
    if (file?.file_id) {
      byId.set(file.file_id, file);
    }
  }
  for (const file of pending) {
    if (!file?.file_id) {
      continue;
    }
    const existing = byId.get(file.file_id);
    byId.set(file.file_id, existing ? { ...existing, ...file } : file);
  }
  return [...byId.values()];
}

export function sortFilesForPublish<T extends PublishCandidateFile>(
  files: T[],
  runId?: string,
): T[] {
  return [...files].sort((left, right) => {
    const leftCurrent = runId != null && left.messageId === runId ? 1 : 0;
    const rightCurrent = runId != null && right.messageId === runId ? 1 : 0;
    if (leftCurrent !== rightCurrent) {
      return rightCurrent - leftCurrent;
    }
    return (
      toMillis(right.updatedAt ?? right.createdAt) - toMillis(left.updatedAt ?? left.createdAt)
    );
  });
}
