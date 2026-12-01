import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { ConnectionStatusResponse } from 'librechat-data-provider';
import ConnectionStatusView from './ConnectionStatusView';

const mockRefetch = jest.fn();
const mockUseConnectionStatusQuery = jest.fn();

jest.mock('~/components/ui', () => ({
  DashboardHeader: ({ title }: { title: string }) => <div>{title}</div>,
}));
jest.mock('~/data-provider', () => ({
  useConnectionStatusQuery: () => mockUseConnectionStatusQuery(),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const response: ConnectionStatusResponse = {
  status: 'attention',
  checkedAt: '2026-09-09T12:00:00.000Z',
  release: { id: 'release-123', version: 'v2.0.0' },
  summary: { connected: 1, failed: 2, not_configured: 1 },
  connections: [
    {
      id: 'mongodb',
      group: 'core',
      check: 'direct',
      status: 'connected',
      latencyMs: 12,
      reason: null,
    },
    {
      id: 'rag',
      group: 'ai',
      check: 'direct',
      status: 'failed',
      latencyMs: 5001,
      reason: 'timeout',
    },
    {
      id: 'postgresql',
      group: 'ai',
      check: 'via_rag',
      status: 'failed',
      latencyMs: 5001,
      reason: 'timeout',
    },
    {
      id: 'key_vault',
      group: 'platform',
      check: 'direct',
      status: 'not_configured',
      latencyMs: null,
      reason: null,
    },
  ],
};

describe('ConnectionStatusView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseConnectionStatusQuery.mockReturnValue({
      data: response,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mockRefetch,
    });
  });

  it('shows release context, dependency states, and the RAG database relationship', () => {
    render(
      <RecoilRoot>
        <ConnectionStatusView />
      </RecoilRoot>,
    );

    expect(screen.getByText('v2.0.0')).toBeInTheDocument();
    expect(screen.getAllByText('com_ui_connections_attention')).toHaveLength(2);
    expect(screen.getByText('com_ui_connections_postgresql')).toBeInTheDocument();
    expect(screen.getAllByText('com_ui_connections_reason_timeout')).toHaveLength(2);
    expect(screen.getAllByText('com_ui_connections_status_failed')).toHaveLength(3);
  });

  it('runs all checks again from the refresh control', () => {
    render(
      <RecoilRoot>
        <ConnectionStatusView />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_connections_refresh' }));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});
