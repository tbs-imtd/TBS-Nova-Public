import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, ChevronDown, Lock } from 'lucide-react';
import { Slider, TooltipAnchor } from '@librechat/client';
import { ReasoningEffort } from 'librechat-data-provider';
import { useSetRecoilState } from 'recoil';
import type { TConversation } from 'librechat-data-provider';
import { useLocalize, useReasoningEffort, useSetIndexOptions } from '~/hooks';
import type { TranslationKeys } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';

type ReasoningEffortControlProps = {
  conversation: TConversation | null;
  disabled?: boolean;
  index?: number;
  variant?: 'default' | 'composer';
};

const effortLabelKeys: Record<ReasoningEffort, TranslationKeys> = {
  [ReasoningEffort.unset]: 'com_ui_auto',
  [ReasoningEffort.none]: 'com_ui_none',
  [ReasoningEffort.minimal]: 'com_ui_minimal',
  [ReasoningEffort.low]: 'com_ui_low',
  [ReasoningEffort.medium]: 'com_ui_medium',
  [ReasoningEffort.high]: 'com_ui_high',
  [ReasoningEffort.xhigh]: 'com_ui_xhigh',
};

/** Four-pointed Nova star used as a decorative accent inside the slider thumb. */
function NovaStar({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      <path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6L12 0z" />
    </svg>
  );
}

