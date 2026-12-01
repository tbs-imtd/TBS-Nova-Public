import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { CommandCenterWidgetId } from 'librechat-data-provider';

export type WidgetInteractionMode = 'move' | 'resize';

export interface WidgetCustomizationProps {
  editMode: boolean;
  onRemove: () => void;
  onMoveStart: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyboardMove: (horizontal: number, vertical: number) => void;
  onKeyboardResize: (horizontal: number, vertical: number) => void;
}

export interface WidgetShellProps extends WidgetCustomizationProps {
  id: CommandCenterWidgetId;
  title: string;
  headerAction?: ReactNode;
  contentClassName?: string;
  children: ReactNode;
}

export type WidgetInstanceProps = WidgetCustomizationProps;
