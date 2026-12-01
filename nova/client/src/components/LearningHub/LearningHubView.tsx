import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import copy from 'copy-to-clipboard';
import { Sidebar, useMediaQuery, useToastContext } from '@librechat/client';
import { useLocation, useNavigate } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import { dataService, Permissions, PermissionTypes, SystemRoles } from 'librechat-data-provider';
import type { TLearningEventRequest } from 'librechat-data-provider';

import type {
  LearningCapability,
  LearningKnowledgeCheck,
  LearningLab,
  LearningModule,
  LearningPath,
  LearningPromptTemplate,
  LearningResourceLink,
  LearningSource,
} from '~/content/learning';
import type { FAQCategory } from '~/content/faq';
import { DashboardHeader, DataHandlingNoticeModal, TermsAndConditionsModal } from '~/components/ui';
import { shouldOfferLearningHubTour } from '~/components/Tour/registry/learningHub';
import { useOnboardingTour } from '~/components/Tour';
import { getLearningHubContent } from '~/content/learning';
import { getFAQContent } from '~/content/faq';
import { writeChatPrefill } from '~/constants/chat';
import { useGetFileConfig, useGetStartupConfig } from '~/data-provider';
import { useAuthContext, useGetAgentsConfig, useHasAccess, useLocalize } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';
import { isProtectedBEnabled } from '~/utils/protectedB';
import LearningCapabilitiesView from './LearningCapabilitiesView';
import LearningCapabilityDetail from './LearningCapabilityDetail';
import LearningHubLanding from './LearningHubLanding';
import LearningHubModuleDetail from './LearningHubModuleDetail';
import LearningHubNav from './LearningHubNav';
import LearningLabDetail from './LearningLabDetail';
import LearningPathCertificate from './LearningPathCertificate';
import LearningPathsView from './LearningPathsView';
import { canViewLearningPathCertificate, hasCompletedPathActivities } from './pathProgress';
import LearningPracticeOverview from './LearningPracticeOverview';
import {
  buildLearningSearchIndex,
  filterLearningSearchResults,
  LearningHubSearchInput,
  LearningSearchResults,
} from './LearningHubSearch';
import type { LearningSearchResult } from './LearningHubSearch';
import LearningSupportView from './LearningSupportView';
import LearningUpdatesView from './LearningUpdatesView';
import { LearningInsightsView } from './Insights';
import { resolveLearningCapabilityStatuses } from './learningCapabilities';
import {
  getAdjacentPathActivities,
  getFAQHref,
  getCapabilityHref,
  getLabHref,
  getLearningRouteSelectionPlan,
  getLearningSection,
  getLearningSectionHref,
  getLearningSectionVisitKind,
  getModuleHref,
  getPathHref,
} from './learningNavigation';
import type {
  LearningHubSection,
  LearningPathActivityRef,
  LearningPathNavActivity,
  LearningPathNavContext,
} from './learningNavigation';
import useLearningProgress from './useLearningProgress';

const getSearchParams = (search: string) => new URLSearchParams(search);

const openNovaRouteInNewTab = (route: string, state?: { focusChat: true; prefillText: string }) => {
  const novaWindow = window.open('about:blank', '_blank');
  if (novaWindow == null) {
    return false;
  }

  if (state == null) {
    novaWindow.opener = null;
    novaWindow.location.replace(route);
    return true;
  }

  if (!writeChatPrefill(novaWindow, state.prefillText)) {
    novaWindow.close();
    return false;
  }

  novaWindow.opener = null;
  novaWindow.location.replace(route);
  return true;
};

