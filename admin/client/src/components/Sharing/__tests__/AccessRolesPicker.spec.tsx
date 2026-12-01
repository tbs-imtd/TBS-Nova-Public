import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessRoleIds, ResourceType } from 'librechat-data-provider';

import AccessRolesPicker from '../AccessRolesPicker';

const mockUseGetAccessRolesQuery = jest.fn();

const mockRoleLocalizationKeys = {
  [AccessRoleIds.AGENT_EDITOR]: {
    name: 'com_ui_agent_role_can_edit',
    description: 'com_ui_role_edit_desc',
  },
  [AccessRoleIds.AGENT_OWNER]: {
    name: 'com_ui_agent_role_can_share',
    description: 'com_ui_role_use_desc',
  },
} as Partial<Record<AccessRoleIds, { name: string; description: string }>>;

jest.mock('librechat-data-provider/react-query', () => ({
  useGetAccessRolesQuery: (...args: unknown[]) => mockUseGetAccessRolesQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: jest.fn(() => (key: string) => key),
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  getResourceConfig: () => ({
    defaultViewerRoleId: 'agent_viewer',
    defaultEditorRoleId: 'agent_editor',
    defaultOwnerRoleId: 'agent_owner',
  }),
  getRoleLocalizationKeys: (roleId: AccessRoleIds) =>
    mockRoleLocalizationKeys[roleId] ?? {
      name: 'com_ui_agent_role_can_use',
      description: 'com_ui_role_use_desc',
    },
}));

jest.mock('@librechat/client', () => ({
  Skeleton: () => <div data-testid="skeleton" />,
}));

describe('AccessRolesPicker', () => {
  beforeEach(() => {
    mockUseGetAccessRolesQuery.mockReturnValue({
      isLoading: false,
      data: [
        {
          accessRoleId: AccessRoleIds.AGENT_VIEWER,
          name: 'Viewer',
          resourceType: ResourceType.AGENT,
          permBits: 1,
        },
        {
          accessRoleId: AccessRoleIds.AGENT_EDITOR,
          name: 'Editor',
          resourceType: ResourceType.AGENT,
          permBits: 3,
        },
      ],
    });
  });

  it('opens role options and reports the selected role', async () => {
    const user = userEvent.setup();
    const onRoleChange = jest.fn();

    render(
      <AccessRolesPicker
        resourceType={ResourceType.AGENT}
        selectedRoleId={AccessRoleIds.AGENT_VIEWER}
        onRoleChange={onRoleChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'com_ui_role_use_desc' }));
    await user.click(
      screen.getByRole('menuitem', {
        name: 'com_ui_agent_role_can_edit com_ui_role_edit_desc',
      }),
    );

    expect(onRoleChange).toHaveBeenCalledWith(AccessRoleIds.AGENT_EDITOR);
  });

  it('marks the portaled menu and highlights the selected role', async () => {
    const user = userEvent.setup();

    render(
      <AccessRolesPicker
        resourceType={ResourceType.AGENT}
        selectedRoleId={AccessRoleIds.AGENT_VIEWER}
        onRoleChange={jest.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'com_ui_role_use_desc' }));

    expect(screen.getByRole('menu')).toHaveAttribute('data-access-roles-picker-menu', 'true');
    expect(
      screen.getByRole('menuitem', {
        name: 'com_ui_agent_role_can_use com_ui_role_use_desc',
      }),
    ).toHaveClass('bg-surface-tertiary');
  });

  it('orders roles as can use, can edit, can share', async () => {
    const user = userEvent.setup();
    mockUseGetAccessRolesQuery.mockReturnValue({
      isLoading: false,
      data: [
        {
          accessRoleId: AccessRoleIds.AGENT_OWNER,
          name: 'Owner',
          resourceType: ResourceType.AGENT,
          permBits: 15,
        },
        {
          accessRoleId: AccessRoleIds.AGENT_EDITOR,
          name: 'Editor',
          resourceType: ResourceType.AGENT,
          permBits: 3,
        },
        {
          accessRoleId: AccessRoleIds.AGENT_VIEWER,
          name: 'Viewer',
          resourceType: ResourceType.AGENT,
          permBits: 1,
        },
      ],
    });

    render(
      <AccessRolesPicker
        resourceType={ResourceType.AGENT}
        selectedRoleId={AccessRoleIds.AGENT_VIEWER}
        onRoleChange={jest.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'com_ui_role_use_desc' }));

    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'com_ui_agent_role_can_usecom_ui_role_use_desc',
      'com_ui_agent_role_can_editcom_ui_role_edit_desc',
      'com_ui_agent_role_can_sharecom_ui_role_use_desc',
    ]);
  });
});
