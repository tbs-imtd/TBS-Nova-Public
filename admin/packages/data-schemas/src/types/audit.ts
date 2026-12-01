import { z } from 'zod';

export const auditCategories = [
  'admin',
  'agent',
  'auth',
  'chat',
  'error',
  'file',
  'security',
  'settings',
  'user',
] as const;

export const auditOutcomes = ['failure', 'rejected', 'success'] as const;

export const clientSettingsAuditKeys = [
  'autoScroll',
  'hideSidePanel',
  'enableUserMsgMarkdown',
  'keepScreenAwake',
  'enterToSend',
  'maximizeChatSpace',
  'chatDirection',
  'showCode',
  'hideToolCalls',
  'expandToolCalls',
  'saveDrafts',
  'showScrollButton',
  'showMessageUsageCost',
  'forkSetting',
  'splitAtTarget',
  'rememberDefaultFork',
  'showThinking',
  'saveBadgesState',
  'modelPickerMode',
  'modularChat',
  'LaTeXParsing',
  'centerFormOnLanding',
  'showFooter',
  'atCommand',
  'plusCommand',
  'slashCommand',
  'conversationMode',
  'advancedMode',
  'speechToText',
  'engineSTT',
  'languageSTT',
  'autoTranscribeAudio',
  'decibelValue',
  'autoSendText',
  'textToSpeech',
  'engineTTS',
  'voice',
  'cloudBrowserVoices',
  'languageTTS',
  'automaticPlayback',
  'playbackRate',
  'cacheTTS',
  'UsernameDisplay',
] as const;

export const auditScalarSchema = z.union([z.boolean(), z.number(), z.string().max(256), z.null()]);

export const clientSettingsAuditRequestSchema = z.object({
  settingKey: z.enum(clientSettingsAuditKeys),
  oldValue: auditScalarSchema,
  newValue: auditScalarSchema,
  settingsView: z.string().min(1).max(64),
  source: z.literal('client-local-storage'),
});

export type AuditCategory = (typeof auditCategories)[number];
export type AuditOutcome = (typeof auditOutcomes)[number];
export type ClientSettingsAuditKey = (typeof clientSettingsAuditKeys)[number];
export type ClientSettingsAuditRequest = z.infer<typeof clientSettingsAuditRequestSchema>;

export type AuditActor = {
  actorId: string;
  actorRole: string;
  authProvider?: string | null;
};

export type ChatAuditMetadata = {
  conversationId?: string;
  userMessageId?: string;
  responseMessageId?: string;
  endpoint?: string;
  model?: string;
  agentId?: string;
  assistantId?: string;
  classification?: string;
  inputTokens?: number;
  outputTokens?: number;
  filesAttached?: boolean;
  fileCount?: number;
  totalFileBytes?: number;
  fileTypes?: string[];
  fileClassifications?: string[];
};

export type FileAuditMetadata = {
  fileId?: string;
  bytes?: number;
  type?: string;
  source?: string;
  detectedClassification?: string;
  chatClassification?: string;
  classificationSourceKey?: string;
  classificationRawValue?: string;
  classificationPolicyId?: string;
  classificationAccess?: boolean;
  msipLabelGuid?: string;
  msipLabelName?: string;
  msipLabelEnabled?: boolean;
  unrecognizedLabel?: boolean;
  contextSurface?: string;
};

export type AdminAuditMetadata = {
  action?: string;
  resourceType?: string;
  resourceId?: string;
  changedFields?: string[];
  changedValues?: Record<
    string,
    boolean | number | string | null | (boolean | number | string | null)[]
  >;
};

export type AuditEventName =
  | 'audit.admin.changed'
  | 'audit.admin.usage_reset'
  | 'audit.agent.action_changed'
  | 'audit.agent.changed'
  | 'audit.agent.restore'
  | 'audit.agent.soft_deleted'
  | 'audit.auth.login_succeeded'
  | 'audit.auth.logout'
  | 'audit.auth.two_factor_confirmed'
  | 'audit.auth.two_factor_disabled'
  | 'audit.auth.two_factor_enabled'
  | 'audit.auth.backup_codes_regenerated'
  | 'audit.chat.completed'
  | 'audit.chat.rejected'
  | 'audit.error'
  | 'audit.file.rejected'
  | 'audit.file.uploaded'
  | 'audit.security.msip_upload_blocked'
  | 'audit.user.api_key_created'
  | 'audit.user.api_key_deleted'
  | 'audit.user.favorites_updated'
  | 'audit.user.plugins_updated'
  | 'audit.user.settings_updated'
  | 'audit.user.terms_accepted';
