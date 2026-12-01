export const clientSettingsAuditKeys = [
  'autoScroll',
  'hideSidePanel',
  'enableUserMsgMarkdown',
  'keepScreenAwake',
  'newChatSwitchToHistory',
  'enterToSend',
  'maximizeChatSpace',
  'chatDirection',
  'showCode',
  'autoExpandTools',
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
  'dollarCommand',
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

export type ClientSettingsAuditKey = (typeof clientSettingsAuditKeys)[number];

export type ClientSettingsAuditScalar = boolean | number | string | null;

export type ClientSettingsAuditRequest = {
  settingKey: ClientSettingsAuditKey;
  oldValue: ClientSettingsAuditScalar;
  newValue: ClientSettingsAuditScalar;
  settingsView: string;
  source: 'client-local-storage';
};
