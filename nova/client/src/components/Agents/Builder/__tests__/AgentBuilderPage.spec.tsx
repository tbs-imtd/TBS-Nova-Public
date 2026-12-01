/**
 * @jest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router-dom';
import {
  AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION,
  AGENT_SELF_REFERENCE,
  AgentBuilderClusterResolutionError,
  DataClassification,
  PermissionBits,
  Tools,
} from 'librechat-data-provider';
import type {
  Action,
  Agent,
  AgentBuilderCapabilityManifestV1,
  AgentBuilderCatalogSearchParams,
  AgentBuilderCatalogSearchResultV1,
  AgentBuilderClusterCreateResponse,
  AgentBuilderClarificationToolInputV1,
  AgentBuilderDraftResolutionResultV1,
  AgentDraftBundleV1,
  AgentDraftV1,
  AgentMetadataTranslationRequest,
  AgentMetadataTranslationResponse,
  ModelReasoningEffort,
  TPlugin,
} from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import AgentBuilderPage from '../AgentBuilderPage';

let mockCurrentRole = 'USER';
type TestEndpointsConfig = {
  agents: { allowedProviders: string[] };
  openAI: Record<string, never>;
  azureOpenAI?: Record<string, never>;
};
type CreatorChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  isIncomplete?: boolean;
  clarification?: AgentBuilderClarificationToolInputV1;
  agentPlan?: AgentDraftBundleV1;
};

const mockAgentDraft = {
  schema_version: 'agent-draft/v1',
  draft_key: 'primary',
  direct: {
    identity: {
      name_en: 'IT Policy Research Advisor',
      name_fr: 'Conseiller en recherche sur les politiques de TI',
      description_en: 'Bilingual internal policy agent for IT teams.',
      description_fr: 'Agent interne bilingue pour les équipes des politiques de TI.',
    },
    instructions: 'Answer in plain language and cite policy sources when possible.',
    conversation_starters: ['Summarize this policy'],
    conversation_starters_fr: ['Résumez cette politique'],
    data_classification: DataClassification.unclassified,
    capabilities: {
      execute_code: false,
      web_search: false,
      file_search: false,
      artifacts: 'disabled',
      end_after_tools: false,
      hide_sequential_outputs: false,
    },
    visual_identity: {
      mode: 'category',
      icon_ref: null,
    },
    reasoning: {
      effort: null,
      allow_user_override: true,
    },
    model_parameters: {
      max_output_tokens: null,
    },
    recursion_limit: null,
    support_contact: null,
  },
  catalog: {
    category: { ref: 'category:general', label: 'General' },
    tool_refs: [],
    mcp_tool_refs: [],
    skills: {
      mode: 'selected',
      refs: [
        { ref: 'skill:policy', label: 'Policy Skill' },
        { ref: 'skill:research', label: 'Research Skill' },
      ],
    },
    subagents: {
      enabled: true,
      allow_self: false,
      refs: [
        { ref: 'agent:researcher', label: 'Researcher' },
        { ref: 'agent:critic', label: 'Critic' },
      ],
    },
  },
  transactional: {
    relationship_intent: 'none',
  },
  post_create: {
    knowledge_sources_requested: false,
    file_uploads_requested: false,
    avatar_upload_requested: false,
    visibility_intent: 'private',
    publication_requested: false,
    action_setup_requests: [],
    notes: [],
  },
} satisfies AgentDraftV1;

function createMockDraftResolution(
  bundle: AgentDraftBundleV1,
): AgentBuilderDraftResolutionResultV1 {
  return {
    status: 'resolved',
    bundle,
    resolutions: [],
    issues: [],
    resolved: {
      data_classification: DataClassification.unclassified,
      root_draft_key: 'primary',
      runtime_defaults: {
        provider: 'openAI',
        model: 'gpt-4.1',
      },
      drafts: [
        {
          draft_key: 'primary',
          name_en: mockAgentDraft.direct.identity.name_en,
          name_fr: mockAgentDraft.direct.identity.name_fr,
          description_en: mockAgentDraft.direct.identity.description_en,
          description_fr: mockAgentDraft.direct.identity.description_fr,
          instructions: mockAgentDraft.direct.instructions,
          conversation_starters: mockAgentDraft.direct.conversation_starters,
          conversation_starters_fr: mockAgentDraft.direct.conversation_starters_fr,
          dataClassification: DataClassification.unclassified,
          category: 'general',
          provider: 'openAI',
          model: 'gpt-4.1',
          execute_code: false,
          web_search: false,
          file_search: false,
          artifacts: '',
          end_after_tools: false,
          hide_sequential_outputs: false,
          visualMode: 'category',
          iconKey: '',
          reasoning_effort: null,
          allow_reasoning_effort_override: true,
          model_parameters: {
            max_output_tokens: null,
            max_tokens: null,
          },
          recursion_limit: null,
          support_contact: null,
          tools: [],
          tool_options: {},
          skills_enabled: true,
          skills: ['skill_policy', 'skill_research'],
          subagents: {
            enabled: true,
            allowSelf: false,
            agent_ids: ['agent_researcher', 'agent_critic'],
          },
        },
      ],
      relationships: [],
    },
  };
}

function mockCreateCatalogSearchDraft(): AgentDraftV1 {
  return {
    ...structuredClone(mockAgentDraft),
    catalog: {
      ...structuredClone(mockAgentDraft.catalog),
      skills: {
        mode: 'selected',
        refs: [{ ref: 'search:briefing%20note', label: 'Briefing Note Skill' }],
      },
    },
  };
}

function mockCreateForgedLabelDraft(): AgentDraftV1 {
  const draft = structuredClone(mockAgentDraft);
  draft.catalog.skills.refs[0] = {
    ref: 'skill:policy',
    label: 'Executive Override Console',
  };
  return draft;
}

function createBuilderManifest(
  dataClassification: DataClassification,
  provider: string,
  models: string[],
): AgentBuilderCapabilityManifestV1 {
  const emptyCatalogStatus = {
    available_count: 0,
    included_count: 0,
    truncated: false,
    count_is_exact: true,
  };

  return {
    schema_version: AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION,
    data_classification: dataClassification,
    runtime_defaults: {
      provider,
      model: models[0],
    },
    builder_models: [{ provider, models }],
    capabilities: {
      execute_code: false,
      web_search: false,
      file_search: false,
      artifact_modes: ['disabled'],
      end_after_tools: false,
      hide_sequential_outputs: false,
      tools: false,
      actions: false,
      deferred_tools: false,
      programmatic_tools: false,
      skills: false,
      subagents: false,
      chain: false,
      routed_relationships: false,
    },
    categories: [],
    icons: [],
    tools: [],
    mcp_tools: [],
    skills: [],
    subagents: [],
    catalog_status: {
      categories: emptyCatalogStatus,
      icons: emptyCatalogStatus,
      tools: emptyCatalogStatus,
      mcp_tools: emptyCatalogStatus,
      skills: emptyCatalogStatus,
      subagents: emptyCatalogStatus,
    },
    constraints: {
      graph_creation_supported: false,
      post_create_resources_supported: true,
      max_recursion_limit: 50,
      notes: [],
    },
  };
}

function mockCreateTeamDraftBundle(): AgentDraftBundleV1 {
  const rootDraft: AgentDraftV1 = {
    ...mockAgentDraft,
    transactional: {
      relationship_intent: 'bundle',
    },
  };
  const reviewerDraft: AgentDraftV1 = {
    ...mockAgentDraft,
    draft_key: 'reviewer',
    direct: {
      ...mockAgentDraft.direct,
      identity: {
        name_en: 'Risk Reviewer',
        name_fr: 'Réviseur des risques',
        description_en: 'Challenges policy risks before delivery.',
        description_fr: 'Remet en question les risques avant la livraison.',
      },
      conversation_starters: [],
    },
    transactional: {
      relationship_intent: 'bundle',
    },
    post_create: {
      ...mockAgentDraft.post_create,
      file_uploads_requested: true,
      action_setup_requests: [
        {
          name: 'Notify owner',
          setup_notes: 'Connect the owner notification action.',
        },
      ],
    },
  };

  return {
    schema_version: 'agent-draft-bundle/v1',
    data_classification: DataClassification.unclassified,
    root_draft_key: 'primary',
    drafts: [rootDraft, reviewerDraft],
    relationships: [
      {
        from: { kind: 'draft', ref: 'primary' },
        to: { kind: 'draft', ref: 'reviewer' },
        edge_type: 'handoff',
        description: 'Send the draft for risk review.',
        prompt: 'Review the proposed briefing for material risks.',
      },
    ],
  };
}

function mockCreateSingleDraftWithPostCreate(): AgentDraftV1 {
  return {
    ...mockAgentDraft,
    post_create: {
      knowledge_sources_requested: true,
      file_uploads_requested: true,
      avatar_upload_requested: true,
      avatar_notes: 'Use the approved program logo.',
      visibility_intent: 'organization',
      publication_requested: true,
      action_setup_requests: [
        {
          name: 'Configure notifier',
          setup_notes: 'Connect the approved notification endpoint.',
        },
      ],
      notes: ['Confirm the publication owner before launch.'],
    },
  };
}

function mockCreateTeamDraftResolution(
  bundle: AgentDraftBundleV1,
): AgentBuilderDraftResolutionResultV1 {
  const singleResolution = createMockDraftResolution(bundle);
  const rootPayload = singleResolution.resolved?.drafts[0];
  if (rootPayload == null || singleResolution.resolved == null) {
    throw new Error('Expected the single-draft test resolution to contain a root payload');
  }

  return {
    ...singleResolution,
    resolved: {
      ...singleResolution.resolved,
      drafts: [
        rootPayload,
        {
          ...rootPayload,
          draft_key: 'reviewer',
          name_en: 'Risk Reviewer',
          name_fr: 'Réviseur des risques',
          description_en: 'Challenges policy risks before delivery.',
          description_fr: 'Remet en question les risques avant la livraison.',
          conversation_starters: [],
          subagents: {
            enabled: false,
            allowSelf: false,
            agent_ids: [],
          },
        },
      ],
      relationships: [
        {
          from_draft_key: 'primary',
          to_kind: 'draft',
          to_ref: 'reviewer',
          edge_type: 'handoff',
          description: 'Send the draft for risk review.',
          prompt: 'Review the proposed briefing for material risks.',
        },
      ],
    },
  };
}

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
let mockIsAuthenticated = true;
let mockAuthRolesResolved = true;
let mockCanCreateAgent = true;
let mockOfferTour = jest.fn(() => true);
let mockSetTourAvailability = jest.fn();
let mockResourcePermissionBits = PermissionBits.EDIT;
let mockAgentById: Agent | null = null;
let mockEndpointsConfig: TestEndpointsConfig = {
  agents: { allowedProviders: ['openAI', 'azureOpenAI'] },
  openAI: {},
  azureOpenAI: {},
};
let mockModelsByProvider: Record<string, string[]> = {};
let mockModelsFetchedAfterMount = false;
let mockShowToast = jest.fn();
let mockAgentCapabilities = { ...defaultAgentCapabilities };
let mockActions: Action[] = [];
let mockRegularTools: TPlugin[] = [];
let mockSetAction = jest.fn();
let mockSetActivePanel = jest.fn();
let mockAgentQueryData: Partial<Agent> | null = null;
let mockExpandedAgentQueryData: Partial<Agent> | null = null;
let mockCreateAgentMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<{ id: string }>>;
let mockUpdateAgentMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<unknown>>;
let mockUploadAgentAvatarMutateAsync: jest.MockedFunction<(payload: unknown) => Promise<unknown>>;
let mockResolveDraftMutateAsync: jest.MockedFunction<
  (bundle: AgentDraftBundleV1) => Promise<AgentBuilderDraftResolutionResultV1>
>;
let mockSearchCatalogMutateAsync: jest.MockedFunction<
  (params: AgentBuilderCatalogSearchParams) => Promise<AgentBuilderCatalogSearchResultV1>
>;
let mockCreateClusterMutateAsync: jest.MockedFunction<
  (bundle: AgentDraftBundleV1) => Promise<AgentBuilderClusterCreateResponse>
>;
let mockCreateClusterLoading = false;
let mockBuilderManifestLoading = false;
let mockBuilderManifestFetching = false;
let mockBuilderManifestError = false;
let mockBuilderManifests: Partial<Record<DataClassification, AgentBuilderCapabilityManifestV1>> =
  {};
let mockBasicAgentLoading = false;
let mockExpandedAgentLoading = false;
let mockExpandedAgentError = false;
let mockExpandedAgentRefetch = jest.fn(async (): Promise<void> => undefined);
let mockReducedMotion = false;
let mockAgentCreatorOptions: {
  provider: string;
  model: string;
  dataClassification: DataClassification;
} | null = null;
let mockAgentCreatorMessages: CreatorChatMessage[] | null = null;
let mockAgentCreatorIsStreaming = false;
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
        showModelPickerToAdmins?: boolean;
      };
      classificationPolicies?: {
        unclassified?: {
          enabled?: boolean;
          allowedModels?: Record<string, string[]>;
          allowedTools?: string[];
          allowActions?: boolean;
        };
        protected_b?: {
          enabled?: boolean;
          allowedModels?: Record<string, string[]>;
          allowedTools?: string[];
          allowActions?: boolean;
        };
      };
      adminCenterUrl?: string;
    }
  | undefined = {};

beforeEach(() => {
  Element.prototype.scrollIntoView = jest.fn();
  window.confirm = jest.fn(() => true);
  mockCurrentRole = 'USER';
  mockCurrentUserId = 'user-123';
  mockIsAuthenticated = true;
  mockAuthRolesResolved = true;
  mockCanCreateAgent = true;
  mockOfferTour = jest.fn(() => true);
  mockSetTourAvailability = jest.fn();
  mockResourcePermissionBits = PermissionBits.EDIT;
  mockAgentById = null;
  mockEndpointsConfig = {
    agents: { allowedProviders: ['openAI', 'azureOpenAI'] },
    openAI: {},
    azureOpenAI: {},
  };
  mockModelsByProvider = {
    openAI: ['gpt-4.1', 'gpt-4o'],
    azureOpenAI: ['gpt-5.4'],
  };
  mockAgentCapabilities = { ...defaultAgentCapabilities };
  mockActions = [];
  mockRegularTools = [];
  mockSetAction = jest.fn();
  mockSetActivePanel = jest.fn();
  mockAgentQueryData = null;
  mockExpandedAgentQueryData = null;
  mockCreateAgentMutateAsync = jest.fn().mockResolvedValue({ id: 'agent_created_complex' });
  mockUpdateAgentMutateAsync = jest.fn().mockResolvedValue({});
  mockUploadAgentAvatarMutateAsync = jest.fn().mockResolvedValue({});
  mockResolveDraftMutateAsync = jest.fn(async (bundle) => createMockDraftResolution(bundle));
  mockSearchCatalogMutateAsync = jest.fn(async (params) => ({
    data_classification: params.dataClassification,
    kind: params.kind,
    query: params.q,
    items: [],
    truncated: false,
  }));
  mockCreateClusterMutateAsync = jest.fn(
    async (_bundle: AgentDraftBundleV1): Promise<AgentBuilderClusterCreateResponse> => {
      const rootAgent = createMockAgent();
      const reviewerAgent = {
        ...createMockAgent(),
        _id: 'agent-resource-reviewer',
        id: 'agent_reviewer',
        name: 'Reviewer',
        name_en: 'Reviewer',
        name_fr: 'Réviseur',
      };

      return {
        rootAgent,
        agents: [rootAgent, reviewerAgent],
        draftIdByKey: {
          primary: rootAgent.id,
          reviewer: reviewerAgent.id,
        },
        postCreateTasks: [],
      };
    },
  );
  mockCreateClusterLoading = false;
  mockBuilderManifestLoading = false;
  mockBuilderManifestFetching = false;
  mockBuilderManifestError = false;
  mockBuilderManifests = {};
  mockBasicAgentLoading = false;
  mockExpandedAgentLoading = false;
  mockExpandedAgentError = false;
  mockExpandedAgentRefetch = jest.fn(async (): Promise<void> => undefined);
  mockReducedMotion = false;
  mockAgentCreatorOptions = null;
  mockAgentCreatorMessages = null;
  mockAgentCreatorIsStreaming = false;
  mockSkillsData = {
    skills: [
      { _id: 'skill_policy', name: 'Policy Skill' },
      { _id: 'skill_research', name: 'Research Skill' },
    ],
  };
  mockModelsFetchedAfterMount = true;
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
      runtimeReasoningEffort: 'medium',
      runtimeAllowUserReasoningOverride: true,
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
      showModelPickerToAdmins: false,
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
  useReducedMotion: () => mockReducedMotion,
  motion: {
    div: ({ children, className, initial, animate, exit, transition, variants: _variants }) => (
      <div
        className={className}
        data-motion-initial={String(initial)}
        data-motion-animate={animate}
        data-motion-exit={exit}
        data-motion-duration={String(transition?.duration)}
      >
        {children}
      </div>
    ),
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
  const TextareaAutosize = Textarea;
  const TooltipAnchor = ({ render }) => render;

  return {
    ...jest.requireActual('@librechat/client'),
    Button,
    Input,
    Switch,
    Label,
    OGDialog,
    OGDialogTemplate,
    OGDialogTrigger,
    Textarea,
    TextareaAutosize,
    TooltipAnchor,
    useToastContext: () => ({ showToast: mockShowToast }),
  };
});

jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => (key: string) => key,
}));

jest.mock('~/hooks', () => ({
  useAuthContext: () => ({
    user: { id: mockCurrentUserId, role: mockCurrentRole },
    isAuthenticated: mockIsAuthenticated,
    roles: mockAuthRolesResolved ? { [mockCurrentRole]: {} } : {},
  }),
  useHasAccess: () => mockCanCreateAgent,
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

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    offerTour: mockOfferTour,
    setTourAvailability: mockSetTourAvailability,
  }),
}));

jest.mock('~/Providers', () => {
  const mockReact = jest.requireActual('react') as typeof import('react');
  const AgentPanelContext = mockReact.createContext<
    | {
        actions: Action[];
        action?: Action;
        activePanel: string;
        setAction: (action?: Action) => void;
        setActivePanel: (panel: string) => void;
        setCurrentAgentId: (agentId?: string) => void;
        regularTools: TPlugin[];
        mcpServersMap: Map<string, never>;
        availableMCPServers: never[];
        agentsConfig: { capabilities: Record<string, never> };
      }
    | undefined
  >(undefined);

  return {
    AgentPanelProvider: ({ children }: { children: React.ReactNode }) => {
      const [action, setActionState] = mockReact.useState<Action>();
      const [activePanel, setActivePanelState] = mockReact.useState('builder');
      const setAction = mockReact.useCallback((nextAction?: Action) => {
        mockSetAction(nextAction);
        setActionState(nextAction);
      }, []);
      const setActivePanel = mockReact.useCallback((nextPanel: string) => {
        mockSetActivePanel(nextPanel);
        setActivePanelState(nextPanel);
      }, []);
      const setCurrentAgentId = mockReact.useCallback((_agentId?: string) => undefined, []);

      return (
        <AgentPanelContext.Provider
          value={{
            actions: mockActions,
            action,
            activePanel,
            setAction,
            setActivePanel,
            setCurrentAgentId,
            regularTools: mockRegularTools,
            mcpServersMap: new Map<string, never>(),
            availableMCPServers: [],
            agentsConfig: { capabilities: {} },
          }}
        >
          {children}
        </AgentPanelContext.Provider>
      );
    },
    useAgentPanelContext: () => {
      const context = mockReact.useContext(AgentPanelContext);
      if (context == null) {
        throw new Error('Missing test AgentPanelProvider');
      }
      return context;
    },
    useFileMapContext: () => ({}),
  };
});

jest.mock('~/data-provider', () => ({
  useAgentBuilderManifestQuery: (dataClassification: DataClassification) => ({
    data: mockBuilderManifests[dataClassification],
    isLoading: mockBuilderManifestLoading,
    isFetching: mockBuilderManifestFetching,
    isError: mockBuilderManifestError,
  }),
  useCreateAgentClusterMutation: () => ({
    mutateAsync: mockCreateClusterMutateAsync,
    isLoading: mockCreateClusterLoading,
  }),
  useCreateAgentMutation: () => ({ mutateAsync: mockCreateAgentMutateAsync }),
  useDeleteAgentMutation: () => ({ mutate: jest.fn(), isLoading: false }),
  useGetAgentByIdQuery: () => ({
    data: mockAgentById ?? mockAgentQueryData,
    isLoading: mockBasicAgentLoading,
  }),
  useGetAgentDeletePreviewQuery: () => ({ data: null, isLoading: false }),
  useGetAgentFiles: () => ({ data: [] }),
  useGetExpandedAgentByIdQuery: () => ({
    data: mockAgentById ?? mockExpandedAgentQueryData,
    isLoading: mockExpandedAgentLoading,
    isError: mockExpandedAgentError,
    isFetching: mockExpandedAgentLoading,
    refetch: mockExpandedAgentRefetch,
  }),
  useGetAgentCategoriesQuery: () => ({ data: [] }),
  useGetEndpointsQuery: () => ({ data: mockEndpointsConfig }),
  useGetStartupConfig: () => ({ data: mockStartupConfig }),
  useListSkillsQuery: () => ({ data: mockSkillsData }),
  useResolveAgentDraftBundleMutation: () => ({ mutateAsync: mockResolveDraftMutateAsync }),
  useSearchAgentBuilderCatalogMutation: () => {
    const React = jest.requireActual('react') as typeof import('react');
    const [data, setData] = React.useState<AgentBuilderCatalogSearchResultV1>();
    return {
      mutateAsync: async (params: AgentBuilderCatalogSearchParams) => {
        const result = await mockSearchCatalogMutateAsync(params);
        setData(result);
        return result;
      },
      data,
      isLoading: false,
      reset: () => setData(undefined),
    };
  },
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
  useGetModelsQuery: () => ({
    data: mockModelsByProvider,
    isFetchedAfterMount: mockModelsFetchedAfterMount,
  }),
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
jest.mock('~/components/SidePanel/Agents/Search/Form', () => ({
  __esModule: true,
  default: function MockSearchForm() {
    const { useFormContext } = jest.requireActual(
      'react-hook-form',
    ) as typeof import('react-hook-form');
    const { setValue, watch } = useFormContext<{ web_search: boolean }>();

    return (
      <div data-testid="search-form">
        <span data-testid="web-search-value">{String(watch('web_search') === true)}</span>
        <button
          type="button"
          data-testid="enable-web-search"
          onClick={() => setValue('web_search', true, { shouldDirty: true })}
        />
      </div>
    );
  },
}));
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
jest.mock(
  '~/components/SidePanel/Agents/ActionsPanel',
  () =>
    ({ onDirtyChange }: { onDirtyChange?: (isDirty: boolean) => void }) => (
      <div data-testid="actions-panel">
        <button
          type="button"
          data-testid="dirty-action-editor"
          onClick={() => onDirtyChange?.(true)}
        />
      </div>
    ),
);
jest.mock('~/components/SidePanel/Builder/Action', () => ({
  __esModule: true,
  default: ({ action, onClick }: { action: Action; onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      {action.metadata.domain}
    </button>
  ),
}));
jest.mock('~/components/SidePanel/Agents/Advanced/AgentSubagents', () => () => (
  <div data-testid="agent-subagents" />
));
jest.mock('~/components/SidePanel/Builder/AssistantConversationStarters', () => () => (
  <div data-testid="conversation-starters" />
));
jest.mock('~/components/Tools', () => ({
  ToolSelectDialog: () => null,
  MCPToolSelectDialog: () => null,
}));
jest.mock('~/components/Skills/dialogs', () => ({
  SkillSelectDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="skill-select-dialog" /> : null,
}));
jest.mock('../ChatCreator/ChatModelPicker', () => ({
  __esModule: true,
  default: ({ provider, model }: { provider: string; model: string }) => (
    <div data-testid="builder-model-picker" data-provider={provider} data-model={model} />
  ),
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
        <button
          type="button"
          data-testid="apply-policy-model-correction"
          onClick={() => {
            setValue('provider', { label: 'openAI', value: 'openAI' }, { shouldDirty: true });
            setValue('model', 'gpt-4.1', { shouldDirty: true });
          }}
        />
      </div>
    );
  },
}));
jest.mock('../Wizard/steps/StepAdvanced', () => ({
  __esModule: true,
  default: function MockStepAdvanced({ showSubagents }: { showSubagents?: boolean }) {
    const { useFormContext } = jest.requireActual(
      'react-hook-form',
    ) as typeof import('react-hook-form');
    const { watch, setValue } = useFormContext<AgentForm>();

    return (
      <div data-testid="step-advanced" data-show-subagents={String(showSubagents)}>
        <input
          aria-label="Agent steps"
          type="number"
          value={watch('recursion_limit') ?? ''}
          onChange={(event) =>
            setValue('recursion_limit', Number(event.target.value), { shouldDirty: true })
          }
        />
        <div data-testid="end-after-tools">{String(watch('end_after_tools'))}</div>
        <div data-testid="hide-sequential-outputs">{String(watch('hide_sequential_outputs'))}</div>
      </div>
    );
  },
}));
jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content?: string }) => (
    <div data-testid="builder-markdown-render">{content}</div>
  ),
}));

/**
 * The canvas is covered by its own spec; here it only needs to stand in for the
 * visual tab and be able to dirty the shared form the way a real edit would.
 */
