import { z } from 'zod';
import type { AutomaticReleaseResponse, AutomaticReleaseClaimResponse } from './types/queries';
import { notificationFileSchema, notificationCapabilitiesSchema } from './notificationMedia';
import axios from 'axios';
import type { AxiosResponse } from 'axios';
import type {
  CommandCenterAction,
  CommandCenterActionCreate,
  CommandCenterActionPatch,
  CommandCenterBriefResponse,
  CommandCenterCalendarSource,
  CommandCenterJobResponse,
  CommandCenterJobStatus,
  CommandCenterPreferences,
  CommandCenterResponse,
} from './command-center';
import type {
  AgentBuilderCatalogSearchParams,
  AgentBuilderCatalogSearchResultV1,
  AgentBuilderCapabilityManifestV1,
  AgentBuilderClusterCreateResponse,
  AgentBuilderDraftResolutionResultV1,
  AgentBuilderManifestParams,
  AgentDraftBundleV1,
} from './agent-builder';
import type {
  TAcknowledgeOnboardingTourRequest,
  TAcknowledgeOnboardingTourResponse,
  TOnboardingToursStateResponse,
} from './onboarding-tour';
import type {
  TUsageLimitAdjustmentRequest,
  TUsageLimitAdjustmentResponse,
} from './usage-limit-adjustment';
import type { TContextProjectionRequest, TContextUsageEvent } from './types/runs';
import type { UsageEmailPreference } from './usage-email-preference';
import type { ClientSettingsAuditRequest } from './types/audit';
import type { TFileConfig } from './file-config';
import type * as t from './shared-types';
import {
  AgentBuilderClusterResolutionError,
  agentBuilderDraftResolutionResultV1Schema,
} from './agent-builder';
import { usageEmailPreferenceSchema } from './usage-email-preference';
import * as permissions from './accessPermissions';
import * as endpoints from './api-endpoints';
import * as kb from './types/knowledgeBases';
import * as mcp from './types/mcpServers';
import * as a from './types/assistants';
import * as m from './types/mutations';
import * as ag from './types/agents';
import * as q from './types/queries';
import * as sk from './types/skills';
import * as f from './types/files';
import * as config from './config';
import request from './request';
import * as s from './schemas';
import * as r from './roles';

export function revokeUserKey(name: string): Promise<unknown> {
  return request.delete(endpoints.revokeUserKey(name));
}

export function revokeAllUserKeys(): Promise<unknown> {
  return request.delete(endpoints.revokeAllUserKeys());
}

export function deleteUser(payload?: t.TDeleteUserRequest): Promise<unknown> {
  return request.deleteWithOptions(endpoints.deleteUser(), { data: payload });
}

export function getFavorites(): Promise<q.TUserFavorite[]> {
  return request.get(`${endpoints.apiBaseUrl()}/api/user/settings/favorites`);
}

export function updateFavorites(favorites: q.TUserFavorite[]): Promise<q.TUserFavorite[]> {
  return request.post(`${endpoints.apiBaseUrl()}/api/user/settings/favorites`, { favorites });
}

export function auditUserSettingChange(payload: ClientSettingsAuditRequest): Promise<void> {
  return request.post(endpoints.userSettingsAudit(), payload);
}

/**
 * Skill favorites (star-a-skill). The backend route is phase 2 — see the
 * original UI PR for the client surface. Until then, these resolve with
 * an empty list so the UI hooks compile and the Star button is a no-op.
 */
export function getSkillFavorites(): Promise<string[]> {
  return Promise.resolve([] as string[]);
}

export function updateSkillFavorites(skillFavorites: string[]): Promise<string[]> {
  return Promise.resolve(skillFavorites);
}

/** Per-user skill active/inactive overrides. */
export function getSkillStates(): Promise<sk.TSkillStatesResponse> {
  return request.get(endpoints.skillStates());
}

export function updateSkillStates(
  skillStates: sk.TSkillStatesResponse,
): Promise<sk.TSkillStatesResponse> {
  return request.post(endpoints.skillStates(), { skillStates });
}

export function getSharedMessages(shareId: string): Promise<t.TSharedMessagesResponse> {
  return request.get(endpoints.shareMessages(shareId));
}

export function getSharedStartupConfig(shareId: string): Promise<config.TSharedLinkStartupConfig> {
  return request.get(endpoints.sharedStartupConfig(shareId));
}

export const listSharedLinks = async (
  params: q.SharedLinksListParams,
): Promise<q.SharedLinksResponse> => {
  const { pageSize, isPublic, sortBy, sortDirection, search, cursor } = params;

  return request.get(
    endpoints.getSharedLinks(pageSize, isPublic, sortBy, sortDirection, search, cursor),
  );
};

export function getSharedLink(conversationId: string): Promise<t.TSharedLinkGetResponse> {
  return request.get(endpoints.getSharedLink(conversationId));
}

export function createSharedLink(
  conversationId: string,
  targetMessageId?: string,
): Promise<t.TSharedLinkResponse> {
  return request.post(endpoints.createSharedLink(conversationId), { targetMessageId });
}

export function updateSharedLink(
  shareId: string,
  targetMessageId?: string,
): Promise<t.TSharedLinkResponse> {
  return request.patch(endpoints.updateSharedLink(shareId), { targetMessageId });
}

export function deleteSharedLink(shareId: string): Promise<m.TDeleteSharedLinkResponse> {
  return request.delete(endpoints.shareMessages(shareId));
}

export function updateUserKey(payload: t.TUpdateUserKeyRequest) {
  const { value } = payload;
  if (!value) {
    throw new Error('value is required');
  }

  return request.put(endpoints.keys(), payload);
}

export function getAgentApiKeys(): Promise<t.TAgentApiKeyListResponse> {
  return request.get(endpoints.apiKeys());
}

export function createAgentApiKey(
  payload: t.TAgentApiKeyCreateRequest,
): Promise<t.TAgentApiKeyCreateResponse> {
  return request.post(endpoints.apiKeys(), payload);
}

export function deleteAgentApiKey(id: string): Promise<void> {
  return request.delete(endpoints.apiKeyById(id));
}

export function getPresets(): Promise<s.TPreset[]> {
  return request.get(endpoints.presets());
}

export function createPreset(payload: s.TPreset): Promise<s.TPreset> {
  return request.post(endpoints.presets(), payload);
}

export function updatePreset(payload: s.TPreset): Promise<s.TPreset> {
  return request.post(endpoints.presets(), payload);
}

export function deletePreset(arg: s.TPreset | undefined): Promise<m.PresetDeleteResponse> {
  return request.post(endpoints.deletePreset(), arg);
}

export function getSearchEnabled(): Promise<boolean> {
  return request.get(endpoints.searchEnabled());
}

