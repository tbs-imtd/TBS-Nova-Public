import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';

import type {
  DeploymentModelCatalogue,
  ModelPolicyAssignments,
  TModelMetadataResponse,
} from 'librechat-data-provider';

import ModelMetadataSettings from './ModelMetadataSettings';

const mockShowToast = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockDelete = jest.fn();
const mockMetadataQuery = jest.fn();

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    variant: _variant,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button {...props}>{children}</button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Spinner: () => <span data-testid="spinner" />,
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_admin_model_metadata_title: 'Model menu presentation',
      com_ui_admin_model_metadata_preview: 'Selector preview',
      com_ui_admin_model_metadata_no_badges: 'No badges configured',
      com_ui_admin_model_metadata_none: 'None',
      com_ui_admin_model_metadata_advanced: 'Advanced model settings',
      com_ui_admin_model_metadata_discard: 'Discard changes',
      com_ui_admin_model_metadata_clear: 'Clear metadata',
      com_ui_admin_model_metadata_remove: 'Remove row',
      com_ui_admin_model_metadata_add_title: 'Add another metadata key',
      com_ui_admin_model_metadata_add: 'Add model',
      com_ui_admin_model_key: 'Model key',
      com_ui_admin_model_quality: 'Quality',
      com_ui_admin_model_cost: 'Cost',
      com_ui_admin_model_capabilities: 'Capabilities',
      com_ui_admin_model_desc_en: 'Description EN',
      com_ui_admin_model_desc_fr: 'Description FR',
      com_ui_admin_model_rag_llm_code: 'RAG LLM Code',
      com_ui_save: 'Save',
    };
    return labels[key] ?? key;
  },
}));

jest.mock('~/data-provider', () => ({
  useGetAdminModelMetadataQuery: () => mockMetadataQuery(),
  useAdminCreateModelMetadataMutation: () => ({ mutateAsync: mockCreate }),
  useAdminUpdateModelMetadataMutation: () => ({ mutateAsync: mockUpdate }),
  useAdminDeleteModelMetadataMutation: () => ({ mutateAsync: mockDelete }),
}));

const assignment = {
  modelId: 'azureOpenAI:gpt-5.6-terra',
  preset: {
    reasoningEffort: 'medium' as const,
    verbosity: 'auto' as const,
    allowUserReasoningOverride: true,
    onUnavailable: 'fail_closed' as const,
  },
};
const assignments = Object.fromEntries(
  MODEL_ASSIGNMENT_KEYS.map((key) => [key, assignment]),
) as ModelPolicyAssignments;

const catalogue: DeploymentModelCatalogue = {
  schemaVersion: 1,
  catalogueVersion: 'a'.repeat(64),
  generatedAt: '2026-08-14T12:00:00.000Z',
  models: [
    {
      id: 'azureOpenAI:gpt-5.6-terra',
      label: 'Everyday Nova',
      labelFr: 'Nova au quotidien',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.6-terra',
      availability: 'available',
      capabilities: {
        classifications: ['unclassified'],
        reasoningEfforts: ['low', 'medium', 'high'],
        verbosityLevels: ['low', 'medium', 'high'],
        supportsTools: true,
        supportsVision: true,
        supportsCodeInterpreter: true,
        supportsWebSearch: true,
        supportsDeepResearch: false,
      },
    },
  ],
  fallbackAssignments: assignments,
};

const emptyResponse: TModelMetadataResponse = { modelMetadata: [] };
const existingResponse: TModelMetadataResponse = {
  modelMetadata: [
    {
      id: 'metadata-1',
      modelKey: 'gpt-5.6-terra',
      qualityTier: 'better',
      costTier: '$$',
      capabilities: ['vision'],
      descriptionEn: 'Everyday work',
      descriptionFr: 'Travail quotidien',
      ragLlmCode: 'gpt-5.4',
    },
  ],
};

describe('ModelMetadataSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMetadataQuery.mockReturnValue({
      data: emptyResponse,
      isLoading: false,
      isError: false,
    });
    mockCreate.mockResolvedValue(existingResponse.modelMetadata[0]);
    mockUpdate.mockResolvedValue(existingResponse.modelMetadata[0]);
    mockDelete.mockResolvedValue({ modelKey: 'gpt-5.6-terra', removed: true });
  });

  it('offers every catalogue model and creates its selector metadata', async () => {
    render(<ModelMetadataSettings catalogue={catalogue} isFrench={false} />);

    expect(screen.getByText('Everyday Nova')).toBeInTheDocument();
    expect(screen.getByText('gpt-5.6-terra')).toBeInTheDocument();
    expect(screen.getByText('No badges configured')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Quality'), { target: { value: 'best' } });
    fireEvent.change(screen.getByLabelText('Cost'), { target: { value: '$$$' } });
    fireEvent.click(screen.getByLabelText('Reasoning'));
    fireEvent.change(screen.getByLabelText('Description EN'), {
      target: { value: 'Complex analysis' },
    });
    fireEvent.change(screen.getByLabelText('Description FR'), {
      target: { value: 'Analyse complexe' },
    });
    fireEvent.change(screen.getByLabelText('RAG LLM Code'), {
      target: { value: 'gpt-5.4' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        modelKey: 'gpt-5.6-terra',
        qualityTier: 'best',
        costTier: '$$$',
        capabilities: ['reasoning'],
        descriptionEn: 'Complex analysis',
        descriptionFr: 'Analyse complexe',
        ragLlmCode: 'gpt-5.4',
      }),
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('updates and clears existing metadata without changing the model policy', async () => {
    mockMetadataQuery.mockReturnValue({
      data: existingResponse,
      isLoading: false,
      isError: false,
    });
    jest.spyOn(window, 'confirm').mockReturnValue(true);

    render(<ModelMetadataSettings catalogue={catalogue} isFrench={false} />);

    expect(screen.getAllByText('Better').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$$').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Vision').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Cost'), { target: { value: '$' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          modelKey: 'gpt-5.6-terra',
          costTier: '$',
        }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Clear metadata' }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('gpt-5.6-terra'));
  });

  it('supports model-spec and agent metadata keys outside the deployment catalogue', async () => {
    render(<ModelMetadataSettings catalogue={catalogue} isFrench={false} />);

    fireEvent.change(screen.getByLabelText('Model key'), {
      target: { value: 'agent-specialist' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add model' }));

    const customCard = screen.getAllByText('agent-specialist')[0].closest('article');
    expect(customCard).not.toBeNull();
    if (!customCard) {
      throw new Error('Expected a metadata card for the manually added key');
    }

    fireEvent.change(within(customCard).getByLabelText('Quality'), {
      target: { value: 'best' },
    });
    fireEvent.click(within(customCard).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          modelKey: 'agent-specialist',
          qualityTier: 'best',
        }),
      ),
    );
  });

  it('uses the French catalogue label and badge labels', () => {
    mockMetadataQuery.mockReturnValue({
      data: existingResponse,
      isLoading: false,
      isError: false,
    });

    render(<ModelMetadataSettings catalogue={catalogue} isFrench />);

    expect(screen.getByText('Nova au quotidien')).toBeInTheDocument();
    expect(screen.getAllByText('Meilleur').length).toBeGreaterThan(0);
  });
});
