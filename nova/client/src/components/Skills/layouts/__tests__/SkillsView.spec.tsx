import React from 'react';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import SkillsView from '../SkillsView';

const mockUseHasAccess = jest.fn((..._args: unknown[]) => true);
const mockUseGetSkillByIdQuery = jest.fn();

jest.mock(
  'librechat-data-provider',
  () => ({
    PermissionTypes: { SKILLS: 'skills' },
    Permissions: { USE: 'use', CREATE: 'create' },
  }),
  { virtual: true },
);

jest.mock(
  '@librechat/client',
  () => ({
    Spinner: () => <div data-testid="spinner" />,
    useMediaQuery: () => false,
  }),
  { virtual: true },
);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: (...args: unknown[]) => mockUseHasAccess(...args),
  useAuthContext: () => ({
    user: { role: 'admin' },
    roles: { admin: {} },
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetSkillByIdQuery: (...args: unknown[]) => mockUseGetSkillByIdQuery(...args),
}));

jest.mock('~/components/Skills/forms', () => ({
  CreateSkillForm: () => <div data-testid="create-skill-form" />,
  SkillForm: () => <div data-testid="skill-form" />,
}));

jest.mock('~/components/Skills/display/SkillFileViewer', () => () => (
  <div data-testid="skill-file-viewer" />
));
jest.mock('~/components/Skills/display/SkillDetail', () => () => (
  <div data-testid="skill-detail" />
));
jest.mock('~/components/Skills/display/SkillState', () => ({ title }: { title: string }) => (
  <div>{title}</div>
));
jest.mock('~/components/Chat/Menus/OpenSidebar', () => () => (
  <button type="button" data-testid="open-sidebar" />
));

describe('SkillsView', () => {
  beforeEach(() => {
    mockUseHasAccess.mockReset();
    mockUseHasAccess.mockReturnValue(true);
    mockUseGetSkillByIdQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: null,
    });
  });

  it('renders the create skill form for /skills/new', () => {
    const router = createMemoryRouter([{ path: '/skills/new', element: <SkillsView /> }], {
      initialEntries: ['/skills/new'],
    });

    render(<RouterProvider router={router} />);

    expect(screen.getByTestId('create-skill-form')).toBeInTheDocument();
  });

  it('keeps bundled deployment files hidden when a file URL is opened directly', () => {
    mockUseGetSkillByIdQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        _id: 'deployment-skill',
        name: 'docx',
        source: 'deployment',
      },
    });
    const router = createMemoryRouter([{ path: '/skills/:skillId', element: <SkillsView /> }], {
      initialEntries: ['/skills/deployment-skill?file=scripts%2Fvalidate_docx.py'],
    });

    render(<RouterProvider router={router} />);

    expect(screen.getByTestId('skill-detail')).toBeInTheDocument();
    expect(screen.queryByTestId('skill-file-viewer')).not.toBeInTheDocument();
  });

  it('retains file browsing for user-managed skills', () => {
    mockUseGetSkillByIdQuery.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        _id: 'user-skill',
        name: 'my-skill',
        source: 'inline',
      },
    });
    const router = createMemoryRouter([{ path: '/skills/:skillId', element: <SkillsView /> }], {
      initialEntries: ['/skills/user-skill?file=references%2Fguide.md'],
    });

    render(<RouterProvider router={router} />);

    expect(screen.getByTestId('skill-file-viewer')).toBeInTheDocument();
    expect(screen.queryByTestId('skill-detail')).not.toBeInTheDocument();
  });
});
