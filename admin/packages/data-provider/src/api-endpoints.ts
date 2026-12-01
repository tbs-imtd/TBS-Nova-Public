import type { StartupConfigContext } from './config';
import type { AssistantsEndpoint } from './schemas';
import type { TAdminFinOpsParams } from './shared-types';
import type { TAdminUsageLimitsParams } from './finops-policy';
import type { TUsageLimitAdjustmentListQuery } from './usage-limit-adjustment';
import type {
  TAdminEmailListQuery,
  TAdminEmailUserSearchQuery,
  TAdminEmailRecipientCountQuery,
} from './admin-email';
import * as q from './types/queries';
import { ResourceType } from './accessPermissions';

let BASE_URL = '';
if (
  typeof process === 'undefined' ||
  (process as typeof process & { browser?: boolean }).browser === true
) {
  // process is only available in node context, or process.browser is true in client-side code
  // This is to ensure that the BASE_URL is set correctly based on the <base>
  // element in the HTML document, if it exists.
  const baseEl = document.querySelector('base');
  BASE_URL = baseEl?.getAttribute('href') || '/';
}

if (BASE_URL && BASE_URL.endsWith('/')) {
  BASE_URL = BASE_URL.slice(0, -1);
}

export const apiBaseUrl = () => BASE_URL;

// Testing this buildQuery function
const buildQuery = (params: Record<string, unknown>): string => {
  const query = Object.entries(params)
    .filter(([, value]) => {
      if (Array.isArray(value)) {
        return value.length > 0;
      }
      return value !== undefined && value !== null && value !== '';
    })
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        return value.map((v) => `${key}=${encodeURIComponent(v)}`).join('&');
      }
      return `${key}=${encodeURIComponent(String(value))}`;
    })
    .join('&');
  return query ? `?${query}` : '';
};

export const health = () => `${BASE_URL}/health`;
export const user = () => `${BASE_URL}/api/user`;
export const userStats = () => `${BASE_URL}/api/user/profile/stats`;
export const userSettingsAudit = () => `${BASE_URL}/api/user/settings/audit`;

export const balance = () => `${BASE_URL}/api/balance`;

export const userPlugins = () => `${BASE_URL}/api/user/plugins`;

export const deleteUser = () => `${BASE_URL}/api/user/delete`;

const adminRoot = `${BASE_URL}/api/admin`;
const adminUsersRoot = `${adminRoot}/users`;
const adminEntraRoot = `${adminRoot}/entra`;
const notificationsRoot = `${BASE_URL}/api/notifications`;

export const adminUsers = (params: q.AdminUsersQueryParams = {}) =>
  `${adminUsersRoot}${buildQuery(params)}`;
export const adminUser = (userId: string) => `${adminUsersRoot}/${userId}`;
export const adminResetAllUsage = () => `${adminUsersRoot}/usage/reset-all`;
export const adminResetUserUsage = (userId: string) => `${adminUsersRoot}/${userId}/usage/reset`;
export const adminSetCustomQuota = (userId: string) => `${adminUsersRoot}/${userId}/quota`;
export const adminSetAccountType = (userId: string) => `${adminUsersRoot}/${userId}/account-type`;
export const adminRevokeUserSessions = (userId: string) =>
  `${adminUsersRoot}/${userId}/sessions/revoke`;
export const adminResetUserTwoFactor = (userId: string) => `${adminUsersRoot}/${userId}/2fa/reset`;
export const adminBanUser = (userId: string) => `${adminUsersRoot}/${userId}/ban`;
export const adminUnbanUser = (userId: string) => `${adminUsersRoot}/${userId}/ban`;

// Bulk operations
export const adminBulkResetUsage = () => `${adminUsersRoot}/bulk/reset-usage`;
export const adminBulkBanUsers = () => `${adminUsersRoot}/bulk/ban`;
export const adminBulkUnbanUsers = () => `${adminUsersRoot}/bulk/unban`;

export const adminEntraPrincipals = (params: q.AdminEntraSearchParams) =>
  `${adminEntraRoot}/principals${buildQuery(params)}`;
