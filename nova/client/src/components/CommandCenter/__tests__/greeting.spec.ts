import { commandCenterGreetingKey } from '../greeting';

describe('Command Center greeting', () => {
  it.each([
    ['2026-09-02T15:59:00.000Z', 'com_ui_command_center_greeting_morning'],
    ['2026-09-02T16:00:00.000Z', 'com_ui_command_center_greeting_afternoon'],
    ['2026-09-02T20:59:00.000Z', 'com_ui_command_center_greeting_afternoon'],
    ['2026-09-02T21:00:00.000Z', 'com_ui_command_center_greeting_evening'],
  ])('uses the Toronto-local period at %s', (timestamp, expected) => {
    expect(commandCenterGreetingKey(new Date(timestamp))).toBe(expected);
  });
});
