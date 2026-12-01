import type { OpenAPIV3 } from 'openapi-types';
import type { AssistantsEndpoint, AgentProvider, ReasoningEffort } from 'src/schemas';
import type { Agents, GraphEdge } from './agents';
import type { AccessRoleIds } from '../accessPermissions';
import type { ContentTypes } from './runs';
import type { TFile } from './files';
import { ArtifactModes } from 'src/artifacts';

export type Schema = OpenAPIV3.SchemaObject & { description?: string };
export type Reference = OpenAPIV3.ReferenceObject & { description?: string };

export type Metadata = {
  avatar?: string;
  author?: string;
} & {
  [key: string]: unknown;
};

export enum Tools {
  execute_code = 'execute_code',
  code_interpreter = 'code_interpreter',
  file_search = 'file_search',
  web_search = 'web_search',
  retrieval = 'retrieval',
  function = 'function',
  memory = 'memory',
  ui_resources = 'ui_resources',
  skill = 'skill',
  read_file = 'read_file',
  bash_tool = 'bash_tool',
  publish_artifact = 'publish_artifact',
}

export enum EToolResources {
  code_interpreter = 'code_interpreter',
  execute_code = 'execute_code',
  file_search = 'file_search',
  image_edit = 'image_edit',
  context = 'context',
  ocr = 'ocr',
}

/**
 * File-attachment resource markers written into an agent's `tools` array by `addAgentResourceFile`
 * (not user-selectable tools). They are never surfaced in the admin classification "Allowed Tools"
 * list, so an admin can neither grant nor revoke them — classification policies must never gate them.
 */
export const classificationExemptToolIds: ReadonlySet<string> = new Set<string>([
  EToolResources.context,
  EToolResources.ocr,
]);

export type Tool = {
  [type: string]: Tools;
};

export type FunctionTool = {
  type: Tools;
  function?: {
    description: string;
    name: string;
    parameters: Record<string, unknown>;
    strict?: boolean;
    additionalProperties?: boolean; // must be false if strict is true https://platform.openai.com/docs/guides/structured-outputs/some-type-specific-keywords-are-not-yet-supported
  };
};

/**
 * A set of resources that are used by the assistant's tools. The resources are
 * specific to the type of tool. For example, the `code_interpreter` tool requires
 * a list of file IDs, while the `file_search` tool requires a list of vector store
 * IDs.
 */
export interface ToolResources {
  code_interpreter?: CodeInterpreterResource;
  file_search?: FileSearchResource;
}
export interface CodeInterpreterResource {
  /**
   * A list of [file](https://platform.openai.com/docs/api-reference/files) IDs made
   * available to the `code_interpreter`` tool. There can be a maximum of 20 files
   * associated with the tool.
   */
  file_ids?: Array<string>;
}

export interface FileSearchResource {
  /**
   * The ID of the
   * [vector store](https://platform.openai.com/docs/api-reference/vector-stores/object)
   * attached to this assistant. There can be a maximum of 1 vector store attached to
   * the assistant.
   */
  vector_store_ids?: Array<string>;
}

/* Assistant types */

export type Assistant = {
  id: string;
  created_at: number;
  description: string | null;
  file_ids?: string[];
  instructions: string | null;
  conversation_starters?: string[];
  metadata: Metadata | null;
  model: string;
  name: string | null;
  object: string;
  tools?: FunctionTool[];
  tool_resources?: ToolResources;
};

export type TAssistantsMap = Record<AssistantsEndpoint, Record<string, Assistant>>;

export type AssistantCreateParams = {
  model: string;
  description?: string | null;
  file_ids?: string[];
  instructions?: string | null;
  conversation_starters?: string[];
  metadata?: Metadata | null;
  name?: string | null;
  tools?: Array<FunctionTool | string>;
  endpoint: AssistantsEndpoint;
  version: number | string;
  append_current_datetime?: boolean;
};

export type AssistantUpdateParams = {
  model?: string;
  description?: string | null;
  file_ids?: string[];
  instructions?: string | null;
  conversation_starters?: string[] | null;
  metadata?: Metadata | null;
  name?: string | null;
  tools?: Array<FunctionTool | string>;
  tool_resources?: ToolResources;
  endpoint: AssistantsEndpoint;
  append_current_datetime?: boolean;
};

export type AssistantListParams = {
  limit?: number;
  before?: string | null;
  after?: string | null;
  order?: 'asc' | 'desc';
  endpoint: AssistantsEndpoint;
};

