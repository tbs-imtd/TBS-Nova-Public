import { render, screen } from '@testing-library/react';
import type { TModelSpec } from 'librechat-data-provider';
import type { Endpoint, SelectedValues } from '~/common';
import { SearchResults } from '../SearchResults';

const mockHandleSelectSpec = jest.fn();
const mockHandleSelectModel = jest.fn();
const mockHandleSelectEndpoint = jest.fn();
let mockSelectedValues: SelectedValues;
let mockIsNewChatDefaultSelection = jest.fn();
let mockIsModelSelectionActive = jest.fn();
let mockModelMetadataMap = new Map();
let mockIsFrench = false;

jest.mock('~/components/Chat/Menus/Endpoints/ModelSelectorContext', () => ({
  useModelSelectorContext: () => ({
    selectedValues: mockSelectedValues,
    isModelSelectionActive: mockIsModelSelectionActive,
    handleSelectSpec: mockHandleSelectSpec,
    handleSelectModel: mockHandleSelectModel,
    handleSelectEndpoint: mockHandleSelectEndpoint,
    endpointsConfig: {},
    isNewChatDefaultSelection: mockIsNewChatDefaultSelection,
    modelMetadataMap: mockModelMetadataMap,
    isFrench: mockIsFrench,
  }),
}));

jest.mock('~/components/Chat/Menus/Endpoints/CustomMenu', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    CustomMenuItem: React.forwardRef(function MockMenuItem(
      { children, ...rest }: { children?: React.ReactNode },
      ref: React.Ref<HTMLDivElement>,
    ) {
      return React.createElement('div', { ref, role: 'menuitem', ...rest }, children);
    }),
  };
});

