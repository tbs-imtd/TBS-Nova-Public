import type { NotificationMedia } from './notificationMedia';
import type { InfiniteData } from '@tanstack/react-query';
import type {
  TConversationTag,
  EModelEndpoint,
  TConversation,
  TSharedLink,
  TAttachment,
  TMessage,
  TBanner,
  TNotification,
} from './schemas';
import type { SettingDefinition } from './generate';
import type { FinOpsLimitPressureResponse } from './finops-policy';
import type { TWebSearchMode } from './config';
import type { TMinimalFeedback } from './feedback';
import type { ContentTypes } from './types/runs';
import type { Agent } from './types/assistants';
import type { TPrincipalSearchResult } from './accessPermissions';
import type {
  TCreateSkillNodeRequest,
  TSkillNode,
  TSkillTreeResponse,
  TUpdateSkillNodeRequest,
} from './types/skills';

export * from './schemas';
export type { TCreateSkillNodeRequest, TSkillNode, TSkillTreeResponse, TUpdateSkillNodeRequest };

export type TMessages = TMessage[];

/* TODO: Cleanup EndpointOption types */
export type TEndpointOption = Pick<
  TConversation,
  // Core conversation fields
  | 'endpoint'
  | 'endpointType'
  | 'model'
  | 'modelLabel'
  | 'chatGptLabel'
  | 'promptPrefix'
  | 'temperature'
  | 'topP'
  | 'topK'
  | 'top_p'
  | 'frequency_penalty'
  | 'presence_penalty'
  | 'maxOutputTokens'
  | 'maxContextTokens'
  | 'max_tokens'
  | 'maxTokens'
  | 'resendFiles'
  | 'imageDetail'
  | 'reasoning_effort'
  | 'verbosity'
  | 'instructions'
  | 'additional_instructions'
  | 'append_current_datetime'
  | 'tools'
  | 'stop'
  | 'region'
  | 'additionalModelRequestFields'
  // Anthropic-specific
  | 'promptCache'
  | 'thinking'
  | 'thinkingBudget'
  | 'thinkingLevel'
  | 'effort'
  // Assistant/Agent fields
  | 'assistant_id'
  | 'agent_id'
  | 'classificationMode'
  | 'classification'
  | 'dataClassification'
  // UI/Display fields
  | 'iconURL'
  | 'greeting'
  | 'spec'
  // Artifacts
  | 'artifacts'
  // Files
  | 'file_ids'
  // System field
  | 'system'
  // Google examples
  | 'examples'
  // Context
  | 'context'
> & {
  // Fields specific to endpoint options that don't exist on TConversation
  modelDisplayLabel?: string;
  key?: string | null;
  /** @deprecated Assistants API */
  thread_id?: string;
  // Conversation identifiers for multi-response streams
  overrideConvoId?: string;
  overrideUserMessageId?: string;
  // Model parameters (used by different endpoints)
  modelOptions?: Record<string, unknown>;
  model_parameters?: Record<string, unknown>;
  // Configuration data (added by middleware)
  modelsConfig?: TModelsConfig;
  // File attachments (processed by middleware)
  attachments?: TAttachment[];
  // Knowledge base attachments
  kbAttachments?: string[];
  // Generated prompts
  artifactsPrompt?: string;
  // Agent-specific fields
  agent?: Promise<Agent>;
  // Client-specific options
  clientOptions?: Record<string, unknown>;
  deepResearch?: {
    enabled?: boolean;
    researchKind?: 'unclassified_web' | 'protected_b_sources';
    searchProvider?: 'nova_searxng' | 'azure_deep_research' | 'azure_web_search';
    mode?: 'lite' | 'default' | 'full';
    reportDepth?: 'brief' | 'standard' | 'deep';
    sourceProfile?: 'broad' | 'canada_first';
    allowedDomains?: string[];
    blockedDomains?: string[];
    includeWeb?: boolean;
    clarification?: {
      originalQuery?: string;
      refinedPrompt?: string;
      defaultsApplied?: boolean;
      answers?: {
        id?: string;
        question?: string;
        answer?: string;
        defaulted?: boolean;
      }[];
    };
  };
};

export type TDeepResearchClarificationQuestion = {
  id: string;
  question: string;
  placeholder?: string;
  defaultAnswer?: string;
};

export type TDeepResearchClarificationRequest = {
  text: string;
  language?: string;
  conversationId?: string | null;
  endpoint?: string | null;
  model?: string | null;
  dataClassification?: string | null;
  deepResearch?: {
    researchKind?: 'unclassified_web';
    searchProvider?: 'nova_searxng' | 'azure_deep_research' | 'azure_web_search';
    mode?: 'lite' | 'default' | 'full';
    reportDepth?: 'brief' | 'standard' | 'deep';
    sourceProfile?: 'broad' | 'canada_first';
    allowedDomains?: string[];
    blockedDomains?: string[];
    includeWeb?: boolean;
  };
};

export type TDeepResearchClarificationResponse = {
  originalQuery: string;
  shouldClarify: boolean;
  questions: TDeepResearchClarificationQuestion[];
  refinedPrompt?: string;
  source?: 'llm';
};

export type TEphemeralAgent = {
  mcp?: string[];
  web_search?: boolean | TWebSearchMode;
  file_search?: boolean;
  execute_code?: boolean;
  artifacts?: string;
  skills?: boolean;
  dataClassification?: 'unclassified' | 'protected_b';
};

export type TPayload = Partial<TMessage> &
  Partial<TEndpointOption> & {
    isContinued: boolean;
    isRegenerate?: boolean;
    conversationId: string | null;
    messages?: TMessages;
    isTemporary: boolean;
    ephemeralAgent?: TEphemeralAgent | null;
    editedContent?: TEditedContent | null;
    /** Added conversation for multi-convo feature */
    addedConvo?: TConversation;
    /**
     * Skills the user selected via the `$` popover for this turn. Names, not IDs
     * — the backend resolves them against the user's ACL-accessible skill set,
     * loads each SKILL.md body, and prepends one meta user message per skill
     * before the LLM turn runs.
     */
    manualSkills?: string[];
  };

