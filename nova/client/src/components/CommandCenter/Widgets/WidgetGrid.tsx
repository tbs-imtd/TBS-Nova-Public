import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { COMMAND_CENTER_GRID_GAP, COMMAND_CENTER_GRID_ROW_HEIGHT } from 'librechat-data-provider';
import type { CommandCenterGridItem, CommandCenterWidgetId } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import type { WidgetCustomizationProps, WidgetInteractionMode } from './types';
import {
  clampGridItem,
  deriveResponsiveLayout,
  resolveGridLayout,
  toCanonicalLayout,
} from './gridLayout';
import { widgetDefinitions } from './registry';

interface WidgetGridProps {
  layout: CommandCenterGridItem[];
  editMode: boolean;
  onCommit: (layout: CommandCenterGridItem[]) => void;
  onRemove: (id: CommandCenterWidgetId) => void;
  renderWidget: (id: CommandCenterWidgetId, controls: WidgetCustomizationProps) => ReactNode;
}

interface GridInteraction {
  id: CommandCenterWidgetId;
  mode: WidgetInteractionMode;
  pointerId: number;
  startX: number;
  startY: number;
  startItem: CommandCenterGridItem;
  startLayout: CommandCenterGridItem[];
}

function responsiveColumns(): 1 | 6 | 12 {
  if (window.innerWidth < 640) return 1;
  if (window.innerWidth < 1024) return 6;
  return 12;
}

