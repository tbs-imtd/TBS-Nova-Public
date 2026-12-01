import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TSkillSummary } from 'librechat-data-provider';
import SkillsMenuContent from '../SkillsMenuContent';

const mockUseSkillsInfiniteQuery = jest.fn();
const mockIsActive = jest.fn();
const mockToggle = jest.fn();

jest.mock('~/data-provider', () => ({
  useSkillsInfiniteQuery: (...args: unknown[]) => mockUseSkillsInfiniteQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
  useLocalize: () => (key: string) => key,
  useSkillActiveState: () => ({
    isActive: mockIsActive,
    toggle: mockToggle,
    canToggle: true,
  }),
}));

const makeSkill = (overrides: Partial<TSkillSummary>): TSkillSummary => ({
  _id: 'skill-1',
  name: 'policy-review',
  displayTitle: 'Policy Review',
  description: 'Review a policy',
  author: 'user-1',
  authorName: 'User One',
  version: 1,
  source: 'inline',
  fileCount: 0,
  createdAt: '',
  updatedAt: '',
  ...overrides,
});

const activeSkill = makeSkill({ _id: 'skill-1' });
const sharedSkill = makeSkill({
  _id: 'skill-3',
  name: 'shared-policy',
  displayTitle: 'Shared Policy',
  author: 'user-2',
});
const inactiveOfficialSkill = makeSkill({
  _id: 'skill-2',
  name: 'official-guidance',
  displayTitle: 'Official Guidance',
  source: 'deployment',
  author: 'deployment',
});

function setQueryResult(overrides: Record<string, unknown> = {}) {
  mockUseSkillsInfiniteQuery.mockReturnValue({
    data: {
      pages: [
        {
          skills: [activeSkill, sharedSkill, inactiveOfficialSkill],
          has_more: false,
          after: null,
        },
      ],
    },
    isLoading: false,
    isError: false,
    fetchNextPage: jest.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    ...overrides,
  });
}

describe('SkillsMenuContent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsActive.mockImplementation((skill: TSkillSummary) => skill._id === activeSkill._id);
    setQueryResult();
  });

  it('groups owned, shared, and deployment skills separately', () => {
    render(<SkillsMenuContent />);

    expect(screen.getByText('com_ui_my_skills')).toBeInTheDocument();
    expect(screen.getByText('com_ui_shared_with_me')).toBeInTheDocument();
    expect(screen.getByText('com_ui_official_skills')).toBeInTheDocument();
    expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(3);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Policy Review' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('menuitemcheckbox', { name: 'Official Guidance' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByText('com_ui_skill_official')).toBeInTheDocument();
  });

  it('toggles per-user skill state without removing the menu content', () => {
    render(<SkillsMenuContent />);

    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Official Guidance' }));

    expect(mockToggle).toHaveBeenCalledWith(inactiveOfficialSkill);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Policy Review' })).toBeInTheDocument();
  });

  it('hides empty categories and only shows scoped skills', () => {
    render(<SkillsMenuContent agentSkillIds={[inactiveOfficialSkill._id]} />);

    expect(screen.queryByText('com_ui_my_skills')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_official_skills')).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Policy Review' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Official Guidance' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('collapses an official section without affecting my skills', () => {
    render(<SkillsMenuContent />);

    fireEvent.click(screen.getByText('com_ui_official_skills'));

    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Official Guidance' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Policy Review' })).toBeInTheDocument();
  });

  it('requests the next cursor page when the list is scrolled near the end', () => {
    const fetchNextPage = jest.fn();
    setQueryResult({ hasNextPage: true, fetchNextPage });
    render(<SkillsMenuContent />);

    const list = screen.getByLabelText('com_ui_skills');
    Object.defineProperties(list, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, value: 170 },
    });
    fireEvent.scroll(list);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('continues loading when the persisted agent scope has no skill on the current page', () => {
    const fetchNextPage = jest.fn();
    setQueryResult({
      data: {
        pages: [{ skills: [activeSkill], has_more: true, after: activeSkill._id }],
      },
      hasNextPage: true,
      fetchNextPage,
    });

    render(<SkillsMenuContent agentSkillIds={[inactiveOfficialSkill._id]} />);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    expect(screen.getByText('com_ui_loading')).toBeInTheDocument();
    expect(screen.queryByText('com_ui_skills_empty')).not.toBeInTheDocument();
  });

  it('stops automatic pagination after a page request fails', () => {
    const fetchNextPage = jest.fn();
    const queryData = {
      pages: [{ skills: [activeSkill], has_more: true, after: activeSkill._id }],
    };
    setQueryResult({ data: queryData, hasNextPage: true, fetchNextPage });
    const { rerender } = render(<SkillsMenuContent agentSkillIds={[inactiveOfficialSkill._id]} />);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);

    setQueryResult({
      data: queryData,
      hasNextPage: true,
      fetchNextPage,
      isError: true,
    });
    rerender(<SkillsMenuContent agentSkillIds={[inactiveOfficialSkill._id]} />);

    setQueryResult({ data: queryData, hasNextPage: true, fetchNextPage });
    rerender(<SkillsMenuContent agentSkillIds={[inactiveOfficialSkill._id]} />);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['loading', { data: undefined, isLoading: true }, 'com_ui_loading'],
    ['error', { data: undefined, isError: true }, 'com_ui_skills_load_error'],
    [
      'empty',
      { data: { pages: [{ skills: [], has_more: false, after: null }] } },
      'com_ui_skills_empty',
    ],
  ])('shows the %s state', (_name, overrides, expected) => {
    setQueryResult(overrides);
    render(<SkillsMenuContent />);

    expect(screen.getByText(expected)).toBeInTheDocument();
  });
});
