import React from 'react';
import { RecoilRoot } from 'recoil';
import userEvent from '@testing-library/user-event';
import { dataService } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from 'test/layout-test-utils';
import AdminCenterGuardrails from '../AdminCenterGuardrails';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: { name?: string; rule?: string }) => {
    if (options?.name) return `${key} ${options.name}`;
    if (options?.rule) return `${key} ${options.rule}`;
    return key;
  },
}));

function renderMonitoring(lang = 'en-US') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <RecoilRoot
        initializeState={({ set }) => {
          set(store.queriesEnabled, true);
          set(store.lang, lang);
        }}
      >
        <AdminCenterGuardrails />
      </RecoilRoot>
    </QueryClientProvider>,
    { wrapper: React.Fragment },
  );
}

const summary = {
  totalBlocks: 2,
  totalUsers: 1,
  trend: [{ date: '2026-11-13', count: 2 }],
  rules: [{ rule: 'jailbreak' as const, count: 2 }],
  users: [
    {
      userId: 'user-id',
      name: 'Example User',
      count: 2,
      latestBlockAt: '2026-11-14T12:00:00.000Z',
    },
  ],
  nextCursor: null,
};

afterEach(() => jest.restoreAllMocks());

it('opens visible details from the block count and restores focus when closed', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  jest.spyOn(dataService, 'getAdminGuardrailEvents').mockResolvedValue({
    totalBlocks: 2,
    rules: [{ rule: 'jailbreak', count: 2 }],
    events: [{ occurredAt: '2026-11-13T12:00:00.000Z', rules: ['jailbreak'] }],
    nextCursor: null,
  });
  renderMonitoring();
  const table = screen.getByRole('table', { name: 'com_ui_admin_guardrails_users' });
  const count = await within(table).findByText('2', { exact: true });
  await userEvent.click(count);
  const dialog = await screen.findByRole('dialog', {
    name: 'com_ui_admin_guardrails_events Example User',
  });
  expect(
    within(dialog).getByRole('table', { name: 'com_ui_admin_guardrails_user_rule_counts' }),
  ).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(
    screen.getByRole('button', { name: 'com_ui_admin_guardrails_details_for Example User' }),
  ).toHaveFocus();
});

