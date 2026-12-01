import React, { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useWatch } from 'react-hook-form';
import type { Control } from 'react-hook-form';
import { Check, ChevronDown, ShieldCheck } from 'lucide-react';
import { TooltipAnchor } from '@librechat/client';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type SendButtonProps = {
  disabled: boolean;
  menuDisabled?: boolean;
  disableUnclassifiedOption?: boolean;
  disableProtectedBOption?: boolean;
  disabledReason?: string | null;
  control: Control<{ text: string }>;
  showClassificationMenu?: boolean;
  classificationMode?: 'auto' | 'unclassified' | 'protected_b';
  onClassificationSelect?: (classification: 'unclassified' | 'protected_b') => void;
};

type SubmitButtonProps = {
  isDisabled: boolean;
  disabledReason?: string | null;
  className?: string;
  roundedClassName?: string;
};

const SubmitButton = React.memo(
  forwardRef((props: SubmitButtonProps, ref: React.ForwardedRef<HTMLButtonElement>) => {
    const localize = useLocalize();
    const disabledReasonId = useId();
    const sendMessageLabel = localize('com_nav_send_message');
    const submitLabel = localize('com_ui_send_button');
    const emptyInputReason =
      localize('com_ui_send_disabled_empty') || 'Enter a message to enable send.';
    const resolvedDisabledReason =
      (props.disabledReason ?? '').trim().length > 0
        ? (props.disabledReason as string)
        : emptyInputReason;
    const tooltipDescription = props.isDisabled ? resolvedDisabledReason : sendMessageLabel;

    return (
      <>
        <TooltipAnchor
          description={tooltipDescription}
          render={
            <button
              ref={ref}
              aria-label={sendMessageLabel}
              aria-disabled={props.isDisabled}
              aria-describedby={props.isDisabled ? disabledReasonId : undefined}
              id="send-button"
              className={cn(
                'h-9 px-3 py-1.5 text-text-primary shadow-none outline-offset-4 transition-all duration-200',
                props.roundedClassName ?? 'rounded-full',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
                props.isDisabled && 'cursor-not-allowed',
                props.className,
              )}
              data-testid="send-button"
              type="submit"
              onClick={(event) => {
                if (!props.isDisabled) {
                  return;
                }

                event.preventDefault();
                event.stopPropagation();
              }}
            >
              <span className="text-sm font-semibold leading-none" data-state="closed">
                {submitLabel}
              </span>
            </button>
          }
        />
        {props.isDisabled && (
          <span id={disabledReasonId} className="sr-only">
            {resolvedDisabledReason}
          </span>
        )}
      </>
    );
  }),
);

