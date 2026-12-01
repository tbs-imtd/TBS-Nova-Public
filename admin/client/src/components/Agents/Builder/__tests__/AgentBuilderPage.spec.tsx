/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PermissionBits } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import type {
  Agent,
  AgentMetadataTranslationRequest,
  AgentMetadataTranslationResponse,
  ModelReasoningEffort,
} from 'librechat-data-provider';
import AgentBuilderPage from '../AgentBuilderPage';

let mockCurrentRole = 'USER';
type CreatorChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
};

const defaultAgentCapabilities = {
  codeEnabled: false,
  webSearchEnabled: false,
  artifactsEnabled: false,
  contextEnabled: false,
  fileSearchEnabled: false,
  toolsEnabled: false,
  actionsEnabled: false,
  skillsEnabled: false,
  subagentsEnabled: false,
};

let mockCurrentUserId = 'user-123';
let mockResourcePermissionBits = PermissionBits.EDIT;
let mockAgentById: Agent | null = null;
let mockShowToast = jest.fn();
let mockAgentCapabilities = { ...defaultAgentCapabilities };
let mockAgentQueryData: Partial<Agent> | null = null;
let mockExpandedAgentQueryData: Partial<Agent> | null = null;
let mockCreateAgentMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<{ id: string }>>;
let mockUpdateAgentMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<unknown>>;
let mockUploadAgentAvatarMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<unknown>>;
let mockSkillsData = {
  skills: [
    { _id: 'skill_policy', name: 'Policy Skill' },
    { _id: 'skill_research', name: 'Research Skill' },
  ],
};
let mockTranslateMutateAsync: jest.MockedFunction<
  (payload: AgentMetadataTranslationRequest) => Promise<AgentMetadataTranslationResponse>
> = jest.fn();
let mockTranslateLoading = false;
let mockStartupConfig:
  | {
      agentBuilder?: {
        builderProvider?: string;
        builderModel?: string;
        runtimeProvider?: string;
        runtimeModel?: string;
        runtimeReasoningEffort?: ModelReasoningEffort;
        runtimeAllowUserReasoningOverride?: boolean;
        translationProvider?: string;
        translationModel?: string;
      };
    }
  | undefined = {};

beforeEach(() => {
  Element.prototype.scrollIntoView = jest.fn();
  mockCurrentRole = 'USER';
  mockCurrentUserId = 'user-123';
  mockResourcePermissionBits = PermissionBits.EDIT;
  mockAgentById = null;
  mockAgentCapabilities = { ...defaultAgentCapabilities };
  mockAgentQueryData = null;
  mockExpandedAgentQueryData = null;
  mockCreateAgentMutateAsync = jest.fn().mockResolvedValue({ id: 'agent_created_complex' });
  mockUpdateAgentMutateAsync = jest.fn().mockResolvedValue({});
  mockUploadAgentAvatarMutateAsync = jest.fn().mockResolvedValue({});
  mockSkillsData = {
    skills: [
      { _id: 'skill_policy', name: 'Policy Skill' },
      { _id: 'skill_research', name: 'Research Skill' },
    ],
  };
  mockShowToast = jest.fn();
  mockTranslateMutateAsync = jest.fn();
  mockCreateAgentMutateAsync = jest.fn(
    async (_payload: unknown): Promise<{ id: string }> => ({
      id: 'agent_created',
    }),
  );
  mockUpdateAgentMutateAsync = jest.fn(
    async (_payload: unknown): Promise<unknown> => createMockAgent(),
  );
  mockTranslateLoading = false;
  mockStartupConfig = {
    agentBuilder: {
      builderProvider: 'azureOpenAI',
      builderModel: 'gpt-5.4',
      runtimeProvider: 'openAI',
      runtimeModel: 'gpt-4.1',
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
    },
  };
});

jest.mock('recoil', () => ({
  useRecoilValue: () => 'en',
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    lang: 'lang',
  },
}));

jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }) => <>{children}</>,
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
}));

