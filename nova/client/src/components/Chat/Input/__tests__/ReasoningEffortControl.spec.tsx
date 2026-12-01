import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReasoningEffort } from 'librechat-data-provider';
import { RecoilRoot } from 'recoil';
import ReasoningEffortControl from '../ReasoningEffortControl';

const mockSetReasoningEffort = jest.fn();

jest.mock('@librechat/client', () => ({
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
  Slider: ({
    value,
    min = 0,
    max,
    step = 1,
    onValueChange,
    'aria-label': ariaLabel,
  }: {
    value: number[];
    min?: number;
    max: number;
    step?: number;
    onValueChange?: (value: number[]) => void;
    'aria-label': string;
  }) => (
    <input
      type="range"
      aria-label={ariaLabel}
      min={min}
      max={max}
      step={step}
      value={value[0]}
      onChange={(event) => onValueChange?.([Number(event.target.value)])}
    />
  ),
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

const renderControl = () =>
  render(
    <RecoilRoot>
      <ReasoningEffortControl conversation={null} />
    </RecoilRoot>,
  );

describe('ReasoningEffortControl', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders a slider dialog with detents, end labels, and an Auto chip', () => {
    renderControl();

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));

    expect(screen.getByRole('dialog', { name: 'Reasoning Effort' })).toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: 'Reasoning Effort' });
    expect(slider).toHaveValue('3');
    expect(slider).toHaveAttribute('max', '3');
    expect(screen.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('None')).toBeInTheDocument();
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);
  });

  it('applies a dragged effort immediately and keeps the dialog open', () => {
    renderControl();

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Reasoning Effort' }), {
      target: { value: '2' },
    });

    expect(mockSetReasoningEffort).toHaveBeenCalledWith(ReasoningEffort.medium);
    expect(screen.getByRole('dialog', { name: 'Reasoning Effort' })).toBeInTheDocument();
  });

  it('selects Auto via the chip', () => {
    renderControl();

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));
    fireEvent.click(screen.getByRole('button', { name: 'Auto' }));

    expect(mockSetReasoningEffort).toHaveBeenCalledWith(ReasoningEffort.unset);
  });

  it('exits Auto when the slider is moved', () => {
    const { useReasoningEffort } = jest.requireMock('~/hooks') as {
      useReasoningEffort: jest.Mock;
    };
    useReasoningEffort.mockReturnValue({
      isVisible: true,
      displayEffort: '',
      supportedEfforts: ['', 'none', 'low', 'medium', 'high'],
      hasExplicitUserChoice: true,
      savedEffort: '',
      effectiveEffort: 'medium',
      normalizedFromSaved: false,
      isLocked: false,
      isEditable: true,
    });

    renderControl();

    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: Auto' }));
    expect(screen.getByRole('button', { name: 'Auto' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('slider', { name: 'Reasoning Effort' }), {
      target: { value: '3' },
    });

    expect(mockSetReasoningEffort).toHaveBeenCalledWith(ReasoningEffort.high);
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

    renderControl();

    expect(screen.getByRole('button', { name: 'Reasoning Effort: High' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reasoning Effort: High' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockSetReasoningEffort).not.toHaveBeenCalled();
  });
});
