import { Document, Types } from 'mongoose';
import type {
  GraphEdge,
  AgentToolOptions,
  AgentToolResources,
  AgentSubagentsConfig,
  ReasoningEffort,
} from 'librechat-data-provider';

export interface ISupportContact {
  name?: string;
  email?: string;
}

export type AgentGovernanceStatus =
  | 'draft'
  | 'in_review'
  | 'published'
  | 'archived'
  | 'disabled'
  | 'deleted';

export type AgentVisibility = 'private' | 'shared_only' | 'marketplace';
export type AgentVisualMode = 'category' | 'icon' | 'image';

export interface IAgentGovernance {
  status: AgentGovernanceStatus;
  isOfficial?: boolean;
  submittedBy?: Types.ObjectId;
  submittedAt?: Date;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  disabledReason?: string;
  pendingPublicShareRequest?: {
    requestedBy?: Types.ObjectId;
    requestedAt?: Date;
    accessRoleId?: string;
  };
}

export interface IAgentGovernanceEvent {
  type:
    | 'submitted_for_review'
    | 'published'
    | 'archived'
    | 'disabled'
    | 're_enabled'
    | 'official_added'
    | 'official_removed'
    | 'public_share_requested'
    | 'public_share_request_cleared'
    | 'ownership_transferred'
    | 'visibility_changed'
    | 'soft_deleted';
  actor: Types.ObjectId;
  occurredAt: Date;
  metadata?: Record<string, unknown>;
}

export interface IAgent extends Omit<Document, 'model'> {
  id: string;
  name?: string;
  name_en?: string;
  name_fr?: string;
  description?: string;
  description_en?: string;
  description_fr?: string;
  instructions?: string;
  avatar?: {
    filepath: string;
    source: string;
  };
  visualMode?: AgentVisualMode;
  iconKey?: string | null;
  provider: string;
  model: string;
  model_parameters?: Record<string, unknown>;
  reasoning_effort?: ReasoningEffort | null;
  allow_reasoning_effort_override?: boolean;
  dataClassification?: 'unclassified' | 'protected_b';
  artifacts?: string;
  access_level?: number;
  recursion_limit?: number;
  tools?: string[];
  skills?: string[];
  skills_enabled?: boolean;
  tool_kwargs?: Array<unknown>;
  actions?: string[];
  author: Types.ObjectId;
  authorName?: string;
  hide_sequential_outputs?: boolean;
  end_after_tools?: boolean;
  /** @deprecated Use edges instead */
  agent_ids?: string[];
  edges?: GraphEdge[];
  /** @deprecated Use ACL permissions instead */
  isCollaborative?: boolean;
  conversation_starters?: string[];
  conversation_starters_fr?: string[];
  tool_resources?: AgentToolResources;
  projectIds?: Types.ObjectId[];
  versions?: Omit<IAgent, 'versions'>[];
  category: string;
  support_contact?: ISupportContact;
  is_promoted?: boolean;
  governance?: IAgentGovernance;
  visibility?: AgentVisibility;
  governanceEvents?: IAgentGovernanceEvent[];
  deletion?: {
    deletedAt?: Date;
    deletedBy?: Types.ObjectId;
    previousStatus?: AgentGovernanceStatus;
    previousVisibility?: AgentVisibility;
    aclSnapshot?: Array<Record<string, unknown>>;
    projectIds?: Types.ObjectId[];
  };
  /** MCP server names extracted from tools for efficient querying */
  mcpServerNames?: string[];
  /** Per-tool configuration (defer_loading, allowed_callers) */
  tool_options?: AgentToolOptions;
  /** Subagent spawning configuration — isolated-context child agents. */
  subagents?: AgentSubagentsConfig;
  tenantId?: string;
}