export type AssistantListResponse = {
  object: string;
  data: Assistant[];
  first_id: string;
  last_id: string;
  has_more: boolean;
};

export type File = {
  file_id: string;
  id?: string;
  temp_file_id?: string;
  bytes: number;
  created_at: number;
  filename: string;
  object: string;
  purpose: 'fine-tune' | 'fine-tune-results' | 'assistants' | 'assistants_output';
};

/* Agent types */

export type AgentParameterValue = number | string | null;

export type AgentModelParameters = {
  model?: string;
  temperature: AgentParameterValue;
  maxContextTokens: AgentParameterValue;
  max_context_tokens: AgentParameterValue;
  max_output_tokens: AgentParameterValue;
  maxOutputTokens?: AgentParameterValue;
  max_tokens?: AgentParameterValue;
  top_p: AgentParameterValue;
  frequency_penalty: AgentParameterValue;
  presence_penalty: AgentParameterValue;
  useResponsesApi?: boolean;
  /** Whether prior conversation attachments are resent on later turns. */
  resendFiles?: boolean;
  web_search?: boolean | { search_context_size?: 'low' | 'medium' | 'high' };
  code_interpreter?: boolean;
  reasoning_effort?: ReasoningEffort | null;
};

export interface AgentBaseResource {
  /**
   * A list of file IDs made available to the tool.
   */
  file_ids?: Array<string>;
  /**
   * A list of files already fetched.
   */
  files?: Array<TFile>;
}

export interface AgentToolResources {
  [EToolResources.image_edit]?: AgentBaseResource;
  [EToolResources.execute_code]?: ExecuteCodeResource;
  [EToolResources.file_search]?: AgentFileResource;
  [EToolResources.context]?: AgentBaseResource;
  /** @deprecated Use context instead */
  [EToolResources.ocr]?: AgentBaseResource;
}
/**
 * A resource for the execute_code tool.
 * Contains file IDs made available to the tool (max 20 files) and already fetched files.
 */
export type ExecuteCodeResource = AgentBaseResource;

export interface AgentFileResource extends AgentBaseResource {
  /**
   * The ID of the vector store attached to this agent. There
   * can be a maximum of 1 vector store attached to the agent.
   */
  vector_store_ids?: Array<string>;
}
export type SupportContact = {
  name?: string;
  email?: string;
};

/**
 * Specifies who can invoke a tool.
 * - 'direct': LLM can call directly
 * - 'code_execution': Only callable via programmatic tool calling (PTC)
 */
export type AllowedCaller = 'direct' | 'code_execution';

/**
 * Per-tool configuration options stored at the agent level.
 * Keyed by tool_id (e.g., "search_mcp_github").
 */
export type ToolOptions = {
  /**
   * If true, the tool uses deferred loading (discoverable via tool search).
   * @default false
   */
  defer_loading?: boolean;
  /**
   * Specifies who can invoke this tool.
   * - 'direct': LLM can call directly (default behavior)
   * - 'code_execution': Only callable via PTC sandbox
   * @default ['direct']
   */
  allowed_callers?: AllowedCaller[];
};

/**
 * Map of tool_id to its configuration options.
 * Used to customize tool behavior per agent.
 */
export type AgentToolOptions = Record<string, ToolOptions>;

export type AgentGovernanceStatus =
  | 'draft'
  | 'in_review'
  | 'published'
  | 'archived'
  | 'disabled'
  | 'deleted';

export type AgentVisibility = 'private' | 'shared_only' | 'marketplace';
export type AgentVisualMode = 'category' | 'icon' | 'image';

export type AgentGovernance = {
  status: AgentGovernanceStatus;
  isOfficial?: boolean;
  submittedBy?: string | null;
  submittedAt?: string | Date | null;
  reviewedBy?: string | null;
  reviewedAt?: string | Date | null;
  disabledReason?: string | null;
  pendingPublicShareRequest?: {
    requestedBy?: string | null;
    requestedAt?: string | Date | null;
    accessRoleId?: AccessRoleIds | null;
  } | null;
};

export type AgentGovernanceEvent = {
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
  actor: string;
  occurredAt: string | Date;
  metadata?: Record<string, unknown>;
};

/**
 * Configuration for spawning subagents (isolated-context child agents) from an agent.
 * When `enabled` is true, the agent gets a subagent-spawn tool that can delegate work
 * to either itself (when `allowSelf` is true) and/or the listed `agent_ids`.
 */