export function getUser(): Promise<t.TUser> {
  return request.get(endpoints.user());
}

export function updateUserPreferences(
  payload: t.TUpdateUserPreferencesRequest,
): Promise<t.TUpdateUserPreferencesResponse> {
  return request.patch(endpoints.userPreferences(), payload);
}

export function getOnboardingToursState(): Promise<TOnboardingToursStateResponse> {
  return request.get(endpoints.onboardingTours());
}

export function getOnboardingTourState(): Promise<TOnboardingToursStateResponse> {
  return getOnboardingToursState();
}

export function acknowledgeOnboardingTour(
  payload: TAcknowledgeOnboardingTourRequest,
): Promise<TAcknowledgeOnboardingTourResponse> {
  return request.put(endpoints.onboardingToursReceipt(), payload);
}

export function getUserBalance(): Promise<t.TBalanceResponse> {
  return request.get(endpoints.balance());
}

export function getUsageBreakdown(): Promise<t.TUsageBreakdown> {
  return request.get(endpoints.usageBreakdown());
}

export function applyUsageLimitAdjustment(
  payload: TUsageLimitAdjustmentRequest,
): Promise<TUsageLimitAdjustmentResponse> {
  return request.post(endpoints.usageLimitAdjustment(), payload);
}

export function recordLearningEvent(
  payload: t.TLearningEventRequest,
): Promise<t.TLearningEventResponse> {
  return request.post(endpoints.learningEvents(), payload);
}

export function getLearningSummary(
  params: t.TLearningSummaryQuery = {},
): Promise<t.TLearningSummaryResponse> {
  return request.get(endpoints.learningSummary(params));
}

export function getLearningProgress(): Promise<t.TLearningProgressResponse> {
  return request.get(endpoints.learningProgress());
}

export function applyLearningProgressOperations(
  payload: t.TApplyLearningProgressOperationsRequest,
): Promise<t.TLearningProgressResponse> {
  return request.post(endpoints.learningProgressOperations(), payload);
}

export function resetLearningProgress(
  payload: t.TResetLearningProgressRequest,
): Promise<t.TLearningProgressResponse> {
  return request.post(endpoints.learningProgressReset(), payload);
}

export function migrateLearningProgressV1(
  payload: t.TMigrateLearningProgressV1Request,
): Promise<t.TLearningProgressResponse> {
  return request.post(endpoints.learningProgressMigration(), payload);
}

export function getUserStats(): Promise<t.TUserStatsResponse> {
  return request.get(endpoints.userStats());
}

export function getNotifications(
  params: q.NotificationsQueryParams = {},
): Promise<t.TNotificationsResponse> {
  return request.get(endpoints.notifications(params));
}

export function getNotificationUnreadCount(): Promise<t.TNotificationUnreadCountResponse> {
  return request.get(endpoints.notificationUnreadCount());
}

export function markNotificationRead(
  notificationId: string,
): Promise<t.TMarkNotificationReadResponse> {
  return request.post(endpoints.notificationMarkRead(notificationId));
}

export function markAllNotificationsRead(): Promise<t.TMarkAllNotificationsReadResponse> {
  return request.post(endpoints.notificationMarkAllRead());
}

/* Model Metadata */
export function getModelMetadata(): Promise<t.TModelMetadataResponse> {
  return request.get(endpoints.modelMetadata());
}

export const getKnowledgeBases = (params?: { conversationId?: string; agentId?: string }) => {
  const searchParams = new URLSearchParams();

  if (params?.conversationId) {
    searchParams.set('conversationId', params.conversationId);
  }

  if (params?.agentId) {
    searchParams.set('agentId', params.agentId);
  }

  const query = searchParams.toString();
  return request.get<kb.KnowledgeBaseDefinitionAPI[]>(
    `${endpoints.knowledgeBaseDefinitions()}${query ? `?${query}` : ''}`,
  );
};

export const updateTokenCount = (text: string) => {
  return request.post(endpoints.tokenizer(), { arg: text });
};

export const login = (payload: t.TLoginUser): Promise<t.TLoginResponse> => {
  return request.post(endpoints.login(), payload);
};

export const logout = (): Promise<m.TLogoutResponse> => {
  return request.post(endpoints.logout());
};

export const register = (payload: t.TRegisterUser) => {
  return request.post(endpoints.register(), payload);
};

export const userKeyQuery = (name: string): Promise<t.TCheckUserKeyResponse> =>
  request.get(endpoints.userKeyQuery(name));

export const getLoginGoogle = () => {
  return request.get(endpoints.loginGoogle());
};

export const requestPasswordReset = (
  payload: t.TRequestPasswordReset,
): Promise<t.TRequestPasswordResetResponse> => {
  return request.post(endpoints.requestPasswordReset(), payload);
};

export const resetPassword = (payload: t.TResetPassword) => {
  return request.post(endpoints.resetPassword(), payload);
};

export const verifyEmail = (payload: t.TVerifyEmail): Promise<t.VerifyEmailResponse> => {
  return request.post(endpoints.verifyEmail(), payload);
};

export const resendVerificationEmail = (
  payload: t.TResendVerificationEmail,
): Promise<t.VerifyEmailResponse> => {
  return request.post(endpoints.resendVerificationEmail(), payload);
};

export const getAvailablePlugins = (): Promise<s.TPlugin[]> => {
  return request.get(endpoints.plugins());
};

export const updateUserPlugins = (payload: t.TUpdateUserPlugins) => {
  return request.post(endpoints.userPlugins(), payload);
};

export const reinitializeMCPServer = (serverName: string) => {
  return request.post(endpoints.mcpReinitialize(serverName));
};

export const bindMCPOAuth = (serverName: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.mcpOAuthBind(serverName));
};

export const bindActionOAuth = (actionId: string): Promise<{ success: boolean }> => {
  return request.post(endpoints.actionOAuthBind(actionId));
};

export const getMCPConnectionStatus = (): Promise<q.MCPConnectionStatusResponse> => {
  return request.get(endpoints.mcpConnectionStatus());
};

export const getMCPServerConnectionStatus = (
  serverName: string,
): Promise<q.MCPServerConnectionStatusResponse> => {
  return request.get(endpoints.mcpServerConnectionStatus(serverName));
};

export const getMCPAuthValues = (serverName: string): Promise<q.MCPAuthValuesResponse> => {
  return request.get(endpoints.mcpAuthValues(serverName));
};

export function cancelMCPOAuth(serverName: string): Promise<m.CancelMCPOAuthResponse> {
  return request.post(endpoints.cancelMCPOAuth(serverName), {});
}

/* Config */

export type StartupConfigOptions = {
  context?: config.StartupConfigContext;
};

