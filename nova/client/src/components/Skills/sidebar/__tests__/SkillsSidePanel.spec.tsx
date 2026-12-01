import React from 'react';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mockUseSkillsInfiniteQuery = jest.fn();
let mockOfferTour = jest.fn(() => true);

jest.mock('~/data-provider', () => ({
  useSkillsInfiniteQuery: (options: { search?: string; limit: number }) =>
    mockUseSkillsInfiniteQuery(options),
}));

jest.mock('~/hooks', () => ({
  useAgentCapabilities: () => ({ skillsEnabled: true }),
  useDebounce: (value: string) => value,
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: [] } }),
  useHasAccess: () => true,
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({ offerTour: mockOfferTour }),
}));

jest.mock('~/components/Skills/buttons', () => ({
  CreateSkillMenu: () => <button type="button" data-testid="create-skill-menu" />,
}));

jest.mock('../../lists/SkillList', () => ({
  __esModule: true,
  default: () => <div data-testid="skills-list" />,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | undefined>) => classes.filter(Boolean).join(' '),
}));

import SkillsSidePanel from '../SkillsSidePanel';
import { markSkillsLibraryEntryIntent } from '~/components/Tour/registry/skillsLibrary';

function renderPanel(path = '/skills') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/skills" element={<SkillsSidePanel />} />
        <Route path="/skills/:skillId" element={<SkillsSidePanel />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SkillsSidePanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOfferTour = jest.fn(() => true);
    mockUseSkillsInfiniteQuery.mockReturnValue({
      data: { pages: [{ skills: [] }] },
      isLoading: false,
      isError: false,
      isSuccess: true,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: jest.fn(),
    });
  });

  it('offers the contextual tour only after a deliberate Skills entry is ready', () => {
    const firstRender = renderPanel();

    expect(mockOfferTour).not.toHaveBeenCalled();

    firstRender.unmount();
    act(() => markSkillsLibraryEntryIntent());
    renderPanel();

    expect(mockOfferTour).toHaveBeenCalledTimes(1);
    expect(mockOfferTour).toHaveBeenCalledWith('skills-library');
  });

  it('offers after the user reopens an already-mounted Skills panel', () => {
    renderPanel();

    act(() => markSkillsLibraryEntryIntent());

    expect(mockOfferTour).toHaveBeenCalledTimes(1);
    expect(mockOfferTour).toHaveBeenCalledWith('skills-library');
  });

  it('retries a deliberate entry after the tour coordinator becomes ready', () => {
    mockOfferTour = jest.fn(() => false);
    renderPanel();

    act(() => markSkillsLibraryEntryIntent());
    expect(mockOfferTour).toHaveBeenCalledTimes(1);

    mockOfferTour = jest.fn(() => true);
    fireEvent.change(screen.getByRole('textbox', { name: 'com_ui_filter_skills_name' }), {
      target: { value: 'ready' },
    });

    expect(mockOfferTour).toHaveBeenCalledWith('skills-library');
  });

  it('waits for a real catalog Skill to match the selected detail route', () => {
    mockUseSkillsInfiniteQuery.mockReturnValue({
      data: { pages: [{ skills: [{ _id: 'skill-1' }] }] },
      isLoading: false,
      isError: false,
      isSuccess: true,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: jest.fn(),
    });

    act(() => markSkillsLibraryEntryIntent());
    const missingSkill = renderPanel('/skills/missing');
    expect(mockOfferTour).not.toHaveBeenCalled();

    missingSkill.unmount();
    act(() => markSkillsLibraryEntryIntent());
    renderPanel('/skills/skill-1');

    expect(mockOfferTour).toHaveBeenCalledWith('skills-library');
  });

  it('renders the full-width filter toolbar below the shared pane title', () => {
    const { container } = renderPanel();

    const search = screen.getByRole('search');
    const input = screen.getByRole('textbox', { name: 'com_ui_filter_skills_name' });

    expect(search).toHaveClass('flex', 'items-center', 'gap-2');
    expect(input.parentElement).toHaveClass('flex-1');
    expect(screen.getByTestId('create-skill-menu')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'com_ui_skills' })).not.toBeInTheDocument();
    expect(container.querySelector('[data-tour-anchor="skills-catalog"]')).toBeInTheDocument();
  });

  it('filters skills as the visible search text changes', () => {
    renderPanel();

    fireEvent.change(screen.getByRole('textbox', { name: 'com_ui_filter_skills_name' }), {
      target: { value: 'finance' },
    });

    expect(mockUseSkillsInfiniteQuery).toHaveBeenLastCalledWith({
      search: 'finance',
      limit: 50,
    });
  });

  it('loads the next page when the skill list is scrolled near the bottom', () => {
    const fetchNextPage = jest.fn();
    mockUseSkillsInfiniteQuery.mockReturnValue({
      data: { pages: [{ skills: [] }] },
      isLoading: false,
      isError: false,
      isSuccess: true,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage,
    });
    renderPanel();

    const list = screen.getByLabelText('com_ui_skills');
    Object.defineProperties(list, {
      clientHeight: { configurable: true, value: 100 },
      scrollHeight: { configurable: true, value: 300 },
      scrollTop: { configurable: true, value: 170 },
    });
    fireEvent.scroll(list);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});
