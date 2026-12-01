import type {
  CommandCenterActionCreate,
  CommandCenterActionPatch,
  CommandCenterResponse,
  CommandCenterWidgetId,
} from 'librechat-data-provider';
import type { WidgetCustomizationProps } from './types';
import ActionsWidget from './ActionsWidget';
import CalendarWidget from './CalendarWidget';
import DeadlinesWidget from './DeadlinesWidget';
import InBriefWidget from './InBriefWidget';
import YesterdayWidget from './YesterdayWidget';

interface WidgetRendererProps extends WidgetCustomizationProps {
  id: CommandCenterWidgetId;
  data: CommandCenterResponse;
  date: string;
  french: boolean;
  calendarRefreshing: boolean;
  onCalendarRefresh: (date: string) => Promise<void>;
  selectedCalendarId: string | null;
  onCalendarSourceChange: (calendarId: string | null) => void;
  onActionCreate: (action: CommandCenterActionCreate, onSuccess: () => void) => void;
  onActionPatch: (id: string, patch: CommandCenterActionPatch, onSuccess: () => void) => void;
}

export default function WidgetRenderer({
  id,
  data,
  date,
  french,
  calendarRefreshing,
  onCalendarRefresh,
  selectedCalendarId,
  onCalendarSourceChange,
  onActionCreate,
  onActionPatch,
  ...shellProps
}: WidgetRendererProps) {
  switch (id) {
    case 'yesterday':
      return (
        <YesterdayWidget
          summary={data.yesterday}
          metrics={data.yesterdayMetrics}
          french={french}
          {...shellProps}
        />
      );
    case 'actions':
      return (
        <ActionsWidget
          actions={data.actions}
          french={french}
          onCreate={onActionCreate}
          onPatch={onActionPatch}
          {...shellProps}
        />
      );
    case 'inbrief':
      return <InBriefWidget items={data.inBrief} french={french} {...shellProps} />;
    case 'calendar':
      return (
        <CalendarWidget
          date={date}
          events={data.calendar}
          workingHours={data.calendarWorkingHours}
          french={french}
          refreshing={calendarRefreshing}
          onRefresh={onCalendarRefresh}
          selectedCalendarId={selectedCalendarId}
          onCalendarSourceChange={onCalendarSourceChange}
          {...shellProps}
        />
      );
    case 'deadlines':
      return <DeadlinesWidget deadlines={data.deadlines} french={french} {...shellProps} />;
  }
}
