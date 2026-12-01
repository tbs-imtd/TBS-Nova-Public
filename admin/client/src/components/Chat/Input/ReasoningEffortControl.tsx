import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Check, ChevronDown, Lock } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { ReasoningEffort } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import { useLocalize, useReasoningEffort, useSetIndexOptions } from '~/hooks';
import type { TranslationKeys } from '~/hooks';
import { cn } from '~/utils';

type ReasoningEffortControlProps = {
  conversation: TConversation | null;
  disabled?: boolean;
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

export default function ReasoningEffortControl({
  conversation,
  disabled = false,
}: ReasoningEffortControlProps) {
  const localize = useLocalize();
  const { setOption } = useSetIndexOptions();
  const reasoningState = useReasoningEffort(conversation);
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
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            aria-describedby={reasoningState.normalizedFromSaved ? describedById : undefined}
            aria-label={`${localize('com_endpoint_reasoning_effort')}: ${localizedEffort}`}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-all duration-200',
              reasoningState.isLocked
                ? 'border-border-light/60 bg-surface-secondary/50 cursor-default text-text-secondary'
                : 'border-border-light bg-surface-secondary text-text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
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
            role="menu"
            className="fixed z-[100] min-w-56 overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-lg"
            style={{
              top: menuPosition.top,
              left: menuPosition.left,
              maxHeight: menuPosition.maxHeight,
              overflowY: 'auto',
              transform: menuPosition.opensUp ? 'translateY(-100%)' : undefined,
            }}
          >
            <div className="px-1.5 py-1.5">
              {reasoningState.normalizedFromSaved && reasoningState.savedEffort && (
                <div className="px-3 py-2 text-xs text-text-secondary">
                  {localize('com_ui_reasoning_saved_effective', {
                    saved: localize(effortLabelKeys[reasoningState.savedEffort]),
                    effective: localize(
                      effortLabelKeys[reasoningState.effectiveEffort ?? ReasoningEffort.unset],
                    ),
                  })}
                </div>
              )}
              {reasoningState.supportedEfforts.map((effort) => {
                const isSelected = selectedEffort === effort;
                return (
                  <button
                    key={effort}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-text-primary transition-colors',
                      'hover:bg-surface-hover',
                    )}
                    onClick={() => {
                      setOption('reasoning_effort')(effort);
                      setIsMenuOpen(false);
                    }}
                  >
                    <span>{localize(effortLabelKeys[effort])}</span>
                    {isSelected ? <Check className="h-4 w-4 text-gc-navy" /> : null}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