jest.mock('@librechat/client', () => {
  const mockReact = jest.requireActual('react') as typeof import('react');

  const Button = ({ children, variant: _variant, size: _size, ...props }) => (
    <button {...props}>{children}</button>
  );
  const Switch = ({
    checked,
    onCheckedChange,
    ...props
  }: {
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  }) => (
    <button
      type="button"
      aria-pressed={checked === true}
      onClick={() => onCheckedChange?.(checked !== true)}
      {...props}
    />
  );
  const Input = mockReact.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
    (props, ref) => <input ref={ref} {...props} />,
  );
  const Label = ({ children, ...props }) => <label {...props}>{children}</label>;
  const OGDialog = ({ children }) => <div>{children}</div>;
  const OGDialogTrigger = ({ children }) => <>{children}</>;
  const OGDialogTemplate = ({ main, selection, title }) => (
    <div>
      <h2>{title}</h2>
      {main}
      {selection}
    </div>
  );
  const Textarea = mockReact.forwardRef<
    HTMLTextAreaElement,
    React.TextareaHTMLAttributes<HTMLTextAreaElement>
  >((props, ref) => <textarea ref={ref} {...props} />);

  return {
    Button,
    Input,
    Switch,
    Label,
    OGDialog,
    OGDialogTemplate,
    OGDialogTrigger,
    Textarea,
    useToastContext: () => ({ showToast: mockShowToast }),
  };
});

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({ user: { id: mockCurrentUserId, role: mockCurrentRole } }),
  useHasAccess: () => true,
  useLocalize: () => (key) => key,
  useResourcePermissions: () => ({
    hasPermission: (permission: number) => (mockResourcePermissionBits & permission) === permission,
    hasExplicitPermission: (permission: number) =>
      (mockResourcePermissionBits & permission) === permission,
    isAuthor: false,
    isLoading: false,
    permissionBits: mockResourcePermissionBits,
    explicitPermissionBits: mockResourcePermissionBits,
  }),
}));

jest.mock('~/Providers', () => ({
  AgentPanelProvider: ({ children }) => <>{children}</>,
  useAgentPanelContext: () => ({
    regularTools: [],
    mcpServersMap: {},
    availableMCPServers: [],
    agentsConfig: { capabilities: {} },
    setCurrentAgentId: jest.fn(),
  }),
  useFileMapContext: () => ({}),
}));

jest.mock('~/data-provider', () => ({
  useCreateAgentMutation: () => ({ mutateAsync: mockCreateAgentMutateAsync }),
  useDeleteAgentMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useGetAgentByIdQuery: () => ({ data: mockAgentById ?? mockAgentQueryData, isLoading: false }),
  useGetAgentDeletePreviewQuery: () => ({ data: null, isLoading: false }),
  useGetAgentFiles: () => ({ data: [] }),
  useGetExpandedAgentByIdQuery: () => ({
    data: mockAgentById ?? mockExpandedAgentQueryData,
    isLoading: false,
  }),
  useGetAgentCategoriesQuery: () => ({ data: [] }),
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
  useListSkillsQuery: () => ({ data: mockSkillsData }),
  useSubmitAgentForReviewMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useTransferAgentOwnershipMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useTranslateAgentMetadataMutation: () => ({
    mutateAsync: mockTranslateMutateAsync,
    isLoading: mockTranslateLoading,
  }),
  useUpdateAgentMutation: () => ({ mutateAsync: mockUpdateAgentMutateAsync }),
  useUploadAgentAvatarMutation: () => ({ mutateAsync: mockUploadAgentAvatarMutateAsync }),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useSearchPrincipalsQuery: () => ({
    data: { results: [] },
    isLoading: false,
  }),
}));

jest.mock('~/components/SidePanel/Agents/AgentPanel', () => ({
  composeAgentUpdatePayload: (data: AgentForm) => ({
    payload: {
      ...data,
      name: data.name_en || data.name_fr || data.name,
    },
    provider: 'openAI',
    model: 'gpt-5.4',
  }),
  isAvatarUploadOnlyDirty: () => false,
  persistAvatarChanges: jest.fn(),
}));