it('opens the user dialog even when the details request fails and keeps its close action available', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  jest
    .spyOn(dataService, 'getAdminGuardrailEvents')
    .mockRejectedValue(new Error('synthetic-private-failure'));
  renderMonitoring();
  await userEvent.click(
    await screen.findByRole('button', { name: 'com_ui_admin_guardrails_details_for Example User' }),
  );
  const dialog = await screen.findByRole('dialog', {
    name: 'com_ui_admin_guardrails_events Example User',
  });
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'com_ui_admin_guardrails_error',
  );
  expect(within(dialog).queryByText('synthetic-private-failure')).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'com_ui_close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('offers named filters, a chart data table, and keyboard access to content-free user events', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  const getEvents = jest.spyOn(dataService, 'getAdminGuardrailEvents').mockResolvedValue({
    totalBlocks: 2,
    rules: [{ rule: 'jailbreak', count: 2 }],
    events: [{ occurredAt: '2026-11-13T12:00:00.000Z', rules: ['jailbreak'] }],
    nextCursor: null,
  });
  renderMonitoring();
  expect(
    screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }),
  ).toBeInTheDocument();
  await screen.findByRole('button', { name: 'com_ui_admin_guardrails_daily' });
  expect(screen.getByRole('group', { name: 'com_ui_admin_guardrails_period' })).toBeInTheDocument();
  await userEvent.click(await screen.findByText('com_ui_admin_guardrails_trend_table'));
  expect(screen.getByRole('table', { name: 'com_ui_admin_guardrails_trend' })).toBeVisible();
  const user = await screen.findByRole('button', {
    name: 'com_ui_admin_guardrails_view_user Example User',
  });
  user.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() =>
    expect(getEvents).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-id' }),
      expect.anything(),
    ),
  );
  expect(await screen.findByText('2026-11-13 07:00:00 EST')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'com_ui_admin_guardrails_events Example User' }),
  ).toHaveFocus();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('filters the report and lets users drill from complete rule counts into matching timestamps', async () => {
  const load = jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  const getEvents = jest
    .spyOn(dataService, 'getAdminGuardrailEvents')
    .mockImplementation(async (params) => ({
      totalBlocks: 2,
      rules: [
        { rule: 'jailbreak', count: 2 },
        { rule: 'violence', count: 1 },
      ],
      events:
        params.rule === 'violence'
          ? [{ occurredAt: '2026-11-12T12:00:00.000Z', rules: ['jailbreak', 'violence'] }]
          : [{ occurredAt: '2026-11-13T12:00:00.000Z', rules: ['jailbreak'] }],
      nextCursor: null,
    }));
  renderMonitoring();
  const filter = screen.getByRole('combobox', { name: 'com_ui_admin_guardrails_type_filter' });
  await userEvent.selectOptions(filter, 'jailbreak');
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ rule: 'jailbreak' }),
      expect.anything(),
    ),
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'com_ui_admin_guardrails_view_user Example User' }),
  );
  const counts = await screen.findByRole('table', {
    name: 'com_ui_admin_guardrails_user_rule_counts',
  });
  expect(within(counts).getByRole('cell', { name: '2' })).toBeInTheDocument();
  expect(within(counts).getByRole('cell', { name: '1' })).toBeInTheDocument();
  const violence = within(counts).getByRole('button', {
    name: 'com_ui_admin_guardrails_show_rule com_ui_admin_guardrails_rule_violence',
  });
  violence.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() =>
    expect(getEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'user-id', rule: 'violence' }),
      expect.anything(),
    ),
  );
  expect(await screen.findByText('2026-11-12 07:00:00 EST')).toBeInTheDocument();
  expect(violence).toHaveFocus();
  expect(violence).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('2026-11-13 07:00:00 EST')).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: 'com_ui_admin_guardrails_all_user_blocks' }),
  );
  await waitFor(() => expect(screen.getByText('2026-11-13 07:00:00 EST')).toBeInTheDocument());
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await userEvent.selectOptions(filter, 'all');
  expect(filter).toHaveValue('all');
  expect(
    screen.queryByRole('table', { name: 'com_ui_admin_guardrails_user_rule_counts' }),
  ).not.toBeInTheDocument();
});

it('uses the shared report date presets and immediately applies monthly grouping', async () => {
  const load = jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  renderMonitoring();
  await screen.findByRole('button', { name: 'com_ui_admin_guardrails_view_user Example User' });
  let finish: ((value: typeof summary) => void) | undefined;
  load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const month = screen.getByRole('button', { name: 'com_ui_admin_guardrails_monthly' });
  await userEvent.click(month);
  expect(month).toHaveFocus();
  expect(month).toHaveAttribute('aria-pressed', 'true');
  expect(finish).toBeDefined();
  await act(async () => {
    finish?.(summary);
  });
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ period: 'month' }),
      expect.anything(),
    ),
  );
  expect(screen.getByRole('button', { name: 'com_ui_admin_guardrails_monthly' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const previous = load.mock.calls.at(-1)?.[0];
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }));
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_7_days' }));
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].from).not.toBe(previous?.from));
  expect(load.mock.calls.at(-1)?.[0].period).toBe('month');
});

it('resets the user page when the date range changes and refreshes the current report', async () => {
  const load = jest
    .spyOn(dataService, 'getAdminGuardrails')
    .mockResolvedValue({ ...summary, nextCursor: 'next-page' });
  renderMonitoring();
  const next = await screen.findByRole('button', { name: 'com_ui_admin_guardrails_next_users' });
  await waitFor(() => expect(next).toBeEnabled());
  await userEvent.click(next);
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: 'next-page' }),
      expect.anything(),
    ),
  );
  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'com_ui_admin_guardrails_type_filter' }),
    'violence',
  );
  await waitFor(() =>
    expect(load.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ rule: 'violence' })),
  );
  expect(load.mock.calls.at(-1)?.[0].cursor).toBeUndefined();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }));
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_7_days' }));
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].cursor).toBeUndefined());
  const calls = load.mock.calls.length;
  const refresh = screen.getByRole('button', { name: 'com_ui_admin_guardrails_refresh' });
  await waitFor(() => expect(refresh).toBeEnabled());
  await userEvent.click(refresh);
  await waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(calls));
});