export const adminImportEntraGroups = () => `${adminEntraRoot}/groups/import`;
export const adminSyncEntraGroupMembers = (groupId: string) =>
  `${adminEntraRoot}/groups/${groupId}/sync-members`;

// Imported groups management
export const adminGroups = () => `${adminRoot}/groups`;
export const adminGroupMembers = (groupId: string) => `${adminRoot}/groups/${groupId}/members`;
export const adminNotifications = (params: q.AdminNotificationsQueryParams = {}) =>
  `${adminRoot}/notifications${buildQuery(params)}`;
export const adminNotification = (notificationId: string) =>
  `${adminRoot}/notifications/${encodeURIComponent(notificationId)}`;
export const adminPublishNotification = (notificationId: string) =>
  `${adminRoot}/notifications/${encodeURIComponent(notificationId)}/publish`;
export const adminArchiveNotification = (notificationId: string) =>
  `${adminRoot}/notifications/${encodeURIComponent(notificationId)}/archive`;
export const adminAgents = (
  params: {
    search?: string;
    status?: string;
    visibility?: string;
    category?: string;
    official?: boolean;
    ownerId?: string;
    provider?: string;
    model?: string;
    sortBy?: string;
    order?: 'asc' | 'desc';
    page?: number;
    limit?: number;
  } = {},
) => `${adminRoot}/agents${buildQuery(params)}`;
export const adminAgent = (agentId: string) => `${adminRoot}/agents/${encodeURIComponent(agentId)}`;
export const adminAgentSensitiveDetails = (agentId: string) =>
  `${adminRoot}/agents/${encodeURIComponent(agentId)}/details`;
export const adminAgentGovernance = (agentId: string) =>
  `${adminRoot}/agents/${encodeURIComponent(agentId)}/governance`;
export const adminAgentOwnership = (agentId: string) =>
  `${adminRoot}/agents/${encodeURIComponent(agentId)}/ownership`;
export const adminAgentRestore = (agentId: string) =>
  `${adminRoot}/agents/${encodeURIComponent(agentId)}/restore`;
export const adminAgentsBulkModelMigration = () => `${adminRoot}/agents/bulk/model-migration`;
export const adminAgentModelUsage = () => `${adminRoot}/agents/model-usage`;
export const adminAgentCategories = () => `${adminRoot}/agents/categories`;
export const adminAgentCategory = (categoryValue: string) =>
  `${adminRoot}/agents/categories/${encodeURIComponent(categoryValue)}`;

export const adminOverview = () => `${adminRoot}/overview`;
export const adminAnalyticsOverview = (params?: { startDate?: string; endDate?: string }) => {
  const base = `${adminRoot}/analytics/overview`;
  if (params?.startDate && params?.endDate) {
    return `${base}?startDate=${encodeURIComponent(params.startDate)}&endDate=${encodeURIComponent(params.endDate)}`;
  }
  return base;
};
export const adminUsageSummary = () => `${adminRoot}/usage/summary`;
export const adminUsageLimits = (params: TAdminUsageLimitsParams) =>
  `${adminRoot}/usage/limits${buildQuery(params)}`;
export const adminUsageLimitAdjustments = (params: TUsageLimitAdjustmentListQuery) =>
  `${adminRoot}/usage-limit-adjustments${buildQuery(params)}`;
export const adminUsageLimitAdjustmentConfig = () => `${adminRoot}/usage-limit-adjustments/config`;
export const adminUsageLimitAdjustment = (requestId: string) =>
  `${adminRoot}/usage-limit-adjustments/${encodeURIComponent(requestId)}`;
export const adminLearningSummary = (params?: { days?: number }) =>
  `${adminRoot}/learning/summary${buildQuery(params ?? {})}`;
