import * as React from 'react';
import { useEffect } from 'react';
import { Checkbox, useStoreState, useCheckboxStore } from '@ariakit/react';
import { TooltipAnchor } from './Tooltip';
import { cn } from '~/utils';

const CheckboxButton: React.ForwardRefExoticComponent<
  {
    icon?: React.ReactNode;
    label: string;
    className?: string;
    checked?: boolean;
    defaultChecked?: boolean;
    isCheckedClassName?: string;
    setValue?: (values: {
      e?: React.ChangeEvent<HTMLInputElement>;
      value: boolean | string;
    }) => void;
  } & React.RefAttributes<HTMLInputElement>
> = React.forwardRef<
  HTMLInputElement,
  {
    icon?: React.ReactNode;
    label: string;
    className?: string;
    checked?: boolean;
    disabled?: boolean;
    defaultChecked?: boolean;
    isCheckedClassName?: string;
    title?: string;
    setValue?: (values: {
      e?: React.ChangeEvent<HTMLInputElement>;
      value: boolean | string;
    }) => void;
  }
>(
  (
    {
      icon,
      label,
      title,
      setValue,
      checked,
      disabled,
      className,
      defaultChecked,
      isCheckedClassName,
    },
    ref,
  ) => {
    const checkbox = useCheckboxStore();
    const isChecked = useStoreState(checkbox, (state) => state?.value);
    const onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      e.stopPropagation();
      if (disabled || typeof isChecked !== 'boolean') {
        return;
      }
      setValue?.({ e, value: !isChecked });
    };

    // Sync with controlled checked prop
    useEffect(() => {
      if (checked !== undefined) {
        checkbox.setValue(checked);
      }
    }, [checked, checkbox]);

    // Set initial value from defaultChecked
    useEffect(() => {
      if (defaultChecked !== undefined && checked === undefined) {
        checkbox.setValue(defaultChecked);
      }
    }, [defaultChecked, checked, checkbox]);

    const tooltipDescription = title ?? label;
    const checkboxControl = (
      <Checkbox
        ref={ref}
        disabled={disabled}
        store={checkbox}
        onChange={onChange}
        className={cn(
          // Base styling from MultiSelect's selectClassName
          'group relative inline-flex items-center justify-center gap-1.5',
          'rounded-full border border-border-medium text-sm font-medium',
          '@container-[900px]:w-full @container-[900px]:p-3 size-9 p-2 transition-all',
          'bg-transparent shadow-sm hover:bg-surface-hover hover:shadow-md active:shadow-inner',

          // Checked state styling
          isChecked && isCheckedClassName && isCheckedClassName,
          disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:shadow-sm',

          // Additional custom classes
          className,
        )}
        render={<button type="button" aria-label={label} title={tooltipDescription} />}
      >
        {/* Icon if provided */}
        {icon && <span className="icon-md text-text-primary">{icon as React.JSX.Element}</span>}

        {/* Show the label on larger screens */}
        <span className="@container-[900px]:block hidden truncate">{label}</span>
      </Checkbox>
    );

    return <TooltipAnchor description={tooltipDescription} render={checkboxControl} />;
  },
);

CheckboxButton.displayName = 'CheckboxButton';

export default CheckboxButton;