it('distinguishes empty data from a failed report and announces the error', async () => {
  const load = jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue({
    totalBlocks: 0,
    totalUsers: 0,
    trend: [],
    rules: [],
    users: [],
    nextCursor: null,
  });
  const first = renderMonitoring();
  expect(await screen.findByText('com_ui_admin_guardrails_empty')).toBeInTheDocument();
  first.unmount();
  load.mockRejectedValue(new Error('private-database-error'));
  renderMonitoring();
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_guardrails_error');
  expect(screen.queryByText('com_ui_admin_guardrails_empty')).not.toBeInTheDocument();
  expect(screen.queryByText('private-database-error')).not.toBeInTheDocument();
});

it('sends Eastern start and end times and blocks reversed same-day times with an announced error', async () => {
  const load = jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  renderMonitoring();
  await screen.findByRole('button', { name: 'com_ui_admin_guardrails_view_user Example User' });
  expect(load).toHaveBeenLastCalledWith(
    expect.objectContaining({ fromTime: '00:00', toTime: '23:59', sort: 'blocks_desc' }),
    expect.anything(),
  );
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }));
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_today' }));
  await waitFor(() => {
    const last = load.mock.calls.at(-1)?.[0];
    expect(last?.from).toBe(last?.to);
  });
  const start = screen.getByLabelText('com_ui_admin_guardrails_start_time');
  const end = screen.getByLabelText('com_ui_admin_guardrails_end_time');
  fireEvent.change(start, { target: { value: '09:00' } });
  fireEvent.change(end, { target: { value: '17:30' } });
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ fromTime: '09:00', toTime: '17:30' }),
      expect.anything(),
    ),
  );
  const calls = load.mock.calls.length;
  fireEvent.change(end, { target: { value: '08:00' } });
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_guardrails_time_error');
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(end).toHaveAccessibleDescription('com_ui_admin_guardrails_time_error');
  expect(load.mock.calls.length).toBe(calls);
  fireEvent.change(end, { target: { value: '18:00' } });
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ fromTime: '09:00', toTime: '18:00' }),
      expect.anything(),
    ),
  );
});

it('sorts users by name or block count and searches on the server from the first page', async () => {
  const load = jest
    .spyOn(dataService, 'getAdminGuardrails')
    .mockResolvedValue({ ...summary, nextCursor: 'next-page' });
  renderMonitoring();
  const next = await screen.findByRole('button', { name: 'com_ui_admin_guardrails_next_users' });
  await waitFor(() => expect(next).toHaveAttribute('aria-disabled', 'false'));
  next.focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].cursor).toBe('next-page'));
  expect(next).toHaveFocus();
  const table = screen.getByRole('table', { name: 'com_ui_admin_guardrails_users' });
  const [userHeader, latestHeader, blocksHeader] = within(table).getAllByRole('columnheader');
  expect(blocksHeader).toHaveAttribute('aria-sort', 'descending');
  expect(userHeader).not.toHaveAttribute('aria-sort');
  expect(within(table).getByText('2026-11-14 07:00:00 EST')).toHaveAttribute(
    'datetime',
    '2026-11-14T12:00:00.000Z',
  );
  const latest = within(latestHeader).getByRole('button', {
    name: 'com_ui_admin_guardrails_latest_block',
  });
  await userEvent.click(latest);
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].sort).toBe('latest_desc'));
  expect(load.mock.calls.at(-1)?.[0].cursor).toBeUndefined();
  expect(latestHeader).toHaveAttribute('aria-sort', 'descending');
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].sort).toBe('latest_asc'));
  expect(latestHeader).toHaveAttribute('aria-sort', 'ascending');
  await userEvent.click(
    within(userHeader).getByRole('button', { name: 'com_ui_admin_guardrails_user' }),
  );
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].sort).toBe('name_asc'));
  expect(load.mock.calls.at(-1)?.[0].cursor).toBeUndefined();
  expect(userHeader).toHaveAttribute('aria-sort', 'ascending');
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].sort).toBe('name_desc'));
  await userEvent.click(
    within(blocksHeader).getByRole('button', { name: 'com_ui_admin_guardrails_blocks' }),
  );
  // The first block-count page is already cached, so only the sort state is asserted here.
  await waitFor(() => expect(blocksHeader).toHaveAttribute('aria-sort', 'descending'));
  expect(userHeader).not.toHaveAttribute('aria-sort');
  await userEvent.click(
    within(blocksHeader).getByRole('button', { name: 'com_ui_admin_guardrails_blocks' }),
  );
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].sort).toBe('blocks_asc'));
  load.mockResolvedValue({ ...summary, users: [], nextCursor: null });
  await userEvent.type(
    screen.getByRole('searchbox', { name: 'com_ui_admin_guardrails_search' }),
    '  Exam ',
  );
  await waitFor(() =>
    expect(load).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Exam', sort: 'blocks_asc' }),
      expect.anything(),
    ),
  );
  expect(load.mock.calls.at(-1)?.[0].cursor).toBeUndefined();
  await waitFor(() =>
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain(
      'com_ui_admin_guardrails_no_matches',
    ),
  );
});

