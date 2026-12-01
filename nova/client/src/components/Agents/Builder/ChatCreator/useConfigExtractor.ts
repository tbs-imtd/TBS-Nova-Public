import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  agentBuilderDraftResolutionResultV1Schema,
  agentDraftBundleV1Schema,
  agentDraftV1Schema,
} from 'librechat-data-provider';

import type {
  AgentBuilderCatalogSearchItemV1,
  AgentBuilderDraftResolutionResultV1,
  AgentBuilderReferenceResolutionV1,
  AgentDraftBundleV1,
  AgentDraftV1,
} from 'librechat-data-provider';
import type { UseFormReturn } from 'react-hook-form';
import type { AgentForm } from '~/common';
import { replaceCatalogSearchReference } from './catalogSearch';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  isIncomplete?: boolean;
  agentPlan?: AgentDraftBundleV1;
}

type AgentFormAdapter = Pick<UseFormReturn<AgentForm>, 'getValues' | 'setValue' | 'trigger'>;

interface UseConfigExtractorOptions {
  isStreaming: boolean;
  selectedClassification: NonNullable<AgentForm['dataClassification']>;
  form: AgentFormAdapter;
  resolveDraftBundle: (bundle: AgentDraftBundleV1) => Promise<AgentBuilderDraftResolutionResultV1>;
}

export type ExtractedAgentBuilderConfig = {
  json: string;
  bundle: AgentDraftBundleV1;
  rootDraft: AgentDraftV1;
};

export type StagedAgentBuilderConfig = {
  extracted: ExtractedAgentBuilderConfig;
  resolution: AgentBuilderDraftResolutionResultV1 | null;
  status: 'resolving' | 'ready' | 'team_ready' | 'blocked' | 'applied' | 'error';
};

type StagedAgentFormUpdates = Omit<Partial<AgentForm>, 'model_parameters'> & {
  model_parameters?: Partial<AgentForm['model_parameters']>;
};

function getFencedJsonCandidates(content: string): string[] {
  const candidates: string[] = [];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match = fencedBlockPattern.exec(content);

  while (match != null) {
    const candidate = match[1].trim();
    if (candidate.length > 0) {
      candidates.push(candidate);
    }
    match = fencedBlockPattern.exec(content);
  }

  return candidates;
}

function getBalancedJsonCandidates(content: string): string[] {
  const candidates: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let isEscaped = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];

    if (inString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (character === '\\') {
        isEscaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }

    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{') {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
      continue;
    }
    if (character !== '}' || depth === 0) {
      continue;
    }

    depth -= 1;
    if (depth === 0 && start >= 0) {
      candidates.push(content.slice(start, index + 1));
      start = -1;
    }
  }

  return candidates;
}

function normalizeDraftBundle(draft: AgentDraftV1): AgentDraftBundleV1 {
  return {
    schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
    data_classification: draft.direct.data_classification,
    root_draft_key: draft.draft_key,
    drafts: [draft],
    relationships: [],
  };
}

function parseDraftCandidate(candidate: string): ExtractedAgentBuilderConfig | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }

  const bundleResult = agentDraftBundleV1Schema.safeParse(parsed);
  const bundle = bundleResult.success
    ? bundleResult.data
    : (() => {
        const draftResult = agentDraftV1Schema.safeParse(parsed);
        return draftResult.success ? normalizeDraftBundle(draftResult.data) : null;
      })();
  if (bundle == null) {
    return null;
  }

  const rootDraft = bundle.drafts.find((draft) => draft.draft_key === bundle.root_draft_key);
  if (rootDraft == null) {
    return null;
  }

  return {
    json: candidate,
    bundle,
    rootDraft,
  };
}

export function extractAgentBuilderPlanConfig(
  agentPlan: AgentDraftBundleV1,
): ExtractedAgentBuilderConfig | null {
  const result = agentDraftBundleV1Schema.safeParse(agentPlan);
  if (!result.success) {
    return null;
  }
  const bundle = result.data;
  const rootDraft = bundle.drafts.find((draft) => draft.draft_key === bundle.root_draft_key);
  if (rootDraft == null) {
    return null;
  }
  return {
    json: JSON.stringify(bundle),
    bundle,
    rootDraft,
  };
}

export function extractAgentBuilderConfig(
  messageContent: string,
): ExtractedAgentBuilderConfig | null {
  const candidates = [
    ...getFencedJsonCandidates(messageContent),
    ...getBalancedJsonCandidates(messageContent),
  ];
  const uniqueCandidates = new Set(candidates);

  for (const candidate of uniqueCandidates) {
    const extracted = parseDraftCandidate(candidate);
    if (extracted != null) {
      return extracted;
    }
  }

  return null;
}

