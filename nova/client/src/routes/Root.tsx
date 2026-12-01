import React, { useState, useEffect, useContext, useCallback } from 'react';
import { Outlet } from 'react-router-dom';
import { useMediaQuery } from '@librechat/client';
import { useRecoilState } from 'recoil';
import type { ContextType, TAuthContext } from '~/common';
import {
  useSearchEnabled,
  useAssistantsMap,
  useAgentsMap,
  useFileMap,
  useLocalize,
  AuthContext,
} from '~/hooks';
import {
  PromptGroupsProvider,
  AssistantsMapContext,
  AgentsMapContext,
  SetConvoProvider,
  FileMapContext,
} from '~/Providers';
import { useGetStartupConfig, useHealthCheck, useUserTermsQuery } from '~/data-provider';
import { GlobalMemoryWizard } from '~/components/Memories/OnboardingWizard';
import { MobileNav } from '~/components/Nav';
import { UnifiedSidebar } from '~/components/UnifiedSidebar';
import { TermsAndConditionsModal } from '~/components/ui';
import { Banner } from '~/components/Banners';
import store from '~/store';
import useAuthRedirect from './useAuthRedirect';

export default function Root() {
  const authContext = useContext(AuthContext);

  if (authContext == null) {
    return null;
  }

  return <RootContent authContext={authContext} />;
}

function RootContent({ authContext }: { authContext: TAuthContext }) {
  const localize = useLocalize();
  const [showTerms, setShowTerms] = useState(false);
  const [bannerHeight, setBannerHeight] = useState(0);
  const [enableAgentsMap, setEnableAgentsMap] = useState(false);
  const [navVisible, setNavVisible] = useRecoilState(store.sidebarExpanded);

  const { isAuthenticated, logout } = authContext;
  useAuthRedirect();
  const isSmallScreen = useMediaQuery('(max-width: 768px)');

  // Global health check - runs once per authenticated session
  useHealthCheck(isAuthenticated);

  const assistantsMap = useAssistantsMap({ isAuthenticated });
  const agentsMap = useAgentsMap({ isAuthenticated, enabled: enableAgentsMap });
  const fileMap = useFileMap({ isAuthenticated });

  const startupConfigQuery = useGetStartupConfig();
  const config = startupConfigQuery.data;
  const termsAcceptanceRequired = config?.interface?.termsOfService?.modalAcceptance === true;
  const termsQuery = useUserTermsQuery({
    enabled: isAuthenticated && termsAcceptanceRequired,
  });
  const termsData = termsQuery.data;
  useSearchEnabled(isAuthenticated);

  useEffect(() => {
    if (termsData) {
      setShowTerms(!termsData.termsAccepted);
    }
  }, [termsData]);

  useEffect(() => {
    if (!isAuthenticated) {
      setEnableAgentsMap(false);
      return;
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let idleCallbackId: number | null = null;
    const enable = () => setEnableAgentsMap(true);

    if ('requestIdleCallback' in window) {
      idleCallbackId = window.requestIdleCallback(enable, { timeout: 1500 });
    } else {
      timeoutId = setTimeout(enable, 500);
    }

    return () => {
      if (idleCallbackId != null && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleCallbackId);
      }
      if (timeoutId != null) {
        clearTimeout(timeoutId);
      }
    };
  }, [isAuthenticated]);

  const handleAcceptTerms = () => {
    setShowTerms(false);
  };

  const handleDeclineTerms = () => {
    setShowTerms(false);
    logout('/login?redirect=false');
  };

  // Keep skip-link behavior deterministic in SPA routing by focusing the main region directly.
  const handleSkipToMainContent = useCallback((event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    const mainContent = document.getElementById('app-main-content');
    if (!mainContent) {
      return;
    }

    mainContent.focus();
    mainContent.scrollIntoView({ block: 'start' });
  }, []);

  if (!isAuthenticated) {
    return null;
  }

  return (
    <>
      <SetConvoProvider>
        <FileMapContext.Provider value={fileMap}>
          <AssistantsMapContext.Provider value={assistantsMap}>
            <AgentsMapContext.Provider value={agentsMap}>
              <PromptGroupsProvider>
                <a
                  href="#app-main-content"
                  onClick={handleSkipToMainContent}
                  tabIndex={0}
                  className="pointer-events-none fixed left-3 top-3 z-[1001] rounded-md bg-surface-primary px-3 py-2 text-sm font-medium text-text-primary opacity-0 shadow-lg outline-none transition-opacity focus:pointer-events-auto focus:opacity-100 focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
                >
                  {localize('com_ui_skip_to_main_content')}
                </a>
                <Banner onHeightChange={setBannerHeight} />
                <div
                  className="flex bg-surface-primary"
                  style={{ height: `calc(100dvh - ${bannerHeight}px)` }}
                >
                  <div className="relative z-0 flex h-full w-full overflow-hidden bg-surface-primary">
                    <UnifiedSidebar />
                    <div
                      id="app-main-content"
                      data-tour-anchor="workspace"
                      tabIndex={-1}
                      className="relative flex h-full max-w-full flex-1 flex-col overflow-hidden bg-surface-primary"
                      /* Prevent focus from escaping into main content when mobile sidebar is open.
                         The `inert` attribute blocks tab/click and hides content from assistive tech. */
                      {...(isSmallScreen && navVisible ? { inert: '' } : {})}
                      style={
                        isSmallScreen
                          ? {
                              transform: navVisible
                                ? 'translateX(min(85vw, 380px))'
                                : 'translateX(0)',
                              transition: 'transform 300ms cubic-bezier(0.2, 0, 0, 1)',
                            }
                          : undefined
                      }
                    >
                      <MobileNav navVisible={navVisible} setNavVisible={setNavVisible} />
                      <Outlet context={{ navVisible, setNavVisible } satisfies ContextType} />
                    </div>
                  </div>
                </div>
              </PromptGroupsProvider>
            </AgentsMapContext.Provider>
            {termsAcceptanceRequired && (
              <TermsAndConditionsModal
                open={showTerms}
                onOpenChange={setShowTerms}
                onAccept={handleAcceptTerms}
                onDecline={handleDeclineTerms}
                // Ensure this remains a blocking acceptance flow.
                // Title and content are loaded from i18n translations automatically.
                isTermsAcceptance={true}
              />
            )}
          </AssistantsMapContext.Provider>
        </FileMapContext.Provider>
      </SetConvoProvider>
      <GlobalMemoryWizard />
    </>
  );
}
