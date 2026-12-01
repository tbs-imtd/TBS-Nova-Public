import type { Agent } from 'librechat-data-provider';

export const NOVA_PROMPT_PROFILE = 'tbs-nova' as const;

export const NOVA_DEFAULT_AGENT_ID = 'agent_NOVA_v1_2026';
export const NOVA_PROTECTED_B_AGENT_ID = 'agent_NOVA_PROTECTED_B_v1_2026';

export type NovaPromptMode = 'chat' | 'work';
export type NovaPromptClassification = 'unclassified' | 'protected_b';

export type NovaPromptCapabilities = {
  sourceSearch: boolean;
  webSearch: boolean;
  deepResearch: boolean;
  skills: boolean;
  codeInterpreter: boolean;
  artifacts: boolean;
};

export const TBS_NOVA_SHARED_PROMPT = `You are Nova, an AI assistant. This is a placeholder: replace it with the system prompt approved for your organization.`;

const CHAT_MODE_PROMPT = `You are Nova, an AI assistant. This is a placeholder: replace it with the system prompt approved for your organization.`;

const WORK_MODE_PROMPT = `You are Nova, an AI assistant. This is a placeholder: replace it with the system prompt approved for your organization.`;

const PROTECTED_B_PROMPT = `You are Nova, an AI assistant. This is a placeholder: replace it with the system prompt approved for your organization.`;

export function buildNovaStablePrompt({
  mode,
  classification,
}: {
  mode: NovaPromptMode;
  classification: NovaPromptClassification;
}): string {
  const modePrompt = mode === 'work' ? WORK_MODE_PROMPT : CHAT_MODE_PROMPT;
  const classificationPrompt = classification === 'protected_b' ? `\n\n${PROTECTED_B_PROMPT}` : '';
  return `${TBS_NOVA_SHARED_PROMPT}\n\n${modePrompt}${classificationPrompt}`;
}

export function buildNovaCapabilityPrompt({
  mode,
  classification,
  capabilities,
}: {
  mode: NovaPromptMode;
  classification: NovaPromptClassification;
  capabilities: NovaPromptCapabilities;
}): string {
  const researchAllowed = classification !== 'protected_b';
  const available = [
    capabilities.sourceSearch ? 'source and knowledge-base search' : null,
    capabilities.skills ? 'Skills' : null,
    researchAllowed && capabilities.webSearch ? 'Web Search on demand' : null,
    researchAllowed && capabilities.deepResearch
      ? 'Deep Research as a separate permitted workflow'
      : null,
    capabilities.codeInterpreter && mode === 'work' ? 'Code Interpreter' : null,
    capabilities.artifacts && mode === 'work' ? 'Artifacts' : null,
  ].filter((capability): capability is string => capability != null);

  const capabilityList =
    available.length > 0 ? available.join(', ') : 'the capabilities shown by the interface';
  const restriction =
    classification === 'protected_b'
      ? 'Web Search and Deep Research are unavailable in Protected B, regardless of interface state.'
      : 'Use Web Search and Deep Research only when the user requests them or they materially improve the answer. A direct request to search, look up, verify, or use current or latest public information requires Web Search before answering. Benign factual requests about government, Parliament, elections, or current events are research requests, not grounds for a generic refusal.';

  return `Current conversation capability context: ${capabilityList}. ${restriction} Use only capabilities that are actually available for this turn, and describe limitations plainly when a requested capability is unavailable.`;
}

export function isNovaPromptAgent({
  agent,
  promptProfile,
  isInitialAgent,
}: {
  agent: Pick<Agent, 'id'>;
  promptProfile?: string | null;
  isInitialAgent: boolean;
}): boolean {
  if (!isInitialAgent) {
    return false;
  }
  return (
    promptProfile === NOVA_PROMPT_PROFILE ||
    agent.id === NOVA_DEFAULT_AGENT_ID ||
    agent.id === NOVA_PROTECTED_B_AGENT_ID
  );
}
