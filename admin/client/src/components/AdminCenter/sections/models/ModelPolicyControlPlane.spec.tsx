import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';
import type {
  AzureRetailPricesResponse,
  DeploymentModelCatalogueResponse,
  ModelAssignment,
  ModelPolicyAssignments,
  ModelPolicyDraft,
  ModelPolicyStateResponse,
  ModelPolicyValidationResult,
} from 'librechat-data-provider';
import ModelPolicyControlPlane from './ModelPolicyControlPlane';
import ModelPolicyAssignmentsView from './ModelPolicyAssignments';

const mockShowToast = jest.fn();
const mockValidate = jest.fn();
const mockSave = jest.fn();
const mockPublish = jest.fn();
const mockDiscard = jest.fn();
const mockRollback = jest.fn();
const mockCatalogueQuery = jest.fn();
const mockStateQuery = jest.fn();
const mockHistoryQuery = jest.fn();
const mockAzureRetailPricesQuery = jest.fn(
  (): { data: AzureRetailPricesResponse | undefined; isError?: boolean; refetch?: () => void } => ({
    data: undefined,
  }),
);

jest.mock('recoil', () => ({
  useRecoilValue: () => 'en-US',
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: { lang: {} },
}));

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    variant: _variant,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button {...props}>{children}</button>
  ),
  OGDialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  OGDialogTemplate: ({ title, main }: { title: string; main: React.ReactNode }) => (
    <div>
      <h2>{title}</h2>
      {main}
    </div>
  ),
  Spinner: () => <span data-testid="spinner" />,
  Tabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TabsContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TabsList: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string | number>) => {
    const labels: Record<string, string> = {
      com_ui_admin_model_policy_title: 'Model control plane',
      com_ui_admin_model_policy_change_summary: 'Change summary',
      com_ui_admin_model_policy_save_draft: 'Save draft',
      com_ui_admin_model_policy_validate: 'Validate',
      com_ui_admin_model_policy_publish: 'Publish',
      com_ui_admin_model_policy_discard_draft: 'Discard draft',
      com_ui_admin_model_policy_discard_changes: 'Discard changes',
      com_ui_admin_model_policy_discard_draft_confirm: 'Discard this saved draft?',
      com_ui_admin_model_policy_catalogue_changed: 'The deployment catalogue changed',
      com_ui_admin_model_policy_rebase_catalogue: 'Use current catalogue',
      com_ui_admin_model_policy_assignments_title: 'Role assignments',
      com_ui_admin_model_policy_pricing_title: 'Direct CAD pricing and PTU',
      com_ui_admin_model_policy_catalogue_title: 'Deployment catalogue',
      com_ui_admin_model_policy_history_title: 'Published history',
      com_ui_admin_model_policy_load_error: 'The model policy could not be loaded.',
      com_ui_admin_model_policy_retry: 'Try again',
      com_ui_admin_model_policy_issue_catalogue_version_mismatch:
        'The deployment catalogue changed. Refresh before continuing.',
    };
    if (key === 'com_ui_admin_model_policy_draft_version') {
      return `Draft version ${values?.version ?? ''}`;
    }
    return labels[key] ?? key;
  },
}));

jest.mock('~/data-provider', () => ({
  useGetAdminModelPolicyCatalogueQuery: () => mockCatalogueQuery(),
  useGetAdminModelPolicyStateQuery: () => mockStateQuery(),
  useGetAdminModelPolicyHistoryQuery: () => mockHistoryQuery(),
  useGetAdminAzureRetailPricesQuery: () => mockAzureRetailPricesQuery(),
  useAdminValidateModelPolicyMutation: () => ({
    mutateAsync: mockValidate,
    isLoading: false,
  }),
  useAdminSaveModelPolicyDraftMutation: () => ({ mutateAsync: mockSave, isLoading: false }),
  useAdminDiscardModelPolicyDraftMutation: () => ({
    mutateAsync: mockDiscard,
    isLoading: false,
  }),
  useAdminPublishModelPolicyMutation: () => ({ mutateAsync: mockPublish, isLoading: false }),
  useAdminRollbackModelPolicyMutation: () => ({ mutateAsync: mockRollback, isLoading: false }),
}));