export const getStartupConfig = (
  options?: StartupConfigOptions,
): Promise<
  config.TStartupConfig & {
    mcpCustomUserVars?: Record<string, { title: string; description: string }>;
  }
> => {
  return request.get(endpoints.config(options?.context));
};

export const getReleaseInfo = (): Promise<config.TReleaseInfo> => {
  return request.get(endpoints.releaseInfo());
};

export const getConnectionStatus = (): Promise<q.ConnectionStatusResponse> => {
  return request.get(endpoints.connectionStatus());
};

export const getAIEndpoints = (): Promise<t.TEndpointsConfig> => {
  return request.get(endpoints.aiEndpoints());
};

export const getTokenConfig = (): Promise<config.TTokenConfigMap> => {
  return request.get(endpoints.tokenConfig());
};

export const getContextProjection = (
  payload: TContextProjectionRequest,
): Promise<TContextUsageEvent | null> => {
  return request.post(endpoints.contextProjection(), payload);
};

export const getModels = async (): Promise<t.TModelsConfig> => {
  return request.get(endpoints.models());
};

/* Assistants */

export const createAssistant = ({
  version,
  ...data
}: a.AssistantCreateParams): Promise<a.Assistant> => {
  return request.post(endpoints.assistants({ version }), data);
};

export const getAssistantById = ({
  endpoint,
  assistant_id,
  version,
}: {
  endpoint: s.AssistantsEndpoint;
  assistant_id: string;
  version: number | string | number;
}): Promise<a.Assistant> => {
  return request.get(
    endpoints.assistants({
      path: assistant_id,
      endpoint,
      version,
    }),
  );
};

export const updateAssistant = ({
  assistant_id,
  data,
  version,
}: {
  assistant_id: string;
  data: a.AssistantUpdateParams;
  version: number | string;
}): Promise<a.Assistant> => {
  return request.patch(
    endpoints.assistants({
      path: assistant_id,
      version,
    }),
    data,
  );
};

export const deleteAssistant = ({
  assistant_id,
  model,
  endpoint,
  version,
}: m.DeleteAssistantBody & { version: number | string }): Promise<void> => {
  return request.delete(
    endpoints.assistants({
      path: assistant_id,
      options: { model, endpoint },
      version,
    }),
  );
};

export const listAssistants = (
  params: a.AssistantListParams,
  version: number | string,
): Promise<a.AssistantListResponse> => {
  return request.get(
    endpoints.assistants({
      version,
      options: params,
    }),
  );
};

export function getAssistantDocs({
  endpoint,
  version,
}: {
  endpoint: s.AssistantsEndpoint | string;
  version: number | string;
}): Promise<a.AssistantDocument[]> {
  if (!s.isAssistantsEndpoint(endpoint)) {
    return Promise.resolve([]);
  }
  return request.get(
    endpoints.assistants({
      path: 'documents',
      version,
      options: { endpoint },
      endpoint: endpoint as s.AssistantsEndpoint,
    }),
  );
}

/* Tools */

export const getAvailableTools = (
  _endpoint: s.AssistantsEndpoint | s.EModelEndpoint.agents,
  version?: number | string,
): Promise<s.TPlugin[]> => {
  let path = '';
  if (s.isAssistantsEndpoint(_endpoint)) {
    const endpoint = _endpoint as s.AssistantsEndpoint;
    path = endpoints.assistants({
      path: 'tools',
      endpoint: endpoint,
      version: version ?? config.defaultAssistantsVersion[endpoint],
    });
  } else {
    path = endpoints.agents({
      path: 'tools',
    });
  }

  return request.get(path);
};

/* MCP Tools - Decoupled from regular tools */

export const getMCPTools = (): Promise<q.MCPServersResponse> => {
  return request.get(endpoints.mcp.tools);
};

export const getVerifyAgentToolAuth = (
  params: q.VerifyToolAuthParams,
): Promise<q.VerifyToolAuthResponse> => {
  return request.get(
    endpoints.agents({
      path: `tools/${params.toolId}/auth`,
    }),
  );
};

export const callTool = <T extends m.ToolId>({
  toolId,
  toolParams,
}: {
  toolId: T;
  toolParams: m.ToolParams<T>;
}): Promise<m.ToolCallResponse> => {
  return request.post(
    endpoints.agents({
      path: `tools/${toolId}/call`,
    }),
    toolParams,
  );
};

export const getToolCalls = (params: q.GetToolCallParams): Promise<q.ToolCallResults> => {
  return request.get(
    endpoints.agents({
      path: 'tools/calls',
      options: params,
    }),
  );
};

/* Files */

export const getFiles = (): Promise<f.TFile[]> => {
  return request.get(endpoints.files());
};

/**
 * Poll the lifecycle of an inline file preview. Returns the smallest
 * shape needed to drive the UI:
 *   - `status` always present (defaults to `'ready'` server-side for
 *     legacy records that pre-date the field).
 *   - `text` and `textFormat` only when `status === 'ready'` and text
 *     was extracted (preserves the HTML-or-null security contract).
 *   - `previewError` only when `status === 'failed'`.
 *
 * Called from `useFilePreview`; React Query's `refetchInterval`
 * polls while `status === 'pending'` and stops on terminal status.
 */
export const getFilePreview = (fileId: string): Promise<f.TFilePreview> => {
  return request.get(endpoints.filePreview(fileId));
};

export const getSharedFilePreview = (shareId: string, fileId: string): Promise<f.TFilePreview> =>
  request.get(endpoints.sharedFilePreview(shareId, fileId));

export const startPresentationPreview = (
  fileId: string,
  shareId?: string,
): Promise<f.TFilePreview> =>
  request.post(
    shareId
      ? endpoints.sharedPresentationPreview(shareId, fileId)
      : endpoints.presentationPreview(fileId),
  );

export const presentationPreviewContentUrl = (fileId: string, shareId?: string): string =>
  shareId
    ? endpoints.sharedPresentationPreviewContent(shareId, fileId)
    : endpoints.presentationPreviewContent(fileId);

