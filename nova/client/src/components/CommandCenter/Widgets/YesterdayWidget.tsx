import type { LocalizedText } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { WidgetInstanceProps } from './types';
import { widgetDefinitions } from './registry';
import WidgetShell from './WidgetShell';
import { localized } from './utils';

interface YesterdayWidgetProps extends WidgetInstanceProps {
  summary: LocalizedText | null;
  metrics: LocalizedText[];
  french: boolean;
}

export default function YesterdayWidget({
  summary,
  metrics,
  french,
  ...shellProps
}: YesterdayWidgetProps) {
  const localize = useLocalize();
  return (
    <WidgetShell
      id="yesterday"
      title={localize(widgetDefinitions.yesterday.titleKey)}
      {...shellProps}
    >
      <div className="p-4 text-sm text-text-primary">
        <p>{localized(summary, french) || localize('com_ui_command_center_no_summary')}</p>
        {metrics.length > 0 && (
          <p className="mt-3 text-xs text-text-secondary">
            {metrics.map((metric) => localized(metric, french)).join(' · ')}
          </p>
        )}
      </div>
    </WidgetShell>
  );
}
