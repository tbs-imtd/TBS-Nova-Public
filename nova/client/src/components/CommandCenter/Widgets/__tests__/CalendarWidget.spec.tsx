import { fireEvent, render, screen } from '@testing-library/react';
import CalendarWidget from '../CalendarWidget';

const mockUseSources = jest.fn();

jest.mock('~/data-provider', () => ({
  useCommandCenterCalendarSourcesQuery: (...args: unknown[]) => mockUseSources(...args),
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));
jest.mock('../OutlookCalendarWidget', () => () => <div data-testid="calendar-timeline" />);

const customization = {
  editMode: false,
  onRemove: jest.fn(),
  onMoveStart: jest.fn(),
  onResizeStart: jest.fn(),
  onKeyboardMove: jest.fn(),
  onKeyboardResize: jest.fn(),
};

describe('CalendarWidget settings', () => {
  beforeEach(() => {
    mockUseSources.mockReturnValue({
      data: [
        {
          id: 'default-id',
          name: 'Calendar',
          color: 'auto',
          isDefault: true,
          canEdit: true,
          ownerName: 'Nathalie',
        },
        {
          id: 'shared-id',
          name: 'Program calendar',
          color: 'lightBlue',
          isDefault: false,
          canEdit: false,
          ownerName: 'Program Office',
        },
      ],
      isLoading: false,
      isError: false,
    });
  });

  it('loads sources only when opened and selects an accessible shared calendar', () => {
    const onCalendarSourceChange = jest.fn();
    render(
      <CalendarWidget
        {...customization}
        date="2026-09-02"
        events={[]}
        workingHours={null}
        french={false}
        refreshing={false}
        onRefresh={jest.fn()}
        selectedCalendarId={null}
        onCalendarSourceChange={onCalendarSourceChange}
      />,
    );

    expect(mockUseSources).toHaveBeenLastCalledWith('2026-09-02', false);
    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_command_center_calendar_settings' }),
    );
    expect(mockUseSources).toHaveBeenLastCalledWith('2026-09-02', true);
    expect(screen.queryByRole('option', { name: /Nathalie/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('com_ui_command_center_calendar_source'), {
      target: { value: 'shared-id' },
    });
    expect(onCalendarSourceChange).toHaveBeenCalledWith('shared-id');
  });

  it('uses the timeline as its only scrolling region', () => {
    render(
      <CalendarWidget
        {...customization}
        date="2026-09-02"
        events={[]}
        workingHours={null}
        french={false}
        refreshing={false}
        onRefresh={jest.fn()}
        selectedCalendarId={null}
        onCalendarSourceChange={jest.fn()}
      />,
    );

    expect(screen.getByTestId('calendar-timeline').parentElement).toHaveClass('overflow-hidden');
    expect(screen.getByTestId('calendar-timeline').parentElement).not.toHaveClass('overflow-auto');
  });
});
