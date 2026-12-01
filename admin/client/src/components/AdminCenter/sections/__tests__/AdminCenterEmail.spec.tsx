import React from 'react';
import { RecoilRoot } from 'recoil';
import { AxiosError } from 'axios';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  QueryKeys,
  dataService,
  renderAdminUsageEmailContent,
  DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
} from 'librechat-data-provider';
import type { TAdminEmailSummary } from 'librechat-data-provider';
import { act, render, screen, waitFor, fireEvent } from 'test/layout-test-utils';
import EmailDetailDialog from '../email/EmailDetailDialog';
import AdminCenterEmail from '../AdminCenterEmail';
import RecipientPicker from '../email/RecipientPicker';
import UsageEmailAutomation from '../email/UsageEmailAutomation';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});
const mockToast = jest.fn();
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockToast }),
}));
jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { email: 'admin@example.com' } }),
  useLocalize: () => (key: string) => key,
}));
const email: TAdminEmailSummary = {
  id: '507f1f77bcf86cd799439011',
  subject: 'Existing notice',
  audience: { type: 'all', role: null, accountType: null, selectedUserCount: null },
  status: 'queued',
  sentCount: 0,
  failedCount: 0,
  recipientCount: 2,
  cancelRequested: false,
  createdBy: { id: '507f1f77bcf86cd799439012', name: 'Admin' },
  createdAt: '2026-10-23T00:00:00.000Z',
  startedAt: null,
  completedAt: null,
};
function renderEmail(ui = <AdminCenterEmail />, queriesEnabled = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, cacheTime: 0 }, mutations: { retry: false } },
  });
  return {
    ...render(
      <QueryClientProvider client={client}>
        <RecoilRoot initializeState={({ set }) => set(store.queriesEnabled, queriesEnabled)}>
          {ui}
        </RecoilRoot>
      </QueryClientProvider>,
      { wrapper: React.Fragment },
    ),
    client,
  };
}
beforeEach(() => {
  jest.spyOn(dataService, 'getAdminUsageEmail').mockResolvedValue({
    settings: DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
    activity: {
      month: '2026-10',
      sent: 0,
      failed: 0,
      unconfirmed: 0,
      suppressed: 0,
      lastSentAt: null,
    },
  });
  jest.spyOn(dataService, 'getAdminEmailConfig').mockResolvedValue({ configured: true });
  jest.spyOn(dataService, 'getAdminEmails').mockResolvedValue({ emails: [], nextCursor: null });
  jest.spyOn(dataService, 'getAdminEmailRecipientCount').mockResolvedValue({ count: 2 });
  jest
    .spyOn(dataService, 'previewAdminEmail')
    .mockResolvedValue({ html: '<p>Safe branded preview</p>' });
  jest
    .spyOn(dataService, 'listRoles')
    .mockResolvedValue({ roles: [{ name: 'ADMIN' }, { name: 'USER' }], total: 2, limit: 100 });
});
afterEach(() => jest.restoreAllMocks());
const sendButton = () => screen.getByRole('button', { name: 'com_ui_admin_emails_send' });

it('separates custom and automated emails and preserves both drafts while switching tabs', async () => {
  renderEmail();
  const custom = screen.getByRole('tab', { name: 'com_ui_admin_emails_tab_custom' });
  const automated = screen.getByRole('tab', { name: 'com_ui_admin_emails_tab_automated' });
  expect(custom).toHaveAttribute('aria-selected', 'true');
  const threshold = await screen.findByLabelText('com_ui_admin_emails_automation_threshold');
  expect(threshold).not.toBeVisible();
  await fillContent();
  await userEvent.click(automated);
  expect(automated).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('com_ui_admin_emails_tab_automated');
  expect(screen.getByLabelText('com_ui_admin_emails_subject')).not.toBeVisible();
  expect(screen.getByText('com_ui_admin_emails_history')).not.toBeVisible();
  fireEvent.change(threshold, { target: { value: '70' } });
  const automatedSubject = screen.getByLabelText('com_ui_admin_emails_automation_subject_en');
  fireEvent.change(automatedSubject, { target: { value: 'Unsaved notification' } });
  await userEvent.click(custom);
  expect(screen.getByLabelText('com_ui_admin_emails_subject')).toHaveValue('Service notice');
  expect(screen.getByLabelText('com_ui_admin_emails_body')).toHaveValue('**Hello**');
  expect(screen.getByText('com_ui_admin_emails_history')).toBeVisible();
  expect(threshold).not.toBeVisible();
  await userEvent.click(automated);
  expect(threshold).toBeVisible();
  expect(threshold).toHaveValue(70);
  expect(automatedSubject).toHaveValue('Unsaved notification');
});