export type AgentSubagentsConfig = {
  enabled?: boolean;
  /** When true (default), the agent may spawn itself in an isolated context. */
  allowSelf?: boolean;
  /** Specific agents that may be spawned as subagents. */
  agent_ids?: string[];
};

export type Agent = {
  _id?: string;
  id: string;
  name: string | null;
  name_en?: string | null;
  name_fr?: string | null;
  author?: string | null;
  /** The original custom endpoint name, lowercased */
  endpoint?: string | null;
  authorName?: string | null;
  description: string | null;
  description_en?: string | null;
  description_fr?: string | null;
  created_at: number;
  avatar: AgentAvatar | null;
  visualMode?: AgentVisualMode;
  iconKey?: string | null;
  instructions?: string | null;
  additional_instructions?: string | null;
  tools?: string[];
  projectIds?: string[];
  tool_kwargs?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  provider: AgentProvider;
  model: string | null;
  model_parameters: AgentModelParameters;
  reasoning_effort?: ReasoningEffort | null;
  allow_reasoning_effort_override?: boolean;
  conversation_starters?: string[];
  conversation_starters_fr?: string[];
  /** @deprecated Use ACL permissions instead */
  isCollaborative?: boolean;
  tool_resources?: AgentToolResources;
  /** @deprecated Use edges instead */
  agent_ids?: string[];
  edges?: GraphEdge[];
  end_after_tools?: boolean;
  hide_sequential_outputs?: boolean;
  artifacts?: ArtifactModes;
  recursion_limit?: number;
  isPublic?: boolean;
  version?: number;
  dataClassification?: 'unclassified' | 'protected_b';
  category?: string;
  support_contact?: SupportContact;
  governance?: AgentGovernance;
  visibility?: AgentVisibility;
  governanceEvents?: AgentGovernanceEvent[];
  deletion?: AgentDeletionMetadata | null;
  /** Per-tool configuration options (deferred loading, allowed callers, etc.) */
  tool_options?: AgentToolOptions;
  /** Optional allowlist of skill ObjectIds. Only applies when `skills_enabled`. */
  skills?: string[];
  /** Master toggle for skill use on this agent. `true` = active (full catalog unless
   *  `skills` narrows it). `false`/undefined = inactive (no skills available). */
  skills_enabled?: boolean;
  /** Subagent spawning configuration — isolated-context child agents. */
  subagents?: AgentSubagentsConfig;
};

export type AgentDeletionAclSnapshot = {
  principalType: string;
  principalId?: string | null;
  principalModel?: string | null;
  resourceType: string;
  resourceId: string;
  permBits: number;
  roleId?: string | null;
  inheritedFrom?: string | null;
  grantedBy?: string | null;
  grantedAt?: string | Date | null;
};

export type AgentDeletionMetadata = {
  deletedAt?: string | Date | null;
  deletedBy?: string | null;
  previousStatus?: AgentGovernanceStatus | null;
  previousVisibility?: AgentVisibility | null;
  aclSnapshot?: AgentDeletionAclSnapshot[];
  projectIds?: string[];
};

export type TAgentsMap = Record<string, Agent | undefined>;

export type AgentCreateParams = {
  name?: string | null;
  name_en?: string | null;
  name_fr?: string | null;
  description?: string | null;
  description_en?: string | null;
  description_fr?: string | null;
  avatar?: AgentAvatar | null;
  visualMode?: AgentVisualMode;
  iconKey?: string | null;
  file_ids?: string[];
  instructions?: string | null;
  tools?: Array<FunctionTool | string>;
  provider: AgentProvider;
  model: string | null;
  model_parameters: AgentModelParameters;
  reasoning_effort?: ReasoningEffort | null;
  allow_reasoning_effort_override?: boolean;
  dataClassification?: 'unclassified' | 'protected_b';
} & Pick<
  Agent,
  | 'agent_ids'
  | 'edges'
  | 'end_after_tools'
  | 'hide_sequential_outputs'
  | 'artifacts'
  | 'recursion_limit'
  | 'category'
  | 'support_contact'
  | 'visibility'
  | 'tool_options'
  | 'skills'
  | 'skills_enabled'
  | 'subagents'
  | 'conversation_starters'
  | 'conversation_starters_fr'
>;

