import React from 'react';
import { RecoilRoot } from 'recoil';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import { render, screen, waitFor } from 'test/layout-test-utils';
import AdminCenterCommandCenter from '../AdminCenterCommandCenter';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));

function renderSettings() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <RecoilRoot initializeState={({ set }) => set(store.queriesEnabled, true)}>
        <AdminCenterCommandCenter />
      </RecoilRoot>
    </QueryClientProvider>,
    { wrapper: React.Fragment },
  );
}

it('provides one named, keyboard-operable toggle and saves its value', async () => {
  let enabled = true;
  jest.spyOn(dataService, 'getAdminCommandCenter').mockImplementation(async () => ({ enabled }));
  const save = jest
    .spyOn(dataService, 'updateAdminCommandCenter')
    .mockImplementation(async (settings) => {
      enabled = settings.enabled;
      return settings;
    });
  renderSettings();
  const toggle = screen.getByRole('switch', { name: 'com_ui_admin_command_center_enabled' });
  await waitFor(() => expect(toggle).toBeEnabled());
  expect(screen.getAllByRole('switch')).toHaveLength(1);
  expect(toggle).toBeChecked();
  await userEvent.tab();
  expect(toggle).toHaveFocus();
  await userEvent.keyboard(' ');
  await waitFor(() => expect(save).toHaveBeenCalledWith({ enabled: false }));
  await waitFor(() => expect(toggle).not.toBeChecked());
  expect(screen.getByRole('status')).toHaveTextContent('com_ui_admin_command_center_saved');
});

it('retains the saved value and announces a failed update', async () => {
  jest.spyOn(dataService, 'getAdminCommandCenter').mockResolvedValue({ enabled: true });
  jest
    .spyOn(dataService, 'updateAdminCommandCenter')
    .mockRejectedValue(new Error('request failed'));
  renderSettings();
  const toggle = screen.getByRole('switch');
  await waitFor(() => expect(toggle).toBeEnabled());
  await userEvent.click(toggle);
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_command_center_error');
  expect(toggle).toBeChecked();
});
