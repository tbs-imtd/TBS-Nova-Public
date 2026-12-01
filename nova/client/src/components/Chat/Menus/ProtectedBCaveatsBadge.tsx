import { useId } from 'react';
import * as Ariakit from '@ariakit/react';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export default function ProtectedBCaveatsBadge({ isActive }: { isActive: boolean }) {
  const localize = useLocalize();
  const descriptionId = useId();
  const tooltip = Ariakit.useTooltipStore({
    placement: 'bottom',
    type: 'description',
    showTimeout: 150,
    hideTimeout: 150,
  });

  return (
    <Ariakit.TooltipProvider store={tooltip}>
      <Ariakit.TooltipAnchor
        render={
          <button
            type="button"
            aria-describedby={descriptionId}
            onClick={() => tooltip.show()}
            className={cn(
              'absolute left-1/2 top-full z-10 inline-flex h-5 -translate-x-1/2 items-center whitespace-nowrap rounded-b-lg border border-transparent px-2 text-[11px] font-semibold leading-none shadow-sm after:absolute after:inset-x-0 after:top-0 after:h-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2 dark:focus-visible:ring-gc-navy-light dark:focus-visible:ring-offset-surface-primary [@media(pointer:coarse)]:after:h-11',
              isActive
                ? 'border-[#e7b8bd] bg-[#fbe9ea] text-[#8f0f14] hover:bg-[#f6dadd]'
                : 'border-border-light bg-white text-gc-navy hover:bg-slate-50',
            )}
          >
            {localize('com_ui_protected_b_caveats')}
          </button>
        }
      />
      <Ariakit.Tooltip
        id={descriptionId}
        gutter={8}
        className="z-50 max-w-[min(20rem,calc(100vw-2rem))] rounded-lg border border-border-medium bg-surface-primary p-4 text-sm leading-relaxed text-text-primary shadow-md"
      >
        <Ariakit.TooltipArrow />
        <p className="font-semibold">{localize('com_ui_protected_b_caveats_title')}</p>
        <p className="mt-1">{localize('com_ui_protected_b_caveats_description')}</p>
      </Ariakit.Tooltip>
    </Ariakit.TooltipProvider>
  );
}
