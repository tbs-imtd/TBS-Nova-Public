import { useState } from 'react';
import { Settings2 } from 'lucide-react';
import type {
  CommandCenterCalendarEvent,
  CommandCenterWorkingHours,
} from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { useCommandCenterCalendarSourcesQuery } from '~/data-provider';
import { cn } from '~/utils';
import type { WidgetInstanceProps } from './types';
import { widgetDefinitions } from './registry';
import WidgetShell from './WidgetShell';
import OutlookCalendarWidget from './OutlookCalendarWidget';

interface CalendarWidgetProps extends WidgetInstanceProps {
  date: string;
  events: CommandCenterCalendarEvent[];
  workingHours: CommandCenterWorkingHours | null;
  french: boolean;
  refreshing: boolean;
  onRefresh: (date: string) => Promise<void>;
  selectedCalendarId: string | null;
  onCalendarSourceChange: (calendarId: string | null) => void;
}

export default function CalendarWidget({
  date,
  events,
  workingHours,
  french,
  refreshing,
  onRefresh,
  selectedCalendarId,
  onCalendarSourceChange,
  ...shellProps
}: CalendarWidgetProps) {
  const localize = useLocalize();
  const [mode, setMode] = useState<'day' | 'week'>('day');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const calendarSources = useCommandCenterCalendarSourcesQuery(date, settingsOpen);
  const selectedSourceAvailable =
    selectedCalendarId === null ||
    calendarSources.data?.some(({ id }) => id === selectedCalendarId) === true;
  const modeControl = (
    <div className="flex items-center gap-1">
      <div className="flex rounded-xl bg-surface-secondary p-1" role="group">
        {(['day', 'week'] as const).map((calendarMode) => (
          <button
            key={calendarMode}
            type="button"
            onClick={() => setMode(calendarMode)}
            aria-pressed={mode === calendarMode}
            className={cn(
              'rounded-lg px-3 py-1.5 text-sm font-semibold',
              mode === calendarMode && 'bg-gc-navy text-white shadow',
            )}
          >
            {localize(
              calendarMode === 'day' ? 'com_ui_command_center_day' : 'com_ui_command_center_week',
            )}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setSettingsOpen((open) => !open)}
        aria-expanded={settingsOpen}
        aria-controls="command-center-calendar-settings"
        className="rounded-lg p-2 text-text-secondary hover:bg-surface-hover"
        aria-label={localize('com_ui_command_center_calendar_settings')}
      >
        <Settings2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
  return (
    <WidgetShell
      id="calendar"
      title={localize(widgetDefinitions.calendar.titleKey)}
      headerAction={modeControl}
      contentClassName="flex flex-col overflow-hidden"
      {...shellProps}
    >
      {settingsOpen && (
        <div
          id="command-center-calendar-settings"
          className="max-h-[50%] shrink-0 overflow-auto border-b border-border-light bg-surface-secondary p-4"
        >
          <label
            htmlFor="command-center-calendar-source"
            className="mb-1 block text-sm font-semibold text-text-primary"
          >
            {localize('com_ui_command_center_calendar_source')}
          </label>
          <select
            id="command-center-calendar-source"
            value={selectedCalendarId ?? ''}
            onChange={(event) => onCalendarSourceChange(event.target.value || null)}
            disabled={calendarSources.isLoading || calendarSources.isError}
            className="w-full rounded-md border border-border-medium bg-surface-primary px-3 py-2 text-text-primary"
          >
            <option value="">{localize('com_ui_command_center_calendar_default_source')}</option>
            {calendarSources.data
              ?.filter(({ isDefault }) => !isDefault)
              .map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                  {source.ownerName ? ` — ${source.ownerName}` : ''}
                </option>
              ))}
          </select>
          {calendarSources.isLoading && (
            <p role="status" className="mt-2 text-sm text-text-secondary">
              {localize('com_ui_command_center_calendar_sources_loading')}
            </p>
          )}
          {calendarSources.isError && (
            <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
              {localize('com_ui_command_center_calendar_sources_error')}
            </p>
          )}
          {!calendarSources.isLoading && !calendarSources.isError && !selectedSourceAvailable && (
            <p role="alert" className="mt-2 text-sm text-amber-800 dark:text-amber-200">
              {localize('com_ui_command_center_calendar_source_unavailable')}
            </p>
          )}
        </div>
      )}
      <OutlookCalendarWidget
        date={date}
        events={events}
        workingHours={workingHours}
        mode={mode}
        french={french}
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
    </WidgetShell>
  );
}
