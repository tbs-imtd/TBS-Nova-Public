import * as React from 'react';
import { X } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type TagProps = React.ComponentPropsWithoutRef<'div'> & {
  label: string;
  labelClassName?: string;
  CancelButton?: React.ReactNode;
  LabelNode?: React.ReactNode;
  onRemove?: (e: React.MouseEvent<HTMLButtonElement>) => void;
};

const TagPrimitiveRoot = React.forwardRef<HTMLDivElement, TagProps>(
  (
    { CancelButton, LabelNode, label, onRemove, className = '', labelClassName = '', ...props },
    ref,
  ) => {
    const localize = useLocalize();

    return (
      <div
        ref={ref}
        {...props}
        className={cn(
          'flex max-h-8 items-center overflow-y-hidden rounded-3xl border-2 border-gc-navy bg-gc-navy/10 text-xs text-gc-navy dark:text-white',
          className,
        )}
      >
        <div className={cn('ml-1 whitespace-pre-wrap px-2 py-1', labelClassName)}>
          {LabelNode ? <>{LabelNode} </> : null}
          {label}
        </div>
        {CancelButton
          ? CancelButton
          : onRemove && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(e);
                }}
                className="rounded-full bg-gc-navy/40"
                aria-label={localize('com_ui_remove_var', { 0: label })}
              >
                <X className="m-[1.5px] p-1" aria-hidden="true" />
              </button>
            )}
      </div>
    );
  },
);

TagPrimitiveRoot.displayName = 'Tag';

export const Tag: React.MemoExoticComponent<
  React.ForwardRefExoticComponent<
    Omit<React.DetailedHTMLProps<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement>, 'ref'> & {
      label: string;
      labelClassName?: string;
      CancelButton?: React.ReactNode;
      LabelNode?: React.ReactNode;
      onRemove?: (e: React.MouseEvent<HTMLButtonElement>) => void;
    } & React.RefAttributes<HTMLDivElement>
  >
> = React.memo(TagPrimitiveRoot);
