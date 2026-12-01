import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TAttachment } from 'librechat-data-provider';
import WorkProcessRail, { WORK_PROCESS_TITLE_ROTATION_MS } from '../WorkProcessRail';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string | number, string | number>) => {
    if (key === 'com_ui_view_details') {
      return 'View details';
    }
    if (key === 'com_ui_hide_details') {
      return 'Hide details';
    }
    if (key === 'com_ui_work_process_show_earlier_var') {
      return `Show ${values?.[0]} earlier steps`;
    }
    if (key === 'com_ui_work_process_toggle_details_var') {
      return `${values?.[0]}. ${values?.[1]}. ${values?.[2]}`;
    }
    return key;
  },
}));

jest.mock('../Parts', () => ({
  AttachmentGroup: ({ attachments }: { attachments?: TAttachment[] }) => (
    <div data-testid="attachment-group" data-count={attachments?.length ?? 0} />
  ),
}));

describe('WorkProcessRail', () => {
  it('keeps details collapsed until the user opens them', () => {
    const onToggle = jest.fn();
    render(
      <WorkProcessRail
        title="Creating your presentation"
        titleVariants={[
          'Creating your presentation',
          'Putting your presentation together',
          'Shaping your presentation',
        ]}
        badge="In progress"
        status="running"
        isExpanded={false}
        onToggle={onToggle}
      >
        <div>{'hidden step'}</div>
      </WorkProcessRail>,
    );

    expect(screen.queryByText('hidden step')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Creating your presentation. In progress. View details',
      }),
    );
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('work-process-star')).toBeInTheDocument();
    expect(screen.getByTestId('work-process-rail')).toHaveClass('overflow-hidden');
    expect(
      screen.getByRole('button', {
        name: 'Creating your presentation. In progress. View details',
      }),
    ).not.toHaveClass('rounded-lg');
  });

  it('keeps consulted sources visible when technical details are collapsed', () => {
    render(
      <WorkProcessRail
        title="Work complete"
        badge="Created 1 file"
        status="completed"
        isExpanded={false}
        onToggle={jest.fn()}
        sources={<div data-testid="work-sources">{'4 sources'}</div>}
      >
        <div>{'hidden technical step'}</div>
      </WorkProcessRail>,
    );

    expect(screen.getByTestId('work-sources')).toBeInTheDocument();
    expect(screen.queryByText('hidden technical step')).not.toBeInTheDocument();
  });

  it('rotates equivalent visible phrases without changing the accessible semantic status', () => {
    jest.useFakeTimers();
    render(
      <WorkProcessRail
        title="Creating your spreadsheet"
        titleVariants={[
          'Creating your spreadsheet',
          'Putting your spreadsheet together',
          'Shaping your spreadsheet',
        ]}
        badge="In progress"
        status="running"
        isExpanded={false}
        onToggle={jest.fn()}
      />,
    );

    expect(screen.getByText('Creating your spreadsheet')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(WORK_PROCESS_TITLE_ROTATION_MS));
    expect(screen.getByText('Putting your spreadsheet together')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Creating your spreadsheet. In progress');
    expect(
      screen.getByRole('button', {
        name: 'Creating your spreadsheet. In progress. View details',
      }),
    ).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('shows details, files, and earlier-step control when expanded', () => {
    const onShowEarlier = jest.fn();
    render(
      <WorkProcessRail
        title="Work complete"
        badge="Ran code · Created 1 file"
        status="completed"
        isExpanded
        onToggle={jest.fn()}
        attachments={[{ filename: 'report.xlsx' } as TAttachment]}
        hiddenEarlierCount={4}
        onShowEarlier={onShowEarlier}
      >
        <div>{'visible step'}</div>
      </WorkProcessRail>,
    );

    expect(screen.getByText('visible step')).toBeInTheDocument();
    expect(screen.queryByTestId('work-process-star')).not.toBeInTheDocument();
    expect(screen.getByTestId('attachment-group')).toHaveAttribute('data-count', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Show 4 earlier steps' }));
    expect(onShowEarlier).toHaveBeenCalledTimes(1);
  });

  it('announces status changes politely without using failed styling as an error dump', () => {
    render(
      <WorkProcessRail
        title="Couldn't finish"
        badge="Nova couldn't finish. You can try again."
        status="failed"
        isExpanded={false}
        onToggle={jest.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      "Couldn't finish. Nova couldn't finish. You can try again.",
    );
    expect(screen.queryByTestId('work-process-star')).not.toBeInTheDocument();
  });
});
