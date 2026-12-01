import { atom } from 'recoil';
import { SettingsViews, LocalStorageKeys } from 'librechat-data-provider';
import { atomWithLocalStorage, settingsViewTrackerEffect } from '~/store/utils';
import type { TOptionSettings } from '~/common';
import type { ClientSettingsAuditKey } from 'librechat-data-provider';

const auditedSetting = <T>(
  settingKey: ClientSettingsAuditKey,
  defaultValue: T,
  storageKey: string = settingKey,
) => atomWithLocalStorage(storageKey, defaultValue, { audit: { settingKey } });

// Static atoms without localStorage
const staticAtoms = {
  abortScroll: atom<boolean>({ key: 'abortScroll', default: false }),
  optionSettings: atom<TOptionSettings>({ key: 'optionSettings', default: {} }),
  currentSettingsView: atom<SettingsViews>({
    key: 'currentSettingsView',
    default: SettingsViews.default,
    effects_UNSTABLE: [settingsViewTrackerEffect()],
  }),
  showPopover: atom<boolean>({ key: 'showPopover', default: false }),
  showMemoryWizard: atom<boolean>({ key: 'showMemoryWizard', default: false }),
};

const localStorageAtoms = {
  // General settings
  autoScroll: auditedSetting('autoScroll', false),
  sidebarExpanded: atomWithLocalStorage(
    'unifiedSidebarExpanded',
    typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches ? false : true,
  ),
  hideSidePanel: auditedSetting('hideSidePanel', false),
  enableUserMsgMarkdown: auditedSetting<boolean>(
    'enableUserMsgMarkdown',
    true,
    LocalStorageKeys.ENABLE_USER_MSG_MARKDOWN,
  ),
  keepScreenAwake: auditedSetting('keepScreenAwake', true),
  newChatSwitchToHistory: auditedSetting('newChatSwitchToHistory', true),

  // Chat settings
  enterToSend: auditedSetting('enterToSend', true),
  maximizeChatSpace: auditedSetting('maximizeChatSpace', false),
  chatDirection: auditedSetting('chatDirection', 'LTR'),
  showCode: auditedSetting('showCode', true),
  // Tool-call defaults are persisted so each new message block starts from user preference.
  autoExpandTools: auditedSetting('autoExpandTools', false, LocalStorageKeys.AUTO_EXPAND_TOOLS),
  hideToolCalls: auditedSetting('hideToolCalls', false),
  expandToolCalls: auditedSetting('expandToolCalls', false),
  saveDrafts: auditedSetting('saveDrafts', true),
  showScrollButton: auditedSetting('showScrollButton', true),
  showMessageUsageCost: auditedSetting('showMessageUsageCost', true),
  forkSetting: auditedSetting('forkSetting', ''),
  splitAtTarget: auditedSetting('splitAtTarget', false),
  rememberDefaultFork: auditedSetting(
    'rememberDefaultFork',
    false,
    LocalStorageKeys.REMEMBER_FORK_OPTION,
  ),
  showThinking: auditedSetting('showThinking', false),
  // Per-browser display preference, off by default: everyone sees the total processing time, and
  // the detailed report is opt-in. Not an access control and not in the audited key allowlist.
  showProcessingDetails: atomWithLocalStorage('showProcessingDetails', false),
  saveBadgesState: auditedSetting('saveBadgesState', false),
  // Beta features settings
  modularChat: auditedSetting('modularChat', true),
  LaTeXParsing: auditedSetting('LaTeXParsing', true),
  centerFormOnLanding: auditedSetting('centerFormOnLanding', true),
  showFooter: auditedSetting('showFooter', true),

  // Commands settings
  atCommand: auditedSetting('atCommand', true),
  plusCommand: auditedSetting('plusCommand', true),
  slashCommand: auditedSetting('slashCommand', true),
  dollarCommand: auditedSetting('dollarCommand', true),

  // Speech settings
  conversationMode: auditedSetting('conversationMode', false),
  advancedMode: auditedSetting('advancedMode', false),

  speechToText: auditedSetting('speechToText', true),
  engineSTT: auditedSetting('engineSTT', 'browser'),
  languageSTT: auditedSetting('languageSTT', ''),
  autoTranscribeAudio: auditedSetting('autoTranscribeAudio', false),
  decibelValue: auditedSetting('decibelValue', -45),
  autoSendText: auditedSetting('autoSendText', -1),

  textToSpeech: auditedSetting('textToSpeech', true),
  engineTTS: auditedSetting('engineTTS', 'browser'),
  voice: auditedSetting<string | undefined>('voice', undefined),
  cloudBrowserVoices: auditedSetting('cloudBrowserVoices', false),
  languageTTS: auditedSetting('languageTTS', ''),
  automaticPlayback: auditedSetting('automaticPlayback', false),
  playbackRate: auditedSetting<number | null>('playbackRate', null),
  cacheTTS: auditedSetting('cacheTTS', true),

  // Account settings
  UsernameDisplay: auditedSetting('UsernameDisplay', true),
};

export default {
  ...staticAtoms,
  ...localStorageAtoms,
  memoryWizardState: {
    show: staticAtoms.showMemoryWizard,
  },
};
