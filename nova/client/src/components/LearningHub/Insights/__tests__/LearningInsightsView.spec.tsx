import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TLearningSummaryResponse } from 'librechat-data-provider';
import type { LearningInsightsLabels, LearningInsightsViewProps } from '../types';

import LearningInsightsView, { fillLearningActivityDays } from '../LearningInsightsView';

const mockRefetch = jest.fn();
const mockUseLearningSummaryQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useLearningSummaryQuery: (params: { days?: number; source?: string }) =>
    mockUseLearningSummaryQuery(params),
}));

const labels: LearningInsightsLabels = {
  eyebrow: 'Administration',
  title: 'Learning insights',
  description: 'Review aggregate outcomes.',
  privacyNotice: 'Only aggregate activity is shown.',
  loadingLabel: 'Loading insights',
  refreshingLabel: 'Refreshing insights',
  errorTitle: 'Insights unavailable',
  errorDescription: 'The aggregate report could not be loaded.',
  retryLabel: 'Try again',
  emptyTitle: 'No learning activity',
  emptyDescription: 'No aggregate events match these filters.',
  suppressedTitle: 'Insights hidden for privacy',
  suppressedDescription:
    'This selection contains a cohort or breakdown with fewer than five distinct learners.',
  suppressedBreakdownsNotice: 'Some small-cohort breakdowns are hidden.',
  suppressedValueLabel: 'Hidden',
  timeframeLabel: 'Timeframe',
  sourceLabel: 'Source',
  metrics: {
    uniqueLearners: 'Unique learners',
    totalActivity: 'Total activity',
    pathsCompleted: 'Paths completed',
    labsCompleted: 'Labs completed',
    knowledgeAccuracy: 'Knowledge accuracy',
    helpInteractions: 'Help interactions',
  },
  activity: {
    title: 'Activity over time',
    description: 'Aggregate daily learning events.',
    eventCountLabel: 'events',
  },
  funnels: {
    title: 'Path and lab outcomes',
    description: 'Observed completion among learners who started.',
    pathsTitle: 'Learning paths',
    labsTitle: 'Practice labs',
    startedLabel: 'Started',
    completedLabel: 'Completed',
    completionRateLabel: 'Completion rate',
    emptyLabel: 'No funnel activity.',
  },
  knowledge: {
    title: 'Knowledge checks',
    description: 'Aggregate assessment outcomes.',
    attemptsLabel: 'attempts',
    correctLabel: 'Correct',
    incorrectLabel: 'Review needed',
    accuracyLabel: 'Accuracy',
    checkBreakdownTitle: 'Attempts by check',
    emptyLabel: 'No knowledge checks.',
  },
  help: {
    title: 'Help and support',
    description: 'Aggregate support activity.',
    faqResultsOpenedLabel: 'FAQ results opened',
    contextualNavigationsLabel: 'Contextual help navigations',
    contentBreakdownTitle: 'Most-used help content',
    emptyLabel: 'No help activity.',
  },
};

const props: LearningInsightsViewProps = {
  labels,
  names: {
    paths: { 'first-15-minutes': 'First 15 minutes' },
    labs: { 'classification-lab': 'Classification practice' },
    knowledgeChecks: { 'classification-check-1': 'Classification foundations' },
    helpItems: { 'chat-vs-work': 'Chat or Work' },
  },
  timeframeOptions: [
    { value: 30, label: '30 days' },
    { value: 90, label: '90 days' },
  ],
  sourceOptions: [
    { value: 'all', label: 'All sources' },
    { value: 'faq', label: 'FAQ' },
  ],
  allSourcesValue: 'all',
  locale: 'en-CA',
};

