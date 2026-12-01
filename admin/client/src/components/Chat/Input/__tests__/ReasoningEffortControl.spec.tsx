import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReasoningEffort } from 'librechat-data-provider';
import ReasoningEffortControl from '../ReasoningEffortControl';

const mockSetReasoningEffort = jest.fn();

jest.mock('@librechat/client', () => ({
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) => {
    const translations: Record<string, string> = {
      com_endpoint_openai_reasoning_effort: 'Reasoning effort help',
      com_endpoint_reasoning_effort: 'Reasoning Effort',
      com_ui_auto: 'Auto',
      com_ui_none: 'None',
      com_ui_minimal: 'Minimal',
      com_ui_low: 'Low',
      com_ui_medium: 'Medium',
      com_ui_high: 'High',
      com_ui_locked: 'Locked',
      com_ui_reasoning_saved_effective: `Saved ${values?.saved}. Using ${values?.effective} for this model.`,
    };

    return translations[key] ?? key;
  },
  useReasoningEffort: jest.fn(() => ({
    isVisible: true,
    displayEffort: 'high',
    supportedEfforts: ['', 'none', 'low', 'medium', 'high'],
    hasExplicitUserChoice: false,
    savedEffort: null,
    effectiveEffort: 'high',
    normalizedFromSaved: false,
    isLocked: false,
    isEditable: true,
  })),
  useSetIndexOptions: () => ({
    setOption: () => (value: string) => mockSetReasoningEffort(value),
  }),
}));

describe('ReasoningEffortControl', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the resolved effort label and supported options', () => {
    render(<ReasoningEffortControl conversation={null} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));

    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Auto' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'None' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'High' })).toBeInTheDocument();
  });

  it('persists the selected reasoning effort', () => {
    render(<ReasoningEffortControl conversation={null} />);

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Auto' }));

    expect(mockSetReasoningEffort).toHaveBeenCalledWith(ReasoningEffort.unset);
  });

  it('shows a locked badge and disables changes for locked agents', () => {
    const { useReasoningEffort } = jest.requireMock('~/hooks') as {
      useReasoningEffort: jest.Mock;
    };
    useReasoningEffort.mockReturnValue({
      isVisible: true,
      displayEffort: 'high',
      supportedEfforts: ['', 'none', 'low', 'medium', 'high'],
      hasExplicitUserChoice: false,
      savedEffort: null,
      effectiveEffort: 'high',
      normalizedFromSaved: false,
      isLocked: true,
      isEditable: false,
    });

    render(<ReasoningEffortControl conversation={null} />);

    expect(screen.getByRole('button', { name: 'Reasoning Effort: High' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(mockSetReasoningEffort).not.toHaveBeenCalled();
  });
});