export type AgentUpdateParams = {
  name?: string | null;
  name_en?: string | null;
  name_fr?: string | null;
  description?: string | null;
  description_en?: string | null;
  description_fr?: string | null;
  avatar?: AgentAvatar | null;
  visualMode?: AgentVisualMode;
  iconKey?: string | null;
  file_ids?: string[];
  instructions?: string | null;
  tools?: Array<FunctionTool | string>;
  tool_resources?: ToolResources;
  provider?: AgentProvider;
  model?: string | null;
  model_parameters?: AgentModelParameters;
  reasoning_effort?: ReasoningEffort | null;
  allow_reasoning_effort_override?: boolean;
  dataClassification?: 'unclassified' | 'protected_b';
  projectIds?: string[];
  removeProjectIds?: string[];
  isCollaborative?: boolean;
} & Pick<
  Agent,
  | 'agent_ids'
  | 'edges'
  | 'end_after_tools'
  | 'hide_sequential_outputs'
  | 'artifacts'
  | 'recursion_limit'
  | 'category'
  | 'support_contact'
  | 'visibility'
  | 'tool_options'
  | 'skills'
  | 'skills_enabled'
  | 'subagents'
  | 'conversation_starters'
  | 'conversation_starters_fr'
>;

export type AgentMetadataTranslationDirection = 'en_to_fr' | 'fr_to_en';

export type AgentMetadataTranslationField =
  | 'name_en'
  | 'description_en'
  | 'name_fr'
  | 'description_fr';

export type AgentMetadataTranslationRequest = {
  direction: AgentMetadataTranslationDirection;
  dataClassification: 'unclassified' | 'protected_b';
  name_en?: string;
  description_en?: string;
  name_fr?: string;
  description_fr?: string;
};

export type AgentMetadataTranslationResponse = {
  name_en?: string;
  description_en?: string;
  name_fr?: string;
  description_fr?: string;
  translatedFields: AgentMetadataTranslationField[];
  skippedFields: AgentMetadataTranslationField[];
};

export type UnpublishAgentRequest = {
  confirmationName: string;
};

export type DeleteAgentRequest = {
  confirmationName: string;
};

export type AgentDeletePreviewPrincipal = {
  type: string;
  id?: string | null;
  name?: string | null;
  email?: string | null;
  source?: string | null;
  accessRoleId?: string | null;
};

export type AgentDeletePreviewResponse = {
  agentId: string;
  confirmationNames: string[];
  isMarketplacePublished: boolean;
  sharedPrincipals: AgentDeletePreviewPrincipal[];
};

export type AgentListParams = {
  limit?: number;
  page?: number;
  requiredPermission: number;
  category?: string | string[];
  search?: string;
  cursor?: string;
  promoted?: 0 | 1;
  official?: 0 | 1;
  marketplace?: 0 | 1;
  visibility?: AgentVisibility;
  status?: AgentGovernanceStatus;
  authoredByCurrentUser?: 0 | 1;
  sharedToCurrentUser?: 0 | 1;
};

export type AgentListPagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
};

export type AgentListResponse = {
  object: string;
  data: Agent[];
  first_id: string | null;
  last_id: string | null;
  has_more: boolean;
  after?: string | null;
  pagination?: AgentListPagination;
};

export type SidebarAgent = Pick<
  Agent,
  | '_id'
  | 'id'
  | 'name'
  | 'name_en'
  | 'name_fr'
  | 'avatar'
  | 'visualMode'
  | 'iconKey'
  | 'category'
  | 'dataClassification'
  | 'governance'
  | 'visibility'
  | 'reasoning_effort'
  | 'allow_reasoning_effort_override'
> & {
  ownershipRank: number;
  canEdit: boolean;
  canUse: boolean;
  lastUsedAt?: string | Date | null;
  isPinned?: boolean;
  pinIndex?: number | null;
};

export type SidebarAgentsResponse = {
  object: string;
  data: SidebarAgent[];
};

export type AgentFile = {
  file_id: string;
  id?: string;
  temp_file_id?: string;
  bytes: number;
  created_at: number;
  filename: string;
  object: string;
  purpose: 'fine-tune' | 'fine-tune-results' | 'agents' | 'agents_output';
};

/**
 * Details of the Code Interpreter tool call the run step was involved in.
 * Includes the tool call ID, the code interpreter definition, and the type of tool call.
 */
export type CodeToolCall = {
  id: string; // The ID of the tool call.
  code_interpreter: {
    input: string; // The input to the Code Interpreter tool call.
    outputs: Array<Record<string, unknown>>; // The outputs from the Code Interpreter tool call.
  };
  type: 'code_interpreter'; // The type of tool call, always 'code_interpreter'.
};