export const adminSecurityOverview = () => `${adminRoot}/security/overview`;
export const adminGuardrails = () => `${adminRoot}/guardrails`;
export const adminGuardrailEvents = () => `${adminRoot}/guardrails/events`;
export const adminProtectedB = () => `${adminRoot}/security/protected-b`;
export const adminContentSafetyThresholds = () => `${adminRoot}/security/content-safety-thresholds`;
export const adminJailbreakPolicy = () => `${adminRoot}/security/jailbreak-policy`;
export const adminGuardrailsEnablement = () => `${adminRoot}/security/guardrails-enablement`;
export const adminGuardrailReviewerModels = () => `${adminRoot}/security/guardrail-reviewer-models`;
export const adminWebServices = () => `${adminRoot}/web-services`;
export const adminFinOpsOverview = (params?: TAdminFinOpsParams) => {
  const base = `${adminRoot}/finops/overview`;
  if (!params) {
    return base;
  }

  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) {
      searchParams.set(key, value);
    }
  }
  const query = searchParams.toString();
  return query ? `${base}?${query}` : base;
};
export const adminKnowledgeBases = () => `${adminRoot}/knowledge-bases`;
export const adminKnowledgeBase = (kbId: string) =>
  `${adminRoot}/knowledge-bases/${encodeURIComponent(kbId)}`;
export const adminKnowledgeBaseDisplayNames = adminKnowledgeBases;
export const adminKnowledgeBaseDisplayName = adminKnowledgeBase;

export const adminModelMetadata = () => `${adminRoot}/model-metadata`;
export const adminModelMetadataItem = (modelKey: string) =>
  `${adminRoot}/model-metadata/${encodeURIComponent(modelKey)}`;
export const adminModelBilling = () => `${adminRoot}/model-billing`;
export const adminModelPolicyCatalogue = () => `${adminRoot}/model-policy/catalogue`;
export const adminModelPolicyValidate = () => `${adminRoot}/model-policy/validate`;
export const adminModelPolicyState = () => `${adminRoot}/model-policy/state`;
export const adminModelPolicyDraft = () => `${adminRoot}/model-policy/draft`;
export const adminModelPolicyDiscardDraft = adminModelPolicyDraft;
export const adminModelPolicyPublish = () => `${adminRoot}/model-policy/publish`;
export const adminModelPolicyHistory = () => `${adminRoot}/model-policy/history`;
export const adminModelPolicyRollback = () => `${adminRoot}/model-policy/rollback`;
export const adminAzureRetailPrices = (region: string) =>
  `${adminRoot}/azure-retail-prices?region=${encodeURIComponent(region)}`;
export const adminFinOpsPolicyValidate = () => `${adminRoot}/finops-policy/validate`;
export const adminFinOpsPolicyState = () => `${adminRoot}/finops-policy/state`;
export const adminFinOpsPolicyDraft = () => `${adminRoot}/finops-policy/draft`;
export const adminFinOpsPolicyDiscardDraft = adminFinOpsPolicyDraft;
export const adminFinOpsPolicyPublish = () => `${adminRoot}/finops-policy/publish`;
export const adminFinOpsPolicyHistory = () => `${adminRoot}/finops-policy/history`;
export const adminFinOpsPolicyRollback = () => `${adminRoot}/finops-policy/rollback`;
export const adminRetentionPolicy = () => `${adminRoot}/retention-policy`;
export const modelMetadata = () => `${BASE_URL}/api/model-metadata`;
export const notifications = (params: q.NotificationsQueryParams = {}) =>
  `${notificationsRoot}${buildQuery(params)}`;
export const notificationUnreadCount = () => `${notificationsRoot}/unread-count`;
export const notificationMarkRead = (notificationId: string) =>
  `${notificationsRoot}/${encodeURIComponent(notificationId)}/read`;

const learningRoot = `${BASE_URL}/api/learning`;
export const learningEvents = () => `${learningRoot}/events`;

export const knowledgeBaseDefinitions = () => `${BASE_URL}/api/knowledgebases`;

const messagesRoot = `${BASE_URL}/api/messages`;

export const messages = (params: q.MessagesListParams) => {
  const { conversationId, messageId, ...rest } = params;

  if (conversationId && messageId) {
    return `${messagesRoot}/${conversationId}/${messageId}`;
  }

  if (conversationId) {
    return `${messagesRoot}/${conversationId}`;
  }

  return `${messagesRoot}${buildQuery(rest)}`;
};

