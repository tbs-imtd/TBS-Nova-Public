import { createUsageEmailUnsubscribeModel } from './usageEmailUnsubscribe';
import { createUserModel } from './user';
import { createGuardrailBlockModel } from './guardrailBlock';
import { createGuardrailReviewModel } from './guardrailReview';
import { installSecurityMutationAudit } from '../securityMutation';
import { createTokenModel } from './token';
import { createSessionModel } from './session';
import { createBalanceModel } from './balance';
import { createMonthlyUsageModel } from './monthlyUsage';
import { createUsageLimitAdjustmentModel } from './usageLimitAdjustment';
import { createModelBillingConfigModel } from './modelBillingConfig';
import { createModelPolicyModel } from './modelPolicy';
import { createFinOpsPolicyModel } from './finOpsPolicy';
import { createConversationModel } from './convo';
import { createMessageModel } from './message';
import { createAgentModel } from './agent';
import { createAgentUsageModel } from './agentUsage';
import { createServiceUsageEventModel } from './serviceUsageEvent';
import { createAgentApiKeyModel } from './agentApiKey';
import { createAgentCategoryModel } from './agentCategory';
import { createAuditLogModel } from './auditLog';
import { createMCPServerModel } from './mcpServer';
import { createRoleModel } from './role';
import { createActionModel } from './action';
import { createAssistantModel } from './assistant';
import { createFileModel } from './file';
import { createBannerModel } from './banner';
import { createProjectModel } from './project';
import { createChatProjectModel } from './chatProject';
import { createNotificationModel } from './notification';
import { createNotificationReleaseStateModel } from './notificationReleaseState';
import { createNotificationReadModel } from './notificationRead';
import { createOnboardingTourReceiptModel } from './onboardingTourReceipt';
import {
  createGuardrailScanWindowModel,
  createGuardrailReviewReceiptModel,
  createGuardrailContextPreparationModel,
} from './guardrailLedger';
import { createKeyModel } from './key';
import { createPluginAuthModel } from './pluginAuth';
import { createTransactionModel } from './transaction';
import { createPresetModel } from './preset';
import { createPromptModel } from './prompt';
import { createPromptGroupModel } from './promptGroup';
import { createSkillModel } from './skill';
import { createSkillFileModel } from './skillFile';
import { createSkillSyncStatusModel } from './skillSyncStatus';
import { createSkillSyncCredentialModel } from './skillSyncCredential';
import { createConversationTagModel } from './conversationTag';
import { createSharedLinkModel } from './sharedLink';
import { createToolCallModel } from './toolCall';
import { createMemoryModel } from './memory';
import { createAccessRoleModel } from './accessRole';
import { createAclEntryModel } from './aclEntry';
import { createGroupModel } from './group';
import { createSystemGrantModel } from './systemGrant';
import { createConfigModel } from './config';
import { createCommandCenterConfigModel } from './commandCenterConfig';
import { createCommandCenterModels } from './commandCenter';

/**
 * Creates all database models for all collections
 */
export function createModels(mongoose: typeof import('mongoose')) {
  installSecurityMutationAudit(mongoose);
  const commandCenterModels = createCommandCenterModels(mongoose);
  return {
    User: createUserModel(mongoose),
    GuardrailBlock: createGuardrailBlockModel(mongoose),
    GuardrailReview: createGuardrailReviewModel(mongoose),
    UsageEmailUnsubscribe: createUsageEmailUnsubscribeModel(mongoose),
    Token: createTokenModel(mongoose),
    Session: createSessionModel(mongoose),
    Balance: createBalanceModel(mongoose),
    MonthlyUsage: createMonthlyUsageModel(mongoose),
    UsageLimitAdjustment: createUsageLimitAdjustmentModel(mongoose),
    ModelBillingConfig: createModelBillingConfigModel(mongoose),
    ModelPolicy: createModelPolicyModel(mongoose),
    FinOpsPolicy: createFinOpsPolicyModel(mongoose),
    Conversation: createConversationModel(mongoose),
    Message: createMessageModel(mongoose),
    Agent: createAgentModel(mongoose),
    AgentUsage: createAgentUsageModel(mongoose),
    ServiceUsageEvent: createServiceUsageEventModel(mongoose),
    AgentApiKey: createAgentApiKeyModel(mongoose),
    AgentCategory: createAgentCategoryModel(mongoose),
    AuditLog: createAuditLogModel(mongoose),
    MCPServer: createMCPServerModel(mongoose),
    Role: createRoleModel(mongoose),
    Action: createActionModel(mongoose),
    Assistant: createAssistantModel(mongoose),
    File: createFileModel(mongoose),
    Banner: createBannerModel(mongoose),
    Notification: createNotificationModel(mongoose),
    NotificationReleaseState: createNotificationReleaseStateModel(mongoose),
    NotificationRead: createNotificationReadModel(mongoose),
    OnboardingTourReceipt: createOnboardingTourReceiptModel(mongoose),
    GuardrailScanWindow: createGuardrailScanWindowModel(mongoose),
    GuardrailContextPreparation: createGuardrailContextPreparationModel(mongoose),
    GuardrailReviewReceipt: createGuardrailReviewReceiptModel(mongoose),
    Project: createProjectModel(mongoose),
    ChatProject: createChatProjectModel(mongoose),
    Key: createKeyModel(mongoose),
    PluginAuth: createPluginAuthModel(mongoose),
    Transaction: createTransactionModel(mongoose),
    Preset: createPresetModel(mongoose),
    Prompt: createPromptModel(mongoose),
    PromptGroup: createPromptGroupModel(mongoose),
    Skill: createSkillModel(mongoose),
    SkillFile: createSkillFileModel(mongoose),
    SkillSyncStatus: createSkillSyncStatusModel(mongoose),
    SkillSyncCredential: createSkillSyncCredentialModel(mongoose),
    ConversationTag: createConversationTagModel(mongoose),
    SharedLink: createSharedLinkModel(mongoose),
    ToolCall: createToolCallModel(mongoose),
    MemoryEntry: createMemoryModel(mongoose),
    AccessRole: createAccessRoleModel(mongoose),
    AclEntry: createAclEntryModel(mongoose),
    Group: createGroupModel(mongoose),
    SystemGrant: createSystemGrantModel(mongoose),
    Config: createConfigModel(mongoose),
    CommandCenterConfig: createCommandCenterConfigModel(mongoose),
    ...commandCenterModels,
  };
}
