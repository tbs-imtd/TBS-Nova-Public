import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as Menu from '@ariakit/react/menu';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import HelpResourcesMenuItems from './HelpResourcesMenuItems';

const mockOpenLibrary = jest.fn();
let mockCanReplay = true;

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    canReplay: mockCanReplay,
    openLibrary: mockOpenLibrary,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function CurrentPath() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname + location.search}</span>;
}

function TestMenu() {
  return (
    <Menu.MenuProvider>
      <Menu.MenuButton aria-label="open-help" />
      <Menu.Menu>
        <HelpResourcesMenuItems />
      </Menu.Menu>
    </Menu.MenuProvider>
  );
}

function renderMenu() {
  return render(
    <MemoryRouter initialEntries={['/c/new']}>
      <RecoilRoot>
        <TestMenu />
        <CurrentPath />
      </RecoilRoot>
    </MemoryRouter>,
  );
}

describe('HelpResourcesMenuItems', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanReplay = true;
  });

  it('exposes the three help resources and opens the tour library', async () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'open-help' }));

    const items = screen.getAllByRole('menuitem');
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.textContent)).toEqual([
      'com_ui_tour_library_title',
      'com_ui_learning_academy_title',
      'com_ui_learning_nav_support',
    ]);

    fireEvent.click(items[0]);
    await waitFor(() => expect(mockOpenLibrary).toHaveBeenCalledWith('help'));
  });

  it('navigates to Learn & Support and Support & FAQ', () => {
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'open-help' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'com_ui_learning_academy_title' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/d/learn');

    fireEvent.click(screen.getByRole('button', { name: 'open-help' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'com_ui_learning_nav_support' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/d/learn?section=support');
  });

  it('omits guided tours when replay is unavailable', () => {
    mockCanReplay = false;
    renderMenu();
    fireEvent.click(screen.getByRole('button', { name: 'open-help' }));

    expect(
      screen.queryByRole('menuitem', { name: 'com_ui_tour_library_title' }),
    ).not.toBeInTheDocument();
  });
});