jest.mock('~/utils', () => {
  const actual = jest.requireActual('~/utils') as object;
  return {
    ...actual,
    buildAgentToolsPayload: () => [],
    getContactDisplayName: () => '',
    processAgentOption: () => ({
      context_files: [],
      knowledge_files: [],
      code_files: [],
    }),
    renderAgentAvatar: () => <div data-testid="avatar-preview" />,
  };
});

jest.mock('~/hooks/Agents/useAgentCapabilities', () => ({
  __esModule: true,
  default: () => mockAgentCapabilities,
}));

jest.mock('~/hooks/MCP/useVisibleTools', () => ({
  useVisibleTools: () => ({
    toolIds: [],
    mcpServerNames: [],
  }),
}));

jest.mock('~/components/SidePanel/Agents/AgentAvatar', () => () => (
  <div data-testid="agent-avatar" />
));
jest.mock('~/components/SidePanel/Agents/AgentCategorySelector', () => () => (
  <div data-testid="agent-category-selector" />
));
jest.mock('~/components/SidePanel/Agents/Instructions', () => () => (
  <div data-testid="instructions-panel" />
));
jest.mock('~/components/SidePanel/Agents/Search/Form', () => () => (
  <div data-testid="search-form" />
));
jest.mock('~/components/SidePanel/Agents/FileSearch', () => () => (
  <div data-testid="file-search" />
));
jest.mock('~/components/SidePanel/Agents/FileContext', () => () => (
  <div data-testid="file-context" />
));
jest.mock('~/components/SidePanel/Agents/Artifacts', () => () => (
  <div data-testid="artifacts-panel" />
));
jest.mock('~/components/SidePanel/Agents/Code/Form', () => () => <div data-testid="code-form" />);
jest.mock('~/components/SidePanel/Agents/MCPTools', () => () => <div data-testid="mcp-tools" />);
jest.mock('~/components/SidePanel/Agents/AgentTool', () => () => <div data-testid="agent-tool" />);
jest.mock('~/components/SidePanel/Agents/Advanced/AgentSubagents', () => () => (
  <div data-testid="agent-subagents" />
));
jest.mock('~/components/Tools', () => ({
  ToolSelectDialog: () => null,
  MCPToolSelectDialog: () => null,
}));
jest.mock('~/components/Skills/dialogs', () => ({
  SkillSelectDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="skill-select-dialog" /> : null,
}));
jest.mock('../Wizard/steps/StepModel', () => ({
  __esModule: true,
  default: function MockStepModel() {
    const { useFormContext } = jest.requireActual(
      'react-hook-form',
    ) as typeof import('react-hook-form');
    const { watch, setValue } = useFormContext<AgentForm>();
    const provider = watch('provider');
    const resolvedProvider = typeof provider === 'string' ? provider : (provider?.value ?? '');
    const model = watch('model') ?? '';
    const reasoningEffort = watch('reasoning_effort') ?? '';
    const allowReasoningOverride = watch('allow_reasoning_effort_override');

    return (
      <div
        data-testid="step-model"
        data-provider={resolvedProvider}
        data-model={model}
        data-reasoning-effort={reasoningEffort}
        data-allow-reasoning-override={String(allowReasoningOverride)}
      >
        <button
          type="button"
          data-testid="set-reasoning-high"
          onClick={() => setValue('reasoning_effort', 'high' as AgentForm['reasoning_effort'])}
        />
        <button
          type="button"
          data-testid="lock-reasoning"
          onClick={() => setValue('allow_reasoning_effort_override', false)}
        />
      </div>
    );
  },
}));
jest.mock('../Wizard/steps/StepAdvanced', () => ({
  __esModule: true,
  default: ({ showSubagents }: { showSubagents?: boolean }) => (
    <div data-testid="step-advanced" data-show-subagents={String(showSubagents)} />
  ),
}));
jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content?: string }) => (
    <div data-testid="builder-markdown-render">{content}</div>
  ),
}));