export const getPresentationPreviewContent = (
  fileId: string,
  shareId?: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer> =>
  request.get(presentationPreviewContentUrl(fileId, shareId), {
    responseType: 'arraybuffer',
    signal,
    headers: { Accept: 'application/pdf' },
  });

export const getAgentFiles = (agentId: string): Promise<f.TFile[]> => {
  return request.get(endpoints.agentFiles(agentId));
};

export const getFileConfig = (): Promise<TFileConfig> => {
  return request.get(`${endpoints.files()}/config`);
};

export const uploadImage = (
  data: FormData,
  signal?: AbortSignal | null,
): Promise<f.TFileUpload> => {
  const requestConfig = signal ? { signal } : undefined;
  return request.postMultiPart(endpoints.images(), data, requestConfig);
};

export const uploadFile = (data: FormData, signal?: AbortSignal | null): Promise<f.TFileUpload> => {
  const requestConfig = signal ? { signal } : undefined;
  return request.postMultiPart(endpoints.files(), data, requestConfig);
};

/* actions */

export const updateAction = (data: m.UpdateActionVariables): Promise<m.UpdateActionResponse> => {
  const { assistant_id, version, ...body } = data;
  return request.post(
    endpoints.assistants({
      path: `actions/${assistant_id}`,
      version,
    }),
    body,
  );
};

export function getActions(): Promise<ag.Action[]> {
  return request.get(
    endpoints.agents({
      path: 'actions',
    }),
  );
}

export const deleteAction = async ({
  assistant_id,
  action_id,
  model,
  version,
  endpoint,
}: m.DeleteActionVariables & { version: number | string }): Promise<void> =>
  request.delete(
    endpoints.assistants({
      path: `actions/${assistant_id}/${action_id}/${model}`,
      version,
      endpoint,
    }),
  );

/**
 * Agents
 */

export const createAgent = ({ ...data }: a.AgentCreateParams): Promise<a.Agent> => {
  return request.post(endpoints.agents({}), data);
};

export const getAgentBuilderManifest = (
  params: AgentBuilderManifestParams,
): Promise<AgentBuilderCapabilityManifestV1> => {
  return request.get(endpoints.agentBuilderManifest(params));
};

export const searchAgentBuilderCatalog = (
  params: AgentBuilderCatalogSearchParams,
): Promise<AgentBuilderCatalogSearchResultV1> => {
  return request.get(endpoints.agentBuilderCatalogSearch(params));
};

export const resolveAgentDraftBundle = (
  bundle: AgentDraftBundleV1,
): Promise<AgentBuilderDraftResolutionResultV1> => {
  return request.post(endpoints.resolveAgentDraftBundle(), { bundle });
};

export const createAgentCluster = (
  bundle: AgentDraftBundleV1,
): Promise<AgentBuilderClusterCreateResponse> => {
  return request.post(endpoints.createAgentCluster(), { bundle }).catch((error: Error) => {
    if (axios.isAxiosError(error)) {
      const parsedResolution = agentBuilderDraftResolutionResultV1Schema.safeParse(
        error.response?.data,
      );
      if (parsedResolution.success) {
        throw new AgentBuilderClusterResolutionError(parsedResolution.data);
      }
    }
    throw error;
  });
};

export const getAgentById = ({ agent_id }: { agent_id: string }): Promise<a.Agent> => {
  return request.get(
    endpoints.agents({
      path: agent_id,
    }),
  );
};

export const getExpandedAgentById = ({ agent_id }: { agent_id: string }): Promise<a.Agent> => {
  return request.get(
    endpoints.agents({
      path: `${agent_id}/expanded`,
    }),
  );
};

export const getAgentDeletePreview = ({
  agent_id,
}: {
  agent_id: string;
}): Promise<a.AgentDeletePreviewResponse> => {
  return request.get(endpoints.agentDeletePreview(agent_id));
};

export const updateAgent = ({
  agent_id,
  data,
}: {
  agent_id: string;
  data: a.AgentUpdateParams;
}): Promise<a.Agent> => {
  return request.patch(
    endpoints.agents({
      path: agent_id,
    }),
    data,
  );
};

export const translateAgentMetadata = (
  data: a.AgentMetadataTranslationRequest,
): Promise<a.AgentMetadataTranslationResponse> => {
  return request.post(endpoints.translateAgentMetadata(), data);
};

export const duplicateAgent = ({
  agent_id,
}: m.DuplicateAgentBody): Promise<{ agent: a.Agent; actions: ag.Action[] }> => {
  return request.post(
    endpoints.agents({
      path: `${agent_id}/duplicate`,
    }),
  );
};

export const deleteAgent = ({ agent_id, confirmationName }: m.DeleteAgentBody): Promise<void> => {
  return request.deleteWithOptions(
    endpoints.agents({
      path: agent_id,
    }),
    { data: { confirmationName } },
  );
};

export const transferAgentOwnership = ({
  agent_id,
  ownerId,
  confirmationName,
}: m.TransferAgentOwnershipBody): Promise<a.Agent> => {
  return request.patch(endpoints.agentOwnership(agent_id), { ownerId, confirmationName });
};

export const listAgents = (params: a.AgentListParams): Promise<a.AgentListResponse> => {
  return request.get(
    endpoints.agents({
      options: params,
    }),
  );
};

export const getSidebarAgents = (): Promise<a.SidebarAgentsResponse> =>
  request.get(endpoints.sidebarAgents());

export const trackAgentUsage = (agent_id: string): Promise<void> =>
  request.post(endpoints.trackAgentUsage(agent_id));

export const revertAgentVersion = ({
  agent_id,
  version_index,
}: {
  agent_id: string;
  version_index: number;
}): Promise<a.Agent> => request.post(endpoints.revertAgentVersion(agent_id), { version_index });

export const submitAgentForReview = (agent_id: string): Promise<a.Agent> =>
  request.post(endpoints.submitAgentForReview(agent_id));

export const unpublishAgent = (agent_id: string, data: a.UnpublishAgentRequest): Promise<a.Agent> =>
  request.post(endpoints.unpublishAgent(agent_id), data);

/* Marketplace */

/**
 * Get agent categories with counts for marketplace tabs
 */
export const getAgentCategories = (): Promise<t.TMarketplaceCategory[]> => {
  return request.get(endpoints.agents({ path: 'categories' }));
};

/**
 * Unified marketplace agents endpoint with query string controls
 */
export const getMarketplaceAgents = (params: {
  requiredPermission: number;
  category?: string | string[];
  search?: string;
  limit?: number;
  page?: number;
  cursor?: string;
  promoted?: 0 | 1;
  official?: 0 | 1;
  marketplace?: 0 | 1;
}): Promise<a.AgentListResponse> => {
  return request.get(
    endpoints.agents({
      // path: 'marketplace',
      options: params,
    }),
  );
};

/* Tools */

export const getAvailableAgentTools = (): Promise<s.TPlugin[]> => {
  return request.get(
    endpoints.agents({
      path: 'tools',
    }),
  );
};

/* Actions */

export const updateAgentAction = (
  data: m.UpdateAgentActionVariables,
): Promise<m.UpdateAgentActionResponse> => {
  const { agent_id, ...body } = data;
  return request.post(
    endpoints.agents({
      path: `actions/${agent_id}`,
    }),
    body,
  );
};

export const deleteAgentAction = async ({
  agent_id,
  action_id,
}: m.DeleteAgentActionVariables): Promise<void> =>
  request.delete(
    endpoints.agents({
      path: `actions/${agent_id}/${action_id}`,
    }),
  );

/**
 * MCP Servers
 */

/**
 *
 * Ensure and List loaded mcp server configs from the cache Enriched with effective permissions.
 */
export const getMCPServers = async (): Promise<mcp.MCPServersListResponse> => {
  return request.get(endpoints.mcp.servers);
};

/**
 * Get a single MCP server by ID
 */
export const getMCPServer = async (serverName: string): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.get(endpoints.mcpServer(serverName));
};

