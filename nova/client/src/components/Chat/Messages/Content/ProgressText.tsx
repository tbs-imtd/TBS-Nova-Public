import * as Popover from '@radix-ui/react-popover';
import { ChevronDown, ChevronUp } from 'lucide-react';
import CancelledIcon from './CancelledIcon';
import FinishedIcon from './FinishedIcon';
import RunningIcon from './RunningIcon';
import { cn } from '~/utils';

type ProgressTextDensity = 'default' | 'compact';

// Density maps keep compact mode opt-in while preserving existing defaults.
const densityWrapperClassMap: Record<ProgressTextDensity, string> = {
  default: '-mt-[0.75px] h-5 leading-5',
  compact: 'h-4 leading-4',
};

const densityButtonClassMap: Record<ProgressTextDensity, string> = {
  default: 'inline-flex w-full items-center gap-2',
  compact: 'inline-flex w-full items-center gap-1.5',
};

const densityChevronClassMap: Record<ProgressTextDensity, string> = {
  default: 'size-4 shrink-0 translate-y-[1px]',
  compact: 'size-3.5 shrink-0',
};

const Wrapper = ({
  popover,
  children,
  density = 'default',
  wrapperClassName,
  contentClassName,
}: {
  popover: boolean;
  children: React.ReactNode;
  density?: ProgressTextDensity;
  wrapperClassName?: string;
  contentClassName?: string;
}) => {
  const wrapperClass = cn(
    'progress-text-wrapper text-token-text-secondary relative w-full',
    densityWrapperClassMap[density],
    wrapperClassName,
  );

  const contentClass = cn(
    'progress-text-content absolute left-0 top-0 overflow-visible whitespace-nowrap',
    contentClassName,
  );

  if (popover) {
    return (
      <div className={wrapperClass}>
        <Popover.Trigger asChild>
          <div
            className={contentClass}
            style={{ opacity: 1, transform: 'none' }}
            data-projection-id="78"
          >
            {children}
          </div>
        </Popover.Trigger>
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <div
        className={contentClass}
        style={{ opacity: 1, transform: 'none' }}
        data-projection-id="78"
      >
        {children}
      </div>
    </div>
  );
};

export default function ProgressText({
  progress,
  onClick,
  inProgressText,
  finishedText,
  authText,
  subtitle,
  errorSuffix,
  hasInput = true,
  popover = false,
  isExpanded = false,
  error = false,
  density = 'default',
  wrapperClassName,
  contentClassName,
  buttonClassName,
  icon: customIcon,
  iconClassName,
  textClassName,
  chevronClassName,
  showStatusIcon = true,
}: {
  progress: number;
  onClick?: () => void;
  inProgressText: string;
  finishedText: string;
  authText?: string;
  subtitle?: string;
  errorSuffix?: string;
  hasInput?: boolean;
  popover?: boolean;
  isExpanded?: boolean;
  error?: boolean;
  density?: ProgressTextDensity;
  wrapperClassName?: string;
  contentClassName?: string;
  buttonClassName?: string;
  icon?: React.ReactNode;
  iconClassName?: string;
  textClassName?: string;
  chevronClassName?: string;
  showStatusIcon?: boolean;
}) {
  const getText = () => {
    if (error) {
      return finishedText;
    }
    if (progress < 1) {
      return authText ?? inProgressText;
    }
    return finishedText;
  };

  const getIcon = () => {
    if (error && !errorSuffix) {
      return <CancelledIcon />;
    }
    if (progress < 1) {
      return <RunningIcon />;
    }
    return <FinishedIcon />;
  };

  const text = getText();
  const icon = customIcon ?? getIcon();
  const showShimmer = progress < 1 && !error;
  const defaultChevronClass = densityChevronClassMap[density];

  return (
    <Wrapper
      popover={popover}
      density={density}
      wrapperClassName={wrapperClassName}
      contentClassName={contentClassName}
    >
      <button
        type="button"
        className={cn(
          densityButtonClassMap[density],
          hasInput ? '' : 'pointer-events-none',
          buttonClassName,
        )}
        disabled={!hasInput}
        onClick={hasInput ? onClick : undefined}
        aria-expanded={hasInput ? isExpanded : undefined}
      >
        {showStatusIcon && (
          <span className={cn('flex shrink-0 items-center justify-center', iconClassName)}>
            {icon}
          </span>
        )}
        <span className={cn(showShimmer ? 'shimmer' : '', textClassName)}>{text}</span>
        {subtitle && <span className="shrink-0 font-normal text-text-secondary">{subtitle}</span>}
        {errorSuffix && (
          <span className="shrink-0 font-normal text-red-600 dark:text-red-400">
            - {errorSuffix}
          </span>
        )}
        {hasInput &&
          (isExpanded ? (
            <ChevronUp className={cn(defaultChevronClass, chevronClassName)} aria-hidden="true" />
          ) : (
            <ChevronDown className={cn(defaultChevronClass, chevronClassName)} aria-hidden="true" />
          ))}
      </button>
    </Wrapper>
  );
}
