/* eslint-disable i18next/no-literal-string */
import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import DashboardRoute from './Dashboard';
import { useAuthContext } from '~/hooks';

if (typeof Request === 'undefined') {
  global.Request = class Request {
    constructor(
      public url: string,
      public init?: RequestInit,
    ) {}
  } as any;
}

jest.mock('~/hooks', () => ({
  useAuthContext: jest.fn(),
}));

describe('DashboardRoute', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('redirects unauthenticated dashboard deep links to login with redirect_to', async () => {
    (useAuthContext as jest.Mock).mockReturnValue({
      user: null,
      roles: {},
      isAuthenticated: false,
    });

    const router = createMemoryRouter(
      [
        {
          path: '/d/*',
          element: <DashboardRoute />,
          children: [
            {
              path: 'admin/overview',
              element: <div>Admin Overview</div>,
            },
          ],
        },
        {
          path: '/login',
          element: <div>Login Page</div>,
        },
      ],
      {
        initialEntries: ['/d/admin/overview?source=qa'],
      },
    );

    render(<RouterProvider router={router} future={{ v7_startTransition: true }} />);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/login');
      },
      { timeout: 1000 },
    );

    const params = new URLSearchParams(router.state.location.search);
    expect(decodeURIComponent(params.get('redirect_to') ?? '')).toBe('/d/admin/overview?source=qa');
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('renders dashboard children when authenticated', () => {
    (useAuthContext as jest.Mock).mockReturnValue({
      user: { id: 'user-1' },
      roles: {},
      isAuthenticated: true,
    });

    const router = createMemoryRouter(
      [
        {
          path: '/d/*',
          element: <DashboardRoute />,
          children: [
            {
              path: 'admin/overview',
              element: <div>Admin Overview</div>,
            },
          ],
        },
      ],
      {
        initialEntries: ['/d/admin/overview'],
      },
    );

    const { getByText } = render(
      <RouterProvider router={router} future={{ v7_startTransition: true }} />,
    );

    expect(getByText('Admin Overview')).toBeInTheDocument();
  });
});