const summary: TLearningSummaryResponse = {
  windowDays: 30,
  since: '2026-07-01T00:00:00.000Z',
  sources: ['learning_hub', 'faq', 'contextual_help'],
  privacy: {
    suppressed: false,
    minimumCohortSize: 5,
    hasSuppressedBreakdowns: false,
    suppressedOutcomeFamilies: [],
    totalEventsSuppressed: false,
  },
  totals: { events: 73, uniqueUsers: 19 },
  byEvent: [{ key: 'path_started', count: 14 }],
  byModule: [{ key: 'getting-started', count: 12 }],
  byAudience: [{ key: 'beginner', count: 18 }],
  bySource: [{ key: 'learning_hub', count: 54 }],
  byKnowledgeCheck: [{ key: 'classification-check-1', count: 17 }],
  byHelp: [{ key: 'chat-vs-work', count: 9 }],
  daily: [
    { date: '2026-07-29', count: 21 },
    { date: '2026-07-30', count: 24 },
  ],
  outcomes: {
    paths: { started: 14, completed: 8 },
    modules: { completed: 22 },
    labs: { started: 16, completed: 11 },
    knowledgeChecks: { attempts: 17, correct: 13, incorrect: 4, accuracyRate: 76.5 },
    progress: { resumed: 6, reset: 1 },
    help: { faqResultsOpened: 9, contextualNavigations: 5 },
  },
  funnels: {
    paths: [
      {
        key: 'first-15-minutes',
        startedEvents: 14,
        completedEvents: 8,
        uniqueStarters: 12,
        uniqueCompleters: 7,
        observedCompletionRate: 58.3,
      },
    ],
    labs: [
      {
        key: 'classification-lab',
        startedEvents: 16,
        completedEvents: 11,
        uniqueStarters: 13,
        uniqueCompleters: 9,
        observedCompletionRate: 69.2,
      },
    ],
  },
};

const setQueryState = (
  state: {
    data?: TLearningSummaryResponse;
    isLoading?: boolean;
    isError?: boolean;
    isFetching?: boolean;
  } = {},
) => {
  mockUseLearningSummaryQuery.mockReturnValue({
    data: state.data,
    isLoading: state.isLoading ?? false,
    isError: state.isError ?? false,
    isFetching: state.isFetching ?? false,
    refetch: mockRefetch,
  });
};

