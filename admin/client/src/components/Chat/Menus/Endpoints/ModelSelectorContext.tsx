import debounce from 'lodash/debounce';
import React, { createContext, useContext, useState, useMemo, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { EModelEndpoint, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';
import {
  useAgentDefaultPermissionLevel,
  useAuthContext,
  useSelectorEffects,
  useKeyDialog,
  useEndpoints,
  useLocalize,
} from '~/hooks';
import { useAgentsMapContext, useAssistantsMapContext, useLiveAnnouncer } from '~/Providers';
import {
  useGetEndpointsQuery,
  useListAgentsQuery,
  useGetModelMetadataQuery,
} from '~/data-provider';
import { useModelSelectorChatContext } from './ModelSelectorChatContext';
import useSelectMention from '~/hooks/Input/useSelectMention';
import { filterItems } from './utils';
import {
  mapAgents,
  getLocalizedAgentName,
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getNormalizedConversationClassification,
  isSelectedNewChatDefault,
  isProtectedBAgent,
  shouldHideProtectedBAgent,
} from '~/utils';
import store from '~/store';

type ModelSelectorContextType = {
  // State
  searchValue: string;
  selectedValues: SelectedValues;
  endpointSearchValues: Record<string, string>;
  searchResults: (t.TModelSpec | Endpoint)[] | null;
  // LibreChat
  modelSpecs: t.TModelSpec[];
  mappedEndpoints: Endpoint[];
  agentsMap: t.TAgentsMap | undefined;
  assistantsMap: t.TAssistantsMap | undefined;
  endpointsConfig: t.TEndpointsConfig;

  // Model metadata
  modelMetadataMap: Map<string, t.TModelMetadata>;
  isFrench: boolean;

  // Functions
  endpointRequiresUserKey: (endpoint: string) => boolean;
  isNewChatDefaultSelection: (selectedValues: SelectedValues) => boolean;
  setSelectedValues: React.Dispatch<React.SetStateAction<SelectedValues>>;
  setSearchValue: (value: string) => void;
  setEndpointSearchValue: (endpoint: string, value: string) => void;
  handleSelectSpec: (spec: t.TModelSpec) => void;
  handleSelectEndpoint: (endpoint: Endpoint) => void;
  handleSelectModel: (endpoint: Endpoint, model: string) => void;
} & ReturnType<typeof useKeyDialog>;

const ModelSelectorContext = createContext<ModelSelectorContextType | undefined>(undefined);

export function useModelSelectorContext() {
  const context = useContext(ModelSelectorContext);
  if (context === undefined) {
    throw new Error('useModelSelectorContext must be used within a ModelSelectorProvider');
  }
  return context;
}

interface ModelSelectorProviderProps {
  children: React.ReactNode;
  enableAgentList?: boolean;
  startupConfig: t.TStartupConfig | undefined;
}

export function ModelSelectorProvider({
  children,
  enableAgentList = false,
  startupConfig,
}: ModelSelectorProviderProps) {
  const { user } = useAuthContext();
  const contextAgentsMap = useAgentsMapContext();
  const assistantsMap = useAssistantsMapContext();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  // Model metadata
  const lang = useRecoilValue(store.lang);
  const isFrench = typeof lang === 'string' && lang.startsWith('fr');
  const { data: metadataData } = useGetModelMetadataQuery();
  const modelMetadataMap = useMemo(() => {
    const map = new Map<string, t.TModelMetadata>();
    metadataData?.modelMetadata?.forEach((m) => map.set(m.modelKey, m));
    return map;
  }, [metadataData]);
  const { endpoint, model, spec, agent_id, assistant_id, getConversation, newConversation } =
    useModelSelectorChatContext();
  const conversation = getConversation();
  const dataClassification = useMemo(
    () =>
      getNormalizedConversationClassification({
        startupConfig,
        conversation,
      }).dataClassification,
    [conversation, startupConfig],
  );
  const localize = useLocalize();
  const { announcePolite } = useLiveAnnouncer();
  const permissionLevel = useAgentDefaultPermissionLevel();
  const { data: agents = null } = useListAgentsQuery(
    { requiredPermission: permissionLevel },
    {
      enabled: enableAgentList,
      select: (data) =>
        data?.data.filter((agent) => !shouldHideProtectedBAgent(startupConfig, agent)),
    },
  );
  const agentsMap = useMemo(
    () => contextAgentsMap ?? (agents != null ? mapAgents(agents) : undefined),
    [agents, contextAgentsMap],
  );
  const modelSpecs = useMemo(() => {
    const specs = startupConfig?.modelSpecs?.list ?? [];
    const allowedProviders = new Set(
      getAllowedProvidersForClassification({
        startupConfig,
        dataClassification,
        providers: specs.map((nextSpec) => nextSpec.preset?.endpoint ?? ''),
      }),
    );
    const modelsByProvider = specs.reduce<Record<string, string[]>>((acc, nextSpec) => {
      const provider = nextSpec.preset?.endpoint ?? '';
      const providerModel = nextSpec.preset?.model ?? '';

      if (!provider || !providerModel) {
        return acc;
      }

      const models = acc[provider] ?? [];
      if (!models.includes(providerModel)) {
        models.push(providerModel);
      }
      acc[provider] = models;
      return acc;
    }, {});

    const filteredSpecs = specs.filter((nextSpec) => {
      const provider = nextSpec.preset?.endpoint ?? '';
      if (!provider) {
        return false;
      }

      if (provider === EModelEndpoint.agents) {
        if (!agentsMap) {
          return true;
        }

        const agentId = nextSpec.preset?.agent_id ?? '';
        const agent = agentId ? agentsMap?.[agentId] : undefined;
        const isProtectedBTarget = isProtectedBAgent(agent);

        return dataClassification === 'protected_b' ? isProtectedBTarget : !isProtectedBTarget;
      }

      if (!allowedProviders.has(provider)) {
        return false;
      }

      const providerModel = nextSpec.preset?.model ?? '';
      if (!providerModel) {
        return true;
      }

      return getAllowedModelsForClassification({
        startupConfig,
        dataClassification,
        provider,
        modelsByProvider,
      }).includes(providerModel);
    });

    if (!agentsMap) {
      return filteredSpecs;
    }

    /**
     * Filter modelSpecs to only include agents the user has access to.
     * Use agentsMap which already contains permission-filtered agents (consistent with other components).
     */
    return filteredSpecs.filter((spec) => {
      if (spec.preset?.endpoint === EModelEndpoint.agents && spec.preset?.agent_id) {
        return (
          spec.preset.agent_id in agentsMap &&
          !shouldHideProtectedBAgent(startupConfig, agentsMap[spec.preset.agent_id])
        );
      }
      /** Keep non-agent modelSpecs */
      return true;
    });
  }, [agentsMap, dataClassification, startupConfig]);

  const { mappedEndpoints, endpointRequiresUserKey } = useEndpoints({
    agents,
    assistantsMap,
    dataClassification,
    startupConfig,
    endpointsConfig,
  });

  const getModelDisplayName = useCallback(
    (endpoint: Endpoint, model: string): string => {
      if (isAgentsEndpoint(endpoint.value)) {
        return (
          endpoint.agentNames?.[model] ??
          (getLocalizedAgentName({ agent: agentsMap?.[model], lang }) || model)
        );
      }

      if (isAssistantsEndpoint(endpoint.value)) {
        return endpoint.assistantNames?.[model] ?? model;
      }

      return model;
    },
    [agentsMap, lang],
  );

  const { onSelectEndpoint, onSelectSpec } = useSelectMention({
    // presets,
    modelSpecs,
    getConversation,
    assistantsMap,
    endpointsConfig,
    newConversation,
    returnHandlers: true,
  });
  const isNewChatDefaultSelection = useCallback(
    (nextSelectedValues: SelectedValues) =>
      isSelectedNewChatDefault(user?.newChatDefault, nextSelectedValues),
    [user?.newChatDefault],
  );

  // State
  const [selectedValues, setSelectedValues] = useState<SelectedValues>(() => {
    let initialModel = model || '';
    if (isAgentsEndpoint(endpoint) && agent_id) {
      initialModel = agent_id;
    } else if (isAssistantsEndpoint(endpoint) && assistant_id) {
      initialModel = assistant_id;
    }
    return {
      endpoint: endpoint || '',
      model: initialModel,
      modelSpec: spec || '',
    };
  });
  useSelectorEffects({
    agentsMap,
    conversation: endpoint
      ? ({
          endpoint: endpoint ?? null,
          model: model ?? null,
          spec: spec ?? null,
          agent_id: agent_id ?? null,
          assistant_id: assistant_id ?? null,
        } as any)
      : null,
    assistantsMap,
    setSelectedValues,
    startupConfig,
  });

  const [searchValue, setSearchValueState] = useState('');
  const [endpointSearchValues, setEndpointSearchValues] = useState<Record<string, string>>({});

  const keyProps = useKeyDialog();

  /** Memoized search results */
  const searchResults = useMemo(() => {
    if (!searchValue) {
      return null;
    }
    const allItems = [...modelSpecs, ...mappedEndpoints];
    return filterItems(allItems, searchValue, agentsMap, assistantsMap || {});
  }, [searchValue, modelSpecs, mappedEndpoints, agentsMap, assistantsMap]);

  const setDebouncedSearchValue = useMemo(
    () =>
      debounce((value: string) => {
        setSearchValueState(value);
      }, 200),
    [],
  );
  const setEndpointSearchValue = useCallback((endpoint: string, value: string) => {
    setEndpointSearchValues((prev) => ({
      ...prev,
      [endpoint]: value,
    }));
  }, []);

  const handleSelectSpec = useCallback(
    (spec: t.TModelSpec) => {
      let model = spec.preset.model ?? null;
      onSelectSpec?.(spec);
      if (isAgentsEndpoint(spec.preset.endpoint)) {
        model = spec.preset.agent_id ?? '';
      } else if (isAssistantsEndpoint(spec.preset.endpoint)) {
        model = spec.preset.assistant_id ?? '';
      }
      setSelectedValues({
        endpoint: spec.preset.endpoint,
        model,
        modelSpec: spec.name,
      });
    },
    [onSelectSpec],
  );

  const handleSelectEndpoint = useCallback(
    (endpoint: Endpoint) => {
      if (!endpoint.hasModels) {
        if (endpoint.value) {
          onSelectEndpoint?.(endpoint.value);
        }
        setSelectedValues({
          endpoint: endpoint.value,
          model: '',
          modelSpec: '',
        });
      }
    },
    [onSelectEndpoint],
  );

  const handleSelectModel = useCallback(
    (endpoint: Endpoint, model: string) => {
      if (isAgentsEndpoint(endpoint.value)) {
        onSelectEndpoint?.(endpoint.value, {
          agent_id: model,
          model: agentsMap?.[model]?.model ?? '',
        });
      } else if (isAssistantsEndpoint(endpoint.value)) {
        onSelectEndpoint?.(endpoint.value, {
          assistant_id: model,
          model: assistantsMap?.[endpoint.value]?.[model]?.model ?? '',
        });
      } else if (endpoint.value) {
        onSelectEndpoint?.(endpoint.value, { model });
      }
      setSelectedValues({
        endpoint: endpoint.value,
        model,
        modelSpec: '',
      });

      const modelDisplayName = getModelDisplayName(endpoint, model);
      const announcement = localize('com_ui_model_selected', { 0: modelDisplayName });
      announcePolite({ message: announcement, isStatus: true });
    },
    [agentsMap, announcePolite, assistantsMap, getModelDisplayName, localize, onSelectEndpoint],
  );

  const value = useMemo(
    () => ({
      // State
      searchValue,
      searchResults,
      selectedValues,
      endpointSearchValues,
      // LibreChat
      agentsMap,
      modelSpecs,
      assistantsMap,
      mappedEndpoints,
      endpointsConfig,
      // Model metadata
      modelMetadataMap,
      isFrench,
      // Functions
      handleSelectSpec,
      handleSelectModel,
      isNewChatDefaultSelection,
      setSelectedValues,
      handleSelectEndpoint,
      setEndpointSearchValue,
      endpointRequiresUserKey,
      setSearchValue: setDebouncedSearchValue,
      // Dialog
      ...keyProps,
    }),
    [
      searchValue,
      searchResults,
      selectedValues,
      endpointSearchValues,
      agentsMap,
      modelSpecs,
      assistantsMap,
      mappedEndpoints,
      endpointsConfig,
      modelMetadataMap,
      isFrench,
      handleSelectSpec,
      handleSelectModel,
      isNewChatDefaultSelection,
      setSelectedValues,
      handleSelectEndpoint,
      setEndpointSearchValue,
      endpointRequiresUserKey,
      setDebouncedSearchValue,
      keyProps,
    ],
  );

  return <ModelSelectorContext.Provider value={value}>{children}</ModelSelectorContext.Provider>;
}