const mockModelMetadataSettingsLabel = 'Model menu presentation';

jest.mock('./ModelMetadataSettings', () => ({
  __esModule: true,
  default: () => <div>{mockModelMetadataSettingsLabel}</div>,
}));

const catalogueVersion = 'b'.repeat(64);
const assignment: ModelAssignment = {
  modelId: 'gpt-5.6-terra',
  preset: {
    reasoningEffort: 'medium',
    verbosity: 'auto',
    allowUserReasoningOverride: true,
    onUnavailable: 'fail_closed',
  },
};
const assignments = Object.fromEntries(
  MODEL_ASSIGNMENT_KEYS.map((key) => [key, assignment]),
) as ModelPolicyAssignments;
const catalogueResponse: DeploymentModelCatalogueResponse = {
  catalogue: {
    schemaVersion: 1,
    catalogueVersion,
    generatedAt: '2026-08-07T16:00:00.000Z',
    models: [
      {
        id: 'gpt-5.6-terra',
        label: 'GPT-5.6 Terra',
        provider: 'azureOpenAI',
        endpoint: 'unclassified',
        model: 'gpt-5.6-terra',
        availability: 'available',
        capabilities: {
          classifications: ['unclassified'],
          reasoningEfforts: ['auto', 'medium'],
          verbosityLevels: ['auto'],
          supportsTools: true,
          supportsVision: true,
          supportsCodeInterpreter: true,
          supportsWebSearch: true,
          supportsDeepResearch: false,
        },
      },
    ],
    fallbackAssignments: assignments,
  },
  deploymentStatus: {
    state: 'ready',
    availableModels: 1,
    unavailableModels: 0,
    misconfiguredModels: 0,
  },
};
const draftPolicy: ModelPolicyDraft = {
  schemaVersion: 1,
  scope: { kind: 'global', key: 'global' },
  status: 'draft',
  version: 2,
  catalogueVersion,
  changeSummary: 'Initial draft',
  assignments,
  billing: [
    {
      modelId: 'gpt-5.6-terra',
      ptuBacked: true,
      pricing: { inputCadPerMillion: 2.5, outputCadPerMillion: 15 },
    },
  ],
  createdBy: { id: 'admin-1' },
  createdAt: '2026-08-07T16:00:00.000Z',
  updatedBy: { id: 'admin-1' },
  updatedAt: '2026-08-07T16:15:00.000Z',
};
const state: ModelPolicyStateResponse = { draft: draftPolicy, published: null };
const refetch = jest.fn();

