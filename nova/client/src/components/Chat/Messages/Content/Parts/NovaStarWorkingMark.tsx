import { memo, useState } from 'react';
import type { ReactNode } from 'react';
import NovaStarIcon from './NovaStarIcon';
import { cn } from '~/utils';

export const NOVA_STAR_WORKING_VARIANTS = [
  'switch',
  'spin',
  'step',
  'pulse',
  'snap',
  'shimmer',
  'glyph',
] as const;

export type NovaStarWorkingVariant = (typeof NOVA_STAR_WORKING_VARIANTS)[number];

type NovaStarWorkingMarkProps = {
  size?: number;
  className?: string;
  variant?: NovaStarWorkingVariant;
};

const VARIANT_SHELL_CLASS: Record<NovaStarWorkingVariant, string> = {
  switch: 'nova-star-switch',
  spin: 'nova-star-working-frame',
  step: 'nova-star-working-frame',
  pulse: 'nova-star-working-frame',
  snap: 'nova-star-working-frame',
  shimmer: 'nova-star-opt-shimmer',
  glyph: 'nova-star-opt-glyph',
};

function FourPointSparkle({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.4"
        d="M12 2.2 L13.35 10.65 L21.8 12 L13.35 13.35 L12 21.8 L10.65 13.35 L2.2 12 L10.65 10.65 Z"
      />
      <circle cx="12" cy="2.2" r="0.9" fill="currentColor" />
      <circle cx="21.8" cy="12" r="0.9" fill="currentColor" />
      <circle cx="12" cy="21.8" r="0.9" fill="currentColor" />
      <circle cx="2.2" cy="12" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function pickNovaStarWorkingVariant(
  random: () => number = Math.random,
): NovaStarWorkingVariant {
  const index = Math.floor(random() * NOVA_STAR_WORKING_VARIANTS.length);
  return NOVA_STAR_WORKING_VARIANTS[index] ?? NOVA_STAR_WORKING_VARIANTS[0];
}

function renderWorkingVisual(variant: NovaStarWorkingVariant, size: number): ReactNode {
  if (variant === 'switch') {
    return (
      <>
        <NovaStarIcon size={size} className="nova-star-switch__a" />
        <NovaStarIcon size={size} className="nova-star-switch__b" />
      </>
    );
  }
  if (variant === 'spin') {
    return <NovaStarIcon size={size} className="nova-star-opt-spin" />;
  }
  if (variant === 'step') {
    return <NovaStarIcon size={size} className="nova-star-opt-step" />;
  }
  if (variant === 'pulse') {
    return <NovaStarIcon size={size} className="nova-star-opt-pulse" />;
  }
  if (variant === 'snap') {
    return <NovaStarIcon size={size} className="nova-star-opt-snap" />;
  }
  if (variant === 'shimmer') {
    return (
      <>
        <NovaStarIcon size={size} className="nova-star-opt-shimmer__base" />
        <NovaStarIcon size={size} className="nova-star-opt-shimmer__glow" />
      </>
    );
  }
  return (
    <>
      <NovaStarIcon size={size} className="nova-star-opt-glyph__a" />
      <FourPointSparkle size={size} className="nova-star-opt-glyph__b" />
    </>
  );
}

export const NovaStarWorkingMark = memo(function NovaStarWorkingMark({
  size = 16,
  className,
  variant,
}: NovaStarWorkingMarkProps) {
  const [pickedVariant] = useState(() => pickNovaStarWorkingVariant());
  const resolvedVariant = variant ?? pickedVariant;

  return (
    <span
      className={cn(VARIANT_SHELL_CLASS[resolvedVariant], className)}
      data-testid="work-process-star"
      data-variant={resolvedVariant}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      {renderWorkingVisual(resolvedVariant, size)}
    </span>
  );
});
