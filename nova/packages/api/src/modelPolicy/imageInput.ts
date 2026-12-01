import {
  Constants,
  ErrorTypes,
  isVisionInputFile,
  buildModelVisionMap,
  getModelVisionSupport,
} from 'librechat-data-provider';
import type { Agent, DeploymentModelCatalogue } from 'librechat-data-provider';
import type { IMongoFile } from '@librechat/data-schemas';
import type { FilterQuery } from 'mongoose';
import { collectEdgeAgentIds } from '~/agents/edges';
import { getThreadData } from '~/utils/message';

/** The agent the request will run, after model policy and classification resolution. */
export type ImageInputAgent = {
  provider?: string | null;
  model?: string | null;
  model_parameters?: { model?: string | null; resendFiles?: boolean | null } | null;
};

type ThreadMessage = Parameters<typeof getThreadData>[0][number];

export type ModelImageInputDeps = {
  getFiles: (
    filter: FilterQuery<IMongoFile>,
    sortOptions?: null,
    selectFields?: string,
  ) => Promise<IMongoFile[] | null>;
  getMessages: (
    filter: Record<string, unknown>,
    select?: string,
  ) => Promise<ThreadMessage[] | null>;
};

export type ModelImageInputCheck =
  | { allowed: true }
  | { allowed: false; code: ErrorTypes.MODEL_IMAGE_INPUT_UNSUPPORTED };

const collectRequestFileIds = (files: unknown, fileIds: Set<string>) => {
  if (!Array.isArray(files)) {
    return;
  }
  for (const file of files) {
    const fileId = (file as { file_id?: unknown } | null)?.file_id;
    if (typeof fileId === 'string' && fileId.length > 0) {
      fileIds.add(fileId);
    }
  }
};

/**
 * Refuses image input that the resolved model cannot read, before guardrails or the provider see
 * the request. Capability comes only from the deployment model catalogue and file types only from
 * the caller's own stored files; request metadata is used solely to name candidate file IDs.
 * The history check reads only the active branch of the requested conversation.
 */
export async function checkModelImageInput({
  catalogue,
  agent,
  user,
  body,
  deps,
}: {
  catalogue: DeploymentModelCatalogue;
  agent: ImageInputAgent;
  user: { id: string; tenantId?: string };
  body: { files?: unknown; conversationId?: unknown; parentMessageId?: unknown };
  deps: ModelImageInputDeps;
}): Promise<ModelImageInputCheck> {
  const supportsVision = getModelVisionSupport(
    buildModelVisionMap(catalogue.models),
    agent.provider,
    agent.model ?? agent.model_parameters?.model,
  );
  if (supportsVision === true) {
    return { allowed: true };
  }

  const fileIds = new Set<string>();
  collectRequestFileIds(body.files, fileIds);

  const { conversationId, parentMessageId } = body;
  if (
    agent.model_parameters?.resendFiles !== false &&
    typeof conversationId === 'string' &&
    conversationId !== Constants.NEW_CONVO &&
    typeof parentMessageId === 'string' &&
    parentMessageId !== Constants.NO_PARENT
  ) {
    const messages = await deps.getMessages(
      { conversationId, user: user.id },
      'messageId parentMessageId files',
    );
    for (const fileId of getThreadData(messages ?? [], parentMessageId).fileIds) {
      fileIds.add(fileId);
    }
  }

  if (fileIds.size === 0) {
    return { allowed: true };
  }

  const filter: FilterQuery<IMongoFile> = {
    file_id: { $in: Array.from(fileIds) },
    user: user.id,
  };
  if (user.tenantId) {
    filter.tenantId = user.tenantId;
  }
  const files = (await deps.getFiles(filter, null, 'file_id type source embedded metadata')) ?? [];
  return files.some(isVisionInputFile)
    ? { allowed: false, code: ErrorTypes.MODEL_IMAGE_INPUT_UNSUPPORTED }
    : { allowed: true };
}

/**
 * Preflight every model that shares the conversation, without initializing tools or starting a
 * run. The loader must apply the same access, runtime and classification gates as discovery.
 * Spawned subagents have isolated, text-task contexts and do not receive these image attachments.
 */
export async function collectImageInputAgents(
  roots: Agent[],
  loadAccessibleAgent: (id: string) => Promise<Agent | null>,
): Promise<Agent[]> {
  const agents = [...roots];
  const visited = new Set(roots.map((agent) => agent.id));
  for (let index = 0; index < agents.length; index++) {
    const agent = agents[index];
    const ids = collectEdgeAgentIds(agent.edges);
    for (const id of agent.agent_ids ?? []) {
      ids.add(id);
    }
    for (const id of ids) {
      if (visited.has(id)) {
        continue;
      }
      visited.add(id);
      const connected = await loadAccessibleAgent(id);
      if (connected) {
        agents.push(connected);
      }
    }
  }
  return agents;
}
