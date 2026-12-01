import userEvent from '@testing-library/user-event';
import { act, render, screen, waitFor } from 'test/layout-test-utils';
import AnnouncerContext from '~/Providers/AnnouncerContext';
import en from '~/locales/en/translation.json';
import fr from '~/locales/fr/translation.json';
import i18n from '~/locales/i18n';
import ModeToggle from '../ModeToggle';

const announcer = { announcePolite: jest.fn(), announceAssertive: jest.fn() };

afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

describe('Protected B caveats hanging tab', () => {
  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)('explains caveat support on keyboard focus in %s', async (language, translations) => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    await act(() => i18n.changeLanguage(language));
    render(
      <AnnouncerContext.Provider value={announcer}>
        <ModeToggle value="unclassified" onChange={onChange} showProtectedBCaveats />
      </AnnouncerContext.Provider>,
    );

    const badge = screen.getByRole('button', { name: translations.com_ui_protected_b_caveats });
    act(() => {
      screen.getByRole('button', { name: translations.com_ui_classification_protected_b }).focus();
    });
    await user.tab();

    expect(badge).toHaveFocus();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent(translations.com_ui_protected_b_caveats_title);
    expect(tooltip).toHaveTextContent(translations.com_ui_protected_b_caveats_description);
    expect(badge).toHaveAccessibleDescription(
      `${translations.com_ui_protected_b_caveats_title} ${translations.com_ui_protected_b_caveats_description}`,
    );

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
    expect(badge).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    expect(announcer.announcePolite).not.toHaveBeenCalled();
  });

  it('keeps the explanation visible while hovering over it', async () => {
    const user = userEvent.setup();
    render(<ModeToggle value="unclassified" onChange={jest.fn()} showProtectedBCaveats />);

    await user.pointer({
      target: screen.getByRole('button', { name: en.com_ui_protected_b_caveats }),
      coords: { screenX: 10, screenY: 10 },
    });
    const tooltip = await screen.findByRole('tooltip');
    await user.hover(tooltip);
    expect(tooltip).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  it('opens on click without selecting Protected B', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    render(
      <AnnouncerContext.Provider value={announcer}>
        <ModeToggle value="unclassified" onChange={onChange} showProtectedBCaveats />
      </AnnouncerContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: en.com_ui_protected_b_caveats }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      en.com_ui_protected_b_caveats_description,
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(announcer.announcePolite).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: en.com_ui_classification_protected_b }));
    expect(onChange).toHaveBeenCalledWith('protected_b');
  });

  it.each([
    ['omitted', undefined],
    ['off', false],
  ] as const)(
    'stays hidden when the admin caveat setting is %s',
    (_label, showProtectedBCaveats) => {
      render(
        <ModeToggle
          value="protected_b"
          onChange={jest.fn()}
          showProtectedBCaveats={showProtectedBCaveats}
        />,
      );

      expect(screen.queryByRole('button', { name: en.com_ui_protected_b_caveats })).toBeNull();
      expect(
        screen.getByRole('button', { name: en.com_ui_classification_protected_b }),
      ).toBeEnabled();
    },
  );

  it('does not advertise availability when Protected B is disabled', () => {
    render(
      <ModeToggle
        value="unclassified"
        onChange={jest.fn()}
        disableProtectedBOption
        showProtectedBCaveats
      />,
    );

    expect(screen.queryByRole('button', { name: en.com_ui_protected_b_caveats })).toBeNull();
    expect(
      screen.getByRole('button', { name: en.com_ui_classification_protected_b }),
    ).toBeDisabled();
  });

  it('keeps the information available in a locked Protected B conversation', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    render(<ModeToggle value="protected_b" onChange={onChange} disabled showProtectedBCaveats />);

    await user.click(screen.getByRole('button', { name: en.com_ui_protected_b_caveats }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      en.com_ui_protected_b_caveats_description,
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: en.com_ui_classification_unclassified }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: en.com_ui_classification_protected_b }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});