jest.mock('../SpecIcon', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: () => React.createElement('span', null, 'icon'),
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const localize = (key: string) => key;

const anthropicEndpoint: Endpoint = {
  value: 'anthropic',
  label: 'Anthropic',
  hasModels: true,
  models: [{ name: 'claude-opus-4-6' }, { name: 'claude-sonnet-4-5' }],
  icon: null,
};

const noModelsEndpoint: Endpoint = {
  value: 'custom',
  label: 'Custom',
  hasModels: false,
  icon: null,
};

describe('SearchResults', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsNewChatDefaultSelection = jest.fn(() => false);
    mockIsModelSelectionActive = jest.fn(
      (endpoint: Endpoint, model: string) =>
        !mockSelectedValues.modelSpec &&
        mockSelectedValues.endpoint === endpoint.value &&
        mockSelectedValues.model === model,
    );
    mockModelMetadataMap = new Map();
    mockIsFrench = false;
  });

  it('marks model as selected when endpoint and model match with no active spec', () => {
    mockSelectedValues = { endpoint: 'anthropic', model: 'claude-opus-4-6', modelSpec: '' };
    render(
      <SearchResults results={[anthropicEndpoint]} localize={localize} searchValue="claude" />,
    );

    const items = screen.getAllByRole('menuitem');
    const selectedItem = items.find((el) => el.getAttribute('aria-selected') === 'true');
    expect(selectedItem).toBeDefined();
    expect(selectedItem).toHaveTextContent('claude-opus-4-6');
  });

  it('does not mark model as selected when a spec is active', () => {
    mockSelectedValues = {
      endpoint: 'anthropic',
      model: 'claude-opus-4-6',
      modelSpec: 'my-spec',
    };
    render(
      <SearchResults results={[anthropicEndpoint]} localize={localize} searchValue="claude" />,
    );

    const items = screen.getAllByRole('menuitem');
    for (const item of items) {
      expect(item).not.toHaveAttribute('aria-selected');
    }
  });

  it('does not mark endpoint as selected when a spec is active', () => {
    mockSelectedValues = {
      endpoint: 'custom',
      model: '',
      modelSpec: 'my-spec',
    };
    render(<SearchResults results={[noModelsEndpoint]} localize={localize} searchValue="custom" />);

    const item = screen.getByRole('menuitem');
    expect(item).not.toHaveAttribute('aria-selected');
  });

  it('marks endpoint as selected when no spec is active and endpoint matches', () => {
    mockSelectedValues = { endpoint: 'custom', model: '', modelSpec: '' };
    render(<SearchResults results={[noModelsEndpoint]} localize={localize} searchValue="custom" />);

    const item = screen.getByRole('menuitem');
    expect(item).toHaveAttribute('aria-selected', 'true');
  });

  it('renders a default badge for matching spec results', () => {
    mockSelectedValues = { endpoint: '', model: '', modelSpec: '' };
    mockIsNewChatDefaultSelection = jest.fn(({ modelSpec }) => modelSpec === 'nova-spec');
    const specResult: TModelSpec = {
      name: 'nova-spec',
      label: 'Nova Spec',
      description: 'spec description',
      preset: { endpoint: 'openai', model: 'gpt-5' },
    };
    render(<SearchResults results={[specResult]} localize={localize} searchValue="nova" />);

    expect(screen.getByText('com_endpoint_default')).toBeInTheDocument();
  });

  it('uses the localized admin display name for a model spec result', () => {
    mockSelectedValues = { endpoint: '', model: '', modelSpec: '' };
    mockIsFrench = true;
    mockModelMetadataMap = new Map([
      [
        'gpt-5',
        {
          id: 'metadata-1',
          modelKey: 'gpt-5',
          qualityTier: null,
          costTier: null,
          capabilities: [],
          descriptionEn: '',
          descriptionFr: '',
          displayNameEn: 'Admin GPT',
          displayNameFr: 'GPT administrateur',
        },
      ],
    ]);
    const specResult: TModelSpec = {
      name: 'nova-spec',
      label: 'Nova Spec',
      labelFr: 'Spécification Nova',
      preset: { endpoint: 'openai', model: 'gpt-5' },
    };

    render(<SearchResults results={[specResult]} localize={localize} searchValue="nova" />);

    expect(screen.getByText('GPT administrateur')).toBeInTheDocument();
    expect(screen.queryByText('Spécification Nova')).not.toBeInTheDocument();
  });

  it('shows an admin-named non-Azure model with its technical ID and selected state', () => {
    mockSelectedValues = {
      endpoint: 'anthropic',
      model: 'claude-opus-4-6',
      modelSpec: 'recommended-opus',
    };
    mockIsModelSelectionActive = jest.fn(
      (_endpoint: Endpoint, model: string) => model === 'claude-opus-4-6',
    );
    mockModelMetadataMap = new Map([
      [
        'claude-opus-4-6',
        {
          id: 'metadata-2',
          modelKey: 'claude-opus-4-6',
          qualityTier: null,
          costTier: null,
          capabilities: [],
          descriptionEn: '',
          descriptionFr: '',
          displayNameEn: 'Policy Claude',
          displayNameFr: '',
        },
      ],
    ]);

    render(
      <SearchResults results={[anthropicEndpoint]} localize={localize} searchValue="claude" />,
    );

    const selectedItem = screen
      .getAllByRole('menuitem')
      .find((item) => item.getAttribute('aria-selected') === 'true');
    expect(selectedItem).toHaveTextContent('Policy Claude');
    expect(selectedItem).toHaveTextContent('claude-opus-4-6');
  });

  it('shows an Azure OpenAI result by technical model ID', () => {
    mockSelectedValues = { endpoint: 'azureOpenAI', model: '', modelSpec: '' };
    mockModelMetadataMap = new Map([
      [
        'gpt-5.6-terra',
        {
          id: 'metadata-3',
          modelKey: 'gpt-5.6-terra',
          qualityTier: null,
          costTier: null,
          capabilities: [],
          descriptionEn: '',
          descriptionFr: '',
          displayNameEn: 'Everyday Nova',
          displayNameFr: 'Nova au quotidien',
        },
      ],
    ]);
    const azureEndpoint: Endpoint = {
      value: 'azureOpenAI',
      label: 'Azure OpenAI',
      hasModels: true,
      models: [{ name: 'gpt-5.6-terra' }],
      icon: null,
    };

    render(<SearchResults results={[azureEndpoint]} localize={localize} searchValue="nova" />);

    expect(screen.getByText('gpt-5.6-terra')).toBeInTheDocument();
    expect(screen.queryByText('Everyday Nova')).not.toBeInTheDocument();
  });
});
