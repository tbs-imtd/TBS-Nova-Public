import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DropdownPopup from './DropdownPopup';

describe('DropdownPopup composer submenus', () => {
  it('expands inline and stays open while its content is used', () => {
    const setIsOpen = jest.fn();

    render(
      <DropdownPopup
        menuId="composer-menu"
        isOpen={true}
        setIsOpen={setIsOpen}
        itemVariant="composer"
        trigger={<button type="button">Open menu</button>}
        items={[
          {
            id: 'skills',
            label: 'Skills',
            submenuContent: (
              <label>
                <input type="checkbox" />
                Skill A
              </label>
            ),
          },
        ]}
      />,
    );

    const skillsItem = screen.getByRole('menuitem', { name: 'Skills' });
    expect(skillsItem).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Skill A')).not.toBeInTheDocument();

    fireEvent.click(skillsItem);

    expect(skillsItem).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Skill A')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Skill A' }));

    expect(screen.getByText('Skill A')).toBeInTheDocument();
    expect(setIsOpen).not.toHaveBeenCalled();
  });
});
