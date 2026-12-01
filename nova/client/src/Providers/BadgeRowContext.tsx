import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { useRecoilState, useSetRecoilState } from 'recoil';
import { Tools, Constants, LocalStorageKeys, AgentCapabilities } from 'librechat-data-provider';
import type { TAgentsEndpoint, TEphemeralAgent } from 'librechat-data-provider';
import { InteractionMode } from '~/common/interaction';
import {
  getInteractionCapabilityDefaults,
  shouldEnforceModeDefault,
  shouldMigrateLegacyPreference,
  shouldRestoreModePreference,
} from '~/common/interactionCapabilities';
import {
  useMCPServerManager,
  useSearchApiKeyForm,
  useGetAgentsConfig,
  useToolToggle,
} from '~/hooks';
import { useGetStartupConfig } from '~/data-provider';
import {
  applyModelSpecEphemeralAgent,
  CLASSIFIED_M365_SERVER_NAME,
  filterProtectedBMCPServers,
  getModelSpec,
} from '~/utils';
import { getTimestampedValue, setTimestampedValue } from '~/utils/timestamps';
import store, { ephemeralAgentByConvoId } from '~/store';

function getModePreference(
  prefix: string,
  storageSuffix: string,
  migrateLegacyPreference: boolean,
): string | null {
  const currentKey = `${prefix}${storageSuffix}`;
  const currentValue = getTimestampedValue(currentKey);
  if (currentValue !== null || !migrateLegacyPreference) {
    return currentValue;
  }

  const legacyDefaults = getTimestampedValue(`${prefix}${Constants.spec_defaults_key}`);
  const legacyValue = legacyDefaults ?? getTimestampedValue(`${prefix}${Constants.NEW_CONVO}`);
  if (legacyValue !== null) {
    setTimestampedValue(currentKey, legacyValue);
  }
  return legacyValue;
}

interface BadgeRowContextType {
  conversationId?: string | null;
  storageContextKey?: string;
  agentsConfig?: TAgentsEndpoint | null;
  webSearch: ReturnType<typeof useToolToggle>;
  artifacts: ReturnType<typeof useToolToggle>;
  deepResearch: {
    toggleState: boolean;
    debouncedChange: ({ value }: { value: boolean }) => void;
  };
  codeInterpreter: ReturnType<typeof useToolToggle>;
  searchApiKeyForm: ReturnType<typeof useSearchApiKeyForm>;
  mcpServerManager: ReturnType<typeof useMCPServerManager>;
}

const BadgeRowContext = createContext<BadgeRowContextType | undefined>(undefined);

export function useBadgeRowContext() {
  return useContext(BadgeRowContext);
}

interface BadgeRowProviderProps {
  children: React.ReactNode;
  isSubmitting?: boolean;
  conversationId?: string | null;
  specName?: string | null;
  interactionMode?: InteractionMode;
  isProtectedB?: boolean;
}