/**
 * Details of a Function tool call the run step was involved in.
 * Includes the tool call ID, the function definition, and the type of tool call.
 */
export type FunctionToolCall = {
  id: string; // The ID of the tool call object.
  function: {
    arguments: string; // The arguments passed to the function.
    name: string; // The name of the function.
    output: string | null; // The output of the function, null if not submitted.
  };
  type: 'function'; // The type of tool call, always 'function'.
};

/**
 * Details of a Retrieval tool call the run step was involved in.
 * Includes the tool call ID and the type of tool call.
 */
export type RetrievalToolCall = {
  id: string; // The ID of the tool call object.
  retrieval: unknown; // An empty object for now.
  type: 'retrieval'; // The type of tool call, always 'retrieval'.
};

/**
 * Details of a Retrieval tool call the run step was involved in.
 * Includes the tool call ID and the type of tool call.
 */
export type FileSearchToolCall = {
  id: string; // The ID of the tool call object.
  file_search: unknown; // An empty object for now.
  type: 'file_search'; // The type of tool call, always 'retrieval'.
};

/**
 * Details of the tool calls involved in a run step.
 * Can be associated with one of three types of tools: `code_interpreter`, `retrieval`, or `function`.
 */
export type ToolCallsStepDetails = {
  tool_calls: Array<CodeToolCall | RetrievalToolCall | FileSearchToolCall | FunctionToolCall>; // An array of tool calls the run step was involved in.
  type: 'tool_calls'; // Always 'tool_calls'.
};

export type ImageFile = TFile & {
  /**
   * The [File](https://platform.openai.com/docs/api-reference/files) ID of the image
   * in the message content.
   */
  file_id: string;
  filename: string;
  filepath: string;
  height: number;
  width: number;
  /**
   * Prompt used to generate the image if applicable.
   */
  prompt?: string;
  /**
   * Additional metadata used to generate or about the image/tool_call.
   */
  metadata?: Record<string, unknown>;
};

// FileCitation.ts
export type FileCitation = {
  end_index: number;
  file_citation: FileCitationDetails;
  start_index: number;
  text: string;
  type: 'file_citation';
};

export type FileCitationDetails = {
  file_id: string;
  quote: string;
};

export type FilePath = {
  end_index: number;
  file_path: FilePathDetails;
  start_index: number;
  text: string;
  type: 'file_path';
};

export type FilePathDetails = {
  file_id: string;
};

export type Text = {
  annotations?: Array<FileCitation | FilePath>;
  value: string;
};

export enum AnnotationTypes {
  FILE_CITATION = 'file_citation',
  FILE_PATH = 'file_path',
}

export enum StepStatus {
  IN_PROGRESS = 'in_progress',
  CANCELLED = 'cancelled',
  FAILED = 'failed',
  COMPLETED = 'completed',
  EXPIRED = 'expired',
}

export enum MessageContentTypes {
  TEXT = 'text',
  IMAGE_FILE = 'image_file',
}

//enum for RunStatus
// The status of the run: queued, in_progress, requires_action, cancelling, cancelled, failed, completed, or expired.
export enum RunStatus {
  QUEUED = 'queued',
  IN_PROGRESS = 'in_progress',
  REQUIRES_ACTION = 'requires_action',
  CANCELLING = 'cancelling',
  CANCELLED = 'cancelled',
  FAILED = 'failed',
  COMPLETED = 'completed',
  EXPIRED = 'expired',
}

export type PartMetadata = {
  progress?: number;
  asset_pointer?: string;
  status?: string;
  action?: boolean;
  auth?: string;
  expires_at?: number;
  /** Index indicating parallel sibling content (same stepIndex in multi-agent runs) */
  siblingIndex?: number;
  /** Agent ID for parallel agent rendering - identifies which agent produced this content */
  agentId?: string;
  /** Group ID for parallel content - parts with same groupId are displayed in columns */
  groupId?: number;
};

/** Metadata for parallel content rendering - subset of PartMetadata */
export type ContentMetadata = Pick<PartMetadata, 'agentId' | 'groupId'>;

export type ContentPart = (
  | CodeToolCall
  | RetrievalToolCall
  | FileSearchToolCall
  | FunctionToolCall
  | Agents.AgentToolCall
  | ImageFile
  | Text
) &
  PartMetadata;

export type TextData = (Text & PartMetadata) | undefined;