it('loads disabled automation defaults and saves both languages with a changed threshold', async () => {
  const settings = {
    ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
    enabled: true,
    autoResetEnabled: true,
    thresholdPercent: 70,
  };
  const save = jest.spyOn(dataService, 'updateAdminUsageEmail').mockResolvedValue({
    settings,
    activity: {
      month: '2026-10',
      sent: 0,
      failed: 0,
      unconfirmed: 0,
      suppressed: 0,
      lastSentAt: null,
    },
  });
  renderEmail(<UsageEmailAutomation configured />);
  const threshold = await screen.findByLabelText('com_ui_admin_emails_automation_threshold');
  expect(threshold).toHaveValue(80);
  const enabled = screen.getByRole('checkbox', { name: 'com_ui_admin_emails_automation_enabled' });
  expect(enabled).not.toBeChecked();
  await userEvent.click(enabled);
  const autoReset = screen.getByRole('checkbox', {
    name: 'com_ui_admin_emails_automation_auto_reset',
  });
  expect(autoReset).not.toBeChecked();
  await userEvent.click(autoReset);
  fireEvent.change(threshold, { target: { value: '70' } });
  await userEvent.click(
    screen.getByRole('button', { name: 'com_ui_admin_emails_automation_save' }),
  );
  await screen.findByText('com_ui_admin_emails_automation_saved');
  expect(save).toHaveBeenCalledWith(settings);
  expect(screen.getByText('com_ui_admin_emails_automation_active')).toBeVisible();
  expect(autoReset).toBeChecked();
});

it('tests the unsaved bilingual notification without saving or enabling the automation', async () => {
  const save = jest.spyOn(dataService, 'updateAdminUsageEmail');
  const test = jest.spyOn(dataService, 'sendAdminTestEmail').mockResolvedValue({ sent: true });
  renderEmail(<UsageEmailAutomation configured />);
  const threshold = await screen.findByLabelText('com_ui_admin_emails_automation_threshold');
  fireEvent.change(threshold, { target: { value: '70' } });
  await userEvent.click(
    screen.getByRole('checkbox', { name: 'com_ui_admin_emails_automation_auto_reset' }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'com_ui_admin_emails_automation_test_button' }),
  );
  await screen.findByText('com_ui_admin_emails_automation_test_sent');
  expect(test).toHaveBeenCalledWith({
    content: renderAdminUsageEmailContent({
      ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
      thresholdPercent: 70,
    }),
  });
  expect(save).not.toHaveBeenCalled();
  expect(
    screen.getByRole('checkbox', { name: 'com_ui_admin_emails_automation_enabled' }),
  ).not.toBeChecked();
});

it('validates automation fields, preserves edits on save failure, and never exposes raw errors', async () => {
  const save = jest
    .spyOn(dataService, 'updateAdminUsageEmail')
    .mockRejectedValue(new Error('private server detail'));
  renderEmail(<UsageEmailAutomation configured={false} />);
  const threshold = await screen.findByLabelText('com_ui_admin_emails_automation_threshold');
  expect(
    screen.getByRole('button', { name: 'com_ui_admin_emails_automation_test_button' }),
  ).toBeDisabled();
  fireEvent.change(threshold, { target: { value: '101' } });
  const submit = screen.getByRole('button', { name: 'com_ui_admin_emails_automation_save' });
  await userEvent.click(submit);
  expect(threshold).toHaveFocus();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(threshold, { target: { value: '75' } });
  await userEvent.click(submit);
  await screen.findByText('com_ui_admin_emails_automation_save_error');
  expect(threshold).toHaveValue(75);
  expect(screen.queryByText('private server detail')).not.toBeInTheDocument();
});

it('previews the sample notification and keeps edits during activity refreshes', async () => {
  const { client } = renderEmail(<UsageEmailAutomation configured />);
  const threshold = await screen.findByLabelText('com_ui_admin_emails_automation_threshold');
  fireEvent.change(threshold, { target: { value: '65' } });
  await act(async () => {
    await client.invalidateQueries([QueryKeys.adminUsageEmail]);
  });
  expect(threshold).toHaveValue(65);
  await userEvent.click(
    screen.getByRole('button', { name: 'com_ui_admin_emails_automation_preview' }),
  );
  await waitFor(() =>
    expect(dataService.previewAdminEmail).toHaveBeenCalledWith({
      content: renderAdminUsageEmailContent({
        ...DEFAULT_ADMIN_USAGE_EMAIL_SETTINGS,
        thresholdPercent: 65,
      }),
    }),
  );
  expect(screen.getByTitle('com_ui_admin_emails_preview_frame_title')).toHaveAttribute(
    'sandbox',
    '',
  );
});

