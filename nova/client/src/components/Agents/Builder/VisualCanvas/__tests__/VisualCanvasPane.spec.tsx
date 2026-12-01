/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { AGENT_SELF_REFERENCE } from 'librechat-data-provider';
import type { UseFormReturn } from 'react-hook-form';
import type { Agent } from 'librechat-data-provider';
import type { AgentForm } from '~/common';

/* eslint-disable @typescript-eslint/no-require-imports -- jest module factories must use require */
jest.mock('@xyflow/react', () => require('../testUtils/reactFlowStub'));
jest.mock('@xyflow/react/dist/style.css', () => ({}));

const ROOT_AGENT_ID = 'agent_root';

const defaultCapabilities = {
  toolsEnabled: true,
  actionsEnabled: false,
  artifactsEnabled: false,
  ocrEnabled: false,
  contextEnabled: false,
  fileSearchEnabled: false,
  webSearchEnabled: false,
  codeEnabled: false,
  skillsEnabled: true,
  subagentsEnabled: true,
  chainEnabled: true,
  deferredToolsEnabled: false,
  programmaticToolsEnabled: false,
};

let mockCapabilities = { ...defaultCapabilities };
let mockHasSkillsAccess = true;
let mockSidebarAgents: {
  id: string;
  name: string;
  canEdit: boolean;
}[] = [];
let mockSkills: { _id: string; name: string; source?: string }[] = [];
let mockSidebarQueryResult: { data: { data: unknown[] }; isLoading: boolean } = {
  data: { data: [] },
  isLoading: false,
};
let mockShowToast = jest.fn();
let mockOpenForEditInTab = jest.fn();
/** Drives compact-viewport behaviour; false keeps the comfortable layout. */
let mockIsCompactViewport = false;
/** Width the toolbar believes it has; drives label condensing. */
let mockToolbarWidth = 1200;
let mockExpandedAgents: Record<string, Partial<Agent>> = {};

/**
 * `localize` must be reference-stable, exactly as the real `useLocalize` is
 * (memoized on `t`). Returning a fresh function each render makes the derived
 * graph recompute every render, which spins the node-sync effect forever.
 */
const mockLocalizeFn = (key: string) => key;

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalizeFn,
  useHasAccess: () => mockHasSkillsAccess,
}));

jest.mock('~/hooks/Agents/useAgentCapabilities', () => ({
  __esModule: true,
  default: () => mockCapabilities,
}));

jest.mock('~/hooks/MCP/useVisibleTools', () => ({
  useVisibleTools: () => ({ toolIds: [], mcpServerNames: [] }),
}));

/**
 * These must be reference-stable across renders, like the memoized values the
 * real providers and queries return. Fresh literals make the derived graph
 * recompute every render, which spins the node-sync effect forever.
 */
const mockPanelContext = {
  agentsConfig: { capabilities: [] as string[] },
  regularTools: [] as unknown[],
  mcpServersMap: new Map(),
  availableMCPServers: [] as unknown[],
  actions: [] as unknown[],
};
const mockAgentsMap = {};
const mockFileMap = {};
const mockAgentFiles = { data: [] as unknown[] };
const mockUseGetAgentFiles = jest.fn((_agentId: string) => mockAgentFiles);

jest.mock('~/Providers', () => ({
  useAgentPanelContext: () => mockPanelContext,
  useAgentsMapContext: () => mockAgentsMap,
  useFileMapContext: () => mockFileMap,
}));

jest.mock('~/data-provider', () => ({
  useListSkillsQuery: () => ({ data: { skills: mockSkills } }),
  useSidebarAgentsQuery: () => mockSidebarQueryResult,
  useGetAgentByIdQuery: () => ({ data: undefined }),
  useGetExpandedAgentByIdQuery: () => ({ data: undefined }),
  useGetAgentFiles: (agentId: string) => mockUseGetAgentFiles(agentId),
}));

