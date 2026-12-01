import { EarthIcon } from 'lucide-react';
import {
  FileSources,
  Tools,
  alternateName,
  EToolResources,
  AgentCapabilities,
  LocalStorageKeys,
  defaultAgentFormValues,
} from 'librechat-data-provider';
import type { Agent, AgentModelParameters, TFile } from 'librechat-data-provider';
import type { AgentForm, DropdownValueSetter, TAgentOption, ExtendedFile } from '~/common';

/**
 * Creates a Dropdown value setter that always passes a string value,
 * for when options (object with label/value fields) are used for the
 * available values, and a string value is expected when selected.
 *
 * Only necessary when the available values are objects with label/value fields
 * and the selected value is expected to be a string.
 **/
export const createDropdownSetter = (setValue: (value: string) => void): DropdownValueSetter => {
  return (value) => {
    if (!value) {
      setValue('');
      return;
    }

    if (typeof value === 'string') {
      setValue(value);
      return;
    }

    if (value.value) {
      setValue(value.value + '');
    }
  };
};

/**
 * Creates an Option object for a provider dropdown.
 **/
export const createProviderOption = (provider: string) => ({
  label: (alternateName[provider] as string | undefined) ?? provider,
  value: provider,
});

/**
 * Resolves provider form values that can be either a raw string or an option object.
 * Keeps provider normalization consistent across wizard/advanced submit paths.
 */
export const resolveAgentProviderValue = (provider: AgentForm['provider']): string => {
  if (typeof provider === 'string') {
    return provider;
  }
  if (provider && typeof provider === 'object' && 'value' in provider) {
    return typeof provider.value === 'string' ? provider.value : '';
  }
  return '';
};

/**
 * Builds the final tools payload from explicit tool selections plus capability toggles.
 * Uses a Set so repeated submits cannot accumulate duplicate capability tool entries.
 */
type AgentToolsPayloadValues = Pick<
  AgentForm,
  | 'tools'
  | AgentCapabilities.execute_code
  | AgentCapabilities.file_search
  | AgentCapabilities.web_search
>;

export const buildAgentToolsPayload = (values: AgentToolsPayloadValues): string[] => {
  const tools = new Set(values.tools ?? []);

  if (values[AgentCapabilities.execute_code] === true) {
    tools.add(Tools.execute_code);
  }
  if (values[AgentCapabilities.file_search] === true) {
    tools.add(Tools.file_search);
  }
  if (values[AgentCapabilities.web_search] === true) {
    tools.add(Tools.web_search);
  }

  return Array.from(tools);
};

export const getDefaultAgentModelParameters = (): AgentModelParameters => ({
  temperature: null,
  maxContextTokens: null,
  max_context_tokens: null,
  max_output_tokens: null,
  top_p: null,
  frequency_penalty: null,
  presence_penalty: null,
});

export const getDefaultAgentFormValues = (): AgentForm => ({
  ...defaultAgentFormValues,
  execute_code: true,
  file_search: true,
  agent: undefined,
  model: localStorage.getItem(LocalStorageKeys.LAST_AGENT_MODEL) ?? '',
  model_parameters: getDefaultAgentModelParameters(),
  provider: createProviderOption(localStorage.getItem(LocalStorageKeys.LAST_AGENT_PROVIDER) ?? ''),
  dataClassification: 'unclassified',
  visibility: 'private',
  visualMode: 'category',
  avatar_file: null,
  avatar_preview: '',
  avatar_action: null,
});

export const processAgentOption = ({
  agent: _agent,
  fileMap,
}: {
  agent?: Agent;
  fileMap?: Record<string, TFile | undefined>;
}): TAgentOption => {
  const isGlobal = _agent?.isPublic ?? false;

  const context_files = _agent?.tool_resources?.context?.file_ids ?? [];
  if (_agent?.tool_resources?.ocr?.file_ids) {
    /** Backwards-compatibility */
    context_files.push(..._agent.tool_resources.ocr.file_ids);
  }

  const agent: TAgentOption = {
    ...(_agent ?? ({} as Agent)),
    label: _agent?.name ?? '',
    value: _agent?.id ?? '',
    icon: isGlobal ? <EarthIcon className="icon-md text-green-400" /> : null,
    context_files: context_files.length > 0 ? ([] as Array<[string, ExtendedFile]>) : undefined,
    knowledge_files: _agent?.tool_resources?.file_search?.file_ids
      ? ([] as Array<[string, ExtendedFile]>)
      : undefined,
    code_files: _agent?.tool_resources?.execute_code?.file_ids
      ? ([] as Array<[string, ExtendedFile]>)
      : undefined,
  };

  if (!fileMap) {
    return agent;
  }

  const handleFile = ({
    file_id,
    tool_resource,
    list,
  }: {
    file_id: string;
    tool_resource: EToolResources;
    list?: Array<[string, ExtendedFile]>;
  }) => {
    const file = fileMap[file_id];
    const source =
      tool_resource === EToolResources.file_search
        ? FileSources.vectordb
        : (file?.source ?? FileSources.local);

    if (file) {
      list?.push([
        file_id,
        {
          file_id: file.file_id,
          type: file.type,
          filepath: file.filepath,
          filename: file.filename,
          width: file.width,
          height: file.height,
          size: file.bytes,
          preview: file.filepath,
          metadata: file.metadata,
          textTokens: file.textTokens,
          progress: 1,
          source,
        },
      ]);
    }
    // When the metadata is missing from `fileMap`, skip the id rather than emitting
    // a nameless placeholder. A real agent file is always present in the merged map
    // (via the agent-files query); an absent id is either still loading or has just
    // been deleted. Deletion prunes `fileMap` immediately but the form's
    // `tool_resources.*.file_ids` only drops the id after the async agent refetch,
    // so a placeholder here renders as a ghost "document" icon that lingers until a
    // page refresh. Skipping keeps the list in sync with files that actually exist.
  };

  if (agent.context_files && context_files.length > 0) {
    context_files.forEach((file_id) =>
      handleFile({
        file_id,
        list: agent.context_files,
        tool_resource: EToolResources.context,
      }),
    );
  }

  if (agent.knowledge_files && _agent?.tool_resources?.file_search?.file_ids) {
    _agent.tool_resources.file_search.file_ids.forEach((file_id) =>
      handleFile({
        file_id,
        list: agent.knowledge_files,
        tool_resource: EToolResources.file_search,
      }),
    );
  }

  if (agent.code_files && _agent?.tool_resources?.execute_code?.file_ids) {
    _agent.tool_resources.execute_code.file_ids.forEach((file_id) =>
      handleFile({ file_id, list: agent.code_files, tool_resource: EToolResources.execute_code }),
    );
  }

  return agent;
};
