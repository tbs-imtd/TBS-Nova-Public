import { describe, expect, it, jest } from '@jest/globals';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import AgentPageBackButton from '../AgentPageBackButton';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => (key === 'com_ui_back' ? 'Back' : key),
}));

describe('AgentPageBackButton', () => {
  it('renders a localized back button and handles clicks', async () => {
    const onClick = jest.fn();
    const user = userEvent.setup();

    render(<AgentPageBackButton onClick={onClick} />);

    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
