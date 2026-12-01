import React, { forwardRef } from 'react';
import { TextareaAutosize } from '@librechat/client';
import type { ComponentPropsWithoutRef, HTMLAttributes, ReactNode } from 'react';
import { cn } from '~/utils';

type ConversationComposerProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  expanded?: boolean;
  focused?: boolean;
  protectedTone?: boolean;
  temporary?: boolean;
};

export function ConversationComposer({
  children,
  className,
  expanded = false,
  focused = false,
  protectedTone = false,
  temporary = false,
  ...props
}: ConversationComposerProps) {
  return (
    <div
      data-composer-anchor
      data-tour-anchor="composer"
      className={cn(
        'relative flex w-full flex-grow flex-col overflow-hidden rounded-t-3xl border border-t-2 pb-4 text-text-primary transition-all duration-200 sm:rounded-3xl sm:pb-0',
        expanded && 'min-h-[10.5rem]',
        protectedTone ? 'border-t-[#c4161c]' : 'border-t-border-light',
        focused ? 'shadow-lg' : 'shadow-md',
        temporary ? 'border-violet-800/60 bg-violet-950/10' : 'border-border-light bg-surface-chat',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

type ConversationComposerInputProps = ComponentPropsWithoutRef<typeof TextareaAutosize> & {
  collapsed?: boolean;
  scrollable?: boolean;
};

export const ConversationComposerInput = forwardRef<
  HTMLTextAreaElement,
  ConversationComposerInputProps
>(function ConversationComposerInput(
  { className, collapsed = false, scrollable = false, ...props },
  ref,
) {
  return (
    <TextareaAutosize
      ref={ref}
      className={cn(
        'm-0 w-full resize-none bg-transparent py-[13px] placeholder-black/60 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed dark:placeholder-white/60 md:py-3.5',
        collapsed ? 'max-h-[52px]' : 'max-h-[45vh] md:max-h-[55vh]',
        scrollable ? 'pl-5' : 'px-5',
        'scrollbar-hover transition-[max-height] duration-200',
        className,
      )}
      {...props}
    />
  );
});

export function ConversationComposerFooter({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('@container flex items-center gap-2 pb-2', className)} {...props}>
      {children}
    </div>
  );
}