it('shows event times in Eastern time for French and sorts a user history oldest first', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  const getEvents = jest.spyOn(dataService, 'getAdminGuardrailEvents').mockResolvedValue({
    totalBlocks: 2,
    rules: [{ rule: 'jailbreak', count: 2 }],
    // Daylight time in July and standard time in November.
    events: [
      { occurredAt: '2026-11-13T12:00:00.000Z', rules: ['jailbreak'] },
      { occurredAt: '2026-07-01T03:30:00.000Z', rules: ['jailbreak'] },
    ],
    nextCursor: null,
  });
  renderMonitoring('fr-FR');
  await userEvent.click(
    await screen.findByRole('button', { name: 'com_ui_admin_guardrails_view_user Example User' }),
  );
  expect(await screen.findByText('2026-11-13 07:00:00 HNE')).toBeInTheDocument();
  expect(screen.getByText('2026-06-30 23:30:00 HAE')).toBeInTheDocument();
  const occurrences = screen.getByRole('table', {
    name: 'com_ui_admin_guardrails_individual_blocks',
  });
  const timeHeader = within(occurrences).getAllByRole('columnheader')[0];
  expect(timeHeader).toHaveAttribute('aria-sort', 'descending');
  const timeSort = within(timeHeader).getByRole('button', { name: 'com_ui_admin_guardrails_time' });
  timeSort.focus();
  await userEvent.keyboard('{Enter}');
  expect(timeSort).toHaveFocus();
  await waitFor(() =>
    expect(getEvents).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: 'user-id', sort: 'oldest' }),
      expect.anything(),
    ),
  );
  const resorted = await screen.findByRole('table', {
    name: 'com_ui_admin_guardrails_individual_blocks',
  });
  expect(within(resorted).getAllByRole('columnheader')[0]).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
});

async function chooseCustomDates(start: string, end: string) {
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }));
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_custom_range' }));
  fireEvent.change(screen.getByLabelText('com_ui_admin_date_start'), { target: { value: start } });
  fireEvent.change(screen.getByLabelText('com_ui_admin_date_end'), { target: { value: end } });
}

it('opens the custom date range with valid dates and no error announcement', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  renderMonitoring();
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_last_30_days' }));
  // Replaced text is what a live region would have announced before the dates were set.
  const replacedText: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      replacedText.push(record.oldValue ?? '');
      record.removedNodes.forEach((node) => replacedText.push(node.textContent ?? ''));
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    characterDataOldValue: true,
  });
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_admin_date_custom_range' }));
  observer.disconnect();
  const start = screen.getByLabelText('com_ui_admin_date_start');
  expect(start).toHaveFocus();
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(start).toHaveAccessibleDescription('com_ui_admin_date_days_selected');
  expect(screen.getByLabelText('com_ui_admin_date_end')).not.toHaveAttribute('aria-invalid');
  expect(screen.getByRole('button', { name: 'com_ui_apply' })).toBeEnabled();
  expect(replacedText).not.toContain('com_ui_admin_date_invalid_range');
});