export default function WidgetGrid({
  layout,
  editMode,
  onCommit,
  onRemove,
  renderWidget,
}: WidgetGridProps) {
  const localize = useLocalize();
  const gridRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<CommandCenterGridItem[] | null>(null);
  const keyboardTimer = useRef<number>();
  const [columns, setColumns] = useState<1 | 6 | 12>(responsiveColumns);
  const [interaction, setInteraction] = useState<GridInteraction | null>(null);
  const [preview, setPreview] = useState<CommandCenterGridItem[] | null>(null);
  const [keyboardGridVisible, setKeyboardGridVisible] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const responsiveLayout = useMemo(
    () => preview ?? deriveResponsiveLayout(layout, columns),
    [columns, layout, preview],
  );
  const orderedResponsiveLayout = useMemo(
    () => [...responsiveLayout].sort((first, second) => first.y - second.y || first.x - second.x),
    [responsiveLayout],
  );

  useEffect(() => {
    const updateColumns = () => setColumns(responsiveColumns());
    window.addEventListener('resize', updateColumns);
    return () => window.removeEventListener('resize', updateColumns);
  }, []);

  useEffect(
    () => () => {
      if (keyboardTimer.current) window.clearTimeout(keyboardTimer.current);
    },
    [],
  );

  const announce = (item: CommandCenterGridItem) => {
    const title = localize(widgetDefinitions[item.id].titleKey);
    setAnnouncement(
      localize('com_ui_command_center_widget_grid_position', {
        0: title,
        1: String(item.x + 1),
        2: String(item.y + 1),
        3: String(item.w),
        4: String(item.h),
      }),
    );
  };

  const commitResponsiveLayout = (next: CommandCenterGridItem[], id: CommandCenterWidgetId) => {
    const canonical = toCanonicalLayout(next, layout, columns);
    onCommit(canonical);
    announce(canonical.find((item) => item.id === id) ?? next.find((item) => item.id === id)!);
  };

  const beginInteraction = (
    id: CommandCenterWidgetId,
    mode: WidgetInteractionMode,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (!editMode) return;
    const startLayout = deriveResponsiveLayout(layout, columns);
    const startItem = startLayout.find((item) => item.id === id);
    if (!startItem) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    previewRef.current = startLayout;
    setPreview(startLayout);
    setInteraction({
      id,
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startItem,
      startLayout,
    });
  };

  const updateInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || event.pointerId !== interaction.pointerId || !gridRef.current) return;
    const width = gridRef.current.getBoundingClientRect().width;
    const columnWidth = (width - COMMAND_CENTER_GRID_GAP * (columns - 1)) / columns;
    const deltaX = Math.round(
      (event.clientX - interaction.startX) / (columnWidth + COMMAND_CENTER_GRID_GAP),
    );
    const deltaY = Math.round(
      (event.clientY - interaction.startY) /
        (COMMAND_CENTER_GRID_ROW_HEIGHT + COMMAND_CENTER_GRID_GAP),
    );
    const changed = interaction.startLayout.map((item) => {
      if (item.id !== interaction.id) return { ...item };
      if (interaction.mode === 'move') {
        return clampGridItem(
          {
            ...item,
            x: columns === 1 ? 0 : interaction.startItem.x + deltaX,
            y: interaction.startItem.y + deltaY,
          },
          columns,
        );
      }
      return clampGridItem(
        {
          ...item,
          w: columns === 1 ? 1 : interaction.startItem.w + deltaX,
          h: interaction.startItem.h + deltaY,
        },
        columns,
      );
    });
    const resolved = resolveGridLayout(changed, interaction.id);
    previewRef.current = resolved;
    setPreview(resolved);
  };

  const finishInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    const finalLayout = previewRef.current ?? interaction.startLayout;
    commitResponsiveLayout(finalLayout, interaction.id);
    setInteraction(null);
    previewRef.current = null;
    setPreview(null);
  };

  const cancelInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || event.pointerId !== interaction.pointerId) return;
    setInteraction(null);
    previewRef.current = null;
    setPreview(null);
  };

  const keyboardChange = (
    id: CommandCenterWidgetId,
    mode: WidgetInteractionMode,
    horizontal: number,
    vertical: number,
  ) => {
    const current = deriveResponsiveLayout(layout, columns);
    const changed = current.map((item) => {
      if (item.id !== id) return { ...item };
      if (mode === 'move') {
        return clampGridItem(
          { ...item, x: columns === 1 ? 0 : item.x + horizontal, y: item.y + vertical },
          columns,
        );
      }
      return clampGridItem(
        {
          ...item,
          w: columns === 1 ? 1 : item.w + horizontal,
          h: item.h + vertical,
        },
        columns,
      );
    });
    const resolved = resolveGridLayout(changed, id);
    previewRef.current = resolved;
    setPreview(resolved);
    setKeyboardGridVisible(true);
    commitResponsiveLayout(resolved, id);
    if (keyboardTimer.current) window.clearTimeout(keyboardTimer.current);
    keyboardTimer.current = window.setTimeout(() => {
      setKeyboardGridVisible(false);
      previewRef.current = null;
      setPreview(null);
    }, 500);
  };

  const maximumRow = Math.max(5, ...responsiveLayout.map((item) => item.y + item.h));
  const activeItem = interaction
    ? responsiveLayout.find((item) => item.id === interaction.id)
    : undefined;
  const showGrid = interaction !== null || keyboardGridVisible;
  const gridStyle = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gridAutoRows: `${COMMAND_CENTER_GRID_ROW_HEIGHT}px`,
    gap: `${COMMAND_CENTER_GRID_GAP}px`,
  };

  return (
    <div
      ref={gridRef}
      className="relative grid items-stretch"
      style={gridStyle}
      onPointerMove={updateInteraction}
      onPointerUp={finishInteraction}
      onPointerCancel={cancelInteraction}
      data-grid-columns={columns}
    >
      {showGrid && (
        <div
          className="pointer-events-none absolute inset-0 z-30 grid animate-in fade-in motion-reduce:animate-none"
          style={gridStyle}
          aria-hidden="true"
          data-testid="command-center-grid-guide"
        >
          {Array.from({ length: maximumRow * columns }, (_, index) => (
            <span
              key={index}
              className="rounded border border-dashed border-gc-navy/50 bg-gc-navy/5 dark:border-blue-300/40"
            />
          ))}
        </div>
      )}
      {interaction && activeItem && (
        <div
          className="pointer-events-none z-40 rounded-xl border-2 border-dashed border-gc-navy bg-gc-navy/10"
          style={{
            gridColumn: `${activeItem.x + 1} / span ${activeItem.w}`,
            gridRow: `${activeItem.y + 1} / span ${activeItem.h}`,
          }}
          aria-hidden="true"
          data-testid="command-center-grid-placeholder"
        />
      )}
      {orderedResponsiveLayout.map((item) => {
        const controls: WidgetCustomizationProps = {
          editMode,
          onRemove: () => onRemove(item.id),
          onMoveStart: (event) => beginInteraction(item.id, 'move', event),
          onResizeStart: (event) => beginInteraction(item.id, 'resize', event),
          onKeyboardMove: (horizontal, vertical) =>
            keyboardChange(item.id, 'move', horizontal, vertical),
          onKeyboardResize: (horizontal, vertical) =>
            keyboardChange(item.id, 'resize', horizontal, vertical),
        };
        return (
          <div
            key={item.id}
            className={interaction?.id === item.id ? 'z-50 opacity-70' : 'z-10'}
            style={{
              gridColumn: `${item.x + 1} / span ${item.w}`,
              gridRow: `${item.y + 1} / span ${item.h}`,
            }}
          >
            {renderWidget(item.id, controls)}
          </div>
        );
      })}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
