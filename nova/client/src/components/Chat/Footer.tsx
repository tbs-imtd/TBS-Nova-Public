import React, { useEffect, useMemo, useState, memo } from 'react';
import TagManager from 'react-gtm-module';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useRecoilValue } from 'recoil';
import { TooltipAnchor, useMediaQuery } from '@librechat/client';
import type { TStartupConfig } from 'librechat-data-provider';
import { useGetStartupConfig } from '~/data-provider';
import useElementSize from '~/hooks/Generic/useElementSize';
import { useLocalize } from '~/hooks';
import DataHandlingNoticeModal from '../ui/DataHandlingNoticeModal';
import TermsAndConditionsModal from '../ui/TermsAndConditionsModal';
import store from '~/store';
import { cn } from '~/utils';

type FooterProps = {
  className?: string;
  startupConfig?: FooterStartupConfig | null;
};

type FooterStartupConfig = Pick<Partial<TStartupConfig>, 'analyticsGtmId' | 'customFooter'> & {
  interface?: Pick<NonNullable<TStartupConfig['interface']>, 'privacyPolicy' | 'termsOfService'>;
};

function Footer({ className, startupConfig }: FooterProps) {
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showDataHandlingNotice, setShowDataHandlingNotice] = useState(false);
  const [showAccessibilityModal, setShowAccessibilityModal] = useState(false);
  const shouldFetchConfig = startupConfig === undefined;
  const { data: fetchedConfig } = useGetStartupConfig({ enabled: shouldFetchConfig });
  const config = shouldFetchConfig ? fetchedConfig : startupConfig;
  const localize = useLocalize();
  const { ref: footerRef, width: footerWidth } = useElementSize<HTMLDivElement>();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const isCompactHeight = useMediaQuery('(min-width: 769px) and (max-height: 720px)');
  const useCompactFooter = isCompactHeight && className == null;
  const useCompactDisclaimer = footerWidth > 0 && footerWidth < 760;

  // Get current language to determine which URL version to use
  const langcode = useRecoilValue(store.lang);

  const privacyPolicy = config?.interface?.privacyPolicy;
  const termsOfService = config?.interface?.termsOfService;
  const feedbackFormUrl = (
    (config as { feedbackFormURL?: string } | undefined)?.feedbackFormURL ?? ''
  ).trim();

  // TBS Guidelines URLs - select based on current language
  // English: https://www.canada.ca/en/government/system/digital-government/...
  // French: https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/...
  const isFrench = langcode?.toLowerCase().startsWith('fr') === true;
  const tbsGuidelinesUrl = useMemo(() => {
    return isFrench
      ? 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-generative.html'
      : 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-generative-ai.html';
  }, [isFrench]);

  // Use the language-aware TBS Guidelines URL if the config URL is:
  // - The default librechat.ai URL, OR
  // - Any Canada.ca URL (which should be replaced with the language-appropriate version)
  const configUrl = privacyPolicy?.externalUrl;
  const shouldUseLanguageAwareUrl =
    configUrl?.includes('librechat.ai') === true || configUrl?.includes('canada.ca') === true;
  const privacyPolicyUrl = shouldUseLanguageAwareUrl ? tbsGuidelinesUrl : configUrl;

  const privacyPolicyRender = privacyPolicyUrl != null && (
    <a
      className="text-text-secondary underline"
      href={privacyPolicyUrl}
      // Removed for WCAG compliance
      // target={privacyPolicy?.openNewTab === true ? '_blank' : undefined}
      rel="noreferrer"
    >
      {localize('com_ui_privacy_policy')}
    </a>
  );

  const termsOfServiceRender =
    termsOfService?.externalUrl != null ? (
      <a
        className="text-text-secondary underline"
        href={termsOfService.externalUrl}
        rel="noreferrer"
      >
        {localize('com_ui_terms_of_service')}
      </a>
    ) : (
      <>
        <button
          className="text-text-secondary underline"
          onClick={() => setShowTermsModal(true)}
          type="button"
        >
          {localize('com_ui_terms_of_service')}
        </button>
        <TermsAndConditionsModal
          open={showTermsModal}
          onOpenChange={setShowTermsModal}
          isTermsAcceptance={false}
        />
      </>
    );

  const dataHandlingNoticeRender = (
    <>
      <button
        className="text-text-secondary underline"
        onClick={() => setShowDataHandlingNotice(true)}
        type="button"
      >
        {localize('com_ui_data_handling_notice')}
      </button>
      <DataHandlingNoticeModal
        open={showDataHandlingNotice}
        onOpenChange={setShowDataHandlingNotice}
      />
    </>
  );

  const feedbackSurveyLink = `[${localize('com_ui_accessibility_feedback_survey')}](${feedbackFormUrl})`;
  const feedbackSurveySentence =
    feedbackFormUrl.length > 0
      ? localize('com_ui_accessibility_feedback_sentence_with_link', {
          feedbackLink: feedbackSurveyLink,
        })
      : localize('com_ui_accessibility_feedback_sentence_no_link');

  const accessibilityStatementLabel = localize('com_ui_accessibility_statement');
  const accessibilityStatementTitle = localize('com_ui_accessibility_statement_title');
  const accessibilityStatementContent = localize('com_ui_accessibility_statement_content', {
    feedbackSentence: feedbackSurveySentence,
  });

  const versionRender = config?.version != null && config.version.length > 0 && (
    <Link
      className="text-text-secondary underline"
      to="/d/release-notes"
      aria-label={localize('com_ui_release_notes')}
      title={localize('com_ui_release_notes')}
    >
      {config.version}
    </Link>
  );

  const accessibilityChallengesRender = (
    <>
      <button
        className="text-text-secondary underline"
        onClick={() => setShowAccessibilityModal(true)}
        type="button"
      >
        {accessibilityStatementLabel}
      </button>
      <TermsAndConditionsModal
        open={showAccessibilityModal}
        onOpenChange={setShowAccessibilityModal}
        title={accessibilityStatementTitle}
        modalContent={accessibilityStatementContent}
        isTermsAcceptance={false}
      />
    </>
  );

  // Use the warning/disclaimer text only (no LibreChat branding).
  const mainContentParts = (
    typeof config?.customFooter === 'string' && config.customFooter.trim().length > 0
      ? config.customFooter
      : localize('com_ui_latest_footer')
  ).split('|');

  useEffect(() => {
    if (config?.analyticsGtmId != null && typeof window.google_tag_manager === 'undefined') {
      const tagManagerArgs = {
        gtmId: config.analyticsGtmId,
      };
      TagManager.initialize(tagManagerArgs);
    }
  }, [config?.analyticsGtmId]);

  const mainContentRender = (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap',
        useCompactDisclaimer && 'sr-only',
      )}
      data-testid="chat-footer-disclaimer"
    >
      {mainContentParts.map((text, index) => (
        <React.Fragment key={`main-content-part-${index}`}>
          <ReactMarkdown
            components={{
              a: ({ node: _n, href, children, ...otherProps }) => {
                return (
                  <a
                    className="whitespace-nowrap text-text-secondary underline"
                    href={href}
                    rel="noreferrer"
                    {...otherProps}
                  >
                    {children}
                  </a>
                );
              },

              p: ({ node: _n, ...props }) => <span {...props} />,
            }}
          >
            {text.trim()}
          </ReactMarkdown>
        </React.Fragment>
      ))}
    </span>
  );

  const disclaimerLabel = mainContentParts.map((text) => text.trim()).join(' ');
  const warningRender = useCompactDisclaimer ? (
    <TooltipAnchor
      description={disclaimerLabel}
      render={
        <span
          className="inline-flex shrink-0 items-center"
          aria-label={`${localize('com_ui_warning')}: ${disclaimerLabel}`}
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </span>
      }
    />
  ) : (
    <>
      <span className="inline-flex shrink-0 items-center" aria-hidden="true">
        <AlertTriangle className={useCompactFooter ? 'h-3.5 w-3.5' : 'h-5 w-5'} aria-hidden />
      </span>
      <span className="sr-only">{localize('com_ui_warning')}</span>
    </>
  );

  const footerElements = [
    mainContentRender,
    dataHandlingNoticeRender,
    privacyPolicyRender,
    accessibilityChallengesRender,
    termsOfServiceRender,
    versionRender,
  ].filter(Boolean);

  if (isSmallScreen) {
    return null;
  }

  const renderFooterElements = () =>
    footerElements.map((contentRender, index) => {
      const isLastElement = index === footerElements.length - 1;
      return (
        <React.Fragment key={`footer-element-${index}`}>
          <span className="inline-flex shrink-0 items-center whitespace-nowrap">
            {contentRender}
          </span>
          {!isLastElement && (
            <div
              key={`separator-${index}`}
              className={cn(
                'h-2 border-r-[1px] border-border-medium',
                useCompactDisclaimer && 'hidden',
              )}
              role="separator"
              aria-orientation="vertical"
            />
          )}
        </React.Fragment>
      );
    });

  if (useCompactFooter) {
    return (
      <div
        ref={footerRef}
        className="relative mx-auto flex w-full max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 px-2 py-1 text-center text-[11px] leading-tight text-gray-600 dark:text-gray-300 md:max-w-[min(54rem,calc(100vw-2rem))]"
        data-testid="compact-chat-footer"
      >
        {warningRender}
        {renderFooterElements()}
      </div>
    );
  }

  return (
    <div
      ref={footerRef}
      className={
        className ??
        'relative flex w-full max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 px-2 py-2 text-center text-sm leading-tight text-gray-600 dark:text-gray-300 md:px-[60px]'
      }
      role="contentinfo"
    >
      {warningRender}
      {renderFooterElements()}
    </div>
  );
}

const MemoizedFooter = memo(Footer);
MemoizedFooter.displayName = 'Footer';

export default MemoizedFooter;