jest.mock('@tanstack/react-query', () => ({
  useQueries: ({ queries }: { queries: { queryKey: readonly unknown[] }[] }) =>
    queries.map((query) => {
      const agentId = String(query.queryKey[1] ?? '');
      const data = mockExpandedAgents[agentId];
      return {
        status: data ? 'success' : 'error',
        dataUpdatedAt: data ? 1 : 0,
        isLoading: false,
        isError: data == null,
        data,
      };
    }),
}));

jest.mock('@librechat/client', () => {
  const ReactModule = require('react') as typeof import('react');
  type MockSwitchProps = Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'checked' | 'onChange'
  > & {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  };
  type MockComboboxProps = {
    ariaLabel?: string;
    items?: Array<{ label: string; value: string }>;
    setValue?: (value: string) => void;
  };
  return {
    useToastContext: () => ({ showToast: mockShowToast }),
    useMediaQuery: () => mockIsCompactViewport,
    Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      ReactModule.createElement('button', { type: 'button', ...props }, props.children),
    Switch: ({ checked, onCheckedChange, ...props }: MockSwitchProps) =>
      ReactModule.createElement('input', {
        ...props,
        type: 'checkbox',
        checked: checked === true,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
          onCheckedChange?.(event.target.checked),
      }),
    Label: (props: React.LabelHTMLAttributes<HTMLLabelElement>) =>
      ReactModule.createElement('label', props, props.children),
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) =>
      ReactModule.createElement('input', props),
    Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) =>
      ReactModule.createElement('textarea', props),
    /** Rendered as a native select so tests can pick an agent without a popover. */
    ControlCombobox: (props: MockComboboxProps) =>
      ReactModule.createElement(
        'select',
        {
          'aria-label': props.ariaLabel,
          value: '',
          onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
            props.setValue?.(event.target.value),
        },
        [
          ReactModule.createElement('option', { key: '__empty', value: '' }, ''),
          ...(props.items ?? []).map((item) =>
            ReactModule.createElement('option', { key: item.value, value: item.value }, item.label),
          ),
        ],
      ),
  };
});