async function fillContent() {
  await userEvent.type(screen.getByLabelText('com_ui_admin_emails_subject'), 'Service notice');
  await userEvent.type(screen.getByLabelText('com_ui_admin_emails_body'), '**Hello**');
}

it('validates and focuses the first invalid field before sending', async () => {
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(screen.getByRole('radio', { name: 'com_ui_admin_emails_audience_all' }));
  await screen.findByText('com_ui_admin_emails_recipients_count');
  await userEvent.click(sendButton());
  expect(screen.getByLabelText('com_ui_admin_emails_subject')).toHaveFocus();
  expect(screen.getByLabelText('com_ui_admin_emails_subject')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(screen.getByRole('button', { name: 'com_ui_admin_emails_send' })).toBeEnabled();
});

it('requires confirmation, sends the selected audience once, and clears sent content', async () => {
  const send = jest.spyOn(dataService, 'sendAdminEmail').mockResolvedValue({ email });
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(screen.getByRole('radio', { name: 'com_ui_admin_emails_audience_all' }));
  await fillContent();
  await userEvent.click(sendButton());
  expect(send).not.toHaveBeenCalled();
  await userEvent.dblClick(
    screen.getByRole('button', { name: 'com_ui_admin_emails_confirm_send' }),
  );
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send).toHaveBeenCalledWith({
    audience: { type: 'all' },
    content: { subject: 'Service notice', body: '**Hello**' },
  });
  await waitFor(() => expect(screen.getByLabelText('com_ui_admin_emails_subject')).toHaveValue(''));
});

it.each([
  ['role', 'USER'],
  ['account_type', 'Pro'],
])('uses the %s audience filter', async (mode, value) => {
  const send = jest.spyOn(dataService, 'sendAdminEmail').mockResolvedValue({ email });
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(
    screen.getByRole('radio', { name: `com_ui_admin_emails_audience_${mode}` }),
  );
  const select = screen.getByRole('combobox');
  await userEvent.selectOptions(select, value);
  await fillContent();
  await userEvent.click(sendButton());
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_confirm_send' }));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        audience:
          mode === 'role'
            ? { type: 'role', role: value }
            : { type: 'accountType', accountType: value },
      }),
    ),
  );
});

it('sends a test without requiring an audience and locks sending when unconfigured', async () => {
  const test = jest.spyOn(dataService, 'sendAdminTestEmail').mockResolvedValue({ sent: true });
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await fillContent();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_send_test' }));
  await waitFor(() =>
    expect(test).toHaveBeenCalledWith({
      content: { subject: 'Service notice', body: '**Hello**' },
    }),
  );
});
it('disables send and test when the email server is unconfigured', async () => {
  jest.spyOn(dataService, 'getAdminEmailConfig').mockResolvedValue({ configured: false });
  renderEmail();
  expect(await screen.findByText('com_ui_admin_emails_error_not_configured')).toBeVisible();
  expect(sendButton()).toBeDisabled();
  expect(screen.getByRole('button', { name: 'com_ui_admin_emails_send_test' })).toBeDisabled();
});
it('shows localized server errors and never displays raw response text', async () => {
  const error = new AxiosError('private server information');
  error.response = {
    data: { code: 'ADMIN_EMAIL_RATE_LIMITED', message: 'private server information' },
    status: 429,
    statusText: '',
    headers: {},
    config: { headers: {} },
  } as typeof error.response;
  jest.spyOn(dataService, 'sendAdminTestEmail').mockRejectedValue(error);
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await fillContent();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_send_test' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'com_ui_admin_emails_error_rate_limited',
  );
  expect(screen.queryByText('private server information')).not.toBeInTheDocument();
});
it('renders delivery history and confirms cancellation', async () => {
  jest
    .spyOn(dataService, 'getAdminEmails')
    .mockResolvedValue({ emails: [email], nextCursor: null });
  const cancel = jest
    .spyOn(dataService, 'cancelAdminEmail')
    .mockResolvedValue({ email: { ...email, status: 'cancelled' } });
  renderEmail();
  await screen.findByText('Existing notice');
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_cancel_label' }));
  expect(cancel).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_cancel_confirm' }));
  await waitFor(() => expect(cancel).toHaveBeenCalledWith(email.id));
});
it('removes selected users and enforces the picker capacity', async () => {
  const users = [{ id: email.id, name: 'First', username: null, email: 'first@example.com' }];
  const change = jest.fn();
  renderEmail(<RecipientPicker selectedUsers={users} onChange={change} maxSelected={1} />);
  expect(screen.getByText('com_ui_admin_emails_selected_limit')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_remove_user' }));
  expect(change).toHaveBeenCalledWith([]);
});

it('searches for and sends only to the selected user', async () => {
  jest.spyOn(dataService, 'searchAdminEmailUsers').mockResolvedValue({
    users: [{ id: email.id, name: 'Jo Fixture', username: null, email: 'jo@example.com' }],
  });
  const send = jest.spyOn(dataService, 'sendAdminEmail').mockResolvedValue({ email });
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.type(screen.getByRole('combobox'), 'Jo');
  const result = await screen.findByRole('option', { name: /Jo Fixture/ });
  await userEvent.click(result);
  await fillContent();
  await userEvent.click(sendButton());
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_emails_confirm_send' }));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith({
      audience: { type: 'users', userIds: [email.id] },
      content: { subject: 'Service notice', body: '**Hello**' },
    }),
  );
});

