import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import copy from 'copy-to-clipboard';
import { Sidebar, useMediaQuery } from '@librechat/client';
import { useToastContext } from '@librechat/client';
import { useNavigate } from 'react-router-dom';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { dataService } from 'librechat-data-provider';
import type { TLearningEventRequest } from 'librechat-data-provider';
import { DashboardHeader, TermsAndConditionsModal } from '~/components/ui';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { getLearningHubContent } from '~/content/learning';
import type {
  LearningModule,
  LearningPromptTemplate,
  LearningResourceLink,
} from '~/content/learning';
import LearningHubNav from './LearningHubNav';
import LearningHubLanding from './LearningHubLanding';
import LearningHubModuleDetail from './LearningHubModuleDetail';
import store from '~/store';
import { cn } from '~/utils';
import { isProtectedBEnabled } from '~/utils/protectedB';

export default function LearningHubView() {
  const localize = useLocalize();
  const navigate = useNavigate();
  const langcode = useRecoilValue(store.lang);
  const { data: startupConfig } = useGetStartupConfig();
  const setText = useSetRecoilState(store.text);
  const { showToast } = useToastContext();
  const isSmallScreen = useMediaQuery('(max-width: 1024px)');
  const protectedBEnabled = isProtectedBEnabled(startupConfig);

  const content = useMemo(
    () =>
      getLearningHubContent({
        langcode,
        protectedBEnabled,
      }),
    [langcode, protectedBEnabled],
  );
  const [activeModuleId, setActiveModuleId] = useState<string | null>(null);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [panelVisible, setPanelVisible] = useState(!isSmallScreen);
  const openPanelRef = useRef<HTMLButtonElement>(null);
  const closePanelRef = useRef<HTMLButtonElement>(null);

  const activeModule = useMemo(
    () => (activeModuleId ? content.modules.find((m) => m.id === activeModuleId) : null),
    [content.modules, activeModuleId],
  );

  useEffect(() => {
    setPanelVisible(!isSmallScreen);
  }, [isSmallScreen]);

  useEffect(() => {
    if (activeModuleId && !content.modules.some((m) => m.id === activeModuleId)) {
      setActiveModuleId(null);
    }
  }, [activeModuleId, content.modules]);

  const togglePanel = useCallback(() => {
    setPanelVisible((prev) => {
      const next = !prev;
      requestAnimationFrame(() => {
        if (next) {
          closePanelRef.current?.focus();
        } else {
          openPanelRef.current?.focus();
        }
      });
      return next;
    });
  }, []);

  const handleOverlayKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (
        event.key === 'Enter' ||
        event.key === ' ' ||
        event.key === 'Spacebar' ||
        event.key === 'Escape'
      ) {
        event.preventDefault();
        togglePanel();
      }
    },
    [togglePanel],
  );

  const trackLearningEvent = useCallback(
    (payload: TLearningEventRequest) => {
      void dataService
        .recordLearningEvent({
          ...payload,
          source: 'learning_hub',
          locale: langcode,
        })
        .catch(() => undefined);
    },
    [langcode],
  );

  useEffect(() => {
    trackLearningEvent({ eventName: 'hub_opened' });
  }, [trackLearningEvent]);

  const selectModule = useCallback(
    (module: LearningModule) => {
      setActiveModuleId(module.id);
      trackLearningEvent({
        eventName: 'module_opened',
        moduleId: module.id,
        audience: module.audiences[0],
      });
      if (isSmallScreen) {
        setPanelVisible(false);
      }
    },
    [trackLearningEvent, isSmallScreen],
  );

  const goToLanding = useCallback(() => {
    setActiveModuleId(null);
    if (isSmallScreen) {
      setPanelVisible(false);
    }
  }, [isSmallScreen]);

  const copyTemplate = useCallback(
    (module: LearningModule, template: LearningPromptTemplate) => {
      const didCopy = copy(template.template, { format: 'text/plain' });

      showToast({
        message: didCopy ? localize('com_ui_copied_to_clipboard') : localize('com_ui_error'),
        status: didCopy ? 'success' : 'error',
      });

      if (didCopy) {
        trackLearningEvent({
          eventName: 'template_copied',
          moduleId: module.id,
          audience: module.audiences[0],
          metadata: { templateId: template.id, branch: template.branch },
        });
      }
    },
    [localize, showToast, trackLearningEvent],
  );

  const tryTemplate = useCallback(
    (module: LearningModule, template: LearningPromptTemplate) => {
      trackLearningEvent({
        eventName: 'template_tried',
        moduleId: module.id,
        audience: module.audiences[0],
        metadata: { templateId: template.id, branch: template.branch },
      });
      setText(template.template);
      navigate('/c/new');
    },
    [navigate, setText, trackLearningEvent],
  );

  const openResource = useCallback(
    (resource: LearningResourceLink) => {
      trackLearningEvent({
        eventName: 'resource_opened',
        moduleId: activeModule?.id,
        audience: activeModule?.audiences[0],
        metadata: { resourceId: resource.id, href: resource.href },
      });

      if (resource.id === 'nova-terms') {
        setShowTermsModal(true);
        return;
      }

      if (resource.href.startsWith('/')) {
        navigate(resource.href);
        return;
      }

      window.open(resource.href, '_blank', 'noopener,noreferrer');
    },
    [activeModule?.audiences, activeModule?.id, navigate, trackLearningEvent],
  );

  return (
    <div className="flex h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      {/* Branded header */}
      <DashboardHeader
        title={localize('com_ui_learning_hub')}
        sidebarToggle={
          isSmallScreen ? (
            <button
              ref={openPanelRef}
              type="button"
              onClick={togglePanel}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-light bg-surface-primary text-text-primary transition hover:bg-surface-hover"
              aria-label={localize('com_nav_open_sidebar')}
            >
              <Sidebar className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : undefined
        }
      />

      {/* Disclaimer */}
      <div className="mx-4 mt-3 rounded-xl border border-border-light bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
        {content.disclaimer}
      </div>

      {/* Body */}
      <div className="flex w-full flex-grow gap-3 overflow-hidden px-4 pb-4 pt-3">
        {/* Mobile overlay backdrop */}
        {isSmallScreen && panelVisible && (
          <div
            className="fixed inset-0 z-40 bg-black/40"
            onClick={togglePanel}
            onKeyDown={handleOverlayKeyDown}
            role="button"
            tabIndex={0}
            aria-label={localize('com_nav_toggle_sidebar')}
          />
        )}

        {/* Sidebar */}
        {(!isSmallScreen || panelVisible) && (
          <div
            className={cn(
              'transition-transform duration-300 ease-in-out',
              isSmallScreen
                ? 'fixed left-0 top-0 z-50 h-full w-[280px] bg-surface-primary p-4'
                : '',
            )}
          >
            <LearningHubNav
              modules={content.modules}
              activeModuleId={activeModuleId}
              onSelectModule={selectModule}
              onGoToLanding={goToLanding}
              onClose={isSmallScreen ? togglePanel : undefined}
              closePanelRef={closePanelRef}
            />
          </div>
        )}

        {/* Main content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary">
          <div className="h-full overflow-y-auto p-4 lg:p-5">
            {activeModule ? (
              <LearningHubModuleDetail
                module={activeModule}
                content={content}
                onGoToLanding={goToLanding}
                onCopyTemplate={copyTemplate}
                onTryTemplate={tryTemplate}
                onOpenResource={openResource}
              />
            ) : (
              <LearningHubLanding
                content={content}
                onSelectModule={selectModule}
                onOpenResource={openResource}
              />
            )}
          </div>
        </div>
      </div>

      <TermsAndConditionsModal
        open={showTermsModal}
        onOpenChange={setShowTermsModal}
        isTermsAcceptance={false}
      />
    </div>
  );
}