const SendButton = React.memo(
  forwardRef((props: SendButtonProps, ref: React.ForwardedRef<HTMLButtonElement>) => {
    const localize = useLocalize();
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const menuContainerRef = useRef<HTMLDivElement>(null);
    const menuToggleRef = useRef<HTMLButtonElement>(null);
    const menuPortalRef = useRef<HTMLDivElement>(null);
    const [menuPosition, setMenuPosition] = useState<{
      top: number;
      left: number;
      opensUp: boolean;
      maxHeight: number;
    }>({ top: 0, left: 0, opensUp: false, maxHeight: 0 });
    const data = useWatch({ control: props.control });
    const content = data?.text?.trim();
    const isSubmitDisabled = props.disabled || !content;
    const isMenuDisabled = props.menuDisabled ?? props.disabled;
    const isProtectedBSelected = props.classificationMode === 'protected_b';
    const protectedBLabel = localize('com_ui_classification_protected_b');
    const protectedBDisabledDescription =
      localize('com_ui_protected_b_disabled_by_admin') ||
      'Protected B is currently disabled by an administrator.';
    const activeButtonColor = isProtectedBSelected
      ? 'bg-[#8f0f14] text-white hover:bg-[#760c10]'
      : 'new-chat-btn-primary';
    const disabledButtonColor = isProtectedBSelected
      ? 'bg-[#8f0f14] text-white hover:bg-[#8f0f14]'
      : 'bg-gc-navy/70 text-white';

    useEffect(() => {
      if (isMenuDisabled) {
        setIsMenuOpen(false);
      }
    }, [isMenuDisabled]);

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
          left: toggleRect.right,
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

    if (!props.showClassificationMenu || !props.onClassificationSelect) {
      return (
        <SubmitButton
          ref={ref}
          isDisabled={isSubmitDisabled}
          disabledReason={props.disabledReason}
          className={cn(
            isSubmitDisabled ? disabledButtonColor : activeButtonColor,
            isProtectedBSelected && 'text-white dark:text-white',
          )}
        />
      );
    }

    return (
      <div ref={menuContainerRef} className="relative flex items-center">
        <div className="inline-flex h-9 items-stretch overflow-hidden rounded-full">
          <SubmitButton
            ref={ref}
            isDisabled={isSubmitDisabled}
            disabledReason={props.disabledReason}
            roundedClassName="rounded-l-full rounded-r-none"
            className={cn(
              isSubmitDisabled ? disabledButtonColor : activeButtonColor,
              isSubmitDisabled && 'opacity-70',
            )}
          />
          <button
            ref={menuToggleRef}
            type="button"
            disabled={isMenuDisabled}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            aria-label={localize('com_ui_classification_send_options')}
            aria-disabled={isMenuDisabled}
            className={cn(
              'h-9 rounded-l-none rounded-r-full border-l border-white/30 px-2 outline-offset-4 transition-all duration-200',
              isMenuDisabled
                ? `cursor-not-allowed ${disabledButtonColor} opacity-70`
                : activeButtonColor,
            )}
            onClick={(event) => {
              if (isMenuDisabled) {
                event.preventDefault();
                event.stopPropagation();
                return;
              }
              setIsMenuOpen((open) => !open);
            }}
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
        {isMenuOpen &&
          !isMenuDisabled &&
          createPortal(
            <div
              ref={menuPortalRef}
              role="menu"
              className="fixed z-[100] min-w-52 overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-lg"
              style={{
                top: menuPosition.top,
                left: menuPosition.left,
                maxHeight: menuPosition.maxHeight,
                overflowY: 'auto',
                transform: menuPosition.opensUp ? 'translate(-100%, -100%)' : 'translateX(-100%)',
              }}
            >
              <div className="px-1.5 py-1.5">
                <button
                  type="button"
                  role="menuitem"
                  disabled={props.disableUnclassifiedOption}
                  aria-disabled={props.disableUnclassifiedOption}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                    props.disableUnclassifiedOption
                      ? 'cursor-not-allowed opacity-50'
                      : 'hover:bg-surface-secondary',
                  )}
                  onClick={() => {
                    if (props.disableUnclassifiedOption) {
                      return;
                    }
                    setIsMenuOpen(false);
                    props.onClassificationSelect?.('unclassified');
                  }}
                >
                  <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-[linear-gradient(135deg,var(--gc-navy-light)_0%,var(--gc-navy)_100%)] shadow-sm">
                    <ShieldCheck className="h-3.5 w-3.5 text-white" strokeWidth={2.2} />
                  </span>
                  <span className="flex flex-1 flex-col">
                    <span className="text-sm font-medium text-text-primary">
                      {localize('com_ui_classification_unclassified')}
                    </span>
                  </span>
                  {props.classificationMode !== 'protected_b' && (
                    <Check
                      className="h-4 w-4 flex-shrink-0 text-[var(--gc-navy)]"
                      strokeWidth={2.5}
                    />
                  )}
                </button>
                <TooltipAnchor
                  description={
                    props.disableProtectedBOption ? protectedBDisabledDescription : protectedBLabel
                  }
                  render={
                    <span className="block w-full">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={props.disableProtectedBOption}
                        aria-disabled={props.disableProtectedBOption}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                          props.disableProtectedBOption
                            ? 'cursor-not-allowed opacity-50'
                            : 'hover:bg-surface-secondary',
                        )}
                        onClick={() => {
                          if (props.disableProtectedBOption) {
                            return;
                          }
                          setIsMenuOpen(false);
                          props.onClassificationSelect?.('protected_b');
                        }}
                      >
                        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-[#c4161c] shadow-sm">
                          <ShieldCheck className="h-3.5 w-3.5 text-white" strokeWidth={2.2} />
                        </span>
                        <span className="flex flex-1 flex-col">
                          <span className="text-sm font-medium text-text-primary">
                            {protectedBLabel}
                          </span>
                        </span>
                        {props.classificationMode === 'protected_b' && (
                          <Check
                            className="h-4 w-4 flex-shrink-0 text-[#c4161c]"
                            strokeWidth={2.5}
                          />
                        )}
                      </button>
                    </span>
                  }
                />
              </div>
            </div>,
            document.body,
          )}
      </div>
    );
  }),
);

export default SendButton;
