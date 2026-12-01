import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MODEL_ASSIGNMENT_KEYS } from 'librechat-data-provider';
import type {
  ModelAssignment,
  ModelPolicyAssignments,
  ModelPolicyHistoryEntry,
} from 'librechat-data-provider';
import ModelPolicyHistory from './ModelPolicyHistory';

jest.mock('@librechat/client', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  OGDialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  OGDialogTemplate: ({
    title,
    main,
    selection,
  }: {
    title: string;
    main: React.ReactNode;
    selection: { selectHandler: () => void; selectText: string };
  }) => (
    <div>
      <h2>{title}</h2>
      {main}
      <button onClick={selection.selectHandler}>{selection.selectText}</button>
    </div>
  ),
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...props} />,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string | number>) => {
    const labels: Record<string, string> = {
      com_ui_admin_model_policy_history_title: 'Published history',
      com_ui_admin_model_policy_history_desc: 'History description',
      com_ui_admin_model_policy_published: 'Current',
      com_ui_admin_model_policy_superseded: 'Superseded',
      com_ui_admin_model_policy_rollback: 'Restore as new version',
      com_ui_admin_model_policy_rollback_title: 'Restore an earlier policy',
      com_ui_admin_model_policy_change_summary: 'Change summary',
      com_ui_admin_model_policy_rollback_confirm: 'Confirm restore',
      com_ui_admin_model_policy_rollback_draft_warning: 'Save or publish the draft first.',
    };
    if (key === 'com_ui_admin_model_policy_version') {
      return `Version ${values?.version ?? ''}`;
    }
    if (key === 'com_ui_admin_model_policy_rollback_desc') {
      return `Restore version ${values?.version ?? ''}.`;
    }
    return labels[key] ?? key;
  },
}));

const assignment: ModelAssignment = {
  modelId: 'gpt-5.6-terra',
  preset: {
    reasoningEffort: 'medium',
    verbosity: 'auto',
    allowUserReasoningOverride: true,
    onUnavailable: 'fail_closed',
  },
};
const assignments = Object.fromEntries(
  MODEL_ASSIGNMENT_KEYS.map((key) => [key, assignment]),
) as ModelPolicyAssignments;
const commonPolicy = {
  schemaVersion: 1 as const,
  scope: { kind: 'global' as const, key: 'global' },
  catalogueVersion: 'c'.repeat(64),
  assignments,
  billing: [],
  createdBy: { id: 'admin-1' },
  createdAt: '2026-08-07T16:00:00.000Z',
  updatedBy: { id: 'admin-1' },
  updatedAt: '2026-08-07T16:15:00.000Z',
  publishedBy: { id: 'admin-1', displayName: 'Admin One' },
  publishedAt: '2026-08-07T16:15:00.000Z',
};
const policies: ModelPolicyHistoryEntry[] = [
  {
    ...commonPolicy,
    status: 'published',
    version: 3,
    changeSummary: 'Current policy',
  },
  {
    ...commonPolicy,
    status: 'superseded',
    version: 2,
    changeSummary: 'Earlier policy',
    supersededAt: '2026-08-07T17:00:00.000Z',
    supersededByVersion: 3,
  },
];

describe('ModelPolicyHistory', () => {
  it('requires a change summary and restores an earlier version as a new version', async () => {
    const onRollback = jest.fn().mockResolvedValue(true);
    render(
      <ModelPolicyHistory
        policies={policies}
        publishedVersion={3}
        canRollback={true}
        isRollingBack={false}
        onRollback={onRollback}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Restore as new version' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect(onRollback).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Change summary'), {
      target: { value: 'Return to the stable assignment set' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));

    await waitFor(() =>
      expect(onRollback).toHaveBeenCalledWith(2, 'Return to the stable assignment set'),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Restore an earlier policy' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('disables rollback while a draft exists', () => {
    render(
      <ModelPolicyHistory
        policies={policies}
        publishedVersion={3}
        canRollback={false}
        isRollingBack={false}
        onRollback={jest.fn()}
      />,
    );

    expect(screen.getByText('Save or publish the draft first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore as new version' })).toBeDisabled();
  });
});
