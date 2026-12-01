import React from 'react';
import { TooltipAnchor } from '@librechat/client';
import { ShieldCheck } from 'lucide-react';
import { cn } from '~/utils';

type ConversationClassificationIconProps = {
  isProtectedB: boolean;
  tooltip: string;
  className?: string;
};

export default function ConversationClassificationIcon({
  isProtectedB,
  tooltip,
  className,
}: ConversationClassificationIconProps) {
  return (
    <TooltipAnchor
      description={tooltip}
      render={
        <span
          data-testid="conversation-classification-icon"
          data-classification={isProtectedB ? 'protected_b' : 'unclassified'}
          className={cn(
            'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
            isProtectedB
              ? 'bg-[#c4161c] text-white shadow-[0_2px_4px_rgba(121,17,22,0.25)]'
              : 'bg-[linear-gradient(135deg,var(--gc-navy-light)_0%,var(--gc-navy)_100%)] text-white shadow-[0_2px_4px_rgba(38,55,74,0.25)]',
            className,
          )}
          role="img"
          aria-label={tooltip}
        >
          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />
          <span className="sr-only">{tooltip}</span>
        </span>
      }
    />
  );
}
