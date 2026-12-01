import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AgentsTab from '../agents/AgentsTab';

const mockShowToast = jest.fn();
const mockMutateAsyncGovernance = jest.fn();
const mockMutateAsyncMigrate = jest.fn();
const mockUseGetAdminAgentsQuery = jest.fn();
const mockUseGetAdminAgentCategoriesQuery = jest.fn();
const mockUseGetAdminAgentModelUsageQuery = jest.fn();
const mockUseGetAdminModelPolicyCatalogueQuery = jest.fn();

jest.mock('@librechat/client', () => ({
  OGDialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  OGDialogTemplate: ({
    title,
    description,
    main,
  }: {
    title: string;
    description: string;
    main: React.ReactNode;
  }) => (
    <div>
      <h2>{title}</h2>
      <p>{description}</p>
      {main}
    </div>
  ),
  useToastContext: () => ({ showToast: mockShowToast }),
  Input: ({
    value,
    onChange,
    placeholder,
    list,
    disabled,
  }: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      list={list}
      disabled={disabled}
    />
  ),
  Dropdown: ({
    value,
    options,
    onChange,
    disabled,
    ariaLabel,
  }: {
    value?: string;
    options: Array<{ value: string; label: string }>;
    onChange: (value: string) => void;
    disabled?: boolean;
    ariaLabel?: string;
  }) => (
    <select
      aria-label={ariaLabel}
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value || 'all'} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  Spinner: () => null,
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('~/data-provider', () => ({
  useGetAdminAgentsQuery: (...args: unknown[]) => mockUseGetAdminAgentsQuery(...args),
  useGetAdminAgentCategoriesQuery: (...args: unknown[]) =>
    mockUseGetAdminAgentCategoriesQuery(...args),
  useGetAdminAgentModelUsageQuery: (...args: unknown[]) =>
    mockUseGetAdminAgentModelUsageQuery(...args),
  useAdminUpdateAgentGovernanceMutation: () => ({
    mutateAsync: mockMutateAsyncGovernance,
    isLoading: false,
  }),
  useAdminBulkMigrateAgentModelsMutation: () => ({
    mutateAsync: mockMutateAsyncMigrate,
    isLoading: false,
  }),
  useGetAdminModelPolicyCatalogueQuery: (...args: unknown[]) =>
    mockUseGetAdminModelPolicyCatalogueQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ isAuthenticated: true }),
  useLocalize: () => (key: string, values?: Record<string, string | number>) => {
    if (key === 'com_ui_admin_agents_total') {
      return `${values?.count ?? 0} agents`;
    }
    if (key === 'com_ui_admin_agents_select_all_matching') {
      return `Select all ${values?.count ?? 0} agents matching this provider/model`;
    }
    if (key === 'com_ui_admin_agents_all_matching_selected') {
      return `All ${values?.count ?? 0} agents matching this provider/model are selected.`;
    }
    if (key === 'com_ui_admin_agents_bulk_change_model_message') {
      return `Migrate ${values?.count ?? 0} selected agents`;
    }
    if (key === 'com_ui_admin_agents_bulk_model_success') {
      return `${values?.count ?? 0} agents updated to ${values?.model ?? ''}.`;
    }
    if (key === 'com_ui_admin_agents_select_page_hint') {
      return `${values?.count ?? 0} agents on this page are selected.`;
    }
    if (key === 'com_ui_admin_agents_model_option') {
      return `${values?.model ?? ''} (${values?.count ?? 0})`;
    }
    const labels: Record<string, string> = {
      com_ui_admin_agents_bulk_change_model: 'Migrate model',
      com_ui_admin_agents_bulk_change_model_title: 'Migrate agent model',
      com_ui_admin_agents_bulk_change_model_help: 'Owners will receive a bilingual alert.',
      com_ui_admin_agents_destination_provider: 'Destination provider',
      com_ui_admin_agents_destination_model: 'Destination model',
      com_ui_admin_agents_destination_none: 'No models are configured for this deployment.',
      com_ui_admin_agents_filter_provider_label: 'Provider',
      com_ui_admin_agents_filter_model_label: 'Model',
      com_ui_admin_filter_all: 'All',
      com_ui_admin_agents_search_placeholder: 'Search agents',
      com_ui_admin_agents_status_label: 'Lifecycle status',
      com_ui_admin_agents_visibility_label: 'Visibility',
      com_ui_admin_agents_filter_category_label: 'Category',
      com_ui_admin_agents_filter_official_label: 'Official',
      com_ui_admin_agents_filter_official_yes: 'Official only',
      com_ui_admin_agents_filter_official_no: 'Not official',
      com_ui_admin_agents_status_total: 'Total',
      com_ui_admin_agents_status_draft: 'Draft',
      com_ui_admin_agents_status_in_review: 'In Review',
      com_ui_admin_agents_status_published: 'Published',
      com_ui_admin_agents_status_disabled: 'Disabled',
      com_ui_admin_agents_status_archived: 'Archived',
      com_ui_admin_agents_status_deleted: 'Deleted',
      com_ui_admin_agents_visibility_private: 'Private',
      com_ui_admin_agents_visibility_shared: 'Shared',
      com_ui_admin_agents_visibility_marketplace: 'Marketplace',
      com_ui_admin_agents_owner: 'Owner',
      com_ui_admin_agents_updated: 'Updated',
      com_ui_admin_agents_model: 'Model',
      com_ui_admin_agents_empty: 'No agents found.',
      com_ui_admin_agents_expand: 'Expand',
      com_ui_admin_agents_collapse: 'Collapse',
      com_ui_admin_agents_publish: 'Publish',
      com_ui_admin_agents_disable: 'Disable',
      com_ui_admin_agents_archive: 'Archive',
      com_ui_name: 'Name',
      com_ui_select_all: 'Select all',
      com_ui_cancel: 'Cancel',
      com_ui_confirm: 'Confirm',
      com_ui_loading: 'Loading',
      com_ui_unknown: 'Unknown',
      com_ui_admin_users_selected: 'selected',
    };
    return labels[key] ?? key;
  },
}));

jest.mock('~/components/AdminCenter/components/TablePagination', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/AdminCenter/sections/agents/AgentStatusSummary', () => ({
  __esModule: true,
  default: () => null,
}));

