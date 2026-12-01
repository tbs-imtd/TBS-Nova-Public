// Centralized, deterministic agent IDs for Nova defaults across environments.
// Keeping these stable allows the same codebase to work with different databases.
export const AGENT_IDS = {
  // Legacy Unclassified compatibility agent.
  NOVA_DEFAULT: 'agent_NOVA_v1_2026',
  // Default Protected B agent (seeded via config/setup-default-agents.js).
  PROTECTED_B_DEFAULT: 'agent_NOVA_PROTECTED_B_v1_2026',
  // Compatibility alias used by historical-conversation paths.
  DEFAULT: 'agent_NOVA_v1_2026',
} as const;
