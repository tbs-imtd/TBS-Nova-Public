import { createElement } from 'react';
import { BarChart3, Info, MessageSquare } from 'lucide-react';
import { SettingsTabValues } from 'librechat-data-provider';
import { DataIcon, GearIcon, PersonalizationIcon, SpeechIcon, UserIcon } from '@librechat/client';
import type { ComponentType, ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';

export type SettingsTab =
  | SettingsTabValues.GENERAL
  | SettingsTabValues.CHAT
  | SettingsTabValues.SPEECH
  | SettingsTabValues.PERSONALIZATION
  | SettingsTabValues.DATA
  | SettingsTabValues.BALANCE
  | SettingsTabValues.ACCOUNT
  | SettingsTabValues.ABOUT;

export type SettingsGroupId = 'experience' | 'activity' | 'account';

export type SectionId =
  | 'appearance'
  | 'layout'
  | 'accessibility'
  | 'sending'
  | 'commands'
  | 'messages'
  | 'conversations'
  | 'prompts'
  | 'stt'
  | 'tts'
  | 'personalization'
  | 'memory'
  | 'data'
  | 'apiKeys'
  | 'danger'
  | 'profile'
  | 'notifications'
  | 'security'
  | 'billing'
  | 'usage'
  | 'about';

export interface SettingsContextValue {
  balanceEnabled: boolean;
  hasAnyPersonalizationFeature: boolean;
  hasMemoryOptOut: boolean;
  hasRemoteAgents: boolean;
  hasUserProvidedEndpoints: boolean;
  hasMultiConvo: boolean;
  hasPrompts: boolean;
  hasSkills: boolean;
  isLocalProvider: boolean;
  twoFactorEnabled: boolean;
  allowAccountDeletion: boolean;
  aboutEnabled: boolean;
  engineTTS: string;
}

export interface SettingEntry {
  id: string;
  tab: SettingsTab;
  section: SectionId;
  labelKey: TranslationKeys;
  keywords?: string[];
  Component: ComponentType;
  show?: (ctx: SettingsContextValue) => boolean;
}

export interface SectionMeta {
  id: SectionId;
  labelKey: TranslationKeys;
  danger?: boolean;
}

export interface TabMeta {
  id: SettingsTab;
  group: SettingsGroupId;
  labelKey: TranslationKeys;
  descriptionKey: TranslationKeys;
  icon: ReactNode;
  sections: SectionMeta[];
  show?: (ctx: SettingsContextValue) => boolean;
}

export const TAB_GROUPS: { id: SettingsGroupId; labelKey: TranslationKeys }[] = [
  { id: 'experience', labelKey: 'com_ui_settings_group_experience' },
  { id: 'activity', labelKey: 'com_ui_settings_group_activity' },
  { id: 'account', labelKey: 'com_ui_settings_group_account' },
];

export const TABS: TabMeta[] = [
  {
    id: SettingsTabValues.GENERAL,
    group: 'experience',
    labelKey: 'com_nav_setting_general',
    descriptionKey: 'com_ui_settings_description_general',
    icon: createElement(GearIcon),
    sections: [
      { id: 'appearance', labelKey: 'com_ui_settings_section_appearance' },
      { id: 'layout', labelKey: 'com_ui_settings_section_layout' },
      { id: 'accessibility', labelKey: 'com_ui_settings_section_accessibility' },
    ],
  },
  {
    id: SettingsTabValues.CHAT,
    group: 'experience',
    labelKey: 'com_nav_setting_chat',
    descriptionKey: 'com_ui_settings_description_chat',
    icon: createElement(MessageSquare, { className: 'icon-sm', 'aria-hidden': true }),
    sections: [
      { id: 'sending', labelKey: 'com_ui_settings_section_sending' },
      { id: 'commands', labelKey: 'com_ui_settings_section_commands' },
      { id: 'messages', labelKey: 'com_ui_settings_section_messages' },
      { id: 'conversations', labelKey: 'com_ui_settings_section_conversations' },
      { id: 'prompts', labelKey: 'com_ui_settings_section_prompts' },
    ],
    show: () => false,
  },
  {
    id: SettingsTabValues.PERSONALIZATION,
    group: 'experience',
    labelKey: 'com_nav_setting_personalization',
    descriptionKey: 'com_ui_settings_description_personalization',
    icon: createElement(PersonalizationIcon),
    sections: [{ id: 'personalization', labelKey: 'com_ui_memory' }],
    show: (ctx) => ctx.hasAnyPersonalizationFeature,
  },
  {
    id: SettingsTabValues.SPEECH,
    group: 'experience',
    labelKey: 'com_nav_setting_speech',
    descriptionKey: 'com_ui_settings_description_speech',
    icon: createElement(SpeechIcon, { className: 'icon-sm' }),
    sections: [
      { id: 'stt', labelKey: 'com_ui_settings_section_stt' },
      { id: 'tts', labelKey: 'com_ui_settings_section_tts' },
    ],
  },
  {
    id: SettingsTabValues.DATA,
    group: 'activity',
    labelKey: 'com_nav_setting_data',
    descriptionKey: 'com_ui_settings_description_data',
    icon: createElement(DataIcon),
    sections: [
      { id: 'memory', labelKey: 'com_ui_settings_section_memory' },
      { id: 'data', labelKey: 'com_ui_settings_section_data' },
      { id: 'apiKeys', labelKey: 'com_ui_settings_section_api_keys' },
      { id: 'danger', labelKey: 'com_ui_settings_section_danger_zone', danger: true },
    ],
  },
  {
    id: SettingsTabValues.BALANCE,
    group: 'activity',
    labelKey: 'com_nav_setting_balance',
    descriptionKey: 'com_ui_settings_description_usage',
    icon: createElement(BarChart3, { className: 'icon-sm', 'aria-hidden': true }),
    sections: [{ id: 'usage', labelKey: 'com_ui_settings_section_usage_activity' }],
  },
  {
    id: SettingsTabValues.ACCOUNT,
    group: 'account',
    labelKey: 'com_nav_setting_account',
    descriptionKey: 'com_ui_settings_description_account',
    icon: createElement(UserIcon),
    sections: [
      { id: 'profile', labelKey: 'com_ui_settings_section_profile' },
      { id: 'notifications', labelKey: 'com_ui_settings_section_notifications' },
      { id: 'security', labelKey: 'com_ui_settings_section_security' },
      { id: 'billing', labelKey: 'com_ui_settings_section_billing' },
      { id: 'danger', labelKey: 'com_ui_settings_section_danger_zone', danger: true },
    ],
  },
  {
    id: SettingsTabValues.ABOUT,
    group: 'account',
    labelKey: 'com_nav_setting_about',
    descriptionKey: 'com_ui_settings_description_about',
    icon: createElement(Info, { className: 'icon-sm', 'aria-hidden': true }),
    sections: [{ id: 'about', labelKey: 'com_nav_setting_about' }],
    show: (ctx) => ctx.aboutEnabled,
  },
];