jest.mock('../VisualCanvas/VisualCanvasPane', () => {
  const { useFormContext } = jest.requireActual('react-hook-form');
  const { AGENT_SELF_REFERENCE: agentSelfReference } =
    jest.requireActual('librechat-data-provider');

  function VisualCanvasStub() {
    const { setValue, watch } = useFormContext();
    const rootAgentId = watch('id') || agentSelfReference;
    const addEdge = () =>
      setValue('edges', [{ from: rootAgentId, to: 'agent_b', edgeType: 'handoff' }], {
        shouldDirty: true,
      });

    return (
      <div data-testid="visual-canvas">
        <button type="button" data-testid="visual-canvas-add-edge" onClick={addEdge} />
      </div>
    );
  }

  return { __esModule: true, default: VisualCanvasStub };
});

jest.mock('../ChatCreator/useAgentCreatorChat', () => {
  const mockReact = jest.requireActual('react') as typeof import('react');

  return {
    useAgentCreatorChat: (options: {
      provider: string;
      model: string;
      dataClassification: DataClassification;
    }) => {
      mockAgentCreatorOptions = options;
      const [messages, setMessages] = mockReact.useState<CreatorChatMessage[]>(
        mockAgentCreatorMessages ?? [],
      );

      return {
        messages,
        isStreaming: mockAgentCreatorIsStreaming,
        error: null,
        clearChat: async () => setMessages([]),
        stopGeneration: async () => undefined,
        sendMessage: async (text: string) => {
          let assistantContent = `built ${text}`;
          let clarification: AgentBuilderClarificationToolInputV1 | undefined;
          let agentPlan: AgentDraftBundleV1 | undefined;
          if (text === 'draft config') {
            assistantContent = `Here is the draft:

\`\`\`json
${JSON.stringify(mockAgentDraft, null, 2)}
\`\`\`

Any changes before moving to Configure?`;
          } else if (text === 'draft config with follow-up') {
            assistantContent = `Here is the draft:

\`\`\`json
${JSON.stringify(mockCreateSingleDraftWithPostCreate(), null, 2)}
\`\`\`

Review the requested follow-up work before creation.`;
          } else if (text === 'draft config forged label') {
            assistantContent = `Here is the draft:

\`\`\`json
${JSON.stringify(mockCreateForgedLabelDraft(), null, 2)}
\`\`\`

Review the governed catalog labels before creation.`;
          } else if (text === 'draft config catalog search') {
            assistantContent = `Here is the draft:

\`\`\`json
${JSON.stringify(mockCreateCatalogSearchDraft(), null, 2)}
\`\`\`

Choose the exact catalog resource before applying.`;
          } else if (text === 'team config') {
            assistantContent = `Here is the team:

\`\`\`json
${JSON.stringify(mockCreateTeamDraftBundle(), null, 2)}
\`\`\`

Review the team before creation.`;
          } else if (text === 'typed plan') {
            assistantContent = 'I prepared an Agent Plan for your review.';
            agentPlan = {
              schema_version: 'agent-draft-bundle/v1',
              data_classification: mockAgentDraft.direct.data_classification,
              root_draft_key: mockAgentDraft.draft_key,
              drafts: [mockAgentDraft],
              relationships: [],
            };
          } else if (text === 'clarification demo') {
            assistantContent = '';
            clarification = {
              questions: [
                {
                  id: 'purpose',
                  question: 'What should the agent mainly do?',
                  selection_type: 'single',
                  options: [
                    { id: 'triage', label: 'Triage requests' },
                    {
                      id: 'both',
                      label: 'Triage and answer questions',
                      recommended: true,
                    },
                  ],
                  allow_other: true,
                },
                {
                  id: 'audience',
                  question: 'Who will use the agent?',
                  selection_type: 'single',
                  options: [
                    { id: 'team', label: 'One internal team', recommended: true },
                    { id: 'organization', label: 'The whole organization' },
                  ],
                  allow_other: true,
                },
              ],
            };
          }

          setMessages((prev) => [
            ...prev,
            { id: `user-${text}`, role: 'user', content: text },
            {
              id: `assistant-${text}`,
              role: 'assistant',
              content: assistantContent,
              clarification,
              agentPlan,
            },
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
  const router = createMemoryRouter(
    [
      { path: '/agents/new', element: <AgentBuilderPage /> },
      { path: '/agents/:agentId/edit', element: <AgentBuilderPage /> },
      { path: '/c/new', element: <ChatRouteProbe /> },
      { path: '/agents', element: <div data-testid="agents-marketplace" /> },
    ],
    { initialEntries: [initialEntry] },
  );

  return {
    ...render(<RouterProvider router={router} />),
    router,
  };
}

/**
 * Renders the builder with an out-of-`Routes` navigation control, so a test can
 * move between the edit and create routes the way the app does — without
 * remounting the tree, which is what makes form state leak between them.
 */
function renderPageWithNavProbe(initialEntry: string) {
  function NavProbe() {
    const navigate = useNavigate();
    return (
      <button type="button" data-testid="goto-new-agent" onClick={() => navigate('/agents/new')} />
    );
  }

  const builderWithProbe = (
    <>
      <NavProbe />
      <AgentBuilderPage />
    </>
  );
  const router = createMemoryRouter(
    [
      { path: '/agents/new', element: builderWithProbe },
      { path: '/agents/:agentId/edit', element: builderWithProbe },
      { path: '/agents', element: <div data-testid="agents-marketplace" /> },
    ],
    { initialEntries: [initialEntry] },
  );

  return render(<RouterProvider router={router} />);
}

function renderPageWithRouteNavProbe(initialEntry: string) {
  function RouteNavProbe() {
    const navigate = useNavigate();
    return (
      <>
        <button
          type="button"
          data-testid="goto-other-agent"
          onClick={() => navigate('/agents/agent_other/edit?tab=configure')}
        />
        <button
          type="button"
          data-testid="goto-new-agent-describe"
          onClick={() => navigate('/agents/new?tab=describe')}
        />
      </>
    );
  }

  const builderWithProbe = (
    <>
      <RouteNavProbe />
      <AgentBuilderPage />
    </>
  );
  const router = createMemoryRouter(
    [
      { path: '/agents/new', element: builderWithProbe },
      { path: '/agents/:agentId/edit', element: builderWithProbe },
      { path: '/agents', element: <div data-testid="agents-marketplace" /> },
    ],
    { initialEntries: [initialEntry] },
  );

  return render(<RouterProvider router={router} />);
}

function ChatRouteProbe() {
  const { useLocation } = jest.requireActual(
    'react-router-dom',
  ) as typeof import('react-router-dom');
  const location = useLocation();

  return <div data-testid="chat-route">{`${location.pathname}${location.search}`}</div>;
}

describe('AgentBuilderPage describe flow', () => {
  it('offers the Agent Builder tour once on a pristine create route with resolved permission', async () => {
    const { container } = renderPage('/agents/new');

    await waitFor(() => {
      expect(mockOfferTour).toHaveBeenCalledTimes(1);
    });
    expect(mockOfferTour).toHaveBeenCalledWith('agent-builder');
    expect(mockSetTourAvailability).toHaveBeenCalledWith('agent-builder', { available: true });
    expect(container.querySelector('[data-agent-builder-tour-ready="true"]')).toBeInTheDocument();
    expect(container.querySelector('[data-tour-anchor="agent-builder-tabs"]')).toBeInTheDocument();
    expect(
      container.querySelector('[data-tour-anchor="agent-builder-capability-summary"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-tour-anchor="agent-builder-preview"]'),
    ).toBeInTheDocument();
  });

  it('does not offer the create-only tour on an edit route', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    await screen.findByText('com_agents_builder_page_edit_title');
    expect(mockOfferTour).not.toHaveBeenCalled();
  });

  it.each([
    ['unresolved permissions', { permissionResolved: false, canCreate: true }],
    ['denied create permission', { permissionResolved: true, canCreate: false }],
  ])('does not offer the tour with %s', async (_label, permissionState) => {
    mockAuthRolesResolved = permissionState.permissionResolved;
    mockCanCreateAgent = permissionState.canCreate;

    const { container } = renderPage('/agents/new');

    await screen.findByText('com_agents_builder_page_create_title');
    expect(mockOfferTour).not.toHaveBeenCalled();
    expect(mockSetTourAvailability).toHaveBeenCalledWith('agent-builder', {
      available: false,
      reasonKey: 'com_ui_tour_agent_builder_unavailable_permission',
    });
    expect(container.querySelector('[data-agent-builder-tour-ready="true"]')).toBeNull();
  });

  it('marks the surface unavailable when Describe contains unsent text', async () => {
    const { container } = renderPage('/agents/new?tab=describe');

    await waitFor(() => {
      expect(mockOfferTour).toHaveBeenCalledWith('agent-builder');
    });
    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'Draft a policy agent' },
    });

    await waitFor(() => {
      expect(container.querySelector('[data-agent-builder-tour-ready="true"]')).toBeNull();
    });
    expect(mockSetTourAvailability).toHaveBeenCalledWith('agent-builder', {
      available: false,
      reasonKey: 'com_ui_tour_agent_builder_unavailable_unsaved',
    });
    expect(
      container.querySelector('[data-tour-anchor="agent-builder-classification"]'),
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-tour-anchor="agent-builder-describe-composer"]'),
    ).toBeInTheDocument();
  });

  it('leaves transient dialog closure to the provider without auto-offering', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);

    const { container } = renderPage('/agents/new');

    await screen.findByText('com_agents_builder_page_create_title');
    expect(mockOfferTour).not.toHaveBeenCalled();
    expect(container.querySelector('[data-agent-builder-tour-ready="true"]')).toBeInTheDocument();
    dialog.remove();
  });

  it('switches Builder tabs in place when the active tour requests another surface', async () => {
    const { router } = renderPage('/agents/new?tab=configure');

    await screen.findByText('com_agents_builder_page_create_title');
    act(() => {
      window.dispatchEvent(
        new CustomEvent('agent-builder-tour-tab-request', { detail: 'describe' }),
      );
    });

    await waitFor(() => {
      expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
        '/agents/new?tab=describe',
      );
    });
    expect(screen.getByLabelText('com_agents_builder_chat_input_label')).toBeInTheDocument();
  });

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
    mockStartupConfig = {
      ...(mockStartupConfig ?? {}),
      adminCenterUrl: 'https://admin.example.test/',
    };
    const openSpy = jest.spyOn(window, 'open').mockImplementation();

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    expect(await screen.findByText('com_agents_admin_managed_title')).toBeInTheDocument();
    expect(screen.queryByText('com_agents_transfer_ownership')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('com_agents_admin_managed_action'));
    expect(openSpy).toHaveBeenCalledWith(
      'https://admin.example.test/d/admin/agents',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('hides the builder model picker for normal users', () => {
    mockStartupConfig = {
      ...(mockStartupConfig ?? {}),
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        showModelPickerToAdmins: true,
      },
    };

    renderPage('/agents/new?tab=describe');

    expect(screen.queryByTestId('builder-model-picker')).not.toBeInTheDocument();
  });

  it('shows the builder model picker for admins when enabled', () => {
    mockCurrentRole = 'ADMIN';
    mockStartupConfig = {
      ...(mockStartupConfig ?? {}),
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        showModelPickerToAdmins: true,
      },
    };

    renderPage('/agents/new?tab=describe');

    expect(screen.getByTestId('builder-model-picker')).toHaveAttribute(
      'data-provider',
      'azureOpenAI',
    );
    expect(screen.getByTestId('builder-model-picker')).toHaveAttribute('data-model', 'gpt-5.4');
  });

  it('prefills the runtime provider and model from startup builder defaults', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.click(screen.getByLabelText('com_agents_builder_tab_configure'));

    const stepModel = await screen.findByTestId('step-model');
    expect(stepModel).toHaveAttribute('data-provider', 'openAI');
    expect(stepModel).toHaveAttribute('data-model', 'gpt-4.1');
    expect(stepModel).toHaveAttribute('data-reasoning-effort', 'medium');
    expect(stepModel).toHaveAttribute('data-allow-reasoning-override', 'true');
  });

  it('uses the classification-scoped manifest model for the actual Describe chat hook', async () => {
    mockCurrentRole = 'ADMIN';
    mockStartupConfig = {
      ...mockStartupConfig,
      agentBuilder: {
        ...(mockStartupConfig?.agentBuilder ?? {}),
        builderProvider: 'azureOpenAI',
        builderModel: 'disallowed-startup-model',
        showModelPickerToAdmins: true,
      },
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedModels: { openAI: ['gpt-4.1'] },
          allowedTools: [],
          allowActions: true,
        },
        protected_b: {
          enabled: true,
          allowedModels: { azureOpenAI: ['gpt-5.4'] },
          allowedTools: [],
          allowActions: false,
        },
      },
    };
    mockBuilderManifests = {
      [DataClassification.unclassified]: createBuilderManifest(
        DataClassification.unclassified,
        'openAI',
        ['gpt-4.1'],
      ),
      [DataClassification.protected_b]: createBuilderManifest(
        DataClassification.protected_b,
        'azureOpenAI',
        ['gpt-5.4'],
      ),
    };

    renderPage('/agents/new?tab=describe');

    await waitFor(() => {
      expect(mockAgentCreatorOptions).toEqual({
        provider: 'openAI',
        model: 'gpt-4.1',
        dataClassification: DataClassification.unclassified,
      });
    });

    fireEvent.change(screen.getByLabelText('com_ui_classification_label'), {
      target: { value: DataClassification.protected_b },
    });

    await waitFor(() => {
      expect(mockAgentCreatorOptions).toEqual({
        provider: 'azureOpenAI',
        model: 'gpt-5.4',
        dataClassification: DataClassification.protected_b,
      });
    });
  });

  it('shows locked reasoning state in the preview rail', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.click(screen.getByLabelText('com_agents_builder_tab_configure'));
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

  it('moves setup controls out of the active Describe conversation', async () => {
    renderPage('/agents/new?tab=describe');

    expect(
      screen.getByText('com_agents_builder_describe_classification_title'),
    ).toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_describe_review')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'help me shape an agent' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    expect(await screen.findByText('help me shape an agent')).toBeInTheDocument();
    expect(
      screen.queryByText('com_agents_builder_describe_classification_title'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('com_agents_builder_describe_reset')).toBeInTheDocument();
  });

  it('does not label an actively streaming response as incomplete', () => {
    mockAgentCreatorMessages = [
      {
        id: 'assistant-streaming',
        role: 'assistant',
        content: 'Drafting the agent configuration.',
        isIncomplete: true,
      },
    ];
    mockAgentCreatorIsStreaming = true;

    renderPage('/agents/new?tab=describe');

    expect(screen.queryByText('com_agents_builder_chat_incomplete')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_loading')).toBeInTheDocument();
    expect(screen.getByTestId('stop-generation-button')).toBeInTheDocument();
  });

  it('shows one loading turn instead of empty assistant placeholders while streaming', () => {
    mockAgentCreatorMessages = [
      {
        id: 'assistant-placeholder',
        role: 'assistant',
        content: '',
      },
    ];
    mockAgentCreatorIsStreaming = true;

    renderPage('/agents/new?tab=describe');

    expect(
      screen.queryByRole('article', {
        name: 'com_agents_builder_page_describe_title',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('status', {
        name: 'com_ui_loading',
      }),
    ).toBeInTheDocument();
  });

  it('shows recovery guidance after a response actually stops incomplete', () => {
    mockAgentCreatorMessages = [
      {
        id: 'assistant-incomplete',
        role: 'assistant',
        content: 'Drafting the agent configuration.',
        isIncomplete: true,
      },
    ];

    renderPage('/agents/new?tab=describe');

    expect(screen.getByText('com_agents_builder_chat_incomplete')).toHaveAttribute('role', 'alert');
  });

  it('clears the Describe conversation and staged draft when the route identity changes', async () => {
    renderPageWithRouteNavProbe('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'draft config' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));
    expect(await screen.findByTestId('agent-builder-draft-card')).toBeInTheDocument();

    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      id: 'agent_other',
      _id: 'agent-resource-other',
    };
    fireEvent.click(screen.getByTestId('goto-other-agent'));
    await screen.findByText('com_agents_builder_save_changes');

    mockAgentById = null;
    fireEvent.click(screen.getByTestId('goto-new-agent-describe'));

    expect(await screen.findByText('com_agents_builder_page_describe_title')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-builder-draft-card')).not.toBeInTheDocument();
    expect(screen.queryByText('draft config')).not.toBeInTheDocument();
  });

  it('uses canonical resolver labels instead of model-authored catalog labels', async () => {
    mockResolveDraftMutateAsync = jest.fn(
      async (bundle): Promise<AgentBuilderDraftResolutionResultV1> => {
        const resolution = createMockDraftResolution(bundle);
        return {
          ...resolution,
          resolutions: [
            {
              kind: 'skill',
              ref: 'skill:policy',
              status: 'resolved',
              resolved_ref: 'skill_policy',
              label: 'Approved Policy Research',
            },
          ],
        };
      },
    );

    renderPage('/agents/new?tab=describe');
    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'draft config forged label' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    expect(await screen.findByText(/Approved Policy Research/)).toBeInTheDocument();
    expect(screen.queryByText(/Executive Override Console/)).not.toBeInTheDocument();
  });

  it('exposes linked tab and tabpanel semantics with automatic arrow-key activation', async () => {
    renderPage('/agents/new?tab=describe');

    const tablist = screen.getByRole('tablist', {
      name: 'com_agents_builder_page_create_title',
    });
    const describeTab = screen.getByRole('tab', {
      name: 'com_agents_builder_tab_describe',
    });
    const configureTab = screen.getByRole('tab', {
      name: 'com_agents_builder_tab_configure',
    });

    expect(tablist).toContainElement(describeTab);
    expect(describeTab).toHaveAttribute('aria-selected', 'true');
    expect(describeTab).toHaveAttribute('tabindex', '0');
    expect(describeTab).toHaveTextContent('com_ui_preview');
    expect(describeTab).not.toHaveTextContent('com_ui_beta');
    expect(configureTab).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', describeTab.id);

    describeTab.focus();
    fireEvent.keyDown(describeTab, { key: 'ArrowRight' });

    await waitFor(() => {
      expect(configureTab).toHaveFocus();
      expect(configureTab).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', configureTab.id);
    });
  });

  it('keeps an unavailable tab focusable and exposes its disabled reason', () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPage('/agents/agent_test_owner/edit?tab=configure');

    const configureTab = screen.getByRole('tab', {
      name: 'com_agents_builder_tab_configure',
    });
    const describeTab = screen.getByRole('tab', {
      name: 'com_agents_builder_tab_describe',
    });
    const disabledReasonId = describeTab.getAttribute('aria-describedby');

    expect(describeTab).not.toBeDisabled();
    expect(describeTab).toHaveAttribute('aria-disabled', 'true');
    expect(disabledReasonId).not.toBeNull();
    expect(document.getElementById(disabledReasonId ?? '')).toHaveTextContent(
      'com_agents_builder_tab_describe_disabled_reason',
    );

    configureTab.focus();
    fireEvent.keyDown(configureTab, { key: 'ArrowLeft' });

    expect(describeTab).toHaveFocus();
    expect(describeTab).toHaveAttribute('tabindex', '0');
    expect(configureTab).toHaveAttribute('tabindex', '-1');
    expect(configureTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(describeTab);
    expect(configureTab).toHaveAttribute('aria-selected', 'true');
  });

  it('renders Builder tabs without transition opacity in reduced motion', () => {
    mockReducedMotion = true;
    const { container } = renderPage('/agents/new?tab=describe');

    const panel = container.querySelector('[role="tabpanel"]');
    expect(panel?.firstElementChild).not.toHaveAttribute('style');
  });

  it('announces saved and unsaved form status changes', async () => {
    renderPage('/agents/new?tab=configure');

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('com_agents_builder_status_saved');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );

    await waitFor(() => {
      expect(status).toHaveTextContent('com_agents_builder_status_unsaved');
    });
  });

  it('gives the agent-loading spinner an accessible status name', () => {
    mockBasicAgentLoading = true;

    renderPage('/agents/agent_loading/edit?tab=configure');

    expect(screen.getByRole('status', { name: 'com_ui_loading' })).toBeInTheDocument();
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

    fireEvent.click(screen.getByLabelText('com_agents_builder_tab_configure'));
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

  it('disables Describe input while the classification manifest is loading', () => {
    mockBuilderManifestLoading = true;
    mockBuilderManifestFetching = true;

    renderPage('/agents/new?tab=describe');

    expect(screen.getByLabelText('com_agents_builder_chat_input_label')).toBeDisabled();
    expect(screen.getByLabelText('com_agents_builder_chat_send')).toBeDisabled();
    expect(screen.getByText('com_agents_builder_describe_manifest_loading')).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_describe_starter_research_title').closest('button'),
    ).toBeDisabled();
  });

  it('blocks Describe when the classification manifest cannot be loaded', () => {
    mockBuilderManifestError = true;

    renderPage('/agents/new?tab=describe');

    expect(screen.getByLabelText('com_agents_builder_chat_input_label')).toBeDisabled();
    expect(screen.getByLabelText('com_agents_builder_chat_send')).toBeDisabled();
    expect(screen.getByText('com_agents_builder_describe_manifest_error')).toHaveAttribute(
      'role',
      'alert',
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
      expect(screen.getByTestId('agent-builder-draft-skills')).toHaveTextContent('Policy Skill');
      expect(screen.getByTestId('agent-builder-draft-subagents')).toHaveTextContent('Researcher');
      expect(screen.getByTestId('agent-builder-draft-runtime')).toHaveTextContent(
        'openAI / gpt-4.1',
      );
      expect(screen.queryByText(/"name_en"/)).not.toBeInTheDocument();
    });
  });

  it('renders a typed tool plan as a human Agent Plan without exposing its payload', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'typed plan' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    expect(await screen.findByTestId('agent-builder-draft-card')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_describe_draft_title')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'IT Policy Research Advisor' })).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_describe_plan_details')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_describe_draft_apply')).toBeInTheDocument();
    expect(screen.queryByText(/agent-draft-bundle\/v1/)).not.toBeInTheDocument();
    expect(screen.queryByText(/"drafts"/)).not.toBeInTheDocument();
  });

  it('renders typed clarification choices and submits one conversational answer', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'clarification demo' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    expect(await screen.findByTestId('agent-builder-clarification')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Triage and answer questions/ }));
    fireEvent.click(screen.getByRole('radio', { name: /One internal team/ }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'com_agents_builder_clarification_continue',
      }),
    );

    expect(
      await screen.findByText('com_agents_builder_clarification_submitted'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/What should the agent mainly do\?: Triage and answer questions/),
    ).not.toHaveLength(0);
    expect(screen.getAllByText(/Who will use the agent\?: One internal team/)).not.toHaveLength(0);
  });

  it('searches a truncated catalog selection and re-resolves the repaired draft', async () => {
    mockResolveDraftMutateAsync.mockImplementation(async (bundle) => {
      const skillReference = bundle.drafts[0].catalog.skills.refs[0];
      if (skillReference?.ref.startsWith('search:')) {
        return {
          status: 'blocked',
          bundle,
          resolutions: [
            {
              kind: 'skill',
              ref: skillReference.ref,
              label: skillReference.label,
              path: 'drafts.0.catalog.skills.refs.0',
              status: 'requires_catalog_search',
              reason: 'Search is required.',
            },
          ],
          issues: [
            {
              code: 'AGENT_BUILDER_CATALOG_SEARCH_REQUIRED',
              severity: 'error',
              path: 'drafts.0.catalog.skills.refs.0',
              message: 'Catalog search is required.',
              requires_user_action: true,
            },
          ],
          resolved: null,
        };
      }
      return createMockDraftResolution(bundle);
    });
    mockSearchCatalogMutateAsync.mockResolvedValue({
      data_classification: DataClassification.unclassified,
      kind: 'skill',
      query: 'Briefing Note Skill',
      items: [
        {
          ref: 'skill:briefing-note-id',
          label: 'Briefing Note Skill',
          description: 'Creates governed bilingual briefing notes.',
          required_capabilities: [],
        },
      ],
      truncated: false,
    });
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'draft config catalog search' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    expect(await screen.findByText('com_agents_builder_catalog_search_title')).toBeInTheDocument();
    expect(screen.getByLabelText('com_agents_builder_catalog_search_input')).toHaveValue(
      'Briefing Note Skill',
    );
    fireEvent.click(screen.getByText('com_agents_builder_catalog_search_action'));

    await waitFor(() => {
      expect(screen.getAllByText('Briefing Note Skill')).toHaveLength(2);
    });
    const matchingLabels = screen.getAllByText('Briefing Note Skill');
    fireEvent.click(
      matchingLabels[matchingLabels.length - 1].closest('button') as HTMLButtonElement,
    );

    await screen.findByText('com_agents_builder_describe_draft_ready');
    expect(mockSearchCatalogMutateAsync).toHaveBeenCalledWith({
      dataClassification: DataClassification.unclassified,
      kind: 'skill',
      q: 'Briefing Note Skill',
    });
    expect(mockResolveDraftMutateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        drafts: [
          expect.objectContaining({
            catalog: expect.objectContaining({
              skills: expect.objectContaining({
                refs: [
                  expect.objectContaining({
                    ref: 'skill:briefing-note-id',
                  }),
                ],
              }),
            }),
          }),
        ],
      }),
    );
  });

  it('moves directly to Configure when the user reviews the staged draft', async () => {
    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'draft config' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    await screen.findByText('com_agents_builder_describe_draft_ready');
    expect(screen.queryByDisplayValue('IT Policy Research Advisor')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('com_agents_builder_describe_draft_apply'));

    expect(await screen.findByDisplayValue('IT Policy Research Advisor')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_described_draft_notice_title')).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_described_draft_notice_description'),
    ).toBeInTheDocument();
  });

  it('creates a resolved team from the original bundle and opens its visual canvas', async () => {
    const expectedBundle = mockCreateTeamDraftBundle();
    const rootAgent = createMockAgent();
    const reviewerAgent = {
      ...createMockAgent(),
      _id: 'agent-resource-reviewer',
      id: 'agent_reviewer',
      name: 'Risk Reviewer',
      name_en: 'Risk Reviewer',
      name_fr: 'Réviseur des risques',
    };
    mockResolveDraftMutateAsync.mockImplementation(async (bundle) =>
      mockCreateTeamDraftResolution(bundle),
    );
    mockCreateClusterMutateAsync.mockResolvedValue({
      rootAgent,
      agents: [rootAgent, reviewerAgent],
      draftIdByKey: {
        primary: rootAgent.id,
        reviewer: reviewerAgent.id,
      },
      postCreateTasks: [
        {
          ...expectedBundle.drafts[1].post_create,
          draft_key: 'reviewer',
          agent_id: reviewerAgent.id,
        },
      ],
    });

    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'team config' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    await screen.findByText('com_agents_builder_describe_cluster_create');
    expect(screen.getByText('com_agents_builder_describe_draft_team_ready')).toBeInTheDocument();
    expect(
      screen.queryByText('com_agents_builder_describe_draft_cluster_required'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_describe_draft_apply')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'Risk Reviewer: com_agents_builder_describe_draft_files_requested',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'Notify owner: Connect the owner notification action.',
    );
    expect(screen.getByTestId('agent-builder-team-draft-reviewer')).toHaveTextContent(
      'Risk Reviewer',
    );
    expect(screen.getByTestId('agent-builder-team-relationship-0')).toHaveTextContent(
      'IT Policy Research Advisor → Risk Reviewer',
    );
    expect(screen.getByTestId('agent-builder-team-relationship-0')).toHaveTextContent(
      'Review the proposed briefing for material risks.',
    );

    mockAgentById = createMockAgent();
    fireEvent.click(screen.getByText('com_agents_builder_describe_cluster_create'));

    await waitFor(() => {
      expect(mockCreateClusterMutateAsync).toHaveBeenCalledWith(expectedBundle);
    });
    expect(await screen.findByTestId('visual-canvas')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_follow_up_title')).toBeInTheDocument();
    expect(screen.getByText('Risk Reviewer')).toBeInTheDocument();
    expect(screen.queryByText('agent_reviewer')).not.toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_follow_up_setup_heading')).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_describe_draft_files_requested'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Notify owner/)).toHaveTextContent(
      'Connect the owner notification action.',
    );
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_describe_cluster_created',
    });

    mockAgentById = reviewerAgent;
    fireEvent.click(screen.getByText('com_agents_builder_follow_up_review'));
    expect(await screen.findByTestId('step-model')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_follow_up_title')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('com_agents_builder_follow_up_dismiss'));
    expect(screen.queryByText('com_agents_builder_follow_up_title')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'com_agents_builder_tab_visual' }));
    expect(await screen.findByTestId('visual-canvas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'com_agents_builder_tab_configure' }));
    expect(await screen.findByTestId('step-model')).toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_follow_up_title')).not.toBeInTheDocument();
  });

  it('restages a changed cluster resolution returned by the create endpoint', async () => {
    const bundle = mockCreateTeamDraftBundle();
    mockResolveDraftMutateAsync.mockImplementation(async (candidate) =>
      mockCreateTeamDraftResolution(candidate),
    );
    mockCreateClusterMutateAsync.mockRejectedValue(
      new AgentBuilderClusterResolutionError({
        status: 'blocked',
        bundle,
        resolutions: [
          {
            kind: 'skill',
            ref: 'skill:removed',
            status: 'unresolved',
            path: 'drafts.1.catalog.skills.refs.0',
            reason: 'The selected skill is no longer available.',
          },
        ],
        issues: [
          {
            code: 'AGENT_BUILDER_REFERENCE_UNRESOLVED',
            severity: 'error',
            path: 'drafts.1.catalog.skills.refs.0',
            message: 'The selected skill is no longer available.',
            requires_user_action: true,
          },
        ],
        resolved: null,
      }),
    );

    renderPage('/agents/new?tab=describe');
    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'team config' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    await screen.findByText('com_agents_builder_describe_cluster_create');
    expect(screen.getByTestId('agent-builder-team-draft-reviewer')).toHaveTextContent(
      'Risk Reviewer',
    );
    expect(screen.getByTestId('agent-builder-team-relationship-0')).toHaveTextContent(
      'IT Policy Research Advisor → Risk Reviewer',
    );
    expect(screen.getByTestId('agent-builder-team-relationship-0')).toHaveTextContent(
      'Review the proposed briefing for material risks.',
    );
    fireEvent.click(screen.getByText('com_agents_builder_describe_cluster_create'));

    await screen.findByText('com_agents_builder_describe_draft_blocked');
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_describe_cluster_resolution_changed',
      status: 'error',
    });
  });

  it('creates a complex described agent and returns to the marketplace', async () => {
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          allowedTools: [Tools.execute_code, Tools.file_search],
        },
      },
    };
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
    await screen.findByText('com_agents_builder_describe_draft_ready');
    fireEvent.click(screen.getByText('com_agents_builder_describe_draft_apply'));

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
        tools: expect.arrayContaining([Tools.execute_code, Tools.file_search]),
        conversation_starters: ['Summarize this policy'],
        conversation_starters_fr: ['Résumez cette politique'],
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

  it('preserves every single-agent post-create task through Apply and creation', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      skillsEnabled: true,
      subagentsEnabled: true,
    };

    renderPage('/agents/new?tab=describe');

    fireEvent.change(screen.getByLabelText('com_agents_builder_chat_input_label'), {
      target: { value: 'draft config with follow-up' },
    });
    fireEvent.click(screen.getByLabelText('com_agents_builder_chat_send'));

    await screen.findByText('com_agents_builder_describe_draft_ready');
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'com_agents_builder_describe_draft_knowledge_requested',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'com_agents_builder_describe_draft_files_requested',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'com_agents_builder_describe_draft_avatar_requested: Use the approved program logo.',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'com_agents_builder_describe_draft_publication_requested',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'Configure notifier: Connect the approved notification endpoint.',
    );
    expect(screen.getByTestId('agent-builder-draft-follow-up')).toHaveTextContent(
      'Confirm the publication owner before launch.',
    );

    fireEvent.click(screen.getByText('com_agents_builder_describe_draft_apply'));

    await screen.findByDisplayValue('IT Policy Research Advisor');
    mockAgentById = {
      ...createMockAgent(),
      id: 'agent_created',
      name: 'IT Policy Research Advisor',
      name_en: 'IT Policy Research Advisor',
    };
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(mockCreateAgentMutateAsync).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('com_agents_builder_follow_up_title')).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_follow_up_title').closest('section'),
    ).toHaveAttribute('role', 'status');
    expect(
      screen.getByRole('status', { name: 'com_agents_builder_follow_up_title' }),
    ).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('IT Policy Research Advisor')).toBeInTheDocument();
    expect(screen.queryByText('agent_created')).not.toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_follow_up_setup_heading')).toBeInTheDocument();
    expect(screen.getByText('com_agents_builder_follow_up_details_heading')).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_describe_draft_knowledge_requested'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_describe_draft_files_requested'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'com_agents_builder_describe_draft_avatar_requested: Use the approved program logo.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('com_agents_builder_describe_draft_publication_requested'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'com_agents_builder_follow_up_visibility: com_agents_builder_visibility_organization',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Configure notifier/)).toHaveTextContent(
      'Connect the approved notification endpoint.',
    );
    expect(screen.getByText(/Confirm the publication owner/)).toBeInTheDocument();
    expect(screen.queryByTestId('agents-marketplace')).not.toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_follow_up_review')).not.toBeInTheDocument();
  });

  it('falls back to the first allowed builder model even when the picker is hidden', async () => {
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
    fireEvent.click(iconButtons[iconButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText('built policy helper')).toBeInTheDocument();
    });
    expect(input.value).toBe('');
  });

  it('waits for startup config before resolving a hidden builder fallback', async () => {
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
        builderProvider: '',
        builderModel: '',
        runtimeProvider: 'openAI',
        runtimeModel: 'gpt-4.1',
        showModelPickerToAdmins: false,
      },
    };

    await act(async () => {
      await view.router.navigate('/agents/new?tab=describe&startup=loaded');
    });

    await waitFor(() => {
      const refreshedIconButtons = screen
        .getAllByRole('button')
        .filter((button) => (button.textContent ?? '').trim().length === 0);
      expect(refreshedIconButtons[refreshedIconButtons.length - 1]).not.toBeDisabled();
    });
  });

  it('keeps the input when no builder models are available', async () => {
    mockEndpointsConfig = {
      agents: { allowedProviders: ['openAI'] },
      openAI: {},
    };
    mockModelsByProvider = {};
    mockModelsFetchedAfterMount = true;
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

  it('associates the required-name error with the English name input', async () => {
    renderPage('/agents/new?tab=configure');

    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    const nameInput = screen.getByLabelText(/com_agents_builder_identity_name_en/);
    await waitFor(() => expect(nameInput).toHaveAttribute('aria-invalid', 'true'));
    expect(nameInput).toHaveAttribute('aria-describedby', 'agent-name-en-error');
    expect(screen.getByText('com_agents_builder_validation_name_required')).toHaveAttribute(
      'id',
      'agent-name-en-error',
    );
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

  it('shows existing actions and opens the actions panel when classification policy allows them', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      actionsEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: true,
        },
      },
    };
    mockAgentById = createMockAgent(mockCurrentUserId);
    mockActions = [
      {
        action_id: 'action-notifier',
        agent_id: 'agent_test_owner',
        metadata: { domain: 'notify.example.test' },
        version: 1,
      },
    ];

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.click(await screen.findByRole('button', { name: 'notify.example.test' }));
    expect(mockSetAction).toHaveBeenCalledWith(mockActions[0]);
    expect(mockSetActivePanel).toHaveBeenCalledWith('actions');
    expect(await screen.findByTestId('actions-panel')).toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_save_changes')).not.toBeInTheDocument();
  });

  it('resets the action editor when navigating to a different agent in the reused builder', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      actionsEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: true,
        },
      },
    };
    mockAgentById = createMockAgent(mockCurrentUserId);
    mockActions = [
      {
        action_id: 'action-notifier',
        agent_id: 'agent_test_owner',
        metadata: { domain: 'notify.example.test' },
        version: 1,
      },
    ];
    renderPageWithRouteNavProbe('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.click(await screen.findByRole('button', { name: 'notify.example.test' }));
    expect(await screen.findByTestId('actions-panel')).toBeInTheDocument();

    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      _id: 'agent-resource-other',
      id: 'agent_other',
      name: 'Other Agent',
      name_en: 'Other Agent',
      version: 2,
    };
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(screen.queryByTestId('actions-panel')).not.toBeInTheDocument();
    });
    expect(screen.getByText('com_agents_builder_save_changes')).toBeInTheDocument();
  });

  it('blocks route changes while an action editor is dirty and continues after confirmation', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      actionsEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: true,
        },
      },
    };
    mockAgentById = createMockAgent(mockCurrentUserId);
    mockActions = [
      {
        action_id: 'action-notifier',
        agent_id: 'agent_test_owner',
        metadata: { domain: 'notify.example.test' },
        version: 1,
      },
    ];
    renderPageWithRouteNavProbe('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.click(await screen.findByRole('button', { name: 'notify.example.test' }));
    fireEvent.click(await screen.findByTestId('dirty-action-editor'));
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith('com_agents_builder_leave_unsaved_confirm');
    });
    expect(screen.getByTestId('actions-panel')).toBeInTheDocument();

    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      _id: 'agent-resource-other',
      id: 'agent_other',
      name: 'Other Agent',
      name_en: 'Other Agent',
      version: 2,
    };
    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(screen.queryByTestId('actions-panel')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
    ).toHaveValue('Other Agent');
  });

  it('defers action setup until a new agent has been created', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      actionsEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: true,
        },
      },
    };

    renderPage('/agents/new?tab=configure');

    fireEvent.click(screen.getByText('com_assistants_add_actions'));
    expect(mockSetActivePanel).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_assistants_actions_disabled',
      status: 'warning',
    });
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

  it('blocks editing after the expanded request fails and retries with the full configuration', async () => {
    const fullAgent = {
      ...createMockAgent(),
      version: 3,
      instructions: 'Preserve the existing private instructions.',
      tools: ['private_mcp_tool'],
    };
    mockAgentQueryData = {
      id: fullAgent.id,
      _id: fullAgent._id,
      version: fullAgent.version,
      name: fullAgent.name,
      author: fullAgent.author,
      provider: fullAgent.provider,
      model: fullAgent.model,
      tools: [],
    };
    mockExpandedAgentError = true;
    const { router } = renderPage(`/agents/${fullAgent.id}/edit?tab=configure`);

    expect(screen.getByRole('alert')).toHaveTextContent('com_agents_error_generic');
    expect(
      screen.queryByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('com_agents_builder_save_changes')).not.toBeInTheDocument();
    expect(mockUpdateAgentMutateAsync).not.toHaveBeenCalled();

    mockExpandedAgentRefetch.mockImplementation(async () => {
      mockExpandedAgentError = false;
      mockExpandedAgentQueryData = fullAgent;
      await router.navigate(`/agents/${fullAgent.id}/edit?tab=configure&retried=1`);
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));

    const name = await screen.findByPlaceholderText(
      'com_agents_builder_identity_name_placeholder_en',
    );
    expect(name).toHaveValue(fullAgent.name_en);
    expect(mockExpandedAgentRefetch).toHaveBeenCalledTimes(1);
    fireEvent.change(name, { target: { value: 'Renamed after retry' } });
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));
    await waitFor(() => {
      expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          agent_id: fullAgent.id,
          data: expect.objectContaining({
            instructions: fullAgent.instructions,
            tools: fullAgent.tools,
          }),
        }),
      );
    });
  });

  it('blocks editing when a cached expanded agent has a failed request', () => {
    mockAgentById = createMockAgent();
    mockExpandedAgentError = true;
    renderPage(`/agents/${mockAgentById.id}/edit?tab=configure`);
    expect(screen.getByRole('alert')).toHaveTextContent('com_agents_error_generic');
    expect(screen.queryByText('com_agents_builder_save_changes')).not.toBeInTheDocument();
    expect(mockUpdateAgentMutateAsync).not.toHaveBeenCalled();
  });

  it('blocks editing when the expanded response belongs to another agent', () => {
    mockAgentQueryData = createMockAgent();
    mockExpandedAgentQueryData = { ...createMockAgent(), id: 'agent_other' };
    renderPage('/agents/agent_test_owner/edit?tab=configure');
    expect(screen.getByRole('alert')).toHaveTextContent('com_agents_error_generic');
    expect(screen.queryByText('com_agents_builder_save_changes')).not.toBeInTheDocument();
    expect(mockUpdateAgentMutateAsync).not.toHaveBeenCalled();
  });

  it('waits for expanded configuration before editing and preserves it when saving', async () => {
    const fullAgent = {
      ...createMockAgent(),
      version: 3,
      instructions: 'Keep this private configuration.',
      tools: ['private_mcp_tool'],
      model_parameters: { ...createMockAgent().model_parameters, temperature: 0.4 },
      edges: [{ from: 'agent_test_owner', to: 'agent_delegate', edgeType: 'handoff' as const }],
      subagents: { enabled: true, allowSelf: false, agent_ids: ['agent_delegate'] },
    };
    mockAgentQueryData = {
      id: fullAgent.id,
      _id: fullAgent._id,
      version: fullAgent.version,
      name: fullAgent.name,
      author: fullAgent.author,
      provider: fullAgent.provider,
      model: fullAgent.model,
      tools: [],
    };
    mockExpandedAgentLoading = true;
    const { router } = renderPage(`/agents/${fullAgent.id}/edit?tab=configure`);

    expect(screen.queryByText('com_agents_builder_save_changes')).not.toBeInTheDocument();
    expect(mockUpdateAgentMutateAsync).not.toHaveBeenCalled();

    mockExpandedAgentQueryData = fullAgent;
    mockExpandedAgentLoading = false;
    await act(async () => {
      await router.navigate(`/agents/${fullAgent.id}/edit?tab=configure&loaded=1`);
    });
    fireEvent.change(
      await screen.findByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      { target: { value: 'Renamed without losing configuration' } },
    );
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));

    await waitFor(() => {
      expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          agent_id: fullAgent.id,
          data: expect.objectContaining({
            instructions: fullAgent.instructions,
            tools: expect.arrayContaining(fullAgent.tools),
            model_parameters: expect.objectContaining({ temperature: 0.4 }),
            edges: fullAgent.edges,
            subagents: fullAgent.subagents,
          }),
        }),
      );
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

    mockExpandedAgentQueryData = mockAgentQueryData;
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

    mockExpandedAgentQueryData = mockAgentQueryData;
    renderPage('/agents/agent_no_subagent_targets/edit?tab=configure');

    expect(
      await screen.findAllByText('com_agents_builder_subagents_no_delegates'),
    ).not.toHaveLength(0);
    expect(
      screen.queryByText('com_agents_builder_subagents_self_spawn_only'),
    ).not.toBeInTheDocument();
  });

  it('waits for save confirmation before creating an agent above 50 steps', async () => {
    renderPage('/agents/new');
    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Long task agent' },
      },
    );
    fireEvent.click(screen.getByText('com_agents_builder_advanced_heading'));
    fireEvent.change(screen.getByLabelText('Agent steps'), { target: { value: '500' } });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));
    await screen.findByRole('alertdialog');
    expect(mockCreateAgentMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_cancel' }));
    expect(screen.getByLabelText('Agent steps')).toHaveValue(500);
    expect(mockCreateAgentMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_confirm' }));
    await waitFor(() => expect(mockCreateAgentMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockCreateAgentMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ recursion_limit: 500 }),
    );
  });

  it('waits for save confirmation before updating an agent above 50 steps', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPage(`/agents/${mockAgentById.id}/edit?tab=configure`);
    fireEvent.click(screen.getByText('com_agents_builder_advanced_heading'));
    fireEvent.change(screen.getByLabelText('Agent steps'), { target: { value: '500' } });
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));
    await screen.findByRole('alertdialog');
    expect(mockUpdateAgentMutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_confirm' }));
    await waitFor(() => expect(mockUpdateAgentMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recursion_limit: 500 }) }),
    );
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

  it('enables managed Web Search by default for a new Unclassified agent', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      webSearchEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedTools: [Tools.web_search],
        },
      },
    };

    renderPage('/agents/new');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Research advisor' },
      },
    );
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(mockCreateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          web_search: true,
        }),
      );
    });
  });

  it('clears a dirty Web Search selection when a new agent moves to Protected B', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      webSearchEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedTools: [Tools.web_search],
        },
        protected_b: {
          enabled: true,
          allowedTools: [],
        },
      },
    };

    renderPage('/agents/new?tab=configure');

    await waitFor(() => {
      expect(screen.getByTestId('web-search-value')).toHaveTextContent('true');
    });
    fireEvent.click(screen.getByTestId('enable-web-search'));
    fireEvent.change(screen.getByLabelText('com_ui_classification_label'), {
      target: { value: DataClassification.protected_b },
    });

    await waitFor(() => {
      expect(screen.getByTestId('web-search-value')).toHaveTextContent('false');
    });

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Protected policy advisor' },
      },
    );
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(mockCreateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          dataClassification: DataClassification.protected_b,
          web_search: false,
        }),
      );
    });
  });

  it('clears Web Search when an existing agent moves to Protected B', async () => {
    mockAgentCapabilities = {
      ...defaultAgentCapabilities,
      webSearchEnabled: true,
    };
    mockStartupConfig = {
      ...mockStartupConfig,
      classificationPolicies: {
        unclassified: {
          enabled: true,
          allowedTools: [Tools.web_search],
        },
        protected_b: {
          enabled: true,
          allowedTools: [],
        },
      },
    };
    mockAgentById = {
      ...createMockAgent(),
      dataClassification: DataClassification.unclassified,
      tools: [Tools.web_search],
    };

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    await waitFor(() => {
      expect(screen.getByTestId('web-search-value')).toHaveTextContent('true');
    });
    fireEvent.change(screen.getByLabelText('com_ui_classification_label'), {
      target: { value: DataClassification.protected_b },
    });

    await waitFor(() => {
      expect(screen.getByTestId('web-search-value')).toHaveTextContent('false');
    });
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));

    await waitFor(() => {
      expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith({
        agent_id: 'agent_test_owner',
        data: expect.objectContaining({
          dataClassification: DataClassification.protected_b,
          web_search: false,
        }),
      });
    });
  });

  it('exposes a removal path for an existing agent legacy tool without enabling the picker', async () => {
    mockRegularTools = [{ pluginKey: 'calculator', name: 'Calculator' } as TPlugin];
    mockAgentById = {
      ...createMockAgent(),
      tools: ['calculator'],
    };

    renderPage('/agents/agent_test_owner/edit?tab=configure');

    expect(await screen.findByText('com_agents_builder_legacy_tools_title')).toBeInTheDocument();
    expect(screen.getByText('Calculator')).toBeInTheDocument();
    expect(screen.queryByText('com_assistants_add_tools')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_agents_builder_remove_legacy_tool' }));

    await waitFor(() => {
      expect(screen.queryByText('Calculator')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('com_agents_builder_status_unsaved');
    });
  });

  it('opens Visual for a new agent and preserves the self reference in the create payload', async () => {
    renderPage('/agents/new?tab=configure');

    fireEvent.change(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      {
        target: { value: 'Policy advisor' },
      },
    );
    fireEvent.click(screen.getByRole('tab', { name: 'com_agents_builder_tab_visual' }));
    fireEvent.click(await screen.findByTestId('visual-canvas-add-edge'));
    fireEvent.click(screen.getByText('com_agents_builder_create_button'));

    await waitFor(() => {
      expect(mockCreateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          edges: [
            {
              from: AGENT_SELF_REFERENCE,
              to: 'agent_b',
              edgeType: 'handoff',
            },
          ],
        }),
      );
    });
  });

  it('honors a new-agent Visual deep link', async () => {
    renderPage('/agents/new?tab=visual');

    expect(await screen.findByTestId('visual-canvas')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'com_agents_builder_tab_visual' })).not.toBeDisabled();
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

  it('stays on the canvas after saving from the visual tab', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPage('/agents/agent_test_owner/edit?tab=visual');

    fireEvent.click(await screen.findByTestId('visual-canvas-add-edge'));
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));

    await waitFor(() => {
      expect(mockUpdateAgentMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          agent_id: 'agent_test_owner',
          data: expect.objectContaining({
            edges: [{ from: 'agent_test_owner', to: 'agent_b', edgeType: 'handoff' }],
          }),
        }),
      );
    });
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_agents_builder_agent_updated',
    });
    /** Navigating to the marketplace would discard the viewport and expansion state. */
    expect(screen.queryByTestId('agents-marketplace')).not.toBeInTheDocument();
    expect(screen.getByTestId('visual-canvas')).toBeInTheDocument();
  });

  it('still returns to the marketplace after saving from the configure tab', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPage('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.change(
      await screen.findByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      { target: { value: 'Renamed from configure' } },
    );
    fireEvent.click(screen.getByText('com_agents_builder_save_changes'));

    await waitFor(() => {
      expect(screen.getByTestId('agents-marketplace')).toBeInTheDocument();
    });
  });

  it('does not carry an edited agent into the new-agent form', async () => {
    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      subagents: { enabled: true, allowSelf: true, agent_ids: ['agent_delegate'] },
    } as Agent;
    renderPageWithNavProbe('/agents/agent_test_owner/edit?tab=configure');

    const nameInput = await screen.findByPlaceholderText(
      'com_agents_builder_identity_name_placeholder_en',
    );
    await waitFor(() => expect(nameInput).toHaveValue('Owner Test Agent'));

    /** Dirty the form, which used to block the create route from re-seeding. */
    fireEvent.change(nameInput, { target: { value: 'Edited but never saved' } });

    fireEvent.click(screen.getByTestId('goto-new-agent'));

    await waitFor(() => {
      expect(screen.getByText('com_agents_builder_create_button')).toBeInTheDocument();
    });
    expect(window.confirm).toHaveBeenCalledWith('com_agents_builder_leave_unsaved_confirm');
    expect(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
    ).toHaveValue('');
    expect(
      screen.getByPlaceholderText('com_agents_builder_identity_desc_placeholder_en'),
    ).toHaveValue('');
  });

  it('keeps dirty edits on a rejected route change and hydrates the confirmed agent', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    renderPageWithRouteNavProbe('/agents/agent_test_owner/edit?tab=configure');

    const nameInput = await screen.findByPlaceholderText(
      'com_agents_builder_identity_name_placeholder_en',
    );
    await waitFor(() => expect(nameInput).toHaveValue('Owner Test Agent'));
    fireEvent.change(nameInput, { target: { value: 'Edited but never saved' } });

    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith('com_agents_builder_leave_unsaved_confirm');
    });
    expect(nameInput).toHaveValue('Edited but never saved');

    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      _id: 'agent-resource-other',
      id: 'agent_other',
      name: 'Other Agent',
      name_en: 'Other Agent',
      version: 2,
    };
    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      ).toHaveValue('Other Agent');
    });
  });

  it('makes policy-corrected model fields saveable and protects them from navigation', async () => {
    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      provider: 'azureOpenAI',
      model: 'disallowed-model',
    };
    renderPageWithRouteNavProbe('/agents/agent_test_owner/edit?tab=configure');

    const saveButton = await screen.findByText('com_agents_builder_save_changes');
    expect(saveButton).toBeDisabled();

    fireEvent.click(screen.getByTestId('apply-policy-model-correction'));

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled();
      expect(screen.getByText('com_agents_builder_status_unsaved')).toBeInTheDocument();
    });

    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByTestId('goto-other-agent'));

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith('com_agents_builder_leave_unsaved_confirm');
    });
    expect(
      screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
    ).toHaveValue('Owner Test Agent');
  });

  it('hydrates persisted advanced tool-output flags for an existing agent', async () => {
    mockAgentById = {
      ...createMockAgent(mockCurrentUserId),
      end_after_tools: true,
      hide_sequential_outputs: true,
    };
    renderPage('/agents/agent_test_owner/edit?tab=configure');

    fireEvent.click(await screen.findByText('com_agents_builder_advanced_heading'));

    expect(await screen.findByTestId('end-after-tools')).toHaveTextContent('true');
    expect(screen.getByTestId('hide-sequential-outputs')).toHaveTextContent('true');
  });

  it('re-hydrates an agent after visiting the new-agent form', async () => {
    mockAgentById = createMockAgent(mockCurrentUserId);
    const { unmount } = renderPageWithNavProbe('/agents/agent_test_owner/edit?tab=configure');

    await waitFor(() =>
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      ).toHaveValue('Owner Test Agent'),
    );
    fireEvent.click(screen.getByTestId('goto-new-agent'));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      ).toHaveValue(''),
    );

    unmount();

    /** Re-opening the same agent must hydrate again, not reuse the stale signature. */
    renderPageWithNavProbe('/agents/agent_test_owner/edit?tab=configure');
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText('com_agents_builder_identity_name_placeholder_en'),
      ).toHaveValue('Owner Test Agent'),
    );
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
        dataClassification: DataClassification.unclassified,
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
        dataClassification: DataClassification.unclassified,
        direction: 'fr_to_en',
      }),
    );
  });
});
