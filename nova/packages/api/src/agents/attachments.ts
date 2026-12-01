import type { IMongoFile } from '@librechat/data-schemas';
import type { AssembledDocumentContext } from '~/guardrails/documents';
import type { TokenCountFn } from '~/utils/text';
import type { ServerRequest } from '~/types';
import { extractFileContextDocuments, resolveRuntimeContextTokenLimit } from '~/files';
import { countTokens } from '~/utils/tokenizer';

/** Document positions of each scoped context map, keyed by the map `buildAgentScopedContext` returned. */
const scopedDocuments = new WeakMap<
  ReadonlyMap<string, string>,
  ReadonlyMap<string, AssembledDocumentContext>
>();

/**
 * The document positions recorded while rendering `agentId`'s scoped context, when `contexts`
 * is a map returned by `buildAgentScopedContext`. Pass to `applyContextToAgent`.
 */
export function agentScopedDocumentContext(
  contexts: ReadonlyMap<string, string> | undefined,
  agentId: string,
): AssembledDocumentContext | undefined {
  return contexts ? scopedDocuments.get(contexts)?.get(agentId) : undefined;
}

type FileWithId = {
  file_id?: string | null;
};

export type AgentContextAttachmentCarrier<TFile extends FileWithId = IMongoFile> = {
  id?: string | null;
  agentContextAttachments?: TFile[] | null;
};

export type AgentContextAttachmentsByAgentId<TFile extends FileWithId = IMongoFile> =
  | Map<string, TFile[]>
  | Record<string, TFile[] | undefined>
  | null
  | undefined;

export function collectFileIds<TFile extends FileWithId>(
  files?: Array<TFile | null | undefined> | null,
): Set<string> {
  const fileIds = new Set<string>();
  for (const file of files ?? []) {
    if (file?.file_id) {
      fileIds.add(file.file_id);
    }
  }
  return fileIds;
}

export function buildAgentContextAttachmentsByAgentId<TFile extends FileWithId>(
  configs: Iterable<AgentContextAttachmentCarrier<TFile> | null | undefined>,
): Map<string, TFile[]> {
  const attachmentsByAgentId = new Map<string, TFile[]>();

  for (const config of configs) {
    if (!config?.id || !Array.isArray(config.agentContextAttachments)) {
      continue;
    }
    if (config.agentContextAttachments.length === 0) {
      continue;
    }
    attachmentsByAgentId.set(config.id, config.agentContextAttachments);
  }

  return attachmentsByAgentId;
}

export function getAgentContextAttachments<TFile extends FileWithId>({
  agentId,
  attachmentsByAgentId,
  excludeFileIds,
}: {
  agentId: string;
  attachmentsByAgentId: AgentContextAttachmentsByAgentId<TFile>;
  excludeFileIds?: Set<string>;
}): TFile[] {
  if (!attachmentsByAgentId) {
    return [];
  }

  const attachments: TFile[] =
    attachmentsByAgentId instanceof Map
      ? (attachmentsByAgentId.get(agentId) ?? [])
      : (attachmentsByAgentId[agentId] ?? []);

  if (!excludeFileIds || excludeFileIds.size === 0) {
    return attachments;
  }

  return attachments.filter((file) => !file?.file_id || !excludeFileIds.has(file.file_id));
}

/**
 * Builds each agent's File Context text. The text goes into the system prompt on every turn,
 * so it is held to a ceiling derived from that agent's input budget
 * (`maxContextTokensByAgentId`); without one, oversized documents leave no room for messages
 * and the run aborts.
 */
export async function buildAgentScopedContext({
  agentIds,
  attachmentsByAgentId,
  sharedRunAttachmentIds,
  maxContextTokensByAgentId,
  req,
  tokenCountFn = countTokens,
}: {
  agentIds: string[];
  attachmentsByAgentId: AgentContextAttachmentsByAgentId<IMongoFile>;
  sharedRunAttachmentIds?: Set<string>;
  maxContextTokensByAgentId?: Map<string, number | null | undefined>;
  req?: ServerRequest;
  tokenCountFn?: TokenCountFn;
}): Promise<Map<string, string>> {
  const uniqueAgentIds = Array.from(new Set(agentIds.filter(Boolean)));
  const entries = await Promise.all(
    uniqueAgentIds.map(async (agentId) => {
      const attachments = getAgentContextAttachments({
        agentId,
        attachmentsByAgentId,
        excludeFileIds: sharedRunAttachmentIds,
      });
      if (attachments.length === 0) {
        return [agentId, '', undefined] as const;
      }

      const context = await extractFileContextDocuments({
        attachments,
        req,
        tokenCountFn,
        totalTokenLimit: resolveRuntimeContextTokenLimit(maxContextTokensByAgentId?.get(agentId)),
      });
      return [agentId, context?.text ?? '', context?.documents] as const;
    }),
  );

  const contexts = new Map<string, string>();
  const documents = new Map<string, AssembledDocumentContext>();
  for (const [agentId, context, assembled] of entries) {
    if (!context) {
      continue;
    }
    contexts.set(agentId, context);
    if (assembled) {
      documents.set(agentId, assembled);
    }
  }
  if (documents.size) {
    scopedDocuments.set(contexts, documents);
  }
  return contexts;
}