export const messagesArtifacts = (messageId: string) => `${messagesRoot}/artifact/${messageId}`;

export const messagesBranch = () => `${messagesRoot}/branch`;

const shareRoot = `${BASE_URL}/api/share`;
export const shareMessages = (shareId: string) => `${shareRoot}/${shareId}`;
export const getSharedLink = (conversationId: string) => `${shareRoot}/link/${conversationId}`;
export const getSharedLinks = (
  pageSize: number,
  isPublic: boolean,
  sortBy: 'title' | 'createdAt',
  sortDirection: 'asc' | 'desc',
  search?: string,
  cursor?: string,
) =>
  `${shareRoot}?pageSize=${pageSize}&isPublic=${isPublic}&sortBy=${sortBy}&sortDirection=${sortDirection}${
    search ? `&search=${search}` : ''
  }${cursor ? `&cursor=${cursor}` : ''}`;
export const createSharedLink = (conversationId: string) => `${shareRoot}/${conversationId}`;
export const updateSharedLink = (shareId: string) => `${shareRoot}/${shareId}`;

const keysEndpoint = `${BASE_URL}/api/keys`;

export const keys = () => keysEndpoint;

export const userKeyQuery = (name: string) => `${keysEndpoint}?name=${name}`;

export const revokeUserKey = (name: string) => `${keysEndpoint}/${name}`;

export const revokeAllUserKeys = () => `${keysEndpoint}?all=true`;

const apiKeysEndpoint = `${BASE_URL}/api/api-keys`;

export const apiKeys = () => apiKeysEndpoint;

export const apiKeyById = (id: string) => `${apiKeysEndpoint}/${id}`;

export const conversationsRoot = `${BASE_URL}/api/convos`;

export const conversations = (params: q.ConversationListParams) => {
  return `${conversationsRoot}${buildQuery(params)}`;
};

export const conversationById = (id: string) => `${conversationsRoot}/${id}`;

export const genTitle = (conversationId: string) =>
  `${conversationsRoot}/gen_title/${encodeURIComponent(conversationId)}`;

export const updateConversation = () => `${conversationsRoot}/update`;

export const archiveConversation = () => `${conversationsRoot}/archive`;

export const deleteConversation = () => `${conversationsRoot}`;

export const deleteAllConversation = () => `${conversationsRoot}/all`;

export const importConversation = () => `${conversationsRoot}/import`;

export const forkConversation = () => `${conversationsRoot}/fork`;

export const duplicateConversation = () => `${conversationsRoot}/duplicate`;

export const search = (q: string, cursor?: string | null) =>
  `${BASE_URL}/api/search?q=${q}${cursor ? `&cursor=${cursor}` : ''}`;

export const searchEnabled = () => `${BASE_URL}/api/search/enable`;

export const presets = () => `${BASE_URL}/api/presets`;

export const deletePreset = () => `${BASE_URL}/api/presets/delete`;

export const aiEndpoints = () => `${BASE_URL}/api/endpoints`;

export const models = () => `${BASE_URL}/api/models`;

export const tokenizer = () => `${BASE_URL}/api/tokenizer`;

export const login = () => `${BASE_URL}/api/auth/login`;

export const adminLogin = () => `${BASE_URL}/api/admin/login/local`;

export const logout = () => `${BASE_URL}/api/auth/logout`;

export const register = () => `${BASE_URL}/api/auth/register`;

export const loginFacebook = () => `${BASE_URL}/api/auth/facebook`;

export const loginGoogle = () => `${BASE_URL}/api/auth/google`;

export const refreshToken = (retry?: boolean) =>
  `${BASE_URL}/api/auth/refresh${retry === true ? '?retry=true' : ''}`;
export const adminOAuthRefresh = () => `${BASE_URL}/api/admin/oauth/refresh`;

export const requestPasswordReset = () => `${BASE_URL}/api/auth/requestPasswordReset`;

export const resetPassword = () => `${BASE_URL}/api/auth/resetPassword`;

export const verifyEmail = () => `${BASE_URL}/api/user/verify`;

