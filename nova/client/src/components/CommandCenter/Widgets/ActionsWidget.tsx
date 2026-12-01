import { useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type {
  CommandCenterAction,
  CommandCenterActionCreate,
  CommandCenterActionPatch,
} from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { WidgetInstanceProps } from './types';
import { widgetDefinitions } from './registry';
import WidgetShell from './WidgetShell';
import { localized } from './utils';

interface ActionsWidgetProps extends WidgetInstanceProps {
  actions: CommandCenterAction[];
  french: boolean;
  onCreate: (action: CommandCenterActionCreate, onSuccess: () => void) => void;
  onPatch: (id: string, patch: CommandCenterActionPatch, onSuccess: () => void) => void;
}

function ActionRow({
  action,
  french,
  onPatch,
  onChanged,
}: {
  action: CommandCenterAction;
  french: boolean;
  onPatch: (id: string, patch: CommandCenterActionPatch, onSuccess: () => void) => void;
  onChanged: (message: string) => void;
}) {
  const localize = useLocalize();
  const title = localized(action.title, french);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const nextWeek = new Date();
  nextWeek.setDate(nextWeek.getDate() + 7);
  const updateAction = (patch: CommandCenterActionPatch, messageKey: string) => {
    onPatch(action.id, patch, () => {
      onChanged(localize(messageKey, { 0: title }));
      window.requestAnimationFrame(() =>
        document.getElementById('command-center-actions')?.focus(),
      );
    });
  };
  return (
    <li className="flex flex-wrap items-start gap-3 border-b border-border-light px-4 py-3 last:border-0">
      <button
        type="button"
        onClick={() =>
          updateAction({ status: 'completed' }, 'com_ui_command_center_action_completed')
        }
        className="mt-0.5 rounded border border-border-medium p-1 hover:bg-surface-hover"
        aria-label={localize('com_ui_command_center_complete_action', { 0: title })}
      >
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <div className="min-w-48 flex-1">
        <p className="font-medium text-text-primary">{title}</p>
        <p className="mt-1 text-xs text-text-secondary">
          {action.sourceLabel}
          {action.dueAt &&
            ` · ${new Intl.DateTimeFormat(french ? 'fr-CA' : 'en-CA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(action.dueAt))}`}
        </p>
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() =>
            updateAction(
              { status: 'snoozed', snoozedUntil: tomorrow.toISOString() },
              'com_ui_command_center_action_snoozed',
            )
          }
          aria-label={localize('com_ui_command_center_snooze_tomorrow_action', { 0: title })}
          className="rounded-md px-2 py-1 text-xs text-text-secondary hover:bg-surface-hover"
        >
          {localize('com_ui_command_center_tomorrow')}
        </button>
        <button
          type="button"
          onClick={() =>
            updateAction(
              { status: 'snoozed', snoozedUntil: nextWeek.toISOString() },
              'com_ui_command_center_action_snoozed',
            )
          }
          aria-label={localize('com_ui_command_center_snooze_week_action', { 0: title })}
          className="rounded-md px-2 py-1 text-xs text-text-secondary hover:bg-surface-hover"
        >
          {localize('com_ui_command_center_seven_days')}
        </button>
        <input
          type="date"
          className="w-9 rounded-md border border-border-medium bg-surface-primary px-1 text-xs focus:w-auto"
          aria-label={localize('com_ui_command_center_snooze_custom_action', { 0: title })}
          onChange={(event) => {
            if (!event.target.value) return;
            updateAction(
              {
                status: 'snoozed',
                snoozedUntil: new Date(`${event.target.value}T08:00:00`).toISOString(),
              },
              'com_ui_command_center_action_snoozed',
            );
          }}
        />
        <button
          type="button"
          onClick={() =>
            updateAction({ status: 'dismissed' }, 'com_ui_command_center_action_dismissed')
          }
          className="rounded-md p-1 text-text-secondary hover:bg-surface-hover"
          aria-label={localize('com_ui_command_center_dismiss_action', { 0: title })}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

export default function ActionsWidget({
  actions,
  french,
  onCreate,
  onPatch,
  ...shellProps
}: ActionsWidgetProps) {
  const localize = useLocalize();
  const [title, setTitle] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);
  return (
    <WidgetShell
      id="actions"
      title={`${localize(widgetDefinitions.actions.titleKey)} (${actions.length})`}
      {...shellProps}
    >
      <div>
        <ul>
          {actions.map((action) => (
            <ActionRow
              key={action.id}
              action={action}
              french={french}
              onPatch={onPatch}
              onChanged={setAnnouncement}
            />
          ))}
        </ul>
        {actions.length === 0 && (
          <p className="px-4 py-3 text-sm text-text-secondary">
            {localize('com_ui_command_center_no_actions')}
          </p>
        )}
        <form
          className="flex flex-wrap gap-2 border-t border-border-light p-3"
          onSubmit={(event) => {
            event.preventDefault();
            onCreate(
              {
                title,
                note: note || undefined,
                dueAt: dueAt ? new Date(`${dueAt}T17:00:00`).toISOString() : null,
              },
              () => {
                setAnnouncement(localize('com_ui_command_center_action_created', { 0: title }));
                setTitle('');
                setDueAt('');
                setNote('');
                titleRef.current?.focus();
              },
            );
          }}
        >
          <label className="sr-only" htmlFor="command-center-new-action">
            {localize('com_ui_command_center_new_action')}
          </label>
          <input
            id="command-center-new-action"
            ref={titleRef}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={localize('com_ui_command_center_new_action')}
            className="min-w-52 flex-1 rounded-md border border-border-medium bg-surface-primary px-3 py-2 text-sm"
            maxLength={240}
            required
          />
          <label className="sr-only" htmlFor="command-center-new-action-note">
            {localize('com_ui_command_center_optional_note')}
          </label>
          <input
            id="command-center-new-action-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={localize('com_ui_command_center_optional_note')}
            className="min-w-44 flex-1 rounded-md border border-border-medium bg-surface-primary px-3 py-2 text-sm"
            maxLength={1000}
          />
          <input
            type="date"
            value={dueAt}
            onChange={(event) => setDueAt(event.target.value)}
            aria-label={localize('com_ui_command_center_due_date')}
            className="rounded-md border border-border-medium bg-surface-primary px-2 text-sm"
          />
          <button type="submit" className="rounded-md bg-gc-navy p-2 text-white">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">{localize('com_ui_command_center_add')}</span>
          </button>
        </form>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
    </WidgetShell>
  );
}