export default function BadgeRowProvider({
  children,
  isSubmitting,
  conversationId,
  specName,
  interactionMode = InteractionMode.chat,
  isProtectedB = false,
}: BadgeRowProviderProps) {
  const lastContextKeyRef = useRef<string>('');
  const hasInitializedRef = useRef(false);
  const classifiedM365SelectionRef = useRef<string>('');
  const classifiedM365InitializationRef = useRef<string>('');
  const { agentsConfig } = useGetAgentsConfig();
  const { data: startupConfig } = useGetStartupConfig();
  const key = conversationId ?? Constants.NEW_CONVO;
  const isNewConvo = key === Constants.NEW_CONVO;
  const modelSpec = useMemo(
    () => getModelSpec({ specName, startupConfig }),
    [specName, startupConfig],
  );
  const webSearchAllowed = !isProtectedB && modelSpec?.webSearch !== false;
  const deepResearchAllowed = !isProtectedB && modelSpec?.deepResearch !== false;

  /**
   * Compute the storage context key for non-spec persistence:
   * - `__defaults__`: specs configured but none active → shared defaults key
   * - undefined: spec active (no persistence) or no specs configured (original behavior)
   *
   * When a spec is active, tool/MCP state is NOT persisted — the admin's spec
   * configuration is always applied fresh. Only non-spec user preferences persist.
   */
  const storageContextKey = useMemo(() => {
    if (specName || !isNewConvo) {
      return undefined;
    }
    return `${Constants.spec_defaults_key}:${interactionMode}`;
  }, [interactionMode, isNewConvo, specName]);

  /**
   * Compute the storage suffix for reading localStorage defaults:
   * - New conversations read from environment key (spec or non-spec defaults)
   * - Existing conversations read from conversation key (per-conversation state)
   */
  const storageSuffix = isNewConvo && storageContextKey ? storageContextKey : key;
  const initializationKey = `${storageSuffix}:${interactionMode}:${
    isProtectedB ? 'protected_b' : 'unclassified'
  }`;

  const setEphemeralAgent = useSetRecoilState(ephemeralAgentByConvoId(key));
  const setPendingWebSearch = useSetRecoilState(store.pendingWebSearchByConvoId(key));
  const [deepResearchEnabled, setDeepResearchEnabled] = useRecoilState(store.deepResearch);
  const mcpServerManager = useMCPServerManager({ conversationId, storageContextKey });

  useEffect(() => {
    if (isSubmitting) {
      return;
    }
    if (!webSearchAllowed) {
      setPendingWebSearch(false);
    }
    setEphemeralAgent((current) => {
      const hasMCPSelection = Array.isArray(current?.mcp);
      const protectedBMCP = filterProtectedBMCPServers(current?.mcp);
      const mcpIsClamped =
        !isProtectedB ||
        !hasMCPSelection ||
        (protectedBMCP.length === (current?.mcp?.length ?? 0) &&
          protectedBMCP.every((server, index) => server === current?.mcp?.[index]));
      if (current?.web_search === webSearchAllowed && mcpIsClamped) {
        return current;
      }
      return {
        ...(current ?? {}),
        ...(isProtectedB && hasMCPSelection ? { mcp: protectedBMCP } : {}),
        web_search: webSearchAllowed,
      };
    });
  }, [isProtectedB, isSubmitting, setEphemeralAgent, setPendingWebSearch, webSearchAllowed]);

  useEffect(() => {
    if (!deepResearchAllowed && deepResearchEnabled) {
      setDeepResearchEnabled(false);
    }
  }, [deepResearchAllowed, deepResearchEnabled, setDeepResearchEnabled]);

  /** Initialize ephemeralAgent on mount and when the conversation or spec changes. */
  useEffect(() => {
    if (isSubmitting) {
      return;
    }
    if (specName) {
      hasInitializedRef.current = false;
      applyModelSpecEphemeralAgent({
        convoId: key,
        interactionMode,
        isProtectedB,
        modelSpec,
        updateEphemeralAgent: (_convoId, agent) => setEphemeralAgent(agent),
      });
      return;
    }
    // Check if this is a new conversation/spec or the first load
    if (!hasInitializedRef.current || lastContextKeyRef.current !== initializationKey) {
      hasInitializedRef.current = true;
      lastContextKeyRef.current = initializationKey;

      const codeToggleValue = getModePreference(
        LocalStorageKeys.LAST_CODE_TOGGLE_,
        storageSuffix,
        shouldMigrateLegacyPreference(interactionMode, Tools.execute_code),
      );
      const artifactsToggleValue = getModePreference(
        LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_,
        storageSuffix,
        shouldMigrateLegacyPreference(interactionMode, AgentCapabilities.artifacts),
      );
      const initialValues = getInteractionCapabilityDefaults(interactionMode, isProtectedB);

      if (
        codeToggleValue !== null &&
        shouldRestoreModePreference(interactionMode, Tools.execute_code)
      ) {
        try {
          initialValues.execute_code = JSON.parse(codeToggleValue);
        } catch (e) {
          console.error('Failed to parse code toggle value:', e);
        }
      }

      if (
        artifactsToggleValue !== null &&
        shouldRestoreModePreference(interactionMode, AgentCapabilities.artifacts)
      ) {
        try {
          initialValues[AgentCapabilities.artifacts] = JSON.parse(artifactsToggleValue);
        } catch (e) {
          console.error('Failed to parse artifacts toggle value:', e);
        }
      }

      const hasOverrides = Object.keys(initialValues).length > 0;

      /** Read persisted MCP values from localStorage */
      let mcpOverrides: string[] | null = null;
      const mcpRaw = getModePreference(LocalStorageKeys.LAST_MCP_, storageSuffix, true);
      if (mcpRaw !== null) {
        try {
          const parsed = JSON.parse(mcpRaw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            mcpOverrides = parsed;
          }
        } catch (e) {
          console.error('Failed to parse MCP values:', e);
        }
      }

      setEphemeralAgent((prev) => {
        if (isNewConvo) {
          const nextAgent: TEphemeralAgent = { ...initialValues };
          if (mcpOverrides) {
            nextAgent.mcp = mcpOverrides;
          }
          return Object.keys(nextAgent).length > 0 ? nextAgent : null;
        }
        if (prev == null) {
          /** ephemeralAgent is null — use localStorage defaults */
          if (hasOverrides || mcpOverrides) {
            const result: TEphemeralAgent = { ...initialValues };
            if (mcpOverrides) {
              result.mcp = mcpOverrides;
            }
            return result;
          }
          return prev;
        }
        /** ephemeralAgent already has values (from prior state).
         *  Only fill in undefined keys from localStorage. */
        let changed = false;
        const result = { ...prev };
        for (const [toolKey, value] of Object.entries(initialValues)) {
          if (
            result[toolKey] === undefined ||
            shouldEnforceModeDefault(interactionMode, isProtectedB, toolKey)
          ) {
            if (result[toolKey] === value) {
              continue;
            }
            result[toolKey] = value;
            changed = true;
          }
        }
        if (mcpOverrides && result.mcp === undefined) {
          result.mcp = mcpOverrides;
          changed = true;
        }
        return changed ? result : prev;
      });
    }
  }, [
    interactionMode,
    initializationKey,
    isNewConvo,
    isProtectedB,
    key,
    modelSpec,
    storageSuffix,
    specName,
    isSubmitting,
    setEphemeralAgent,
  ]);

  useEffect(() => {
    const serverAvailable = mcpServerManager.selectableServers.some(
      (server) => server.serverName === CLASSIFIED_M365_SERVER_NAME,
    );
    if (!serverAvailable) {
      classifiedM365SelectionRef.current = '';
      classifiedM365InitializationRef.current = '';
      return;
    }

    const selectionKey = `${key}:${isProtectedB ? 'protected_b' : 'unclassified'}`;
    const hasClassifiedM365 = mcpServerManager.mcpValues.includes(CLASSIFIED_M365_SERVER_NAME);
    const hasOnlyClassifiedM365 = hasClassifiedM365 && mcpServerManager.mcpValues.length === 1;
    if (isProtectedB && !hasOnlyClassifiedM365) {
      mcpServerManager.setMCPValues([CLASSIFIED_M365_SERVER_NAME]);
    } else if (classifiedM365SelectionRef.current !== selectionKey) {
      classifiedM365SelectionRef.current = selectionKey;
      if (!hasClassifiedM365) {
        mcpServerManager.setMCPValues([...mcpServerManager.mcpValues, CLASSIFIED_M365_SERVER_NAME]);
      }
    } else if (!hasClassifiedM365) {
      classifiedM365InitializationRef.current = '';
      return;
    }

    const connectionState =
      mcpServerManager.connectionStatus?.[CLASSIFIED_M365_SERVER_NAME]?.connectionState;
    if (connectionState === 'connected') {
      classifiedM365InitializationRef.current = '';
      return;
    }
    if (
      (connectionState !== 'disconnected' && connectionState !== 'error') ||
      mcpServerManager.isInitializing(CLASSIFIED_M365_SERVER_NAME)
    ) {
      return;
    }

    const attemptKey = `${selectionKey}:${connectionState}`;
    if (classifiedM365InitializationRef.current === attemptKey) {
      return;
    }
    classifiedM365InitializationRef.current = attemptKey;
    void mcpServerManager.initializeServer(CLASSIFIED_M365_SERVER_NAME, false);
  }, [isProtectedB, key, mcpServerManager]);

  /** CodeInterpreter hook — sandbox auth is handled server-side by the
   *  agents library, so the toggle no longer has an auth dialog gate. */
  const codeInterpreter = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.execute_code,
    localStorageKey: LocalStorageKeys.LAST_CODE_TOGGLE_,
    isAuthenticated: true,
  });

  /** WebSearch hooks */
  const searchApiKeyForm = useSearchApiKeyForm({});
  const { setIsDialogOpen: setWebSearchDialogOpen } = searchApiKeyForm;

  const webSearch = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: Tools.web_search,
    localStorageKey: LocalStorageKeys.LAST_WEB_SEARCH_TOGGLE_,
    setIsDialogOpen: setWebSearchDialogOpen,
    authConfig: {
      toolId: Tools.web_search,
      queryOptions: { retry: 1 },
    },
  });

  /** Artifacts hook - using a custom key since it's not a Tool but a capability */
  const artifacts = useToolToggle({
    conversationId,
    storageContextKey,
    toolKey: AgentCapabilities.artifacts,
    localStorageKey: LocalStorageKeys.LAST_ARTIFACTS_TOGGLE_,
    isAuthenticated: true,
  });

  const deepResearch = useMemo(
    () => ({
      toggleState: deepResearchEnabled,
      debouncedChange: ({ value }: { value: boolean }) => setDeepResearchEnabled(value),
    }),
    [deepResearchEnabled, setDeepResearchEnabled],
  );

  const value = useMemo<BadgeRowContextType>(
    () => ({
      webSearch,
      artifacts,
      deepResearch,
      agentsConfig,
      conversationId,
      storageContextKey,
      codeInterpreter,
      searchApiKeyForm,
      mcpServerManager,
    }),
    [
      agentsConfig,
      artifacts,
      codeInterpreter,
      conversationId,
      deepResearch,
      mcpServerManager,
      searchApiKeyForm,
      storageContextKey,
      webSearch,
    ],
  );

  return <BadgeRowContext.Provider value={value}>{children}</BadgeRowContext.Provider>;
}
