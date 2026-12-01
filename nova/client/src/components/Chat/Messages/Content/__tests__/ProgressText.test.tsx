import React from 'react';
import { render, screen } from '@testing-library/react';
import ProgressText from '../ProgressText';

describe('ProgressText', () => {
  it('renders the branded running icon while a tool call is in progress', () => {
    render(
      <ProgressText
        progress={0.4}
        inProgressText="Running tool"
        finishedText="Finished tool"
        hasInput={false}
      />,
    );

    expect(screen.getByTestId('tool-call-running-icon')).toBeInTheDocument();
    expect(screen.queryByTestId('tool-call-finished-icon')).not.toBeInTheDocument();
  });

  it('renders the navy finished icon after completion', () => {
    render(
      <ProgressText
        progress={1}
        inProgressText="Running tool"
        finishedText="Finished tool"
        hasInput={false}
      />,
    );

    const icon = screen.getByTestId('tool-call-finished-icon');
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveClass('bg-gc-navy');
  });

  it('supports hiding the status icon for rows with custom leading visuals', () => {
    render(
      <ProgressText
        progress={0.4}
        inProgressText="Running tool"
        finishedText="Finished tool"
        hasInput={false}
        showStatusIcon={false}
      />,
    );

    expect(screen.queryByTestId('tool-call-running-icon')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tool-call-finished-icon')).not.toBeInTheDocument();
  });
});
