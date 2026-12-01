import React from 'react';
import { RecoilRoot } from 'recoil';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import userEvent from '@testing-library/user-event';
import { render, screen, act, waitFor } from 'test/layout-test-utils';
import UsageEmailToggle from '../UsageEmailToggle';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 0 }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RecoilRoot initializeState={({ set }) => set(store.queriesEnabled, true)}>
        <UsageEmailToggle />
      </RecoilRoot>
    </QueryClientProvider>,
  );
  return client;
}
afterEach(() => jest.restoreAllMocks());
it('saves opt-out and opt-in and reflects changes made by an email link on refresh', async () => {
  const get = jest
    .spyOn(dataService, 'getUsageEmailPreference')
    .mockResolvedValue({ enabled: true });
  const save = jest
    .spyOn(dataService, 'updateUsageEmailPreference')
    .mockImplementation(async (preference) => preference);
  const client = mount();
  const toggle = await screen.findByRole('switch', { name: 'com_ui_usage_email_setting' });
  await screen.findByText('com_ui_usage_email_setting_description');
  await act(async () => {
    await client.refetchQueries([QueryKeys.usageEmailPreference]);
  });
  expect(toggle).toBeChecked();
  await userEvent.click(toggle);
  await screen.findByText('com_ui_preferences_updated');
  expect(save).toHaveBeenLastCalledWith({ enabled: false });
  expect(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  await screen.findByText('com_ui_preferences_updated');
  expect(save).toHaveBeenLastCalledWith({ enabled: true });
  get.mockResolvedValue({ enabled: false });
  await act(async () => {
    await client.invalidateQueries([QueryKeys.usageEmailPreference]);
  });
  await waitFor(() => expect(toggle).not.toBeChecked());
});
it('keeps the saved value when saving fails and exposes no private error details', async () => {
  jest.spyOn(dataService, 'getUsageEmailPreference').mockResolvedValue({ enabled: true });
  jest
    .spyOn(dataService, 'updateUsageEmailPreference')
    .mockRejectedValue(new Error('private database details'));
  const client = mount();
  await act(async () => {
    await client.refetchQueries([QueryKeys.usageEmailPreference]);
  });
  const toggle = screen.getByRole('switch');
  await userEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_usage_email_setting_error');
  expect(toggle).toBeChecked();
  expect(screen.queryByText('private database details')).not.toBeInTheDocument();
});
it('disables changes until the preference can be read and lets users retry', async () => {
  const get = jest
    .spyOn(dataService, 'getUsageEmailPreference')
    .mockRejectedValue(new Error('offline'));
  mount();
  await screen.findByRole('alert');
  expect(screen.getByRole('switch')).toBeDisabled();
  get.mockResolvedValue({ enabled: false });
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
  await waitFor(() => expect(screen.getByRole('switch')).toBeEnabled());
});
