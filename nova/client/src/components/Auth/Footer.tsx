import { useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useLocalize } from '~/hooks';
import { TStartupConfig } from 'librechat-data-provider';
import DataHandlingNoticeModal from '../ui/DataHandlingNoticeModal';
import TermsAndConditionsModal from '../ui/TermsAndConditionsModal';
import store from '~/store';

function Footer({ startupConfig }: { startupConfig: TStartupConfig | null | undefined }) {
  // Track modal state for view-only Terms from the auth footer.
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showDataHandlingNotice, setShowDataHandlingNotice] = useState(false);
  const localize = useLocalize();

  // Get current language to determine which URL version to use
  const langcode = useRecoilValue(store.lang);

  // TBS Guidelines URLs - select based on current language.
  // Keep this as a simple value (no hook) so hook order is stable across renders.
  // English: https://www.canada.ca/en/government/system/digital-government/...
  // French: https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/...
  const isFrench = langcode?.toLowerCase().startsWith('fr');
  const tbsGuidelinesUrl = isFrench
    ? 'https://www.canada.ca/fr/gouvernement/systeme/gouvernement-numerique/innovations-gouvernementales-numeriques/utilisation-responsable-ai/guide-utilisation-intelligence-artificielle-generative.html'
    : 'https://www.canada.ca/en/government/system/digital-government/digital-government-innovations/responsible-use-ai/guide-use-generative-ai.html';

  if (!startupConfig) {
    return null;
  }
  const privacyPolicy = startupConfig.interface?.privacyPolicy;

  // Use the language-aware TBS Guidelines URL if the config URL is:
  // - The default librechat.ai URL, OR
  // - Any Canada.ca URL (which should be replaced with the language-appropriate version)
  const configUrl = privacyPolicy?.externalUrl;
  const shouldUseLanguageAwareUrl =
    configUrl?.includes('librechat.ai') === true || configUrl?.includes('canada.ca') === true;
  const privacyPolicyUrl = shouldUseLanguageAwareUrl ? tbsGuidelinesUrl : configUrl;

  const privacyPolicyRender = privacyPolicyUrl && (
    <a
      className="text-sm text-gc-navy transition-colors hover:text-gc-navy-dark dark:text-gc-navy-light dark:hover:text-white"
      href={privacyPolicyUrl}
      // Removed for WCAG compliance
      // target={privacyPolicy.openNewTab ? '_blank' : undefined}
      rel="noreferrer"
    >
      {localize('com_ui_privacy_policy')}
    </a>
  );

  // Terms of Service link - always show since content comes from i18n translations
  // The modal will use localized content that respects the language switcher
  const termsOfServiceRender = (
    <>
      <button
        className="text-sm text-gc-navy transition-colors hover:text-gc-navy-dark dark:text-gc-navy-light dark:hover:text-white"
        onClick={() => setShowTermsModal(true)}
        type="button"
      >
        {localize('com_ui_terms_of_service')}
      </button>
      <TermsAndConditionsModal
        open={showTermsModal}
        onOpenChange={setShowTermsModal}
        // Footer should show a view-only modal (no accept/decline required).
        // Title and content are loaded from i18n translations automatically.
        isTermsAcceptance={false}
      />
    </>
  );

  const dataHandlingNoticeRender = (
    <>
      <button
        className="text-sm text-gc-navy transition-colors hover:text-gc-navy-dark dark:text-gc-navy-light dark:hover:text-white"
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

  return (
    <div className="relative min-h-[100px]" role="contentinfo">
      <div className="absolute bottom-0 left-0 right-0 mb-4 flex flex-wrap items-center justify-center gap-2 px-4">
        {dataHandlingNoticeRender}
        <div className="border-r-[1px] border-gray-300 dark:border-gray-600" />
        {privacyPolicyRender}
        {privacyPolicyRender && termsOfServiceRender && (
          <div className="border-r-[1px] border-gray-300 dark:border-gray-600" />
        )}
        {termsOfServiceRender}
      </div>
    </div>
  );
}

export default Footer;