/**
 * Create a new MCP server
 */
export const createMCPServer = async (
  data: mcp.MCPServerCreateParams,
): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.post(endpoints.mcp.servers, data);
};

/**
 * Update an existing MCP server
 */
export const updateMCPServer = async (
  serverName: string,
  data: mcp.MCPServerUpdateParams,
): Promise<mcp.MCPServerDBObjectResponse> => {
  return request.patch(endpoints.mcpServer(serverName), data);
};

/**
 * Delete an MCP server
 */
export const deleteMCPServer = async (serverName: string): Promise<{ success: boolean }> => {
  return request.delete(endpoints.mcpServer(serverName));
};

/**
 * Imports a conversations file.
 *
 * @param data - The FormData containing the file to import.
 * @returns A Promise that resolves to the import start response.
 */
export const importConversationsFile = (data: FormData): Promise<t.TImportResponse> => {
  return request.postMultiPart(endpoints.importConversation(), data);
};

export const uploadAvatar = (data: FormData): Promise<f.AvatarUploadResponse> => {
  return request.postMultiPart(endpoints.avatar(), data);
};

export const uploadAssistantAvatar = (data: m.AssistantAvatarVariables): Promise<a.Assistant> => {
  return request.postMultiPart(
    endpoints.assistants({
      isAvatar: true,
      path: `${data.assistant_id}/avatar`,
      options: { model: data.model, endpoint: data.endpoint },
      version: data.version,
    }),
    data.formData,
  );
};

export const uploadAgentAvatar = (data: m.AgentAvatarVariables): Promise<a.Agent> => {
  return request.postMultiPart(
    `${endpoints.images()}/agents/${data.agent_id}/avatar`,
    data.formData,
  );
};

