import { useId } from 'react';
import { MessageCircle, WandSparkles } from 'lucide-react';
import { useLiveAnnouncer } from '~/Providers/AnnouncerContext';
import PreviewBadge from '~/components/ui/PreviewBadge';
import { InteractionMode } from '~/common/interaction';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

interface InteractionModeToggleProps {
  value: InteractionMode;
  onChange: (value: InteractionMode) => void;
  disabled?: boolean;
  disabledReason?: string;
  isProtectedB?: boolean;
  className?: string;
}

const baseSegment =
  'flex h-7 min-w-[5.25rem] items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-semibold outline-none transition-all duration-200 focus-visible:ring-2 focus-visible:ring-inset';
const activeUnclassified =
  'bg-[linear-gradient(135deg,var(--gc-navy-light)_0%,var(--gc-navy)_100%)] text-white shadow-sm';
const activeProtectedB = 'bg-[#8f0f14] text-white shadow-sm';

export default function InteractionModeToggle({
  value,
  onChange,
  disabled = false,
  disabledReason,
  isProtectedB = false,
  className,
}: InteractionModeToggleProps) {
  const localize = useLocalize();
  const { announcePolite } = useLiveAnnouncer();
  const chatLabel = localize('com_ui_chat');
  const workLabel = localize('com_ui_work');
  const workPreviewLabel = localize('com_ui_preview');
  const workPreviewDescription = localize('com_ui_work_preview_description');
  const workPreviewDescriptionId = useId();
  const disabledDescriptionId = useId();

  const renderButton = (mode: InteractionMode, label: string) => {
    const isActive = value === mode;
    const activeClassName = isProtectedB ? activeProtectedB : activeUnclassified;
    const Icon = mode === InteractionMode.chat ? MessageCircle : WandSparkles;

    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-pressed={isActive}
        aria-describedby={mode === InteractionMode.work ? workPreviewDescriptionId : undefined}
        onClick={() => {
          if (disabled || isActive) {
            return;
          }
          onChange(mode);
          announcePolite({ message: label });
        }}
        className={cn(
          baseSegment,
          mode === InteractionMode.work && 'relative',
          isProtectedB
            ? 'focus-visible:ring-[#8f0f14] dark:focus-visible:ring-red-400'
            : 'focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
          isActive
            ? activeClassName
            : 'bg-surface-primary text-text-primary shadow-sm hover:bg-surface-hover',
          disabled && 'cursor-not-allowed opacity-70',
        )}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
        {mode === InteractionMode.work && (
          <>
            <span>{label}</span>
            <PreviewBadge
              label={workPreviewLabel}
              className="absolute bottom-[-2px] right-[-12px] z-10 translate-y-1/2"
            />
          </>
        )}
        {mode === InteractionMode.chat && label}
      </button>
    );
  };

  return (
    <div
      className={cn(
        'flex h-9 items-center gap-0.5 rounded-lg border border-border-light bg-surface-secondary p-1',
        className,
      )}
      role="group"
      aria-label={localize('com_ui_interaction_mode')}
      aria-describedby={disabled && disabledReason ? disabledDescriptionId : undefined}
      title={disabled ? disabledReason : undefined}
    >
      {renderButton(InteractionMode.chat, chatLabel)}
      {renderButton(InteractionMode.work, workLabel)}
      <span id={workPreviewDescriptionId} className="sr-only">
        {workPreviewDescription}
      </span>
      {disabled && disabledReason && (
        <span id={disabledDescriptionId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </div>
  );
}
