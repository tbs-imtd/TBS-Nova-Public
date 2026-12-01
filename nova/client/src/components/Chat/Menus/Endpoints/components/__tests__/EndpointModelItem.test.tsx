import { render, screen } from '@testing-library/react';
import type { Endpoint, SelectedValues } from '~/common';
import { EndpointModelItem } from '../EndpointModelItem';

const mockHandleSelectModel = jest.fn();
let mockSelectedValues: SelectedValues;
let mockIsNewChatDefaultSelection = jest.fn();
let mockIsModelSelectionActive = jest.fn();
let mockModelMetadataMap = new Map();
let mockIsFrench = false;

jest.mock('~/components/Chat/Menus/Endpoints/ModelSelectorContext', () => ({
  useModelSelectorContext: () => ({
    handleSelectModel: mockHandleSelectModel,
    selectedValues: mockSelectedValues,
    isModelSelectionActive: mockIsModelSelectionActive,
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

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useFavorites: () => ({
    isFavoriteModel: () => false,
    toggleFavoriteModel: jest.fn(),
    isFavoriteAgent: () => false,
    toggleFavoriteAgent: jest.fn(),
  }),
  useIsActiveItem: () => ({ ref: { current: null }, isActive: false }),
}));

const baseEndpoint: Endpoint = {
  value: 'anthropic',
  label: 'Anthropic',
  hasModels: true,
  models: [{ name: 'claude-opus-4-6' }],
  icon: null,
};

describe('EndpointModelItem', () => {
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

  it('renders checkmark when model and endpoint match with no active spec', () => {
    mockSelectedValues = { endpoint: 'anthropic', model: 'claude-opus-4-6', modelSpec: '' };
    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    const menuItem = screen.getByRole('menuitem');
    expect(menuItem).toHaveAttribute('aria-selected', 'true');
  });

  it('does NOT render checkmark when a model spec is active even if endpoint and model match', () => {
    mockSelectedValues = {
      endpoint: 'anthropic',
      model: 'claude-opus-4-6',
      modelSpec: 'my-anthropic-spec',
    };
    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    const menuItem = screen.getByRole('menuitem');
    expect(menuItem).not.toHaveAttribute('aria-selected');
  });

  it('does NOT render checkmark when model matches but endpoint differs', () => {
    mockSelectedValues = { endpoint: 'openai', model: 'claude-opus-4-6', modelSpec: '' };
    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    const menuItem = screen.getByRole('menuitem');
    expect(menuItem).not.toHaveAttribute('aria-selected');
  });

  it('does NOT render checkmark when endpoint matches but model differs', () => {
    mockSelectedValues = { endpoint: 'anthropic', model: 'claude-sonnet-4-5', modelSpec: '' };
    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    const menuItem = screen.getByRole('menuitem');
    expect(menuItem).not.toHaveAttribute('aria-selected');
  });

  it('renders a default badge when the model is the saved new chat default', () => {
    mockSelectedValues = { endpoint: 'anthropic', model: '', modelSpec: '' };
    mockIsNewChatDefaultSelection = jest.fn(() => true);
    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    expect(screen.getByText('com_endpoint_default')).toBeInTheDocument();
  });

  it('uses canonical selection so a raw model row is selected by its active spec', () => {
    mockSelectedValues = {
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-terra',
      modelSpec: 'tbs-nova-terra',
    };
    mockIsModelSelectionActive = jest.fn(() => true);
    const endpoint: Endpoint = {
      value: 'azureOpenAI',
      label: 'Azure OpenAI',
      hasModels: true,
      models: [{ name: 'gpt-5.6-terra' }],
      icon: null,
    };

    render(<EndpointModelItem modelId="gpt-5.6-terra" endpoint={endpoint} />);

    expect(screen.getByRole('menuitem')).toHaveAttribute('aria-selected', 'true');
  });

  it('shows the localized admin display name for a non-Azure provider model', () => {
    mockSelectedValues = { endpoint: 'anthropic', model: '', modelSpec: '' };
    mockIsFrench = true;
    mockModelMetadataMap = new Map([
      [
        'claude-opus-4-6',
        {
          id: 'metadata-1',
          modelKey: 'claude-opus-4-6',
          qualityTier: null,
          costTier: null,
          capabilities: [],
          descriptionEn: '',
          descriptionFr: '',
          displayNameEn: 'Policy Claude',
          displayNameFr: 'Claude pour les politiques',
        },
      ],
    ]);

    render(<EndpointModelItem modelId="claude-opus-4-6" endpoint={baseEndpoint} />);

    expect(screen.getByText('Claude pour les politiques')).toBeInTheDocument();
    expect(screen.getByText('claude-opus-4-6')).toBeInTheDocument();
  });

  it('shows the technical model ID for an Azure OpenAI model', () => {
    mockSelectedValues = { endpoint: 'azureOpenAI', model: '', modelSpec: '' };
    mockModelMetadataMap = new Map([
      [
        'gpt-5.6-terra',
        {
          id: 'metadata-2',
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
    const endpoint: Endpoint = {
      value: 'azureOpenAI',
      label: 'Azure OpenAI',
      hasModels: true,
      models: [{ name: 'gpt-5.6-terra' }],
      icon: null,
    };

    render(<EndpointModelItem modelId="gpt-5.6-terra" endpoint={endpoint} />);

    expect(screen.getByText('gpt-5.6-terra')).toBeInTheDocument();
    expect(screen.queryByText('Everyday Nova')).not.toBeInTheDocument();
  });
});
