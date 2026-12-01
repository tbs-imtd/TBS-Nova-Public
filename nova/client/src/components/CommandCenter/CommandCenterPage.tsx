import { useEffect, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { RefreshCw, Settings2, Sparkles } from 'lucide-react';
import { dataService, defaultCommandCenterPreferences } from 'librechat-data-provider';
import type { CommandCenterPreferences, CommandCenterWidgetId } from 'librechat-data-provider';
import {
  useCommandCenterPreferencesMutation,
  useCommandCenterQuery,
  useCreateCommandCenterActionMutation,
  useRefreshCommandCenterDailyMutation,
  useRefreshCommandCenterCalendarMutation,
  useResetCommandCenterPreferencesMutation,
  useUpdateCommandCenterActionMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { DEFAULT_PANEL, requestActivePanel } from '~/Providers';
import { cn } from '~/utils';
import store from '~/store';
import { resolveGridLayout, WidgetGallery, WidgetGrid, WidgetRenderer } from './Widgets';
import type { WidgetCustomizationProps } from './Widgets';
import { commandCenterGreetingKey } from './greeting';

function torontoDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function connectionMessageKey(serverConfigurationRequired: boolean, connectionFailed: boolean) {
  if (serverConfigurationRequired) return 'com_ui_command_center_server_configuration_required';
  if (connectionFailed) return 'com_ui_command_center_connection_failed';
  return 'com_ui_command_center_reconnect';
}

export default function CommandCenterPage() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const french = lang.toLowerCase().startsWith('fr');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [date, setDate] = useState(torontoDate);
  const previousDate = useRef(date);
  const [calendarDate, setCalendarDate] = useState(date);
  const dashboard = useCommandCenterQuery(date);
  const calendar = useCommandCenterQuery(calendarDate);
  const savePreferences = useCommandCenterPreferencesMutation(date);
  const resetPreferences = useResetCommandCenterPreferencesMutation(date);
  const createAction = useCreateCommandCenterActionMutation(date);
  const updateAction = useUpdateCommandCenterActionMutation(date);
  const refreshDaily = useRefreshCommandCenterDailyMutation(date);
  const refreshCalendar = useRefreshCommandCenterCalendarMutation(calendarDate);
  const [editMode, setEditMode] = useState(false);
  const [layout, setLayout] = useState<CommandCenterPreferences>(defaultCommandCenterPreferences);
  const [announcement, setAnnouncement] = useState('');
  const [manualRefreshMessage, setManualRefreshMessage] = useState('');
  const [greetingKey, setGreetingKey] = useState(commandCenterGreetingKey);

  useEffect(() => {
    requestActivePanel(DEFAULT_PANEL);
  }, []);

  useEffect(() => {
    const updateClock = () => {
      setDate(torontoDate());
      setGreetingKey(commandCenterGreetingKey());
    };
    const onVisibilityChange = () => {
      if (!document.hidden) updateClock();
    };
    const timer = window.setInterval(updateClock, 60_000);
    window.addEventListener('focus', updateClock);
    document.addEventListener('visibilitychange', onVisibilityChange);
    updateClock();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateClock);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const priorDate = previousDate.current;
    if (priorDate === date) return;
    previousDate.current = date;
    // Follow today across midnight, preserving an explicitly selected calendar day.
    setCalendarDate((selected) => (selected === priorDate ? date : selected));
    setManualRefreshMessage('');
  }, [date]);

  useEffect(() => {
    if (dashboard.data?.preferences) {
      setLayout(dashboard.data.preferences);
    }
  }, [dashboard.data?.preferences]);

  const commitLayout = (next: CommandCenterPreferences) => {
    setLayout(next);
    savePreferences.mutate(next, {
      onSuccess: () => setAnnouncement(localize('com_ui_command_center_layout_saved')),
    });
  };

  const removeWidget = (widget: CommandCenterWidgetId) => {
    commitLayout({
      layout: layout.layout.filter(({ id }) => id !== widget),
      hidden: layout.hidden.includes(widget) ? layout.hidden : [...layout.hidden, widget],
      widgetSettings: layout.widgetSettings,
    });
    window.requestAnimationFrame(() => {
      document.getElementById('command-center-widget-gallery-title')?.focus();
    });
  };

  const restoreWidget = (widget: CommandCenterWidgetId) => {
    const defaultItem = defaultCommandCenterPreferences.layout.find(({ id }) => id === widget);
    if (!defaultItem) return;
    const bottom = Math.max(0, ...layout.layout.map((item) => item.y + item.h));
    commitLayout({
      layout: resolveGridLayout([...layout.layout, { ...defaultItem, y: bottom }]),
      hidden: layout.hidden.filter((item) => item !== widget),
      widgetSettings: layout.widgetSettings,
    });
    window.requestAnimationFrame(() => {
      document.getElementById(`command-center-${widget}`)?.focus();
    });
  };

  const changeCalendarSource = (calendarId: string | null) => {
    const next = {
      ...layout,
      widgetSettings: { ...layout.widgetSettings, calendar: { calendarId } },
    };
    setLayout(next);
    savePreferences.mutate(next, {
      onSuccess: () => {
        setAnnouncement(localize('com_ui_command_center_calendar_source_saved'));
        refreshCalendar.mutate(calendarDate);
      },
      onError: () => {
        setLayout(layout);
        setAnnouncement(localize('com_ui_command_center_calendar_source_save_failed'));
      },
    });
  };

  const openBrief = async () => {
    const brief = await dataService.getCommandCenterBrief(date, french ? 'fr' : 'en');
    navigate(`/c/new?agent_id=${encodeURIComponent(brief.agentId)}`, {
      state: { focusChat: true, prefillText: brief.prompt },
    });
  };

  const renderWidget = (id: CommandCenterWidgetId, controls: WidgetCustomizationProps) => {
    if (!dashboard.data) return null;
    return (
      <WidgetRenderer
        key={id}
        id={id}
        data={id === 'calendar' ? (calendar.data ?? dashboard.data) : dashboard.data}
        date={id === 'calendar' ? calendarDate : date}
        french={french}
        calendarRefreshing={refreshCalendar.isLoading}
        onCalendarRefresh={async (requestedDate) => {
          await refreshCalendar.mutateAsync(requestedDate);
          setCalendarDate(requestedDate);
        }}
        selectedCalendarId={layout.widgetSettings.calendar.calendarId}
        onCalendarSourceChange={changeCalendarSource}
        onActionCreate={(action, onSuccess) => createAction.mutate(action, { onSuccess })}
        onActionPatch={(actionId, patch, onSuccess) =>
          updateAction.mutate({ id: actionId, patch }, { onSuccess })
        }
        {...controls}
      />
    );
  };

  if (dashboard.isLoading) {
    return (
      <div role="status" aria-live="polite" className="p-8 text-text-secondary">
        {localize('com_ui_loading')}
      </div>
    );
  }
  if (!dashboard.data) {
    return (
      <div role="alert" className="p-8 text-red-700 dark:text-red-300">
        <p>{localize('com_ui_command_center_load_error')}</p>
        <button
          type="button"
          onClick={() => void dashboard.refetch()}
          className="mt-3 rounded-md border border-current px-3 py-2 font-medium"
        >
          {localize('com_ui_retry')}
        </button>
      </div>
    );
  }

  const displayDate = new Intl.DateTimeFormat(french ? 'fr-CA' : 'en-CA', {
    timeZone: 'America/Toronto',
    dateStyle: 'full',
  }).format(new Date(`${date}T12:00:00Z`));
  const dailyJob = dashboard.data.latestDailyJob;
  const dailyRefreshCompleted = dailyJob?.status === 'succeeded';
  const dailyRefreshMessage = dailyRefreshCompleted
    ? localize('com_ui_command_center_daily_refresh_already_completed')
    : manualRefreshMessage;
  const dailyJobActive =
    dailyJob != null && ['queued', 'running', 'retry'].includes(dailyJob.status);
  const connectionNeedsServerConfiguration =
    dashboard.data.connectionReason === 'server_configuration_required';
  const connectionAttemptFailed = searchParams.get('m365') === 'connection_failed';

  return (
    <main
      className="h-full overflow-y-auto bg-surface-secondary"
      aria-labelledby="command-center-title"
    >
      <div className="mx-auto max-w-screen-2xl p-4 md:p-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-text-secondary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {localize('com_ui_command_center_work_overview')}
            </p>
            <h1 id="command-center-title" className="text-3xl font-bold text-text-primary">
              {localize(greetingKey)}, {dashboard.data.firstName}
            </h1>
            <p className="mt-1 text-text-secondary">{displayDate}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEditMode((value) => !value)}
              aria-pressed={editMode}
              className="flex items-center gap-2 rounded-lg border border-border-medium bg-surface-primary px-4 py-2 font-medium"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              {localize(
                editMode ? 'com_ui_command_center_done' : 'com_ui_command_center_customize',
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                refreshDaily.mutate(undefined, {
                  onSuccess: (job) => {
                    const message = localize(
                      job.status === 'succeeded'
                        ? 'com_ui_command_center_daily_refresh_already_completed'
                        : 'com_ui_command_center_daily_refresh_queued',
                    );
                    setManualRefreshMessage(message);
                    setAnnouncement(message);
                  },
                  onError: () => {
                    const message = localize('com_ui_command_center_daily_refresh_failed');
                    setManualRefreshMessage(message);
                    setAnnouncement(message);
                  },
                })
              }
              disabled={
                dashboard.data.connectionState !== 'connected' ||
                refreshDaily.isLoading ||
                dailyRefreshCompleted
              }
              aria-describedby={
                dailyRefreshMessage ? 'command-center-daily-refresh-message' : undefined
              }
              className="flex items-center gap-2 rounded-lg border border-border-medium bg-surface-primary px-4 py-2 font-medium disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={cn('h-4 w-4', refreshDaily.isLoading && 'animate-spin')}
                aria-hidden="true"
              />
              {localize('com_ui_command_center_run_daily_refresh')}
            </button>
            <button
              type="button"
              onClick={openBrief}
              className="flex items-center gap-2 rounded-lg bg-gc-navy px-4 py-2 font-medium text-white"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {localize('com_ui_command_center_brief_me')}
            </button>
          </div>
        </div>

        {dailyRefreshMessage && (
          <p
            id="command-center-daily-refresh-message"
            role="status"
            className="mb-4 text-sm text-text-secondary"
          >
            {dailyRefreshMessage}
          </p>
        )}

        {dailyJob && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              'mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-border-medium bg-surface-primary p-4 text-sm text-text-primary',
              dailyJob.status === 'dead_letter' && 'border-red-600 text-red-700 dark:text-red-300',
            )}
          >
            <RefreshCw
              className={cn('h-4 w-4 shrink-0', dailyJobActive && 'animate-spin')}
              aria-hidden="true"
            />
            <strong>{localize('com_ui_command_center_daily_refresh_status')}</strong>
            <span>{localize(`com_ui_command_center_job_status_${dailyJob.status}`)}</span>
            <span className="text-text-secondary">
              {localize('com_ui_command_center_job_attempts')}: {dailyJob.attempts}
            </span>
            {dailyJob.failureCode && (
              <span className="font-mono text-xs text-text-secondary">
                {localize('com_ui_command_center_job_failure_code')}: {dailyJob.failureCode}
              </span>
            )}
            {dailyJobActive && (
              <span className="text-text-secondary">
                {localize('com_ui_command_center_progress_auto_update')}
              </span>
            )}
          </div>
        )}

        {dashboard.data.connectionState !== 'connected' && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-50"
          >
            <span>
              {localize(
                connectionMessageKey(connectionNeedsServerConfiguration, connectionAttemptFailed),
              )}
            </span>
            {!connectionNeedsServerConfiguration && (
              <a
                href="/oauth/openid/command-center"
                className="rounded-md border border-current px-3 py-1.5 font-medium underline-offset-4 hover:underline"
              >
                {localize('com_nav_mcp_reconnect')}
              </a>
            )}
          </div>
        )}

        {editMode && (
          <WidgetGallery
            layout={layout}
            onRestore={restoreWidget}
            onReset={() =>
              resetPreferences.mutate(undefined, {
                onSuccess: (next) => {
                  const calendarSourceChanged = layout.widgetSettings.calendar.calendarId !== null;
                  setLayout(next);
                  if (calendarSourceChanged) refreshCalendar.mutate(calendarDate);
                },
              })
            }
          />
        )}

        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
        <WidgetGrid
          layout={layout.layout}
          editMode={editMode}
          onCommit={(next) => commitLayout({ ...layout, layout: next })}
          onRemove={removeWidget}
          renderWidget={renderWidget}
        />
      </div>
    </main>
  );
}
