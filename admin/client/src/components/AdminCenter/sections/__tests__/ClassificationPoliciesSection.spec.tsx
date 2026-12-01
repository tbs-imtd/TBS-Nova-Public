import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@testing-library/react';
import type { TAdminClassificationPoliciesResponse } from 'librechat-data-provider';
import { ClassificationPoliciesSection } from '../AdminCenterSecurity';

const mockQuery = jest.fn();
const mockSave = jest.fn();
const mockRefetch = jest.fn();
const mockToast = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: [] } }),
}));
jest.mock('~/data-provider', () => ({
  useGetAdminProtectedBQuery: () => mockQuery(),
  useAdminUpdateProtectedBMutation: () => ({ mutate: mockSave, isLoading: false }),
}));
jest.mock('../../components', () => ({ MetricCard: () => null }));
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));

const data: TAdminClassificationPoliciesResponse = {
  policies: {
    protected_b: {
      enabled: true,
      allowedModels: { azureOpenAI: ['hidden-old-model'] },
      allowedTools: [],
      allowActions: false,
      defaultAgentId: null,
    },
    unclassified: {
      enabled: true,
      allowedModels: { azureOpenAI: ['hidden-old-model', 'gpt-6-sol'] },
      allowedTools: [],
      allowActions: false,
      defaultAgentId: null,
    },
  },
  cabinetConfidenceCaveatEnabled: false,
  availableModels: { azureOpenAI: ['gpt-6-sol'] },
  availableTools: [],
  updatedAt: null,
  updatedBy: null,
  updatedByName: null,
  updatedByEmail: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockQuery.mockReturnValue({ data, isError: false, isFetching: false, refetch: mockRefetch });
});

it('preserves hidden grants when toggling a configured model with the keyboard', async () => {
  const user = userEvent.setup();
  render(<ClassificationPoliciesSection />);
  const modelSwitch = screen.getByRole('switch', {
    name: 'com_ui_classification_protected_b azureOpenAI gpt-6-sol',
  });
  modelSwitch.focus();
  await user.keyboard(' ');
  await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({
      policies: expect.objectContaining({
        protected_b: expect.objectContaining({
          allowedModels: { azureOpenAI: ['hidden-old-model', 'gpt-6-sol'] },
        }),
        unclassified: data.policies.unclassified,
      }),
    }),
    expect.anything(),
  );
});

it('preserves hidden unclassified grants when toggling all visible models back on', async () => {
  const user = userEvent.setup();
  render(<ClassificationPoliciesSection />);
  const modelSwitch = screen.getByRole('switch', {
    name: 'com_ui_classification_unclassified azureOpenAI gpt-6-sol',
  });
  await user.click(modelSwitch);
  await user.click(modelSwitch);
  await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
  expect(mockSave.mock.calls[0][0].policies.unclassified.allowedModels).toEqual(
    data.policies.unclassified.allowedModels,
  );
});

it('announces catalogue errors and permits retry without exposing save', async () => {
  mockQuery.mockReturnValue({ data, isError: true, isFetching: false, refetch: mockRefetch });
  const user = userEvent.setup();
  render(<ClassificationPoliciesSection />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'com_ui_admin_classification_models_load_error',
  );
  expect(screen.queryByRole('button', { name: 'com_ui_save' })).not.toBeInTheDocument();
  await user.tab();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(mockRefetch).toHaveBeenCalledTimes(1));
});

it('disables saving during catalogue refresh', () => {
  mockQuery.mockReturnValue({ data, isError: false, isFetching: true });
  render(<ClassificationPoliciesSection />);
  expect(screen.getByRole('button', { name: 'com_ui_save' })).toBeDisabled();
});

describe('Cabinet confidences and other caveats switch', () => {
  const getCaveatSwitch = () =>
    screen.getByRole('switch', { name: 'com_ui_admin_cabinet_confidence_caveat' });

  it('exposes its description and reflects the stored setting', () => {
    mockQuery.mockReturnValue({
      data: { ...data, cabinetConfidenceCaveatEnabled: true },
      isError: false,
      isFetching: false,
      refetch: mockRefetch,
    });
    render(<ClassificationPoliciesSection />);
    expect(getCaveatSwitch()).toHaveAccessibleDescription(
      'com_ui_admin_cabinet_confidence_caveat_desc',
    );
    expect(getCaveatSwitch()).toBeChecked();
  });

  it('sends the toggled setting with the existing save', async () => {
    const user = userEvent.setup();
    render(<ClassificationPoliciesSection />);
    expect(getCaveatSwitch()).not.toBeChecked();
    getCaveatSwitch().focus();
    await user.keyboard(' ');
    expect(getCaveatSwitch()).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'com_ui_save' }));
    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        cabinetConfidenceCaveatEnabled: true,
        policies: expect.objectContaining({ unclassified: data.policies.unclassified }),
      }),
      expect.anything(),
    );
  });
});