export type TEditedContent =
  | {
      index: number;
      type: ContentTypes.THINK;
      [ContentTypes.THINK]: string;
    }
  | {
      index: number;
      type: ContentTypes.TEXT;
      [ContentTypes.TEXT]: string;
    };

export type TSubmission = {
  userMessage: TMessage;
  isEdited?: boolean;
  isContinued?: boolean;
  isTemporary: boolean;
  messages: TMessage[];
  isRegenerate?: boolean;
  initialResponse?: TMessage;
  conversation: Partial<TConversation>;
  endpointOption: TEndpointOption;
  clientTimestamp?: string;
  ephemeralAgent?: TEphemeralAgent | null;
  editedContent?: TEditedContent | null;
  /** Added conversation for multi-convo feature */
  addedConvo?: TConversation;
  /** Skills the user invoked via the `$` popover for this submission. */
  manualSkills?: string[];
};

export type EventSubmission = Omit<TSubmission, 'initialResponse'> & { initialResponse: TMessage };

export type TPluginAction = {
  pluginKey: string;
  action: 'install' | 'uninstall';
  auth?: Partial<Record<string, string>> | null;
  isEntityTool?: boolean;
};

export type GroupedConversations = [key: string, TConversation[]][];

export type TUpdateUserPlugins = {
  isEntityTool?: boolean;
  pluginKey: string;
  action: string;
  auth?: Partial<Record<string, string | null>> | null;
};

// TODO `label` needs to be changed to the proper `TranslationKeys`
export type TCategory = {
  id?: string;
  value: string;
  label: string;
  description?: string;
  iconKey?: string | null;
  colorLight?: string;
  colorDark?: string;
  order?: number;
  isActive?: boolean;
  custom?: boolean;
};

export type TMarketplaceCategory = TCategory & {
  count: number;
};

export type TAdminAgentOwner = {
  id: string;
  name?: string;
  email?: string;
  username?: string;
};

export type TAdminAgentQueryParams = {
  search?: string;
  status?: import('./types/assistants').AgentGovernanceStatus;
  visibility?: import('./types/assistants').AgentVisibility;
  category?: string;
  official?: boolean;
  ownerId?: string;
  provider?: string;
  model?: string;
  sortBy?: 'updatedAt' | 'createdAt' | 'name' | 'owner' | 'status';
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
};

export type TAdminAgentSummary = Pick<
  import('./types/assistants').Agent,
  | '_id'
  | 'id'
  | 'name'
  | 'name_en'
  | 'name_fr'
  | 'description'
  | 'description_en'
  | 'description_fr'
  | 'category'
  | 'provider'
  | 'model'
  | 'governance'
  | 'governanceEvents'
  | 'visibility'
  | 'deletion'
> & {
  owner?: TAdminAgentOwner | null;
  createdAt?: string;
  updatedAt?: string;
};

export type TAdminAgentListItem = TAdminAgentSummary;

export type TAdminAgentListResponse = {
  agents: TAdminAgentSummary[];
  total: number;
  statusCounts?: Record<import('./types/assistants').AgentGovernanceStatus, number>;
};

export type TAdminAgentVersionDetail = Pick<
  import('./types/assistants').Agent,
  | 'name'
  | 'name_en'
  | 'name_fr'
  | 'description'
  | 'description_en'
  | 'description_fr'
  | 'instructions'
  | 'provider'
  | 'model'
  | 'model_parameters'
  | 'tools'
  | 'tool_options'
  | 'conversation_starters'
  | 'edges'
  | 'support_contact'
  | 'visibility'
  | 'category'
> & {
  versionNumber: number;
  createdAt?: string;
  updatedAt?: string;
};

export type TAdminAgentSensitiveDetails = Pick<
  import('./types/assistants').Agent,
  | '_id'
  | 'id'
  | 'name'
  | 'name_en'
  | 'name_fr'
  | 'description'
  | 'description_en'
  | 'description_fr'
  | 'instructions'
  | 'provider'
  | 'model'
  | 'model_parameters'
  | 'tools'
  | 'tool_options'
  | 'conversation_starters'
  | 'edges'
  | 'support_contact'
  | 'visibility'
  | 'category'
> & {
  updatedAt?: string;
  versions: TAdminAgentVersionDetail[];
};

export type TAdminAgentUpdateRequest = {
  name_en?: string;
  name_fr?: string;
  description_en?: string;
  description_fr?: string;
  instructions?: string;
  category?: string;
  provider?: string;
  model?: string;
};

export type TAdminAgentGovernanceUpdateRequest = {
  status?: import('./types/assistants').AgentGovernanceStatus;
  isOfficial?: boolean;
  disabledReason?: string | null;
  visibility?: import('./types/assistants').AgentVisibility;
  clearPendingPublicShareRequest?: boolean;
};

export type TAdminAgentModelUsage = {
  provider: string;
  model: string;
  count: number;
};

export type TAdminAgentModelUsageResponse = {
  models: TAdminAgentModelUsage[];
};

export type TAdminAgentBulkModelMigrationRequest = {
  destinationProvider: string;
  destinationModel: string;
  /** When set with sourceModel, migrates every agent on that provider/model (select-all matching). */
  sourceProvider?: string;
  sourceModel?: string;
  /** When set, only these agents are migrated. Required when source provider/model are omitted. */
  agentIds?: string[];
};

export type TAdminAgentBulkModelMigrationResult = {
  matched: number;
  succeeded: number;
  failed: number;
  errors: Array<{ agentId: string; error: string }>;
  ownersNotified: number;
  notificationErrors: string[];
};

export type TAdminAgentTransferOwnershipRequest = {
  ownerId: string;
};

export type TAdminAgentCategoryUpdateRequest = {
  label?: string;
  description?: string;
  iconKey?: string | null;
  colorLight?: string;
  colorDark?: string;
  order?: number;
  isActive?: boolean;
};