describe('AgentsTab bulk model migration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseGetAdminAgentCategoriesQuery.mockReturnValue({ data: [] });
    mockUseGetAdminModelPolicyCatalogueQuery.mockReturnValue({
      data: {
        catalogue: {
          models: [
            {
              endpoint: 'openAI',
              model: 'gpt-4o',
              availability: 'available',
            },
            {
              endpoint: 'openAI',
              model: 'gpt-4o-mini',
              availability: 'available',
            },
          ],
        },
      },
      isFetched: true,
      isLoading: false,
    });
    mockUseGetAdminAgentModelUsageQuery.mockReturnValue({
      data: {
        models: [{ provider: 'openAI', model: 'legacy-model', count: 2 }],
      },
    });
    mockUseGetAdminAgentsQuery.mockImplementation((params: { limit?: number }) => {
      if (params?.limit === 1) {
        return {
          data: {
            total: 2,
            statusCounts: {
              draft: 0,
              published: 2,
              in_review: 0,
              disabled: 0,
              archived: 0,
              deleted: 0,
            },
          },
          isLoading: false,
        };
      }

      return {
        data: {
          total: 2,
          agents: [
            {
              id: 'agent_one',
              name: 'Agent One',
              name_en: 'Agent One',
              provider: 'openAI',
              model: 'legacy-model',
              governance: { status: 'published' },
              visibility: 'private',
              owner: { id: 'owner-1', name: 'Owner One' },
              updatedAt: '2026-07-01T00:00:00.000Z',
            },
            {
              id: 'agent_two',
              name: 'Agent Two',
              name_en: 'Agent Two',
              provider: 'openAI',
              model: 'legacy-model',
              governance: { status: 'published' },
              visibility: 'private',
              owner: { id: 'owner-2', name: 'Owner Two' },
              updatedAt: '2026-07-01T00:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      };
    });
    mockMutateAsyncMigrate.mockResolvedValue({
      matched: 2,
      succeeded: 2,
      failed: 0,
      errors: [],
      ownersNotified: 2,
      notificationErrors: [],
    });
  });

  it('offers the provider/model pairs agents actually use, including retired models', () => {
    render(<AgentsTab />);

    const providerSelect = screen.getByLabelText('Provider');
    expect(providerSelect).not.toBeDisabled();
    expect(within(providerSelect).getByRole('option', { name: 'OpenAI' })).toBeInTheDocument();

    fireEvent.change(providerSelect, { target: { value: 'openAI' } });

    const modelSelect = screen.getByLabelText('Model');
    expect(modelSelect).not.toBeDisabled();
    expect(
      within(modelSelect).getByRole('option', { name: 'legacy-model (2)' }),
    ).toBeInTheDocument();
  });

  it('only offers available destinations from the deployment model catalogue', () => {
    mockUseGetAdminModelPolicyCatalogueQuery.mockReturnValue({
      data: {
        catalogue: {
          models: [
            { endpoint: 'openAI', model: 'gpt-4o', availability: 'available' },
            { endpoint: 'anthropic', model: 'claude-opus-4-5', availability: 'unavailable' },
          ],
        },
      },
      isFetched: true,
      isLoading: false,
    });

    render(<AgentsTab />);

    fireEvent.click(screen.getAllByLabelText('com_ui_select_agent_name')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Migrate model' }));

    const providerSelect = screen.getByLabelText('Destination provider');
    expect(within(providerSelect).getByRole('option', { name: 'OpenAI' })).toBeInTheDocument();
    expect(within(providerSelect).queryByRole('option', { name: 'Anthropic' })).toBeNull();
  });

  it('waits for the deployment model catalogue before reporting no destinations', () => {
    mockUseGetAdminModelPolicyCatalogueQuery.mockReturnValue({
      data: undefined,
      isFetched: false,
      isLoading: true,
    });

    render(<AgentsTab />);

    fireEvent.click(screen.getAllByLabelText('com_ui_select_agent_name')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Migrate model' }));

    expect(mockUseGetAdminModelPolicyCatalogueQuery).toHaveBeenCalledWith();
    expect(screen.getByText('Loading')).toBeInTheDocument();
    expect(screen.queryByText('No models are configured for this deployment.')).toBeNull();
    expect(screen.getByLabelText('Destination provider')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  it('blocks migration when the catalogue has no available models', () => {
    mockUseGetAdminModelPolicyCatalogueQuery.mockReturnValue({
      data: {
        catalogue: {
          models: [{ endpoint: 'openAI', model: 'gpt-4o', availability: 'misconfigured' }],
        },
      },
      isFetched: true,
      isLoading: false,
    });

    render(<AgentsTab />);

    fireEvent.click(screen.getAllByLabelText('com_ui_select_agent_name')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Migrate model' }));

    expect(screen.getByText('No models are configured for this deployment.')).toBeInTheDocument();
    expect(screen.getByLabelText('Destination provider')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  it('migrates a single selected agent without a provider/model filter', async () => {
    render(<AgentsTab />);

    fireEvent.click(screen.getAllByLabelText('com_ui_select_agent_name')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Migrate model' }));

    expect(screen.getByText('Migrate 1 selected agents')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Destination model'), {
      target: { value: 'gpt-4o-mini' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(mockMutateAsyncMigrate).toHaveBeenCalledWith({
        destinationProvider: 'openAI',
        destinationModel: 'gpt-4o-mini',
        agentIds: ['agent_one'],
      });
    });
  });

  it('migrates all matching agents after filtering by provider/model and selecting all', async () => {
    render(<AgentsTab />);

    fireEvent.change(screen.getByLabelText('Provider'), {
      target: { value: 'openAI' },
    });
    fireEvent.change(screen.getByLabelText('Model'), {
      target: { value: 'legacy-model' },
    });

    fireEvent.click(screen.getByLabelText('Select all'));
    fireEvent.click(screen.getByRole('button', { name: 'Migrate model' }));

    expect(screen.getByText('Migrate 2 selected agents')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Destination provider'), {
      target: { value: 'openAI' },
    });
    fireEvent.change(screen.getByLabelText('Destination model'), {
      target: { value: 'gpt-4o-mini' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(mockMutateAsyncMigrate).toHaveBeenCalledWith({
        sourceProvider: 'openAI',
        sourceModel: 'legacy-model',
        destinationProvider: 'openAI',
        destinationModel: 'gpt-4o-mini',
      });
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '2 agents updated to openAI/gpt-4o-mini.',
      }),
    );
  });

  it('limits select-all-matching to the model migration action', () => {
    mockUseGetAdminAgentsQuery.mockImplementation((params: { limit?: number }) => {
      if (params?.limit === 1) {
        return {
          data: {
            total: 3,
            statusCounts: { published: 3 },
          },
          isLoading: false,
        };
      }

      return {
        data: {
          total: 3,
          agents: [
            {
              id: 'agent_one',
              name: 'Agent One',
              name_en: 'Agent One',
              provider: 'openAI',
              model: 'legacy-model',
              governance: { status: 'published' },
              visibility: 'private',
              updatedAt: '2026-07-01T00:00:00.000Z',
            },
            {
              id: 'agent_two',
              name: 'Agent Two',
              name_en: 'Agent Two',
              provider: 'openAI',
              model: 'legacy-model',
              governance: { status: 'published' },
              visibility: 'private',
              updatedAt: '2026-07-01T00:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      };
    });
    render(<AgentsTab />);

    fireEvent.change(screen.getByLabelText('Provider'), {
      target: { value: 'openAI' },
    });
    fireEvent.change(screen.getByLabelText('Model'), {
      target: { value: 'legacy-model' },
    });
    fireEvent.click(screen.getByLabelText('Select all'));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Select all 3 agents matching this provider/model',
      }),
    );

    expect(screen.getByRole('button', { name: 'Migrate model' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
  });
});
