import React from 'react';
import { cn } from '~/utils';

export interface MentionItemProps {
  name: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  index: number;
  type?: 'prompt' | 'mention' | 'add-convo' | 'skill';
  icon?: React.ReactNode;
  isActive?: boolean;
  description?: string;
  style?: React.CSSProperties;
}

export default function MentionItem({
  name,
  onClick,
  index,
  icon,
  isActive,
  description,
  style,
  type = 'mention',
}: MentionItemProps) {
  return (
    <button
      type="button"
      style={style}
      tabIndex={index}
      onClick={onClick}
      id={`${type}-item-${index}`}
      className="w-full touch-manipulation"
      aria-label={description ? `${name} - ${description}` : name}
    >
      <div
        className={cn(
          'group flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-text-primary hover:bg-surface-hover active:bg-surface-active',
          isActive === true ? 'bg-surface-active' : 'bg-transparent',
        )}
      >
        <div className="flex size-5 flex-shrink-0 items-center justify-center" aria-hidden="true">
          {icon}
        </div>
        <div className="flex min-w-0 flex-grow items-baseline gap-3">
          <span className="shrink-0 font-medium">{name}</span>
          {description != null && description ? (
            <span className="truncate font-normal text-text-secondary">{description}</span>
          ) : null}
        </div>
      </div>
    </button>
  );
}