describe('ModelPolicyControlPlane', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAzureRetailPricesQuery.mockReturnValue({ data: undefined });
    mockCatalogueQuery.mockReturnValue({
      data: catalogueResponse,
      isLoading: false,
      isError: false,
      refetch,
    });
    mockStateQuery.mockReturnValue({ data: state, isLoading: false, isError: false, refetch });
    mockHistoryQuery.mockReturnValue({
      data: { policies: [] },
      isLoading: false,
      isError: false,
      refetch,
    });
    mockSave.mockResolvedValue({ policy: draftPolicy });
    mockValidate.mockResolvedValue({ validation: { valid: true, issues: [] } });
    mockPublish.mockResolvedValue({ policy: { ...draftPolicy, status: 'published' } });
    mockDiscard.mockResolvedValue({ discardedVersion: draftPolicy.version });
  });

  it.each([
    [false, 'Everyday Nova'],
    [true, 'Nova au quotidien'],
  ])('distinguishes role icons and model identity in French=%s', (isFrench, label) => {
    const catalogue = {
      ...catalogueResponse.catalogue,
      models: [
        {
          ...catalogueResponse.catalogue.models[0],
          label: 'Everyday Nova',
          labelFr: 'Nova au quotidien',
        },
      ],
    };
    const onChange = jest.fn();
    const { container } = render(
      <ModelPolicyAssignmentsView
        catalogue={catalogue}
        assignments={assignments}
        isFrench={isFrench}
        onChange={onChange}
      />,
    );
    expect(screen.getAllByRole('option', { name: label + ' — gpt-5.6-terra' })).toHaveLength(
      MODEL_ASSIGNMENT_KEYS.length,
    );
    const legends = container.querySelectorAll('legend');
    expect(legends).toHaveLength(MODEL_ASSIGNMENT_KEYS.length);
    for (const legend of legends) {
      expect(legend).not.toHaveTextContent(/^$/);
      expect(legend.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
    const select = screen.getByLabelText(
      'com_ui_admin_model_policy_role_chat — com_ui_admin_model_policy_model',
    );
    select.focus();
    expect(select).toHaveFocus();
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange).toHaveBeenCalledWith('chat_default', expect.objectContaining({ modelId: '' }));
  });

  it('renders loading and error states', () => {
    mockCatalogueQuery.mockReturnValueOnce({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch,
    });
    mockStateQuery.mockReturnValueOnce({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch,
    });
    const { rerender } = render(<ModelPolicyControlPlane />);
    expect(screen.getByTestId('spinner')).toBeInTheDocument();

    mockCatalogueQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });
    mockStateQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    rerender(<ModelPolicyControlPlane />);
    expect(screen.getByText('The model policy could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('renders all policy workspaces from the deployment catalogue', async () => {
    render(<ModelPolicyControlPlane />);

    await screen.findByText('Model control plane');
    expect(screen.getByText('Role assignments')).toBeInTheDocument();
    expect(screen.getByText('Direct CAD pricing and PTU')).toBeInTheDocument();
    expect(screen.getByText('Model menu presentation')).toBeInTheDocument();
    expect(screen.getByText('Deployment catalogue')).toBeInTheDocument();
    expect(screen.getByText('Published history')).toBeInTheDocument();
    expect(screen.getAllByText('GPT-5.6 Terra').length).toBeGreaterThan(0);
  });

  it('exposes independent Describe and new-agent runtime assignments', async () => {
    render(<ModelPolicyControlPlane />);

    await screen.findByText('Model control plane');
    expect(
      screen.getByText('com_ui_admin_model_policy_role_agent_builder_describe'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_admin_model_policy_role_agent_builder_runtime'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_ui_admin_model_policy_role_agent_builder_runtime_note'),
    ).toBeInTheDocument();
  });

  it('offers None reasoning even when the model catalogue omits it', async () => {
    render(<ModelPolicyControlPlane />);

    await screen.findByText('Model control plane');
    const reasoningSelects = screen.getAllByText('com_ui_admin_model_policy_value_none');
    expect(reasoningSelects.length).toBe(MODEL_ASSIGNMENT_KEYS.length);
  });

  it('loads optional retail suggestions on request and explains failure', async () => {
    const fetchPrices = jest.fn();
    mockAzureRetailPricesQuery.mockReturnValue({
      data: undefined,
      isError: true,
      refetch: fetchPrices,
    });
    render(<ModelPolicyControlPlane />);
    await screen.findByText('Model control plane');
    expect(fetchPrices).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_admin_model_policy_load_retail_prices' }),
    );
    expect(fetchPrices).toHaveBeenCalledTimes(1);
    expect(screen.getByText('com_ui_admin_model_policy_retail_prices_unavailable')).toHaveAttribute(
      'role',
      'alert',
    );
    expect(screen.getByText('Direct CAD pricing and PTU')).toBeInTheDocument();
  });

  it('applies an Azure retail price suggestion only when the admin asks for it', async () => {
    mockAzureRetailPricesQuery.mockReturnValue({
      data: {
        region: 'canadaeast',
        currencyCode: 'CAD',
        retrievedAt: '2026-08-07T12:00:00.000Z',
        suggestions: [{ modelKey: 'gpt5.6terra', inputCadPerMillion: 3.25 }],
      },
    });

    render(<ModelPolicyControlPlane />);
    await screen.findByText('Model control plane');

    const inputRate = screen.getByLabelText('com_ui_admin_model_policy_input_rate');
    expect(inputRate).toHaveValue(2.5);

    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_admin_model_policy_pricing_apply' }),
    );
    expect(inputRate).toHaveValue(3.25);
  });

  it('saves with concurrency fields, validates, then publishes the saved draft', async () => {
    render(<ModelPolicyControlPlane />);
    const summary = await screen.findByLabelText('Change summary');
    fireEvent.change(summary, { target: { value: 'Move PTU capacity' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() =>
      expect(mockSave).toHaveBeenCalledWith(
        expect.objectContaining({
          catalogueVersion,
          changeSummary: 'Move PTU capacity',
          expectedVersion: 2,
          expectedUpdatedAt: '2026-08-07T16:15:00.000Z',
          billing: [expect.objectContaining({ modelId: 'gpt-5.6-terra', ptuBacked: true })],
        }),
      ),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await waitFor(() => expect(mockValidate).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() =>
      expect(mockPublish).toHaveBeenCalledWith({
        expectedVersion: 2,
        expectedUpdatedAt: '2026-08-07T16:15:00.000Z',
      }),
    );
  });

  it('explains the MongoDB transaction requirement when publication is unavailable', async () => {
    mockPublish.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 503, data: { error_code: 'MODEL_POLICY_ATOMIC_WRITE_UNAVAILABLE' } },
    });
    render(<ModelPolicyControlPlane />);
    fireEvent.click(await screen.findByRole('button', { name: 'Validate' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'com_ui_admin_model_policy_atomic_write_unavailable',
        }),
      ),
    );
    expect(mockDiscard).not.toHaveBeenCalled();
  });

  it('presents catalogue conflicts as bilingual-ready guidance and blocks publication', async () => {
    mockValidate.mockResolvedValueOnce({
      validation: {
        valid: false,
        issues: [
          {
            code: 'catalogue_version_mismatch',
            path: ['catalogueVersion'],
            messageKey: 'model_policy.validation.catalogue_version_mismatch',
          },
        ],
      },
    });
    render(<ModelPolicyControlPlane />);

    fireEvent.click(await screen.findByRole('button', { name: 'Validate' }));

    expect(
      await screen.findByText('The deployment catalogue changed. Refresh before continuing.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('invalidates approval when the server draft changes after validation', async () => {
    const { rerender } = render(<ModelPolicyControlPlane />);
    fireEvent.click(await screen.findByRole('button', { name: 'Validate' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());

    mockStateQuery.mockReturnValue({
      data: {
        ...state,
        draft: { ...draftPolicy, updatedAt: '2026-08-07T16:30:00.000Z' },
      },
      isLoading: false,
      isError: false,
      refetch,
    });
    rerender(<ModelPolicyControlPlane />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled());
  });

  it('ignores dirty validation that resolves after local changes are discarded', async () => {
    let resolveValidation!: (result: { validation: ModelPolicyValidationResult }) => void;
    mockValidate.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveValidation = resolve;
      }),
    );
    render(<ModelPolicyControlPlane />);

    fireEvent.change(await screen.findByLabelText('Change summary'), {
      target: { value: 'Pending local validation' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await waitFor(() => expect(mockValidate).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    resolveValidation({ validation: { valid: true, issues: [] } });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled());
  });

  it('ignores validation that resolves after the deployment catalogue changes', async () => {
    let resolveValidation!: (result: { validation: ModelPolicyValidationResult }) => void;
    mockValidate.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveValidation = resolve;
      }),
    );
    const { rerender } = render(<ModelPolicyControlPlane />);

    fireEvent.click(await screen.findByRole('button', { name: 'Validate' }));
    await waitFor(() => expect(mockValidate).toHaveBeenCalled());
    mockCatalogueQuery.mockReturnValue({
      data: {
        ...catalogueResponse,
        catalogue: { ...catalogueResponse.catalogue, catalogueVersion: 'c'.repeat(64) },
      },
      isLoading: false,
      isError: false,
      refetch,
    });
    rerender(<ModelPolicyControlPlane />);
    resolveValidation({ validation: { valid: true, issues: [] } });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(mockPublish).not.toHaveBeenCalled();
  });

  it('discards the exact saved draft after operator confirmation', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(true);
    render(<ModelPolicyControlPlane />);

    fireEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));

    await waitFor(() =>
      expect(mockDiscard).toHaveBeenCalledWith({
        expectedVersion: 2,
        expectedUpdatedAt: '2026-08-07T16:15:00.000Z',
      }),
    );
    confirm.mockRestore();
  });
});