// Auth page URLs (for client-side navigation and redirects)
export const loginPage = () => `${BASE_URL}/login`;
export const registerPage = () => `${BASE_URL}/register`;

const REDIRECT_PARAM = 'redirect_to';
const LOGIN_PATH_RE = /(?:^|\/)login(?:\/|$)/;

/**
 * Builds a `/login?redirect_to=...` URL from the given or current location.
 * Returns plain `/login` (no param) when already on a login route to prevent recursive nesting.
 */
export function buildLoginRedirectUrl(pathname?: string, search?: string, hash?: string): string {
  const p = pathname ?? window.location.pathname;
  if (LOGIN_PATH_RE.test(p)) {
    return '/login';
  }
  const s = search ?? window.location.search;
  const h = hash ?? window.location.hash;

  const stripped =
    BASE_URL && (p === BASE_URL || p.startsWith(BASE_URL + '/'))
      ? p.slice(BASE_URL.length) || '/'
      : p;
  const currentPath = `${stripped}${s}${h}`;
  if (!currentPath || currentPath === '/') {
    return '/login';
  }
  return `/login?${REDIRECT_PARAM}=${encodeURIComponent(currentPath)}`;
}

export const resendVerificationEmail = () => `${BASE_URL}/api/user/verify/resend`;

export const plugins = () => `${BASE_URL}/api/plugins`;

export const mcpReinitialize = (serverName: string) =>
  `${BASE_URL}/api/mcp/${serverName}/reinitialize`;
export const mcpConnectionStatus = () => `${BASE_URL}/api/mcp/connection/status`;
export const mcpServerConnectionStatus = (serverName: string) =>
  `${BASE_URL}/api/mcp/connection/status/${serverName}`;
export const mcpAuthValues = (serverName: string) => {
  return `${BASE_URL}/api/mcp/${serverName}/auth-values`;
};

export const cancelMCPOAuth = (serverName: string) => {
  return `${BASE_URL}/api/mcp/oauth/cancel/${serverName}`;
};

export const mcpOAuthBind = (serverName: string) => `${BASE_URL}/api/mcp/${serverName}/oauth/bind`;

export const actionOAuthBind = (actionId: string) =>
  `${BASE_URL}/api/actions/${actionId}/oauth/bind`;

export const config = (context?: StartupConfigContext) =>
  `${BASE_URL}/api/config${buildQuery({ context })}`;

export const prompts = () => `${BASE_URL}/api/prompts`;

export const addPromptToGroup = (groupId: string) =>
  `${BASE_URL}/api/prompts/groups/${groupId}/prompts`;

export const assistants = ({
  path = '',
  options,
  version,
  endpoint,
  isAvatar,
}: {
  path?: string;
  options?: object;
  endpoint?: AssistantsEndpoint;
  version: number | string;
  isAvatar?: boolean;
}) => {
  let url = isAvatar === true ? `${images()}/assistants` : `${BASE_URL}/api/assistants/v${version}`;

  if (path && path !== '') {
    url += `/${path}`;
  }

  if (endpoint) {
    options = {
      ...(options ?? {}),
      endpoint,
    };
  }

  if (options && Object.keys(options).length > 0) {
    const queryParams = new URLSearchParams(options as Record<string, string>).toString();
    url += `?${queryParams}`;
  }

  return url;
};

export const agents = ({ path = '', options }: { path?: string; options?: object }) => {
  let url = `${BASE_URL}/api/agents`;

  if (path && path !== '') {
    url += `/${path}`;
  }

  if (options && Object.keys(options).length > 0) {
    const queryParams = new URLSearchParams(options as Record<string, string>).toString();
    url += `?${queryParams}`;
  }

  return url;
};

export const translateAgentMetadata = () => agents({ path: 'translate-metadata' });

export const activeJobs = () => `${BASE_URL}/api/agents/chat/active`;

export const mcp = {
  tools: `${BASE_URL}/api/mcp/tools`,
  servers: `${BASE_URL}/api/mcp/servers`,
};

export const mcpServer = (serverName: string) => `${BASE_URL}/api/mcp/servers/${serverName}`;