export default function ReasoningEffortControl({
  conversation,
  disabled = false,
  index = 0,
  variant = 'default',
}: ReasoningEffortControlProps) {
  const localize = useLocalize();
  const { setOption } = useSetIndexOptions();
  const reasoningState = useReasoningEffort(conversation);
  const setModelSelectionSource = useSetRecoilState(store.modelSelectionSourceByIndex(index));
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);
  const describedById = useId();
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    left: number;
    opensUp: boolean;
    maxHeight: number;
  }>({ top: 0, left: 0, opensUp: false, maxHeight: 0 });

  useEffect(() => {
    if (disabled) {
      setIsMenuOpen(false);
    }
  }, [disabled]);

  useLayoutEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    const gutter = 8;
    const updateMenuPosition = () => {
      if (!menuToggleRef.current || !menuPortalRef.current) {
        return;
      }

      const toggleRect = menuToggleRef.current.getBoundingClientRect();
      const menuHeight = menuPortalRef.current.scrollHeight;
      const spaceBelow = window.innerHeight - toggleRect.bottom - gutter;
      const spaceAbove = toggleRect.top - gutter;
      const opensUp = menuHeight > spaceBelow && spaceAbove > spaceBelow;
      const maxHeight = Math.max(opensUp ? spaceAbove : spaceBelow, 0);

      setMenuPosition({
        top: opensUp ? toggleRect.top - gutter : toggleRect.bottom + gutter,
        left: toggleRect.left,
        opensUp,
        maxHeight,
      });
    };

    const handleDocumentMouseDown = (event: MouseEvent) => {
      if (!menuContainerRef.current) {
        return;
      }

      const target = event.target as Node;
      const isInsideToggle = menuContainerRef.current.contains(target);
      const isInsideMenu = menuPortalRef.current?.contains(target) === true;
      if (!isInsideToggle && !isInsideMenu) {
        setIsMenuOpen(false);
      }
    };

    updateMenuPosition();
    document.addEventListener('mousedown', handleDocumentMouseDown);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);

    return () => {
      document.removeEventListener('mousedown', handleDocumentMouseDown);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [isMenuOpen]);

  const localizedEffort = useMemo(() => {
    const effort = reasoningState.displayEffort ?? ReasoningEffort.unset;
    return localize(effortLabelKeys[effort]);
  }, [localize, reasoningState.displayEffort]);

  const selectedEffort = useMemo(() => {
    if (reasoningState.normalizedFromSaved) {
      return reasoningState.effectiveEffort ?? ReasoningEffort.unset;
    }
    if (reasoningState.hasExplicitUserChoice) {
      return reasoningState.savedEffort ?? ReasoningEffort.unset;
    }
    return reasoningState.displayEffort ?? ReasoningEffort.unset;
  }, [
    reasoningState.displayEffort,
    reasoningState.effectiveEffort,
    reasoningState.hasExplicitUserChoice,
    reasoningState.normalizedFromSaved,
    reasoningState.savedEffort,
  ]);

  /** Ordinal ramp for the slider; Auto is a mode, not an intensity, so it lives on a chip. */
  const ordinalEfforts = useMemo(
    () => reasoningState.supportedEfforts.filter((effort) => effort !== ReasoningEffort.unset),
    [reasoningState.supportedEfforts],
  );
  const supportsAuto = reasoningState.supportedEfforts.includes(ReasoningEffort.unset);
  const isAuto = selectedEffort === ReasoningEffort.unset;
  const sliderIndex = useMemo(() => {
    const target = isAuto
      ? (reasoningState.effectiveEffort ?? ReasoningEffort.medium)
      : selectedEffort;
    const index = ordinalEfforts.indexOf(target);
    if (index >= 0) {
      return index;
    }
    return Math.floor((ordinalEfforts.length - 1) / 2);
  }, [isAuto, ordinalEfforts, reasoningState.effectiveEffort, selectedEffort]);

  const setReasoningEffort = (effort: ReasoningEffort) => {
    setModelSelectionSource('user');
    setOption('reasoning_effort')(effort);
  };

  if (!reasoningState.isVisible) {
    return null;
  }

  return (
    <div ref={menuContainerRef} className="relative">
      <TooltipAnchor
        description={localize('com_endpoint_openai_reasoning_effort')}
        render={
          <button
            ref={menuToggleRef}
            type="button"
            disabled={disabled || reasoningState.isLocked}
            aria-haspopup="dialog"
            aria-expanded={isMenuOpen}
            aria-describedby={reasoningState.normalizedFromSaved ? describedById : undefined}
            aria-label={`${localize('com_endpoint_reasoning_effort')}: ${localizedEffort}`}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 px-3 text-sm font-medium transition-colors duration-200',
              variant === 'default' ? 'rounded-full border' : 'rounded-l-none rounded-r-full',
              reasoningState.isLocked
                ? 'border-border-light/60 bg-surface-secondary/50 cursor-default text-text-secondary'
                : cn(
                    'text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
                    variant === 'default' && 'border-border-light bg-surface-secondary',
                  ),
              disabled && 'cursor-not-allowed opacity-60',
            )}
            onClick={() => {
              if (!disabled && !reasoningState.isLocked) {
                setIsMenuOpen((open) => !open);
              }
            }}
          >
            <Brain className="h-4 w-4" />
            <span className="hidden sm:inline">{localizedEffort}</span>
            {reasoningState.isLocked ? (
              <Lock className="h-3.5 w-3.5 opacity-60" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        }
      />
      {reasoningState.normalizedFromSaved && reasoningState.savedEffort && (
        <span id={describedById} className="sr-only">
          {localize('com_ui_reasoning_saved_effective', {
            saved: localize(effortLabelKeys[reasoningState.savedEffort]),
            effective: localize(
              effortLabelKeys[reasoningState.effectiveEffort ?? ReasoningEffort.unset],
            ),
          })}
        </span>
      )}
      {isMenuOpen &&
        createPortal(
          <div
            ref={menuPortalRef}
            role="dialog"
            aria-label={localize('com_endpoint_reasoning_effort')}
            className="fixed z-[100] w-64 overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-lg"
            style={{
              top: menuPosition.top,
              left: menuPosition.left,
              maxHeight: menuPosition.maxHeight,
              overflowY: 'auto',
              transform: menuPosition.opensUp ? 'translateY(-100%)' : undefined,
            }}
          >
            <div className="px-4 py-3">
              {reasoningState.normalizedFromSaved && reasoningState.savedEffort && (
                <div className="pb-2 text-xs text-text-secondary">
                  {localize('com_ui_reasoning_saved_effective', {
                    saved: localize(effortLabelKeys[reasoningState.savedEffort]),
                    effective: localize(
                      effortLabelKeys[reasoningState.effectiveEffort ?? ReasoningEffort.unset],
                    ),
                  })}
                </div>
              )}
              <div className="flex items-center justify-between gap-2 pb-3">
                <span className="text-sm font-medium text-text-primary">{localizedEffort}</span>
                {supportsAuto && (
                  <button
                    type="button"
                    aria-pressed={isAuto}
                    className={cn(
                      'rounded-full px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
                      isAuto
                        ? 'bg-gc-navy text-white dark:bg-gc-navy-light'
                        : 'bg-surface-secondary text-text-secondary hover:bg-surface-hover',
                    )}
                    onClick={() => setReasoningEffort(ReasoningEffort.unset)}
                  >
                    {localize('com_ui_auto')}
                  </button>
                )}
              </div>
              {ordinalEfforts.length > 1 && (
                <div className={cn('transition-opacity', isAuto && 'opacity-60')}>
                  <div className="relative">
                    <Slider
                      aria-label={localize('com_endpoint_reasoning_effort')}
                      min={0}
                      max={ordinalEfforts.length - 1}
                      step={1}
                      value={[sliderIndex]}
                      className="nova-reasoning-slider"
                      trackClassName="nova-reasoning-track h-4"
                      rangeClassName="nova-reasoning-range"
                      thumbClassName="nova-reasoning-thumb"
                      rangeContent={
                        <span className="nova-reasoning-sky" aria-hidden="true">
                          <span className="nova-reasoning-shooting-star nova-reasoning-shooting-star-one" />
                          <span className="nova-reasoning-shooting-star nova-reasoning-shooting-star-two" />
                          <span className="nova-reasoning-glint nova-reasoning-glint-one" />
                          <span className="nova-reasoning-glint nova-reasoning-glint-two" />
                          <span className="nova-reasoning-glint nova-reasoning-glint-three" />
                        </span>
                      }
                      trackContent={
                        <span
                          className="pointer-events-none absolute inset-x-2.5 inset-y-0 block"
                          aria-hidden="true"
                        >
                          {ordinalEfforts.map((effort, index) =>
                            index === sliderIndex ? null : (
                              <span
                                key={effort}
                                className={cn(
                                  'absolute top-1/2 size-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full',
                                  index < sliderIndex ? 'bg-white/55' : 'bg-text-secondary/45',
                                )}
                                style={{ left: `${(index / (ordinalEfforts.length - 1)) * 100}%` }}
                              />
                            ),
                          )}
                        </span>
                      }
                      thumbContent={
                        <span
                          className="nova-thumb-star pointer-events-none text-gc-navy"
                          data-paused={sliderIndex === 0}
                          style={
                            {
                              // Livelier pulse at higher effort: 4.5s at the low end down to ~2s.
                              '--nova-star-duration': `${(4.5 - (sliderIndex / Math.max(ordinalEfforts.length - 1, 1)) * 2.5).toFixed(2)}s`,
                            } as React.CSSProperties
                          }
                          aria-hidden="true"
                        >
                          <NovaStar size={11} />
                        </span>
                      }
                      onValueChange={([index]) => {
                        const effort = ordinalEfforts[index];
                        if (effort != null && (isAuto || effort !== selectedEffort)) {
                          setReasoningEffort(effort);
                        }
                      }}
                    />
                  </div>
                  <div className="flex justify-between pt-2 text-xs text-text-secondary">
                    <span>{localize(effortLabelKeys[ordinalEfforts[0]])}</span>
                    <span>
                      {localize(effortLabelKeys[ordinalEfforts[ordinalEfforts.length - 1]])}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
