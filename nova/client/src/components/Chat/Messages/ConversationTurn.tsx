import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '~/utils';

type ConversationTurnProps = Omit<HTMLAttributes<HTMLElement>, 'children' | 'id'> & {
  id: string;
  ariaLabel: string;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
  heading?: ReactNode;
  icon?: ReactNode;
};

export default function ConversationTurn({
  id,
  ariaLabel,
  children,
  className,
  contentClassName,
  heading,
  icon,
  ...props
}: ConversationTurnProps) {
  return (
    <article
      id={id}
      aria-label={ariaLabel}
      className={cn(
        'group mx-auto flex flex-1 transform-gpu gap-3 transition-all duration-300',
        className,
      )}
      {...props}
    >
      {icon && <div className="relative flex shrink-0 flex-col items-center">{icon}</div>}
      <div className={cn('relative flex flex-col', contentClassName)}>
        {heading}
        {children}
      </div>
    </article>
  );
}
