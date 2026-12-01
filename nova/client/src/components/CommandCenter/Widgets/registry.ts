import { CalendarDays, Clock3, Flag, ListChecks, Newspaper } from 'lucide-react';
import type { CommandCenterWidgetId } from 'librechat-data-provider';

export const widgetDefinitions = {
  yesterday: {
    icon: Clock3,
    titleKey: 'com_ui_command_center_yesterday',
    galleryTitleKey: 'com_ui_command_center_widget_yesterday',
  },
  actions: {
    icon: ListChecks,
    titleKey: 'com_ui_command_center_actions',
    galleryTitleKey: 'com_ui_command_center_widget_actions',
  },
  inbrief: {
    icon: Newspaper,
    titleKey: 'com_ui_command_center_inbrief',
    galleryTitleKey: 'com_ui_command_center_widget_inbrief',
  },
  calendar: {
    icon: CalendarDays,
    titleKey: 'com_ui_command_center_calendar',
    galleryTitleKey: 'com_ui_command_center_widget_calendar',
  },
  deadlines: {
    icon: Flag,
    titleKey: 'com_ui_command_center_deadlines',
    galleryTitleKey: 'com_ui_command_center_widget_deadlines',
  },
} as const satisfies Record<
  CommandCenterWidgetId,
  { icon: typeof Clock3; titleKey: string; galleryTitleKey: string }
>;
