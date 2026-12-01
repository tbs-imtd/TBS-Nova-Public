import { Plus, RotateCcw } from 'lucide-react';
import type { CommandCenterPreferences, CommandCenterWidgetId } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { widgetDefinitions } from './registry';

interface WidgetGalleryProps {
  layout: CommandCenterPreferences;
  onRestore: (id: CommandCenterWidgetId) => void;
  onReset: () => void;
}

export default function WidgetGallery({ layout, onRestore, onReset }: WidgetGalleryProps) {
  const localize = useLocalize();
  return (
    <section
      className="mb-4 rounded-xl border border-border-light bg-surface-primary p-4 shadow-sm"
      aria-labelledby="command-center-widget-gallery-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="command-center-widget-gallery-title" tabIndex={-1} className="font-semibold">
            {localize('com_ui_command_center_widget_gallery')}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_command_center_widget_gallery_description')}
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-text-secondary hover:bg-surface-hover"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {localize('com_ui_command_center_reset')}
        </button>
      </div>
      {layout.hidden.length === 0 ? (
        <p className="mt-4 rounded-lg bg-surface-secondary p-3 text-sm text-text-secondary">
          {localize('com_ui_command_center_all_widgets_added')}
        </p>
      ) : (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {layout.hidden.map((id) => {
            const definition = widgetDefinitions[id];
            const WidgetIcon = definition.icon;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onRestore(id)}
                className="flex items-center gap-3 rounded-lg border border-border-medium p-3 text-left hover:bg-surface-hover"
              >
                <span className="rounded-md bg-surface-secondary p-2">
                  <WidgetIcon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 font-medium">
                  {localize(definition.galleryTitleKey)}
                </span>
                <span className="inline-flex items-center gap-1 text-sm text-text-secondary">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {localize('com_ui_command_center_add_widget')}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