export type TAdminAgentCategoryCreateRequest = {
  label: string;
  description?: string;
  iconKey?: string | null;
  colorLight?: string;
  colorDark?: string;
  order?: number;
};

export type TError = {
  message: string;
  code?: number | string;
  response?: {
    data?: {
      message?: string;
    };
    status?: number;
  };
};

export type TBackupCode = {
  codeHash: string;
  used: boolean;
  usedAt: Date | null;
};

export type TNewChatDefault =
  | {
      type: 'agent';
      agentId: string;
    }
  | {
      type: 'spec';
      specName: string;
    }
  | {
      type: 'assistant';
      endpoint: string;
      assistantId: string;
    }
  | {
      type: 'model';
      endpoint: string;
      model: string;
    };

export type TUser = {
  id: string;
  username: string;
  email: string;
  name: string;
  avatar: string;
  role: string;
  provider: string;
  tenantId?: string;
  plugins?: string[];
  twoFactorEnabled?: boolean;
  backupCodes?: TBackupCode[];
  personalization?: {
    memories?: boolean;
  };
  newChatDefault?: TNewChatDefault | null;
  /** User subscription tier: 'Plus', 'Pro', 'Trial', 'Preview', or custom value */
  accountType?: string;
  preferredLanguage?: 'en' | 'fr';
  createdAt: string;
  updatedAt: string;
};

export type TGetConversationsResponse = {
  conversations: TConversation[];
  pageNumber: string;
  pageSize: string | number;
  pages: string | number;
};

export type TUpdateMessageRequest = {
  conversationId: string;
  messageId: string;
  model: string;
  text: string;
};

export type TUpdateMessageContent = {
  conversationId: string;
  messageId: string;
  index: number;
  text: string;
};

export type TUpdateUserKeyRequest = {
  name: string;
  value: string;
  expiresAt: string;
};

export type TUpdateUserPreferencesRequest = {
  newChatDefault?: TNewChatDefault | null;
  preferredLanguage?: 'en' | 'fr';
};

export type TUpdateUserPreferencesResponse = {
  updated: boolean;
  newChatDefault?: TNewChatDefault | null;
  preferredLanguage?: 'en' | 'fr';
};

export type TAgentApiKeyCreateRequest = {
  name: string;
  expiresAt?: string | null;
};

export type TAgentApiKeyCreateResponse = {
  id: string;
  name: string;
  key: string;
  keyPrefix: string;
  createdAt: string;
  expiresAt?: string;
};

export type TAgentApiKeyListItem = {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt?: string;
  expiresAt?: string;
  createdAt: string;
};

export type TAgentApiKeyListResponse = {
  keys: TAgentApiKeyListItem[];
};

export type TUpdateConversationRequest = {
  conversationId: string;
  title: string;
};

export type TUpdateConversationResponse = TConversation;

export type TDeleteConversationRequest = {
  conversationId?: string;
  thread_id?: string;
  endpoint?: string;
  source?: string;
};

export type TDeleteConversationResponse = {
  acknowledged: boolean;
  deletedCount: number;
  messages: {
    acknowledged: boolean;
    deletedCount: number;
  };
};

export type TArchiveConversationRequest = {
  conversationId: string;
  isArchived: boolean;
};

export type TArchiveConversationResponse = TConversation;

export type TSharedMessagesResponse = Omit<TSharedLink, 'messages'> & {
  messages: TMessage[];
};

export type TCreateShareLinkRequest = Pick<TConversation, 'conversationId'>;

export type TUpdateShareLinkRequest = Pick<TSharedLink, 'shareId'> & {
  targetMessageId?: string;
};

export type TSharedLinkResponse = Pick<TSharedLink, 'shareId'> &
  Pick<TConversation, 'conversationId'>;

export type TSharedLinkGetResponse = TSharedLinkResponse & {
  success: boolean;
};

// type for getting conversation tags
export type TConversationTagsResponse = TConversationTag[];
// type for creating conversation tag
export type TConversationTagRequest = Partial<
  Omit<TConversationTag, 'createdAt' | 'updatedAt' | 'count' | 'user'>
> & {
  conversationId?: string;
  addToConversation?: boolean;
};

export type TConversationTagResponse = TConversationTag;

export type TTagConversationRequest = {
  tags: string[];
  tag: string;
};

export type TTagConversationResponse = string[];

export type TDuplicateConvoRequest = {
  conversationId?: string;
};

export type TDuplicateConvoResponse = {
  conversation: TConversation;
  messages: TMessage[];
};

export type TForkConvoRequest = {
  messageId: string;
  conversationId: string;
  option?: string;
  splitAtTarget?: boolean;
  latestMessageId?: string;
};

export type TForkConvoResponse = {
  conversation: TConversation;
  messages: TMessage[];
};

export type TSearchResults = {
  conversations: TConversation[];
  messages: TMessage[];
  pageNumber: string;
  pageSize: string | number;
  pages: string | number;
  filter: object;
};

export type TConfig = {
  order: number;
  type?: EModelEndpoint;
  azure?: boolean;
  availableTools?: [];
  availableRegions?: string[];
  plugins?: Record<string, string>;
  name?: string;
  iconURL?: string;
  version?: string;
  modelDisplayLabel?: string;
  userProvide?: boolean | null;
  userProvideURL?: boolean | null;
  userProvideAccessKeyId?: boolean;
  userProvideSecretAccessKey?: boolean;
  userProvideSessionToken?: boolean;
  userProvideBearerToken?: boolean;
  disableBuilder?: boolean;
  retrievalModels?: string[];
  capabilities?: string[];
  customParams?: {
    defaultParamsEndpoint?: string;
    paramDefinitions?: Partial<SettingDefinition>[];
  };
  reasoningProfiles?: import('./reasoning').TReasoningProfiles;
};

export type TEndpointsConfig =
  | Record<EModelEndpoint | string, TConfig | null | undefined>
  | undefined;

export type TModelsConfig = Record<string, string[]>;

export type TUpdateTokenCountResponse = {
  count: number;
};

export type TMessageTreeNode = object;

export type TSearchMessage = object;

export type TSearchMessageTreeNode = object;

