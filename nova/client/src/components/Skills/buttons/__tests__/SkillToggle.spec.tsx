import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SkillToggle from '../SkillToggle';

describe('SkillToggle', () => {
  it('is visibly unavailable and does not invoke changes before skill states load', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();

    render(
      <SkillToggle enabled={false} disabled={true} onChange={onChange} ariaLabel="Toggle skill" />,
    );

    const toggle = screen.getByRole('switch', { name: 'Toggle skill' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveClass('disabled:opacity-50');
    expect(toggle).toHaveAttribute('data-tour-anchor', 'skills-activation');

    await user.click(toggle);

    expect(onChange).not.toHaveBeenCalled();
  });
});
