import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AdminCenterUsageLimitAdjustments from '../AdminCenterUsageLimitAdjustments';

const mockUpdateConfig = jest.fn();
const mockConfigData = {
  maxUsageResetsPerMonth: 2,
  updatedAt: null,
  updatedBy: null,
};

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/data-provider', () => ({
  useGetAdminUsageLimitAdjustmentConfigQuery: () => ({
    data: mockConfigData,
    isLoading: false,
    isError: false,
  }),
  useAdminUpdateUsageLimitAdjustmentConfigMutation: () => ({
    mutate: mockUpdateConfig,
    isLoading: false,
  }),
  useGetAdminUsageLimitAdjustmentsQuery: () => ({
    data: { requests: [], nextCursor: null },
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
  useGetAdminUsageLimitAdjustmentQuery: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: { max?: number }) => {
    const labels: Record<string, string> = {
      com_ui_admin_usage_requests: 'Usage & adjustments',
      com_ui_admin_usage_requests_config_label: 'Maximum resets per user',
      com_ui_admin_usage_requests_config_help: `Enter a whole number from 1 to ${options?.max}.`,
      com_ui_admin_usage_requests_empty: 'No requests',
      com_ui_save: 'Save',
    };
    return labels[key] ?? key;
  },
}));

describe('AdminCenterUsageLimitAdjustments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('saves the configured maximum number of monthly self-service resets', () => {
    render(<AdminCenterUsageLimitAdjustments />);

    const input = screen.getByRole('spinbutton', { name: 'Maximum resets per user' });
    expect(input).toHaveValue(2);

    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(mockUpdateConfig).toHaveBeenCalledWith(
      { maxUsageResetsPerMonth: 3 },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it('does not enable save for an out-of-range value', () => {
    render(<AdminCenterUsageLimitAdjustments />);

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '0' } });

    expect(screen.getByRole('spinbutton')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