export type TRegisterUserResponse = {
  message: string;
};

export type TRegisterUser = {
  name: string;
  email: string;
  username: string;
  password: string;
  confirm_password?: string;
  token?: string;
};

export type TLoginUser = {
  email: string;
  password: string;
  token?: string;
  backupCode?: string;
};

export type TLoginResponse = {
  token?: string;
  user?: TUser;
  twoFAPending?: boolean;
  tempToken?: string;
};

/** Shared payload for any operation that requires OTP or backup-code verification. */
export type TOTPVerificationPayload = {
  token?: string;
  backupCode?: string;
};

export type TEnable2FARequest = TOTPVerificationPayload;

export type TEnable2FAResponse = {
  otpauthUrl: string;
  backupCodes: string[];
  message?: string;
};

export type TVerify2FARequest = TOTPVerificationPayload;

export type TVerify2FAResponse = {
  message: string;
};

/** For verifying 2FA during login with a temporary token. */
export type TVerify2FATempRequest = TOTPVerificationPayload & {
  tempToken: string;
};

export type TVerify2FATempResponse = {
  token?: string;
  user?: TUser;
  message?: string;
};

export type TDisable2FARequest = TOTPVerificationPayload;

export type TDisable2FAResponse = {
  message: string;
};

export type TRegenerateBackupCodesRequest = TOTPVerificationPayload;

export type TRegenerateBackupCodesResponse = {
  message?: string;
  backupCodes: string[];
  backupCodesHash: TBackupCode[];
};

export type TDeleteUserRequest = TOTPVerificationPayload;

export type TRequestPasswordReset = {
  email: string;
};

export type TResetPassword = {
  userId: string;
  token: string;
  password: string;
  confirm_password?: string;
};

export type VerifyEmailResponse = { message: string };

export type TVerifyEmail = {
  email: string;
  token: string;
};

export type TResendVerificationEmail = Omit<TVerifyEmail, 'token'>;

export type TRefreshTokenResponse = {
  token: string;
  refreshToken?: string;
  user: TUser;
  expiresAt?: number;
};

export type TCheckUserKeyResponse = {
  expiresAt: string;
};

export type TRequestPasswordResetResponse = {
  link?: string;
  message?: string;
};

/**
 * Represents the response from the import endpoint.
 */
export type TImportResponse = {
  /**
   * The message associated with the response.
   */
  message: string;
};

/** Prompts */

export type TPrompt = {
  groupId: string;
  author: string;
  prompt: string;
  type: 'text' | 'chat';
  createdAt: string;
  updatedAt: string;
  _id?: string;
};

export type TPromptGroup = {
  name: string;
  numberOfGenerations?: number;
  command?: string;
  oneliner?: string;
  category?: string;
  projectIds?: string[];
  productionId?: string | null;
  productionPrompt?: Pick<TPrompt, 'prompt'> | null;
  author: string;
  authorName: string;
  isPublic?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
  _id?: string;
};

export type TCreatePrompt = {
  prompt: Pick<TPrompt, 'prompt' | 'type'> & { groupId?: string };
  group?: { name: string; category?: string; oneliner?: string; command?: string };
};

export type TCreatePromptRecord = TCreatePrompt & Pick<TPromptGroup, 'author' | 'authorName'>;

export type TPromptsWithFilterRequest = {
  groupId: string;
  tags?: string[];
  projectId?: string;
  version?: number;
};

export type TPromptGroupsWithFilterRequest = {
  category: string;
  pageNumber?: string; // Made optional for cursor-based pagination
  pageSize?: string | number;
  limit?: string | number; // For cursor-based pagination
  cursor?: string; // For cursor-based pagination
  before?: string | null;
  after?: string | null;
  order?: 'asc' | 'desc';
  name?: string;
  author?: string;
};

export type PromptGroupListResponse = {
  promptGroups: TPromptGroup[];
  pageNumber: string;
  pageSize: string | number;
  pages: string | number;
  has_more: boolean; // Added for cursor-based pagination
  after: string | null; // Added for cursor-based pagination
};

export type PromptGroupListData = InfiniteData<PromptGroupListResponse>;

export type TCreatePromptResponse = {
  prompt: TPrompt;
  group?: TPromptGroup;
};

export type TUpdatePromptGroupPayload = Partial<TPromptGroup> & {
  removeProjectIds?: string[];
};

export type TUpdatePromptGroupVariables = {
  id: string;
  payload: TUpdatePromptGroupPayload;
};

export type TUpdatePromptGroupResponse = TPromptGroup;

export type TDeletePromptResponse = {
  prompt: string;
  promptGroup?: { message: string; id: string };
};

export type TDeletePromptVariables = {
  _id: string;
  groupId: string;
};

export type TMakePromptProductionResponse = {
  message: string;
};

export type TMakePromptProductionRequest = {
  id: string;
  groupId: string;
  productionPrompt: Pick<TPrompt, 'prompt'>;
};

export type TUpdatePromptLabelsRequest = {
  id: string;
  payload: {
    labels: string[];
  };
};

export type TUpdatePromptLabelsResponse = {
  message: string;
};

export type TDeletePromptGroupResponse = TUpdatePromptLabelsResponse;

export type TDeletePromptGroupRequest = {
  id: string;
};

export type TGetCategoriesResponse = TCategory[];

export type TGetRandomPromptsResponse = {
  prompts: TPromptGroup[];
};

export type TGetRandomPromptsRequest = {
  limit: number;
  skip: number;
};

export type TCustomConfigSpeechResponse = { [key: string]: string };

export type TUserTermsResponse = {
  termsAccepted: boolean;
};

export type TAcceptTermsResponse = {
  success: boolean;
};

export type TBannerResponse = TBanner | null;

export type TNotificationsResponse = {
  notifications: TNotification[];
  nextCursor: string | null;
};

export type TNotificationUnreadCountResponse = {
  count: number;
};

export type TMarkNotificationReadResponse = {
  notificationId: string;
  readAt: string;
};

