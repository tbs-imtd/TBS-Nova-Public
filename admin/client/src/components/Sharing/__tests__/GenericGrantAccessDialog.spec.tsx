import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccessRoleIds, ResourceType } from 'librechat-data-provider';

import GenericGrantAccessDialog from '../GenericGrantAccessDialog';

const mockMutateAsync = jest.fn();
const mockAgentViewerRoleId = AccessRoleIds.AGENT_VIEWER;
const mockAgentEditorRoleId = AccessRoleIds.AGENT_EDITOR;
const mockAgentOwnerRoleId = AccessRoleIds.AGENT_OWNER;

const mockSharedPrincipal = {
  type: 'USER',
  id: 'shared-user-id',
  idOnTheSource: 'shared-user-id',
  name: 'Shared User',
  email: 'shared@example.com',
  accessRoleId: mockAgentViewerRoleId,
};
const mockConfig = {
  defaultViewerRoleId: mockAgentViewerRoleId,
  defaultOwnerRoleId: mockAgentOwnerRoleId,
  getResourceUrl: () => '',
  getShareMessage: (name?: string) => name ?? '',
  getCopyUrlMessage: () => '',
};
const mockPermissionsData = {
  principals: [mockSharedPrincipal],
  public: false,
};
const mockCurrentShares = [mockSharedPrincipal];

const mockRoleLocalizationKeys = {
  [mockAgentEditorRoleId]: {
    name: 'com_ui_role_can_edit',
    description: `${mockAgentEditorRoleId}_description`,
  },
  [mockAgentOwnerRoleId]: {
    name: 'com_ui_role_owner',
    description: `${mockAgentOwnerRoleId}_description`,
  },
} as Partial<Record<AccessRoleIds, { name: string; description: string }>>;

jest.mock('~/hooks', () => {
  return {
    useLocalize: jest.fn(() => (key: string) => key),
    useAuthContext: jest.fn(() => ({
      user: { id: 'other-user-id' },
    })),
    useCopyToClipboard: jest.fn(() => jest.fn()),
    useCanSharePublic: jest.fn(() => false),
    usePeoplePickerPermissions: jest.fn(() => ({
      hasPeoplePickerAccess: true,
      peoplePickerTypeFilter: ['USER'],
    })),
    useResourcePermissionState: jest.fn(() => ({
      config: mockConfig,
      permissionsData: mockPermissionsData,
      isLoadingPermissions: false,
      permissionsError: null,
      updatePermissionsMutation: {
        mutateAsync: mockMutateAsync,
        isLoading: false,
      },
      currentShares: mockCurrentShares,
      currentIsPublic: false,
      currentPublicRole: mockAgentViewerRoleId,
      isPublic: false,
      setIsPublic: jest.fn(),
      publicRole: mockAgentViewerRoleId,
      setPublicRole: jest.fn(),
    })),
  };
});

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('~/utils/roles', () => ({
  getRoleLocalizationKeys: (roleId: AccessRoleIds) =>
    mockRoleLocalizationKeys[roleId] ?? {
      name: 'com_ui_role_can_use',
      description: `${roleId}_description`,
    },
}));

jest.mock('@librechat/client', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const DialogContext = ReactActual.createContext({
    open: false,
    onOpenChange: (_open: boolean) => {},
  });

  return {
    Button: ({
      children,
      onClick,
      disabled,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type="button" onClick={onClick} disabled={disabled} {...props}>
        {children}
      </button>
    ),
    Label: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
    Spinner: () => <span data-testid="spinner" />,
    Skeleton: () => <div data-testid="skeleton" />,
    OGDialog: ({
      children,
      open,
      onOpenChange,
    }: {
      children: React.ReactNode;
      open: boolean;
      onOpenChange: (open: boolean) => void;
    }) => (
      <DialogContext.Provider value={{ open, onOpenChange }}>{children}</DialogContext.Provider>
    ),
    OGDialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    OGDialogClose: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    OGDialogContent: ({ children }: { children: React.ReactNode }) => {
      const { open } = ReactActual.useContext(DialogContext);
      return open ? <div>{children}</div> : null;
    },
    OGDialogTrigger: ({ children }: { children: React.ReactElement }) => {
      const { onOpenChange } = ReactActual.useContext(DialogContext);
      return ReactActual.cloneElement(children, {
        onClick: () => onOpenChange(true),
      });
    },
    useToastContext: jest.fn(() => ({
      showToast: jest.fn(),
    })),
    useMediaQuery: jest.fn(() => false),
  };
});

