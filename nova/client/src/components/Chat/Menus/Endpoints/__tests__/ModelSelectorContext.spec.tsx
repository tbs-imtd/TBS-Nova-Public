import React from 'react';
import { act, render } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import { DataClassification, EModelEndpoint } from 'librechat-data-provider';
import type { TConversation, TModelSpec, TStartupConfig } from 'librechat-data-provider';
import type { Endpoint } from '~/common';
import { ModelSelectorProvider, useModelSelectorContext } from '../ModelSelectorContext';

const mockOnSelectEndpoint = jest.fn();
const mockOnSelectSpec = jest.fn();
const mockAnnouncePolite = jest.fn();

const mockEndpoint: Endpoint = {
  value: EModelEndpoint.azureOpenAI,
  label: 'Azure OpenAI',
  hasModels: true,
  models: [{ name: 'gpt-5.6-terra' }, { name: 'unmanaged-model' }],
  icon: null,
};

const mockConversation: TConversation = {
  conversationId: 'new',
  endpoint: EModelEndpoint.azureOpenAI,
  model: 'gpt-5.6-terra',
  spec: null,
  classificationMode: 'unclassified',
  classification: DataClassification.unclassified,
  dataClassification: DataClassification.unclassified,
};

jest.mock('~/components/Chat/Menus/Endpoints/ModelSelectorChatContext', () => ({
  useModelSelectorChatContext: () => ({
    index: 0,
    endpoint: mockConversation.endpoint,
    model: mockConversation.model,
    spec: mockConversation.spec,
    agent_id: null,
    assistant_id: null,
    getConversation: () => mockConversation,
    newConversation: jest.fn(),
  }),
}));

jest.mock('~/hooks/Input/useSelectMention', () => ({
  __esModule: true,
  default: () => ({
    onSelectEndpoint: mockOnSelectEndpoint,
    onSelectSpec: mockOnSelectSpec,
  }),
}));

jest.mock('~/hooks', () => ({
  useAgentDefaultPermissionLevel: () => undefined,
  useAuthContext: () => ({ user: null }),
  useSelectorEffects: () => undefined,
  useKeyDialog: () => ({}),
  useEndpoints: () => ({
    mappedEndpoints: [mockEndpoint],
    endpointRequiresUserKey: () => false,
  }),
  useLocalize: () => (key: string, values?: Record<number, string>) => values?.[0] ?? key,
}));

jest.mock('~/Providers', () => ({
  useAgentsMapContext: () => undefined,
  useAssistantsMapContext: () => ({}),
  useLiveAnnouncer: () => ({ announcePolite: mockAnnouncePolite }),
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: { azureOpenAI: {} } }),
  useListAgentsQuery: () => ({ data: null }),
  useGetModelMetadataQuery: () => ({
    data: {
      modelMetadata: [
        {
          id: 'metadata-1',
          modelKey: 'gpt-5.6-terra',
          qualityTier: null,
          costTier: null,
          capabilities: [],
          descriptionEn: '',
          descriptionFr: '',
          displayNameEn: 'Everyday Nova',
          displayNameFr: 'Nova quotidien',
        },
      ],
    },
  }),
}));

const terra: TModelSpec = {
  name: 'tbs-nova-terra',
  label: 'TBS Nova · Terra',
  preset: {
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-5.6-terra',
    reasoning_effort: 'high',
  },
};

const startupConfig = {
  modelSpecs: {
    prioritize: true,
    list: [terra],
  },
} as TStartupConfig;

let selectorContext: ReturnType<typeof useModelSelectorContext> | undefined;

function ContextProbe() {
  selectorContext = useModelSelectorContext();
  return null;
}

describe('ModelSelectorProvider canonical model selection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOnSelectEndpoint.mockImplementation(
      (selectedEndpoint: string, kwargs?: { model?: string }) => {
        if (selectedEndpoint === EModelEndpoint.azureOpenAI && kwargs?.model === 'gpt-5.6-terra') {
          mockOnSelectSpec(terra);
          return terra;
        }

        return true;
      },
    );
    mockOnSelectSpec.mockImplementation((spec: TModelSpec) => spec);
    selectorContext = undefined;
    render(
      <RecoilRoot>
        <ModelSelectorProvider startupConfig={startupConfig}>
          <ContextProbe />
        </ModelSelectorProvider>
      </RecoilRoot>,
    );
  });

  it('delegates an equivalent raw model row once through the shared endpoint handler', () => {
    act(() => selectorContext?.handleSelectModel(mockEndpoint, 'gpt-5.6-terra'));

    expect(mockOnSelectEndpoint).toHaveBeenCalledTimes(1);
    expect(mockOnSelectEndpoint).toHaveBeenCalledWith(EModelEndpoint.azureOpenAI, {
      model: 'gpt-5.6-terra',
    });
    expect(mockOnSelectSpec).toHaveBeenCalledTimes(1);
    expect(mockOnSelectSpec).toHaveBeenCalledWith(terra);
    expect(selectorContext?.selectedValues).toEqual({
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.6-terra',
      modelSpec: terra.name,
    });
  });

  it('keeps unmatched endpoint models on the ordinary raw-model path', () => {
    act(() => selectorContext?.handleSelectModel(mockEndpoint, 'unmanaged-model'));

    expect(mockOnSelectSpec).not.toHaveBeenCalled();
    expect(mockOnSelectEndpoint).toHaveBeenCalledWith(EModelEndpoint.azureOpenAI, {
      model: 'unmanaged-model',
    });
    expect(selectorContext?.selectedValues).toEqual({
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'unmanaged-model',
      modelSpec: '',
    });
  });

  it('keeps the current selection when a governed endpoint selection is denied', () => {
    mockOnSelectEndpoint.mockReturnValueOnce(undefined);
    const previousSelection = selectorContext?.selectedValues;

    act(() => selectorContext?.handleSelectModel(mockEndpoint, 'gpt-5.6-terra'));

    expect(selectorContext?.selectedValues).toEqual(previousSelection);
    expect(mockAnnouncePolite).not.toHaveBeenCalled();
  });

  it('keeps the current selection when direct model spec routing is denied', () => {
    mockOnSelectSpec.mockReturnValueOnce(undefined);
    const previousSelection = selectorContext?.selectedValues;

    act(() => selectorContext?.handleSelectSpec(terra));

    expect(selectorContext?.selectedValues).toEqual(previousSelection);
  });

  it('exposes canonical active-state resolution for equivalent raw rows', () => {
    act(() => selectorContext?.handleSelectModel(mockEndpoint, 'gpt-5.6-terra'));

    expect(selectorContext?.isModelSelectionActive(mockEndpoint, 'gpt-5.6-terra')).toBe(true);
  });

  it('announces the admin display name when selecting an equivalent raw model row', () => {
    act(() => selectorContext?.handleSelectModel(mockEndpoint, 'gpt-5.6-terra'));

    expect(mockAnnouncePolite).toHaveBeenCalledWith({
      message: 'Everyday Nova',
      isStatus: true,
    });
  });
});