jest.mock('../ChatCreator/useAgentCreatorChat', () => {
  const mockReact = jest.requireActual('react') as typeof import('react');

  return {
    useAgentCreatorChat: () => {
      const [messages, setMessages] = mockReact.useState<CreatorChatMessage[]>([]);

      return {
        messages,
        isStreaming: false,
        error: null,
        clearChat: () => setMessages([]),
        sendMessage: async (text: string) => {
          const assistantContent =
            text === 'draft config'
              ? `Here is the draft:

\`\`\`json
{
  "name_en": "IT Policy Research Advisor",
  "name_fr": "Conseiller en recherche sur les politiques de TI",
  "description_en": "Bilingual internal policy agent for IT teams.",
  "description_fr": "Agent interne bilingue pour les equipes des politiques de TI.",
  "instructions": "Answer in plain language and cite policy sources when possible.",
  "category": "general",
  "execute_code": false,
  "web_search": false,
  "file_search": false,
  "artifacts": false,
  "skills_enabled": true,
  "skills": ["skill_policy", "skill_research"],
  "subagents": {
    "enabled": true,
    "allowSelf": false,
    "agent_ids": ["agent_researcher", "agent_critic"]
  }
}
\`\`\`

Any changes before moving to Configure?`
              : `built ${text}`;

          setMessages((prev) => [
            ...prev,
            { id: `user-${text}`, role: 'user', content: text },
            { id: `assistant-${text}`, role: 'assistant', content: assistantContent },
          ]);
          return true;
        },
      };
    },
  };
});

function createMockAgent(author: string | null = mockCurrentUserId): Agent {
  return {
    _id: 'agent-resource-123',
    id: 'agent_test_owner',
    name: 'Owner Test Agent',
    name_en: 'Owner Test Agent',
    name_fr: 'Agent de test du proprietaire',
    author,
    authorName: 'Test User',
    description: 'Agent used for ownership tests.',
    description_en: 'Agent used for ownership tests.',
    description_fr: 'Agent utilise pour les tests de propriete.',
    created_at: Date.now(),
    avatar: null,
    provider: 'openAI',
    model: 'gpt-4.1',
    model_parameters: {
      temperature: null,
      maxContextTokens: null,
      max_context_tokens: null,
      max_output_tokens: null,
      top_p: null,
      frequency_penalty: null,
      presence_penalty: null,
    },
  };
}

function renderPage(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/agents/new" element={<AgentBuilderPage />} />
        <Route path="/agents/:agentId/edit" element={<AgentBuilderPage />} />
        <Route path="/c/new" element={<ChatRouteProbe />} />
        <Route path="/agents" element={<div data-testid="agents-marketplace" />} />
      </Routes>
    </MemoryRouter>,
  );
}

function ChatRouteProbe() {
  const { useLocation } = jest.requireActual(
    'react-router-dom',
  ) as typeof import('react-router-dom');
  const location = useLocation();

  return <div data-testid="chat-route">{`${location.pathname}${location.search}`}</div>;
}

