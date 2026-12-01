import { useMemo } from 'react';
import { OGDialog, OGDialogContent, OGDialogTitle, useToastContext } from '@librechat/client';
import type { TTermsOfService } from 'librechat-data-provider';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import { useAcceptTermsMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * TermsAndConditionsModal - A refined modal for displaying Terms of Service.
 *
 * This component supports two modes:
 * 1. View-only mode (isTermsAcceptance=false): User can close the modal freely
 * 2. Acceptance mode (isTermsAcceptance=true): User must accept or decline
 *
 * Content is loaded from i18n translations by default, allowing the modal
 * to respect the user's language preference from the language switcher.
 * Config-provided content can override this if needed.
 */
const TermsAndConditionsModal = ({
  open,
  onOpenChange,
  onAccept,
  onDecline,
  title,
  ariaLabel,
  modalContent,
  isTermsAcceptance = false,
}: {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  // Optional callbacks so the modal can be view-only from footer links.
  onAccept?: () => void;
  onDecline?: () => void;
  // When true, the modal is blocking and requires accept/decline.
  isTermsAcceptance?: boolean;
  // Optional title override - defaults to localized title
  title?: string;
  // Optional accessible label when this document modal displays another policy notice.
  ariaLabel?: string;
  contentUrl?: string;
  // Optional content override - defaults to localized content
  modalContent?: TTermsOfService['modalContent'];
}) => {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  // Mutation for persisting terms acceptance to the backend
  const acceptTermsMutation = useAcceptTermsMutation({
    onSuccess: () => {
      onAccept?.();
      onOpenChange(false);
    },
    onError: () => {
      showToast({ message: localize('com_ui_error_save_admin_settings') });
    },
  });

  const handleAccept = () => {
    // Only trigger acceptance mutation when this is a required acceptance flow.
    if (isTermsAcceptance) {
      acceptTermsMutation.mutate();
    }
  };

  const handleDecline = () => {
    onDecline?.();
    onOpenChange(false);
  };

  const handleOpenChange = (isOpen: boolean) => {
    // Prevent closing only when acceptance is required.
    if (open && !isOpen && isTermsAcceptance) {
      return;
    }
    onOpenChange(isOpen);
  };

  // Resolve the display title - use localized title if none provided
  const displayTitle = useMemo(() => {
    if (title) {
      return title;
    }
    return localize('com_ui_terms_modal_title');
  }, [title, localize]);

  // Resolve the display content - prefer localized content from translations
  // This ensures the content respects the user's language selection
  const content = useMemo(() => {
    // If explicit modalContent is provided and non-empty, use it (legacy support)
    if (typeof modalContent === 'string' && modalContent.trim() !== '') {
      return modalContent;
    }
    if (Array.isArray(modalContent) && modalContent.length > 0) {
      return modalContent.join('\n');
    }

    // Default: use localized content from translation files
    return localize('com_ui_terms_modal_content');
  }, [modalContent, localize]);

  return (
    <OGDialog open={open} onOpenChange={handleOpenChange}>
      <OGDialogContent
        // Hide the built-in close button - we control closing via the dialog behavior
        // For view-only mode, clicking outside or pressing escape closes it
        // For acceptance mode, user must click Accept or Decline
        showCloseButton={!isTermsAcceptance}
        className="terms-modal-content w-[95vw] max-w-2xl overflow-hidden rounded-xl border-0 bg-white p-0 shadow-2xl dark:bg-gray-900 sm:w-[85vw] md:w-[75vw] lg:w-[60vw]"
        // Prevent closing via overlay click or escape when acceptance is required
        onPointerDownOutside={isTermsAcceptance ? (e) => e.preventDefault() : undefined}
        onEscapeKeyDown={isTermsAcceptance ? (e) => e.preventDefault() : undefined}
      >
        {/* Header with TBS Navy accent line */}
        <div className="relative">
          {/* Top accent bar - TBS Navy branding */}
          <div className="h-1 w-full bg-gradient-to-r from-gc-navy via-gc-navy-light to-gc-navy dark:from-gc-navy-dark dark:via-gc-navy dark:to-gc-navy-dark" />

          {/* Title section with refined typography */}
          <div className="border-b border-gray-100 px-6 py-5 dark:border-gray-800">
            <OGDialogTitle className="flex items-center gap-3 text-xl font-semibold tracking-tight text-gray-900 dark:text-gray-50">
              {/* Subtle document icon in TBS Navy */}
              <svg
                className="h-5 w-5 text-gc-navy dark:text-gc-navy-light"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z"
                />
              </svg>
              {displayTitle}
            </OGDialogTitle>
          </div>
        </div>

        {/* Content section with refined styling */}
        <section
          tabIndex={0}
          className="terms-content max-h-[55vh] overflow-y-auto px-6 py-5"
          aria-label={ariaLabel ?? localize('com_ui_terms_and_conditions')}
        >
          <div className="prose prose-gray dark:prose-invert prose-headings:font-semibold prose-headings:tracking-tight prose-h2:text-lg prose-h2:text-gray-900 prose-p:text-gray-600 prose-strong:text-gray-800 dark:prose-headings:text-gray-100 dark:prose-p:text-gray-300 dark:prose-strong:text-gray-200 w-full max-w-none text-[15px] leading-relaxed">
            {content !== '' ? (
              <MarkdownLite content={content} />
            ) : (
              <p className="text-gray-500 dark:text-gray-400">
                {localize('com_ui_no_terms_content')}
              </p>
            )}
          </div>
        </section>

        {/* Footer with action buttons - only shown for acceptance mode */}
        {isTermsAcceptance && (
          <div className="flex items-center justify-end gap-3 border-t border-gray-100 bg-gray-50/50 px-6 py-4 dark:border-gray-800 dark:bg-gray-900/50">
            <button
              onClick={handleDecline}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-gray-300 bg-white px-5 py-2 text-sm font-medium text-gray-700 shadow-sm transition-all hover:bg-gray-50 hover:shadow focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              {localize('com_ui_decline')}
            </button>
            <button
              onClick={handleAccept}
              disabled={acceptTermsMutation.isLoading}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-gc-navy px-5 py-2 text-sm font-medium text-white shadow-sm transition-all hover:bg-gc-navy-dark hover:shadow-md focus:outline-none focus:ring-2 focus:ring-gc-navy focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-gc-navy-light dark:hover:bg-gc-navy"
            >
              {acceptTermsMutation.isLoading ? (
                <span className="flex items-center gap-2">
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                  {localize('com_ui_loading')}
                </span>
              ) : (
                localize('com_ui_accept')
              )}
            </button>
          </div>
        )}
      </OGDialogContent>
    </OGDialog>
  );
};

export default TermsAndConditionsModal;
