import React, { createRef } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import type { TUsageBreakdown } from 'librechat-data-provider';
import UsageLimitAdjustmentDialog from '../UsageLimitAdjustmentDialog';

const mockMutateAsync = jest.fn();
const mockShowToast = jest.fn();
const mockUsageBreakdownQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useApplyUsageLimitAdjustmentMutation: () => ({
    mutateAsync: mockMutateAsync,
    isLoading: false,
  }),
  useGetUsageBreakdownQuery: (...args: unknown[]) => mockUsageBreakdownQuery(...args),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/hooks', () => ({
  useLocalize:
    () =>
    (
      key: string,
      options?: { count?: number; limit?: number; credits?: string; percentage?: number },
    ) =>
      (
        ({
          com_ui_usage_limit_adjustment_title: 'Increase your usage limit',
          com_ui_usage_limit_adjustment_description: 'Changes apply immediately.',
          com_ui_usage_limit_adjustment_options: 'Choose an option',
          com_ui_usage_limit_reset: 'Reset monthly usage',
          com_ui_usage_limit_reset_description: 'Set usage to zero.',
          com_ui_usage_limit_reset_status: `${options?.count} of ${options?.limit} resets used`,
          com_ui_usage_limit_reset_unavailable: 'Available again next month.',
          com_ui_usage_limit_upgrade: 'Upgrade to Pro',
          com_ui_usage_limit_upgrade_active_description: 'Your account is already on the Pro plan.',
          com_ui_usage_limit_upgrade_active_status: 'Pro active',
          com_ui_usage_limit_upgrade_description: 'Change from Plus to Pro.',
          com_ui_usage_limit_upgrade_status: 'Plus → Pro',
          com_ui_usage_limit_justification: 'Justification',
          com_ui_usage_limit_justification_placeholder: 'Explain why',
          com_ui_usage_limit_adjustment_error:
            'Your changes could not be applied. Please try again.',
          com_ui_usage_limit_adjustment_success: 'Your usage limit changes were applied.',
          com_ui_usage_limit_apply: 'Apply changes',
          com_ui_usage_insights_title: 'Where your credits went',
          com_ui_usage_insights_total: `${options?.credits} credits analyzed`,
          com_ui_usage_insights_description: 'Based on existing billing records.',
          com_ui_usage_insights_empty: 'There is no credit usage to analyze.',
          com_ui_usage_insights_error: 'Usage details are temporarily unavailable.',
          com_ui_usage_insights_loading: 'Analyzing usage...',
          com_ui_usage_insights_by_model: 'By model',
          com_ui_usage_insights_by_reasoning: 'By reasoning effort',
          com_ui_usage_insights_other: 'Other',
          com_ui_usage_insights_unattributed: 'Not available',
          com_ui_usage_insights_recommendations: 'Ways to use fewer credits',
          com_ui_usage_insights_recommend_model: `Sol represents ${options?.percentage}% of your credits.`,
          com_ui_usage_insights_recommend_reasoning: `High reasoning represents ${options?.percentage}% of your credits.`,
          com_ui_usage_insights_recommend_concise: `Response tokens represent ${options?.percentage}% of your credits.`,
          com_ui_usage_insights_recommend_general: 'Start with a balanced configuration.',
          com_ui_usage_credits: 'credits',
          com_ui_high: 'High',
          com_ui_field_required: 'Required',
          com_ui_cancel: 'Cancel',
        }) as Record<string, string>
      )[key] ?? key,
}));

const usageBreakdown: TUsageBreakdown = {
  periodStart: '2026-09-01T00:00:00.000Z',
  totalCredits: 1_000,
  byModel: [
    { key: 'gpt-5.6-sol', credits: 700, percentage: 70 },
    { key: 'gpt-5.6-terra', credits: 300, percentage: 30 },
  ],
  byReasoningEffort: [
    { key: 'high', credits: 600, percentage: 60 },
    { key: 'low', credits: 400, percentage: 40 },
  ],
  byTokenType: [
    { key: 'completion', credits: 600, percentage: 60 },
    { key: 'prompt', credits: 400, percentage: 40 },
  ],
};

const renderDialog = ({
  canResetUsage = true,
  canUpgradeToPro = true,
  onOpenChange = jest.fn(),
}: {
  canResetUsage?: boolean;
  canUpgradeToPro?: boolean;
  onOpenChange?: jest.Mock;
} = {}) =>
  render(
    <UsageLimitAdjustmentDialog
      open
      onOpenChange={onOpenChange}
      canResetUsage={canResetUsage}
      canUpgradeToPro={canUpgradeToPro}
      usageResetCount={canResetUsage ? 0 : 2}
      usageResetLimit={2}
      triggerRef={createRef<HTMLButtonElement>()}
    />,
  );

describe('UsageLimitAdjustmentDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMutateAsync.mockResolvedValue({
      accountType: 'Plus',
      balance: { usage: 0, quota: 100, remaining: 100, usagePercentage: 0 },
    });
    mockUsageBreakdownQuery.mockReturnValue({
      data: usageBreakdown,
      isLoading: false,
      isFetching: false,
      isError: false,
    });
  });

  it('offers reset and Plus-to-Pro upgrade actions to Plus users', () => {
    const { getByRole, getByLabelText, getByText } = renderDialog();

    expect(getByRole('heading', { name: 'Increase your usage limit' })).toBeInTheDocument();
    expect(getByLabelText(/Reset monthly usage/)).toBeInTheDocument();
    expect(getByLabelText(/Upgrade to Pro/)).toBeInTheDocument();
    expect(getByText('0 of 2 resets used')).toBeInTheDocument();
    expect(getByText('Plus → Pro')).toBeInTheDocument();
    expect(getByRole('button', { name: 'Apply changes' })).toBeDisabled();
  });

  it('shows the current usage breakdown and bounded cost-saving recommendations', () => {
    const { getByRole, getByText } = renderDialog();

    expect(mockUsageBreakdownQuery).toHaveBeenCalledWith({ enabled: true });
    expect(getByRole('heading', { name: 'Where your credits went' })).toBeInTheDocument();
    expect(getByText('gpt-5.6-sol')).toBeInTheDocument();
    expect(getByText('High')).toBeInTheDocument();
    expect(getByText('Sol represents 70% of your credits.')).toBeInTheDocument();
    expect(getByText('High reasoning represents 60% of your credits.')).toBeInTheDocument();
    expect(getByText('Response tokens represent 60% of your credits.')).toBeInTheDocument();
  });

  it('keeps reset actions available when usage analysis cannot be loaded', () => {
    mockUsageBreakdownQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      isError: true,
    });
    const { getByRole, getByLabelText } = renderDialog();

    expect(getByRole('status')).toHaveTextContent('Usage details are temporarily unavailable.');
    expect(getByLabelText(/Reset monthly usage/)).toBeEnabled();
  });

  it('keeps the completed upgrade visible and disabled for Pro users', () => {
    const { getByLabelText, getByText } = renderDialog({ canUpgradeToPro: false });

    expect(getByLabelText(/Reset monthly usage/)).toBeInTheDocument();
    expect(getByLabelText(/Upgrade to Pro/)).toBeDisabled();
    expect(getByText('Your account is already on the Pro plan.')).toBeInTheDocument();
    expect(getByText('Pro active')).toBeInTheDocument();
  });

  it('disables resets for the rest of the month after the limit is reached', () => {
    const { getByLabelText, getByText } = renderDialog({ canResetUsage: false });

    expect(getByLabelText(/Reset monthly usage/)).toBeDisabled();
    expect(getByText('Available again next month.')).toBeInTheDocument();
    expect(getByText('2 of 2 resets used')).toBeInTheDocument();
  });

  it('requires an action and justification, then submits either or both actions', async () => {
    const onOpenChange = jest.fn();
    const { getByRole, getByLabelText } = renderDialog({ onOpenChange });
    const applyButton = getByRole('button', { name: 'Apply changes' });

    fireEvent.click(getByLabelText(/Reset monthly usage/));
    expect(applyButton).toBeDisabled();
    fireEvent.change(getByLabelText(/Justification/), {
      target: { value: '  Need more capacity for a briefing.  ' },
    });
    fireEvent.click(getByLabelText(/Upgrade to Pro/));
    fireEvent.click(applyButton);

    await waitFor(() =>
      expect(mockMutateAsync).toHaveBeenCalledWith({
        resetUsage: true,
        upgradeToPro: true,
        justification: 'Need more capacity for a briefing.',
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'Your usage limit changes were applied.',
      status: 'success',
    });
  });

  it('retains the form and announces an error when the operation fails', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('failed'));
    const onOpenChange = jest.fn();
    const { getByRole, getByLabelText } = renderDialog({ onOpenChange });

    fireEvent.click(getByLabelText(/Reset monthly usage/));
    fireEvent.change(getByLabelText(/Justification/), {
      target: { value: 'Need more capacity.' },
    });
    fireEvent.click(getByRole('button', { name: 'Apply changes' }));

    await waitFor(() =>
      expect(getByRole('alert')).toHaveTextContent(
        'Your changes could not be applied. Please try again.',
      ),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(getByLabelText(/Justification/)).toHaveValue('Need more capacity.');
  });
});