describe('LearningInsightsView', () => {
  beforeEach(() => {
    mockRefetch.mockReset();
    mockUseLearningSummaryQuery.mockReset();
  });

  it('renders privacy-safe aggregate outcomes and named content breakdowns', () => {
    setQueryState({ data: summary });

    render(<LearningInsightsView {...props} />);

    expect(mockUseLearningSummaryQuery).toHaveBeenCalledWith({ days: 30, source: undefined });
    expect(screen.getByText('Only aggregate activity is shown.')).toBeInTheDocument();
    expect(screen.getByText('Unique learners')).toBeInTheDocument();
    expect(screen.getByText('19')).toBeInTheDocument();
    expect(screen.getAllByText('76.5%')).toHaveLength(2);
    expect(screen.getByText('First 15 minutes')).toBeInTheDocument();
    expect(screen.getByText('Classification practice')).toBeInTheDocument();
    expect(screen.getByText('Classification foundations')).toBeInTheDocument();
    expect(screen.getByText('Chat or Work')).toBeInTheDocument();
    expect(screen.getByTitle('2026-07-28: 0 events')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(31);
    expect(screen.queryByText(/user[_-]?id/i)).not.toBeInTheDocument();
  });

  it('does not synthesize zero-valued days when a breakdown is privacy-suppressed', () => {
    const daily = fillLearningActivityDays({
      daily: [],
      since: summary.since,
      windowDays: summary.windowDays,
      privacy: {
        ...summary.privacy,
        hasSuppressedBreakdowns: true,
      },
    });

    expect(daily).toEqual([]);
  });

  it('queries again when timeframe and source controls change', () => {
    setQueryState({ data: summary });
    render(<LearningInsightsView {...props} />);

    fireEvent.change(screen.getByRole('combobox', { name: 'Timeframe' }), {
      target: { value: '90' },
    });
    expect(mockUseLearningSummaryQuery).toHaveBeenLastCalledWith({ days: 90, source: undefined });

    fireEvent.change(screen.getByRole('combobox', { name: 'Source' }), {
      target: { value: 'faq' },
    });
    expect(mockUseLearningSummaryQuery).toHaveBeenLastCalledWith({ days: 90, source: 'faq' });
  });

  it('hides the whole report when any small-cohort breakdown is flagged', () => {
    setQueryState({
      data: {
        ...summary,
        privacy: {
          ...summary.privacy,
          hasSuppressedBreakdowns: true,
          suppressedOutcomeFamilies: [
            'paths',
            'modules',
            'labs',
            'knowledgeChecks',
            'progress',
            'help',
          ],
          totalEventsSuppressed: true,
        },
      },
    });

    render(<LearningInsightsView {...props} />);

    expect(screen.getByRole('status')).toHaveTextContent('Insights hidden for privacy');
    expect(screen.queryByText('Activity over time')).not.toBeInTheDocument();
    expect(screen.queryByText('Unique learners')).not.toBeInTheDocument();
    expect(screen.queryByText('76.5%')).not.toBeInTheDocument();
  });

  it('renders a labelled skeleton while loading', () => {
    setQueryState({ isLoading: true, isFetching: true });

    render(<LearningInsightsView {...props} />);

    expect(screen.getByRole('status', { name: 'Loading insights' })).toBeInTheDocument();
    expect(screen.queryByText('No learning activity')).not.toBeInTheDocument();
  });

  it('renders an inline error and retries the query', () => {
    setQueryState({ isError: true });

    render(<LearningInsightsView {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Insights unavailable');
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders the empty state when the selected aggregate window has no activity', () => {
    setQueryState({
      data: {
        ...summary,
        totals: { events: 0, uniqueUsers: 0 },
        byKnowledgeCheck: [],
        byHelp: [],
        daily: [],
        funnels: { paths: [], labs: [] },
      },
    });

    render(<LearningInsightsView {...props} />);

    expect(screen.getByText('No learning activity')).toBeInTheDocument();
    expect(screen.getByText('No aggregate events match these filters.')).toBeInTheDocument();
    expect(screen.queryByText('Activity over time')).not.toBeInTheDocument();
  });

  it('announces privacy suppression without rendering zero-valued insights', () => {
    setQueryState({
      data: {
        ...summary,
        privacy: {
          suppressed: true,
          minimumCohortSize: 5,
          hasSuppressedBreakdowns: true,
          suppressedOutcomeFamilies: [
            'paths',
            'modules',
            'labs',
            'knowledgeChecks',
            'progress',
            'help',
          ],
          totalEventsSuppressed: true,
        },
        totals: { events: 0, uniqueUsers: 0 },
        byEvent: [],
        byModule: [],
        byAudience: [],
        bySource: [],
        byKnowledgeCheck: [],
        byHelp: [],
        daily: [],
        outcomes: {
          paths: { started: 0, completed: 0 },
          modules: { completed: 0 },
          labs: { started: 0, completed: 0 },
          knowledgeChecks: { attempts: 0, correct: 0, incorrect: 0, accuracyRate: 0 },
          progress: { resumed: 0, reset: 0 },
          help: { faqResultsOpened: 0, contextualNavigations: 0 },
        },
        funnels: { paths: [], labs: [] },
      },
    });

    render(<LearningInsightsView {...props} />);

    expect(screen.getByRole('status')).toHaveTextContent('Insights hidden for privacy');
    expect(
      screen.getByText(
        'This selection contains a cohort or breakdown with fewer than five distinct learners.',
      ),
    ).toBe(screen.getByRole('status').querySelector('p'));
    expect(screen.queryByText('No learning activity')).not.toBeInTheDocument();
    expect(screen.queryByText('Activity over time')).not.toBeInTheDocument();
    expect(screen.queryByText('Unique learners')).not.toBeInTheDocument();
  });

  it('announces a background refresh without replacing the current report', () => {
    setQueryState({ data: summary, isFetching: true });

    render(<LearningInsightsView {...props} />);

    expect(screen.getByRole('status')).toHaveTextContent('Refreshing insights');
    expect(screen.getByText('Activity over time')).toBeInTheDocument();
  });
});