export const revertAgentVersion = (agent_id: string) => `${agents({ path: `${agent_id}/revert` })}`;
export const agentDeletePreview = (agent_id: string) =>
  `${agents({ path: `${agent_id}/delete-preview` })}`;
export const agentOwnership = (agent_id: string) => `${agents({ path: `${agent_id}/ownership` })}`;
export const submitAgentForReview = (agent_id: string) =>
  `${agents({ path: `${agent_id}/submit-for-review` })}`;
export const unpublishAgent = (agent_id: string) => `${agents({ path: `${agent_id}/unpublish` })}`;
export const sidebarAgents = () => `${agents({ path: 'sidebar' })}`;
export const trackAgentUsage = (agent_id: string) => `${agents({ path: `${agent_id}/usage` })}`;

export const files = () => `${BASE_URL}/api/files`;
export const fileUpload = () => `${BASE_URL}/api/files`;
export const fileDelete = () => `${BASE_URL}/api/files`;
export const fileDownload = (userId: string, fileId: string) =>
  `${BASE_URL}/api/files/download/${userId}/${fileId}`;
export const researchClarification = () => `${BASE_URL}/api/research/clarify`;
export const researchRunExport = (runId: string, format: string) =>
  `${BASE_URL}/api/research/runs/${encodeURIComponent(runId)}/export/${encodeURIComponent(format)}`;
/* Deferred-preview lifecycle endpoint. Returns
 * `{ status, text?, textFormat?, previewError? }` so the frontend can
 * poll while background HTML extraction is in flight. See PR #12957. */
export const filePreview = (fileId: string) =>
  `${BASE_URL}/api/files/${encodeURIComponent(fileId)}/preview`;
export const fileConfig = () => `${BASE_URL}/api/files/config`;
export const agentFiles = (agentId: string) => `${BASE_URL}/api/files/agent/${agentId}`;

export const images = () => `${files()}/images`;

export const avatar = () => `${images()}/avatar`;

export const speech = () => `${files()}/speech`;

export const speechToText = () => `${speech()}/stt`;

export const textToSpeech = () => `${speech()}/tts`;

export const textToSpeechManual = () => `${textToSpeech()}/manual`;

export const textToSpeechVoices = () => `${textToSpeech()}/voices`;

export const getCustomConfigSpeech = () => `${speech()}/config/get`;

export const getPromptGroup = (_id: string) => `${prompts()}/groups/${_id}`;

export const getPromptGroupsWithFilters = (filter: object) => {
  let url = `${prompts()}/groups`;
  // Filter out undefined/null values
  const cleanedFilter = Object.entries(filter).reduce(
    (acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        acc[key] = value;
      }
      return acc;
    },
    {} as Record<string, string>,
  );

  if (Object.keys(cleanedFilter).length > 0) {
    const queryParams = new URLSearchParams(cleanedFilter).toString();
    url += `?${queryParams}`;
  }
  return url;
};

export const getPromptsWithFilters = (filter: object) => {
  let url = prompts();
  if (Object.keys(filter).length > 0) {
    const queryParams = new URLSearchParams(filter as Record<string, string>).toString();
    url += `?${queryParams}`;
  }
  return url;
};

export const getPrompt = (_id: string) => `${prompts()}/${_id}`;

export const getRandomPrompts = (limit: number, skip: number) =>
  `${prompts()}/random?limit=${limit}&skip=${skip}`;

export const postPrompt = prompts;

export const updatePromptGroup = getPromptGroup;

export const recordPromptGroupUsage = (groupId: string) => `${prompts()}/groups/${groupId}/use`;

export const updatePromptLabels = (_id: string) => `${getPrompt(_id)}/labels`;

export const updatePromptTag = (_id: string) => `${getPrompt(_id)}/tags/production`;

export const deletePromptGroup = getPromptGroup;

export const deletePrompt = ({ _id, groupId }: { _id: string; groupId: string }) => {
  return `${prompts()}/${_id}?groupId=${groupId}`;
};

export const getCategories = () => `${BASE_URL}/api/categories`;

export const getAllPromptGroups = () => `${prompts()}/all`;