export type TUpdateFeedbackRequest = {
  feedback?: TMinimalFeedback;
};

export type TUpdateFeedbackResponse = {
  messageId: string;
  conversationId: string;
  feedback?: TMinimalFeedback;
};

export type TBalanceResponse = {
  usage: number;
  quota: number;
  remaining: number;
  usagePercentage: number;
  lastRefill?: string | Date | null;
};

export type LearningAudience = 'beginner' | 'intermediate' | 'pro';

export type TLearningEventRequest = {
  eventName: string;
  moduleId?: string;
  audience?: LearningAudience;
  source?: string;
  locale?: string;
  metadata?: Record<string, unknown>;
};

export type TLearningEventResponse = {
  success: boolean;
  eventId: string;
};

export type TAdminUsageResetHistoryEntry = {
  _id: string;
  month: string;
  previousUsage: number;
  monthGrossBeforeReset: number;
  resetBy?: string;
  resetByEmail?: string;
  resetByName?: string;
  createdAt: string;
};

export type TAdminUserModelUsage = {
  model: string;
  usage: number;
};

export type TAdminUser = {
  _id: string;
  email: string;
  name?: string;
  username?: string;
  role: string;
  provider?: string;
  idOnTheSource?: string;
  createdAt: string;
  emailVerified?: boolean;
  accountType?: string;
  twoFactorEnabled?: boolean;
  preferredLanguage?: 'en' | 'fr';
  lastSeen?: string | null;
  lastResetDate?: string | null;
  monthlyUsage?: number;
  monthlyQuota?: number;
  resetCount?: number;
  monthGrossUsage?: number;
  usageByModel?: TAdminUserModelUsage[];
  resetHistory?: TAdminUsageResetHistoryEntry[];
};

