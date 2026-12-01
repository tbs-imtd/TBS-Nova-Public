import { AgentCapabilities, ArtifactModes } from 'librechat-data-provider';
import type {
  AgentModelParameters,
  AgentSubagentsConfig,
  AgentToolOptions,
  SupportContact,
  AgentProvider,
  GraphEdge,
  Agent,
  AgentVisibility,
  AgentVisualMode,
  ReasoningEffort,
} from 'librechat-data-provider';
import type { OptionWithIcon, ExtendedFile } from './types';

/** Which dedicated builder tab a route should open to. */
export enum BuilderMode {
  describe = 'describe',
  configure = 'configure',
}

/** The 7 steps in the guided wizard flow (0-indexed). */
export enum WizardStep {
  Identity = 0,
  Instructions = 1,
  Knowledge = 2,
  Capabilities = 3,
  Model = 4,
  Advanced = 5,
  Review = 6,
}

/** Steps that can be skipped (no required fields). */
export const SKIPPABLE_STEPS = new Set<WizardStep>([
  WizardStep.Knowledge,
  WizardStep.Capabilities,
  WizardStep.Advanced,
]);

/** Total number of wizard steps. */
export const WIZARD_STEP_COUNT = Object.keys(WizardStep).filter((k) => !isNaN(Number(k))).length;
export type AgentQueryResult = { found: true; agent: Agent } | { found: false };

export type TAgentOption = OptionWithIcon &
  Agent & {
    knowledge_files?: Array<[string, ExtendedFile]>;
    context_files?: Array<[string, ExtendedFile]>;
    code_files?: Array<[string, ExtendedFile]>;
    _id?: string;
  };

export type TAgentCapabilities = {
  [AgentCapabilities.web_search]: boolean;
  [AgentCapabilities.file_search]: boolean;
  [AgentCapabilities.execute_code]: boolean;
  [AgentCapabilities.end_after_tools]?: boolean;
  [AgentCapabilities.hide_sequential_outputs]?: boolean;
};

export type AgentForm = {
  agent?: TAgentOption;
  id: string;
  dataClassification?: 'unclassified' | 'protected_b';
  name: string | null;
  name_en?: string | null;
  name_fr?: string | null;
  description: string | null;
  description_en?: string | null;
  description_fr?: string | null;
  instructions: string | null;
  conversation_starters?: string[];
  conversation_starters_fr?: string[];
  reasoning_effort?: ReasoningEffort | null;
  allow_reasoning_effort_override?: boolean;
  model: string | null;
  model_parameters: AgentModelParameters;
  tools?: string[];
  /** Per-tool configuration options (deferred loading, allowed callers, etc.) */
  tool_options?: AgentToolOptions;
  skills?: string[];
  skills_enabled?: boolean;
  provider?: AgentProvider | OptionWithIcon;
  /** @deprecated Use edges instead */
  agent_ids?: string[];
  edges?: GraphEdge[];
  subagents?: AgentSubagentsConfig;
  [AgentCapabilities.artifacts]?: ArtifactModes | string;
  recursion_limit?: number;
  support_contact?: SupportContact;
  category: string;
  visibility: AgentVisibility;
  visualMode: AgentVisualMode;
  iconKey?: string | null;
  // Avatar management fields
  avatar_file?: File | null;
  avatar_preview?: string | null;
  avatar_action?: 'upload' | 'reset' | null;
} & TAgentCapabilities;
