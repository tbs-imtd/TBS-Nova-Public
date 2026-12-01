export const CHAT_PREFILL_STORAGE_KEY = 'nova.new-tab-chat-prefill';

export const readChatPrefill = (targetWindow: Window = window): string => {
  try {
    return targetWindow.sessionStorage.getItem(CHAT_PREFILL_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
};

export const writeChatPrefill = (targetWindow: Window, prefillText: string): boolean => {
  try {
    targetWindow.sessionStorage.setItem(CHAT_PREFILL_STORAGE_KEY, prefillText);
    return true;
  } catch {
    return false;
  }
};

export const clearChatPrefill = (targetWindow: Window = window): void => {
  try {
    targetWindow.sessionStorage.removeItem(CHAT_PREFILL_STORAGE_KEY);
  } catch {
    return;
  }
};