/* Skills */
export const skills = () => `${BASE_URL}/api/skills`;
export const importSkill = () => `${skills()}/import`;

export const getSkill = (id: string) => `${skills()}/${encodeURIComponent(id)}`;

export const listSkillsWithFilters = (
  filter: Record<string, string | number | undefined | null>,
) => {
  const cleaned = Object.entries(filter).reduce(
    (acc, [key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        acc[key] = String(value);
      }
      return acc;
    },
    {} as Record<string, string>,
  );
  const query =
    Object.keys(cleaned).length > 0 ? `?${new URLSearchParams(cleaned).toString()}` : '';
  return `${skills()}${query}`;
};

export const skillFiles = (id: string) => `${getSkill(id)}/files`;

export const skillFile = (id: string, relativePath: string) =>
  `${skillFiles(id)}/${encodeURIComponent(relativePath)}`;

/**
 * Skill filesystem tree (phase 2). URL shape mirrors the original UI PR so
 * the tree hooks keep their call surface. `path` is pre-encoded by the
 * caller (e.g. `${nodeId}/content`).
 */
export const skillTree = ({ skillId, path = '' }: { skillId: string; path?: string }) => {
  let url = `${BASE_URL}/api/skills/${encodeURIComponent(skillId)}/tree`;
  if (path) {
    url += `/${path}`;
  }
  return url;
};

/* Skill active states (per-user overrides) */
export const skillStates = () => `${BASE_URL}/api/user/settings/skills/active`;

/* Roles */
export const roles = () => `${BASE_URL}/api/roles`;
export const adminRoles = () => `${BASE_URL}/api/admin/roles`;
export const getRole = (roleName: string) => `${roles()}/${encodeURIComponent(roleName)}`;
export const updatePromptPermissions = (roleName: string) => `${getRole(roleName)}/prompts`;
export const updateMemoryPermissions = (roleName: string) => `${getRole(roleName)}/memories`;
export const updateAgentPermissions = (roleName: string) => `${getRole(roleName)}/agents`;
export const updatePeoplePickerPermissions = (roleName: string) =>
  `${getRole(roleName)}/people-picker`;
export const updateMCPServersPermissions = (roleName: string) => `${getRole(roleName)}/mcp-servers`;
export const updateRemoteAgentsPermissions = (roleName: string) =>
  `${getRole(roleName)}/remote-agents`;

export const updateMarketplacePermissions = (roleName: string) =>
  `${getRole(roleName)}/marketplace`;
export const updateSkillPermissions = (roleName: string) => `${getRole(roleName)}/skills`;

/* Conversation Tags */
export const conversationTags = (tag?: string) =>
  `${BASE_URL}/api/tags${tag != null && tag ? `/${encodeURIComponent(tag)}` : ''}`;

export const conversationTagsList = (pageNumber: string, sort?: string, order?: string) =>
  `${conversationTags()}/list?pageNumber=${pageNumber}${sort ? `&sort=${sort}` : ''}${
    order ? `&order=${order}` : ''
  }`;

export const addTagToConversation = (conversationId: string) =>
  `${conversationTags()}/convo/${conversationId}`;

export const userTerms = () => `${BASE_URL}/api/user/terms`;
export const acceptUserTerms = () => `${BASE_URL}/api/user/terms/accept`;
export const banner = () => `${BASE_URL}/api/banner`;

// Message Feedback
export const feedback = (conversationId: string, messageId: string) =>
  `${BASE_URL}/api/messages/${conversationId}/${messageId}/feedback`;

// Two-Factor Endpoints
export const enableTwoFactor = () => `${BASE_URL}/api/auth/2fa/enable`;
export const verifyTwoFactor = () => `${BASE_URL}/api/auth/2fa/verify`;
export const confirmTwoFactor = () => `${BASE_URL}/api/auth/2fa/confirm`;
export const disableTwoFactor = () => `${BASE_URL}/api/auth/2fa/disable`;
export const regenerateBackupCodes = () => `${BASE_URL}/api/auth/2fa/backup/regenerate`;
export const verifyTwoFactorTemp = () => `${BASE_URL}/api/auth/2fa/verify-temp`;

