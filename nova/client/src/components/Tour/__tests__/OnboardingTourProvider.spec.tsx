import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  MemoryRouter,
  RouterProvider,
  createMemoryRouter,
  useBlocker,
  useLocation,
  useNavigate,
} from 'react-router-dom';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { TOnboardingTourStateResponse } from 'librechat-data-provider';
import type { GuidedTourCatalogItem, GuidedTourDefinition, GuidedTourId } from '../registry';
import {
  OnboardingTourProvider,
  areBlockingTourSurfacesClosed,
  getTourPreparationStatus,
  isReleaseInvitationRouteSafe,
  useOnboardingTour,
} from '../OnboardingTourProvider';
import { TOUR_ANCHORS } from '../tourSteps';

interface MockTourQuery {
  data?: TOnboardingTourStateResponse;
  isError: boolean;
  isLoading: boolean;
  isSuccess: boolean;
}

interface MockTourProps {
  definition: GuidedTourDefinition;
  onAbort: () => void;
  onFinish: (outcome: 'completed' | 'dismissed') => void;
}

interface MockWelcomeProps {
  onDismiss: () => void;
  onStart: () => void;
}

interface MockInvitationProps {
  item: GuidedTourCatalogItem;
  onDismiss: () => void;
  onStart: () => void;
}

const enabledState: TOnboardingTourStateResponse = {
  tours: [
    {
      config: {
        tourId: 'nova-primary',
        version: '2026-08-v1',
        autoStart: true,
        allowReplay: true,
      },
      receipt: null,
      shouldAutoStart: true,
    },
  ],
};

let mockMemoryWizardOpen = false;
let mockHasAccess = true;
let mockSkillsEnabled = true;
let mockEffectiveEndpoint = 'agents';
let mockSidebarExpanded = true;
let mockTourQuery: MockTourQuery = {
  data: enabledState,
  isError: false,
  isLoading: false,
  isSuccess: true,
};
const mockAcknowledgeTour = jest.fn();
const mockRequestActivePanel = jest.fn();
const mockMediaQueries: Record<string, boolean> = {
  '(min-width: 1024px)': true,
  '(max-height: 720px)': false,
  '(max-height: 575px)': false,
  '(prefers-reduced-motion: reduce)': false,
};

const createRect = (x = 100, y = 100, width = 240, height = 64): DOMRect => ({
  bottom: y + height,
  height,
  left: x,
  right: x + width,
  top: y,
  width,
  x,
  y,
  toJSON: () => ({ x, y, width, height }),
});

jest.mock(
  '@librechat/client',
  () => ({
    Button: ({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button {...props}>{children}</button>
    ),
    OGDialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
      open ? <>{children}</> : null,
    OGDialogContent: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
      <div role="dialog" {...props}>
        {children}
      </div>
    ),
    OGDialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
    OGDialogTitle: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
    useMediaQuery: (query: string) => mockMediaQueries[query] ?? false,
  }),
  { virtual: true },
);

jest.mock('recoil', () => ({
  useRecoilState: (atom: string) => {
    if (atom === 'sidebar-expanded') {
      return [mockSidebarExpanded, (value: boolean) => (mockSidebarExpanded = value)];
    }
    return [false, jest.fn()];
  },
  useRecoilValue: (atom: string) => {
    if (atom === 'memory-wizard') {
      return mockMemoryWizardOpen;
    }
    if (atom === 'effective-endpoint') {
      return mockEffectiveEndpoint;
    }
    return true;
  },
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    atCommand: 'at-command',
    dollarCommand: 'dollar-command',
    effectiveEndpointByIndex: () => 'effective-endpoint',
    memoryWizardState: { show: 'memory-wizard' },
    sidebarExpanded: 'sidebar-expanded',
    slashCommand: 'slash-command',
  },
}));

jest.mock('~/hooks', () => ({
  useAgentCapabilities: () => ({ skillsEnabled: mockSkillsEnabled }),
  useGetAgentsConfig: () => ({ agentsConfig: { capabilities: [] } }),
  useHasAccess: () => mockHasAccess,
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/data-provider', () => ({
  useAcknowledgeOnboardingTourMutation: () => ({ mutate: mockAcknowledgeTour }),
  useGetStartupConfig: () => ({
    data: {
      deepResearch: { enabled: true },
      protectedBResearch: { enabled: true },
    },
  }),
  useOnboardingTourStateQuery: () => mockTourQuery,
}));

jest.mock('~/Providers/ActivePanelContext', () => ({
  requestActivePanel: (...args: unknown[]) => mockRequestActivePanel(...args),
}));

jest.mock('../OnboardingTour', () => ({
  __esModule: true,
  default: ({ definition, onAbort, onFinish }: MockTourProps) => (
    <section data-testid="active-tour">
      <output data-testid="active-tour-id">{definition.id}</output>
      <button type="button" aria-label="abort-tour" onClick={onAbort} />
      <button type="button" aria-label="finish-tour" onClick={() => onFinish('completed')} />
      <button type="button" aria-label="skip-tour" onClick={() => onFinish('dismissed')} />
    </section>
  ),
}));

jest.mock('../TourWelcomeDialog', () => ({
  __esModule: true,
  default: ({ onDismiss, onStart }: MockWelcomeProps) => (
    <section data-testid="tour-welcome">
      <button type="button" aria-label="explore" onClick={onDismiss} />
      <button type="button" aria-label="take-tour" onClick={onStart} />
    </section>
  ),
}));

jest.mock('../GuidedTourInvitation', () => ({
  __esModule: true,
  default: ({ item, onDismiss, onStart }: MockInvitationProps) => (
    <section data-testid="guided-tour-invitation">
      <output data-testid="invitation-tour-id">{item.definition.id}</output>
      <button type="button" aria-label="dismiss-invitation" onClick={onDismiss} />
      <button type="button" aria-label="start-invitation" onClick={onStart} />
    </section>
  ),
}));

function TourContextHarness() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    acknowledgeCoachmark,
    activeCoachmarkId,
    canReplay,
    isBlockingIntros,
    offerTour,
    openLibrary,
    requestTour,
    setTourAvailability,
  } = useOnboardingTour();

  React.useEffect(() => {
    setTourAvailability('deep-research-setup', { available: true });
    setTourAvailability('source-analysis-setup', { available: true });
    return () => {
      setTourAvailability('deep-research-setup', null);
      setTourAvailability('source-analysis-setup', null);
    };
  }, [setTourAvailability]);

  return (
    <main id="app-main-content" tabIndex={-1} data-tour-anchor={TOUR_ANCHORS.workspace}>
      <output data-testid="route">{`${location.pathname}${location.search}${location.hash}`}</output>
      <output data-testid="route-state">{JSON.stringify(location.state)}</output>
      <output data-testid="can-replay">{String(canReplay)}</output>
      <output data-testid="blocks-intros">{String(isBlockingIntros)}</output>
      <output data-testid="active-coachmark-id">{activeCoachmarkId ?? ''}</output>
      <button
        type="button"
        aria-label="replay-help"
        onClick={() => requestTour('nova-primary', 'help')}
      />
      <button
        type="button"
        aria-label="replay-settings"
        onClick={() => requestTour('nova-primary', 'settings')}
      />
      <button
        type="button"
        aria-label="replay-agent-builder"
        onClick={() => requestTour('agent-builder', 'help')}
      />
      <button
        type="button"
        aria-label="replay-skills-library"
        onClick={() => requestTour('skills-library', 'help')}
      />
      <button
        type="button"
        aria-label="replay-research-setup"
        onClick={() => requestTour('deep-research-setup', 'help')}
      />
      <button
        type="button"
        aria-label="replay-source-analysis-setup"
        onClick={() => requestTour('source-analysis-setup', 'help')}
      />
      <button type="button" aria-label="open-tour-library" onClick={() => openLibrary('help')} />
      <button type="button" aria-label="navigate-new-chat" onClick={() => navigate('/c/new')} />
      <button
        type="button"
        aria-label="navigate-builder-visual"
        onClick={() => navigate('/agents/new?tab=visual')}
      />
      <button
        type="button"
        aria-label="offer-learning-tour"
        onClick={() => offerTour('learning-hub')}
      />
      <button
        type="button"
        aria-label="offer-research-tour"
        onClick={() => offerTour('deep-research-setup')}
      />
      <button
        type="button"
        aria-label="offer-source-analysis-tour"
        onClick={() => offerTour('source-analysis-setup')}
      />
      <button
        type="button"
        aria-label="replay-inline-tour"
        onClick={() => requestTour('composer-slash', 'help')}
      />
      <button
        type="button"
        aria-label="replay-dollar-tour"
        onClick={() => requestTour('composer-dollar', 'help')}
      />
      <button
        type="button"
        aria-label="offer-inline-tour"
        onClick={() => requestTour('composer-slash', 'contextual')}
      />
      <button
        type="button"
        aria-label="complete-inline-tour"
        onClick={() => acknowledgeCoachmark('composer-slash', 'completed')}
      />
      <button
        type="button"
        aria-label="request-unknown-tour"
        onClick={() => requestTour('future-tour-without-client-content' as GuidedTourId, 'help')}
      />
      <div data-tour-anchor={TOUR_ANCHORS.mode} />
      <div data-tour-anchor={TOUR_ANCHORS.navigation} />
      <div data-tour-anchor={TOUR_ANCHORS.composer} />
      <button type="button" aria-label="help-anchor" data-tour-anchor={TOUR_ANCHORS.help} />
      <div data-agent-builder-tour-ready="true" />
      <div data-tour-anchor="agent-builder-tabs" />
      <div data-tour-anchor="learning-search-safety" />
      <div data-tour-anchor="learning-nav" />
      <div data-tour-anchor="skills-catalog" />
      <div data-tour-anchor="skills-sections" />
    </main>
  );
}

function BlockingRouteHarness() {
  useBlocker(true);

  return (
    <OnboardingTourProvider isAuthenticated={true} isStartupReady={true}>
      <TourContextHarness />
    </OnboardingTourProvider>
  );
}

const providerTree = (
  route = '/c/new',
  {
    isAuthenticated = true,
    isStartupReady = true,
  }: { isAuthenticated?: boolean; isStartupReady?: boolean } = {},
) => (
  <MemoryRouter initialEntries={[route]}>
    <OnboardingTourProvider isAuthenticated={isAuthenticated} isStartupReady={isStartupReady}>
      <TourContextHarness />
    </OnboardingTourProvider>
  </MemoryRouter>
);

const renderProvider = (
  route = '/c/new',
  options: { isAuthenticated?: boolean; isStartupReady?: boolean } = {},
) => render(providerTree(route, options));

const stateWith = (
  config:
    | { enabled: false }
    | {
        enabled: true;
        tourId: string;
        version: string;
        autoStart: boolean;
        allowReplay: boolean;
      },
  shouldAutoStart = true,
): TOnboardingTourStateResponse =>
  config.enabled
    ? {
        tours: [
          {
            config: {
              tourId: config.tourId,
              version: config.version,
              autoStart: config.autoStart,
              allowReplay: config.allowReplay,
            },
            receipt: null,
            shouldAutoStart,
          },
        ],
      }
    : { tours: [] };

describe('OnboardingTourProvider', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    mockMemoryWizardOpen = false;
    mockHasAccess = true;
    mockSkillsEnabled = true;
    mockEffectiveEndpoint = 'agents';
    mockSidebarExpanded = true;
    mockTourQuery = {
      data: enabledState,
      isError: false,
      isLoading: false,
      isSuccess: true,
    };
    mockAcknowledgeTour.mockClear();
    mockRequestActivePanel.mockClear();
    mockMediaQueries['(min-width: 1024px)'] = true;
    mockMediaQueries['(max-height: 720px)'] = false;
    mockMediaQueries['(max-height: 575px)'] = false;
    mockMediaQueries['(prefers-reduced-motion: reduce)'] = false;
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => createRect());
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1080 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('offers the release welcome on a clean new-chat route', async () => {
    document.documentElement.scrollTop = 846;
    document.documentElement.scrollLeft = 8;
    renderProvider();

    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('true');
    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
    expect(document.documentElement.scrollTop).toBe(0);
    expect(document.documentElement.scrollLeft).toBe(0);
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('offers the release welcome without redirecting an existing conversation', async () => {
    renderProvider('/c/conversation-1');

    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
    expect(screen.getByTestId('route')).toHaveTextContent('/c/conversation-1');
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'take-tour' }));

    await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('/c/new'));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('dismisses the release welcome without leaving the current route', async () => {
    renderProvider('/d/learn');

    fireEvent.click(await screen.findByRole('button', { name: 'explore' }));

    expect(screen.getByTestId('route')).toHaveTextContent('/d/learn');
    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'nova-primary',
      version: '2026-08-v1',
      outcome: 'dismissed',
    });
  });

  it('defers the release welcome until an existing dialog closes', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);

    renderProvider('/c/conversation-1');

    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    dialog.remove();

    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
  });

  it.each([
    '/agents/new',
    '/agents/agent-1/edit',
    '/prompts/new',
    '/prompts/prompt-1',
    '/skills/new',
    '/skills/skill-1/edit',
  ])('defers the release welcome on an unsaved-work route: %s', (route) => {
    expect(isReleaseInvitationRouteSafe(route)).toBe(false);
    renderProvider(route);

    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('offers the deferred release welcome after leaving an unsaved-work route', async () => {
    renderProvider('/agents/new');

    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'navigate-new-chat' }));

    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('releases focus before the welcome modal hides the app and restores it on dismissal', async () => {
    const prompt = document.createElement('textarea');
    document.body.append(prompt);
    prompt.focus();

    renderProvider();

    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
    expect(prompt).not.toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'explore' }));

    await waitFor(() => expect(prompt).toHaveFocus());
  });

  it('keeps automatic launch eligible when Nova adds its governed model spec', async () => {
    renderProvider('/c/new?spec=tbs-nova-terra');

    expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
    expect(screen.getByTestId('route')).toHaveTextContent('/c/new?spec=tbs-nova-terra');
  });

  it.each([
    '/c/new?endpoint=azureOpenAI',
    '/c/new?spec=tbs-nova-terra&endpoint=azureOpenAI',
    '/c/new#shared-state',
  ])(
    'offers the release welcome without mutating a new-chat URL with additional state: %s',
    async (route) => {
      renderProvider(route);

      expect(await screen.findByTestId('tour-welcome')).toBeInTheDocument();
      expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
      expect(screen.getByTestId('route')).toHaveTextContent(route);
    },
  );

  it('blocks competing intros while the eligibility query is still loading', () => {
    mockTourQuery = {
      isError: false,
      isLoading: true,
      isSuccess: false,
    };
    renderProvider();

    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('true');
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
  });

  it('defers an eligible automatic welcome until startup is ready', () => {
    renderProvider('/c/new', { isStartupReady: false });

    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('true');
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
  });

  it('records Explore as dismissed and completion only after the final tour action', async () => {
    renderProvider();

    fireEvent.click(await screen.findByRole('button', { name: 'explore' }));

    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'nova-primary',
      version: '2026-08-v1',
      outcome: 'dismissed',
    });
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();

    mockAcknowledgeTour.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'replay-help' }));
    fireEvent.click(await screen.findByRole('button', { name: 'finish-tour' }));

    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'nova-primary',
      version: '2026-08-v1',
      outcome: 'completed',
    });
  });

  it('starts a chosen welcome tour without prematurely writing a receipt', async () => {
    renderProvider();

    fireEvent.click(await screen.findByRole('button', { name: 'take-tour' }));

    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'skip-tour' }));
    expect(mockAcknowledgeTour).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'dismissed' }),
    );
  });

  it('waits for the welcome dialog to finish closing before starting the tour', async () => {
    renderProvider();
    await screen.findByTestId('tour-welcome');

    const exitingDialog = document.createElement('div');
    exitingDialog.setAttribute('role', 'dialog');
    document.body.append(exitingDialog);

    fireEvent.click(screen.getByRole('button', { name: 'take-tour' }));

    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    exitingDialog.remove();

    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('does not pull a deep-linked user away, but manual replay navigates to clean new chat', async () => {
    renderProvider('/agents/new?from=deep-link#builder');

    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(screen.getByTestId('route')).toHaveTextContent('/agents/new?from=deep-link#builder');
    expect(screen.getByTestId('can-replay')).toHaveTextContent('true');

    fireEvent.click(screen.getByRole('button', { name: 'replay-settings' }));

    await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('/c/new'));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'finish-tour' }));

    expect(mockAcknowledgeTour).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'completed' }),
    );
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
  });

  it('abandons manual preparation when navigation to new chat is blocked', () => {
    jest.useFakeTimers();
    const router = createMemoryRouter([{ path: '*', element: <BlockingRouteHarness /> }], {
      initialEntries: ['/agents/new?from=unsaved-draft'],
    });

    render(<RouterProvider router={router} />);
    fireEvent.click(screen.getByRole('button', { name: 'replay-settings' }));

    expect(screen.getByTestId('route')).toHaveTextContent('/agents/new?from=unsaved-draft');
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('true');

    act(() => jest.advanceTimersByTime(4000));

    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('false');
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  it('allows replay after a receipt while keeping automatic launch off', async () => {
    mockTourQuery.data = {
      tours: [
        {
          ...enabledState.tours[0],
          receipt: {
            tourId: 'nova-primary',
            version: '2026-08-v1',
            outcome: 'completed',
            acknowledgedAt: '2026-08-11T12:00:00.000Z',
          },
          shouldAutoStart: false,
        },
      ],
    };
    renderProvider();

    expect(screen.getByTestId('can-replay')).toHaveTextContent('true');
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'replay-help' }));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
  });

  it('opens the shared guided tours library without starting a walkthrough', () => {
    mockTourQuery.data = {
      tours: [{ ...enabledState.tours[0], shouldAutoStart: false }],
    };
    renderProvider();

    fireEvent.click(screen.getByRole('button', { name: 'open-tour-library' }));

    expect(screen.getByTestId('guided-tours-library')).toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('starts the Learning Hub row through the real library without falling back to Nova', async () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'learning-hub',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'open-tour-library' }));
    const learningRow = screen
      .getByRole('heading', { level: 3, name: 'com_ui_tour_learning_title' })
      .closest('li');
    if (!learningRow) {
      throw new Error('Expected the Learning Hub library row');
    }
    fireEvent.click(within(learningRow).getByRole('button', { name: 'com_ui_tour_start' }));

    expect(await screen.findByTestId('route')).toHaveTextContent('/d/learn');
    expect(await screen.findByTestId('active-tour-id')).toHaveTextContent('learning-hub');
    expect(mockSidebarExpanded).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'finish-tour' }));
    expect(mockSidebarExpanded).toBe(true);
  });

  it('opens the Skills panel before starting a manual Skills Library replay', async () => {
    mockSidebarExpanded = false;
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'skills-library',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'replay-skills-library' }));

    expect(mockRequestActivePanel).toHaveBeenCalledWith('skills');
    expect(mockSidebarExpanded).toBe(true);
    expect(await screen.findByTestId('route')).toHaveTextContent('/skills');
    expect(await screen.findByTestId('active-tour-id')).toHaveTextContent('skills-library');
  });

  it('offers one configured contextual invitation and records an explicit dismissal', () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'learning-hub',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/d/learn');

    fireEvent.click(screen.getByRole('button', { name: 'offer-learning-tour' }));
    expect(screen.getByTestId('guided-tour-invitation')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'dismiss-invitation' }));
    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'learning-hub',
      version: '2026-08-v1',
      outcome: 'dismissed',
    });

    fireEvent.click(screen.getByRole('button', { name: 'offer-learning-tour' }));
    expect(screen.queryByTestId('guided-tour-invitation')).not.toBeInTheDocument();
  });

  it('starts an automatic contextual invitation when manual replay is disabled', async () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'learning-hub',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: false,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/d/learn');

    fireEvent.click(screen.getByRole('button', { name: 'offer-learning-tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'start-invitation' }));

    expect(await screen.findByTestId('active-tour-id')).toHaveTextContent('learning-hub');
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('clears contextual guidance when its route is no longer active', async () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'learning-hub',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/d/learn');

    fireEvent.click(screen.getByRole('button', { name: 'offer-learning-tour' }));
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('true');

    fireEvent.click(screen.getByRole('button', { name: 'navigate-new-chat' }));

    await waitFor(() =>
      expect(screen.queryByTestId('guided-tour-invitation')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('false');
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('revalidates permissions before a manual guide can navigate', () => {
    mockHasAccess = false;
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'agent-builder',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'replay-agent-builder' }));

    expect(screen.getByTestId('route')).toHaveTextContent('/c/new');
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
  });

  it.each([
    ['deep-research-setup', 'replay-research-setup', 'deep-research'],
    ['source-analysis-setup', 'replay-source-analysis-setup', 'source-analysis'],
  ] as const)(
    'prepares a clean supported context before manually starting %s',
    async (tourId, replayLabel, setup) => {
      mockTourQuery.data = {
        tours: [
          {
            config: {
              tourId,
              version: '2026-08-v1',
              autoStart: true,
              allowReplay: true,
            },
            receipt: null,
            shouldAutoStart: true,
          },
        ],
      };
      renderProvider('/skills');

      fireEvent.click(screen.getByRole('button', { name: replayLabel }));

      await waitFor(() => expect(screen.getByTestId('route')).toHaveTextContent('/c/new'));
      expect(screen.getByTestId('route-state')).toHaveTextContent(
        JSON.stringify({ guidedTourSetup: setup }),
      );
    },
  );

  it('allows only one contextual invitation across multiple configured tours per session', () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'deep-research-setup',
            version: '2026-08-research',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
        {
          config: {
            tourId: 'source-analysis-setup',
            version: '2026-08-analysis',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/conversation-1');

    fireEvent.click(screen.getByRole('button', { name: 'offer-research-tour' }));
    expect(screen.getByTestId('invitation-tour-id')).toHaveTextContent('deep-research-setup');

    fireEvent.click(screen.getByRole('button', { name: 'offer-source-analysis-tour' }));
    expect(screen.getAllByTestId('guided-tour-invitation')).toHaveLength(1);
    expect(screen.getByTestId('invitation-tour-id')).toHaveTextContent('deep-research-setup');

    fireEvent.click(screen.getByRole('button', { name: 'dismiss-invitation' }));
    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'deep-research-setup',
      version: '2026-08-research',
      outcome: 'dismissed',
    });

    fireEvent.click(screen.getByRole('button', { name: 'offer-source-analysis-tour' }));
    expect(screen.queryByTestId('guided-tour-invitation')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).toHaveBeenCalledTimes(1);
  });

  it('runs manual replay for an inline tour as a receipt-bound tour session', async () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'composer-slash',
            version: '2026-08-composer',
            autoStart: true,
            allowReplay: true,
          },
          receipt: {
            tourId: 'composer-slash',
            version: '2026-08-composer',
            outcome: 'completed',
            acknowledgedAt: '2026-08-11T12:00:00.000Z',
          },
          shouldAutoStart: false,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'replay-inline-tour' }));

    expect(await screen.findByTestId('active-tour-id')).toHaveTextContent('composer-slash');
    expect(screen.getByTestId('active-coachmark-id')).toHaveTextContent('');
    expect(screen.queryByTestId('guided-tour-invitation')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'finish-tour' }));
    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'composer-slash',
      version: '2026-08-composer',
      outcome: 'completed',
    });
  });

  it('does not advertise the $ guide in an Assistants conversation', () => {
    mockEffectiveEndpoint = 'assistants';
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'composer-dollar',
            version: '2026-08-composer',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'replay-dollar-tour' }));

    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('keeps contextual inline guidance in the coachmark path', () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'composer-slash',
            version: '2026-08-composer',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    renderProvider('/c/new');

    fireEvent.click(screen.getByRole('button', { name: 'offer-inline-tour' }));

    expect(screen.getByTestId('active-coachmark-id')).toHaveTextContent('composer-slash');
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'complete-inline-tour' }));
    expect(screen.getByTestId('active-coachmark-id')).toHaveTextContent('');
    expect(mockAcknowledgeTour).toHaveBeenCalledWith({
      tourId: 'composer-slash',
      version: '2026-08-composer',
      outcome: 'completed',
    });
  });

  it('fails closed when an unknown tour is requested directly', () => {
    mockTourQuery.data = stateWith({
      enabled: true,
      tourId: 'future-tour-without-client-content',
      version: '2026-08-v2',
      autoStart: true,
      allowReplay: true,
    });
    renderProvider('/c/conversation-1');

    fireEvent.click(screen.getByRole('button', { name: 'request-unknown-tour' }));

    expect(screen.getByTestId('route')).toHaveTextContent('/c/conversation-1');
    expect(screen.getByTestId('active-coachmark-id')).toHaveTextContent('');
    expect(screen.queryByTestId('guided-tour-invitation')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled rollout', stateWith({ enabled: false })],
    [
      'unsupported tour identity',
      stateWith({
        enabled: true,
        tourId: 'future-tour-without-client-content',
        version: '2026-08-v2',
        autoStart: true,
        allowReplay: true,
      }),
    ],
  ])('fails closed for a %s', async (_label, state) => {
    mockTourQuery.data = state;
    renderProvider();

    expect(screen.getByTestId('can-replay')).toHaveTextContent('false');
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('false');
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('fails closed when the query errors or the viewport is unsupported', () => {
    mockTourQuery = {
      isError: true,
      isLoading: false,
      isSuccess: false,
    };
    mockMediaQueries['(min-width: 1024px)'] = false;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
    renderProvider();

    expect(screen.getByTestId('can-replay')).toHaveTextContent('false');
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('false');
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
  });

  it('does not launch over the memory wizard', () => {
    mockMemoryWizardOpen = true;
    renderProvider();

    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('aborts an active tour for the memory wizard without writing a receipt', async () => {
    const { rerender } = renderProvider();
    fireEvent.click(await screen.findByRole('button', { name: 'take-tour' }));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();

    mockMemoryWizardOpen = true;
    rerender(providerTree());

    await waitFor(() => expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument());
    expect(screen.queryByTestId('tour-welcome')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('aborts and unblocks intros if startup readiness is lost mid-tour', async () => {
    const { rerender } = renderProvider();
    fireEvent.click(await screen.findByRole('button', { name: 'take-tour' }));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();

    rerender(providerTree('/c/new', { isStartupReady: false }));

    await waitFor(() => expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument());
    expect(screen.getByTestId('blocks-intros')).toHaveTextContent('false');
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });

  it('restores the Agent Builder entry tab when the memory wizard interrupts', async () => {
    mockTourQuery.data = {
      tours: [
        {
          config: {
            tourId: 'agent-builder',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    };
    const { rerender } = renderProvider('/agents/new?tab=configure');

    fireEvent.click(screen.getByRole('button', { name: 'replay-agent-builder' }));
    expect(await screen.findByTestId('active-tour')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'navigate-builder-visual' }));
    expect(screen.getByTestId('route')).toHaveTextContent('/agents/new?tab=visual');

    mockMemoryWizardOpen = true;
    rerender(providerTree('/agents/new?tab=configure'));

    await waitFor(() =>
      expect(screen.getByTestId('route')).toHaveTextContent('/agents/new?tab=configure'),
    );
    expect(screen.queryByTestId('active-tour')).not.toBeInTheDocument();
    expect(mockAcknowledgeTour).not.toHaveBeenCalled();
  });
});

describe('tour preparation surfaces', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => createRect());
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1080 });

    Object.values(TOUR_ANCHORS).forEach((anchor) => {
      const target = document.createElement('div');
      target.setAttribute('data-tour-anchor', anchor);
      document.body.append(target);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('waits for visible dialogs and account menus to close', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);

    const modeTarget = document.querySelector<HTMLElement>('[data-tour-anchor="mode-controls"]');
    expect(modeTarget?.getBoundingClientRect()).toEqual(
      expect.objectContaining({
        bottom: 164,
        height: 64,
        left: 100,
        right: 340,
        top: 100,
        width: 240,
      }),
    );
    expect(areBlockingTourSurfacesClosed()).toBe(false);
    expect(getTourPreparationStatus(false)).toEqual({
      blockersClosed: false,
      targetsReady: true,
    });

    dialog.style.display = 'none';

    expect(areBlockingTourSurfacesClosed()).toBe(true);
    expect(getTourPreparationStatus(false)).toEqual({
      blockersClosed: true,
      targetsReady: true,
    });
  });
});
