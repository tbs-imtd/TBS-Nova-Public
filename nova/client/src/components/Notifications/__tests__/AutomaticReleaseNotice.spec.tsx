import React from 'react';
import { RecoilRoot } from 'recoil';
import { MemoryRouter } from 'react-router-dom';
import { QueryKeys } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { TNotification } from 'librechat-data-provider';

import AutomaticReleaseNotice from '../AutomaticReleaseNotice';

const mockGet = jest.fn();
const mockClaim = jest.fn();
const mockAcknowledge = jest.fn();
const mockRelease = jest.fn();
const mockRenew = jest.fn();
const mockToast = jest.fn();
const mockCloseLabel = 'Close release';
let mockTourBlocked = false;
jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getAutomaticRelease: (...args: []) => mockGet(...args),
      claimAutomaticRelease: (...args: [string]) => mockClaim(...args),
      acknowledgeRelease: (...args: [string]) => mockAcknowledge(...args),
      releaseAutomaticRelease: (...args: [string]) => mockRelease(...args),
      renewAutomaticRelease: (...args: [string]) => mockRenew(...args),
    },
  };
});
jest.mock('~/data-provider', () => jest.requireActual('~/data-provider/Notifications'));
jest.mock('@librechat/client', () => ({ useToastContext: () => ({ showToast: mockToast }) }));
jest.mock('~/components/Tour', () => ({
  ...jest.requireActual('~/components/Tour'),
  useOnboardingTour: () => ({ isBlockingIntros: mockTourBlocked }),
}));
jest.mock('~/hooks', () => ({
  AuthContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext({ user: { id: 'fixture-user' }, isAuthenticated: true }),
  useLocalize: () => (key: string) => key,
}));
jest.mock('../NotificationDetailModal', () => ({
  __esModule: true,
  default: ({
    notification,
    open,
    onOpenChange,
  }: {
    notification: TNotification | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label={notification?.titleEn}>
        <button onClick={() => onOpenChange(false)}>{mockCloseLabel}</button>
      </div>
    ) : null,
}));

const notification = { id: 'release-fixture', titleEn: 'Release announcement' };
const leaseToken = 'f324acdb-96f5-4abc-8c98-e20e8a48be21';
let client: QueryClient;
const view = (ready = true) => (
  <QueryClientProvider client={client}>
    <RecoilRoot>
      <MemoryRouter initialEntries={['/c/new']}>
        <AutomaticReleaseNotice isStartupReady={ready} />
      </MemoryRouter>
    </RecoilRoot>
  </QueryClientProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  mockTourBlocked = false;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  mockGet.mockResolvedValue({ notification });
  mockClaim.mockResolvedValue({ claim: { notification, leaseToken } });
  mockAcknowledge.mockResolvedValue({ acknowledged: true });
  mockRelease.mockResolvedValue({ released: true });
  mockRenew.mockResolvedValue({ renewed: true });
});
afterEach(() => client.clear());

it('waits for startup and onboarding, then displays and acknowledges only once', async () => {
  mockTourBlocked = true;
  const rendered = render(view(false));
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  expect(mockClaim).not.toHaveBeenCalled();
  mockTourBlocked = false;
  rendered.rerender(view(true));
  await screen.findByRole('dialog', { name: 'Release announcement' });
  fireEvent(window, new Event('focus'));
  expect(mockGet).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Close release' }));
  await waitFor(() => expect(mockAcknowledge).toHaveBeenCalledWith(notification.id));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(mockClaim).toHaveBeenCalledTimes(1);
});

it('does not interrupt an active visit when a later invalidation discovers a new release', async () => {
  mockGet.mockResolvedValue({ notification: null });
  render(view());
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(client.getQueryData([QueryKeys.automaticRelease, 'fixture-user'])).toEqual({
      notification: null,
    }),
  );
  mockGet.mockResolvedValue({ notification });
  await client.invalidateQueries([QueryKeys.automaticRelease]);
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  expect(mockClaim).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('waits until an unrelated blocking dialog closes', async () => {
  const blocker = document.createElement('div');
  blocker.setAttribute('role', 'dialog');
  document.body.append(blocker);
  render(view());
  await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
  expect(mockClaim).not.toHaveBeenCalled();
  blocker.remove();
  await screen.findByRole('dialog', { name: 'Release announcement' });
});

it('accepts another device owning the claim without opening or repeatedly retrying', async () => {
  mockClaim.mockResolvedValue({ claim: null });
  const rendered = render(view());
  await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));
  rendered.rerender(view());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(mockClaim).toHaveBeenCalledTimes(1);
});

it('releases its lease when the authenticated view unmounts', async () => {
  const rendered = render(view());
  await screen.findByRole('dialog', { name: 'Release announcement' });
  rendered.unmount();
  await waitFor(() => expect(mockRelease).toHaveBeenCalledWith(leaseToken));
});

it('ignores an offscreen closed account menu that remains mounted on the chat route', async () => {
  const menu = document.createElement('div');
  menu.className = 'account-settings-popover';
  menu.style.display = 'none';
  document.body.append(menu);
  render(view());
  await screen.findByRole('dialog', { name: 'Release announcement' });
  expect(mockClaim).toHaveBeenCalledTimes(1);
  menu.remove();
});