export type TAdminUsersResponse = {
  users: TAdminUser[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
  accountTypeCounts: Record<string, number>;
};

// Bulk operation types
export type TAdminBulkRequest = {
  userIds: string[];
};

export type TAdminBulkBanRequest = {
  userIds: string[];
  duration?: number; // minutes
};

export type TAdminBulkResult = {
  message: string;
  results: {
    success: number;
    failed: number;
    errors: Array<{ userId: string; error: string }>;
  };
};

export type TAdminResetUsageResponse = {
  message: string;
  usage: number;
  quota: number;
  resetCount?: number;
  monthGrossUsage?: number;
  previousUsage?: number;
};

export type TAdminResetAllUsageResponse = {
  message: string;
  usersAffected: number;
};

export type TAdminSetCustomQuotaRequest = {
  userId: string;
  quota: number;
};

export type TAdminSetCustomQuotaResponse = {
  message: string;
  usage: number;
  quota: number;
};

export type TAdminSetAccountTypeRequest = {
  userId: string;
  accountType: 'Plus' | 'Pro';
};

export type TAdminSetAccountTypeResponse = {
  message: string;
  userId: string;
  accountType: 'Plus' | 'Pro';
  quota: number;
  userEmail?: string;
};

export type TAdminRevokeSessionsResponse = {
  message: string;
  sessionsDeleted: number;
};

export type TAdminResetTwoFactorResponse = {
  message: string;
};

export type TAdminBanUserResponse = {
  message: string;
  userId: string;
  duration?: number;
  expiresAt?: number;
};

export type TAdminUnbanUserResponse = {
  message: string;
  userId: string;
};

export type TAdminEntraSearchResponse = {
  query: string;
  limit: number;
  type: 'all' | 'users' | 'groups';
  results: TPrincipalSearchResult[];
  count: number;
  sources: {
    entra: number;
  };
};

export type TAdminEntraGroupImportResult = {
  id: string;
  name: string;
  idOnTheSource: string;
  memberCount: number;
};

export type TAdminEntraGroupImportError = {
  idOnTheSource?: string;
  name?: string;
  error: string;
};

export type TAdminEntraImportGroupsRequest = {
  groups: TPrincipalSearchResult[];
};

export type TAdminEntraImportGroupsResponse = {
  imported: TAdminEntraGroupImportResult[];
  failed: TAdminEntraGroupImportError[];
};

export type TAdminEntraGroupSyncResponse = {
  groupId: string;
  memberCount: number;
};

export type TAdminImportedGroup = {
  _id: string;
  name: string;
  description?: string;
  email?: string;
  idOnTheSource: string;
  memberCount: number;
  lastSynced: string;
  createdAt: string;
};

export type TAdminGroupsResponse = {
  groups: TAdminImportedGroup[];
};

export type TAdminGroupMember = {
  _id: string;
  name: string;
  email: string;
  avatar?: string;
  username?: string;
};

export type TAdminGroupMembersResponse = {
  group: {
    _id: string;
    name: string;
    description?: string;
    email?: string;
    idOnTheSource: string;
    lastSynced: string;
  };
  members: TAdminGroupMember[];
  totalMembers: number;
  resolvedMembers: number;
};

export type TKnowledgeBaseDataClassification = 'unclassified' | 'protected_b';

export type TAdminKnowledgeBase = {
  id: string;
  kbId: string;
  displayNameEn: string;
  displayNameFr: string;
  isVisible: boolean;
  dataClassification: TKnowledgeBaseDataClassification[];
  queryParamsJson: string;
  updatedAt?: string;
};

export type TAdminKnowledgeBasesResponse = {
  knowledgeBases: TAdminKnowledgeBase[];
};

export type TAdminCreateKnowledgeBaseRequest = {
  kbId: string;
  displayNameEn?: string;
  displayNameFr?: string;
  isVisible?: boolean;
  dataClassification?: TKnowledgeBaseDataClassification[];
  queryParamsJson?: string;
};

export type TAdminUpdateKnowledgeBaseRequest = {
  id: string;
  displayNameEn?: string;
  displayNameFr?: string;
  isVisible?: boolean;
  dataClassification?: TKnowledgeBaseDataClassification[];
  queryParamsJson?: string;
};

export type TAdminDeleteKnowledgeBaseResponse = {
  id: string;
  kbId: string;
  removed: boolean;
};

// Backwards-compatible aliases for previous display-name naming.
export type TAdminKnowledgeBaseDisplayName = TAdminKnowledgeBase;
export type TAdminKnowledgeBaseDisplayNamesResponse = TAdminKnowledgeBasesResponse;
export type TAdminUpsertKnowledgeBaseDisplayNameRequest = TAdminUpdateKnowledgeBaseRequest;
export type TAdminUpsertKnowledgeBaseDisplayNameResponse = TAdminKnowledgeBase;

export type TAdminNotificationsResponse = {
  notifications: TNotification[];
  nextCursor: string | null;
};

export type TAdminCreateNotificationRequest = {
  autoShow?: boolean;
  media?: NotificationMedia[];
  type?: TNotification['type'];
  version?: string | null;
  titleEn?: string;
  titleFr?: string;
  bodyEn?: string;
  bodyFr?: string;
  expiresAt?: string | null;
};

export type TAdminUpdateNotificationRequest = {
  autoShow?: boolean;
  media?: NotificationMedia[];
  id: string;
  type?: TNotification['type'];
  version?: string | null;
  titleEn?: string;
  titleFr?: string;
  bodyEn?: string;
  bodyFr?: string;
  expiresAt?: string | null;
};

export type TAdminNotificationMutationResponse = TNotification;

export type TAdminNotificationStatusResponse = {
  notification: TNotification;
};

/* Model Metadata */
export type TModelMetadataResponse = {
  modelMetadata: import('./model-metadata').TModelMetadata[];
};

export type TAdminCreateModelMetadataRequest = {
  modelKey: string;
  qualityTier?: string | null;
  costTier?: string | null;
  capabilities?: string[];
  descriptionEn?: string;
  descriptionFr?: string;
  ragLlmCode?: string;
};

export type TAdminUpdateModelMetadataRequest = {
  modelKey: string;
  qualityTier?: string | null;
  costTier?: string | null;
  capabilities?: string[];
  descriptionEn?: string;
  descriptionFr?: string;
  ragLlmCode?: string;
};

export type TAdminDeleteModelMetadataResponse = {
  modelKey: string;
  removed: boolean;
};

export type TAdminModelBillingEntry = {
  modelKey: string;
  creditMultiplier: number;
};

export type TAdminModelBillingResponse = {
  ptuBillingEntries: TAdminModelBillingEntry[];
  ptuCreditMultiplier: number;
  ptuModelKey?: string | null;
  scopedEndpoints?: string[];
};

export type TAdminUpdateModelBillingRequest = {
  ptuBillingEntries: TAdminModelBillingEntry[];
};

export type TAdminOverviewResponse = {
  month: string;
  totalUsers: number;
  activeUsers: number;
  monthlyUsage: number;
  totalQuota: number;
  quotaBreaches: number;
  retention: {
    standardConversationRetentionDays: number;
    lastStatus: string;
    lastStartedAt: string | null;
    lastSucceededAt: string | null;
    lastFailedAt: string | null;
    lastSummary: Record<string, unknown> | null;
    lastError: string | null;
    isOverdue: boolean;
  };
};

export type TAdminRetentionPolicyResponse = {
  standardConversationRetentionDays: number;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type TAdminUpdateRetentionPolicyRequest = {
  standardConversationRetentionDays: number;
};

export type TAdminUsageUser = {
  userId: string;
  name?: string;
  email: string;
  accountType?: string;
  usage: number;
  quota: number;
};

export type TAdminUsageTier = {
  accountType: string;
  users: number;
  usage: number;
  quota: number;
};

export type TAdminUsageSummaryResponse = {
  month: string;
  totals: {
    totalUsage: number;
    totalQuota: number;
    quotaBreaches: number;
  };
  tiers: TAdminUsageTier[];
  topUsers: TAdminUsageUser[];
  overQuota: TAdminUsageUser[];
};

export type TAdminLearningCount = {
  key: string;
  count: number;
};

export type TAdminLearningDailyCount = {
  date: string;
  count: number;
};

export type TAdminLearningSummaryResponse = {
  windowDays: number;
  since: string;
  totals: {
    events: number;
    uniqueUsers: number;
  };
  byEvent: TAdminLearningCount[];
  byModule: TAdminLearningCount[];
  byAudience: TAdminLearningCount[];
  daily: TAdminLearningDailyCount[];
};

export type TAdminModelUsage = {
  model: string;
  tokens: number;
  interactions: number;
  activeUsers: number;
  tokenCount: number;
  transactionCount: number;
  percentage: number;
};

export type TAdminEndpointUsage = {
  endpoint: string;
  tokenCount: number;
  transactionCount: number;
};

export type TAdminDailyUsage = {
  date: string;
  tokens: number;
  transactions: number;
  conversations: number;
};

export type TAdminTopAgent = {
  agentId: string;
  name: string;
  interactions: number;
  tokens: number;
  activeUsers: number;
  usageCount: number;
  tokenCount: number;
};

export type TAdminTopUser = {
  userId: string;
  email: string;
  name: string;
  usage: number;
  quota: number;
};

export type TAdminAnalyticsResponse = {
  dateRange: {
    startDate: string;
    endDate: string;
    comparisonStartDate: string;
    comparisonEndDate: string;
    timezone: string;
    dayCount: number;
  };
  freshness: {
    generatedAt: string;
    latestTransactionAt: string | null;
    latestServiceEventAt: string | null;
  };
  summary: {
    totalRegisteredUsers: number;
    activeUsersToday: number;
    activeUsersSelected: number;
    activeUsersPrevious: number;
    totalConversations: number;
    totalInteractions: number;
    totalTokens: number;
    ptuTokens: number;
    billableTokens: number;
  };
  adoption: {
    activeRatePercent: number;
    activeUsersChangePercent: number;
    conversationsChangePercent: number;
    interactionsChangePercent: number;
    conversationsPerActiveUser: number;
    interactionsPerActiveUser: number;
    newUsers: number;
    returningUsers: number;
  };
  dailyActivity: Array<{
    date: string;
    activeUsers: number;
    interactions: number;
    conversations: number;
    tokens: number;
    ptuTokens: number;
    billableTokens: number;
  }>;
  heatmap: Array<{
    dayIndex: number;
    hour: number;
    activeUsers: number;
    interactions: number;
    tokens: number;
    ptuTokens: number;
    billableTokens: number;
  }>;
  modelUsage: TAdminModelUsage[];
  endpointUsage: TAdminEndpointUsage[];
  workloadUsage: Array<{
    workload: string;
    tokens: number;
    interactions: number;
    activeUsers: number;
    percentage: number;
  }>;
  billingUsage: {
    ptuTokens: number;
    billableTokens: number;
    unknownTokens: number;
    ptuPercentage: number;
    billablePercentage: number;
  };
  topAgents: TAdminTopAgent[];
  serviceUsage: Array<{
    service: string;
    requests: number;
    activeUsers: number;
    successRate: number;
    averageDurationMs: number;
    measuredCoveragePercent: number;
  }>;
  anomalies: Array<{
    date: string;
    metric: 'interactions';
    value: number;
    baseline: number;
    deviationPercent: number;
    severity: 'warning' | 'critical';
  }>;
  limitPressure: FinOpsLimitPressureResponse | null;
  retention: TAdminOverviewResponse['retention'] | null;
  totalUsers: number;
  activeUsersToday: number;
  activeUsersWeek: number;
  totalConversations: number;
  burnRate: number;
  dailyUsage: TAdminDailyUsage[];
};

export type TUserStatsDaily = {
  date: string;
  tokens: number;
  cost: string;
};

export type TUserStatsByModel = {
  model: string;
  tokens: number;
  cost: string;
};

export type TUserStatsByAgent = {
  agent_id: string;
  name: string;
  tokens: number;
  cost: string;
};

export type TUserStatsResponse = {
  user: {
    _id: string;
    email: string;
    name?: string;
    role: string;
    createdAt: string;
    accountType?: string;
    lastSeen: string | null;
  };
  usage: {
    tokens: number;
    cost: string;
    daily: TUserStatsDaily[];
    byModel: TUserStatsByModel[];
    byAgent: TUserStatsByAgent[];
  };
};

// Admin Security Types
export type TAdminBannedUser = {
  _id: string;
  name?: string;
  email: string;
  username?: string;
  banExpires: string | null;
  bannedAt: string;
};

export type TAdminSecurityOverview = {
  totalUsers: number;
  bannedUsersCount: number;
  bannedUsers: TAdminBannedUser[];
};

export type TAdminClassificationPolicy = {
  enabled: boolean;
  allowedModels: Record<string, string[]>;
  allowedTools: string[];
  allowActions: boolean;
  defaultAgentId?: string | null;
};

export type TAdminClassificationPolicies = {
  protected_b: TAdminClassificationPolicy;
  unclassified: TAdminClassificationPolicy;
};

export type TAdminClassificationPoliciesResponse = {
  policies: TAdminClassificationPolicies;
  /**
   * Shows the "+ Caveats" label on Nova's Protected B toggle and lets Nova accept uploads labelled
   * Cabinet Confidences, Solicitor-Client Privilege, Litigation Privilege or Negotiations
   * Confidence as Protected B. When false, those uploads are blocked.
   */
  cabinetConfidenceCaveatEnabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
  availableModels: Record<string, string[]>;
  availableTools: string[];
};

export type TAdminUpdateClassificationPoliciesRequest = {
  policies: TAdminClassificationPolicies;
  /** Omit to keep the stored value. */
  cabinetConfidenceCaveatEnabled?: boolean;
};

export type TAdminProtectedBResponse = TAdminClassificationPoliciesResponse;
export type TAdminUpdateProtectedBRequest = TAdminUpdateClassificationPoliciesRequest;

export type TAdminWebSearchSettings = {
  enabled: boolean;
  searchProvider: 'azure_web_search' | 'serper' | 'searxng';
  defaultMode: 'lite' | 'default' | 'advanced';
  sourceProfile: 'broad' | 'canada_first';
  allowedDomains: string[];
  blockedDomains: string[];
  providerFallbackEnabled: boolean;
  searxngSnippetOnly: boolean;
  safeSearch: 0 | 1 | 2;
  searchTimeoutMs: number;
  maxResults: number;
};

export type TAdminDeepResearchSettings = {
  enabled: boolean;
  defaultSearchProvider: 'nova_searxng' | 'azure_deep_research' | 'azure_web_search';
  defaultMode: 'lite' | 'default' | 'full';
  defaultReportDepth: 'brief' | 'standard' | 'deep';
  sourceProfile: 'broad' | 'canada_first';
  allowedDomains: string[];
  blockedDomains: string[];
  qualityPreset: 'conservative' | 'balanced' | 'comprehensive';
  maxSearchQueries: number;
  searchResultsPerQuery: number;
  maxCandidateSources: number;
  maxFinalSources: number;
  requestTimeoutMs: number;
};

export type TAdminProtectedBResearchSettings = {
  enabled: boolean;
};

export type TAdminCodeInterpreterSettings = {
  enabled: boolean;
  provider: 'local_code_api';
  localFallbackEnabled: boolean;
  maxRuntimeMs: number;
  maxToolCalls: number;
};

export type TAdminWebServicesStatus = {
  searxngConfigured: boolean;
  searxngApiKeyConfigured: boolean;
  serperConfigured: boolean;
  azureWebSearchConfigured: boolean;
  azureDeepResearchEndpointConfigured: boolean;
  azureDeepResearchDeploymentConfigured: boolean;
  azureDeepResearchDeploymentName: string;
  azureDeepResearchConfigured: boolean;
  codeInterpreterConfigured: boolean;
  currentWebSearchProvider: 'azure_web_search' | 'serper' | 'searxng';
  azureWebSearchAllowed: boolean;
  azureDeepResearchAllowed: boolean;
  currentDeepResearchProvider: 'nova_searxng' | 'azure_deep_research' | 'azure_web_search';
  protectedBResearchAllowed: boolean;
  currentCodeInterpreterProvider: 'local_code_api';
  warnings: string[];
};

export type TAdminWebServicesResponse = {
  webSearch: TAdminWebSearchSettings;
  deepResearch: TAdminDeepResearchSettings;
  protectedBResearch: TAdminProtectedBResearchSettings;
  codeInterpreter: TAdminCodeInterpreterSettings;
  status: TAdminWebServicesStatus;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
};

export type TAdminUpdateWebServicesRequest = {
  webSearch: TAdminWebSearchSettings;
  deepResearch: TAdminDeepResearchSettings;
  protectedBResearch?: TAdminProtectedBResearchSettings;
  codeInterpreter?: TAdminCodeInterpreterSettings;
};

// Admin FinOps Types
export type TAdminFinOpsModelBreakdown = {
  model: string;
  spendCAD: number;
  tokens: number;
  percentage: number;
  transactionCount: number;
  userCount: number;
};

export type TAdminFinOpsAccountTypeBreakdown = {
  type: string;
  userCount: number;
  spendCAD: number;
  tokens: number;
  percentage: number;
  transactionCount: number;
};

export type TAdminFinOpsAgentBreakdown = {
  agentId: string | null;
  agentName: string;
  spendCAD: number;
  percentage: number;
};

export type TAdminFinOpsTopSpender = {
  userId: string;
  name?: string;
  email?: string;
  accountType: string;
  tokens: number;
  spendCAD: number;
  percentage: number;
};

export type TAdminFinOpsDailyTrend = {
  date: string;
  spendCAD: number;
  tokens: number;
};

export type TAdminFinOpsDailyUsageTrend = {
  date: string;
  billableTokens: number;
  ptuTokens: number;
};

export type TAdminFinOpsUsageType = 'billable' | 'ptu';

export type TAdminFinOpsDimensionBreakdown = {
  spendCAD: number;
  tokens: number;
  percentage: number;
  transactionCount: number;
  userCount: number;
};

export type TAdminFinOpsWorkloadBreakdown = TAdminFinOpsDimensionBreakdown & {
  workload: string;
};

export type TAdminFinOpsUsageTypeBreakdown = TAdminFinOpsDimensionBreakdown & {
  usageType: TAdminFinOpsUsageType;
};

export type TAdminFinOpsCostDriver = {
  dimension: 'model' | 'workload' | 'accountType';
  label: string;
  currentSpendCAD: number;
  comparisonSpendCAD: number;
  changeCAD: number;
  changePercentage: number;
  shareOfIdentifiedChange: number;
};

export type TAdminFinOpsCostFlow = {
  accountType: string;
  workload: string;
  model: string;
  usageType: TAdminFinOpsUsageType;
  spendCAD: number;
  tokens: number;
};

export type TAdminFinOpsDetail = {
  userId: string;
  name?: string;
  email?: string;
  accountType: string;
  workload: string;
  model: string;
  usageType: TAdminFinOpsUsageType;
  tokens: number;
  spendCAD: number;
  transactions: number;
};

export type TAdminFinOpsServiceUsage = {
  shadowOnly: true;
  pricingStatus: 'pending_pricing';
  events: number;
  measuredEvents: number;
  successfulEvents: number;
  activeUsers: number;
  totalDurationMs: number;
  averageDurationMs: number;
  byOperation: Array<{
    service: string;
    operation: string;
    events: number;
    successfulEvents: number;
    totalDurationMs: number;
    averageDurationMs: number;
  }>;
  coverage: Array<{
    coverage: 'measured' | 'estimated' | 'unavailable';
    events: number;
    percentage: number;
  }>;
  usageTotals: Array<{
    metric: string;
    unit: string;
    value: number;
  }>;
  services: Array<{
    service: 'rag' | 'code_interpreter';
    coverage: 'measured' | 'awaiting_data' | 'adapter_unavailable';
    events: number;
  }>;
};

export type TAdminFinOpsParams = {
  startDate?: string;
  endDate?: string;
  compareStartDate?: string;
  compareEndDate?: string;
  forecastMode?: 'monthToDate' | 'selectedPeriod';
  accountType?: string;
  workload?: string;
  model?: string;
  usageType?: TAdminFinOpsUsageType | 'all';
};

export type TAdminFinOpsOverview = {
  // Summary
  totalSpendCAD: number;
  totalTokens: number;
  budgetCAD: number | null;
  budgetUtilization: number | null;

  // Time-based metrics
  todaySpendCAD: number;
  weekSpendCAD: number;
  burnRateCAD: number;
  projectedMonthEndCAD: number;
  daysRemaining: number;
  daysElapsed: number;

  // Per-user metrics
  activeUsers: number;
  avgSpendPerUserCAD: number;

  // Top model
  topModel: {
    model: string;
    spendCAD: number;
  } | null;

  // Breakdowns
  byModel: TAdminFinOpsModelBreakdown[];
  byAccountType: TAdminFinOpsAccountTypeBreakdown[];
  byWorkload: TAdminFinOpsWorkloadBreakdown[];
  byUsageType: TAdminFinOpsUsageTypeBreakdown[];
  byAgent: TAdminFinOpsAgentBreakdown[];
  topSpenders: TAdminFinOpsTopSpender[];
  dailyTrend: TAdminFinOpsDailyTrend[];
  dailyUsageTrend: TAdminFinOpsDailyUsageTrend[];

  comparison: {
    totalSpendCAD: number;
    totalTokens: number;
    changeCAD: number;
    changePercentage: number;
    dailyTrend: TAdminFinOpsDailyTrend[];
    dateRange: {
      start: string;
      end: string;
    };
  };
  costDrivers: TAdminFinOpsCostDriver[];
  costFlow: TAdminFinOpsCostFlow[];
  details: TAdminFinOpsDetail[];
  serviceUsage: TAdminFinOpsServiceUsage;
  availableFilters: {
    accountTypes: string[];
    workloads: string[];
    models: string[];
  };

  // Date range
  dateRange: {
    start: string;
    end: string;
  };
};
