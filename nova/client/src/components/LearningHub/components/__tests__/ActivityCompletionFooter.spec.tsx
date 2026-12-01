import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { LearningPathNavContext } from '../../learningNavigation';

import ActivityCompletionFooter from '../ActivityCompletionFooter';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const pathNav: LearningPathNavContext = {
  pathTitle: 'Getting started with Nova',
  pathHref: '/d/learn?section=paths&path=start',
  previous: { kind: 'module', title: 'What Nova is', href: '/d/learn?module=intro&path=start' },
  next: {
    kind: 'lab',
    title: 'Summarize a briefing note',
    href: '/d/learn?lab=summary&path=start',
  },
  pathComplete: false,
};

const finalActivityNav: LearningPathNavContext = { ...pathNav, next: null };

const renderFooter = (overrides: Partial<React.ComponentProps<typeof ActivityCompletionFooter>>) =>
  render(
    <ActivityCompletionFooter
      hintId="module-complete-hint"
      hint="Finish the checklist to mark this module complete."
      isCompleted={false}
      canComplete={true}
      onComplete={jest.fn()}
      {...overrides}
    />,
  );

describe('ActivityCompletionFooter', () => {
  it('keeps the completion action and the next activity in one footer', () => {
    renderFooter({ pathNav, onNavigateHref: jest.fn() });

    const footer = screen
      .getByRole('button', { name: /com_ui_learning_mark_complete/ })
      .closest('section');
    expect(footer).not.toBeNull();
    expect(footer).toContainElement(screen.getByText('Summarize a briefing note'));
    expect(footer).toContainElement(screen.getByText('What Nova is'));
  });

  it('describes the disabled action with the requirement hint', () => {
    renderFooter({ canComplete: false, pathNav, onNavigateHref: jest.fn() });

    const action = screen.getByRole('button', { name: /com_ui_learning_mark_complete/ });
    expect(action).toBeDisabled();
    expect(action).toHaveAttribute('aria-describedby', 'module-complete-hint');
    expect(screen.getByText('Finish the checklist to mark this module complete.')).toHaveAttribute(
      'id',
      'module-complete-hint',
    );
  });

  it('hides the requirement hint once the activity can be completed', () => {
    renderFooter({ pathNav, onNavigateHref: jest.fn() });

    expect(
      screen.queryByText('Finish the checklist to mark this module complete.'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /com_ui_learning_mark_complete/ }),
    ).not.toHaveAttribute('aria-describedby');
  });

  it('completes the activity when the action is pressed', () => {
    const onComplete = jest.fn();
    renderFooter({ onComplete, pathNav, onNavigateHref: jest.fn() });

    fireEvent.click(screen.getByRole('button', { name: /com_ui_learning_mark_complete/ }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('still offers the completion action outside a path, without a nav row', () => {
    renderFooter({});

    expect(screen.getByRole('button', { name: /com_ui_learning_mark_complete/ })).toBeEnabled();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('reports completion as state rather than a dead button', () => {
    renderFooter({ isCompleted: true, pathNav, onNavigateHref: jest.fn() });

    expect(screen.getByText('com_ui_learning_completed')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /com_ui_learning_completed/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /com_ui_learning_mark_complete/ }),
    ).not.toBeInTheDocument();
  });

  it('emphasizes the next activity once the current one is complete', () => {
    const { rerender } = renderFooter({ pathNav, onNavigateHref: jest.fn() });
    const nextLabel = () => screen.getByText('Summarize a briefing note').closest('button');

    expect(nextLabel()).not.toHaveClass('bg-surface-tertiary');

    rerender(
      <ActivityCompletionFooter
        hintId="module-complete-hint"
        hint="Finish the checklist to mark this module complete."
        isCompleted={true}
        canComplete={true}
        onComplete={jest.fn()}
        pathNav={pathNav}
        onNavigateHref={jest.fn()}
      />,
    );

    expect(nextLabel()).toHaveClass('bg-surface-tertiary');
  });

  it('reports outstanding requirements as live counts', () => {
    renderFooter({
      canComplete: false,
      requirements: [
        { id: 'checklist', label: 'Quality checklist', met: 1, total: 3 },
        { id: 'knowledge-checks', label: 'Knowledge check', met: 0, total: 1 },
      ],
    });

    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(screen.getByText('0/1')).toBeInTheDocument();
    expect(screen.getByText('Quality checklist')).toBeInTheDocument();
  });

  it('keeps showing met requirements so the ready state is not blank', () => {
    renderFooter({
      canComplete: true,
      requirements: [{ id: 'checklist', label: 'Quality checklist', met: 3, total: 3 }],
    });

    expect(screen.getByText('3/3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /com_ui_learning_mark_complete/ })).toBeEnabled();
  });

  it('drops the requirement list once the activity is complete', () => {
    renderFooter({
      isCompleted: true,
      requirements: [{ id: 'checklist', label: 'Quality checklist', met: 3, total: 3 }],
    });

    expect(screen.queryByText('Quality checklist')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_learning_completed')).toBeInTheDocument();
  });

  it('navigates to the next activity from the footer', () => {
    const onNavigateHref = jest.fn();
    renderFooter({ isCompleted: true, pathNav, onNavigateHref });

    fireEvent.click(screen.getByText('Summarize a briefing note'));
    expect(onNavigateHref).toHaveBeenCalledWith('/d/learn?lab=summary&path=start');
  });

  it('offers a route back to the path on the final activity', () => {
    const onNavigateHref = jest.fn();
    renderFooter({ isCompleted: true, pathNav: finalActivityNav, onNavigateHref });

    expect(screen.getByText('com_ui_learning_return_to_path')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Getting started with Nova'));
    expect(onNavigateHref).toHaveBeenCalledWith('/d/learn?section=paths&path=start');
  });

  it('marks the end of a finished path as a finish rather than a return', () => {
    renderFooter({
      isCompleted: true,
      pathNav: { ...finalActivityNav, pathComplete: true },
      onNavigateHref: jest.fn(),
    });

    expect(screen.getByText('com_ui_learning_path_finished')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_learning_return_to_path')).not.toBeInTheDocument();
  });
});
