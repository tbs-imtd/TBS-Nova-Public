import { GripVertical, MoveDiagonal2, Trash2 } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { WidgetShellProps } from './types';
import { widgetDefinitions } from './registry';

export default function WidgetShell({
  id,
  title,
  editMode,
  headerAction,
  contentClassName,
  children,
  onRemove,
  onMoveStart,
  onResizeStart,
  onKeyboardMove,
  onKeyboardResize,
}: WidgetShellProps) {
  const localize = useLocalize();
  const Icon = widgetDefinitions[id].icon;

  return (
    <section
      id={`command-center-${id}`}
      tabIndex={-1}
      className={cn(
        'relative flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-sm',
        editMode && 'ring-1 ring-gc-navy/30',
      )}
      aria-labelledby={`command-center-${id}-title`}
    >
      <div className="flex min-h-14 items-center justify-between border-b border-border-light px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {editMode && (
            <>
              <button
                type="button"
                onPointerDown={onMoveStart}
                onKeyDown={(event) => {
                  const movement = {
                    ArrowLeft: [-1, 0],
                    ArrowRight: [1, 0],
                    ArrowUp: [0, -1],
                    ArrowDown: [0, 1],
                  }[event.key];
                  if (!movement) return;
                  event.preventDefault();
                  onKeyboardMove(movement[0], movement[1]);
                }}
                className="-ml-2 cursor-move touch-none rounded p-1 text-text-secondary hover:bg-surface-hover"
                aria-label={`${localize('com_ui_command_center_move_widget')}: ${title}`}
                aria-describedby={`command-center-${id}-move-instructions`}
              >
                <GripVertical className="h-5 w-5" aria-hidden="true" />
              </button>
              <span id={`command-center-${id}-move-instructions`} className="sr-only">
                {localize('com_ui_command_center_move_widget_instructions')}
              </span>
            </>
          )}
          <h2
            id={`command-center-${id}-title`}
            className="flex min-w-0 items-center gap-2 font-semibold text-text-primary"
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {headerAction}
          {editMode && (
            <button
              type="button"
              onClick={onRemove}
              className="rounded-md p-1.5 text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
              aria-label={`${localize('com_ui_command_center_remove_widget')}: ${title}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <div className={cn('min-h-0 flex-1', contentClassName ?? 'overflow-auto')}>{children}</div>
      {editMode && (
        <button
          type="button"
          onPointerDown={onResizeStart}
          onKeyDown={(event) => {
            const resize = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
            }[event.key];
            if (!resize) return;
            event.preventDefault();
            onKeyboardResize(resize[0], resize[1]);
          }}
          className="absolute bottom-1 right-1 z-20 cursor-nwse-resize touch-none rounded bg-surface-primary p-1 text-text-secondary shadow hover:bg-surface-hover"
          aria-label={`${localize('com_ui_command_center_resize_widget')}: ${title}`}
          aria-describedby={`command-center-${id}-resize-instructions`}
        >
          <MoveDiagonal2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {editMode && (
        <span id={`command-center-${id}-resize-instructions`} className="sr-only">
          {localize('com_ui_command_center_resize_widget_instructions')}
        </span>
      )}
    </section>
  );
}