export type SummaryContentPart = {
  type: ContentTypes.SUMMARY;
  content?: Array<{ type: ContentTypes.TEXT; text: string }>;
  tokenCount?: number;
  summarizing?: boolean;
  summaryVersion?: number;
  model?: string;
  provider?: string;
  createdAt?: string;
};

export type TMessageContentParts =
  | ({
      type: ContentTypes.ERROR;
      text?: string | TextData;
      error?: string;
    } & ContentMetadata)
  | ({ type: ContentTypes.THINK; think?: string | TextData } & ContentMetadata)
  | ({
      type: ContentTypes.TEXT;
      text?: string | TextData;
      tool_call_ids?: string[];
    } & ContentMetadata)
  | ({
      type: ContentTypes.TOOL_CALL;
      tool_call: (
        | CodeToolCall
        | RetrievalToolCall
        | FileSearchToolCall
        | FunctionToolCall
        | Agents.AgentToolCall
      ) &
        PartMetadata;
    } & ContentMetadata)
  | ({ type: ContentTypes.IMAGE_FILE; image_file: ImageFile & PartMetadata } & ContentMetadata)
  | (SummaryContentPart & ContentMetadata)
  | (Agents.AgentUpdate & ContentMetadata)
  | (Agents.MessageContentImageUrl & ContentMetadata)
  | (Agents.MessageContentVideoUrl & ContentMetadata)
  | (Agents.MessageContentInputAudio & ContentMetadata);

export type StreamContentData = TMessageContentParts & {
  /** The index of the current content part */
  index: number;
  /** The current text content was already served but edited to replace elements therein */
  edited?: boolean;
};

export type TContentData = StreamContentData & {
  messageId: string;
  conversationId: string;
  userMessageId: string;
  thread_id: string;
  stream?: boolean;
};

export const actionDelimiter = '_action_';
export const actionDomainSeparator = '---';
const mcpDelimiter = '_mcp_';

export function isActionTool(toolName: string): boolean {
  const actionIdx = toolName.indexOf(actionDelimiter);
  if (actionIdx < 0) {
    return false;
  }
  const mcpIdx = toolName.indexOf(mcpDelimiter);
  return mcpIdx < 0 || mcpIdx < actionIdx;
}

export const hostImageIdSuffix = '_host_copy';
export const hostImageNamePrefix = 'host_copy_';

export type AssistantAvatar = {
  filepath: string;
  source: string;
};

export type AssistantDocument = {
  user: string;
  assistant_id: string;
  conversation_starters?: string[];
  avatar?: AssistantAvatar;
  access_level?: number;
  file_ids?: string[];
  actions?: string[];
  createdAt?: Date;
  updatedAt?: Date;
  append_current_datetime?: boolean;
};

/* Agent types */

export type AgentAvatar = {
  filepath: string;
  source?: string;
};

export enum FilePurpose {
  Vision = 'vision',
  FineTune = 'fine-tune',
  FineTuneResults = 'fine-tune-results',
  Assistants = 'assistants',
  AssistantsOutput = 'assistants_output',
}

export const defaultOrderQuery: {
  order: 'desc';
  limit: 100;
} = {
  order: 'desc',
  limit: 100,
};

export enum AssistantStreamEvents {
  ThreadCreated = 'thread.created',
  ThreadRunCreated = 'thread.run.created',
  ThreadRunQueued = 'thread.run.queued',
  ThreadRunInProgress = 'thread.run.in_progress',
  ThreadRunRequiresAction = 'thread.run.requires_action',
  ThreadRunCompleted = 'thread.run.completed',
  ThreadRunFailed = 'thread.run.failed',
  ThreadRunCancelling = 'thread.run.cancelling',
  ThreadRunCancelled = 'thread.run.cancelled',
  ThreadRunExpired = 'thread.run.expired',
  ThreadRunStepCreated = 'thread.run.step.created',
  ThreadRunStepInProgress = 'thread.run.step.in_progress',
  ThreadRunStepCompleted = 'thread.run.step.completed',
  ThreadRunStepFailed = 'thread.run.step.failed',
  ThreadRunStepCancelled = 'thread.run.step.cancelled',
  ThreadRunStepExpired = 'thread.run.step.expired',
  ThreadRunStepDelta = 'thread.run.step.delta',
  ThreadMessageCreated = 'thread.message.created',
  ThreadMessageInProgress = 'thread.message.in_progress',
  ThreadMessageCompleted = 'thread.message.completed',
  ThreadMessageIncomplete = 'thread.message.incomplete',
  ThreadMessageDelta = 'thread.message.delta',
  ErrorEvent = 'error',
}