jest.mock('../PeoplePicker/UnifiedPeopleSearch', () => () => <div data-testid="people-search" />);
jest.mock('../PeoplePickerAdminSettings', () => () => null);
jest.mock('../PublicSharingToggle', () => () => null);
jest.mock('../PrincipalAvatar', () => () => <div data-testid="avatar" />);
jest.mock('../AccessRolesPicker', () => ({
  __esModule: true,
  default: ({
    selectedRoleId,
    onRoleChange,
    disabled,
  }: {
    selectedRoleId?: AccessRoleIds;
    onRoleChange: (roleId: AccessRoleIds) => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={() => onRoleChange(mockAgentEditorRoleId)}>
      {selectedRoleId === mockAgentEditorRoleId ? 'com_ui_role_can_edit' : 'com_ui_role_can_use'}
    </button>
  ),
}));

describe('GenericGrantAccessDialog', () => {
  beforeEach(() => {
    mockMutateAsync.mockReset();
    mockMutateAsync.mockResolvedValue({});
    jest.requireMock('~/hooks').useAuthContext.mockReturnValue({
      user: { id: 'other-user-id' },
    });
  });

  it('allows changing existing agent share roles when the protected author is the owner', async () => {
    const user = userEvent.setup();

    render(
      <GenericGrantAccessDialog
        resourceDbId="507f191e810c19729de860ea"
        resourceId="agent_123"
        resourceName="My agent"
        resourceType={ResourceType.AGENT}
        protectedPrincipalIds={['author-user-id']}
      >
        <button type="button" aria-label="Manage sharing" />
      </GenericGrantAccessDialog>,
    );

    await user.click(screen.getByRole('button', { name: 'Manage sharing' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'com_ui_role_can_use' })).toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: 'com_ui_role_can_use' }));

    const saveButton = screen.getByRole('button', { name: 'com_ui_save_changes' });
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);

    expect(mockMutateAsync).toHaveBeenCalledWith({
      resourceType: ResourceType.AGENT,
      resourceId: '507f191e810c19729de860ea',
      data: {
        updated: [
          expect.objectContaining({
            id: 'shared-user-id',
            accessRoleId: AccessRoleIds.AGENT_EDITOR,
          }),
        ],
        removed: [],
        public: false,
        publicAccessRoleId: undefined,
      },
    });
  });

  it('prevents users from changing or removing their own access', async () => {
    const user = userEvent.setup();
    jest.requireMock('~/hooks').useAuthContext.mockReturnValue({
      user: { id: 'shared-user-id' },
    });

    render(
      <GenericGrantAccessDialog
        resourceDbId="507f191e810c19729de860ea"
        resourceId="agent_123"
        resourceName="My agent"
        resourceType={ResourceType.AGENT}
      >
        <button type="button" aria-label="Manage sharing" />
      </GenericGrantAccessDialog>,
    );

    await user.click(screen.getByRole('button', { name: 'Manage sharing' }));

    const roleButton = await screen.findByRole('button', { name: 'com_ui_role_can_use' });
    expect(roleButton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'com_ui_remove_user' })).toBeDisabled();

    await user.click(roleButton);

    expect(screen.getByRole('button', { name: 'com_ui_save_changes' })).toBeDisabled();
    expect(mockMutateAsync).not.toHaveBeenCalled();
  });
});
