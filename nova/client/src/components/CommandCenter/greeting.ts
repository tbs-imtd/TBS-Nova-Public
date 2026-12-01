export type CommandCenterGreetingKey =
  | 'com_ui_command_center_greeting_morning'
  | 'com_ui_command_center_greeting_afternoon'
  | 'com_ui_command_center_greeting_evening';

export function commandCenterGreetingKey(now = new Date()): CommandCenterGreetingKey {
  const hour = Number(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Toronto',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
  if (hour < 12) return 'com_ui_command_center_greeting_morning';
  if (hour < 17) return 'com_ui_command_center_greeting_afternoon';
  return 'com_ui_command_center_greeting_evening';
}