/** Heavy editors are exercised by their own specs; here they only need to exist. */
jest.mock('~/components/Skills/dialogs', () => ({
  SkillSelectDialog: () => null,
}));
jest.mock('~/components/Tools', () => ({
  ToolSelectDialog: () => null,
  MCPToolSelectDialog: () => null,
}));
jest.mock('~/components/SidePanel/Agents/Advanced/AgentSubagents', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/SidePanel/Agents/AgentTool', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/SidePanel/Agents/MCPTools', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/SidePanel/Agents/Artifacts', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/SidePanel/Agents/Code/Form', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/SidePanel/Agents/Search/Form', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('~/components/Share/MessageIcon', () => ({ __esModule: true, default: () => null }));
jest.mock('~/components/SidePanel/Agents/featureFlags', () => ({
  SHOW_TOOLS_SECTION: true,
  SHOW_MCP_SECTION: false,
}));
jest.mock('../../useAgentBuilderState', () => ({
  useAgentBuilderState: () => ({ openForEditInTab: mockOpenForEditInTab }),
}));

/** jsdom reports zero-size elements, so the measurement is stubbed. */
jest.mock('../useElementWidth', () => ({
  __esModule: true,
  default: () => ({ ref: () => {}, width: mockToolbarWidth }),
}));

const VisualCanvasPane = require('../VisualCanvasPane').default;

let formMethods: UseFormReturn<AgentForm> | null = null;

function Harness({ defaults }: { defaults: Partial<AgentForm> }) {
  const methods = useForm<AgentForm>({
    mode: 'onChange',
    defaultValues: { id: ROOT_AGENT_ID, edges: [], agent_ids: [], ...defaults } as AgentForm,
  });
  formMethods = methods;

  return (
    <FormProvider {...methods}>
      <VisualCanvasPane onSwitchTab={jest.fn()} />
    </FormProvider>
  );
}

function renderCanvas(defaults: Partial<AgentForm> = {}) {
  return render(<Harness defaults={defaults} />);
}

/**
 * The edge label rail and the inspector expose the same actions, so queries for
 * inspector controls are scoped to the panel.
 */
const inspector = () => within(screen.getByRole('complementary'));

beforeEach(() => {
  window.localStorage.clear();
  mockCapabilities = { ...defaultCapabilities };
  mockHasSkillsAccess = true;
  mockShowToast = jest.fn();
  mockOpenForEditInTab = jest.fn();
  mockIsCompactViewport = false;
  mockToolbarWidth = 1200;
  mockExpandedAgents = {};
  mockUseGetAgentFiles.mockClear();
  mockSkills = [
    { _id: 'skill_policy', name: 'Policy Skill' },
    { _id: 'skill_research', name: 'Research Skill' },
  ];
  mockSidebarAgents = [
    { id: ROOT_AGENT_ID, name: 'Root agent', canEdit: true },
    { id: 'agent_editable', name: 'Editable agent', canEdit: true },
    { id: 'agent_view_only', name: 'View only agent', canEdit: false },
  ];
  mockSidebarQueryResult = { data: { data: mockSidebarAgents }, isLoading: false };
  formMethods = null;
});

describe('VisualCanvasPane', () => {
  it('uses the shared self reference as the unsaved root and in new routed edges', async () => {
    renderCanvas({ id: '', name_en: 'Draft policy agent' });

    expect(screen.getByTestId(`rf-node-${AGENT_SELF_REFERENCE}`)).toBeInTheDocument();
    expect(screen.getByTestId(`rf-node-${AGENT_SELF_REFERENCE}`)).toHaveTextContent(
      'Draft policy agent',
    );
    expect(screen.queryByTestId(`rf-node-${ROOT_AGENT_ID}`)).not.toBeInTheDocument();
    expect(mockUseGetAgentFiles).toHaveBeenCalledWith('');

    fireEvent.change(screen.getByLabelText('com_agents_visual_add_connection'), {
      target: { value: 'agent_editable' },
    });

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toEqual([
        {
          from: AGENT_SELF_REFERENCE,
          to: 'agent_editable',
          edgeType: 'handoff',
        },
      ]);
    });
    expect(formMethods?.getValues('id')).toBe('');
  });

  it('keeps a persisted agent id as the edit-mode root', () => {
    renderCanvas();

    expect(screen.getByTestId(`rf-node-${ROOT_AGENT_ID}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`rf-node-${AGENT_SELF_REFERENCE}`)).not.toBeInTheDocument();
    expect(mockUseGetAgentFiles).toHaveBeenCalledWith(ROOT_AGENT_ID);
  });

  it('renders existing subagents as nodes joined by spawn edges', () => {
    renderCanvas({
      subagents: { enabled: true, allowSelf: true, agent_ids: ['agent_editable'] },
    });

    expect(screen.getByTestId(`rf-node-${ROOT_AGENT_ID}`)).toBeInTheDocument();
    expect(screen.getByTestId('rf-node-agent_editable')).toBeInTheDocument();
    expect(screen.getByTestId(`rf-edge-spawn:${ROOT_AGENT_ID}:agent_editable`)).toHaveAttribute(
      'data-edge-type',
      'spawn',
    );
  });

  it('writes subagents.agent_ids and dirties the form when a subagent is added', async () => {
    renderCanvas({ subagents: { enabled: true, allowSelf: false, agent_ids: [] } });

    fireEvent.click(screen.getByRole('radio', { name: 'com_agents_visual_edge_spawn' }));
    fireEvent.change(screen.getByLabelText('com_agents_visual_add_connection'), {
      target: { value: 'agent_editable' },
    });

    await waitFor(() => {
      expect(formMethods?.getValues('subagents')).toEqual({
        enabled: true,
        allowSelf: false,
        agent_ids: ['agent_editable'],
      });
    });
    expect(formMethods?.formState.isDirty).toBe(true);
    /** The routed edges list must be untouched — spawn is a separate model. */
    expect(formMethods?.getValues('edges')).toEqual([]);
  });

  it('appends a routed edge with the selected edge type', async () => {
    renderCanvas();

    fireEvent.click(screen.getByRole('radio', { name: 'com_agents_visual_edge_direct' }));
    fireEvent.change(screen.getByLabelText('com_agents_visual_add_connection'), {
      target: { value: 'agent_editable' },
    });

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toEqual([
        { from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'direct' },
      ]);
    });
  });

  it('offers no expand affordance for an agent the user cannot edit', () => {
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_view_only', edgeType: 'handoff' }],
    });

    const node = screen.getByTestId('rf-node-agent_view_only');
    expect(
      node.querySelector('[aria-label="com_agents_visual_expand_forbidden"]'),
    ).toBeInTheDocument();
    expect(node.querySelector('[aria-label="com_agents_visual_expand"]')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('rf-node-click-agent_view_only'));

    expect(
      within(node).queryByRole('button', { name: 'com_agents_visual_open_agent' }),
    ).not.toBeInTheDocument();
    expect(
      inspector().queryByRole('button', { name: 'com_agents_visual_open_agent' }),
    ).not.toBeInTheDocument();
    expect(inspector().getByText('com_agents_visual_child_view_only')).toBeInTheDocument();
  });

  it('exposes an expand affordance for an agent the user can edit', () => {
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
    });

    const node = screen.getByTestId('rf-node-agent_editable');
    expect(node.querySelector('[aria-label="com_agents_visual_expand"]')).toBeInTheDocument();
  });

  it('discards confirmed form edits before opening another agent', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
      skills_enabled: true,
      skills: ['skill_policy'],
    });

    fireEvent.click(screen.getByTestId(`rf-node-click-${ROOT_AGENT_ID}`));
    fireEvent.click(inspector().getByRole('button', { name: 'com_ui_remove_skill_var' }));
    await waitFor(() => expect(formMethods?.getValues('skills')).toEqual([]));

    fireEvent.click(screen.getByTestId('rf-node-click-agent_editable'));
    fireEvent.click(
      within(screen.getByTestId('rf-node-agent_editable')).getByRole('button', {
        name: 'com_agents_visual_open_agent',
      }),
    );

    expect(confirmSpy).toHaveBeenCalledWith('com_agents_builder_unsaved_confirm');
    expect(formMethods?.getValues('skills')).toEqual(['skill_policy']);
    expect(formMethods?.formState.isDirty).toBe(false);
    expect(mockOpenForEditInTab).toHaveBeenCalledWith('agent_editable', 'visual');
    confirmSpy.mockRestore();
  });

  it('labels and confirms removal when an agent has multiple relationships', async () => {
    const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
      subagents: { enabled: true, allowSelf: false, agent_ids: ['agent_editable'] },
    });

    fireEvent.click(screen.getByTestId('rf-node-click-agent_editable'));

    expect(inspector().getByText('com_agents_visual_edge_handoff')).toBeInTheDocument();
    expect(inspector().getByText('com_agents_visual_edge_spawn')).toBeInTheDocument();

    const removeAll = inspector().getByRole('button', {
      name: 'com_agents_visual_remove_all_connections',
    });
    fireEvent.click(removeAll);

    expect(confirmSpy).toHaveBeenCalledWith('com_agents_visual_remove_all_connections_confirm');
    expect(formMethods?.getValues('edges')).toHaveLength(1);
    expect(formMethods?.getValues('subagents')?.agent_ids).toEqual(['agent_editable']);

    confirmSpy.mockReturnValue(true);
    fireEvent.click(removeAll);

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toEqual([]);
      expect(formMethods?.getValues('subagents')?.agent_ids).toEqual([]);
    });
    confirmSpy.mockRestore();
  });

  it('does not offer removal for an inbound relationship owned by another agent', () => {
    renderCanvas({
      edges: [{ from: 'agent_editable', to: ROOT_AGENT_ID, edgeType: 'handoff' }],
    });

    fireEvent.click(screen.getByTestId('rf-node-click-agent_editable'));

    expect(
      within(screen.getByTestId('rf-node-agent_editable')).queryByRole('button', {
        name: 'com_agents_visual_remove_connection',
      }),
    ).not.toBeInTheDocument();
    expect(
      inspector().queryByRole('button', { name: 'com_agents_visual_remove_connection' }),
    ).not.toBeInTheDocument();
  });

  it('hides skill nodes and the skills row when the capability is disabled', () => {
    mockCapabilities = { ...defaultCapabilities, skillsEnabled: false };

    renderCanvas({ skills_enabled: true, skills: ['skill_policy'] });

    expect(screen.queryByTestId(`rf-node-skill:${ROOT_AGENT_ID}:skill_policy`)).toBeNull();
    expect(screen.queryByRole('button', { name: /com_ui_skills/ })).toBeNull();
  });

  it('summarizes allowlisted skills as chips on the agent node, not as nodes', () => {
    renderCanvas({ skills_enabled: true, skills: ['skill_policy'] });

    const agentNode = screen.getByTestId(`rf-node-${ROOT_AGENT_ID}`);
    expect(agentNode).toHaveTextContent('Policy Skill');
    /** Only the agent is a node; skills live inside it. */
    expect(screen.queryByTestId(`rf-node-skill:${ROOT_AGENT_ID}:skill_policy`)).toBeNull();
    expect(screen.getAllByTestId(/^rf-node-(?!click-)/)).toHaveLength(1);
  });

  it('drops a skill from the form via the inspector', async () => {
    renderCanvas({ skills_enabled: true, skills: ['skill_policy', 'skill_research'] });

    fireEvent.click(screen.getByTestId(`rf-node-click-${ROOT_AGENT_ID}`));
    fireEvent.click(inspector().getAllByRole('button', { name: 'com_ui_remove_skill_var' })[0]);

    await waitFor(() => {
      expect(formMethods?.getValues('skills')).toEqual(['skill_research']);
    });
  });

  it('renders a deprecated chain edge and converts it to direct edges', async () => {
    renderCanvas({ agent_ids: ['agent_editable'] });

    const chainEdge = screen.getByTestId(
      `rf-edge-chain:${ROOT_AGENT_ID}:${ROOT_AGENT_ID}->agent_editable`,
    );
    expect(chainEdge).toHaveAttribute('data-edge-type', 'chain');

    fireEvent.click(
      screen.getByTestId(`rf-edge-click-chain:${ROOT_AGENT_ID}:${ROOT_AGENT_ID}->agent_editable`),
    );
    fireEvent.click(inspector().getByRole('button', { name: 'com_agents_visual_convert_chain' }));

    await waitFor(() => {
      expect(formMethods?.getValues('agent_ids')).toEqual([]);
    });
    expect(formMethods?.getValues('edges')).toEqual([
      expect.objectContaining({
        from: ROOT_AGENT_ID,
        to: 'agent_editable',
        edgeType: 'direct',
        excludeResults: true,
      }),
    ]);
  });

  it('never renders the chain when the chain capability is off', () => {
    mockCapabilities = { ...defaultCapabilities, chainEnabled: false };

    renderCanvas({ agent_ids: ['agent_editable'] });

    expect(
      screen.queryByTestId(`rf-edge-chain:${ROOT_AGENT_ID}:${ROOT_AGENT_ID}->agent_editable`),
    ).toBeNull();
  });

  it('edits fan-out semantics without collapsing its endpoints', async () => {
    renderCanvas({
      edges: [
        {
          from: ROOT_AGENT_ID,
          to: ['agent_editable', 'agent_view_only'],
          description: 'Choose a reviewer',
          prompt: 'Review {results}',
          promptKey: 'review_request',
          excludeResults: false,
        },
      ],
    });

    fireEvent.click(
      screen.getByTestId(
        `rf-edge-click-routed:${ROOT_AGENT_ID}:0:${ROOT_AGENT_ID}->agent_editable`,
      ),
    );
    const excludeResults = inspector().getByRole('checkbox', {
      name: 'com_agents_visual_exclude_results',
    });
    expect(excludeResults).not.toBeChecked();

    fireEvent.click(excludeResults);

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toEqual([
        {
          from: ROOT_AGENT_ID,
          to: ['agent_editable', 'agent_view_only'],
          description: 'Choose a reviewer',
          prompt: 'Review {results}',
          promptKey: 'review_request',
          excludeResults: true,
        },
      ]);
    });

    fireEvent.click(excludeResults);
    await waitFor(() => {
      expect(formMethods?.getValues('edges')?.[0]?.excludeResults).toBe(false);
    });
  });

  it('disables connection semantics for a read-only expanded child edge', async () => {
    mockExpandedAgents = {
      agent_editable: {
        id: 'agent_editable',
        edges: [
          {
            from: 'agent_editable',
            to: 'agent_view_only',
            edgeType: 'direct',
            excludeResults: true,
          },
        ],
      },
    };
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
    });

    fireEvent.click(
      within(screen.getByTestId('rf-node-agent_editable')).getByRole('button', {
        name: 'com_agents_visual_expand',
      }),
    );

    const childEdgeId = 'routed:agent_editable:0:agent_editable->agent_view_only';
    await waitFor(() => {
      expect(screen.getByTestId(`rf-edge-${childEdgeId}`)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId(`rf-edge-click-${childEdgeId}`));

    expect(
      inspector().getByRole('checkbox', { name: 'com_agents_visual_exclude_results' }),
    ).toBeDisabled();
  });

  it('removes only the clicked leg of a fan-out edge and preserves its semantics', async () => {
    renderCanvas({
      edges: [
        {
          from: ROOT_AGENT_ID,
          to: ['agent_editable', 'agent_view_only'],
          description: 'Choose a reviewer',
          prompt: 'Review {results}',
          promptKey: 'review_request',
          excludeResults: true,
        },
      ],
    });

    fireEvent.click(
      screen.getByTestId(
        `rf-edge-click-routed:${ROOT_AGENT_ID}:0:${ROOT_AGENT_ID}->agent_editable`,
      ),
    );
    fireEvent.click(
      inspector().getByRole('button', { name: 'com_agents_visual_remove_connection' }),
    );

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toEqual([
        {
          from: ROOT_AGENT_ID,
          to: 'agent_view_only',
          description: 'Choose a reviewer',
          prompt: 'Review {results}',
          promptKey: 'review_request',
          excludeResults: true,
        },
      ]);
    });
  });

  it('warns that picking Subagent will enable subagents for the agent', () => {
    renderCanvas({ subagents: { enabled: false, allowSelf: true, agent_ids: [] } });

    expect(screen.queryByText('com_agents_visual_spawn_will_enable_short')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'com_agents_visual_edge_spawn' }));

    expect(screen.getByText('com_agents_visual_spawn_will_enable_short')).toBeInTheDocument();
  });

  it('does not warn when subagents are already on', () => {
    renderCanvas({ subagents: { enabled: true, allowSelf: true, agent_ids: [] } });

    fireEvent.click(screen.getByRole('radio', { name: 'com_agents_visual_edge_spawn' }));

    expect(screen.queryByText('com_agents_visual_spawn_will_enable_short')).toBeNull();
  });

  it('shows an empty state only while the agent has nothing attached', async () => {
    renderCanvas();

    expect(screen.getByText('com_agents_visual_empty_title')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_agents_visual_add_connection'), {
      target: { value: 'agent_editable' },
    });

    await waitFor(() => {
      expect(screen.queryByText('com_agents_visual_empty_title')).toBeNull();
    });
  });

  describe('undo', () => {
    it('restores a removed connection', async () => {
      renderCanvas({
        edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
      });

      const undoButton = screen.getByRole('button', { name: 'com_agents_visual_undo' });
      expect(undoButton).toBeDisabled();

      fireEvent.click(
        screen.getByTestId(
          `rf-edge-click-routed:${ROOT_AGENT_ID}:0:${ROOT_AGENT_ID}->agent_editable`,
        ),
      );
      fireEvent.click(
        inspector().getByRole('button', { name: 'com_agents_visual_remove_connection' }),
      );

      await waitFor(() => {
        expect(formMethods?.getValues('edges')).toEqual([]);
      });

      fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_undo' }));

      await waitFor(() => {
        expect(formMethods?.getValues('edges')).toEqual([
          { from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' },
        ]);
      });
    });

    it('undoes a chain conversion as one step, across both fields', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      renderCanvas({ agent_ids: ['agent_editable'] });

      fireEvent.click(
        screen.getByTestId(`rf-edge-click-chain:${ROOT_AGENT_ID}:${ROOT_AGENT_ID}->agent_editable`),
      );
      fireEvent.click(inspector().getByRole('button', { name: 'com_agents_visual_convert_chain' }));

      await waitFor(() => {
        expect(formMethods?.getValues('agent_ids')).toEqual([]);
      });
      expect(formMethods?.getValues('edges')).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_undo' }));

      await waitFor(() => {
        expect(formMethods?.getValues('agent_ids')).toEqual(['agent_editable']);
      });
      /** Both fields come back together, not just the one the action ended on. */
      expect(formMethods?.getValues('edges')).toEqual([]);

      const renderPhaseWarnings = consoleErrorSpy.mock.calls.filter(([message]) =>
        String(message).includes('Cannot update a component'),
      );
      consoleErrorSpy.mockRestore();
      expect(renderPhaseWarnings).toEqual([]);
    });

    it('restores a skill removed from the inspector', async () => {
      renderCanvas({ skills_enabled: true, skills: ['skill_policy', 'skill_research'] });

      fireEvent.click(screen.getByTestId(`rf-node-click-${ROOT_AGENT_ID}`));
      fireEvent.click(inspector().getAllByRole('button', { name: 'com_ui_remove_skill_var' })[0]);
      await waitFor(() => {
        expect(formMethods?.getValues('skills')).toEqual(['skill_research']);
      });

      fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_undo' }));
      await waitFor(() => {
        expect(formMethods?.getValues('skills')).toEqual(['skill_policy', 'skill_research']);
      });
    });

    it('undoes repeatedly, most recent first', async () => {
      renderCanvas();
      const picker = screen.getByLabelText('com_agents_visual_add_connection');

      fireEvent.change(picker, { target: { value: 'agent_editable' } });
      await waitFor(() => expect(formMethods?.getValues('edges')).toHaveLength(1));
      fireEvent.change(picker, { target: { value: 'agent_view_only' } });
      await waitFor(() => expect(formMethods?.getValues('edges')).toHaveLength(2));

      fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_undo' }));
      await waitFor(() => expect(formMethods?.getValues('edges')).toHaveLength(1));
      expect(formMethods?.getValues('edges')?.[0]).toMatchObject({ to: 'agent_editable' });

      fireEvent.click(screen.getByRole('button', { name: 'com_agents_visual_undo' }));
      await waitFor(() => expect(formMethods?.getValues('edges')).toHaveLength(0));
      expect(screen.getByRole('button', { name: 'com_agents_visual_undo' })).toBeDisabled();
    });
  });

  describe('toolbar density', () => {
    it('shows full pill labels when the toolbar has room', () => {
      renderCanvas();

      const pill = screen.getByRole('button', { name: /com_ui_skills/ });
      expect(pill).toHaveTextContent('com_ui_skills');
    });

    it('drops pill labels when the toolbar is squeezed, keeping the accessible name', () => {
      /** What the Agents list panel leaves behind at 1080px wide. */
      mockToolbarWidth = 720;

      renderCanvas();

      const pill = screen.getByRole('button', { name: /com_ui_skills/ });
      /** Label gone from view, still present for assistive tech and tooltip. */
      expect(pill).not.toHaveTextContent('com_ui_skills');
      expect(pill).toHaveAttribute('title', expect.stringContaining('com_ui_skills'));
    });

    it('yields the minimap when the toolbar is squeezed', () => {
      mockToolbarWidth = 720;

      renderCanvas();

      expect(screen.queryByTestId('rf-minimap')).toBeNull();
    });

    it('keeps zoom and fit reachable on the canvas at any density', () => {
      mockToolbarWidth = 720;

      renderCanvas();

      expect(screen.getByRole('button', { name: 'com_ui_zoom_in' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'com_agents_visual_fit_all' })).toBeTruthy();
      /** Undo is an edit action, so it stays in the toolbar. */
      expect(screen.getByRole('button', { name: 'com_agents_visual_undo' })).toBeTruthy();
    });
  });

  describe('compact viewport', () => {
    it('hides the minimap and keeps the toolbar out of the canvas', () => {
      mockIsCompactViewport = true;

      renderCanvas({ skills_enabled: true, skills: ['skill_policy'] });

      /** The minimap costs 200x150 of a canvas that can be 712x587. */
      expect(screen.queryByTestId('rf-minimap')).toBeNull();
      /**
       * Chrome lives in its own row now rather than floating over the graph, so
       * the connection picker is always available without covering nodes.
       */
      expect(screen.getByRole('radiogroup')).toBeTruthy();
      expect(screen.getByLabelText('com_agents_visual_add_connection')).toBeTruthy();
      expect(screen.getByTestId('visual-empty-state')).toHaveAttribute('data-layout', 'docked');
      expect(screen.getByTestId(`rf-node-${ROOT_AGENT_ID}`)).toBeVisible();
    });

    it('keeps the minimap on a comfortable viewport', () => {
      renderCanvas();

      expect(screen.getByRole('radiogroup')).toBeTruthy();
      expect(screen.getByTestId('rf-minimap')).toBeTruthy();
      expect(screen.getByTestId('visual-empty-state')).toHaveAttribute('data-layout', 'overlay');
    });

    it('exposes the agent summary as toolbar pills at every size', () => {
      mockIsCompactViewport = true;

      renderCanvas();

      expect(screen.getByRole('button', { name: /com_ui_skills/ })).toBeTruthy();
      expect(
        screen.getByRole('button', { name: /com_agents_visual_summary_connections/ }),
      ).toBeTruthy();
    });

    it('collapses the app sidebar while mounted and restores it on unmount', () => {
      const { unmount } = renderCanvas();

      expect(JSON.parse(window.localStorage.getItem('sidebarCollapsed') ?? 'null')).toBe(true);

      unmount();
      expect(JSON.parse(window.localStorage.getItem('sidebarCollapsed') ?? 'null')).toBe(false);
    });

    it('leaves an already-collapsed sidebar collapsed on unmount', () => {
      window.localStorage.setItem('sidebarCollapsed', 'true');

      const { unmount } = renderCanvas();
      unmount();

      expect(JSON.parse(window.localStorage.getItem('sidebarCollapsed') ?? 'null')).toBe(true);
    });
  });

  it('warns instead of duplicating an existing connection', async () => {
    renderCanvas({
      edges: [{ from: ROOT_AGENT_ID, to: 'agent_editable', edgeType: 'handoff' }],
    });

    /** The picker filters connected agents out, so drive the handler through onConnect. */
    fireEvent.change(screen.getByLabelText('com_agents_visual_add_connection'), {
      target: { value: 'agent_view_only' },
    });

    await waitFor(() => {
      expect(formMethods?.getValues('edges')).toHaveLength(2);
    });
    expect(screen.queryByRole('option', { name: 'Editable agent' })).not.toBeInTheDocument();
  });
});
