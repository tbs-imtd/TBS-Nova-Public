import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '~/utils';

type SliderProps = React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
  className?: string;
  trackClassName?: string;
  rangeClassName?: string;
  thumbClassName?: string;
  /** Decorative content rendered inside the filled range (e.g., animated accents). */
  rangeContent?: React.ReactNode;
  /** Content rendered inside the track above the range (e.g., detent markers). */
  trackContent?: React.ReactNode;
  /** Decorative content rendered inside the thumb. */
  thumbContent?: React.ReactNode;
  onDoubleClick?: () => void;
  'aria-describedby'?: string;
} & (
    | { 'aria-label': string; 'aria-labelledby'?: never }
    | { 'aria-labelledby': string; 'aria-label'?: never }
    | { 'aria-label': string; 'aria-labelledby': string }
  );

const Slider: React.ForwardRefExoticComponent<SliderProps & React.RefAttributes<HTMLSpanElement>> =
  React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, SliderProps>(
    (
      {
        className,
        trackClassName,
        rangeClassName,
        thumbClassName,
        rangeContent,
        trackContent,
        thumbContent,
        onDoubleClick,
        'aria-labelledby': ariaLabelledBy,
        'aria-label': ariaLabel,
        'aria-describedby': ariaDescribedBy,
        ...props
      },
      ref,
    ) => (
      <SliderPrimitive.Root
        ref={ref}
        {...props}
        {...{
          className: cn(
            'relative flex w-full cursor-pointer touch-none select-none items-center',
            className,
          ),
          onDoubleClick,
        }}
      >
        <SliderPrimitive.Track
          {...{
            className: cn(
              'relative h-2 w-full grow overflow-hidden rounded-full bg-secondary',
              trackClassName,
            ),
          }}
        >
          <SliderPrimitive.Range
            {...{ className: cn('absolute h-full bg-primary', rangeClassName) }}
          >
            {rangeContent}
          </SliderPrimitive.Range>
          {trackContent}
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          {...{
            className: cn(
              'flex h-5 w-5 items-center justify-center rounded-full border-2 border-primary bg-background ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
              thumbClassName,
            ),
            'aria-labelledby': ariaLabelledBy,
            'aria-label': ariaLabel,
            'aria-describedby': ariaDescribedBy,
          }}
        >
          {thumbContent}
        </SliderPrimitive.Thumb>
      </SliderPrimitive.Root>
    ),
  );
Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };
