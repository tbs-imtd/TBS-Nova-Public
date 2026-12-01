import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMediaQuery } from '@librechat/client';
import { Permissions, PermissionTypes, isAssistantsEndpoint } from 'librechat-data-provider';
import { useRecoilState, useRecoilValue } from 'recoil';

import type { ReactNode } from 'react';
import type {
  TOnboardingTourOutcome,
  TOnboardingTourRollout,
  TOnboardingTourState,
} from 'librechat-data-provider';
import type {
  GuidedTourAvailability,
  GuidedTourCatalogItem,
  GuidedTourDefinition,
  GuidedTourId,
} from './registry';
import { useAgentCapabilities, useGetAgentsConfig, useHasAccess } from '~/hooks';
import {
  useAcknowledgeOnboardingTourMutation,
  useGetStartupConfig,
  useOnboardingTourStateQuery,
} from '~/data-provider';
import { requestActivePanel } from '~/Providers/ActivePanelContext';
import store from '~/store';
import GuidedTourInvitation from './GuidedTourInvitation';
import GuidedToursDialog from './GuidedToursDialog';
import OnboardingTour from './OnboardingTour';
import TourWelcomeDialog from './TourWelcomeDialog';
import { getGuidedTourDefinition, guidedTourRegistry } from './registry';
import {
  getRequiredTourTargets,
  isElementRendered,
  isElementVisible,
  isTourTargetVisible,
} from './tourSteps';

export type TourRequestSource = 'contextual' | 'help' | 'learning-hub' | 'settings';

interface OnboardingTourContextValue {
  activeCoachmarkId: GuidedTourId | null;
  acknowledgeCoachmark: (tourId: GuidedTourId, outcome: TOnboardingTourOutcome) => void;
  canReplay: boolean;
  catalog: GuidedTourCatalogItem[];
  isBlockingIntros: boolean;
  isComposerMenuTourOpen: boolean;
  offerTour: (tourId: GuidedTourId) => boolean;
  openLibrary: (source?: TourRequestSource) => void;
  requestTour: (tourId: GuidedTourId, source?: TourRequestSource) => void;
  setTourAvailability: (tourId: GuidedTourId, availability: GuidedTourAvailability | null) => void;
}

interface OnboardingTourProviderProps {
  children: ReactNode;
  isAuthenticated: boolean;
  isStartupReady: boolean;
}

type TourLaunch = { kind: 'auto' } | { kind: 'manual'; source: TourRequestSource };
type TourPhase = 'preparing' | 'preparingTour' | 'running' | 'welcome';
type TourSession =
  | { phase: 'idle' }
  | {
      config: TOnboardingTourRollout;
      definition: GuidedTourDefinition;
      launch: TourLaunch;
      phase: TourPhase;
      sessionId: number;
    };

const IDLE_SESSION: TourSession = { phase: 'idle' };
const GLOBAL_TOUR_ID: GuidedTourId = 'nova-primary';
const PREPARATION_TIMEOUT_MS = 4000;
const PREPARATION_POLL_INTERVAL_MS = 50;
const MANUAL_NAVIGATION_TIMEOUT_MS = 4000;
const BLOCKING_SURFACE_SELECTOR = '[role="dialog"], .account-settings-popover';
const UNSAFE_RELEASE_INVITATION_ROUTES = [
  /^\/agents\/new\/?$/,
  /^\/agents\/[^/]+\/edit\/?$/,
  /^\/prompts\/[^/]+\/?$/,
  /^\/skills\/new\/?$/,
  /^\/skills\/[^/]+\/edit\/?$/,
];

interface TourPreparationStatus {
  blockersClosed: boolean;
  targetsReady: boolean;
}

const unavailableContext: OnboardingTourContextValue = {
  activeCoachmarkId: null,
  acknowledgeCoachmark: () => undefined,
  canReplay: false,
  catalog: [],
  isBlockingIntros: false,
  isComposerMenuTourOpen: false,
  offerTour: () => false,
  openLibrary: () => undefined,
  requestTour: () => undefined,
  setTourAvailability: () => undefined,
};

const OnboardingTourContext = createContext<OnboardingTourContextValue>(unavailableContext);

const resetTourScrollPosition = (): void => {
  const scrollingElement = document.scrollingElement ?? document.documentElement;
  scrollingElement.scrollTop = 0;
  scrollingElement.scrollLeft = 0;
};

const releaseFocusBeforeModal = (): void => {
  if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
    document.activeElement.blur();
  }
};

const getRequiredTargets = (targetsOrVeryShortHeight: string[] | boolean): string[] =>
  typeof targetsOrVeryShortHeight === 'boolean'
    ? getRequiredTourTargets(targetsOrVeryShortHeight)
    : targetsOrVeryShortHeight;

export const areTourTargetsReady = (targetsOrVeryShortHeight: string[] | boolean): boolean =>
  getRequiredTargets(targetsOrVeryShortHeight).every(isTourTargetVisible);

const areTourTargetsRendered = (targets: string[]): boolean =>
  targets.every((selector) => {
    const elements = document.querySelectorAll<HTMLElement>(selector);
    return elements.length === 1 && isElementRendered(elements[0]);
  });

export const areBlockingTourSurfacesClosed = (): boolean =>
  Array.from(document.querySelectorAll<HTMLElement>(BLOCKING_SURFACE_SELECTOR)).every((element) =>
    element.getAttribute('role') === 'dialog'
      ? !isElementRendered(element)
      : !isElementVisible(element),
  );

export const isReleaseInvitationRouteSafe = (pathname: string): boolean =>
  UNSAFE_RELEASE_INVITATION_ROUTES.every((pattern) => !pattern.test(pathname));

export const getTourPreparationStatus = (
  targetsOrVeryShortHeight: string[] | boolean,
  targetReadiness: 'rendered' | 'visible' = 'visible',
): TourPreparationStatus => ({
  blockersClosed: areBlockingTourSurfacesClosed(),
  targetsReady:
    targetReadiness === 'rendered'
      ? areTourTargetsRendered(getRequiredTargets(targetsOrVeryShortHeight))
      : areTourTargetsReady(targetsOrVeryShortHeight),
});

export const waitForTourPreparation = (
  signal: AbortSignal,
  targetsOrVeryShortHeight: string[] | boolean,
  timeoutMs = PREPARATION_TIMEOUT_MS,
  targetReadiness: 'rendered' | 'visible' = 'visible',
): Promise<TourPreparationStatus> => {
  const initialStatus = getTourPreparationStatus(targetsOrVeryShortHeight, targetReadiness);
  if (signal.aborted || (initialStatus.blockersClosed && initialStatus.targetsReady)) {
    return Promise.resolve(initialStatus);
  }

  return new Promise((resolve) => {
    let settled = false;
    let status = initialStatus;

    const settle = () => {
      if (settled) {
        return;
      }

      settled = true;
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
      observer.disconnect();
      signal.removeEventListener('abort', handleAbort);
      resolve(status);
    };

    const check = () => {
      status = getTourPreparationStatus(targetsOrVeryShortHeight, targetReadiness);
      if (status.blockersClosed && status.targetsReady) {
        settle();
      }
    };
    const handleAbort = () => settle();
    const observer = new MutationObserver(check);
    const intervalId = window.setInterval(check, PREPARATION_POLL_INTERVAL_MS);
    const timeoutId = window.setTimeout(() => {
      status = getTourPreparationStatus(targetsOrVeryShortHeight, targetReadiness);
      settle();
    }, timeoutMs);

    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true,
      });
    }
    signal.addEventListener('abort', handleAbort, { once: true });
  });
};

const receiptIsCompleted = (state: TOnboardingTourState): boolean =>
  state.receipt?.outcome === 'completed' || state.receipt?.completedAt != null;

export const useOnboardingTour = (): OnboardingTourContextValue =>
  useContext(OnboardingTourContext);

export function OnboardingTourProvider({
  children,
  isAuthenticated,
  isStartupReady,
}: OnboardingTourProviderProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const compactHeight = useMediaQuery('(max-height: 720px)');
  const veryShortHeight = useMediaQuery('(max-height: 575px)');
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [sidebarExpanded, setSidebarExpanded] = useRecoilState(store.sidebarExpanded);
  const memoryWizardOpen = useRecoilValue(store.memoryWizardState.show);
  const atCommandEnabled = useRecoilValue(store.atCommand);
  const slashCommandEnabled = useRecoilValue(store.slashCommand);
  const dollarCommandEnabled = useRecoilValue(store.dollarCommand);
  const currentEndpoint = useRecoilValue(store.effectiveEndpointByIndex(0));
  const startupConfigQuery = useGetStartupConfig();
  const startupConfig = startupConfigQuery.data;
  const canCreateAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const canUsePrompts = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.USE,
  });
  const canUseSkills = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const { agentsConfig } = useGetAgentsConfig();
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const tourQuery = useOnboardingTourStateQuery({ enabled: isAuthenticated });
  const { mutate: acknowledgeTour } = useAcknowledgeOnboardingTourMutation();
  const [session, setSession] = useState<TourSession>(IDLE_SESSION);
  const [invitationId, setInvitationId] = useState<GuidedTourId | null>(null);
  const [activeCoachmarkId, setActiveCoachmarkId] = useState<GuidedTourId | null>(null);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [pendingLibraryTourId, setPendingLibraryTourId] = useState<GuidedTourId | null>(null);
  const [isComposerMenuTourOpen, setIsComposerMenuTourOpen] = useState(false);
  const [releaseInvitationRetry, retryReleaseInvitation] = useState(0);
  const [availabilityById, setAvailabilityById] = useState<
    Partial<Record<GuidedTourId, GuidedTourAvailability>>
  >({});
  const sessionRef = useRef<TourSession>(IDLE_SESSION);
  const nextSessionIdRef = useRef(0);
  const automaticInvitationConsumedRef = useRef(false);
  const finalizedRef = useRef(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const returnLocationRef = useRef<string | null>(null);
  const returnSidebarExpandedRef = useRef<boolean | null>(null);
  const latestLocationRef = useRef(location);

  useEffect(() => {
    latestLocationRef.current = location;
  }, [location]);

  const isDesktopViewport =
    isDesktop || (typeof window !== 'undefined' && window.innerWidth >= 1024);
  const configuredStates = useMemo(
    () => (tourQuery.isSuccess ? (tourQuery.data?.tours ?? []) : []),
    [tourQuery.data?.tours, tourQuery.isSuccess],
  );
  const stateById = useMemo(
    () => new Map(configuredStates.map((state) => [state.config.tourId, state])),
    [configuredStates],
  );
  const globalState = stateById.get(GLOBAL_TOUR_ID);
  const globalDefinition = getGuidedTourDefinition(GLOBAL_TOUR_ID);
  const releaseInvitationRouteSafe = isReleaseInvitationRouteSafe(location.pathname);
  const deepResearchEnabled = startupConfig?.deepResearch?.enabled === true;
  const protectedBResearchEnabled = startupConfig?.protectedBResearch?.enabled === true;
  const capabilityAvailabilityById = useMemo<Partial<Record<GuidedTourId, GuidedTourAvailability>>>(
    () => ({
      'agent-builder': canCreateAgents
        ? { available: true }
        : {
            available: false,
            reasonKey: 'com_ui_tour_agent_builder_unavailable_permission',
          },
      'skills-library':
        canUseSkills && skillsEnabled
          ? { available: true }
          : {
              available: false,
              reasonKey: 'com_ui_tour_skills_unavailable',
            },
      'deep-research-setup': deepResearchEnabled
        ? { available: true }
        : {
            available: false,
            reasonKey: 'com_ui_tour_library_not_enabled',
          },
      'source-analysis-setup': protectedBResearchEnabled
        ? { available: true }
        : {
            available: false,
            reasonKey: 'com_ui_tour_library_not_enabled',
          },
      'composer-slash':
        canUsePrompts && slashCommandEnabled
          ? { available: true }
          : {
              available: false,
              reasonKey: 'com_ui_tour_composer_slash_unavailable',
            },
      'composer-at': atCommandEnabled
        ? { available: true }
        : {
            available: false,
            reasonKey: 'com_ui_tour_composer_at_unavailable',
          },
      'composer-dollar':
        canUseSkills &&
        skillsEnabled &&
        dollarCommandEnabled &&
        !isAssistantsEndpoint(currentEndpoint)
          ? { available: true }
          : {
              available: false,
              reasonKey: isAssistantsEndpoint(currentEndpoint)
                ? 'com_ui_tour_composer_dollar_context_unavailable'
                : 'com_ui_tour_composer_dollar_unavailable',
            },
    }),
    [
      atCommandEnabled,
      canCreateAgents,
      canUsePrompts,
      canUseSkills,
      currentEndpoint,
      deepResearchEnabled,
      dollarCommandEnabled,
      protectedBResearchEnabled,
      skillsEnabled,
      slashCommandEnabled,
    ],
  );

  const catalog = useMemo<GuidedTourCatalogItem[]>(
    () =>
      Array.from(guidedTourRegistry.values()).map((definition) => {
        const state = stateById.get(definition.id);
        const capabilityAvailability = capabilityAvailabilityById[definition.id];
        const reportedAvailability = availabilityById[definition.id];
        const routeAllowsContext = !definition.contextualOnly || definition.matchesRoute(location);
        const available =
          routeAllowsContext &&
          capabilityAvailability?.available !== false &&
          (reportedAvailability?.available ?? definition.contextualOnly !== true);
        let reasonKey = reportedAvailability?.reasonKey;
        if (!routeAllowsContext) {
          reasonKey = 'com_ui_tour_library_context_required';
        } else if (capabilityAvailability?.available === false) {
          reasonKey = capabilityAvailability.reasonKey;
        }

        return {
          definition,
          availability: available
            ? { available: true }
            : {
                available: false,
                reasonKey:
                  reasonKey ??
                  definition.contextualReasonKey ??
                  'com_ui_tour_library_context_required',
              },
          completed: state ? receiptIsCompleted(state) : false,
          dismissed: state?.receipt?.outcome === 'dismissed' && !receiptIsCompleted(state),
          enabled: state != null,
          replayAllowed: state?.config.allowReplay === true,
          version: state?.config.version,
        };
      }),
    [availabilityById, capabilityAvailabilityById, location, stateById],
  );
  const catalogById = useMemo(
    () => new Map(catalog.map((item) => [item.definition.id, item])),
    [catalog],
  );
  const canReplay =
    isAuthenticated &&
    isDesktopViewport &&
    tourQuery.isSuccess &&
    configuredStates.some(
      (state) => state.config.allowReplay && getGuidedTourDefinition(state.config.tourId) != null,
    );

  const transition = useCallback((nextSession: TourSession) => {
    sessionRef.current = nextSession;
    setSession(nextSession);
  }, []);

  const captureFocus = useCallback(() => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const restoreFocus = useCallback((launch: TourLaunch) => {
    const returnTarget = returnFocusRef.current;
    returnFocusRef.current = null;

    window.requestAnimationFrame(() => {
      if (
        returnTarget &&
        returnTarget !== document.body &&
        returnTarget.isConnected &&
        isElementVisible(returnTarget)
      ) {
        returnTarget.focus({ preventScroll: true });
        return;
      }

      const fallbackSelector =
        launch.kind === 'manual' && launch.source === 'help'
          ? '[data-tour-anchor="help"]'
          : '#app-main-content';
      document.querySelector<HTMLElement>(fallbackSelector)?.focus({ preventScroll: true });
    });
  }, []);

  const restoreSessionLocation = useCallback(
    (current: Exclude<TourSession, { phase: 'idle' }>) => {
      const returnLocation = returnLocationRef.current;
      returnLocationRef.current = null;
      const latestLocation = latestLocationRef.current;

      if (
        current.definition.id !== 'agent-builder' ||
        !returnLocation?.startsWith('/agents/new') ||
        latestLocation.pathname !== '/agents/new'
      ) {
        return;
      }

      navigate(returnLocation, { replace: true });
    },
    [navigate],
  );

  const restoreSidebar = useCallback(() => {
    const previousExpanded = returnSidebarExpandedRef.current;
    returnSidebarExpandedRef.current = null;
    if (previousExpanded != null) {
      setSidebarExpanded(previousExpanded);
    }
  }, [setSidebarExpanded]);

  const clearEphemeralSurfaces = useCallback(() => {
    setActiveCoachmarkId(null);
    setInvitationId(null);
    setIsComposerMenuTourOpen(false);
  }, []);

  const abandonPreparation = useCallback(() => {
    const current = sessionRef.current;
    if (current.phase !== 'preparing' && current.phase !== 'preparingTour') {
      return;
    }

    clearEphemeralSurfaces();
    transition(IDLE_SESSION);
    restoreSessionLocation(current);
    restoreSidebar();
    restoreFocus(current.launch);
  }, [clearEphemeralSurfaces, restoreFocus, restoreSessionLocation, restoreSidebar, transition]);

  const abortSession = useCallback(
    (shouldRestoreFocus = true) => {
      const current = sessionRef.current;
      if (current.phase === 'idle') {
        return;
      }

      clearEphemeralSurfaces();
      transition(IDLE_SESSION);
      restoreSessionLocation(current);
      restoreSidebar();
      if (shouldRestoreFocus) {
        restoreFocus(current.launch);
        return;
      }
      returnFocusRef.current = null;
    },
    [clearEphemeralSurfaces, restoreFocus, restoreSessionLocation, restoreSidebar, transition],
  );

  const acknowledge = useCallback(
    (config: TOnboardingTourRollout, outcome: TOnboardingTourOutcome) => {
      acknowledgeTour({
        tourId: config.tourId,
        version: config.version,
        outcome,
      });
    },
    [acknowledgeTour],
  );

  const finishSession = useCallback(
    (outcome: TOnboardingTourOutcome) => {
      const current = sessionRef.current;
      if (current.phase === 'idle' || finalizedRef.current) {
        return;
      }

      finalizedRef.current = true;
      clearEphemeralSurfaces();
      transition(IDLE_SESSION);
      acknowledge(current.config, outcome);
      restoreSessionLocation(current);
      restoreSidebar();
      restoreFocus(current.launch);
    },
    [
      acknowledge,
      clearEphemeralSurfaces,
      restoreFocus,
      restoreSessionLocation,
      restoreSidebar,
      transition,
    ],
  );

  const beginPreparation = useCallback(
    (config: TOnboardingTourRollout, definition: GuidedTourDefinition, launch: TourLaunch) => {
      captureFocus();
      returnLocationRef.current = `${location.pathname}${location.search}${location.hash}`;
      if (definition.launchMode === 'first-login') {
        resetTourScrollPosition();
      }
      clearEphemeralSurfaces();
      finalizedRef.current = false;
      nextSessionIdRef.current += 1;
      transition({
        config,
        definition,
        launch,
        phase: 'preparing',
        sessionId: nextSessionIdRef.current,
      });
    },
    [captureFocus, clearEphemeralSurfaces, location, transition],
  );

  const beginReleaseInvitation = useCallback(
    (config: TOnboardingTourRollout, definition: GuidedTourDefinition) => {
      captureFocus();
      returnLocationRef.current = `${location.pathname}${location.search}${location.hash}`;
      if (definition.matchesRoute(location)) {
        resetTourScrollPosition();
      }
      clearEphemeralSurfaces();
      finalizedRef.current = false;
      nextSessionIdRef.current += 1;
      releaseFocusBeforeModal();
      transition({
        config,
        definition,
        launch: { kind: 'auto' },
        phase: 'welcome',
        sessionId: nextSessionIdRef.current,
      });
    },
    [captureFocus, clearEphemeralSurfaces, location, transition],
  );

  const requestTour = useCallback(
    (tourId: GuidedTourId, source: TourRequestSource = 'help') => {
      const state = stateById.get(tourId);
      const definition = getGuidedTourDefinition(tourId);
      const catalogItem = catalogById.get(tourId);

      if (
        !isAuthenticated ||
        !isDesktopViewport ||
        !isStartupReady ||
        !tourQuery.isSuccess ||
        !state?.config.allowReplay ||
        !definition ||
        catalogItem?.availability.available !== true ||
        catalogItem.replayAllowed !== true ||
        sessionRef.current.phase !== 'idle'
      ) {
        return;
      }

      automaticInvitationConsumedRef.current = true;
      setIsLibraryOpen(false);

      if (definition.launchMode === 'inline' && source === 'contextual') {
        setActiveCoachmarkId(tourId);
        return;
      }

      const requiresNavigation = !definition.matchesRoute(location) && definition.entryPath != null;
      const requiresExpandedPanel = definition.entryPanel != null;
      returnSidebarExpandedRef.current =
        requiresNavigation || requiresExpandedPanel ? sidebarExpanded : null;
      if (definition.entryPanel) {
        requestActivePanel(definition.entryPanel);
        if (!sidebarExpanded) {
          setSidebarExpanded(true);
        }
      } else if (requiresNavigation && sidebarExpanded) {
        setSidebarExpanded(false);
      }
      beginPreparation(state.config, definition, { kind: 'manual', source });
      if (definition.entryPath && (requiresNavigation || definition.setup)) {
        navigate(definition.entryPath, {
          ...(definition.setup ? { state: { guidedTourSetup: definition.setup } } : {}),
          replace: definition.setup != null,
        });
      }
    },
    [
      beginPreparation,
      isAuthenticated,
      isDesktopViewport,
      isStartupReady,
      location,
      navigate,
      setSidebarExpanded,
      sidebarExpanded,
      catalogById,
      stateById,
      tourQuery.isSuccess,
    ],
  );

  const offerTour = useCallback(
    (tourId: GuidedTourId): boolean => {
      const state = stateById.get(tourId);
      const definition = getGuidedTourDefinition(tourId);
      const catalogItem = catalogById.get(tourId);
      if (
        !isAuthenticated ||
        !isDesktopViewport ||
        !isStartupReady ||
        !tourQuery.isSuccess ||
        memoryWizardOpen
      ) {
        return false;
      }

      if (!state || !definition || !catalogItem) {
        return true;
      }

      if (!definition.matchesRoute(location) || !catalogItem.availability.available) {
        return false;
      }

      if (
        definition.launchMode === 'first-login' ||
        !state.config.autoStart ||
        !state.shouldAutoStart ||
        state.receipt != null ||
        automaticInvitationConsumedRef.current ||
        session.phase !== 'idle' ||
        isLibraryOpen ||
        invitationId != null ||
        activeCoachmarkId != null
      ) {
        return true;
      }

      setAvailabilityById((current) => ({
        ...current,
        [tourId]: { available: true },
      }));
      automaticInvitationConsumedRef.current = true;
      if (definition.launchMode === 'inline') {
        setActiveCoachmarkId(tourId);
        return true;
      }
      setInvitationId(tourId);
      return true;
    },
    [
      activeCoachmarkId,
      catalogById,
      invitationId,
      isAuthenticated,
      isDesktopViewport,
      isLibraryOpen,
      isStartupReady,
      location,
      memoryWizardOpen,
      session.phase,
      stateById,
      tourQuery.isSuccess,
    ],
  );

  const acknowledgeCoachmark = useCallback(
    (tourId: GuidedTourId, outcome: TOnboardingTourOutcome) => {
      const state = stateById.get(tourId);
      if (!state || activeCoachmarkId !== tourId) {
        return;
      }

      setActiveCoachmarkId(null);
      acknowledge(state.config, outcome);
    },
    [acknowledge, activeCoachmarkId, stateById],
  );

  const setTourAvailability = useCallback(
    (tourId: GuidedTourId, availability: GuidedTourAvailability | null) => {
      setAvailabilityById((current) => {
        if (availability) {
          return { ...current, [tourId]: availability };
        }

        const next = { ...current };
        delete next[tourId];
        return next;
      });
    },
    [],
  );

  const openLibrary = useCallback(
    (_source: TourRequestSource = 'help') => {
      if (!canReplay || sessionRef.current.phase !== 'idle') {
        return;
      }

      automaticInvitationConsumedRef.current = true;
      setInvitationId(null);
      setActiveCoachmarkId(null);
      setIsLibraryOpen(true);
    },
    [canReplay],
  );

  const startLibraryTour = useCallback((tourId: GuidedTourId) => {
    setPendingLibraryTourId(tourId);
    setIsLibraryOpen(false);
  }, []);

  useEffect(() => {
    if (isLibraryOpen || !pendingLibraryTourId) {
      return;
    }

    const tourId = pendingLibraryTourId;
    setPendingLibraryTourId(null);
    requestTour(tourId, 'help');
  }, [isLibraryOpen, pendingLibraryTourId, requestTour]);

  useEffect(() => {
    const blockersClosed = areBlockingTourSurfacesClosed();
    const shouldAutoStart =
      session.phase === 'idle' &&
      !automaticInvitationConsumedRef.current &&
      isAuthenticated &&
      isDesktopViewport &&
      isStartupReady &&
      !memoryWizardOpen &&
      blockersClosed &&
      releaseInvitationRouteSafe &&
      tourQuery.isSuccess &&
      globalState?.config.autoStart === true &&
      globalState.shouldAutoStart === true;

    if (!shouldAutoStart || !globalState || !globalDefinition) {
      return;
    }

    automaticInvitationConsumedRef.current = true;
    beginReleaseInvitation(globalState.config, globalDefinition);
  }, [
    beginReleaseInvitation,
    globalDefinition,
    globalState,
    isAuthenticated,
    isDesktopViewport,
    isStartupReady,
    memoryWizardOpen,
    releaseInvitationRetry,
    releaseInvitationRouteSafe,
    session.phase,
    tourQuery.isSuccess,
  ]);

  useEffect(() => {
    const shouldWaitForBlockingSurface =
      session.phase === 'idle' &&
      !automaticInvitationConsumedRef.current &&
      isAuthenticated &&
      isDesktopViewport &&
      isStartupReady &&
      !memoryWizardOpen &&
      releaseInvitationRouteSafe &&
      tourQuery.isSuccess &&
      globalState?.config.autoStart === true &&
      globalState.shouldAutoStart === true &&
      !areBlockingTourSurfacesClosed();

    if (!shouldWaitForBlockingSurface) {
      return;
    }

    const observer = new MutationObserver(() => {
      if (!areBlockingTourSurfacesClosed()) {
        return;
      }
      observer.disconnect();
      retryReleaseInvitation((current) => current + 1);
    });
    observer.observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true,
    });

    return () => observer.disconnect();
  }, [
    globalState,
    isAuthenticated,
    isDesktopViewport,
    isStartupReady,
    memoryWizardOpen,
    releaseInvitationRouteSafe,
    session.phase,
    tourQuery.isSuccess,
  ]);

  useEffect(() => {
    if (
      (session.phase !== 'preparing' && session.phase !== 'preparingTour') ||
      !isAuthenticated ||
      !isDesktopViewport ||
      !isStartupReady ||
      memoryWizardOpen ||
      !session.definition.matchesRoute(location)
    ) {
      return;
    }

    const abortController = new AbortController();
    const expectedSessionId = session.sessionId;
    const requiredTargets = session.definition.getRequiredTargets({
      compactHeight,
      veryShortHeight,
    });

    void waitForTourPreparation(
      abortController.signal,
      requiredTargets,
      PREPARATION_TIMEOUT_MS,
      session.definition.targetReadiness,
    ).then((status) => {
      const current = sessionRef.current;
      if (
        abortController.signal.aborted ||
        (current.phase !== 'preparing' && current.phase !== 'preparingTour') ||
        current.sessionId !== expectedSessionId
      ) {
        return;
      }

      if (!status.blockersClosed || !status.targetsReady) {
        abandonPreparation();
        return;
      }

      const nextPhase =
        current.phase === 'preparingTour' || current.launch.kind === 'manual'
          ? 'running'
          : 'welcome';

      if (nextPhase === 'welcome') {
        releaseFocusBeforeModal();
      }

      transition({ ...current, phase: nextPhase });
    });

    return () => abortController.abort();
  }, [
    abandonPreparation,
    compactHeight,
    isAuthenticated,
    isDesktopViewport,
    isStartupReady,
    location,
    memoryWizardOpen,
    session,
    transition,
    veryShortHeight,
  ]);

  useEffect(() => {
    if (
      (session.phase !== 'preparing' && session.phase !== 'preparingTour') ||
      session.definition.matchesRoute(location)
    ) {
      return;
    }

    const timeoutId = window.setTimeout(abandonPreparation, MANUAL_NAVIGATION_TIMEOUT_MS);
    return () => window.clearTimeout(timeoutId);
  }, [abandonPreparation, location, session]);

  useEffect(() => {
    if (session.phase === 'idle') {
      return;
    }

    if (!isAuthenticated || !isDesktopViewport || !isStartupReady) {
      abortSession();
      return;
    }

    if (memoryWizardOpen) {
      abortSession(false);
      return;
    }

    if (
      !session.definition.matchesRoute(location) &&
      session.phase !== 'preparing' &&
      session.phase !== 'preparingTour' &&
      session.phase !== 'welcome'
    ) {
      abortSession();
    }
  }, [
    abortSession,
    isAuthenticated,
    isDesktopViewport,
    isStartupReady,
    location,
    memoryWizardOpen,
    session,
  ]);

  useEffect(() => {
    if (invitationId) {
      const item = catalogById.get(invitationId);
      if (!item?.definition.matchesRoute(location) || !item.availability.available) {
        setInvitationId(null);
      }
    }

    if (activeCoachmarkId) {
      const item = catalogById.get(activeCoachmarkId);
      if (!item?.definition.matchesRoute(location) || !item.availability.available) {
        setActiveCoachmarkId(null);
      }
    }
  }, [activeCoachmarkId, catalogById, invitationId, location]);

  useEffect(() => {
    if (!memoryWizardOpen) {
      return;
    }

    setInvitationId(null);
    setActiveCoachmarkId(null);
    setIsLibraryOpen(false);
  }, [memoryWizardOpen]);

  const startTour = useCallback(() => {
    const current = sessionRef.current;
    if (current.phase !== 'welcome') {
      return;
    }

    const requiresNavigation =
      !current.definition.matchesRoute(location) && current.definition.entryPath != null;
    returnSidebarExpandedRef.current = requiresNavigation ? sidebarExpanded : null;
    if (requiresNavigation && sidebarExpanded) {
      setSidebarExpanded(false);
    }

    resetTourScrollPosition();
    transition({ ...current, phase: 'preparingTour' });
    if (requiresNavigation && current.definition.entryPath) {
      navigate(current.definition.entryPath);
    }
  }, [location, navigate, setSidebarExpanded, sidebarExpanded, transition]);

  const dismissInvitation = useCallback(() => {
    if (!invitationId) {
      return;
    }

    const state = stateById.get(invitationId);
    setInvitationId(null);
    if (state) {
      acknowledge(state.config, 'dismissed');
    }
  }, [acknowledge, invitationId, stateById]);

  const startInvitation = useCallback(() => {
    if (!invitationId) {
      return;
    }

    const tourId = invitationId;
    const state = stateById.get(tourId);
    const definition = getGuidedTourDefinition(tourId);
    const item = catalogById.get(tourId);
    setInvitationId(null);
    if (
      !state ||
      !definition ||
      state.receipt != null ||
      !state.config.autoStart ||
      !state.shouldAutoStart ||
      !item?.availability.available ||
      !definition.matchesRoute(location) ||
      !isAuthenticated ||
      !isDesktopViewport ||
      !isStartupReady ||
      memoryWizardOpen ||
      sessionRef.current.phase !== 'idle'
    ) {
      return;
    }

    beginPreparation(state.config, definition, { kind: 'manual', source: 'contextual' });
  }, [
    beginPreparation,
    catalogById,
    invitationId,
    isAuthenticated,
    isDesktopViewport,
    isStartupReady,
    location,
    memoryWizardOpen,
    stateById,
  ]);

  const isEvaluatingAutomaticTour =
    session.phase === 'idle' &&
    isAuthenticated &&
    isDesktopViewport &&
    releaseInvitationRouteSafe &&
    !automaticInvitationConsumedRef.current &&
    !tourQuery.isError &&
    (tourQuery.isLoading ||
      (tourQuery.isSuccess &&
        globalState?.config.autoStart === true &&
        globalState.shouldAutoStart === true));
  const invitationItem = invitationId ? catalogById.get(invitationId) : undefined;
  const activeRouteMatches = session.phase !== 'idle' && session.definition.matchesRoute(location);
  const canRenderWelcome =
    isAuthenticated &&
    isDesktopViewport &&
    isStartupReady &&
    !memoryWizardOpen &&
    session.phase === 'welcome';
  const canRenderTourSurface =
    isAuthenticated &&
    isDesktopViewport &&
    isStartupReady &&
    !memoryWizardOpen &&
    activeRouteMatches;

  const contextValue = useMemo<OnboardingTourContextValue>(
    () => ({
      activeCoachmarkId,
      acknowledgeCoachmark,
      canReplay,
      catalog,
      isBlockingIntros:
        session.phase !== 'idle' ||
        invitationId != null ||
        activeCoachmarkId != null ||
        pendingLibraryTourId != null ||
        isEvaluatingAutomaticTour ||
        isLibraryOpen,
      isComposerMenuTourOpen,
      offerTour,
      openLibrary,
      requestTour,
      setTourAvailability,
    }),
    [
      acknowledgeCoachmark,
      activeCoachmarkId,
      canReplay,
      catalog,
      isComposerMenuTourOpen,
      isEvaluatingAutomaticTour,
      isLibraryOpen,
      invitationId,
      offerTour,
      openLibrary,
      pendingLibraryTourId,
      requestTour,
      session.phase,
      setTourAvailability,
    ],
  );

  return (
    <OnboardingTourContext.Provider value={contextValue}>
      {children}
      {isLibraryOpen && (
        <GuidedToursDialog
          catalog={catalog}
          open
          onOpenChange={setIsLibraryOpen}
          onStart={startLibraryTour}
        />
      )}
      {invitationItem && (
        <GuidedTourInvitation
          item={invitationItem}
          onDismiss={dismissInvitation}
          onStart={startInvitation}
        />
      )}
      {canRenderWelcome && (
        <TourWelcomeDialog onDismiss={() => finishSession('dismissed')} onStart={startTour} />
      )}
      {canRenderTourSurface && session.phase === 'running' && (
        <OnboardingTour
          key={session.sessionId}
          compactHeight={compactHeight}
          definition={session.definition}
          onAbort={abortSession}
          onComposerMenuOpenChange={setIsComposerMenuTourOpen}
          onFinish={finishSession}
          prefersReducedMotion={prefersReducedMotion}
          veryShortHeight={veryShortHeight}
        />
      )}
    </OnboardingTourContext.Provider>
  );
}
