import React from 'react';
import { RecoilRoot } from 'recoil';
import { render, screen } from '@testing-library/react';
import useToolCallState from '../useToolCallState';

jest.mock('~/hooks', () => ({
  useExpandCollapse: (isExpanded: boolean) => ({
    style: { gridTemplateRows: isExpanded ? '1fr' : '0fr' },
    ref: { current: null },
  }),
  useProgress: (initialProgress: number) => initialProgress,
}));

jest.mock('~/Providers', () => ({
  useMessageContext: () => ({}),
}));

function ToolCallStateProbe({ output }: { output: string }) {
  const state = useToolCallState(0.5, false, output, true);

  return (
    <div
      data-testid="tool-call-state"
      data-cancelled={String(state.cancelled)}
      data-has-error={String(state.hasError)}
    />
  );
}

const renderProbe = (output: string) =>
  render(
    <RecoilRoot>
      <ToolCallStateProbe output={output} />
    </RecoilRoot>,
  );

describe('useToolCallState', () => {
  it('treats traceback output as an error instead of a cancellation', () => {
    renderProbe(
      'Traceback (most recent call last):\nModuleNotFoundError: No module named matplotlib',
    );

    expect(screen.getByTestId('tool-call-state')).toHaveAttribute('data-has-error', 'true');
    expect(screen.getByTestId('tool-call-state')).toHaveAttribute('data-cancelled', 'false');
  });

  it('does not treat handled error text as a terminal error', () => {
    renderProbe('No Error: 0\nValueError: handled');

    expect(screen.getByTestId('tool-call-state')).toHaveAttribute('data-has-error', 'false');
    expect(screen.getByTestId('tool-call-state')).toHaveAttribute('data-cancelled', 'true');
  });
});
