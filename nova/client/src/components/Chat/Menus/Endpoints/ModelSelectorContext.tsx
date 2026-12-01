import debounce from 'lodash/debounce';
import React, { createContext, useContext, useState, useMemo, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { EModelEndpoint, isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type * as t from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';
import { getModelPickerSpecs } from '~/utils/modelPickerConfig';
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
import { isModelSelectionActive as isModelSelectionActiveValue } from '~/utils/modelSpecSelection';
import { filterItems, getEndpointModelDisplayPresentation } from './utils';
import {
  mapAgents,
  getLocalizedAgentName,
  getModelDisplayPresentation,
  getLocalizedModelSpecLabel,
  getAllowedModelsForClassification,
  getAllowedProvidersForClassification,
  getConversationClassificationTarget,
  isAgentAllowedForClassification,
  isSelectedNewChatDefault,
  shouldHideLegacyNovaAgent,
  shouldHideProtectedBAgent,
} from '~/utils';
import store from '~/store';

type ModelSelectorContextType = {
  // State
  searchValue: string;
  selectedValues: SelectedValues;
  dataClassification: 'unclassified' | 'protected_b';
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
  isModelSelectionActive: (endpoint: Endpoint, model: string) => boolean;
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

function getSelectedValuesForSpec(spec: t.TModelSpec): SelectedValues {
  let model = spec.preset.model ?? null;
  if (isAgentsEndpoint(spec.preset.endpoint)) {
    model = spec.preset.agent_id ?? '';
  } else if (isAssistantsEndpoint(spec.preset.endpoint)) {
    model = spec.preset.assistant_id ?? '';
  }

  return {
    endpoint: spec.preset.endpoint,
    model,
    modelSpec: spec.name,
  };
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
  const { index, endpoint, model, spec, agent_id, assistant_id, getConversation, newConversation } =
    useModelSelectorChatContext();
  const conversation = getConversation();
  const dataClassification = useMemo(
    () => getConversationClassificationTarget({ startupConfig, conversation }),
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
        data?.data.filter(
          (agent) =>
            !shouldHideProtectedBAgent(startupConfig, agent) &&
            !shouldHideLegacyNovaAgent(startupConfig, agent.id),
        ),
    },
  );
  const agentsMap = useMemo(
    () => contextAgentsMap ?? (agents != null ? mapAgents(agents) : undefined),
    [agents, contextAgentsMap],
  );
  const modelSpecs = useMemo(() => {
    const specs = getModelPickerSpecs(
      startupConfig?.modelSpecs,
      dataClassification,
      conversation?.interactionMode,
    );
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
        return isAgentAllowedForClassification({
          startupConfig,
          dataClassification,
          agent,
          agentId,
        });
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
  }, [agentsMap, dataClassification, startupConfig, conversation?.interactionMode]);

  const { mappedEndpoints, endpointRequiresUserKey } = useEndpoints({
    agents,
    assistantsMap,
    dataClassification,
    startupConfig,
    endpointsConfig,
  });

  const getModelDisplayName = useCallback(
    (endpoint: Endpoint, model: string): string => {
      let fallbackLabel = model;
      if (isAgentsEndpoint(endpoint.value)) {
        fallbackLabel =
          endpoint.agentNames?.[model] ??
          (getLocalizedAgentName({ agent: agentsMap?.[model], lang }) || model);
      } else if (isAssistantsEndpoint(endpoint.value)) {
        fallbackLabel = endpoint.assistantNames?.[model] ?? model;
      }

      return getEndpointModelDisplayPresentation({
        endpoint,
        modelId: model,
        metadata: modelMetadataMap.get(model),
        lang,
        fallbackLabel,
      }).primaryLabel;
    },
    [agentsMap, lang, modelMetadataMap],
  );

  const { onSelectEndpoint, onSelectSpec } = useSelectMention({
    // presets,
    modelSpecs,
    getConversation,
    assistantsMap,
    endpointsConfig,
    newConversation,
    returnHandlers: true,
    index,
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
    return filterItems(
      allItems,
      searchValue,
      agentsMap,
      assistantsMap || {},
      localize,
      lang,
      modelMetadataMap,
    );
  }, [
    searchValue,
    modelSpecs,
    mappedEndpoints,
    agentsMap,
    assistantsMap,
    lang,
    localize,
    modelMetadataMap,
  ]);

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
      const appliedSpec = onSelectSpec?.(spec);
      if (!appliedSpec) {
        return;
      }

      setSelectedValues(getSelectedValuesForSpec(appliedSpec));
    },
    [onSelectSpec],
  );

  const handleSelectEndpoint = useCallback(
    (endpoint: Endpoint) => {
      if (!endpoint.hasModels) {
        const isApplied = endpoint.value ? onSelectEndpoint?.(endpoint.value) : undefined;
        if (!isApplied) {
          return;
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
      let selectionResult: true | t.TModelSpec | undefined;
      if (isAgentsEndpoint(endpoint.value)) {
        selectionResult = onSelectEndpoint?.(endpoint.value, {
          agent_id: model,
          model: agentsMap?.[model]?.model ?? '',
        });
      } else if (isAssistantsEndpoint(endpoint.value)) {
        selectionResult = onSelectEndpoint?.(endpoint.value, {
          assistant_id: model,
          model: assistantsMap?.[endpoint.value]?.[model]?.model ?? '',
        });
      } else if (endpoint.value) {
        selectionResult = onSelectEndpoint?.(endpoint.value, { model });
      }

      if (!selectionResult) {
        return;
      }

      const canonicalSpec = selectionResult === true ? undefined : selectionResult;
      if (canonicalSpec) {
        setSelectedValues(getSelectedValuesForSpec(canonicalSpec));
      } else {
        setSelectedValues({
          endpoint: endpoint.value,
          model,
          modelSpec: '',
        });
      }

      let modelDisplayName = getModelDisplayName(endpoint, model);
      if (canonicalSpec) {
        modelDisplayName = getModelDisplayPresentation({
          technicalId: model,
          metadata: modelMetadataMap.get(model),
          lang,
          modelSpecLabel: getLocalizedModelSpecLabel(canonicalSpec, lang),
        }).primaryLabel;
      }
      const announcement = localize('com_ui_model_selected', { 0: modelDisplayName });
      announcePolite({ message: announcement, isStatus: true });
    },
    [
      agentsMap,
      announcePolite,
      assistantsMap,
      getModelDisplayName,
      lang,
      localize,
      modelMetadataMap,
      onSelectEndpoint,
    ],
  );

  const isModelSelectionActive = useCallback(
    (endpoint: Endpoint, model: string) =>
      isModelSelectionActiveValue({
        endpoint: endpoint.value,
        model,
        modelSpecs,
        selectedValues,
      }),
    [modelSpecs, selectedValues],
  );

  const value = useMemo(
    () => ({
      // State
      searchValue,
      searchResults,
      selectedValues,
      dataClassification,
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
      isModelSelectionActive,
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
      dataClassification,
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
      isModelSelectionActive,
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
