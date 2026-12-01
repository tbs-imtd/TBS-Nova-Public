/**
 * useConfigExtractor – Extracts agent configuration JSON from chat messages.
 *
 * Watches the messages array from the creator chat and looks for JSON blocks
 * in assistant responses. When valid JSON is found, maps it to AgentForm
 * fields and updates the shared form state.
 */
import { useEffect, useRef, useCallback } from 'react';
import { useFormContext } from 'react-hook-form';
import { ReasoningEffort } from 'librechat-data-provider';
import { extractJson, isJson } from '~/utils/json';
import type { AgentForm } from '~/common';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ExtractedAgentBuilderConfig = {
  json: string;
  parsed: Record<string, unknown>;
  updates: Partial<AgentForm>;
};

const isReasoningEffort = (value: string): value is ReasoningEffort =>
  Object.values(ReasoningEffort).includes(value as ReasoningEffort);

function getStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const strings = value.filter((item): item is string => typeof item === 'string');
  return strings.length === value.length ? strings : undefined;
}

function getSubagentsConfig(value: unknown): AgentForm['subagents'] | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const config = value as {
    enabled?: unknown;
    allowSelf?: unknown;
    agent_ids?: unknown;
  };
  const agentIds = getStringArray(config.agent_ids);

  return {
    ...(typeof config.enabled === 'boolean' ? { enabled: config.enabled } : {}),
    ...(typeof config.allowSelf === 'boolean' ? { allowSelf: config.allowSelf } : {}),
    ...(agentIds != null ? { agent_ids: agentIds } : {}),
  };
}

/**
 * Maps a parsed JSON config object to AgentForm field updates.
 * Only sets fields that are present in the parsed data.
 */
export function mapConfigToFormFields(config: Record<string, unknown>): Partial<AgentForm> {
  const updates: Partial<AgentForm> = {};

  if (typeof config.name === 'string') {
    updates.name = config.name;
    updates.name_en = config.name;
  }
  if (typeof config.name_en === 'string') {
    updates.name_en = config.name_en;
    if (!updates.name) {
      updates.name = config.name_en;
    }
  }
  if (typeof config.name_fr === 'string') {
    updates.name_fr = config.name_fr;
    if (!updates.name) {
      updates.name = config.name_fr;
    }
  }
  if (typeof config.description === 'string') {
    updates.description = config.description;
    updates.description_en = config.description;
  }
  if (typeof config.description_en === 'string') {
    updates.description_en = config.description_en;
    if (!updates.description) {
      updates.description = config.description_en;
    }
  }
  if (typeof config.description_fr === 'string') {
    updates.description_fr = config.description_fr;
    if (!updates.description) {
      updates.description = config.description_fr;
    }
  }
  if (typeof config.instructions === 'string') {
    updates.instructions = config.instructions;
  }
  if (typeof config.reasoning_effort === 'string' && isReasoningEffort(config.reasoning_effort)) {
    updates.reasoning_effort = config.reasoning_effort;
  }
  if (typeof config.allow_reasoning_effort_override === 'boolean') {
    updates.allow_reasoning_effort_override = config.allow_reasoning_effort_override;
  }
  if (typeof config.category === 'string') {
    updates.category = config.category;
  }

  // Capability flags
  if (typeof config.execute_code === 'boolean') {
    updates.execute_code = config.execute_code;
  }
  if (typeof config.web_search === 'boolean') {
    updates.web_search = config.web_search;
  }
  if (typeof config.file_search === 'boolean') {
    updates.file_search = config.file_search;
  }
  if (typeof config.artifacts === 'string' || typeof config.artifacts === 'boolean') {
    updates.artifacts = config.artifacts ? 'default' : '';
  }

  // Tools array
  if (Array.isArray(config.tools)) {
    updates.tools = config.tools.filter((tool): tool is string => typeof tool === 'string');
  }

  const skills = getStringArray(config.skills);
  if (skills != null) {
    updates.skills = skills;
  }
  if (typeof config.skills_enabled === 'boolean') {
    updates.skills_enabled = config.skills_enabled;
  }
  const subagents = getSubagentsConfig(config.subagents);
  if (subagents != null) {
    updates.subagents = subagents;
  }

  // Model parameters
  if (config.model_parameters && typeof config.model_parameters === 'object') {
    updates.model_parameters = config.model_parameters as AgentForm['model_parameters'];
  }

  // Advanced settings
  if (typeof config.recursion_limit === 'number') {
    updates.recursion_limit = config.recursion_limit;
  }

  return updates;
}

export function extractAgentBuilderConfig(
  messageContent: string,
): ExtractedAgentBuilderConfig | null {
  const json = extractJson(messageContent);
  if (!json || !isJson(json)) {
    return null;
  }

  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return {
      json,
      parsed,
      updates: mapConfigToFormFields(parsed),
    };
  } catch {
    return null;
  }
}

/**
 * Hook that watches chat messages and extracts agent config from JSON blocks.
 * Automatically updates the shared AgentForm when new config is detected.
 */
export function useConfigExtractor(messages: ChatMessage[]) {
  const { setValue, getValues } = useFormContext<AgentForm>();
  const lastExtractedRef = useRef<string>('');

  const extractAndApply = useCallback(
    (messageContent: string) => {
      const extracted = extractAgentBuilderConfig(messageContent);
      if (extracted == null) {
        return null;
      }

      // Avoid re-processing the same JSON block
      if (extracted.json === lastExtractedRef.current) {
        return null;
      }
      lastExtractedRef.current = extracted.json;

      const currentValues = getValues();
      for (const [key, value] of Object.entries(extracted.updates)) {
        const formKey = key as keyof AgentForm;
        if (value !== undefined && value !== currentValues[formKey]) {
          setValue(formKey, value as AgentForm[typeof formKey]);
        }
      }

      return extracted.updates;
    },
    [setValue, getValues],
  );

  // Process the latest assistant message whenever messages change
  useEffect(() => {
    if (messages.length === 0) {
      return;
    }

    // Find the last assistant message
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') {
        extractAndApply(messages[i].content);
        break;
      }
    }
  }, [messages, extractAndApply]);

  return { extractAndApply };
}