export const getFileDownload = async (userId: string, file_id: string): Promise<AxiosResponse> => {
  return request.getResponse(`${endpoints.files()}/download/${userId}/${file_id}`, {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const getResearchRunExport = async (
  runId: string,
  format: string,
): Promise<AxiosResponse> => {
  return request.getResponse(endpoints.researchRunExport(runId, format), {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const createDeepResearchClarification = async (
  payload: t.TDeepResearchClarificationRequest,
): Promise<t.TDeepResearchClarificationResponse> => {
  return request.post(endpoints.researchClarification(), payload);
};

export const getFileDownloadURL = async (
  userId: string,
  file_id: string,
): Promise<f.FileDownloadURLResponse> => {
  return request.get(`${endpoints.files()}/download-url/${userId}/${file_id}`);
};

export const getCodeOutputDownload = async (url: string): Promise<AxiosResponse> => {
  return request.getResponse(url, {
    responseType: 'blob',
    headers: {
      Accept: 'application/octet-stream',
    },
  });
};

export const deleteFiles = async (payload: {
  files: f.BatchFile[];
  agent_id?: string;
  assistant_id?: string;
  tool_resource?: a.EToolResources;
}): Promise<f.DeleteFilesResponse> =>
  request.deleteWithOptions(endpoints.files(), {
    data: payload,
  });

/* Speech */

export const speechToText = (data: FormData): Promise<f.SpeechToTextResponse> => {
  return request.postMultiPart(endpoints.speechToText(), data);
};

export const textToSpeech = (data: FormData): Promise<ArrayBuffer> => {
  return request.postTTS(endpoints.textToSpeechManual(), data);
};

export const getVoices = (): Promise<f.VoiceResponse> => {
  return request.get(endpoints.textToSpeechVoices());
};

export const getCustomConfigSpeech = (): Promise<t.TCustomConfigSpeechResponse> => {
  return request.get(endpoints.getCustomConfigSpeech());
};

/* conversations */

export function duplicateConversation(
  payload: t.TDuplicateConvoRequest,
): Promise<t.TDuplicateConvoResponse> {
  return request.post(endpoints.duplicateConversation(), payload);
}

export function forkConversation(payload: t.TForkConvoRequest): Promise<t.TForkConvoResponse> {
  return request.post(endpoints.forkConversation(), payload);
}

export function deleteConversation(payload: t.TDeleteConversationRequest) {
  return request.deleteWithOptions(endpoints.deleteConversation(), { data: { arg: payload } });
}

export function clearAllConversations(): Promise<unknown> {
  return request.delete(endpoints.deleteAllConversation());
}

export const listConversations = (
  params?: q.ConversationListParams,
): Promise<q.ConversationListResponse> => {
  return request.get(endpoints.conversations(params ?? {}));
};

export function getConversations(cursor: string): Promise<t.TGetConversationsResponse> {
  return request.get(endpoints.conversations({ cursor }));
}

export function getConversationById(id: string): Promise<s.TConversation> {
  return request.get(endpoints.conversationById(id));
}

export function updateConversation(
  payload: t.TUpdateConversationRequest,
): Promise<t.TUpdateConversationResponse> {
  return request.post(endpoints.updateConversation(), { arg: payload });
}

export function listProjects(params?: q.ProjectListParams): Promise<q.ProjectListResponse> {
  return request.get(endpoints.projects(params ?? {}));
}

export function createProject(payload: m.TCreateChatProjectRequest): Promise<t.TChatProject> {
  return request.post(endpoints.projects(), payload);
}

export function getProjectById(projectId: string): Promise<t.TChatProject> {
  return request.get(endpoints.projectById(projectId));
}

export function updateProject(payload: m.TUpdateChatProjectRequest): Promise<t.TChatProject> {
  const { projectId, ...data } = payload;
  return request.patch(endpoints.projectById(projectId), data);
}

export function deleteProject(projectId: string): Promise<m.TDeleteChatProjectResponse> {
  return request.delete(endpoints.projectById(projectId));
}

export function assignConversationToProject(
  payload: m.TAssignConversationToProjectRequest,
): Promise<m.TAssignConversationToProjectResponse> {
  const { conversationId, projectId } = payload;
  return request.put(endpoints.projectConversation(conversationId), { projectId });
}

export function archiveConversation(
  payload: t.TArchiveConversationRequest,
): Promise<t.TArchiveConversationResponse> {
  return request.post(endpoints.archiveConversation(), { arg: payload });
}

export function genTitle(payload: m.TGenTitleRequest): Promise<m.TGenTitleResponse> {
  return request.get(endpoints.genTitle(payload.conversationId));
}

export const listMessages = (params?: q.MessagesListParams): Promise<q.MessagesListResponse> => {
  return request.get(endpoints.messages(params ?? {}));
};

export function updateMessage(payload: t.TUpdateMessageRequest): Promise<unknown> {
  const { conversationId, messageId, text } = payload;
  if (!conversationId) {
    throw new Error('conversationId is required');
  }

  return request.put(endpoints.messages({ conversationId, messageId }), { text });
}

export function updateMessageContent(payload: t.TUpdateMessageContent): Promise<unknown> {
  const { conversationId, messageId, index, text } = payload;
  if (!conversationId) {
    throw new Error('conversationId is required');
  }

  return request.put(endpoints.messages({ conversationId, messageId }), { text, index });
}

export const editArtifact = async ({
  messageId,
  ...params
}: m.TEditArtifactRequest): Promise<m.TEditArtifactResponse> => {
  return request.post(endpoints.messagesArtifacts(messageId), params);
};

export const branchMessage = async (
  payload: m.TBranchMessageRequest,
): Promise<m.TBranchMessageResponse> => {
  return request.post(endpoints.messagesBranch(), payload);
};

export function getMessagesByConvoId(conversationId: string): Promise<s.TMessage[]> {
  if (
    conversationId === config.Constants.NEW_CONVO ||
    conversationId === config.Constants.PENDING_CONVO
  ) {
    return Promise.resolve([]);
  }
  return request.get(endpoints.messages({ conversationId }));
}

export function getPrompt(id: string): Promise<{ prompt: t.TPrompt }> {
  return request.get(endpoints.getPrompt(id));
}

export function getPrompts(filter: t.TPromptsWithFilterRequest): Promise<t.TPrompt[]> {
  return request.get(endpoints.getPromptsWithFilters(filter));
}

export function getAllPromptGroups(): Promise<q.AllPromptGroupsResponse> {
  return request.get(endpoints.getAllPromptGroups());
}

export function getPromptGroups(
  filter: t.TPromptGroupsWithFilterRequest,
): Promise<t.PromptGroupListResponse> {
  return request.get(endpoints.getPromptGroupsWithFilters(filter));
}

export function getPromptGroup(id: string): Promise<t.TPromptGroup> {
  return request.get(endpoints.getPromptGroup(id));
}

export function createPrompt(payload: t.TCreatePrompt): Promise<t.TCreatePromptResponse> {
  return request.post(endpoints.postPrompt(), payload);
}

export function addPromptToGroup(
  groupId: string,
  payload: t.TCreatePrompt,
): Promise<t.TCreatePromptResponse> {
  return request.post(endpoints.addPromptToGroup(groupId), payload);
}

export function updatePromptGroup(
  variables: t.TUpdatePromptGroupVariables,
): Promise<t.TUpdatePromptGroupResponse> {
  return request.patch(endpoints.updatePromptGroup(variables.id), variables.payload);
}

export function recordPromptGroupUsage(groupId: string): Promise<{ numberOfGenerations: number }> {
  return request.post(endpoints.recordPromptGroupUsage(groupId));
}

export function deletePrompt(payload: t.TDeletePromptVariables): Promise<t.TDeletePromptResponse> {
  return request.delete(endpoints.deletePrompt(payload));
}

export function makePromptProduction(id: string): Promise<t.TMakePromptProductionResponse> {
  return request.patch(endpoints.updatePromptTag(id));
}

export function updatePromptLabels(
  variables: t.TUpdatePromptLabelsRequest,
): Promise<t.TUpdatePromptLabelsResponse> {
  return request.patch(endpoints.updatePromptLabels(variables.id), variables.payload);
}

export function deletePromptGroup(id: string): Promise<t.TDeletePromptGroupResponse> {
  return request.delete(endpoints.deletePromptGroup(id));
}

export function getCategories(): Promise<t.TGetCategoriesResponse> {
  return request.get(endpoints.getCategories());
}

export function getRandomPrompts(
  variables: t.TGetRandomPromptsRequest,
): Promise<t.TGetRandomPromptsResponse> {
  return request.get(endpoints.getRandomPrompts(variables.limit, variables.skip));
}

/* Skills */

export function listSkills(params?: sk.TSkillListRequest): Promise<sk.TSkillListResponse> {
  return request.get(endpoints.listSkillsWithFilters(params ?? {}));
}

export function getSkill(id: string): Promise<sk.TSkill> {
  return request.get(endpoints.getSkill(id));
}

export function createSkill(payload: sk.TCreateSkill): Promise<sk.TSkill> {
  return request.post(endpoints.skills(), payload);
}

export function updateSkill(variables: sk.TUpdateSkillVariables): Promise<sk.TUpdateSkillResponse> {
  return request.patch(endpoints.getSkill(variables.id), {
    expectedVersion: variables.expectedVersion,
    ...variables.payload,
  });
}

export function deleteSkill(id: string): Promise<sk.TDeleteSkillResponse> {
  return request.delete(endpoints.getSkill(id));
}

export function listSkillFiles(skillId: string): Promise<sk.TListSkillFilesResponse> {
  return request.get(endpoints.skillFiles(skillId));
}

export function uploadSkillFile(skillId: string, formData: FormData): Promise<sk.TSkillFile> {
  return request.postMultiPart(endpoints.skillFiles(skillId), formData);
}

/**
 * Import a skill from a .md, .zip, or .skill file. The backend extracts the
 * archive, creates the skill from SKILL.md, and persists all additional files.
 * Single HTTP request — no client-side zip processing needed.
 */
export function importSkill(formData: FormData): Promise<sk.TSkill> {
  return request.postMultiPart(endpoints.importSkill(), formData);
}

export function getSkillFileContent(
  skillId: string,
  relativePath: string,
): Promise<sk.TSkillFileContentResponse> {
  return request.get(endpoints.skillFile(skillId, relativePath));
}

export function deleteSkillFile(
  skillId: string,
  relativePath: string,
): Promise<sk.TDeleteSkillFileResponse> {
  return request.delete(endpoints.skillFile(skillId, relativePath));
}

/* -------------------------------------------------------------------------- */
/* Skill Tree (nodes) — phase 2 backend                                       */
/* -------------------------------------------------------------------------- */
/* These were introduced by the original UI PR and are shipped as stubs in    */
/* phase 1 so the tree UI compiles. Each resolves with empty/no-op data until */
/* the backend persists a folder hierarchy. The call surface matches what the */
/* tree hooks expect so wiring real endpoints later is a one-line swap.       */

export const getSkillTree = (_skillId: string): Promise<t.TSkillTreeResponse> => {
  return Promise.resolve({ nodes: [] });
};

export const createSkillNode = (
  skillId: string,
  data: FormData | t.TCreateSkillNodeRequest,
): Promise<t.TSkillNode> => {
  const name = data instanceof FormData ? (data.get('name') as string) || 'untitled' : data.name;
  const type = data instanceof FormData ? 'file' : data.type;
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: `pending-${now}`,
    skillId,
    parentId: null,
    type,
    name,
    order: 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

export const updateSkillNode = (variables: {
  skillId: string;
  nodeId: string;
  data: t.TUpdateSkillNodeRequest;
}): Promise<t.TSkillNode> => {
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: variables.nodeId,
    skillId: variables.skillId,
    parentId: variables.data.parentId ?? null,
    type: 'file',
    name: variables.data.name ?? '',
    order: variables.data.order ?? 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

export const deleteSkillNode = (_variables: { skillId: string; nodeId: string }): Promise<void> => {
  return Promise.resolve();
};

export const getSkillNodeContent = (_variables: {
  skillId: string;
  nodeId: string;
}): Promise<{ content: string; mimeType: string }> => {
  return Promise.resolve({ content: '', mimeType: 'text/plain' });
};

export const updateSkillNodeContent = (variables: {
  skillId: string;
  nodeId: string;
  content: string;
}): Promise<t.TSkillNode> => {
  const now = new Date().toISOString();
  return Promise.resolve({
    _id: variables.nodeId,
    skillId: variables.skillId,
    parentId: null,
    type: 'file',
    name: '',
    order: 0,
    author: '',
    createdAt: now,
    updatedAt: now,
  });
};

/* Roles */
export function listRoles(): Promise<q.ListRolesResponse> {
  return request.get(`${endpoints.roles()}?limit=200`);
}

export function getRole(roleName: string): Promise<r.TRole> {
  return request.get(endpoints.getRole(roleName));
}

export function updatePromptPermissions(
  variables: m.UpdatePromptPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updatePromptPermissions(variables.roleName), variables.updates);
}

export function updateAgentPermissions(
  variables: m.UpdateAgentPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateAgentPermissions(variables.roleName), variables.updates);
}

export function updateMemoryPermissions(
  variables: m.UpdateMemoryPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMemoryPermissions(variables.roleName), variables.updates);
}

export function updatePeoplePickerPermissions(
  variables: m.UpdatePeoplePickerPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(
    endpoints.updatePeoplePickerPermissions(variables.roleName),
    variables.updates,
  );
}

export function updateMCPServersPermissions(
  variables: m.UpdateMCPServersPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMCPServersPermissions(variables.roleName), variables.updates);
}

export function updateRemoteAgentsPermissions(
  variables: m.UpdateRemoteAgentsPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(
    endpoints.updateRemoteAgentsPermissions(variables.roleName),
    variables.updates,
  );
}

export function updateMarketplacePermissions(
  variables: m.UpdateMarketplacePermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateMarketplacePermissions(variables.roleName), variables.updates);
}

export function updateSkillPermissions(
  variables: m.UpdateSkillPermVars,
): Promise<m.UpdatePermResponse> {
  return request.put(endpoints.updateSkillPermissions(variables.roleName), variables.updates);
}

/* Tags */
export function getConversationTags(): Promise<t.TConversationTagsResponse> {
  return request.get(endpoints.conversationTags());
}

export function createConversationTag(
  payload: t.TConversationTagRequest,
): Promise<t.TConversationTagResponse> {
  return request.post(endpoints.conversationTags(), payload);
}

export function updateConversationTag(
  tag: string,
  payload: t.TConversationTagRequest,
): Promise<t.TConversationTagResponse> {
  return request.put(endpoints.conversationTags(tag), payload);
}
export function deleteConversationTag(tag: string): Promise<t.TConversationTagResponse> {
  return request.delete(endpoints.conversationTags(tag));
}

export function addTagToConversation(
  conversationId: string,
  payload: t.TTagConversationRequest,
): Promise<t.TTagConversationResponse> {
  return request.put(endpoints.addTagToConversation(conversationId), payload);
}
export function rebuildConversationTags(): Promise<t.TConversationTagsResponse> {
  return request.post(endpoints.conversationTags('rebuild'));
}

export function healthCheck(): Promise<string> {
  return request.get(endpoints.health());
}

export function getUserTerms(): Promise<t.TUserTermsResponse> {
  return request.get(endpoints.userTerms());
}

export function acceptTerms(): Promise<t.TAcceptTermsResponse> {
  return request.post(endpoints.acceptUserTerms());
}

export function getBanner(): Promise<t.TBannerResponse> {
  return request.get(endpoints.banner());
}

export function updateFeedback(
  conversationId: string,
  messageId: string,
  payload: t.TUpdateFeedbackRequest,
): Promise<t.TUpdateFeedbackResponse> {
  return request.put(endpoints.feedback(conversationId, messageId), payload);
}

// 2FA
export function enableTwoFactor(payload?: t.TEnable2FARequest): Promise<t.TEnable2FAResponse> {
  return request.post(endpoints.enableTwoFactor(), payload);
}

export function verifyTwoFactor(payload: t.TVerify2FARequest): Promise<t.TVerify2FAResponse> {
  return request.post(endpoints.verifyTwoFactor(), payload);
}

export function confirmTwoFactor(payload: t.TVerify2FARequest): Promise<t.TVerify2FAResponse> {
  return request.post(endpoints.confirmTwoFactor(), payload);
}

export function disableTwoFactor(payload?: t.TDisable2FARequest): Promise<t.TDisable2FAResponse> {
  return request.post(endpoints.disableTwoFactor(), payload);
}

export function regenerateBackupCodes(
  payload?: t.TRegenerateBackupCodesRequest,
): Promise<t.TRegenerateBackupCodesResponse> {
  return request.post(endpoints.regenerateBackupCodes(), payload);
}

export function verifyTwoFactorTemp(
  payload: t.TVerify2FATempRequest,
): Promise<t.TVerify2FATempResponse> {
  return request.post(endpoints.verifyTwoFactorTemp(), payload);
}

/* Memories */
export const getMemories = (): Promise<q.MemoriesResponse> => {
  return request.get(endpoints.memories());
};

export const deleteMemory = (key: string): Promise<void> => {
  return request.delete(endpoints.memory(key));
};

export const updateMemory = (
  key: string,
  value: string,
  originalKey?: string,
): Promise<q.TUserMemory> => {
  return request.patch(endpoints.memory(originalKey || key), { key, value });
};

export const updateMemoryPreferences = (preferences: {
  memories: boolean;
}): Promise<{ updated: boolean; preferences: { memories: boolean } }> => {
  return request.patch(endpoints.memoryPreferences(), preferences);
};

export const createMemory = (data: {
  key: string;
  value: string;
}): Promise<{ created: boolean; memory: q.TUserMemory }> => {
  return request.post(endpoints.memories(), data);
};

export function searchPrincipals(
  params: q.PrincipalSearchParams,
): Promise<q.PrincipalSearchResponse> {
  return request.get(endpoints.searchPrincipals(params));
}

export function getAccessRoles(
  resourceType: permissions.ResourceType,
): Promise<q.AccessRolesResponse> {
  return request.get(endpoints.getAccessRoles(resourceType));
}

export function getResourcePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
): Promise<permissions.TGetResourcePermissionsResponse> {
  return request.get(endpoints.getResourcePermissions(resourceType, resourceId));
}

export function updateResourcePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
  data: permissions.TUpdateResourcePermissionsRequest,
): Promise<permissions.TUpdateResourcePermissionsResponse> {
  return request.put(endpoints.updateResourcePermissions(resourceType, resourceId), data);
}

export function getEffectivePermissions(
  resourceType: permissions.ResourceType,
  resourceId: string,
): Promise<permissions.TEffectivePermissionsResponse> {
  return request.get(endpoints.getEffectivePermissions(resourceType, resourceId));
}

export function getAllEffectivePermissions(
  resourceType: permissions.ResourceType,
): Promise<permissions.TAllEffectivePermissionsResponse> {
  return request.get(endpoints.getAllEffectivePermissions(resourceType));
}

// SharePoint Graph API Token
export function getGraphApiToken(params: q.GraphTokenParams): Promise<q.GraphTokenResponse> {
  return request.get(endpoints.graphToken(params.scopes));
}

export function getDomainServerBaseUrl(): string {
  return `${endpoints.apiBaseUrl()}/api`;
}

/* Command Center */
export const getCommandCenter = (date: string): Promise<CommandCenterResponse> =>
  request.get(endpoints.commandCenter(date), { timeout: 15_000 });

export const updateCommandCenterPreferences = (
  preferences: CommandCenterPreferences,
): Promise<CommandCenterPreferences> =>
  request.put(endpoints.commandCenterPreferences(), preferences);

export const resetCommandCenterPreferences = (): Promise<CommandCenterPreferences> =>
  request.post(endpoints.commandCenterPreferencesReset());

export const createCommandCenterAction = (
  action: CommandCenterActionCreate,
): Promise<CommandCenterAction> => request.post(endpoints.commandCenterActions(), action);

export const updateCommandCenterAction = (
  id: string,
  patch: CommandCenterActionPatch,
): Promise<CommandCenterAction> => request.patch(endpoints.commandCenterAction(id), patch);

export const refreshCommandCenterDaily = (
  date: string,
): Promise<{ id: string; status: CommandCenterJobStatus }> =>
  request.post(endpoints.commandCenterDailyRefresh(), { date });

export const refreshCommandCenterCalendar = (date: string): Promise<CommandCenterResponse> =>
  request.post(endpoints.commandCenterCalendarRefresh(), { date });

export const getCommandCenterCalendarSources = (
  date: string,
): Promise<CommandCenterCalendarSource[]> =>
  request.get(endpoints.commandCenterCalendarSources(date));

export const getCommandCenterJob = (id: string): Promise<CommandCenterJobResponse> =>
  request.get(endpoints.commandCenterJob(id));

export const getCommandCenterBrief = (
  date: string,
  language: 'en' | 'fr',
): Promise<CommandCenterBriefResponse> =>
  request.post(endpoints.commandCenterBrief(), { date, language });

export const disconnectCommandCenterM365 = (): Promise<void> =>
  request.delete(endpoints.commandCenterM365Connection());

/* Active Jobs */
export interface ActiveJobsResponse {
  activeJobIds: string[];
}

export const getActiveJobs = (): Promise<ActiveJobsResponse> => {
  return request.get(endpoints.activeJobs());
};

export async function getUsageEmailPreference(): Promise<UsageEmailPreference> {
  return usageEmailPreferenceSchema.parse(await request.get(endpoints.usageEmailPreference()));
}
export async function updateUsageEmailPreference(
  preference: UsageEmailPreference,
): Promise<UsageEmailPreference> {
  return usageEmailPreferenceSchema.parse(
    await request.patch(endpoints.usageEmailPreference(), preference),
  );
}
export async function unsubscribeUsageEmail(token: string): Promise<UsageEmailPreference> {
  return usageEmailPreferenceSchema.parse(
    await request.post(endpoints.usageEmailUnsubscribe(), { token }),
  );
}

export async function prepareNotificationMedia(): Promise<{ ready: boolean }> {
  return z
    .object({ ready: z.literal(true) })
    .parse(await request.post(endpoints.notificationMediaSession()));
}
export async function uploadNotificationMedia(
  notificationId: string,
  formData: FormData,
  signal?: AbortSignal,
  onProgress?: (percentage: number) => void,
) {
  const response = await request.postMultiPart(
    endpoints.notificationMediaUpload(notificationId),
    formData,
    {
      signal,
      onUploadProgress: (event) => {
        if (event.total) {
          onProgress?.(Math.round((event.loaded * 100) / event.total));
        }
      },
    },
  );
  return z.object({ file: notificationFileSchema }).parse(response);
}
export function getAutomaticRelease(): Promise<AutomaticReleaseResponse> {
  return request.get(endpoints.automaticRelease());
}
export function claimAutomaticRelease(
  notificationId: string,
): Promise<AutomaticReleaseClaimResponse> {
  return request.post(endpoints.automaticReleaseClaim(), { notificationId });
}
export function renewAutomaticRelease(leaseToken: string): Promise<{ renewed: boolean }> {
  return request.put(endpoints.automaticReleaseClaim(), { leaseToken });
}
export function releaseAutomaticRelease(leaseToken: string): Promise<{ released: boolean }> {
  return request.delete(endpoints.automaticReleaseClaimToken(leaseToken));
}
export function acknowledgeRelease(notificationId: string): Promise<{ acknowledged: boolean }> {
  return request.post(endpoints.acknowledgeRelease(notificationId));
}

export async function getNotificationCapabilities() {
  return notificationCapabilitiesSchema.parse(
    await request.get(endpoints.notificationCapabilities()),
  );
}

export function deleteNotificationMedia(
  notificationId: string,
  fileId: string,
): Promise<{ removed: boolean }> {
  return request.delete(endpoints.notificationMediaDelete(notificationId, fileId));
}