function mapResolvedDraftToFormFields(
  resolution: AgentBuilderDraftResolutionResultV1,
): StagedAgentFormUpdates | null {
  if (resolution.status !== 'resolved' || resolution.resolved == null) {
    return null;
  }
  if (resolution.bundle.drafts.length !== 1 || resolution.bundle.relationships.length > 0) {
    return null;
  }
  if (
    resolution.resolved.root_draft_key !== resolution.bundle.root_draft_key ||
    resolution.resolved.data_classification !== resolution.bundle.data_classification
  ) {
    return null;
  }

  const rootDraft = resolution.resolved.drafts.find(
    (draft) => draft.draft_key === resolution.bundle.root_draft_key,
  );
  if (rootDraft == null || resolution.resolved.drafts.length !== 1) {
    return null;
  }

  return {
    name: rootDraft.name_en,
    name_en: rootDraft.name_en,
    name_fr: rootDraft.name_fr,
    description: rootDraft.description_en,
    description_en: rootDraft.description_en,
    description_fr: rootDraft.description_fr,
    instructions: rootDraft.instructions,
    conversation_starters: rootDraft.conversation_starters,
    conversation_starters_fr: rootDraft.conversation_starters_fr ?? [],
    dataClassification: rootDraft.dataClassification,
    category: rootDraft.category,
    provider: rootDraft.provider,
    model: rootDraft.model,
    execute_code: rootDraft.execute_code,
    web_search: rootDraft.web_search,
    file_search: rootDraft.file_search,
    artifacts: rootDraft.artifacts,
    end_after_tools: rootDraft.end_after_tools,
    hide_sequential_outputs: rootDraft.hide_sequential_outputs,
    visualMode: rootDraft.visualMode,
    iconKey: rootDraft.iconKey,
    reasoning_effort: rootDraft.reasoning_effort ?? undefined,
    allow_reasoning_effort_override: rootDraft.allow_reasoning_effort_override,
    model_parameters: rootDraft.model_parameters,
    recursion_limit: rootDraft.recursion_limit ?? undefined,
    support_contact: rootDraft.support_contact ?? {},
    tools: rootDraft.tools,
    tool_options: rootDraft.tool_options,
    skills_enabled: rootDraft.skills_enabled,
    skills: rootDraft.skills ?? [],
    edges: [],
    agent_ids: [],
    subagents: rootDraft.subagents,
  };
}

function getStagedResolution(
  extracted: ExtractedAgentBuilderConfig,
  rawResolution: AgentBuilderDraftResolutionResultV1,
  selectedClassification: NonNullable<AgentForm['dataClassification']>,
): StagedAgentBuilderConfig | null {
  const parsedResolution = agentBuilderDraftResolutionResultV1Schema.safeParse(rawResolution);
  if (
    !parsedResolution.success ||
    JSON.stringify(parsedResolution.data.bundle) !== JSON.stringify(extracted.bundle)
  ) {
    return null;
  }

  const resolution = parsedResolution.data;
  const canonicalContextMatches =
    resolution.resolved == null ||
    (resolution.resolved.root_draft_key === resolution.bundle.root_draft_key &&
      resolution.resolved.data_classification === resolution.bundle.data_classification);
  if (!canonicalContextMatches) {
    return null;
  }

  const isSingleAgent =
    resolution.bundle.drafts.length === 1 && resolution.bundle.relationships.length === 0;
  const classificationMatches =
    resolution.bundle.data_classification === selectedClassification &&
    resolution.resolved?.data_classification === selectedClassification;
  let status: StagedAgentBuilderConfig['status'] = 'blocked';
  if (resolution.status === 'resolved' && classificationMatches) {
    status = isSingleAgent ? 'ready' : 'team_ready';
  }

  return {
    extracted,
    resolution,
    status,
  };
}