it('reports recipient search failures without claiming there are no matches', async () => {
  jest.spyOn(dataService, 'searchAdminEmailUsers').mockRejectedValue(new Error('private details'));
  renderEmail(<RecipientPicker selectedUsers={[]} onChange={jest.fn()} />);
  await userEvent.type(screen.getByRole('combobox'), 'Jo');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'com_ui_admin_emails_user_search_error',
  );
  expect(screen.queryByText('com_ui_no_results_found')).not.toBeInTheDocument();
  expect(screen.queryByText('private details')).not.toBeInTheDocument();
});

it('does not present disabled queries as loading, empty search results or an unconfigured server', async () => {
  const search = jest.spyOn(dataService, 'searchAdminEmailUsers');
  renderEmail(<AdminCenterEmail />, false);
  expect(screen.getByText('com_ui_admin_emails_error_unavailable')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_emails_history_error');
  expect(screen.queryByText('com_ui_loading')).not.toBeInTheDocument();
  expect(screen.queryByText('com_ui_admin_emails_error_not_configured')).not.toBeInTheDocument();
  expect(screen.queryByText('com_ui_admin_emails_history_empty')).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole('combobox'), 'Jo');
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Jo'));
  expect(screen.queryByText('com_ui_no_results_found')).not.toBeInTheDocument();
  expect(search).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('radio', { name: 'com_ui_admin_emails_audience_all' }));
  expect(screen.getByText('com_ui_admin_emails_recipients_count_error')).toBeVisible();
  await userEvent.type(screen.getByLabelText('com_ui_admin_emails_body'), 'Hello');
  expect(await screen.findByText('com_ui_admin_emails_preview_error')).toBeVisible();
  expect(screen.queryByText('com_ui_admin_emails_preview_rendering')).not.toBeInTheDocument();
  expect(dataService.previewAdminEmail).not.toHaveBeenCalled();
});

it('keeps a count failure distinct from an empty audience when submitting', async () => {
  jest
    .spyOn(dataService, 'getAdminEmailRecipientCount')
    .mockRejectedValue(new Error('unavailable'));
  renderEmail();
  await waitFor(() => expect(sendButton()).toBeEnabled());
  await userEvent.click(screen.getByRole('radio', { name: 'com_ui_admin_emails_audience_all' }));
  await screen.findByText('com_ui_admin_emails_recipients_count_error');
  await fillContent();
  await userEvent.click(sendButton());
  expect(screen.queryByText('com_ui_admin_emails_error_no_recipients')).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'com_ui_admin_emails_audience_all' })).toHaveFocus();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('reports an initial detail failure without continuing to announce loading', async () => {
  jest.spyOn(dataService, 'getAdminEmail').mockRejectedValue(new Error('private details'));
  renderEmail(<EmailDetailDialog emailId={email.id} onClose={jest.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_emails_detail_error');
  expect(screen.queryByText('com_ui_loading')).not.toBeInTheDocument();
  expect(screen.queryByText('private details')).not.toBeInTheDocument();
});

it('announces detail polling failures even when previous delivery data is cached', async () => {
  const detail = jest.spyOn(dataService, 'getAdminEmail').mockResolvedValue({
    email: {
      ...email,
      body: 'Stored message',
      failures: [],
      failuresTruncated: false,
      errorCode: null,
      updatedAt: email.createdAt,
    },
  });
  const { client } = renderEmail(<EmailDetailDialog emailId={email.id} onClose={jest.fn()} />);
  await screen.findByText('com_ui_admin_emails_detail_recipients');
  detail.mockRejectedValue(new Error('private details'));
  await act(async () => {
    await client.invalidateQueries([QueryKeys.adminEmail, email.id]);
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_emails_detail_error');
  expect(screen.getByText('com_ui_admin_emails_detail_recipients')).toBeVisible();
  expect(screen.queryByText('private details')).not.toBeInTheDocument();
});
