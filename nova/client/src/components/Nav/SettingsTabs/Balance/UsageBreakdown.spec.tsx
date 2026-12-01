import React from 'react';
import { render, screen } from '@testing-library/react';
import type t from 'librechat-data-provider';
import UsageBreakdown from './UsageBreakdown';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string | number>) => {
    const labels: Record<string, string> = {
      com_ui_usage_active_days: 'Active days',
      com_ui_usage_active_days_info: 'Days with messages',
      com_ui_usage_activity_description: 'Activity description',
      com_ui_usage_by_agent: 'Top agents',
      com_ui_usage_by_model: 'Top models',
      com_ui_usage_conversations: 'chats',
      com_ui_usage_daily_messages: 'Daily usage',
      com_ui_usage_daily_messages_info: 'Hover for daily details',
      com_ui_usage_empty: 'No usage yet',
      com_ui_usage_last_30_days: 'Last 30 days',
      com_ui_usage_last_30_days_info: 'Messages in the last 30 days',
      com_ui_usage_loading: 'Loading usage',
      com_ui_usage_messages: 'messages',
      com_ui_usage_ranking_info: 'Share of active conversations',
      com_ui_usage_summary: 'Usage summary',
      com_ui_usage_this_month: 'This month',
      com_ui_usage_this_month_info: 'Conversations this month',
    };
    if (key === 'com_ui_usage_active_days_value') {
      return `${values?.[0]} of ${values?.[1]}`;
    }
    if (key === 'com_ui_usage_daily_messages_aria') {
      return `${values?.[0]} messages across ${values?.[1]} active days`;
    }
    if (key === 'com_ui_usage_daily_messages_day') {
      return `${values?.[0]}: ${values?.[1]} messages`;
    }
    if (key === 'com_ui_usage_daily_messages_day_singular') {
      return `${values?.[0]}: ${values?.[1]} message`;
    }
    if (key === 'com_ui_usage_ranking_item_info') {
      return `${values?.[0]} conversations · ${values?.[1]}% of activity`;
    }
    return labels[key] ?? key;
  },
}));

const stats: t.TUserStatsResponse = {
  user: {
    _id: 'user-1',
    email: 'user@example.com',
    role: 'USER',
    createdAt: '2026-08-01T00:00:00.000Z',
    lastSeen: '2026-08-20T00:00:00.000Z',
  },
  usage: {
    tokens: 900,
    cost: '12.34',
    daily: [],
    byModel: [],
    byAgent: [],
  },
  activity: {
    monthlyConversations: 12,
    last30DaysMessages: 48,
    activeDays: 9,
    daily: [
      { date: '2026-08-19', messages: 18 },
      { date: '2026-08-20', messages: 30 },
    ],
    byModel: [{ model: 'gpt-5', conversations: 8 }],
    byAgent: [{ agent_id: 'agent-1', name: 'Policy Analyst', conversations: 6 }],
  },
};

describe('UsageBreakdown', () => {
  it('shows activity metrics without token, cost, or credit terminology', () => {
    render(<UsageBreakdown stats={stats} />);

    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('48')).toBeInTheDocument();
    expect(screen.getByText('9 of 30')).toBeInTheDocument();
    expect(screen.getByText('Policy Analyst')).toBeInTheDocument();
    expect(screen.getByText('gpt-5')).toBeInTheDocument();
    expect(screen.queryByText(/tokens/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/credits/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/12\.34/)).not.toBeInTheDocument();
  });

  it('provides accessible hover and focus details for the daily chart', () => {
    render(<UsageBreakdown stats={stats} />);

    expect(screen.getByText('48 messages across 9 active days')).toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: '2026-08-19: 18 messages' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Daily usage: Hover for daily details' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('listitem', {
        name: 'Policy Analyst: 6 conversations · 100% of activity',
      }),
    ).toBeInTheDocument();
  });
});
