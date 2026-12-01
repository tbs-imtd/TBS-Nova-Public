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
import type {
  TCreateSkillNodeRequest,
  TSkillNode,
  TSkillTreeResponse,
  TUpdateSkillNodeRequest,
} from './types/skills';
import type { GuardrailSkillRetry } from './guardrails';
import type { SettingDefinition } from './generate';
import type { TMinimalFeedback } from './feedback';
import type { ContentTypes } from './types/runs';
import type { Agent } from './types/assistants';
import type { TWebSearchMode } from './config';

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
  | 'interactionMode'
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

export type TChatProject = {
  _id: string;
  name: string;
  description?: string;
  user?: string;
  createdAt?: string;
  updatedAt?: string;
  lastConversationAt?: string | null;
  conversationCount?: number;
};

export type TPayload = Partial<TMessage> &
  Partial<TEndpointOption> & {
    /** Runs the request through Nova's server-governed Agent Builder assistant. */
    builder?: boolean;
    isContinued: boolean;
    isRegenerate?: boolean;
    conversationId: string | null;
    messages?: TMessages;
    isTemporary: boolean;
    timezone?: string;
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
    /** The user explicitly requested web search for this turn. */
    webSearchIntent?: boolean;
    /** One explicit retry of a guardrail-blocked turn without the flagged skill. */
    guardrailRetry?: GuardrailSkillRetry;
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
  /** Runs the request through Nova's server-governed Agent Builder assistant. */
  builder?: boolean;
  userMessage: TMessage;
  isEdited?: boolean;
  isContinued?: boolean;
  isTemporary: boolean;
  messages: TMessage[];
  regenerateMessages?: TMessage[];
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
  /** The user explicitly requested web search for this turn. */
  webSearchIntent?: boolean;
  /** One explicit retry of a guardrail-blocked turn without the flagged skill. */
  guardrailRetry?: GuardrailSkillRetry;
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
  newChatDefault: TNewChatDefault | null;
};

