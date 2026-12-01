import type { CommandCenterInBriefItem } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { WidgetInstanceProps } from './types';
import { widgetDefinitions } from './registry';
import WidgetShell from './WidgetShell';
import { localized } from './utils';

interface InBriefWidgetProps extends WidgetInstanceProps {
  items: CommandCenterInBriefItem[];
  french: boolean;
}

export default function InBriefWidget({ items, french, ...shellProps }: InBriefWidgetProps) {
  const localize = useLocalize();
  return (
    <WidgetShell id="inbrief" title={localize(widgetDefinitions.inbrief.titleKey)} {...shellProps}>
      <ul>
        {items.map((item) => (
          <li key={item.id} className="border-b border-border-light p-4 last:border-0">
            <p className="font-medium text-text-primary">{localized(item.title, french)}</p>
            <p className="mt-1 text-sm text-text-secondary">{localized(item.summary, french)}</p>
            {item.isMock && (
              <span className="mt-2 inline-block rounded bg-surface-secondary px-2 py-0.5 text-xs">
                {localize('com_ui_command_center_mock_content')}
              </span>
            )}
          </li>
        ))}
      </ul>
    </WidgetShell>
  );
}
