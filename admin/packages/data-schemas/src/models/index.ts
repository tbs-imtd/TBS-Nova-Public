import { createUsageEmailUnsubscribeModel } from './usageEmailUnsubscribe';
import { createUserModel } from './user';
import { createTokenModel } from './token';
import { createSessionModel } from './session';
import { createBalanceModel } from './balance';
import { createMonthlyUsageModel } from './monthlyUsage';
import { createUsageResetLogModel } from './usageResetLog';
import { createModelBillingConfigModel } from './modelBillingConfig';
import { createConversationModel } from './convo';
import { createMessageModel } from './message';
import { createAgentModel } from './agent';
import { createAgentUsageModel } from './agentUsage';
import { createServiceUsageEventModel } from './serviceUsageEvent';
import { createAgentApiKeyModel } from './agentApiKey';
import { createAgentCategoryModel } from './agentCategory';
import { createMCPServerModel } from './mcpServer';
import { createRoleModel } from './role';
import { createActionModel } from './action';
import { createAssistantModel } from './assistant';
import { createFileModel } from './file';
import { createBannerModel } from './banner';
import { createProjectModel } from './project';
import { createNotificationModel } from './notification';
import { createNotificationReadModel } from './notificationRead';
import { createKeyModel } from './key';
import { createPluginAuthModel } from './pluginAuth';
import { createTransactionModel } from './transaction';
import { createPresetModel } from './preset';
import { createPromptModel } from './prompt';
import { createPromptGroupModel } from './promptGroup';
import { createSkillModel } from './skill';
import { createSkillFileModel } from './skillFile';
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
import { createAdminEmailModel } from './adminEmail';
import {
  createAdminUsageEmailSettingsModel,
  createAdminUsageEmailDeliveryModel,
} from './adminUsageEmail';

/**
 * Creates all database models for all collections
 */
export function createModels(mongoose: typeof import('mongoose')) {
  return {
    User: createUserModel(mongoose),
    UsageEmailUnsubscribe: createUsageEmailUnsubscribeModel(mongoose),
    Token: createTokenModel(mongoose),
    Session: createSessionModel(mongoose),
    Balance: createBalanceModel(mongoose),
    MonthlyUsage: createMonthlyUsageModel(mongoose),
    UsageResetLog: createUsageResetLogModel(mongoose),
    ModelBillingConfig: createModelBillingConfigModel(mongoose),
    Conversation: createConversationModel(mongoose),
    Message: createMessageModel(mongoose),
    Agent: createAgentModel(mongoose),
    AgentUsage: createAgentUsageModel(mongoose),
    ServiceUsageEvent: createServiceUsageEventModel(mongoose),
    AgentApiKey: createAgentApiKeyModel(mongoose),
    AgentCategory: createAgentCategoryModel(mongoose),
    MCPServer: createMCPServerModel(mongoose),
    Role: createRoleModel(mongoose),
    Action: createActionModel(mongoose),
    Assistant: createAssistantModel(mongoose),
    File: createFileModel(mongoose),
    Banner: createBannerModel(mongoose),
    Notification: createNotificationModel(mongoose),
    NotificationRead: createNotificationReadModel(mongoose),
    Project: createProjectModel(mongoose),
    Key: createKeyModel(mongoose),
    PluginAuth: createPluginAuthModel(mongoose),
    Transaction: createTransactionModel(mongoose),
    Preset: createPresetModel(mongoose),
    Prompt: createPromptModel(mongoose),
    PromptGroup: createPromptGroupModel(mongoose),
    Skill: createSkillModel(mongoose),
    SkillFile: createSkillFileModel(mongoose),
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
    AdminEmail: createAdminEmailModel(mongoose),
    AdminUsageEmailSettings: createAdminUsageEmailSettingsModel(mongoose),
    AdminUsageEmailDelivery: createAdminUsageEmailDeliveryModel(mongoose),
  };
}