export type TUpdateUserPreferencesResponse = {
  updated: boolean;
  newChatDefault: TNewChatDefault | null;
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
  allowedProviders?: string[];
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
  user: TUser;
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

export type TMarkAllNotificationsReadResponse = {
  markedCount: number;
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
  quota: number | null;
  remaining: number | null;
  usagePercentage: number | null;
  usageResetCount?: number;
  usageResetLimit?: number;
  canResetUsage?: boolean;
  isUnlimited?: boolean;
  source?: 'legacy' | 'published';
  policyVersion?: number | null;
  currency?: 'CAD';
  enforcementMode?: 'legacy_estimated_ceiling' | 'soft_request_boundary';
  envelopeScope?: 'legacy' | 'plus' | 'pro' | 'user_override';
  lastRefill?: string | Date | null;
};

export type TUsageBreakdownEntry = {
  key: string;
  credits: number;
  percentage: number;
};

export type TUsageBreakdown = {
  periodStart: string;
  totalCredits: number;
  byModel: TUsageBreakdownEntry[];
  byReasoningEffort: TUsageBreakdownEntry[];
  byTokenType: TUsageBreakdownEntry[];
};

export type LearningAudience = 'beginner' | 'intermediate' | 'pro';

export type LearningEventName =
  | 'hub_opened'
  | 'module_opened'
  | 'template_copied'
  | 'template_tried'
  | 'resource_opened'
  | 'path_started'
  | 'path_completed'
  | 'module_completed'
  | 'lab_started'
  | 'lab_completed'
  | 'knowledge_check_result'
  | 'progress_resumed'
  | 'progress_reset'
  | 'faq_result_opened'
  | 'contextual_help_navigation';

export type LearningKnowledgeCheckResult = 'correct' | 'incorrect';

export type TLearningEventMetadata = {
  templateId?: string;
  branch?: string;
  resourceId?: string;
  href?: string;
  stepId?: string;
  entryPoint?: string;
  destination?: string;
  interactionMode?: 'chat' | 'work';
  classification?: 'unclassified' | 'protected_b';
  attempt?: number;
  completionPercent?: number;
  resultCount?: number;
  hadResults?: boolean;
};

export type TLearningEventRequest = {
  eventName: LearningEventName;
  pathId?: string;
  moduleId?: string;
  labId?: string;
  knowledgeCheckId?: string;
  helpId?: string;
  result?: LearningKnowledgeCheckResult;
  audience?: LearningAudience;
  source?: string;
  locale?: string;
  metadata?: TLearningEventMetadata;
};

export type TLearningEventResponse = {
  success: boolean;
  eventId: string;
};

export type TLearningCompletion = {
  id: string;
  completedAt: string;
  contentVersion: string | null;
  source: 'server_derived' | 'legacy_import';
};

export type TLearningKnowledgeCheckProgress = {
  correctAnswers: number;
  totalQuestions: number;
  attempts: number;
  firstCorrectAttempt?: number | null;
  completedAt: string;
  contentVersion?: string | null;
  source: 'server_derived' | 'legacy_import';
};

export type TLearningProgressPreferences = {
  role: string | null;
  confidence: LearningAudience | null;
  goalPathId: string | null;
};

export type TLearningLastVisit = {
  kind: 'home' | 'path' | 'module' | 'lab' | 'explore' | 'support' | 'updates';
  id: string | null;
};

export type TLearningProgress = {
  schemaVersion: number;
  generation: number;
  revision: number;
  legacyMigrationCompleted: boolean;
  startedPathIds: string[];
  startedLabIds: string[];
  completedModules: TLearningCompletion[];
  completedLabs: TLearningCompletion[];
  completedPaths: TLearningCompletion[];
  checklistByModule: Record<string, string[]>;
  labStepsByLab: Record<string, string[]>;
  knowledgeChecks: Record<string, TLearningKnowledgeCheckProgress>;
  preferences: TLearningProgressPreferences | null;
  lastVisit: TLearningLastVisit | null;
  lastActivityAt: string | null;
  activityWeeks: string[];
  updatedAt: string | null;
};

export type TLearningBadge = {
  id: string;
  earnedAt: string | null;
};

export type TLearningAchievements = {
  xp: number;
  level: number;
  maxLevel: number;
  levelXp: number;
  nextLevelXp: number | null;
  streak: { weeks: number; activeThisWeek: boolean };
  badges: TLearningBadge[];
};

export type TLearningProgressResponse = {
  progress: TLearningProgress | null;
  achievements: TLearningAchievements;
};

export type TLearningProgressOperation =
  | { type: 'path_started'; pathId: string }
  | { type: 'lab_started'; labId: string }
  | { type: 'checklist_item_set'; moduleId: string; itemId: string; completed: boolean }
  | { type: 'lab_step_set'; labId: string; stepId: string; completed: boolean }
  | {
      type: 'knowledge_check_submitted';
      knowledgeCheckId: string;
      selectedChoiceIds: string[];
      moduleId?: string;
      labId?: string;
    }
  | { type: 'preferences_set'; preferences: TLearningProgressPreferences }
  | { type: 'last_visit_set'; lastVisit: TLearningLastVisit };

export type TApplyLearningProgressOperationsRequest = {
  generation: number;
  mutationId: string;
  mutationCreatedAt: number;
  telemetryRecorded?: boolean;
  operations: TLearningProgressOperation[];
  locale?: string;
};

export type TResetLearningProgressRequest = {
  generation: number;
  mutationId: string;
  mutationCreatedAt: number;
  telemetryRecorded?: boolean;
  locale?: string;
};

export type TMigrateLearningProgressV1Request = {
  generation: number;
  mutationId: string;
  mutationCreatedAt: number;
  telemetryRecorded?: boolean;
  startedPathIds?: string[];
  startedLabIds?: string[];
  checklistByModule?: Record<string, string[]>;
  labStepsByLab?: Record<string, string[]>;
  preferences?: TLearningProgressPreferences;
  lastVisit?: TLearningLastVisit;
  locale?: string;
};

export type TLearningSummaryQuery = {
  days?: number;
  source?: string;
};

export type TLearningSummaryCount = {
  key: string;
  count: number;
};

export type TLearningSummaryDailyCount = {
  date: string;
  count: number;
};

export type TLearningFunnelSummary = {
  key: string;
  startedEvents: number;
  completedEvents: number;
  uniqueStarters: number;
  uniqueCompleters: number;
  observedCompletionRate: number;
};

export type TLearningOutcomeSummary = {
  paths: {
    started: number;
    completed: number;
  };
  modules: {
    completed: number;
  };
  labs: {
    started: number;
    completed: number;
  };
  knowledgeChecks: {
    attempts: number;
    correct: number;
    incorrect: number;
    accuracyRate: number;
  };
  progress: {
    resumed: number;
    reset: number;
  };
  help: {
    faqResultsOpened: number;
    contextualNavigations: number;
  };
};

export type TLearningSummaryPrivacy = {
  suppressed: boolean;
  minimumCohortSize: number;
  hasSuppressedBreakdowns: boolean;
  suppressedOutcomeFamilies: LearningOutcomeFamily[];
  totalEventsSuppressed: boolean;
};

export type LearningOutcomeFamily =
  | 'paths'
  | 'modules'
  | 'labs'
  | 'knowledgeChecks'
  | 'progress'
  | 'help';

export type TLearningSummaryResponse = {
  windowDays: number;
  since: string;
  sources: string[];
  privacy: TLearningSummaryPrivacy;
  totals: {
    events: number;
    uniqueUsers: number;
  };
  byEvent: TLearningSummaryCount[];
  byModule: TLearningSummaryCount[];
  byAudience: TLearningSummaryCount[];
  bySource: TLearningSummaryCount[];
  byKnowledgeCheck: TLearningSummaryCount[];
  byHelp: TLearningSummaryCount[];
  daily: TLearningSummaryDailyCount[];
  outcomes: TLearningOutcomeSummary;
  funnels: {
    paths: TLearningFunnelSummary[];
    labs: TLearningFunnelSummary[];
  };
};

export type TModelMetadataResponse = {
  modelMetadata: import('./model-metadata').TModelMetadata[];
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

export type TUserActivityDaily = {
  date: string;
  messages: number;
};

export type TUserActivityByModel = {
  model: string;
  conversations: number;
};

export type TUserActivityByAgent = {
  agent_id: string;
  name: string;
  conversations: number;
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
  activity: {
    monthlyConversations: number;
    last30DaysMessages: number;
    activeDays: number;
    daily: TUserActivityDaily[];
    byModel: TUserActivityByModel[];
    byAgent: TUserActivityByAgent[];
  };
};
