import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import userEvent from '@testing-library/user-event';
import { render, screen } from 'test/layout-test-utils';
import UsageEmailUnsubscribe from '../UsageEmailUnsubscribe';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
const token = 'a'.repeat(64);
function mount(fragment = token) {
  window.history.replaceState({}, '', '/usage-email/unsubscribe#' + fragment);
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <React.StrictMode>
      <QueryClientProvider client={client}>
        <UsageEmailUnsubscribe />
      </QueryClientProvider>
    </React.StrictMode>,
  );
}
afterEach(() => {
  jest.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});
it('turns emails off once without login and clears the capability from browser history', async () => {
  const unsubscribe = jest
    .spyOn(dataService, 'unsubscribeUsageEmail')
    .mockResolvedValue({ enabled: false });
  mount();
  expect(await screen.findByText('com_ui_usage_email_unsubscribe_success')).toBeVisible();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(unsubscribe).toHaveBeenCalledWith(token);
  expect(window.location.hash).toBe('');
});
it('rejects malformed links locally without sending a request', async () => {
  const unsubscribe = jest.spyOn(dataService, 'unsubscribeUsageEmail');
  mount('invalid');
  await screen.findByRole('alert');
  expect(unsubscribe).not.toHaveBeenCalled();
});
it('reports a failed request and retries without exposing server details', async () => {
  const unsubscribe = jest
    .spyOn(dataService, 'unsubscribeUsageEmail')
    .mockRejectedValueOnce(new Error('private details'))
    .mockResolvedValue({ enabled: false });
  mount();
  await screen.findByRole('alert');
  expect(screen.queryByText('private details')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  await screen.findByText('com_ui_usage_email_unsubscribe_success');
  expect(unsubscribe).toHaveBeenCalledTimes(2);
});
