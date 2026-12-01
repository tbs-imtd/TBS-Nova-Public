/* eslint-disable i18next/no-literal-string */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, RouterProvider, createMemoryRouter } from 'react-router-dom';

import type { ReactNode } from 'react';
import GuidedToursLayout from './GuidedTours';

interface MockStartupQuery {
  data?: {
    interface?: {
      termsOfService?: {
        modalAcceptance?: boolean;
      };
    };
  };
  isSuccess: boolean;
}

interface MockTermsQuery {
  data?: { termsAccepted?: boolean };
  isSuccess: boolean;
}

let mockStartupQuery: MockStartupQuery = { data: {}, isSuccess: true };
let mockTermsQuery: MockTermsQuery = { isSuccess: false };
const mockTermsQueryOptions = jest.fn();

jest.mock('~/components/Notifications/AutomaticReleaseNotice', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('~/components/Tour', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');

  return {
    OnboardingTourProvider: ({
      children,
      isAuthenticated,
      isStartupReady,
    }: {
      children: ReactNode;
      isAuthenticated: boolean;
      isStartupReady: boolean;
    }) => {
      const [sentinel] = ReactActual.useState('initial-provider-state');

      return (
        <section
          data-testid="guided-tours-provider"
          data-authenticated={String(isAuthenticated)}
          data-startup-ready={String(isStartupReady)}
        >
          <input aria-label="provider-sentinel" defaultValue={sentinel} />
          {children}
        </section>
      );
    },
  };
});

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => mockStartupQuery,
  useUserTermsQuery: (options: { enabled: boolean }) => {
    mockTermsQueryOptions(options);
    return mockTermsQuery;
  },
}));

jest.mock('~/hooks', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');

  return {
    AuthContext: ReactActual.createContext({ isAuthenticated: true }),
  };
});

function ChatRoute() {
  return <Link to="/d/learn">Open Learning Hub</Link>;
}

function LearningRoute() {
  return <Link to="/c/new">Open Chat</Link>;
}

const createRouter = () =>
  createMemoryRouter(
    [
      {
        element: <GuidedToursLayout />,
        children: [
          { path: '/c/new', element: <ChatRoute /> },
          { path: '/d/learn', element: <LearningRoute /> },
        ],
      },
    ],
    { initialEntries: ['/c/new'] },
  );

describe('GuidedToursLayout', () => {
  beforeEach(() => {
    mockStartupQuery = { data: {}, isSuccess: true };
    mockTermsQuery = { isSuccess: false };
    mockTermsQueryOptions.mockClear();
  });

  it('keeps one provider instance mounted across chat and dashboard routes', async () => {
    const router = createRouter();
    render(<RouterProvider router={router} />);

    const provider = screen.getByTestId('guided-tours-provider');
    const sentinel = screen.getByRole('textbox', { name: 'provider-sentinel' });
    fireEvent.change(sentinel, { target: { value: 'retained-provider-state' } });

    expect(provider).toHaveAttribute('data-authenticated', 'true');
    expect(provider).toHaveAttribute('data-startup-ready', 'true');
    fireEvent.click(screen.getByRole('link', { name: 'Open Learning Hub' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/d/learn'));
    expect(screen.getByTestId('guided-tours-provider')).toBe(provider);
    expect(screen.getByRole('textbox', { name: 'provider-sentinel' })).toBe(sentinel);
    expect(sentinel).toHaveValue('retained-provider-state');
  });

  it('keeps tour startup gated until required terms are accepted', () => {
    mockStartupQuery = {
      data: { interface: { termsOfService: { modalAcceptance: true } } },
      isSuccess: true,
    };
    mockTermsQuery = { data: { termsAccepted: false }, isSuccess: true };

    render(<RouterProvider router={createRouter()} />);

    expect(screen.getByTestId('guided-tours-provider')).toHaveAttribute(
      'data-startup-ready',
      'false',
    );
    expect(mockTermsQueryOptions).toHaveBeenCalledWith({ enabled: true });
  });
});