export function useConfigExtractor(
  messages: ChatMessage[],
  { isStreaming, selectedClassification, form, resolveDraftBundle }: UseConfigExtractorOptions,
) {
  const [stagedConfig, setStagedConfig] = useState<StagedAgentBuilderConfig | null>(null);
  const ignoredJsonRef = useRef('');
  const resolutionGenerationRef = useRef(0);
  const stagedExtractedRef = useRef<ExtractedAgentBuilderConfig | null>(null);

  const stageAndResolve = useCallback(
    (extracted: ExtractedAgentBuilderConfig) => {
      const resolutionGeneration = resolutionGenerationRef.current + 1;
      resolutionGenerationRef.current = resolutionGeneration;
      stagedExtractedRef.current = extracted;
      setStagedConfig({
        extracted,
        resolution: null,
        status: 'resolving',
      });

      return resolveDraftBundle(extracted.bundle)
        .then((rawResolution) => {
          if (resolutionGeneration !== resolutionGenerationRef.current) {
            return;
          }

          const nextStagedConfig = getStagedResolution(
            extracted,
            rawResolution,
            selectedClassification,
          );
          if (nextStagedConfig == null) {
            setStagedConfig({
              extracted,
              resolution: null,
              status: 'error',
            });
            return;
          }
          setStagedConfig(nextStagedConfig);
        })
        .catch(() => {
          if (resolutionGeneration !== resolutionGenerationRef.current) {
            return;
          }
          setStagedConfig({
            extracted,
            resolution: null,
            status: 'error',
          });
        });
    },
    [resolveDraftBundle, selectedClassification],
  );

  useEffect(() => {
    if (isStreaming || messages.length === 0) {
      return;
    }

    let latestAssistantMessage: ChatMessage | null = null;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'assistant') {
        latestAssistantMessage = messages[index];
        break;
      }
    }
    if (latestAssistantMessage == null || latestAssistantMessage.isIncomplete === true) {
      return;
    }

    const extracted =
      latestAssistantMessage.agentPlan != null
        ? extractAgentBuilderPlanConfig(latestAssistantMessage.agentPlan)
        : extractAgentBuilderConfig(latestAssistantMessage.content);
    if (
      extracted == null ||
      extracted.json === ignoredJsonRef.current ||
      extracted.json === stagedConfig?.extracted.json
    ) {
      return;
    }

    void stageAndResolve(extracted);
  }, [isStreaming, messages, stageAndResolve, stagedConfig?.extracted.json]);

  const repairCatalogReference = useCallback(
    async (
      resolution: Pick<AgentBuilderReferenceResolutionV1, 'kind' | 'path'>,
      item: AgentBuilderCatalogSearchItemV1,
    ) => {
      const currentExtracted = stagedExtractedRef.current;
      if (currentExtracted == null) {
        return false;
      }

      const bundle = replaceCatalogSearchReference(currentExtracted.bundle, resolution, item);
      if (bundle == null) {
        return false;
      }
      const rootDraft = bundle.drafts.find((draft) => draft.draft_key === bundle.root_draft_key);
      if (rootDraft == null) {
        return false;
      }

      await stageAndResolve({
        json: currentExtracted.json,
        bundle,
        rootDraft,
      });
      return true;
    },
    [stageAndResolve],
  );

  const restageResolution = useCallback(
    (rawResolution: AgentBuilderDraftResolutionResultV1) => {
      const extracted = stagedExtractedRef.current;
      if (extracted == null) {
        return false;
      }
      const nextStagedConfig = getStagedResolution(
        extracted,
        rawResolution,
        selectedClassification,
      );
      if (nextStagedConfig == null) {
        return false;
      }

      resolutionGenerationRef.current += 1;
      setStagedConfig(nextStagedConfig);
      return true;
    },
    [selectedClassification],
  );

  const applyStagedConfig = useCallback(async () => {
    if (stagedConfig?.status !== 'ready' || stagedConfig.resolution == null) {
      return false;
    }

    const updates = mapResolvedDraftToFormFields(stagedConfig.resolution);
    if (updates == null) {
      return false;
    }

    const currentValues = form.getValues();
    if (updates.model_parameters != null) {
      updates.model_parameters = {
        ...currentValues.model_parameters,
        ...updates.model_parameters,
      };
    }
    const updatedFields: Array<keyof AgentForm> = [];
    for (const [key, value] of Object.entries(updates)) {
      const formKey = key as keyof AgentForm;
      if (JSON.stringify(value) === JSON.stringify(currentValues[formKey])) {
        continue;
      }
      form.setValue(formKey, value as AgentForm[typeof formKey], {
        shouldDirty: false,
        shouldTouch: false,
        shouldValidate: false,
      });
      updatedFields.push(formKey);
    }

    const isValid = updatedFields.length === 0 || (await form.trigger(updatedFields));
    if (!isValid) {
      for (const formKey of updatedFields) {
        form.setValue(formKey, currentValues[formKey], {
          shouldDirty: false,
          shouldTouch: false,
          shouldValidate: false,
        });
      }
      await form.trigger(updatedFields);
      return false;
    }
    for (const formKey of updatedFields) {
      form.setValue(formKey, updates[formKey] as AgentForm[typeof formKey], {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: false,
      });
    }

    setStagedConfig((current) =>
      current?.extracted.json === stagedConfig.extracted.json
        ? { ...current, status: 'applied' }
        : current,
    );
    return true;
  }, [form, stagedConfig]);

  const discardStagedConfig = useCallback(() => {
    resolutionGenerationRef.current += 1;
    if (stagedConfig != null) {
      ignoredJsonRef.current = stagedConfig.extracted.json;
    }
    stagedExtractedRef.current = null;
    setStagedConfig(null);
  }, [stagedConfig]);

  const resetStagedConfig = useCallback(() => {
    resolutionGenerationRef.current += 1;
    ignoredJsonRef.current = '';
    stagedExtractedRef.current = null;
    setStagedConfig(null);
  }, []);

  return {
    stagedConfig,
    applyStagedConfig,
    discardStagedConfig,
    repairCatalogReference,
    restageResolution,
    resetStagedConfig,
  };
}
