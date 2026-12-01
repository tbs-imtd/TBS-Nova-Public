import {
  COMMAND_CENTER_GRID_COLUMNS,
  COMMAND_CENTER_GRID_MAX_HEIGHT,
  COMMAND_CENTER_GRID_MIN_HEIGHT,
  COMMAND_CENTER_GRID_MIN_WIDTH,
} from 'librechat-data-provider';
import type { CommandCenterGridItem, CommandCenterWidgetId } from 'librechat-data-provider';

export function gridItemsOverlap(first: CommandCenterGridItem, second: CommandCenterGridItem) {
  return (
    first.x < second.x + second.w &&
    first.x + first.w > second.x &&
    first.y < second.y + second.h &&
    first.y + first.h > second.y
  );
}

function compactLayout(
  layout: CommandCenterGridItem[],
  lockedId?: CommandCenterWidgetId,
): CommandCenterGridItem[] {
  const compacted = layout.map((item) => ({ ...item }));
  const ordered = [...compacted].sort((first, second) => first.y - second.y || first.x - second.x);
  for (const item of ordered) {
    if (item.id === lockedId) continue;
    while (item.y > 0) {
      const candidate = { ...item, y: item.y - 1 };
      if (compacted.some((other) => other.id !== item.id && gridItemsOverlap(candidate, other))) {
        break;
      }
      item.y -= 1;
    }
  }
  return compacted;
}

export function resolveGridLayout(
  layout: CommandCenterGridItem[],
  activeId?: CommandCenterWidgetId,
): CommandCenterGridItem[] {
  const resolved = layout.map((item) => ({ ...item }));
  const queue = activeId
    ? resolved.filter(({ id }) => id === activeId)
    : [...resolved].sort((first, second) => first.y - second.y || first.x - second.x);
  let index = 0;
  while (index < queue.length) {
    const current = queue[index];
    index += 1;
    for (const other of resolved) {
      if (other.id === current.id || !gridItemsOverlap(current, other)) continue;
      other.y = current.y + current.h;
      if (!queue.includes(other)) queue.push(other);
    }
  }
  return compactLayout(resolved, activeId);
}

export function clampGridItem(
  item: CommandCenterGridItem,
  columns = COMMAND_CENTER_GRID_COLUMNS,
): CommandCenterGridItem {
  const minimumWidth =
    columns === 1
      ? 1
      : Math.min(
          columns,
          columns === COMMAND_CENTER_GRID_COLUMNS
            ? COMMAND_CENTER_GRID_MIN_WIDTH
            : Math.ceil(COMMAND_CENTER_GRID_MIN_WIDTH / 2),
        );
  const w = Math.min(columns, Math.max(minimumWidth, item.w));
  return {
    ...item,
    x: Math.min(columns - w, Math.max(0, item.x)),
    y: Math.max(0, item.y),
    w,
    h: Math.min(COMMAND_CENTER_GRID_MAX_HEIGHT, Math.max(COMMAND_CENTER_GRID_MIN_HEIGHT, item.h)),
  };
}

export function deriveResponsiveLayout(
  canonical: CommandCenterGridItem[],
  columns: 1 | 6 | 12,
): CommandCenterGridItem[] {
  if (columns === 12) return canonical.map((item) => ({ ...item }));
  if (columns === 1) {
    let y = 0;
    return [...canonical]
      .sort((first, second) => first.y - second.y || first.x - second.x)
      .map((item) => {
        const responsive = { ...item, x: 0, y, w: 1 };
        y += item.h;
        return responsive;
      });
  }
  const scaled = canonical.map((item) => {
    const x = Math.round(item.x / 2);
    const end = Math.round((item.x + item.w) / 2);
    return clampGridItem({ ...item, x, w: end - x }, columns);
  });
  return resolveGridLayout(scaled);
}

export function toCanonicalLayout(
  responsive: CommandCenterGridItem[],
  canonical: CommandCenterGridItem[],
  columns: 1 | 6 | 12,
): CommandCenterGridItem[] {
  if (columns === 12) return responsive.map((item) => ({ ...item }));
  const canonicalById = new Map(canonical.map((item) => [item.id, item]));
  const responsiveById = new Map(
    deriveResponsiveLayout(canonical, columns).map((item) => [item.id, item]),
  );
  const converted = responsive.map((item) => {
    const saved = canonicalById.get(item.id) ?? item;
    if (columns === 1) return { ...saved, y: item.y, h: item.h };
    const previous = responsiveById.get(item.id);
    if (previous?.x === item.x && previous.w === item.w) {
      return { ...saved, y: item.y, h: item.h };
    }
    const w = Math.min(
      COMMAND_CENTER_GRID_COLUMNS,
      Math.max(COMMAND_CENTER_GRID_MIN_WIDTH, item.w * 2),
    );
    return clampGridItem({ ...item, x: item.x * 2, w }, COMMAND_CENTER_GRID_COLUMNS);
  });
  return resolveGridLayout(converted);
}