it('announces an invalid custom date range and associates it with the fields and Apply', async () => {
  jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  renderMonitoring();
  await chooseCustomDates('2025-11-03', '2025-11-02');
  const start = screen.getByLabelText('com_ui_admin_date_start');
  const end = screen.getByLabelText('com_ui_admin_date_end');
  const apply = screen.getByRole('button', { name: 'com_ui_apply' });
  const status = screen
    .getAllByRole('status')
    .find((element) => element.textContent === 'com_ui_admin_date_invalid_range');
  expect(status).toBeDefined();
  for (const field of [start, end]) {
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('com_ui_admin_date_invalid_range');
  }
  expect(apply).toBeDisabled();
  expect(apply).toHaveAccessibleDescription('com_ui_admin_date_invalid_range');
  fireEvent.change(end, { target: { value: '2025-11-04' } });
  expect(status).toHaveTextContent('com_ui_admin_date_days_selected');
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).toHaveAccessibleDescription('com_ui_admin_date_days_selected');
  expect(apply).toBeEnabled();
  fireEvent.change(end, { target: { value: '' } });
  expect(status).toHaveTextContent('com_ui_admin_date_invalid_range');
  expect(start).not.toHaveAttribute('aria-invalid');
  expect(end).toHaveAttribute('aria-invalid', 'true');
  expect(apply).toBeDisabled();
  expect(apply).toHaveAccessibleDescription('com_ui_admin_date_invalid_range');
});

it('lets administrators choose the repeated standard-time hour at the fall clock change', async () => {
  const load = jest.spyOn(dataService, 'getAdminGuardrails').mockResolvedValue(summary);
  renderMonitoring();
  await screen.findByRole('button', { name: 'com_ui_admin_guardrails_view_user Example User' });
  await chooseCustomDates('2025-11-02', '2025-11-02');
  await userEvent.click(screen.getByRole('button', { name: 'com_ui_apply' }));
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].from).toBe('2025-11-02'));
  expect(
    screen.queryByLabelText('com_ui_admin_guardrails_start_occurrence'),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('com_ui_admin_guardrails_start_time'), {
    target: { value: '01:30' },
  });
  fireEvent.change(screen.getByLabelText('com_ui_admin_guardrails_end_time'), {
    target: { value: '01:45' },
  });
  // The earlier daylight-time occurrence remains the default and is not sent explicitly.
  await waitFor(() =>
    expect(load.mock.calls.at(-1)?.[0]).toMatchObject({ fromTime: '01:30', toTime: '01:45' }),
  );
  expect(load.mock.calls.at(-1)?.[0]).not.toHaveProperty('fromOccurrence');
  const startOccurrence = screen.getByLabelText('com_ui_admin_guardrails_start_occurrence');
  const endOccurrence = screen.getByLabelText('com_ui_admin_guardrails_end_occurrence');
  expect(startOccurrence).toHaveValue('earlier');
  const calls = load.mock.calls.length;
  // 01:30 EST is after 01:45 EDT, so the window is reversed until the end also moves.
  await userEvent.selectOptions(startOccurrence, 'later');
  expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_admin_guardrails_time_error');
  expect(startOccurrence).toHaveAttribute('aria-invalid', 'true');
  expect(startOccurrence).toHaveAccessibleDescription('com_ui_admin_guardrails_time_error');
  expect(load.mock.calls.length).toBe(calls);
  await userEvent.selectOptions(endOccurrence, 'later');
  await waitFor(() =>
    expect(load.mock.calls.at(-1)?.[0]).toMatchObject({
      fromTime: '01:30',
      fromOccurrence: 'later',
      toTime: '01:45',
      toOccurrence: 'later',
    }),
  );
  expect(
    screen.getAllByText(
      '2025-11-02 01:30 com_ui_admin_guardrails_zone_standard – 2025-11-02 01:45 com_ui_admin_guardrails_zone_standard · com_ui_admin_guardrails_timezone',
    ).length,
  ).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('com_ui_admin_guardrails_end_time'), {
    target: { value: '03:00' },
  });
  await waitFor(() => expect(load.mock.calls.at(-1)?.[0].toTime).toBe('03:00'));
  expect(load.mock.calls.at(-1)?.[0]).not.toHaveProperty('toOccurrence');
  expect(load.mock.calls.at(-1)?.[0]).toMatchObject({ fromOccurrence: 'later' });
  expect(screen.queryByLabelText('com_ui_admin_guardrails_end_occurrence')).not.toBeInTheDocument();
});
