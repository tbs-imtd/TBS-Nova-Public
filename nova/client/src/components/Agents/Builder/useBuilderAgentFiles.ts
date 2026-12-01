import { useMemo } from 'react';
import { useFormContext } from 'react-hook-form';
import type { ExtendedFile } from '~/common';
import type { AgentForm } from '~/common';
import { useGetExpandedAgentByIdQuery, useGetAgentFiles } from '~/data-provider';
import { useFileMapContext } from '~/Providers';
import { processAgentOption } from '~/utils';
import { isEphemeralAgent } from '~/common';

/** `processAgentOption` returns Map-entry tuples, which is what the file panels expect. */
type AgentFileEntries = [string, ExtendedFile][];

interface BuilderAgentFiles {
  contextFiles: AgentFileEntries;
  knowledgeFiles: AgentFileEntries;
  codeFiles: AgentFileEntries;
}

const EMPTY_FILE_ENTRIES: AgentFileEntries = [];

/**
 * Resolves an agent's uploaded files by `tool_resource` bucket.
 *
 * Shared by the Configure pane's Knowledge/Capabilities sections and the visual
 * canvas inspector so both read the same source of truth.
 */
export default function useBuilderAgentFiles(agentId: string): BuilderAgentFiles {
  const fileMap = useFileMapContext();
  const { watch } = useFormContext<AgentForm>();
  const formAgent = watch('agent');
  const { data: agentRecord } = useGetExpandedAgentByIdQuery(agentId, {
    enabled: Boolean(agentId) && !isEphemeralAgent(agentId),
  });
  const { data: agentFiles = [] } = useGetAgentFiles(agentId);

  const mergedFileMap = useMemo(() => {
    const nextFileMap = { ...fileMap };
    for (const file of agentFiles) {
      if (file.file_id) {
        nextFileMap[file.file_id] = file;
      }
    }
    return nextFileMap;
  }, [agentFiles, fileMap]);

  const agentForFiles = useMemo(() => {
    if (isEphemeralAgent(agentId)) {
      return undefined;
    }

    if (agentRecord?.id === agentId) {
      return agentRecord;
    }

    if (typeof formAgent !== 'string' && formAgent?.id === agentId) {
      return formAgent;
    }

    return undefined;
  }, [agentId, agentRecord, formAgent]);

  return useMemo(() => {
    if (!agentForFiles) {
      return {
        contextFiles: EMPTY_FILE_ENTRIES,
        knowledgeFiles: EMPTY_FILE_ENTRIES,
        codeFiles: EMPTY_FILE_ENTRIES,
      };
    }

    const processed = processAgentOption({
      agent: agentForFiles,
      fileMap: mergedFileMap,
    });

    return {
      contextFiles: processed.context_files ?? EMPTY_FILE_ENTRIES,
      knowledgeFiles: processed.knowledge_files ?? EMPTY_FILE_ENTRIES,
      codeFiles: processed.code_files ?? EMPTY_FILE_ENTRIES,
    };
  }, [agentForFiles, mergedFileMap]);
}
