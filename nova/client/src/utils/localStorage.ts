import { LocalStorageKeys, TConversation, isUUID } from 'librechat-data-provider';

const sidePanelLayoutKey = 'react-resizable-panels:layout';
const sidePanelCollapsedKey = 'react-resizable-panels:collapsed';
const sidePanelFullCollapseKey = 'fullPanelCollapse';
const sidePanelHiddenKey = 'hideSidePanel';
const sidePanelDefaultOpenMigrationKey = 'sidePanelDefaultOpenMigrated:v1';
const sidePanelResizableV4MigrationKey = 'sidePanelResizableV4Migrated:v1';
const sidePanelMinimumOpenSize = 28;

type InitialSidePanelState = {
  defaultLayout?: number[];
  defaultCollapsed: boolean;
  fullCollapse: boolean;
};

const isNumberArray = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item));

const parseStoredSidePanelLayout = (layout: string | null) => {
  if (typeof layout !== 'string') {
    return undefined;
  }

  try {
    const parsed = JSON.parse(layout) as unknown;
    return isNumberArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
};

export function getLocalStorageItems() {
  const items = {
    lastSelectedModel: localStorage.getItem(LocalStorageKeys.LAST_MODEL) ?? '',
    lastSelectedTools: localStorage.getItem(LocalStorageKeys.LAST_TOOLS) ?? '',
    lastConversationSetup: localStorage.getItem(LocalStorageKeys.LAST_CONVO_SETUP + '_0') ?? '',
  };

  const lastSelectedModel = items.lastSelectedModel
    ? (JSON.parse(items.lastSelectedModel) as Record<string, string | undefined> | null)
    : {};
  const lastSelectedTools = items.lastSelectedTools
    ? (JSON.parse(items.lastSelectedTools) as string[] | null)
    : [];
  const lastConversationSetup = items.lastConversationSetup
    ? (JSON.parse(items.lastConversationSetup) as Partial<TConversation> | null)
    : {};

  return {
    lastSelectedModel,
    lastSelectedTools,
    lastConversationSetup,
  };
}

export function clearLocalStorage(skipFirst?: boolean) {
  const keys = Object.keys(localStorage);
  keys.forEach((key) => {
    if (skipFirst === true && key.endsWith('0')) {
      return;
    }
    if (
      key.startsWith(LocalStorageKeys.LAST_MCP_) ||
      key.startsWith(LocalStorageKeys.LAST_CODE_TOGGLE_) ||
      key.startsWith(LocalStorageKeys.LAST_WEB_SEARCH_MODE_) ||
      key.startsWith(LocalStorageKeys.TEXT_DRAFT) ||
      key.startsWith(LocalStorageKeys.FILES_DRAFT) ||
      key.startsWith(LocalStorageKeys.CLASSIFICATION_DRAFT) ||
      key.startsWith(LocalStorageKeys.ASST_ID_PREFIX) ||
      key.startsWith(LocalStorageKeys.AGENT_ID_PREFIX) ||
      key.startsWith(LocalStorageKeys.LAST_CONVO_SETUP) ||
      key === LocalStorageKeys.LAST_SPEC ||
      key === LocalStorageKeys.LAST_TOOLS ||
      key === LocalStorageKeys.LAST_MODEL ||
      key === LocalStorageKeys.FILES_TO_DELETE
    ) {
      localStorage.removeItem(key);
    }
  });
}

export function getInitialSidePanelState(): InitialSidePanelState {
  const resizableLayout = localStorage.getItem(sidePanelLayoutKey);
  const hasMigratedDefaultOpen = localStorage.getItem(sidePanelDefaultOpenMigrationKey) === 'true';
  const collapsedPanels = localStorage.getItem(sidePanelCollapsedKey);
  const defaultCollapsed =
    hasMigratedDefaultOpen && typeof collapsedPanels === 'string'
      ? JSON.parse(collapsedPanels)
      : false;
  const fullCollapse = hasMigratedDefaultOpen
    ? localStorage.getItem(sidePanelFullCollapseKey) === 'true'
    : false;
  const defaultLayout = parseStoredSidePanelLayout(resizableLayout);
  const controlsPanelSize = defaultLayout?.[defaultLayout.length - 1];
  const hasCollapsedOpenLayout =
    !defaultCollapsed &&
    !fullCollapse &&
    controlsPanelSize != null &&
    controlsPanelSize < sidePanelMinimumOpenSize;

  return {
    defaultLayout: hasCollapsedOpenLayout ? undefined : defaultLayout,
    defaultCollapsed,
    fullCollapse,
  };
}

export function ensureSidePanelDefaultOpenMigration() {
  if (localStorage.getItem(sidePanelResizableV4MigrationKey) !== 'true') {
    // Clear stale layouts that persisted the right controls panel as a 0-width column.
    localStorage.removeItem(sidePanelLayoutKey);
    localStorage.setItem(sidePanelCollapsedKey, 'false');
    localStorage.setItem(sidePanelFullCollapseKey, 'false');
    localStorage.setItem(sidePanelHiddenKey, 'false');
    localStorage.setItem(sidePanelDefaultOpenMigrationKey, 'true');
    localStorage.setItem(sidePanelResizableV4MigrationKey, 'true');
    return true;
  }

  if (localStorage.getItem(sidePanelDefaultOpenMigrationKey) === 'true') {
    return false;
  }

  // Force the right sidebar open once per browser after deployment, then preserve user choice.
  localStorage.setItem(sidePanelCollapsedKey, 'false');
  localStorage.setItem(sidePanelFullCollapseKey, 'false');
  localStorage.setItem(sidePanelHiddenKey, 'false');
  localStorage.setItem(sidePanelDefaultOpenMigrationKey, 'true');
  return true;
}

export function clearConversationStorage(conversationId?: string | null) {
  if (!conversationId) {
    return;
  }
  if (!isUUID.safeParse(conversationId)?.success) {
    console.warn(
      `Conversation ID ${conversationId} is not a valid UUID. Skipping local storage cleanup.`,
    );
    return;
  }
  const keys = Object.keys(localStorage);
  keys.forEach((key) => {
    if (key.includes(conversationId)) {
      localStorage.removeItem(key);
    }
  });
}
export function clearAllConversationStorage() {
  const keys = Object.keys(localStorage);
  keys.forEach((key) => {
    if (
      key.startsWith(LocalStorageKeys.LAST_MCP_) ||
      key.startsWith(LocalStorageKeys.LAST_CODE_TOGGLE_) ||
      key.startsWith(LocalStorageKeys.LAST_WEB_SEARCH_MODE_) ||
      key.startsWith(LocalStorageKeys.TEXT_DRAFT) ||
      key.startsWith(LocalStorageKeys.FILES_DRAFT) ||
      key.startsWith(LocalStorageKeys.CLASSIFICATION_DRAFT) ||
      key.startsWith(LocalStorageKeys.ASST_ID_PREFIX) ||
      key.startsWith(LocalStorageKeys.AGENT_ID_PREFIX) ||
      key.startsWith(LocalStorageKeys.LAST_CONVO_SETUP) ||
      key === LocalStorageKeys.LAST_SPEC ||
      key === LocalStorageKeys.LAST_MODEL ||
      key === LocalStorageKeys.LAST_TOOLS
    ) {
      localStorage.removeItem(key);
    }
  });
}