/* Memories */
export const memories = () => `${BASE_URL}/api/memories`;
export const memory = (key: string) => `${memories()}/${encodeURIComponent(key)}`;
export const memoryPreferences = () => `${memories()}/preferences`;

export const searchPrincipals = (params: q.PrincipalSearchParams) => {
  const { q: query, limit, types } = params;
  let url = `${BASE_URL}/api/permissions/search-principals?q=${encodeURIComponent(query)}`;

  if (limit !== undefined) {
    url += `&limit=${limit}`;
  }

  if (types && types.length > 0) {
    url += `&types=${types.join(',')}`;
  }

  return url;
};

export const getAccessRoles = (resourceType: ResourceType) =>
  `${BASE_URL}/api/permissions/${resourceType}/roles`;

export const getResourcePermissions = (resourceType: ResourceType, resourceId: string) =>
  `${BASE_URL}/api/permissions/${resourceType}/${resourceId}`;

export const updateResourcePermissions = (resourceType: ResourceType, resourceId: string) =>
  `${BASE_URL}/api/permissions/${resourceType}/${resourceId}`;

export const getEffectivePermissions = (resourceType: ResourceType, resourceId: string) =>
  `${BASE_URL}/api/permissions/${resourceType}/${resourceId}/effective`;

export const getAllEffectivePermissions = (resourceType: ResourceType) =>
  `${BASE_URL}/api/permissions/${resourceType}/effective/all`;

// SharePoint Graph API Token
export const graphToken = (scopes: string) =>
  `${BASE_URL}/api/auth/graph-token?scopes=${encodeURIComponent(scopes)}`;

export const userPreferences = () => `${BASE_URL}/api/user/settings/preferences`;

export const adminCommandCenter = () => `${adminRoot}/command-center`;

const adminEmailRoot = `${adminRoot}/email`;
export const adminEmailConfig = () => `${adminEmailRoot}/config`;
export const adminUsageEmail = () => `${adminEmailRoot}/usage-notification`;
export const adminEmails = (params: TAdminEmailListQuery = {}) =>
  `${adminEmailRoot}${buildQuery(params)}`;
export const adminEmail = (emailId: string) => `${adminEmailRoot}/${encodeURIComponent(emailId)}`;
export const adminEmailCancel = (emailId: string) => `${adminEmail(emailId)}/cancel`;
export const adminEmailPreview = () => `${adminEmailRoot}/preview`;
export const adminEmailTest = () => `${adminEmailRoot}/test`;
export const adminEmailRecipientCount = (params: TAdminEmailRecipientCountQuery) =>
  `${adminEmailRoot}/recipients/count${buildQuery(params)}`;
export const adminEmailUserSearch = (params: TAdminEmailUserSearchQuery) =>
  `${adminEmailRoot}/users/search${buildQuery(params)}`;

export const notificationMediaSession = () => `${notificationsRoot}/media/session`;
export const notificationMediaContent = (notificationId: string, fileId: string, preview = false) =>
  `${notificationsRoot}/media/${preview ? 'preview' : 'content'}/${encodeURIComponent(notificationId)}/${encodeURIComponent(fileId)}`;
export const notificationMediaUpload = (notificationId: string) =>
  `${BASE_URL}/api/admin/notifications/${encodeURIComponent(notificationId)}/media`;
export const automaticRelease = () => `${notificationsRoot}/automatic`;
export const automaticReleaseClaim = () => `${automaticRelease()}/claim`;
export const automaticReleaseClaimToken = (leaseToken: string) =>
  `${automaticReleaseClaim()}/${encodeURIComponent(leaseToken)}`;
export const acknowledgeRelease = (notificationId: string) =>
  `${automaticRelease()}/${encodeURIComponent(notificationId)}/acknowledge`;

export const notificationCapabilities = () => `${BASE_URL}/api/admin/notifications/capabilities`;

export const notificationMediaDelete = (notificationId: string, fileId: string) =>
  `${notificationMediaUpload(notificationId)}/${encodeURIComponent(fileId)}`;
