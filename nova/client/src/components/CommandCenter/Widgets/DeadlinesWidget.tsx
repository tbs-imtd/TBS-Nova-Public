import type { CommandCenterDeadline } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { WidgetInstanceProps } from './types';
import { widgetDefinitions } from './registry';
import WidgetShell from './WidgetShell';
import { localized } from './utils';

interface DeadlinesWidgetProps extends WidgetInstanceProps {
  deadlines: CommandCenterDeadline[];
  french: boolean;
}

export default function DeadlinesWidget({
  deadlines,
  french,
  ...shellProps
}: DeadlinesWidgetProps) {
  const localize = useLocalize();
  return (
    <WidgetShell
      id="deadlines"
      title={localize(widgetDefinitions.deadlines.titleKey)}
      {...shellProps}
    >
      <ul>
        {deadlines.map((deadline) => (
          <li
            key={deadline.id}
            className="flex gap-3 border-b border-border-light px-4 py-3 text-sm last:border-0"
          >
            <time
              className="w-24 shrink-0 font-medium text-red-700 dark:text-red-300"
              dateTime={deadline.dueAt}
            >
              {new Intl.DateTimeFormat(french ? 'fr-CA' : 'en-CA', {
                month: 'short',
                day: 'numeric',
              }).format(new Date(deadline.dueAt))}
            </time>
            <span>{localized(deadline.title, french)}</span>
          </li>
        ))}
      </ul>
      {deadlines.length === 0 && (
        <p className="px-4 py-3 text-sm text-text-secondary">
          {localize('com_ui_command_center_no_deadlines')}
        </p>
      )}
    </WidgetShell>
  );
}