describe('AgentBuilderPage describe flow', () => {
  it('shows ownership controls for the current agent author', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    mockResourcePermissionBits = PermissionBits.VIEW | PermissionBits.EDIT;

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    expect(await screen.findByText('com_agents_transfer_ownership')).toBeInTheDocument();
    expect(screen.getAllByText('com_agents_delete_this_agent')[0]).toBeInTheDocument();
  });

  it('hides ownership transfer for editors without owner permission', async () => {
    mockAgentById = createMockAgent('different-user');
    mockResourcePermissionBits = PermissionBits.VIEW | PermissionBits.EDIT;

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    await waitFor(() => {
      expect(screen.queryByText('com_agents_transfer_ownership')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('com_agents_delete_this_agent')).not.toBeInTheDocument();
  });

  it('hides ownership controls for non-authors even when they have delete permission', async () => {
    mockAgentById = createMockAgent('different-user');
    mockResourcePermissionBits =
      PermissionBits.VIEW | PermissionBits.EDIT | PermissionBits.DELETE | PermissionBits.SHARE;

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    await waitFor(() => {
      expect(screen.queryByText('com_agents_transfer_ownership')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('com_agents_delete_this_agent')).not.toBeInTheDocument();
  });

  it('sends admins who are not the agent owner to Admin Center', async () => {
    mockCurrentRole = 'ADMIN';
    mockAgentById = createMockAgent(null);
    mockResourcePermissionBits = PermissionBits.VIEW;

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    expect(await screen.findByText('com_agents_admin_managed_title')).toBeInTheDocument();
    expect(screen.queryByText('com_agents_transfer_ownership')).not.toBeInTheDocument();
  });

  it('does not expose a builder model picker to admins', () => {
    mockCurrentRole = 'ADMIN';

    renderPage('/agents/new?tab=describe');

    expect(screen.queryByTestId('builder-model-picker')).not.toBeInTheDocument();
  });

  it('prefills the runtime provider and model from startup builder defaults', async () => {
    mockStartupConfig = {
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        runtimeReasoningEffort: 'none',
        runtimeAllowUserReasoningOverride: false,
      },
    };

    renderPage('/agents/new?tab=describe');

    fireEvent.click(screen.getByText('com_agents_builder_describe_review'));

    const stepModel = await screen.findByTestId('step-model');
    expect(stepModel).toHaveAttribute('data-provider', 'openAI');
    expect(stepModel).toHaveAttribute('data-model', 'gpt-4.1');
    expect(stepModel).toHaveAttribute('data-reasoning-effort', 'none');
    expect(stepModel).toHaveAttribute('data-allow-reasoning-override', 'false');
  });

  it('shows locked reasoning state in the preview rail', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.click(screen.getByText('com_agents_builder_describe_review'));
    fireEvent.click(screen.getByLabelText('com_agents_builder_preview_title'));
    fireEvent.click(await screen.findByTestId('set-reasoning-high'));
    fireEvent.click(screen.getByTestId('lock-reasoning'));

    expect(await screen.findByText('com_agents_builder_preview_reasoning')).toBeInTheDocument();
    expect(screen.getByText('com_ui_high / com_ui_locked')).toBeInTheDocument();
  });

  it('starts with the localized empty state instead of a seeded assistant greeting', () => {
    renderPage('/agents/new?tab=describe');

    expect(screen.getByText('com_agents_builder_page_describe_title')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_page_describe_desc')).toBeInTheDocument();
    expect(screen.queryByText('welcome')).not.toBeInTheDocument();
  });

  it('preserves describe chat history when switching to configure and back', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByPlaceholderText('com_agents_builder_chat_placeholder'), {
      target: { value: 'policy helper' },
    });
    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    fireEvent.click(iconButtons[iconButtons.length - 1]);

    await screen.findByText('built policy helper');

    fireEvent.click(screen.getByText('com_agents_builder_describe_review'));
    const stepModel = await screen.findByTestId('step-model');
    expect(stepModel).toHaveAttribute('data-provider', 'openAI');
    expect(stepModel).toHaveAttribute('data-model', 'gpt-4.1');

    fireEvent.click(screen.getByText('com_agents_builder_tab_describe'));

    await waitFor(() => {
      expect(screen.getByText('policy helper')).toBeInTheDocument();
      expect(screen.getByText('built policy helper')).toBeInTheDocument();
    });
  });

  it('renders assistant replies through the markdown renderer', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByPlaceholderText('com_agents_builder_chat_placeholder'), {
      target: { value: 'policy helper' },
    });
    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    fireEvent.click(iconButtons[iconButtons.length - 1]);

    await waitFor(() => {
      const assistantReplies = screen.getAllByTestId('builder-markdown-render');
      expect(assistantReplies[assistantReplies.length - 1]).toHaveTextContent(
        'built policy helper',
      );
    });
    expect(screen.queryByText('welcome')).not.toBeInTheDocument();
  });

  it('offers Describe prompt starters that populate the input', () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.click(screen.getByText('com_agents_builder_describe_starter_research_title'));

    expect(screen.getByPlaceholderText('com_agents_builder_chat_placeholder')).toHaveValue(
      'com_agents_builder_describe_starter_research_prompt',
    );
  });

  it('renders extracted builder JSON as a readable draft summary card', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByPlaceholderText('com_agents_builder_chat_placeholder'), {
      target: { value: 'draft config' },
    });
    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    fireEvent.click(iconButtons[iconButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByTestId('agent-builder-draft-card')).toBeInTheDocument();
      expect(screen.getByTestId('agent-builder-draft-name-en')).toHaveTextContent(
        'IT Policy Research Advisor',
      );
      expect(screen.getByTestId('agent-builder-draft-skills')).toHaveTextContent(
        'com_ui_x_selected',
      );
      expect(screen.getByTestId('agent-builder-draft-subagents')).toHaveTextContent(
        'com_ui_x_selected',
      );
      expect(screen.queryByText(/"name_en"/)).not.toBeInTheDocument();
    });
  });

  it('creates a complex described agent and returns to the marketplace', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      skillsEnabled: true,
      subagentsEnabled: true,
    };

    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByPlaceholderText('com_agents_builder_chat_placeholder'), {
      target: { value: 'draft config' },
    });
    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    fireEvent.click(iconButtons[iconButtons.length - 1]);

    await screen.findByTestId('agent-builder-draft-card');
    fireEvent.click(screen.getByText('com_agents_builder_describe_review'));

    await screen.findByDisplayValue('IT Policy Research Advisor');
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(mockCreateAgentMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(mockCreateAgentMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        name_en: 'IT Policy Research Advisor',
        description_en: 'Bilingual internal policy agent for IT teams.',
        instructions: 'Answer in plain language and cite policy sources when possible.',
        skills_enabled: true,
        skills: ['skill_policy', 'skill_research'],
        subagents: {
          enabled: true,
          allowSelf: false,
          agent_ids: ['agent_researcher', 'agent_critic'],
        },
      }),
    );

    expect(await screen.findByTestId('agents-marketplace')).toBeInTheDocument();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_agent_created',
    });
  });

  it('waits for the governed Describe assignment in startup config', async () => {
    mockStartupConfig = undefined;

    const view = renderPage('/agents/new?tab=describe');

    const input = screen.getByPlaceholderText(
      'com_agents_builder_chat_placeholder',
    ) as HTMLTextAreaElement;

    fireEvent.change(input, {
      target: { value: 'policy helper' },
    });

    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    expect(iconButtons[iconButtons.length - 1]).toBeDisabled();

    mockStartupConfig = {
      agentBuilder: {
        builderProvider: 'azureOpenAI',
        builderModel: 'gpt-5.4',
        runtimeProvider: 'openAI',
        runtimeModel: 'gpt-4.1',
      },
    };

    view.rerender(
      <MemoryRouter initialEntries={['/agents/new?tab=describe']}>
        <Routes>
          <Route path="/agents/new" element={<AgentBuilderPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(iconButtons[iconButtons.length - 1]).not.toBeDisabled();
    });
  });

  it('keeps the input when no Describe assignment is available', async () => {
    mockStartupConfig = {
      ...(mockStartupConfig ?? {}),
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        builderProvider: '',
        builderModel: '',
      },
    };

    renderPage('/agents/new?tab=describe');

    const input = screen.getByPlaceholderText(
      'com_agents_builder_chat_placeholder',
    ) as HTMLTextAreaElement;

    fireEvent.change(input, {
      target: { value: 'policy helper' },
    });

    const iconButtons = screen
      .getAllByRole('button')
      .filter((button) => (button.textContent ?? '').trim().length === 0);
    expect(iconButtons[iconButtons.length - 1]).toBeDisabled();
    expect(input.value).toBe('policy helper');
  });

  it('keeps advanced settings collapsed by default in configure mode', async () => {
    renderPage('/agents/new');

    expect(screen.getByText('com_agents_builder_summary_title')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_summary_desc')).toBeInTheDocument();

    const advancedToggle = screen.getByRole('button', {
      name: /com_agents_builder_advanced_heading/,
    });

    expect(advancedToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('step-advanced')).not.toBeInTheDocument();

    fireEvent.click(advancedToggle);

    await waitFor(() => {
      expect(advancedToggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('step-advanced')).toBeInTheDocument();
    });
  });

  it('shows and toggles skills when the capability and permission are available', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      skillsEnabled: true,
    };

    renderPage('/agents/new');

    const skillsToggle = screen.getByLabelText('com_ui_skills_enable_toggle');
    expect(skillsToggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(skillsToggle);

    await waitFor(() => {
      expect(skillsToggle).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getAllByText('com_ui_skills_enabled_all_hint').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText('com_ui_add_skills'));

    expect(screen.getByTestId('skill-select-dialog')).toBeInTheDocument();
  });

  it('shows subagents as a first-class configure section and hides the duplicate advanced block', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      subagentsEnabled: true,
    };

    renderPage('/agents/new');

    expect(screen.getByText('com_agents_builder_subagents_desc')).toBeInTheDocument();
    expect(screen.getByTestId('agent-subagents')).toBeInTheDocument();

    const advancedToggle = screen.getByRole('button', {
      name: /com_agents_builder_advanced_heading/,
    });

    fireEvent.click(advancedToggle);

    await waitFor(() => {
      expect(screen.getByTestId('step-advanced')).toHaveAttribute('data-show-subagents', 'false');
    });
  });

  it('hydrates skills, subagents, handoffs, and chain settings when editing an agent', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      skillsEnabled: true,
      subagentsEnabled: true,
    };
    mockAgentQueryData = {
      id: 'agent_primary',
      version: 2,
      name: 'Hydrated Agent',
      name_en: 'Hydrated Agent',
      description: 'Existing configuration',
      instructions: 'Use the configured skills and subagents.',
      provider: 'openAI',
      model: 'gpt-4.1',
      skills: ['skill_policy'],
      skills_enabled: true,
      subagents: {
        enabled: true,
        allowSelf: true,
        agent_ids: ['agent_child'],
      },
      edges: [{ from: 'agent_primary', to: 'agent_handoff', edgeType: 'handoff' }],
      agent_ids: ['agent_chain'],
      category: 'general',
      visibility: 'private',
      dataClassification: 'unclassified',
    };

    renderPage('/agents/agent_primary/edit?tab=configure');

    expect(await screen.findByText('Policy Skill')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_summary_skills_limited')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_subagents_current')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('com_agents_builder_preview_title'));

    expect(
      await screen.findAllByText('com_ui_agent_subagents_allow_self / com_ui_x_selected'),
    ).not.toHaveLength(0);
    expect(screen.getAllByText('com_ui_x_selected').length).toBeGreaterThanOrEqual(3);
  });

  it('does not label empty subagents as self-spawn when self-spawn is disabled', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      subagentsEnabled: true,
    };
    mockAgentQueryData = {
      id: 'agent_no_subagent_targets',
      version: 2,
      name: 'No Delegates Agent',
      name_en: 'No Delegates Agent',
      description: 'Existing configuration',
      instructions: 'Do not delegate.',
      provider: 'openAI',
      model: 'gpt-4.1',
      subagents: {
        enabled: true,
        allowSelf: false,
        agent_ids: [],
      },
      category: 'general',
      visibility: 'private',
      dataClassification: 'unclassified',
    };

    renderPage('/agents/agent_no_subagent_targets/edit?tab=configure');

    expect(
      await screen.findAllByText('com_agents_builder_subagents_no_delegates'),
    ).not.toHaveLength(0);
    expect(
      screen.queryByText('com_agents_builder_subagents_self_spawn_only'),
    ).not.toBeInTheDocument();
  });

  it('returns to the marketplace with a success toast after creating an agent', async () => {
    renderPage('/agents/new');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(screen.getByTestId('agents-marketplace')).toBeInTheDocument();
    });
    expect(mockCreateAgentMutateAsync).toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_agent_created',
    });
  });

  it('returns to the marketplace with a success toast after updating an agent', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPage('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.change(
      await screen.findByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Updated policy advisor' },
      },
    );
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));

    await waitFor(() => {
      expect(screen.getByTestId('agents-marketplace')).toBeInTheDocument();
    });
    expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        agent_id: 'agent_test_owner',
        data: expect.objectContaining({
          name: 'Updated policy advisor',
          name_en: 'Updated policy advisor',
          name_fr: 'Agent de test du proprietaire',
        }),
      }),
    );
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_agent_updated',
    });
  });

  it('disables translation when no translation model is configured', () => {
    mockStartupConfig = {
      ...(mockStartupConfig ?? {}),
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        translationProvider: '',
        translationModel: '',
      },
    };

    renderPage('/agents/new');

    expect(screen.getByText('com_agents_builder_translate_to_french')).toBeDisabled();
    expect(screen.getByText('com_agents_builder_translate_to_english')).toBeDisabled();
    expect(screen.getByText('com_agents_builder_translate_unavailable')).toBeInTheDocument();
  });

  it('enables translation when English metadata exists and French targets are blank', () => {
    renderPage('/agents/new');

    const translateButton = screen.getByText(
      'com_agents_builder_translate_to_french',
    ) as HTMLButtonElement;
    expect(translateButton).toBeDisabled();

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );

    expect(translateButton).not.toBeDisabled();
  });

  it('enables translation to English when French metadata exists and English targets are blank', () => {
    renderPage('/agents/new');

    const translateButton = screen.getByText(
      'com_agents_builder_translate_to_english',
    ) as HTMLButtonElement;
    expect(translateButton).toBeDisabled();

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_fr'),
      {
        target: { value: 'Conseiller en politiques' },
      },
    );

    expect(translateButton).not.toBeDisabled();
  });

  it('fills blank French fields from the translation response', async () => {
    mockTranslateMutateAsync.mockResolvedValue({
      name_fr: 'Conseiller en politiques',
      description_fr: 'Agent bilingue pour les equipes internes.',
      translatedFields: ['name_fr', 'description_fr'],
      skippedFields: [],
    });

    renderPage('/agents/new');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );
    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_en'),
      {
        target: { value: 'Bilingual internal policy assistant.' },
      },
    );

    fireEvent.click(screen.getByText('com_agents_builder_translate_to_french'));

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_fr'),
      ).toHaveValue('Conseiller en politiques');
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_fr'),
      ).toHaveValue('Agent bilingue pour les equipes internes.');
    });

    expect(mockShowToast).toHaveBeenCalledWith({
      message:
        'com_agents_builder_translate_to_french_success: com_agents_builder_identity_name_fr, com_agents_builder_identity_description_fr',
    });
    expect(mockTranslateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'en_to_fr',
      }),
    );
  });

  it('preserves user-entered French fields when translation returns overlapping data', async () => {
    mockTranslateMutateAsync.mockResolvedValue({
      name_fr: 'Nom remplace',
      description_fr: 'Description traduite',
      translatedFields: ['description_fr'],
      skippedFields: ['name_fr'],
    });

    renderPage('/agents/new');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );
    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_fr'),
      {
        target: { value: 'Nom deja saisi' },
      },
    );
    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_en'),
      {
        target: { value: 'Bilingual internal policy assistant.' },
      },
    );

    fireEvent.click(screen.getByText('com_agents_builder_translate_to_french'));

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_fr'),
      ).toHaveValue('Nom deja saisi');
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_fr'),
      ).toHaveValue('Description traduite');
    });
  });

  it('fills blank English fields from the translation response', async () => {
    mockTranslateMutateAsync.mockResolvedValue({
      name_en: 'Bilingual communications reviewer',
      description_en: 'Reviews bilingual communications for consistency.',
      translatedFields: ['name_en', 'description_en'],
      skippedFields: [],
    });

    renderPage('/agents/new');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_fr'),
      {
        target: { value: 'Revisueur des communications bilingues' },
      },
    );
    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_fr'),
      {
        target: { value: 'Revise les communications bilingues.' },
      },
    );

    fireEvent.click(screen.getByText('com_agents_builder_translate_to_english'));

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      ).toHaveValue('Bilingual communications reviewer');
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_en'),
      ).toHaveValue('Reviews bilingual communications for consistency.');
    });

    expect(mockShowToast).toHaveBeenCalledWith({
      message:
        'com_agents_builder_translate_to_english_success: com_agents_builder_identity_name_en, com_agents_builder_identity_description_en',
    });
    expect(mockTranslateMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: 'fr_to_en',
      }),
    );
  });
});