export default function LearningHubView() {
  const localize = useLocalize();
  const { offerTour } = useOnboardingTour();
  const location = useLocation();
  const navigate = useNavigate();
  const langcode = useRecoilValue(store.lang);
  const { data: startupConfig } = useGetStartupConfig();
  const { data: fileConfig } = useGetFileConfig();
  const { agentsConfig } = useGetAgentsConfig();
  const { user } = useAuthContext();
  const canUseAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });
  const canCreateAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const canUseSkills = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const canUseMemories = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.USE,
  });
  const canReadMemories = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.READ,
  });
  const canUseWebSearch = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });
  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });
  const canUseKnowledgeBases = useHasAccess({
    permissionType: PermissionTypes.FILE_SEARCH,
    permission: Permissions.USE,
  });
  const { showToast } = useToastContext();
  const isSmallScreen = useMediaQuery('(max-width: 1024px)');
  const protectedBEnabled = isProtectedBEnabled(startupConfig);
  const learningProgressSyncEnabled =
    startupConfig == null ? null : startupConfig.learningProgressSyncEnabled === true;
  const legacyLifecycleTrackingEnabled = learningProgressSyncEnabled === false;
  const lifecycleTrackingReady = startupConfig != null;
  const {
    progress,
    isHydrated,
    hadStoredProgress,
    achievements,
    pathCompletionDates,
    pathCompletionVersions,
    startPath,
    startLab,
    completePath,
    completeModule,
    completeLab,
    toggleChecklistItem,
    toggleLabStep,
    saveKnowledgeCheck,
    recordVisit,
    updatePreferences,
    resetProgress,
  } = useLearningProgress();

  const content = useMemo(
    () => getLearningHubContent({ langcode, protectedBEnabled }),
    [langcode, protectedBEnabled],
  );
  const faqContent = useMemo(
    () => getFAQContent({ langcode, protectedBEnabled }),
    [langcode, protectedBEnabled],
  );
  const capabilityStatuses = useMemo(
    () =>
      resolveLearningCapabilityStatuses({
        startupConfig,
        agentsConfig,
        fileConfig,
        protectedBEnabled,
        permissions: {
          agentsUse: canUseAgents,
          agentsCreate: canCreateAgents,
          skillsUse: canUseSkills,
          memoriesUse: canUseMemories,
          memoriesRead: canReadMemories,
          webSearchUse: canUseWebSearch,
          runCodeUse: canRunCode,
          knowledgeBasesUse: canUseKnowledgeBases,
        },
      }),
    [
      agentsConfig,
      canCreateAgents,
      canReadMemories,
      canRunCode,
      canUseAgents,
      canUseKnowledgeBases,
      canUseMemories,
      canUseSkills,
      canUseWebSearch,
      fileConfig,
      protectedBEnabled,
      startupConfig,
    ],
  );
  const searchIndex = useMemo(
    () =>
      buildLearningSearchIndex(content, faqContent, {
        updatesTitle: localize('com_ui_learning_updates_title'),
        updatesDescription: localize('com_ui_learning_updates_description'),
        releaseNotesTitle: localize('com_ui_learning_product_release_notes'),
        releaseNotesDescription: localize('com_ui_learning_product_release_notes_description'),
      }),
    [content, faqContent, localize],
  );
  const searchParams = useMemo(() => getSearchParams(location.search), [location.search]);
  const requestedSection = getLearningSection(searchParams.get('section'));
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const activeSection = requestedSection === 'insights' && !isAdmin ? 'home' : requestedSection;
  const selectedPath = content.paths.find((path) => path.id === searchParams.get('path')) ?? null;
  const selectedModule =
    content.modules.find((module) => module.id === searchParams.get('module')) ?? null;
  const selectedLab = content.labs.find((lab) => lab.id === searchParams.get('lab')) ?? null;
  const selectedCapability =
    capabilityStatuses.find((status) => status.capability === searchParams.get('capability')) ??
    null;
  const selectedCategory =
    faqContent.categories.find((category) => category.id === searchParams.get('category')) ?? null;
  const selectedItemId = selectedCategory?.items.some(
    (item) => item.id === searchParams.get('item'),
  )
    ? searchParams.get('item')
    : null;

  const [searchTerm, setSearchTerm] = useState('');
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showDataHandlingNotice, setShowDataHandlingNotice] = useState(false);
  const [panelVisible, setPanelVisible] = useState(!isSmallScreen);
  const openPanelRef = useRef<HTMLButtonElement>(null);
  const closePanelRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const didTrackHubOpenedRef = useRef(false);
  const didTrackResumeRef = useRef(false);
  const startedPathIdsRef = useRef(new Set(progress.startedPathIds));
  const startedLabIdsRef = useRef(new Set(progress.startedLabIds));
  const completedPathIdsRef = useRef(new Set(progress.completedPathIds));
  const handledRouteSelectionRef = useRef<string | null>(null);
  const didOfferTourRef = useRef(false);
  const searchResults = useMemo(
    () => filterLearningSearchResults(searchIndex, searchTerm),
    [searchIndex, searchTerm],
  );
  const isSearching = searchTerm.trim().length > 0;
  const insightLabels = useMemo(
    () => ({
      eyebrow: localize('com_ui_learning_insights_eyebrow'),
      title: localize('com_ui_learning_insights_title'),
      description: localize('com_ui_learning_insights_description'),
      privacyNotice: localize('com_ui_learning_insights_privacy'),
      loadingLabel: localize('com_ui_learning_insights_loading'),
      refreshingLabel: localize('com_ui_learning_insights_refreshing'),
      errorTitle: localize('com_ui_learning_insights_error_title'),
      errorDescription: localize('com_ui_learning_insights_error_description'),
      retryLabel: localize('com_ui_learning_insights_retry'),
      emptyTitle: localize('com_ui_learning_insights_empty_title'),
      emptyDescription: localize('com_ui_learning_insights_empty_description'),
      suppressedTitle: localize('com_ui_learning_insights_suppressed_title'),
      suppressedDescription: localize('com_ui_learning_insights_suppressed_description'),
      suppressedBreakdownsNotice: localize('com_ui_learning_insights_suppressed_breakdowns_notice'),
      suppressedValueLabel: localize('com_ui_learning_insights_suppressed_value'),
      timeframeLabel: localize('com_ui_learning_insights_timeframe'),
      sourceLabel: localize('com_ui_learning_insights_source_filter'),
      metrics: {
        uniqueLearners: localize('com_ui_learning_insights_unique_learners'),
        totalActivity: localize('com_ui_learning_insights_total_activity'),
        pathsCompleted: localize('com_ui_learning_insights_paths_completed'),
        labsCompleted: localize('com_ui_learning_insights_labs_completed'),
        knowledgeAccuracy: localize('com_ui_learning_insights_knowledge_accuracy'),
        helpInteractions: localize('com_ui_learning_insights_help_interactions'),
      },
      activity: {
        title: localize('com_ui_learning_insights_activity_title'),
        description: localize('com_ui_learning_insights_activity_description'),
        eventCountLabel: localize('com_ui_learning_insights_events'),
      },
      funnels: {
        title: localize('com_ui_learning_insights_funnels_title'),
        description: localize('com_ui_learning_insights_funnels_description'),
        pathsTitle: content.labels.pathsTitle,
        labsTitle: content.labels.labsTitle,
        startedLabel: localize('com_ui_learning_insights_started'),
        completedLabel: localize('com_ui_learning_completed'),
        completionRateLabel: localize('com_ui_learning_insights_completion_rate'),
        emptyLabel: localize('com_ui_learning_insights_no_data'),
      },
      knowledge: {
        title: localize('com_ui_learning_insights_knowledge_title'),
        description: localize('com_ui_learning_insights_knowledge_description'),
        attemptsLabel: localize('com_ui_learning_insights_attempts'),
        correctLabel: localize('com_ui_learning_correct'),
        incorrectLabel: localize('com_ui_learning_insights_incorrect'),
        accuracyLabel: localize('com_ui_learning_insights_accuracy'),
        checkBreakdownTitle: localize('com_ui_learning_insights_check_breakdown'),
        emptyLabel: localize('com_ui_learning_insights_no_data'),
      },
      help: {
        title: localize('com_ui_learning_insights_help_title'),
        description: localize('com_ui_learning_insights_help_description'),
        faqResultsOpenedLabel: localize('com_ui_learning_insights_faq_opened'),
        contextualNavigationsLabel: localize('com_ui_learning_insights_contextual_navigation'),
        contentBreakdownTitle: localize('com_ui_learning_insights_content_breakdown'),
        emptyLabel: localize('com_ui_learning_insights_no_data'),
      },
    }),
    [content.labels.labsTitle, content.labels.pathsTitle, localize],
  );
  const insightNames = useMemo(
    () => ({
      paths: Object.fromEntries(content.paths.map((path) => [path.id, path.title])),
      labs: Object.fromEntries(content.labs.map((lab) => [lab.id, lab.title])),
      knowledgeChecks: Object.fromEntries(
        content.knowledgeChecks.map((check) => [check.id, check.prompt]),
      ),
      helpItems: Object.fromEntries(
        faqContent.categories.flatMap((category) =>
          category.items.map((item) => [item.id, item.question]),
        ),
      ),
    }),
    [content.knowledgeChecks, content.labs, content.paths, faqContent.categories],
  );

  useEffect(() => {
    setPanelVisible(!isSmallScreen);
  }, [isSmallScreen]);

  useEffect(() => {
    if (
      didOfferTourRef.current ||
      !shouldOfferLearningHubTour({
        isHydrated,
        isSearching,
        startupConfigReady: startupConfig != null,
        location: {
          hash: location.hash,
          pathname: location.pathname,
          search: location.search,
        },
      })
    ) {
      return;
    }

    didOfferTourRef.current = offerTour('learning-hub');
  }, [
    isHydrated,
    isSearching,
    location.hash,
    location.pathname,
    location.search,
    offerTour,
    startupConfig,
  ]);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, location.search]);

  useEffect(() => {
    startedPathIdsRef.current = new Set(progress.startedPathIds);
    startedLabIdsRef.current = new Set(progress.startedLabIds);
    completedPathIdsRef.current = new Set(progress.completedPathIds);
  }, [progress.completedPathIds, progress.startedLabIds, progress.startedPathIds]);

  const trackLearningEvent = useCallback(
    (payload: TLearningEventRequest) => {
      void dataService
        .recordLearningEvent({
          ...payload,
          source: payload.source ?? 'learning_hub',
          locale: langcode,
        })
        .catch(() => undefined);
    },
    [langcode],
  );

  const trackLearningLifecycleEvent = useCallback(
    (payload: TLearningEventRequest) => {
      if (legacyLifecycleTrackingEnabled) {
        trackLearningEvent(payload);
      }
    },
    [legacyLifecycleTrackingEnabled, trackLearningEvent],
  );

  useEffect(() => {
    if (didTrackHubOpenedRef.current) {
      return;
    }
    didTrackHubOpenedRef.current = true;
    trackLearningEvent({ eventName: 'hub_opened' });
  }, [trackLearningEvent]);

  useEffect(() => {
    if (!isHydrated || !lifecycleTrackingReady) {
      handledRouteSelectionRef.current = null;
      return;
    }
    if (!selectedModule && !selectedLab) {
      handledRouteSelectionRef.current = null;
      return;
    }

    const plan = getLearningRouteSelectionPlan({
      isHydrated,
      selectedModule,
      selectedLab,
      handledSelectionKey: handledRouteSelectionRef.current,
      hasStartedLab: selectedLab ? startedLabIdsRef.current.has(selectedLab.id) : false,
    });
    if (!plan) {
      return;
    }
    handledRouteSelectionRef.current = plan.key;

    if (plan.kind === 'module') {
      recordVisit(plan.visit);
      trackLearningEvent(plan.event);
      return;
    }
    if (plan.shouldStartLab) {
      startedLabIdsRef.current.add(plan.id);
      startLab(plan.id);
      trackLearningLifecycleEvent({ eventName: 'lab_started', labId: plan.id });
      return;
    }
    recordVisit(plan.visit);
  }, [
    isHydrated,
    lifecycleTrackingReady,
    recordVisit,
    selectedLab,
    selectedModule,
    startLab,
    trackLearningEvent,
    trackLearningLifecycleEvent,
  ]);

  useEffect(() => {
    if (!isHydrated || !lifecycleTrackingReady || !hadStoredProgress || didTrackResumeRef.current) {
      return;
    }
    didTrackResumeRef.current = true;
    const completedModuleIds = new Set<string>(content.modules.map((module) => module.id));
    const completedLabIds = new Set<string>(content.labs.map((lab) => lab.id));
    const completedActivities =
      progress.completedModuleIds.filter((id) => completedModuleIds.has(id)).length +
      progress.completedLabIds.filter((id) => completedLabIds.has(id)).length;
    const totalActivities = content.modules.length + content.labs.length;
    trackLearningLifecycleEvent({
      eventName: 'progress_resumed',
      metadata: {
        completionPercent:
          totalActivities > 0 ? Math.round((completedActivities / totalActivities) * 100) : 0,
      },
    });
  }, [
    content.labs,
    content.modules,
    hadStoredProgress,
    isHydrated,
    lifecycleTrackingReady,
    progress.completedLabIds,
    progress.completedModuleIds,
    trackLearningLifecycleEvent,
  ]);

  const togglePanel = useCallback(() => {
    setPanelVisible((visible) => {
      const nextVisible = !visible;
      requestAnimationFrame(() => {
        if (nextVisible) {
          closePanelRef.current?.focus({ preventScroll: true });
          return;
        }
        openPanelRef.current?.focus({ preventScroll: true });
      });
      return nextVisible;
    });
  }, []);

  const closeMobilePanel = useCallback(() => {
    if (isSmallScreen) {
      setPanelVisible(false);
    }
  }, [isSmallScreen]);

  const navigateToSection = useCallback(
    (section: LearningHubSection) => {
      setSearchTerm('');
      recordVisit({ kind: getLearningSectionVisitKind(section) });
      navigate(getLearningSectionHref(section));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate, recordVisit],
  );

  const selectPath = useCallback(
    (path: LearningPath) => {
      setSearchTerm('');
      recordVisit({ kind: 'path', id: path.id });
      navigate(getPathHref(path.id));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate, recordVisit],
  );

  const selectModule = useCallback(
    (module: LearningModule, pathId?: string) => {
      setSearchTerm('');
      navigate(getModuleHref(module.id, pathId));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate],
  );

  const selectLab = useCallback(
    (lab: LearningLab, pathId?: string) => {
      setSearchTerm('');
      navigate(getLabHref(lab.id, pathId));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate],
  );

  const getPathNavContext = useCallback(
    (activity: LearningPathActivityRef): LearningPathNavContext | undefined => {
      if (!selectedPath) {
        return undefined;
      }
      const belongsToPath =
        activity.kind === 'module'
          ? (selectedPath.moduleIds as readonly string[]).includes(activity.id)
          : (selectedPath.labIds as readonly string[]).includes(activity.id);
      if (!belongsToPath) {
        return undefined;
      }

      const { previous, next } = getAdjacentPathActivities(selectedPath, activity);
      const toNavActivity = (
        ref: LearningPathActivityRef | null,
      ): LearningPathNavActivity | null => {
        if (ref == null) {
          return null;
        }
        const title =
          ref.kind === 'module'
            ? content.modules.find((module) => module.id === ref.id)?.title
            : content.labs.find((lab) => lab.id === ref.id)?.title;
        if (title == null) {
          return null;
        }
        const href =
          ref.kind === 'module'
            ? getModuleHref(ref.id, selectedPath.id)
            : getLabHref(ref.id, selectedPath.id);
        return { kind: ref.kind, title, href };
      };

      return {
        pathTitle: selectedPath.title,
        pathHref: getPathHref(selectedPath.id),
        previous: toNavActivity(previous),
        next: toNavActivity(next),
        pathComplete: hasCompletedPathActivities(selectedPath, progress),
      };
    },
    [content.labs, content.modules, progress, selectedPath],
  );

  const selectCapability = useCallback(
    (capability: LearningCapability) => {
      setSearchTerm('');
      navigate(getCapabilityHref(capability));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate],
  );

  const selectCategory = useCallback(
    (category: FAQCategory) => {
      setSearchTerm('');
      navigate(getFAQHref(category.id));
      closeMobilePanel();
    },
    [closeMobilePanel, navigate],
  );

  const selectFAQItem = useCallback(
    (itemId: string | null) => {
      if (!selectedCategory) {
        return;
      }
      if (itemId) {
        trackLearningEvent({
          eventName: 'contextual_help_navigation',
          helpId: itemId,
          source: 'faq',
          metadata: { entryPoint: 'support_category' },
        });
      }
      navigate(getFAQHref(selectedCategory.id, itemId ?? undefined), { replace: true });
    },
    [navigate, selectedCategory, trackLearningEvent],
  );

  const openHref = useCallback(
    (href: string) => {
      if (href === '#terms') {
        setShowTermsModal(true);
        return;
      }
      if (href === '#privacy') {
        setShowDataHandlingNotice(true);
        return;
      }
      if (href.startsWith('/')) {
        navigate(href);
        return;
      }
      window.open(href, '_blank', 'noopener,noreferrer');
    },
    [navigate],
  );

  const openResource = useCallback(
    (resource: LearningResourceLink) => {
      trackLearningEvent({
        eventName: 'resource_opened',
        moduleId: selectedModule?.id,
        audience: selectedModule?.audiences[0],
        metadata: { resourceId: resource.id },
      });
      openHref(resource.id === 'nova-terms' ? '#terms' : resource.href);
    },
    [openHref, selectedModule, trackLearningEvent],
  );

  const openSource = useCallback(
    (source: LearningSource) => {
      trackLearningEvent({
        eventName: 'resource_opened',
        moduleId: selectedModule?.id,
        metadata: { resourceId: source.id },
      });
      openHref(source.href);
    },
    [openHref, selectedModule?.id, trackLearningEvent],
  );

  const copyTemplate = useCallback(
    (module: LearningModule, template: LearningPromptTemplate) => {
      const didCopy = copy(template.template, { format: 'text/plain' });
      showToast({
        message: didCopy ? localize('com_ui_copied_to_clipboard') : localize('com_ui_error'),
        status: didCopy ? 'success' : 'error',
      });
      if (!didCopy) {
        return;
      }
      trackLearningEvent({
        eventName: 'template_copied',
        moduleId: module.id,
        audience: module.audiences[0],
        metadata: { templateId: template.id, branch: template.branch },
      });
    },
    [localize, showToast, trackLearningEvent],
  );

  const openPromptInNova = useCallback(
    (prompt: string) => {
      if (openNovaRouteInNewTab('/c/new', { focusChat: true, prefillText: prompt })) {
        return;
      }
      navigate('/c/new', { state: { focusChat: true, prefillText: prompt } });
    },
    [navigate],
  );

  const openRelatedRouteInNova = useCallback(
    (route: string) => {
      if (!openNovaRouteInNewTab(route)) {
        navigate(route);
      }
    },
    [navigate],
  );

  const tryTemplate = useCallback(
    (module: LearningModule, template: LearningPromptTemplate) => {
      trackLearningEvent({
        eventName: 'template_tried',
        moduleId: module.id,
        audience: module.audiences[0],
        metadata: { templateId: template.id, branch: template.branch },
      });
      openPromptInNova(template.template);
    },
    [openPromptInNova, trackLearningEvent],
  );

  const startSelectedPath = useCallback(
    (path: LearningPath) => {
      const isStarted = startedPathIdsRef.current.has(path.id);
      const isCompleted = completedPathIdsRef.current.has(path.id);
      if (!isStarted) {
        startedPathIdsRef.current.add(path.id);
        startPath(path.id);
        trackLearningLifecycleEvent({
          eventName: 'path_started',
          pathId: path.id,
          audience: path.audiences[0],
        });
      }

      if (isCompleted || !hasCompletedPathActivities(path, progress)) {
        return;
      }

      completedPathIdsRef.current.add(path.id);
      completePath(path.id);
      trackLearningLifecycleEvent({
        eventName: 'path_completed',
        pathId: path.id,
        audience: path.audiences[0],
      });
    },
    [completePath, progress, startPath, trackLearningLifecycleEvent],
  );

  const completeEligiblePaths = useCallback(
    (
      activity:
        | { kind: 'module'; id: LearningModule['id'] }
        | { kind: 'lab'; id: LearningLab['id'] },
    ) => {
      for (const path of content.paths) {
        if (!progress.startedPathIds.includes(path.id)) {
          continue;
        }
        if (completedPathIdsRef.current.has(path.id)) {
          continue;
        }
        const includesActivity =
          activity.kind === 'module'
            ? path.moduleIds.includes(activity.id)
            : path.labIds.includes(activity.id);
        if (!includesActivity) {
          continue;
        }
        const allModulesComplete = path.moduleIds.every(
          (id) =>
            (activity.kind === 'module' && id === activity.id) ||
            progress.completedModuleIds.includes(id),
        );
        const allLabsComplete = path.labIds.every(
          (id) =>
            (activity.kind === 'lab' && id === activity.id) ||
            progress.completedLabIds.includes(id),
        );
        if (!allModulesComplete || !allLabsComplete) {
          continue;
        }
        completedPathIdsRef.current.add(path.id);
        completePath(path.id);
        trackLearningLifecycleEvent({
          eventName: 'path_completed',
          pathId: path.id,
          audience: path.audiences[0],
        });
      }
    },
    [completePath, content.paths, progress, trackLearningLifecycleEvent],
  );

  const completeSelectedModule = useCallback(
    (module: LearningModule) => {
      completeModule(module.id);
      completeEligiblePaths({ kind: 'module', id: module.id });
      trackLearningLifecycleEvent({
        eventName: 'module_completed',
        moduleId: module.id,
        audience: module.audiences[0],
      });
    },
    [completeEligiblePaths, completeModule, trackLearningLifecycleEvent],
  );

  const completeSelectedLab = useCallback(
    (lab: LearningLab) => {
      if (!startedLabIdsRef.current.has(lab.id)) {
        startedLabIdsRef.current.add(lab.id);
        startLab(lab.id);
        trackLearningLifecycleEvent({ eventName: 'lab_started', labId: lab.id });
      }
      completeLab(lab.id);
      completeEligiblePaths({ kind: 'lab', id: lab.id });
      trackLearningLifecycleEvent({ eventName: 'lab_completed', labId: lab.id });
    },
    [completeEligiblePaths, completeLab, startLab, trackLearningLifecycleEvent],
  );

  const saveCheckResult = useCallback(
    (
      check: LearningKnowledgeCheck,
      result: { correctAnswers: number; totalQuestions: number; selectedChoiceIds: string[] },
      context: { moduleId?: string; labId?: string },
    ) => {
      saveKnowledgeCheck(
        check.id,
        result.selectedChoiceIds,
        result.correctAnswers,
        result.totalQuestions,
        context,
      );
      trackLearningLifecycleEvent({
        eventName: 'knowledge_check_result',
        knowledgeCheckId: check.id,
        moduleId: context.moduleId,
        labId: context.labId,
        result: result.correctAnswers === result.totalQuestions ? 'correct' : 'incorrect',
      });
    },
    [saveKnowledgeCheck, trackLearningLifecycleEvent],
  );

  const openSearchResult = useCallback(
    (result: LearningSearchResult) => {
      if (result.kind === 'faq') {
        trackLearningEvent({
          eventName: 'faq_result_opened',
          helpId: result.id,
          source: 'faq',
          metadata: { resultCount: searchResults.length, hadResults: searchResults.length > 0 },
        });
      }
      setSearchTerm('');
      openHref(result.href);
    },
    [openHref, searchResults.length, trackLearningEvent],
  );

  /* The quiet celebration: when a path completes during this session, one toast —
     the constellation is lit and the certificate is ready. No confetti. */
  const knownCompletedPathsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!isHydrated) {
      return;
    }
    if (knownCompletedPathsRef.current == null) {
      knownCompletedPathsRef.current = new Set(progress.completedPathIds);
      return;
    }
    const known = knownCompletedPathsRef.current;
    for (const pathId of progress.completedPathIds) {
      if (known.has(pathId)) {
        continue;
      }
      known.add(pathId);
      const completedPath = content.paths.find((path) => path.id === pathId);
      if (completedPath) {
        showToast({
          message: localize('com_ui_learning_constellation_complete', {
            title: completedPath.title,
          }),
          status: 'success',
        });
      }
    }
  }, [isHydrated, progress.completedPathIds, content.paths, showToast, localize]);

  const confirmResetProgress = useCallback(() => {
    if (!window.confirm(localize('com_ui_learning_reset_progress_confirm'))) {
      return;
    }
    resetProgress();
    trackLearningLifecycleEvent({ eventName: 'progress_reset' });
  }, [localize, resetProgress, trackLearningLifecycleEvent]);

  const renderContent = () => {
    if (isSearching) {
      return (
        <LearningSearchResults
          results={searchResults}
          searchTerm={searchTerm}
          onOpenResult={openSearchResult}
        />
      );
    }

    if (selectedModule) {
      return (
        <LearningHubModuleDetail
          module={selectedModule}
          content={content}
          progress={progress}
          pathNav={getPathNavContext({ kind: 'module', id: selectedModule.id })}
          onNavigateHref={(href) => navigate(href)}
          onGoToLanding={() => navigate(getLearningSectionHref('home'))}
          onCopyTemplate={copyTemplate}
          onTryTemplate={tryTemplate}
          onOpenResource={openResource}
          onOpenSource={openSource}
          onOpenRelatedRoute={openRelatedRouteInNova}
          onSelectLab={selectLab}
          onToggleChecklistItem={(item, legacyItems) =>
            toggleChecklistItem(selectedModule.id, item, legacyItems)
          }
          onKnowledgeCheckComplete={(check, result) =>
            saveCheckResult(check, result, { moduleId: selectedModule.id })
          }
          onComplete={() => completeSelectedModule(selectedModule)}
        />
      );
    }

    if (selectedLab) {
      const checks = selectedLab.knowledgeCheckIds
        .map((id) => content.knowledgeChecks.find((check) => check.id === id))
        .filter((check): check is LearningKnowledgeCheck => check != null);
      return (
        <LearningLabDetail
          lab={selectedLab}
          content={content}
          checks={checks}
          progress={progress}
          capabilityStatuses={capabilityStatuses}
          pathNav={getPathNavContext({ kind: 'lab', id: selectedLab.id })}
          onNavigateHref={(href) => navigate(href)}
          onGoBack={() => navigate(getLearningSectionHref('practice'))}
          onOpenInNova={openPromptInNova}
          onSelectModule={selectModule}
          onToggleStep={(step, legacySteps) => toggleLabStep(selectedLab.id, step, legacySteps)}
          onKnowledgeCheckComplete={(check, result) =>
            saveCheckResult(check, result, { labId: selectedLab.id })
          }
          onComplete={() => completeSelectedLab(selectedLab)}
        />
      );
    }

    if (activeSection === 'capabilities' && selectedCapability) {
      return (
        <LearningCapabilityDetail
          content={content}
          status={selectedCapability}
          onBack={() => navigate(getLearningSectionHref('capabilities'))}
          onSelectModule={selectModule}
          onSelectLab={selectLab}
          onContinueInChat={openPromptInNova}
          onOpenHref={openHref}
        />
      );
    }

    if (activeSection === 'paths') {
      if (
        selectedPath != null &&
        searchParams.get('view') === 'certificate' &&
        canViewLearningPathCertificate({
          isCompleted: progress.completedPathIds.includes(selectedPath.id),
          syncEnabled: learningProgressSyncEnabled,
          serverCompletedAt: pathCompletionDates[selectedPath.id] ?? null,
          serverContentVersion: pathCompletionVersions[selectedPath.id] ?? null,
          currentContentVersion: content.contentVersion,
        })
      ) {
        return (
          <LearningPathCertificate
            path={selectedPath}
            contentVersion={
              learningProgressSyncEnabled ? (pathCompletionVersions[selectedPath.id] ?? null) : null
            }
            learnerName={user?.name || user?.username || ''}
            completedAt={pathCompletionDates[selectedPath.id] ?? null}
            onBack={() => navigate(getPathHref(selectedPath.id))}
          />
        );
      }
      return (
        <LearningPathsView
          content={content}
          selectedPath={selectedPath}
          progress={progress}
          capabilityStatuses={capabilityStatuses}
          onBack={() => navigate(getLearningSectionHref('paths'))}
          onStartPath={startSelectedPath}
          canViewCertificate={canViewLearningPathCertificate({
            isCompleted:
              selectedPath != null && progress.completedPathIds.includes(selectedPath.id),
            syncEnabled: learningProgressSyncEnabled,
            serverCompletedAt:
              selectedPath == null ? null : (pathCompletionDates[selectedPath.id] ?? null),
            serverContentVersion:
              selectedPath == null ? null : (pathCompletionVersions[selectedPath.id] ?? null),
            currentContentVersion: content.contentVersion,
          })}
          onSelectPath={selectPath}
          onViewCertificate={(path) => navigate(`${getPathHref(path.id)}&view=certificate`)}
          onSelectModule={(module) => selectModule(module, selectedPath?.id)}
          onSelectLab={(lab) => selectLab(lab, selectedPath?.id)}
          onOpenHref={openHref}
        />
      );
    }

    if (activeSection === 'practice') {
      return (
        <LearningPracticeOverview
          content={content}
          progress={progress}
          capabilityStatuses={capabilityStatuses}
          onSelectLab={selectLab}
        />
      );
    }

    if (activeSection === 'capabilities') {
      return (
        <LearningCapabilitiesView
          content={content}
          statuses={capabilityStatuses}
          onSelectCapability={selectCapability}
        />
      );
    }

    if (activeSection === 'support') {
      return (
        <LearningSupportView
          content={faqContent}
          selectedCategory={selectedCategory}
          selectedItemId={selectedItemId}
          onSelectCategory={selectCategory}
          onGoToLanding={() => navigate(getLearningSectionHref('support'))}
          onItemOpen={selectFAQItem}
          learningContent={content}
          onOpenHref={openHref}
          onSelectModule={selectModule}
          onSelectLab={selectLab}
        />
      );
    }

    if (activeSection === 'updates') {
      return (
        <LearningUpdatesView
          content={content}
          onSelectModule={selectModule}
          onOpenHref={openHref}
        />
      );
    }

    if (activeSection === 'insights' && isAdmin) {
      return (
        <LearningInsightsView
          labels={insightLabels}
          names={insightNames}
          timeframeOptions={[
            { value: 7, label: localize('com_ui_learning_insights_7_days') },
            { value: 30, label: localize('com_ui_learning_insights_30_days') },
            { value: 90, label: localize('com_ui_learning_insights_90_days') },
          ]}
          sourceOptions={[
            { value: 'all', label: localize('com_ui_learning_insights_all_sources') },
            { value: 'learning_hub', label: localize('com_ui_learning_academy_title') },
            { value: 'faq', label: localize('com_ui_learning_nav_support') },
          ]}
          allSourcesValue="all"
          locale={langcode}
        />
      );
    }

    return (
      <LearningHubLanding
        content={content}
        progress={progress}
        achievements={achievements}
        capabilityStatuses={capabilityStatuses}
        onOpenHref={openHref}
        onSelectPath={selectPath}
        onSelectModule={selectModule}
        onSelectSection={navigateToSection}
        onOpenResource={openResource}
        onUpdatePreferences={updatePreferences}
        onResetProgress={confirmResetProgress}
      />
    );
  };

  return (
    <div
      data-tour-anchor="learning-hub"
      className="fixed inset-0 flex flex-col overflow-clip bg-surface-primary"
    >
      <DashboardHeader
        title={localize('com_ui_learning_academy_title')}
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

      <div
        data-tour-anchor="learning-search-safety"
        className="border-b border-border-light px-4 py-3 lg:px-5"
      >
        <div className="mx-auto w-full max-w-5xl">
          <LearningHubSearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder={content.labels.searchPlaceholder}
            resultCount={searchResults.length}
            onOpenFirstResult={() => {
              const firstResult = searchResults[0];
              if (firstResult) {
                openSearchResult(firstResult);
              }
            }}
          />
          <details className="mt-2 text-xs text-text-secondary">
            <summary className="w-fit cursor-pointer rounded font-medium hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy">
              {localize('com_ui_learning_safety_and_classification')}
            </summary>
            <p className="mt-2 max-w-4xl leading-5">{content.disclaimer}</p>
          </details>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {isSmallScreen && panelVisible && (
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/40"
            onClick={togglePanel}
            aria-label={localize('com_nav_toggle_sidebar')}
          />
        )}

        {(!isSmallScreen || panelVisible) && (
          <div
            role={isSmallScreen ? 'dialog' : undefined}
            aria-modal={isSmallScreen ? true : undefined}
            aria-label={isSmallScreen ? localize('com_nav_toggle_sidebar') : undefined}
            onKeyDown={
              isSmallScreen
                ? (event) => {
                    if (event.key === 'Escape') {
                      togglePanel();
                    }
                  }
                : undefined
            }
            className={cn(
              'shrink-0 bg-surface-primary transition-transform duration-200 ease-out',
              isSmallScreen && 'fixed inset-y-0 left-0 z-50 shadow-2xl',
            )}
          >
            <LearningHubNav
              activeSection={activeSection}
              onSelectSection={navigateToSection}
              onClose={isSmallScreen ? togglePanel : undefined}
              closePanelRef={closePanelRef}
              contentVersion={content.contentVersion}
              showInsights={isAdmin}
            />
          </div>
        )}

        <main
          ref={mainRef}
          data-learning-scroll-container
          className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 lg:px-7"
          tabIndex={-1}
        >
          {renderContent()}
        </main>
      </div>

      <TermsAndConditionsModal
        open={showTermsModal}
        onOpenChange={setShowTermsModal}
        isTermsAcceptance={false}
      />
      <DataHandlingNoticeModal
        open={showDataHandlingNotice}
        onOpenChange={setShowDataHandlingNotice}
      />
    </div>
  );
}
