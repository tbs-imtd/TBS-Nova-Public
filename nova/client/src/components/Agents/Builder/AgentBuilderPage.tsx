import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useReducedMotion } from 'framer-motion';
import { useForm, FormProvider, useFormContext, useWatch, Controller } from 'react-hook-form';
import { useGetModelsQuery, useSearchPrincipalsQuery } from 'librechat-data-provider/react-query';
import {
  unstable_usePrompt,
  useBeforeUnload,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  MessageSquare,
  PanelRight,
  Save,
  Send,
  X,
  Trash2,
} from 'lucide-react';
import {
  Label,
  Button,
  OGDialog,
  OGDialogTrigger,
  OGDialogTemplate,
  useToastContext,
  Input,
  Switch,
  Textarea,
} from '@librechat/client';
import {
  EModelEndpoint,
  getAgentBuilderClusterResolutionError,
  normalizeSystemRole,
  PermissionTypes,
  Permissions,
  PermissionBits,
  ReasoningEffort,
  ResourceType,
  SystemRoles,
  PrincipalType,
  Tools,
} from 'librechat-data-provider';
import type {
  AgentBuilderCatalogSearchItemV1,
  AgentBuilderCapabilityManifestV1,
  AgentBuilderDraftResolutionResultV1,
  AgentBuilderReferenceResolutionV1,
  AgentBuilderPostCreateTaskV1,
  TResolvedAgentBuilderDefaults,
  TPrincipalSearchResult,
  ModelReasoningEffort,
  AgentDraftV1,
  Agent,
} from 'librechat-data-provider';
import type { TPlugin } from 'librechat-data-provider';
import type { StructuredClarificationAnswer } from '~/components/Chat/Input/StructuredChoiceClarification';
import type { StagedAgentBuilderConfig } from './ChatCreator/useConfigExtractor';
import type { ChatMessage } from './ChatCreator/useAgentCreatorChat';
import type { AgentForm } from '~/common';
import {
  useCreateAgentMutation,
  useCreateAgentClusterMutation,
  useDeleteAgentMutation,
  useGetAgentByIdQuery,
  useGetAgentDeletePreviewQuery,
  useAgentBuilderManifestQuery,
  useGetExpandedAgentByIdQuery,
  useGetAgentCategoriesQuery,
  useGetEndpointsQuery,
  useGetStartupConfig,
  useListSkillsQuery,
  useResolveAgentDraftBundleMutation,
  useSearchAgentBuilderCatalogMutation,
  useTransferAgentOwnershipMutation,
  useTranslateAgentMetadataMutation,
  useUpdateAgentMutation,
  useUploadAgentAvatarMutation,
} from '~/data-provider';
import {
  areActionsAllowedForClassification,
  buildAgentToolsPayload,
  cn,
  createProviderOption,
  getDefaultAgentFormValues,
  getDefaultAgentModelParameters,
  getContactDisplayName,
  isToolAllowedForClassification,
  renderAgentAvatar,
  shouldShowProtectedBOption,
} from '~/utils';
import {
  AGENT_BUILDER_TOUR_ANCHORS,
  AGENT_BUILDER_TOUR_COPY_KEYS,
  AGENT_BUILDER_TOUR_ID,
  AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT,
  canOfferAgentBuilderTour,
  matchesAgentBuilderCreateRoute,
} from '~/components/Tour/registry/agentBuilder';
import {
  ConversationComposer,
  ConversationComposerFooter,
  ConversationComposerInput,
} from '~/components/Chat/Input/ConversationComposer';
import {
  composeAgentUpdatePayload,
  isAvatarUploadOnlyDirty,
  persistAvatarChanges,
} from '~/components/SidePanel/Agents/AgentPanel';
import {
  extractAgentBuilderConfig,
  extractAgentBuilderPlanConfig,
  useConfigExtractor,
} from './ChatCreator/useConfigExtractor';
import {
  getBuilderProviderKeys,
  hasResolvedBuilderModels,
  resolveBuilderModelSelection,
} from './ChatCreator/modelSelection';
import LegacyAgentTools, {
  getLegacyAgentToolIds,
} from '~/components/SidePanel/Agents/LegacyAgentTools';
import AssistantConversationStarters from '~/components/SidePanel/Builder/AssistantConversationStarters';
import { SHOW_TOOLS_SECTION, SHOW_MCP_SECTION } from '~/components/SidePanel/Agents/featureFlags';
import StructuredChoiceClarification from '~/components/Chat/Input/StructuredChoiceClarification';
import AdditionalToolsComingSoon from '~/components/SidePanel/Agents/AdditionalToolsComingSoon';
import PeoplePickerSearchItem from '~/components/Sharing/PeoplePicker/PeoplePickerSearchItem';
import useAgentBuilderFileCapabilities from '~/hooks/Agents/useAgentBuilderFileCapabilities';
import { useAuthContext, useHasAccess, useLocalize, useResourcePermissions } from '~/hooks';
import ConversationSuggestionList from '~/components/Chat/Input/ConversationSuggestionList';
import useAgentStepLimitConfirmation from '~/hooks/Agents/useAgentStepLimitConfirmation';
import AgentCategorySelector from '~/components/SidePanel/Agents/AgentCategorySelector';
import AgentSubagents from '~/components/SidePanel/Agents/Advanced/AgentSubagents';
import { SearchPicker } from '~/components/Sharing/PeoplePicker/SearchPicker';
import { ToolSelectDialog, MCPToolSelectDialog } from '~/components/Tools';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import ConversationTurn from '~/components/Chat/Messages/ConversationTurn';
import AgentPageBackButton from '~/components/Agents/AgentPageBackButton';
import { useAgentCreatorChat } from './ChatCreator/useAgentCreatorChat';
import { AgentPanelProvider, useAgentPanelContext } from '~/Providers';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import Instructions from '~/components/SidePanel/Agents/Instructions';
import ActionsPanel from '~/components/SidePanel/Agents/ActionsPanel';
import AgentAvatar from '~/components/SidePanel/Agents/AgentAvatar';
import { getAdminCenterUrl } from '~/components/Nav/adminCenterUrl';
import FileContext from '~/components/SidePanel/Agents/FileContext';
import SearchForm from '~/components/SidePanel/Agents/Search/Form';
import { getCatalogSearchSeed } from './ChatCreator/catalogSearch';
import FileSearch from '~/components/SidePanel/Agents/FileSearch';
import { getAgentChatPath } from '~/components/Agents/agentChat';
import Artifacts from '~/components/SidePanel/Agents/Artifacts';
import AgentTool from '~/components/SidePanel/Agents/AgentTool';
import { SkillSelectDialog } from '~/components/Skills/dialogs';
import { isElementRendered } from '~/components/Tour/tourSteps';
import CodeForm from '~/components/SidePanel/Agents/Code/Form';
import MCPTools from '~/components/SidePanel/Agents/MCPTools';
import { useVisibleTools } from '~/hooks/MCP/useVisibleTools';
import StopButton from '~/components/Chat/Input/StopButton';
import ChatModelPicker from './ChatCreator/ChatModelPicker';
import Action from '~/components/SidePanel/Builder/Action';
import useBuilderAgentFiles from './useBuilderAgentFiles';
import PreviewBadge from '~/components/ui/PreviewBadge';
import StepAdvanced from './Wizard/steps/StepAdvanced';
import { useOnboardingTour } from '~/components/Tour';
import { Panel, isEphemeralAgent } from '~/common';
import StepModel from './Wizard/steps/StepModel';
import store from '~/store';

type BuilderTab = 'describe' | 'configure' | 'visual';
type AgentDataClassification = NonNullable<AgentForm['dataClassification']>;
type ResolvedAgentBuilderDraft = NonNullable<
  AgentBuilderDraftResolutionResultV1['resolved']
>['drafts'][number];

const VisualCanvasPane = lazy(() => import('./VisualCanvas/VisualCanvasPane'));
const BUILDER_TABS: readonly BuilderTab[] = ['describe', 'configure', 'visual'];
const AGENT_BUILDER_BLOCKING_SURFACE_SELECTOR = '[role="dialog"], .account-settings-popover';
const REASONING_EFFORT_LABEL_KEYS: Record<ReasoningEffort, string> = {
  [ReasoningEffort.unset]: 'com_ui_auto',
  [ReasoningEffort.none]: 'com_ui_none',
  [ReasoningEffort.minimal]: 'com_ui_minimal',
  [ReasoningEffort.low]: 'com_ui_low',
  [ReasoningEffort.medium]: 'com_ui_medium',
  [ReasoningEffort.high]: 'com_ui_high',
  [ReasoningEffort.xhigh]: 'com_ui_xhigh',
};

const hasBlockingAgentBuilderSurface = (): boolean =>
  typeof document !== 'undefined' &&
  Array.from(document.querySelectorAll<HTMLElement>(AGENT_BUILDER_BLOCKING_SURFACE_SELECTOR)).some(
    isElementRendered,
  );

type AuthUserWithIdentifiers = {
  id?: string;
  _id?: string;
};

const getAuthUserId = (user: AuthUserWithIdentifiers | null | undefined) => user?.id ?? user?._id;

const getBuilderTabId = (tab: BuilderTab) => `agent-builder-tab-${tab}`;
const getBuilderPanelId = (tab: BuilderTab) => `agent-builder-panel-${tab}`;

function BuilderLoadingSpinner() {
  const localize = useLocalize();

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={localize('com_ui_loading')}
    >
      <div
        className="h-8 w-8 animate-spin rounded-full border-2 border-border-medium border-t-text-primary"
        aria-hidden="true"
      />
    </div>
  );
}

function getTab(searchParams: URLSearchParams, isEditing: boolean): BuilderTab {
  const tab = searchParams.get('tab');
  if (tab === 'describe' && !isEditing) {
    return 'describe';
  }
  if (tab === 'visual') {
    return 'visual';
  }
  return 'configure';
}

const AGENT_REASONING_EFFORT_BY_POLICY = {
  auto: ReasoningEffort.unset,
  none: ReasoningEffort.none,
  minimal: ReasoningEffort.minimal,
  low: ReasoningEffort.low,
  medium: ReasoningEffort.medium,
  high: ReasoningEffort.high,
  xhigh: ReasoningEffort.xhigh,
} satisfies Record<ModelReasoningEffort, ReasoningEffort>;

function getNewAgentFormDefaults(
  builderDefaults?: Pick<
    TResolvedAgentBuilderDefaults,
    | 'runtimeProvider'
    | 'runtimeModel'
    | 'runtimeReasoningEffort'
    | 'runtimeAllowUserReasoningOverride'
  > | null,
): AgentForm {
  const defaults = getDefaultAgentFormValues();
  const runtimeProvider = builderDefaults?.runtimeProvider?.trim();
  const runtimeModel = builderDefaults?.runtimeModel?.trim();
  const runtimeReasoningEffort = builderDefaults?.runtimeReasoningEffort;

  if (runtimeProvider) {
    defaults.provider = createProviderOption(runtimeProvider);
  }
  if (runtimeModel) {
    defaults.model = runtimeModel;
  }
  if (runtimeReasoningEffort) {
    defaults.reasoning_effort = AGENT_REASONING_EFFORT_BY_POLICY[runtimeReasoningEffort];
  }
  if (builderDefaults?.runtimeAllowUserReasoningOverride != null) {
    defaults.allow_reasoning_effort_override = builderDefaults.runtimeAllowUserReasoningOverride;
  }

  return defaults;
}

function normalizeAgentForm(agentData: Agent): AgentForm {
  const rawTools = agentData.tools ?? [];
  const hasExecuteCode = rawTools.includes('execute_code');
  const hasFileSearch = rawTools.includes('file_search');
  const hasWebSearch = rawTools.includes('web_search');
  const remainingTools = rawTools.filter(
    (toolId) => !['execute_code', 'file_search', 'web_search'].includes(toolId),
  );

  return {
    ...getDefaultAgentFormValues(),
    agent: {
      ...agentData,
      label: agentData.name ?? agentData.name_en ?? agentData.name_fr ?? agentData.id,
      value: agentData.id,
    },
    id: agentData.id ?? '',
    name: agentData.name ?? agentData.name_en ?? agentData.name_fr ?? '',
    name_en: agentData.name_en ?? agentData.name ?? '',
    name_fr: agentData.name_fr ?? '',
    description:
      agentData.description ?? agentData.description_en ?? agentData.description_fr ?? '',
    description_en: agentData.description_en ?? agentData.description ?? '',
    description_fr: agentData.description_fr ?? '',
    instructions: agentData.instructions ?? '',
    conversation_starters: agentData.conversation_starters ?? [],
    conversation_starters_fr: agentData.conversation_starters_fr ?? [],
    reasoning_effort:
      agentData.reasoning_effort ??
      (typeof agentData.model_parameters?.reasoning_effort === 'string'
        ? agentData.model_parameters.reasoning_effort
        : undefined),
    allow_reasoning_effort_override: agentData.allow_reasoning_effort_override ?? true,
    model: agentData.model ?? '',
    provider: agentData.provider
      ? { label: agentData.provider, value: agentData.provider }
      : undefined,
    model_parameters: agentData.model_parameters ?? getDefaultAgentModelParameters(),
    tools: remainingTools,
    tool_options: agentData.tool_options,
    skills: agentData.skills,
    skills_enabled: agentData.skills_enabled,
    agent_ids: agentData.agent_ids ?? [],
    edges: agentData.edges ?? [],
    subagents: agentData.subagents,
    artifacts: agentData.artifacts ?? '',
    end_after_tools: agentData.end_after_tools,
    hide_sequential_outputs: agentData.hide_sequential_outputs,
    recursion_limit: agentData.recursion_limit,
    category: agentData.category ?? 'general',
    visibility: agentData.visibility ?? 'private',
    dataClassification: agentData.dataClassification ?? 'unclassified',
    visualMode: agentData.visualMode ?? (agentData.avatar?.filepath ? 'image' : 'category'),
    iconKey: agentData.iconKey ?? '',
    support_contact: agentData.support_contact ?? { name: '', email: '' },
    execute_code: hasExecuteCode,
    file_search: hasFileSearch,
    web_search: hasWebSearch,
    avatar_preview: agentData.avatar?.filepath ?? '',
    avatar_action: null,
    avatar_file: null,
  };
}

function BuilderHeader({
  isEditing,
  activeTab,
  onTabChange,
  onBack,
  previewOpen,
  onTogglePreview,
}: {
  isEditing: boolean;
  activeTab: BuilderTab;
  onTabChange: (tab: BuilderTab) => void;
  onBack: () => void;
  previewOpen: boolean;
  onTogglePreview: () => void;
}) {
  const localize = useLocalize();
  const [focusedTab, setFocusedTab] = useState<BuilderTab>(activeTab);
  const tabRefs = useRef<Partial<Record<BuilderTab, HTMLButtonElement | null>>>({});
  const tabs: {
    id: BuilderTab;
    label: string;
    badge?: string;
    disabled?: boolean;
    disabledReason?: string;
  }[] = [
    {
      id: 'describe',
      label: localize('com_agents_builder_tab_describe'),
      badge: localize('com_ui_preview'),
      disabled: isEditing,
      disabledReason: localize('com_agents_builder_tab_describe_disabled_reason'),
    },
    {
      id: 'configure',
      label: localize('com_agents_builder_tab_configure'),
    },
    {
      id: 'visual',
      label: localize('com_agents_builder_tab_visual'),
    },
  ];

  useEffect(() => {
    setFocusedTab(activeTab);
  }, [activeTab]);

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    currentTab: BuilderTab,
  ) => {
    const currentIndex = BUILDER_TABS.indexOf(currentTab);
    let nextIndex: number;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % BUILDER_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + BUILDER_TABS.length) % BUILDER_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = BUILDER_TABS.length - 1;
    } else {
      return;
    }

    event.preventDefault();
    const nextTab = BUILDER_TABS[nextIndex];
    setFocusedTab(nextTab);
    tabRefs.current[nextTab]?.focus();
    if (tabs[nextIndex].disabled !== true) {
      onTabChange(nextTab);
    }
  };

  return (
    <div className="bg-surface-secondary/95 border-b border-border-light px-6 py-2 backdrop-blur">
      <div className="flex flex-wrap items-center gap-4">
        <AgentPageBackButton onClick={onBack} />
        <div className="min-w-0 flex-1">
          <h1
            id="agent-builder-page-title"
            className="truncate text-lg font-semibold tracking-tight text-text-primary"
          >
            {isEditing
              ? localize('com_agents_builder_page_edit_title')
              : localize('com_agents_builder_page_create_title')}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1 rounded-full border border-border-light bg-surface-primary p-1"
            role="tablist"
            data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.tabs}
            aria-labelledby="agent-builder-page-title"
            aria-orientation="horizontal"
          >
            {tabs.map((tab) => (
              <BuilderTabButton
                key={tab.id}
                tab={tab.id}
                label={tab.label}
                badge={tab.badge}
                active={activeTab === tab.id}
                focused={focusedTab === tab.id}
                disabled={tab.disabled}
                disabledReason={tab.disabledReason}
                buttonRef={(element) => {
                  tabRefs.current[tab.id] = element;
                }}
                onFocus={() => setFocusedTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, tab.id)}
                onClick={() => onTabChange(tab.id)}
              />
            ))}
          </div>
          <Button
            variant="outline"
            size="icon"
            data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.preview}
            className={cn('hidden rounded-full lg:flex', previewOpen && 'bg-surface-active')}
            onClick={onTogglePreview}
            aria-label={localize('com_agents_builder_preview_title')}
          >
            <PanelRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function BuilderTabButton({
  active,
  badge,
  buttonRef,
  disabled = false,
  disabledReason,
  focused,
  label,
  onClick,
  onFocus,
  onKeyDown,
  tab,
}: {
  active: boolean;
  badge?: string;
  buttonRef: (element: HTMLButtonElement | null) => void;
  disabled?: boolean;
  disabledReason?: string;
  focused: boolean;
  label: string;
  onClick: () => void;
  onFocus: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  tab: BuilderTab;
}) {
  const disabledReasonId =
    disabled && disabledReason ? `${getBuilderTabId(tab)}-disabled-reason` : undefined;

  return (
    <button
      ref={buttonRef}
      type="button"
      id={getBuilderTabId(tab)}
      role="tab"
      tabIndex={focused ? 0 : -1}
      aria-selected={active}
      aria-controls={getBuilderPanelId(tab)}
      aria-label={label}
      title={disabled ? disabledReason : undefined}
      aria-disabled={disabled || undefined}
      aria-describedby={disabledReasonId}
      onClick={() => {
        if (!disabled) {
          onClick();
        }
      }}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-surface-submit focus-visible:ring-offset-2',
        badge != null && badge.length > 0 && 'relative',
        active
          ? 'bg-surface-submit text-white'
          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
        disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-text-secondary',
      )}
    >
      {label}
      {badge != null && badge.length > 0 && (
        <PreviewBadge
          label={badge}
          className="absolute bottom-[-2px] left-1/2 z-10 -translate-x-1/2 translate-y-1/2"
        />
      )}
      {disabledReasonId != null && (
        <span id={disabledReasonId} className="sr-only">
          {disabledReason}
        </span>
      )}
    </button>
  );
}

function Section({
  title,
  description,
  children,
  collapsible = false,
  defaultExpanded = true,
  headingTourAnchor,
  variant = 'default',
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  headingTourAnchor?: string;
  variant?: 'default' | 'panel';
}) {
  const localize = useLocalize();
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  return (
    <section
      className={cn(
        variant === 'panel'
          ? 'bg-surface-tertiary/40 mt-6 rounded-xl border border-border-light px-5 py-5'
          : 'border-b border-border-light py-6 last:border-b-0',
      )}
    >
      {collapsible ? (
        <button
          type="button"
          className="flex w-full items-start justify-between gap-4 text-left"
          onClick={() => setIsExpanded((current) => !current)}
          aria-expanded={isExpanded}
          aria-label={`${isExpanded ? localize('com_ui_collapse') : localize('com_ui_expand')} ${title}`}
        >
          <div className="mb-3">
            <h2
              className="text-base font-semibold text-text-primary"
              data-tour-anchor={headingTourAnchor}
            >
              {title}
            </h2>
            {description != null && description.length > 0 && (
              <p className="mt-1 max-w-2xl text-sm text-text-secondary">{description}</p>
            )}
          </div>
          <span className="mt-0.5 rounded-full border border-border-light p-1 text-text-secondary">
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </span>
        </button>
      ) : (
        <div className="mb-3">
          <h2
            className="text-base font-semibold text-text-primary"
            data-tour-anchor={headingTourAnchor}
          >
            {title}
          </h2>
          {description != null && description.length > 0 && (
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">{description}</p>
          )}
        </div>
      )}
      {(!collapsible || isExpanded) && children}
    </section>
  );
}

function IdentitySection({ translationConfigured }: { translationConfigured: boolean }) {
  const {
    getValues,
    register,
    setValue,
    watch,
    formState: { errors },
  } = useFormContext<AgentForm>();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const agentData = watch('agent');
  const avatarProp = typeof agentData === 'string' ? null : (agentData?.avatar ?? null);
  const nameEnValue = watch('name_en') ?? '';
  const nameFrValue = watch('name_fr') ?? '';
  const descriptionEnValue = watch('description_en') ?? '';
  const descriptionFrValue = watch('description_fr') ?? '';
  const dataClassification = watch('dataClassification') ?? 'unclassified';
  const translateMutation = useTranslateAgentMetadataMutation();
  const canTranslateNameToFrench = nameEnValue.trim().length > 0 && nameFrValue.trim().length === 0;
  const canTranslateDescriptionToFrench =
    descriptionEnValue.trim().length > 0 && descriptionFrValue.trim().length === 0;
  const canTranslateToFrench =
    translationConfigured && (canTranslateNameToFrench || canTranslateDescriptionToFrench);
  const canTranslateNameToEnglish =
    nameFrValue.trim().length > 0 && nameEnValue.trim().length === 0;
  const canTranslateDescriptionToEnglish =
    descriptionFrValue.trim().length > 0 && descriptionEnValue.trim().length === 0;
  const canTranslateToEnglish =
    translationConfigured && (canTranslateNameToEnglish || canTranslateDescriptionToEnglish);

  const handleTranslate = async (direction: 'en_to_fr' | 'fr_to_en') => {
    if (!translationConfigured) {
      showToast({
        message: localize('com_agents_builder_translate_missing_config'),
        status: 'error',
      });
      return;
    }

    try {
      const response = await translateMutation.mutateAsync({
        direction,
        dataClassification,
        name_en: nameEnValue,
        description_en: descriptionEnValue,
        name_fr: nameFrValue,
        description_fr: descriptionFrValue,
      });
      const translatedLabels: string[] = [];

      if (response.name_fr && getValues('name_fr')?.trim().length === 0) {
        setValue('name_fr', response.name_fr, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
        translatedLabels.push(localize('com_agents_builder_identity_name_fr'));
      }

      if (response.description_fr && getValues('description_fr')?.trim().length === 0) {
        setValue('description_fr', response.description_fr, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
        translatedLabels.push(localize('com_agents_builder_identity_description_fr'));
      }

      if (response.name_en && getValues('name_en')?.trim().length === 0) {
        setValue('name_en', response.name_en, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
        translatedLabels.push(localize('com_agents_builder_identity_name_en'));
      }

      if (response.description_en && getValues('description_en')?.trim().length === 0) {
        setValue('description_en', response.description_en, {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        });
        translatedLabels.push(localize('com_agents_builder_identity_description_en'));
      }

      if (translatedLabels.length === 0) {
        showToast({
          message: localize('com_ui_error'),
          status: 'error',
        });
        return;
      }

      showToast({
        message: `${localize(
          direction === 'fr_to_en'
            ? 'com_agents_builder_translate_to_english_success'
            : 'com_agents_builder_translate_to_french_success',
        )}: ${translatedLabels.join(', ')}`,
      });
    } catch (error) {
      const responseError =
        typeof error === 'object' &&
        error != null &&
        'response' in error &&
        typeof error.response === 'object' &&
        error.response != null &&
        'data' in error.response &&
        typeof error.response.data === 'object' &&
        error.response.data != null &&
        'error' in error.response.data &&
        typeof error.response.data.error === 'string'
          ? error.response.data.error
          : null;

      showToast({
        message:
          responseError ??
          (error instanceof Error
            ? error.message
            : localize('com_agents_builder_translate_missing_config')),
        status: 'error',
      });
    }
  };

  return (
    <Section
      title={localize('com_agents_builder_basics_title')}
      description={localize('com_agents_builder_basics_desc')}
      headingTourAnchor={AGENT_BUILDER_TOUR_ANCHORS.configureIdentity}
    >
      <div className="space-y-5">
        <AgentAvatar avatar={avatarProp} />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="agent-name-en" className="text-sm font-medium text-text-primary">
              {localize('com_agents_builder_identity_name_en')}
              <span className="ml-1 text-red-500">*</span>
            </label>
            <Input
              id="agent-name-en"
              maxLength={256}
              aria-required="true"
              aria-invalid={errors.name_en != null ? 'true' : 'false'}
              aria-describedby="agent-name-en-error"
              {...register('name_en', {
                validate: (value) =>
                  (typeof value === 'string' && value.trim() !== '') ||
                  localize('com_agents_builder_validation_name_required'),
                maxLength: {
                  value: 256,
                  message: localize('com_agents_builder_validation_name_max'),
                },
              })}
              placeholder={localize('com_agents_builder_identity_name_placeholder_en')}
            />
            <div className="flex items-center justify-between">
              <p
                id="agent-name-en-error"
                className="text-xs text-red-500"
                role={errors.name_en != null || errors.name != null ? 'alert' : undefined}
              >
                {(errors.name_en?.message as string) || (errors.name?.message as string) || ''}
              </p>
              <p className="text-xs text-text-tertiary">{nameEnValue.length}/256</p>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="agent-name-fr" className="text-sm font-medium text-text-primary">
              {localize('com_agents_builder_identity_name_fr')}
            </label>
            <Input
              id="agent-name-fr"
              maxLength={256}
              {...register('name_fr')}
              placeholder={localize('com_agents_builder_identity_name_placeholder_fr')}
            />
            <p className="text-right text-xs text-text-tertiary">{nameFrValue.length}/256</p>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="agent-description-en" className="text-sm font-medium text-text-primary">
              {localize('com_agents_builder_identity_description_en')}
            </label>
            <Textarea
              id="agent-description-en"
              rows={3}
              maxLength={512}
              {...register('description_en')}
              placeholder={localize('com_agents_builder_identity_desc_placeholder_en')}
            />
            <p className="text-right text-xs text-text-tertiary">{descriptionEnValue.length}/512</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="agent-description-fr" className="text-sm font-medium text-text-primary">
              {localize('com_agents_builder_identity_description_fr')}
            </label>
            <Textarea
              id="agent-description-fr"
              rows={3}
              maxLength={512}
              {...register('description_fr')}
              placeholder={localize('com_agents_builder_identity_desc_placeholder_fr')}
            />
            <p className="text-right text-xs text-text-tertiary">{descriptionFrValue.length}/512</p>
          </div>
        </div>
        <div className="bg-surface-secondary/30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-light px-4 py-3">
          <p className="text-sm text-text-secondary">
            {translationConfigured
              ? localize('com_agents_builder_translate_help')
              : localize('com_agents_builder_translate_unavailable')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleTranslate('en_to_fr')}
              disabled={!canTranslateToFrench || translateMutation.isLoading}
            >
              {translateMutation.isLoading
                ? localize('com_agents_builder_translate_loading')
                : localize('com_agents_builder_translate_to_french')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleTranslate('fr_to_en')}
              disabled={!canTranslateToEnglish || translateMutation.isLoading}
            >
              {translateMutation.isLoading
                ? localize('com_agents_builder_translate_loading')
                : localize('com_agents_builder_translate_to_english')}
            </Button>
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-text-primary">
              {localize('com_agents_builder_identity_category')}
            </label>
            <AgentCategorySelector className="w-full" portal={false} />
          </div>
          <div className="space-y-1.5">
            <BuilderClassificationSelect id="dataClassification" />
          </div>
        </div>
      </div>
    </Section>
  );
}

function BuilderClassificationSelect({
  id,
  onChange,
}: {
  id: string;
  onChange?: (classification: AgentDataClassification) => void;
}) {
  const { register, watch } = useFormContext<AgentForm>();
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const dataClassification = watch('dataClassification') ?? 'unclassified';
  const showProtectedBOption = shouldShowProtectedBOption(startupConfig, dataClassification);

  return (
    <>
      <label className="text-sm font-medium text-text-primary" htmlFor={id}>
        {localize('com_ui_classification_label')}
      </label>
      <select
        id={id}
        {...register('dataClassification', {
          onChange: (event) => onChange?.(event.target.value as AgentDataClassification),
        })}
        className="w-full rounded-xl border border-border-medium bg-surface-primary px-3 py-2.5 text-sm text-text-primary outline-none transition focus:border-gc-navy"
      >
        <option value="unclassified">{localize('com_ui_classification_unclassified')}</option>
        {showProtectedBOption ? (
          <option value="protected_b">{localize('com_ui_classification_protected_b')}</option>
        ) : null}
      </select>
    </>
  );
}

function KnowledgeSection({ agentId, isEditing }: { agentId: string; isEditing: boolean }) {
  const { contextFiles, knowledgeFiles } = useBuilderAgentFiles(agentId);
  const { agentsConfig } = useAgentPanelContext();
  const localize = useLocalize();
  const { contextEnabled, fileSearchEnabled } = useAgentCapabilities(agentsConfig?.capabilities);

  if (!contextEnabled && !fileSearchEnabled) {
    return null;
  }

  return (
    <Section
      title={localize('com_agents_builder_knowledge_heading')}
      description={localize('com_agents_builder_knowledge_desc')}
    >
      {!isEditing ? (
        <p className="rounded-xl border border-border-light bg-surface-secondary px-4 py-3 text-sm text-text-secondary">
          {localize('com_agents_builder_knowledge_files_after_desc')}
        </p>
      ) : (
        <div className="space-y-5">
          {contextEnabled && <FileContext agent_id={agentId} files={contextFiles} />}
          {fileSearchEnabled && <FileSearch agent_id={agentId} files={knowledgeFiles} />}
        </div>
      )}
    </Section>
  );
}

function CapabilitiesSection({ agentId }: { agentId: string }) {
  const { codeFiles } = useBuilderAgentFiles(agentId);
  const { agentsConfig } = useAgentPanelContext();
  const localize = useLocalize();
  const { codeEnabled, webSearchEnabled, artifactsEnabled } = useAgentCapabilities(
    agentsConfig?.capabilities,
  );

  if (!codeEnabled && !webSearchEnabled && !artifactsEnabled) {
    return null;
  }

  return (
    <Section
      title={localize('com_agents_builder_capabilities_heading')}
      description={localize('com_agents_builder_capabilities_desc')}
    >
      <div className="space-y-5">
        {codeEnabled && <CodeForm agent_id={agentId} files={codeFiles} />}
        {webSearchEnabled && <SearchForm />}
        {artifactsEnabled && <Artifacts />}
      </div>
    </Section>
  );
}

function ToolsSection(agentId: { agentId: string }) {
  const { agentId: currentAgentId } = agentId;
  const {
    actions,
    setAction,
    setActivePanel,
    regularTools,
    mcpServersMap,
    availableMCPServers,
    agentsConfig,
  } = useAgentPanelContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { showToast } = useToastContext();
  const [showToolDialog, setShowToolDialog] = useState(false);
  const [showMcpDialog, setShowMcpDialog] = useState(false);
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });
  const dataClassification =
    useWatch<AgentForm, 'dataClassification'>({ name: 'dataClassification' }) ?? 'unclassified';
  const { toolIds, mcpServerNames } = useVisibleTools(tools, regularTools, mcpServersMap);
  const legacyToolIds = getLegacyAgentToolIds(tools, regularTools);
  const { toolsEnabled, actionsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const localize = useLocalize();
  const attachedActions = useMemo(
    () => (actions ?? []).filter((action) => action.agent_id === currentAgentId),
    [actions, currentAgentId],
  );

  const classificationActionsAllowed = areActionsAllowedForClassification({
    startupConfig,
    dataClassification,
  });
  const showToolsBlock = SHOW_TOOLS_SECTION && toolsEnabled;
  const showAdditionalToolsComingSoon = toolsEnabled;
  const showMcpBlock =
    SHOW_MCP_SECTION && availableMCPServers != null && availableMCPServers.length > 0;
  const showActionsBlock =
    actionsEnabled && (classificationActionsAllowed || attachedActions.length > 0);

  if (
    !showAdditionalToolsComingSoon &&
    legacyToolIds.length === 0 &&
    !showMcpBlock &&
    !showActionsBlock
  ) {
    return null;
  }

  const handleAddActions = () => {
    if (!currentAgentId || isEphemeralAgent(currentAgentId)) {
      showToast({
        message: localize('com_assistants_actions_disabled'),
        status: 'warning',
      });
      return;
    }
    setActivePanel(Panel.actions);
  };

  return (
    <Section
      title={localize('com_agents_builder_tools_title')}
      description={localize('com_agents_builder_tools_desc')}
    >
      <div className="space-y-5">
        {showAdditionalToolsComingSoon && <AdditionalToolsComingSoon />}
        <LegacyAgentTools toolIds={legacyToolIds} regularTools={regularTools} />
        {showToolsBlock && (
          <div className="space-y-3">
            <div className="space-y-2">
              {toolIds.length === 0 && (
                <p className="text-sm text-text-secondary">
                  {localize('com_agents_builder_tools_empty')}
                </p>
              )}
              {toolIds.map((toolId) => (
                <AgentTool
                  key={`${toolId}-${currentAgentId}`}
                  tool={toolId}
                  regularTools={regularTools as TPlugin[] | undefined}
                />
              ))}
            </div>
            <Button
              variant="outline"
              onClick={() => setShowToolDialog(true)}
              className="rounded-xl"
            >
              {localize('com_assistants_add_tools')}
            </Button>
          </div>
        )}
        {showMcpBlock && (
          <MCPTools
            agentId={currentAgentId}
            mcpServerNames={mcpServerNames}
            setShowMCPToolDialog={setShowMcpDialog}
          />
        )}
        {showActionsBlock && (
          <div className="space-y-3">
            <div className="space-y-2">
              {attachedActions.map((action) => (
                <Action
                  key={action.action_id}
                  action={action}
                  onClick={() => {
                    setAction(action);
                    setActivePanel(Panel.actions);
                  }}
                />
              ))}
            </div>
            {classificationActionsAllowed && (
              <Button variant="outline" onClick={handleAddActions} className="rounded-xl">
                {localize('com_assistants_add_actions')}
              </Button>
            )}
          </div>
        )}
      </div>
      {showToolsBlock && (
        <ToolSelectDialog
          isOpen={showToolDialog}
          endpoint={EModelEndpoint.agents}
          setIsOpen={setShowToolDialog}
        />
      )}
      {showMcpBlock && (
        <MCPToolSelectDialog
          agentId={currentAgentId}
          isOpen={showMcpDialog}
          mcpServerNames={mcpServerNames}
          setIsOpen={setShowMcpDialog}
          endpoint={EModelEndpoint.agents}
        />
      )}
    </Section>
  );
}

function SkillsSection() {
  const { control, getValues, setValue } = useFormContext<AgentForm>();
  const { agentsConfig } = useAgentPanelContext();
  const [showSkillDialog, setShowSkillDialog] = useState(false);
  const skills = useWatch<AgentForm, 'skills'>({ name: 'skills' });
  const skillsActive = useWatch<AgentForm, 'skills_enabled'>({ name: 'skills_enabled' });
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const localize = useLocalize();
  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const showSkills = hasSkillsAccess && skillsEnabled;
  const { data: skillsData } = useListSkillsQuery({ limit: 100 }, { enabled: showSkills });
  const selectedSkillIds = useMemo(() => (Array.isArray(skills) ? skills : []), [skills]);
  const skillsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of skillsData?.skills ?? []) {
      map.set(skill._id, skill.name);
    }
    return map;
  }, [skillsData?.skills]);

  let skillsHintKey:
    | 'com_ui_skills_disabled_hint'
    | 'com_ui_skills_enabled_allowlist_hint'
    | 'com_ui_skills_enabled_all_hint' = 'com_ui_skills_disabled_hint';
  if (skillsActive === true) {
    skillsHintKey =
      selectedSkillIds.length > 0
        ? 'com_ui_skills_enabled_allowlist_hint'
        : 'com_ui_skills_enabled_all_hint';
  }

  if (!showSkills) {
    return null;
  }

  return (
    <Section
      title={localize('com_ui_skills')}
      description={localize('com_agents_builder_skills_desc')}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4 rounded-xl border border-border-light bg-surface-secondary px-4 py-3">
          <div className="min-w-0">
            <label
              htmlFor="builder-skills-enabled"
              className="text-sm font-semibold text-text-primary"
            >
              {localize('com_ui_skills')}
            </label>
            <p className="mt-0.5 text-xs text-text-secondary">{localize(skillsHintKey)}</p>
          </div>
          <Controller
            name="skills_enabled"
            control={control}
            render={({ field }) => (
              <Switch
                id="builder-skills-enabled"
                checked={field.value === true}
                onCheckedChange={(value: boolean) => field.onChange(Boolean(value))}
                aria-label={localize('com_ui_skills_enable_toggle')}
              />
            )}
          />
        </div>

        <div
          className={cn('space-y-3', skillsActive !== true && 'pointer-events-none opacity-50')}
          aria-disabled={skillsActive !== true}
        >
          {selectedSkillIds.length > 0 ? (
            <div className="space-y-2">
              {selectedSkillIds.map((skillId) => {
                const skillName = skillsMap.get(skillId) ?? skillId;
                return (
                  <div
                    key={skillId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate text-text-primary">{skillName}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const current = getValues('skills') ?? [];
                        setValue(
                          'skills',
                          current.filter((id) => id !== skillId),
                          { shouldDirty: true },
                        );
                      }}
                      className="shrink-0 rounded-lg p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
                      aria-label={localize('com_ui_remove_skill_var', { 0: skillName })}
                      disabled={skillsActive !== true}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border-light px-3 py-2 text-sm text-text-secondary">
              {localize(
                skillsActive === true
                  ? 'com_agents_builder_skills_all_available'
                  : 'com_agents_builder_skills_empty_disabled',
              )}
            </p>
          )}

          <Button
            variant="outline"
            onClick={() => setShowSkillDialog(true)}
            className="rounded-xl"
            aria-haspopup="dialog"
            disabled={skillsActive !== true}
          >
            {localize('com_ui_add_skills')}
          </Button>
        </div>
      </div>
      <SkillSelectDialog isOpen={showSkillDialog} setIsOpen={setShowSkillDialog} />
    </Section>
  );
}

function SubagentsSection() {
  const { control } = useFormContext<AgentForm>();
  const agentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const subagents = useWatch<AgentForm, 'subagents'>({ name: 'subagents' });
  const { agentsConfig } = useAgentPanelContext();
  const { subagentsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const localize = useLocalize();
  const explicitSubagentCount = subagents?.agent_ids?.length ?? 0;
  const subagentsSummary =
    subagents?.enabled === true
      ? [
          subagents.allowSelf !== false ? localize('com_ui_agent_subagents_allow_self') : null,
          explicitSubagentCount > 0
            ? localize('com_ui_x_selected', { 0: explicitSubagentCount })
            : null,
        ]
          .filter((value): value is string => value != null)
          .join(' / ') || localize('com_agents_builder_subagents_no_delegates')
      : localize('com_ui_disabled');

  if (!subagentsEnabled) {
    return null;
  }

  return (
    <Section
      title={localize('com_ui_agent_subagents')}
      description={localize('com_agents_builder_subagents_desc')}
    >
      <div className="rounded-xl border border-border-light bg-surface-secondary p-4">
        <div className="mb-4 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm">
          <p className="font-medium text-text-primary">
            {localize('com_agents_builder_subagents_current')}
          </p>
          <p className="mt-1 text-text-secondary">{subagentsSummary}</p>
        </div>
        <Controller
          name="subagents"
          control={control}
          render={({ field }) => <AgentSubagents field={field} currentAgentId={agentId} />}
        />
      </div>
    </Section>
  );
}

function BuilderCapabilitySummary() {
  const localize = useLocalize();
  const currentValues = useWatch<AgentForm>();
  const skillCount = currentValues.skills?.length ?? 0;
  const subagentCount = currentValues.subagents?.agent_ids?.length ?? 0;
  const toolCount = currentValues.tools?.length ?? 0;
  const capabilityCount = [
    currentValues.execute_code,
    currentValues.web_search,
    currentValues.file_search,
    currentValues.artifacts,
  ].filter(Boolean).length;
  let skillsValue = localize('com_ui_disabled');
  if (currentValues.skills_enabled === true) {
    skillsValue =
      skillCount > 0
        ? localize('com_agents_builder_summary_skills_limited', { 0: skillCount })
        : localize('com_agents_builder_summary_skills_all');
  }
  const subagentsValue =
    currentValues.subagents?.enabled === true
      ? [
          currentValues.subagents.allowSelf !== false
            ? localize('com_agents_builder_summary_subagents_self')
            : null,
          subagentCount > 0
            ? localize('com_agents_builder_summary_subagents_selected', { 0: subagentCount })
            : null,
        ]
          .filter((value): value is string => value != null)
          .join(' / ') || localize('com_agents_builder_subagents_no_delegates')
      : localize('com_ui_disabled');

  const summaryItems = [
    {
      label: localize('com_ui_skills'),
      value: skillsValue,
    },
    {
      label: localize('com_ui_agent_subagents'),
      value: subagentsValue,
    },
    {
      label: localize('com_agents_builder_tools_title'),
      value:
        toolCount > 0
          ? localize('com_ui_x_selected', { 0: toolCount })
          : localize('com_agents_builder_summary_no_tools'),
    },
    {
      label: localize('com_agents_builder_preview_capabilities'),
      value:
        capabilityCount > 0
          ? localize('com_ui_x_selected', { 0: capabilityCount })
          : localize('com_agents_builder_review_none_enabled'),
    },
  ];

  return (
    <section
      className="mb-6 rounded-2xl border border-border-light bg-surface-secondary p-4"
      data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.capabilitySummary}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-primary text-text-secondary">
          <ClipboardList className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">
            {localize('com_agents_builder_summary_title')}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {localize('com_agents_builder_summary_desc')}
          </p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {summaryItems.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border-light bg-surface-primary p-3"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-tertiary">
              {item.label}
            </p>
            <p className="mt-1 text-sm text-text-primary">{item.value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function collectFormErrorMessages(
  node: Record<string, unknown> | undefined,
  out: string[] = [],
): string[] {
  if (node == null) {
    return out;
  }
  for (const value of Object.values(node)) {
    if (value == null) {
      continue;
    }
    if (typeof value === 'object' && 'message' in (value as Record<string, unknown>)) {
      const message = (value as { message?: unknown }).message;
      if (typeof message === 'string' && message.length > 0) {
        out.push(message);
      }
    } else if (typeof value === 'object') {
      collectFormErrorMessages(value as Record<string, unknown>, out);
    }
  }
  return out;
}

function ValidationSummary() {
  const localize = useLocalize();
  const {
    formState: { errors, isSubmitted },
  } = useFormContext<AgentForm>();

  const messages = useMemo(
    () => collectFormErrorMessages(errors as Record<string, unknown>),
    [errors],
  );

  if (!isSubmitted || messages.length === 0) {
    return null;
  }

  return (
    <div
      className="mb-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
      role="alert"
      aria-live="polite"
    >
      <p className="font-semibold">{localize('com_agents_builder_validation_summary_title')}</p>
      <ul className="ml-5 mt-2 list-disc space-y-1">
        {messages.map((message, idx) => (
          <li key={`${idx}-${message}`}>{message}</li>
        ))}
      </ul>
    </div>
  );
}

function ConfigurePane({
  isEditing,
  canManageAgentOwnership,
  onGoToVisual,
  translationConfigured,
  isDescribedDraftReady,
}: {
  isEditing: boolean;
  canManageAgentOwnership: boolean;
  onGoToVisual?: () => void;
  translationConfigured: boolean;
  isDescribedDraftReady: boolean;
}) {
  const agentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const localize = useLocalize();

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pb-4 pt-6">
      {isDescribedDraftReady && <DescribedDraftNotice />}
      <ValidationSummary />
      <BuilderCapabilitySummary />
      <IdentitySection translationConfigured={translationConfigured} />
      <Section
        title={localize('com_agents_builder_instructions_heading')}
        description={localize('com_agents_builder_instructions_desc')}
      >
        <Instructions />
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <Controller
            name="conversation_starters"
            defaultValue={[]}
            render={({ field }) => (
              <AssistantConversationStarters
                field={{
                  value: field.value ?? [],
                  onChange: field.onChange,
                }}
                inputId="conversation_starters_en"
                label={localize('com_agents_builder_suggested_prompts_en')}
                placeholder={localize('com_agents_builder_suggested_prompts_en_placeholder')}
                inputClass="w-full rounded-xl border border-border-medium bg-surface-primary px-3 py-2.5 text-sm text-text-primary outline-none transition placeholder:text-text-tertiary focus:border-gc-navy"
                labelClass="text-sm font-medium text-text-primary"
              />
            )}
          />
          <Controller
            name="conversation_starters_fr"
            defaultValue={[]}
            render={({ field }) => (
              <AssistantConversationStarters
                field={{
                  value: field.value ?? [],
                  onChange: field.onChange,
                }}
                inputId="conversation_starters_fr"
                label={localize('com_agents_builder_suggested_prompts_fr')}
                placeholder={localize('com_agents_builder_suggested_prompts_fr_placeholder')}
                inputClass="w-full rounded-xl border border-border-medium bg-surface-primary px-3 py-2.5 text-sm text-text-primary outline-none transition placeholder:text-text-tertiary focus:border-gc-navy"
                labelClass="text-sm font-medium text-text-primary"
              />
            )}
          />
        </div>
      </Section>
      <Section
        title={localize('com_agents_builder_model_heading')}
        description={localize('com_agents_builder_model_desc')}
      >
        <StepModel showHeader={false} />
      </Section>
      <KnowledgeSection agentId={agentId} isEditing={isEditing} />
      <CapabilitiesSection agentId={agentId} />
      <ToolsSection agentId={agentId} />
      <SkillsSection />
      <SubagentsSection />
      <Section
        title={localize('com_agents_builder_advanced_heading')}
        description={localize('com_agents_builder_advanced_desc')}
        collapsible
        defaultExpanded={false}
        variant="panel"
      >
        <StepAdvanced showHeader={false} showSubagents={false} onGoToVisual={onGoToVisual} />
      </Section>
      {isEditing && agentId && canManageAgentOwnership && <AgentDangerZone agentId={agentId} />}
    </div>
  );
}

function BuilderConfigureContent({
  onActionDirtyChange,
  ...props
}: Parameters<typeof ConfigurePane>[0] & {
  onActionDirtyChange: (isDirty: boolean) => void;
}) {
  const { activePanel } = useAgentPanelContext();

  if (activePanel === Panel.actions) {
    return (
      <div className="h-full overflow-hidden bg-presentation px-4 py-6 sm:px-6">
        <div className="mx-auto h-full max-w-4xl rounded-xl border border-border-light bg-surface-primary p-4 shadow-sm">
          <ActionsPanel onDirtyChange={onActionDirtyChange} />
        </div>
      </div>
    );
  }

  return <ConfigurePane {...props} />;
}

function DescribedDraftNotice() {
  const localize = useLocalize();
  const noticeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    noticeRef.current?.focus();
  }, []);

  return (
    <section
      ref={noticeRef}
      tabIndex={-1}
      className="mb-5 rounded-xl border border-gc-navy/15 bg-gc-navy/[0.03] px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:border-gc-navy-light/20 dark:bg-gc-navy-light/[0.05] dark:focus-visible:ring-gc-navy-light"
      role="status"
      aria-live="polite"
    >
      <p className="text-sm font-semibold text-text-primary">
        {localize('com_agents_builder_described_draft_notice_title')}
      </p>
      <p className="mt-0.5 text-xs text-text-secondary">
        {localize('com_agents_builder_described_draft_notice_description')}
      </p>
    </section>
  );
}

type OwnershipTransferCandidate = TPrincipalSearchResult & {
  id: string;
  key: string;
  value: string;
};

function TransferMembershipIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="80 -880 800 800"
      className={className}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M645-555q35-35 35-85t-35-85q-35-35-85-35t-85 35q-35 35-35 85t35 85q35 35 85 35t85-35ZM320-330q45-53 108-81.5T560-440q69 0 132 28.5T800-330v-470H320v470Zm0 90q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm371.5-531.5Q520-623 520-640t11.5-28.5Q543-680 560-680t28.5 11.5Q600-657 600-640t-11.5 28.5Q577-600 560-600t-28.5-11.5ZM428-320h264q-29-20-63-30t-69-10q-35 0-69 10t-63 30Zm132-245Z" />
    </svg>
  );
}

const getAgentConfirmationNamesFromAgent = (agent?: Agent) =>
  Array.from(
    new Set(
      [agent?.name_en, agent?.name_fr, agent?.name]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean),
    ),
  );

function AgentOwnershipTransfer({ agentId }: { agentId: string }) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [confirmationName, setConfirmationName] = useState('');
  const [selectedOwner, setSelectedOwner] = useState<OwnershipTransferCandidate | null>(null);
  const agentQuery = useGetAgentByIdQuery(agentId);
  const searchQuery = useSearchPrincipalsQuery(
    {
      q: query,
      limit: 10,
      types: [PrincipalType.USER],
    },
    {
      enabled: query.trim().length >= 2,
    },
  );
  const transferMutation = useTransferAgentOwnershipMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_agents_transfer_ownership_success'),
        status: 'success',
      });
      setOpen(false);
      setQuery('');
      setSelectedOwner(null);
      setConfirmationName('');
    },
    onError: (error) => {
      showToast({
        message: error instanceof Error ? error.message : localize('com_ui_error'),
        status: 'error',
      });
    },
  });

  const agent = agentQuery.data;
  const currentUserId = getAuthUserId(user);
  const isCurrentOwner = Boolean(agent?.author) && agent?.author === currentUserId;
  const hasCurrentOwnerLabel = isCurrentOwner || Boolean(agent?.authorName);
  const currentOwnerLabel = isCurrentOwner
    ? localize('com_agents_current_owner_you')
    : agent?.authorName || '';
  const confirmationNames = getAgentConfirmationNamesFromAgent(agent);
  const expectedName = confirmationNames[0] ?? '';
  const candidates = useMemo(
    () =>
      (searchQuery.data?.results ?? [])
        .filter((candidate): candidate is TPrincipalSearchResult & { id: string } =>
          Boolean(candidate.id && candidate.type === PrincipalType.USER),
        )
        .filter((candidate) => candidate.id !== agent?.author)
        .map((candidate) => ({
          ...candidate,
          key: candidate.id,
          value: candidate.email || candidate.name || candidate.id,
        })),
    [agent?.author, searchQuery.data?.results],
  );
  const canTransfer =
    Boolean(selectedOwner?.id) &&
    selectedOwner?.id !== agent?.author &&
    confirmationNames.includes(confirmationName.trim()) &&
    !transferMutation.isLoading;

  if (!isCurrentOwner) {
    return null;
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
      setSelectedOwner(null);
      setConfirmationName('');
    }
  };

  const handleTransfer = () => {
    if (!selectedOwner?.id || !canTransfer) {
      return;
    }

    transferMutation.mutate({
      agent_id: agentId,
      ownerId: selectedOwner.id,
      confirmationName: confirmationName.trim(),
    });
  };

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h4 className="text-sm font-semibold">{localize('com_agents_transfer_ownership')}</h4>
        <p className="mt-1 text-sm text-red-800 dark:text-red-200">
          {localize('com_agents_transfer_ownership_description')}
        </p>
        <p className="mt-1 text-sm text-red-800 dark:text-red-200">
          {localize('com_agents_transfer_ownership_explanation')}
        </p>
        {hasCurrentOwnerLabel && (
          <p className="mt-2 text-xs text-red-700 dark:text-red-300">
            {localize('com_agents_current_owner_label', { 0: currentOwnerLabel })}
          </p>
        )}
      </div>
      <OGDialog open={open} onOpenChange={handleOpenChange}>
        <OGDialogTrigger asChild>
          <Button variant="destructive" className="w-full shrink-0 gap-2 sm:w-48">
            <TransferMembershipIcon className="size-4 shrink-0" />
            {localize('com_agents_transfer_ownership_action')}
          </Button>
        </OGDialogTrigger>
        <OGDialogTemplate
          title={localize('com_agents_transfer_ownership_modal_title')}
          className="max-w-[560px]"
          main={
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {localize('com_agents_transfer_ownership_modal_description')}
              </p>
              <div className="space-y-2">
                <Label className="text-sm font-medium">
                  {localize('com_agents_transfer_ownership_search_label')}
                </Label>
                <SearchPicker<OwnershipTransferCandidate>
                  options={candidates}
                  renderOptions={(option) => <PeoplePickerSearchItem principal={option} />}
                  placeholder={localize('com_agents_transfer_ownership_search_placeholder')}
                  query={query}
                  onQueryChange={(nextQuery) => {
                    setQuery(nextQuery);
                    if (selectedOwner) {
                      setSelectedOwner(null);
                    }
                  }}
                  onPick={(candidate) => {
                    setSelectedOwner(candidate);
                    setQuery(candidate.email || candidate.name || candidate.id);
                  }}
                  isLoading={query.trim().length >= 2 && searchQuery.isLoading}
                  label=""
                />
              </div>
              {selectedOwner && (
                <div className="rounded-md border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary">
                  <span className="font-medium">{selectedOwner.name}</span>
                  {selectedOwner.email ? (
                    <span className="ml-2 text-text-secondary">{selectedOwner.email}</span>
                  ) : null}
                </div>
              )}
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100">
                {localize('com_agents_transfer_ownership_confirmation_warning')}
              </div>
              <div className="space-y-2">
                <Label htmlFor="agent-transfer-confirmation" className="text-sm font-medium">
                  {localize('com_agents_transfer_ownership_confirmation_label', {
                    0: expectedName,
                  })}
                </Label>
                <Input
                  id="agent-transfer-confirmation"
                  value={confirmationName}
                  onChange={(event) => setConfirmationName(event.target.value)}
                  autoComplete="off"
                />
              </div>
            </div>
          }
          selection={
            <Button
              variant="destructive"
              className="gap-2"
              onClick={handleTransfer}
              disabled={!canTransfer}
              aria-busy={transferMutation.isLoading || undefined}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {localize('com_ui_save')}
            </Button>
          }
        />
      </OGDialog>
    </div>
  );
}

function AgentDangerZone({ agentId }: { agentId: string }) {
  const navigate = useNavigate();
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [open, setOpen] = useState(false);
  const [confirmationName, setConfirmationName] = useState('');
  const previewQuery = useGetAgentDeletePreviewQuery(agentId, { enabled: open });
  const deleteMutation = useDeleteAgentMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_ui_agent_deleted'),
        status: 'success',
      });
      setOpen(false);
      navigate('/agents');
    },
    onError: (error) => {
      showToast({
        message: error instanceof Error ? error.message : localize('com_ui_agent_delete_error'),
        status: 'error',
      });
    },
  });

  const preview = previewQuery.data;
  const confirmationNames = preview?.confirmationNames ?? [];
  const expectedName = confirmationNames[0] ?? '';
  const isMarketplacePublished = preview?.isMarketplacePublished === true;
  const sharedPrincipals = preview?.sharedPrincipals ?? [];
  const canDelete =
    !isMarketplacePublished &&
    confirmationNames.includes(confirmationName.trim()) &&
    !deleteMutation.isLoading;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setConfirmationName('');
    }
  };

  const handleDelete = () => {
    if (!canDelete) {
      return;
    }
    deleteMutation.mutate({ agent_id: agentId, confirmationName: confirmationName.trim() });
  };

  return (
    <div className="mt-8 rounded-xl border border-red-300 bg-red-50/70 p-5 text-red-950 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-100">
      <div className="space-y-5">
        <div className="border-b border-red-200 pb-4 dark:border-red-900/50">
          <h3 className="text-sm font-semibold">{localize('com_agents_danger_zone_title')}</h3>
        </div>
        <AgentOwnershipTransfer agentId={agentId} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold">{localize('com_agents_delete_this_agent')}</h4>
            <p className="mt-1 text-sm text-red-800 dark:text-red-200">
              {localize('com_agents_delete_agent_description')}
            </p>
          </div>
          <OGDialog open={open} onOpenChange={handleOpenChange}>
            <OGDialogTrigger asChild>
              <Button variant="destructive" className="w-full shrink-0 gap-2 sm:w-48">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {localize('com_agents_delete_this_agent')}
              </Button>
            </OGDialogTrigger>
            <OGDialogTemplate
              title={localize('com_agents_delete_agent_modal_title')}
              className="max-w-[520px]"
              main={
                <div className="space-y-4">
                  {previewQuery.isLoading && (
                    <p
                      className="text-sm text-text-secondary"
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      {localize('com_ui_loading')}
                    </p>
                  )}
                  {isMarketplacePublished && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-100">
                      {localize('com_agents_delete_marketplace_blocked')}
                    </div>
                  )}
                  {!isMarketplacePublished && sharedPrincipals.length > 0 && (
                    <div className="rounded-lg border border-red-200 bg-white/70 p-3 text-sm dark:border-red-900/50 dark:bg-red-950/30">
                      <p className="font-medium">{localize('com_agents_delete_shared_warning')}</p>
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        {sharedPrincipals.map((principal) => (
                          <li key={`${principal.type}-${principal.id ?? principal.name}`}>
                            {principal.name || principal.email || principal.id}
                            {principal.email ? ` (${principal.email})` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {!isMarketplacePublished && (
                    <div className="space-y-2">
                      <Label htmlFor="agent-delete-confirmation" className="text-sm font-medium">
                        {localize('com_agents_delete_confirmation_label', { 0: expectedName })}
                      </Label>
                      <Input
                        id="agent-delete-confirmation"
                        value={confirmationName}
                        onChange={(event) => setConfirmationName(event.target.value)}
                        autoComplete="off"
                      />
                    </div>
                  )}
                </div>
              }
              selection={
                <Button
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={!canDelete}
                  aria-busy={deleteMutation.isLoading || undefined}
                >
                  {localize('com_ui_delete')}
                </Button>
              }
            />
          </OGDialog>
        </div>
      </div>
    </div>
  );
}

function DescribePane({
  messages,
  sendMessage,
  stopGeneration,
  isStreaming,
  error,
  clearChat,
  stagedConfig,
  applyStagedConfig,
  discardStagedConfig,
  resetStagedConfig,
  repairCatalogReference,
  onMoveToConfigure,
  isCreatingAgentCluster,
  onCreateAgentCluster,
  isManifestLoading,
  hasManifestError,
  builderModelPickerVisible,
  builderProviderModels,
  builderProvider,
  builderModel,
  onBuilderModelChange,
  onTextPresenceChange,
}: {
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<boolean>;
  stopGeneration: () => Promise<void>;
  isStreaming: boolean;
  error: string | null;
  clearChat: () => Promise<void>;
  stagedConfig: StagedAgentBuilderConfig | null;
  applyStagedConfig: () => Promise<boolean>;
  discardStagedConfig: () => void;
  resetStagedConfig: () => void;
  repairCatalogReference: (
    resolution: Pick<AgentBuilderReferenceResolutionV1, 'kind' | 'path'>,
    item: AgentBuilderCatalogSearchItemV1,
  ) => Promise<boolean>;
  onMoveToConfigure: () => void;
  isCreatingAgentCluster: boolean;
  onCreateAgentCluster: () => Promise<boolean>;
  isManifestLoading: boolean;
  hasManifestError: boolean;
  builderModelPickerVisible: boolean;
  builderProviderModels?: AgentBuilderCapabilityManifestV1['builder_models'];
  builderProvider: string;
  builderModel: string;
  onBuilderModelChange: (value: { provider: string; model: string }) => void;
  onTextPresenceChange: (hasText: boolean) => void;
}) {
  const localize = useLocalize();
  const reduceMotion = useReducedMotion();
  const [inputValue, setInputValue] = useState('');
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const [showAllPrompts, setShowAllPrompts] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeClarificationRef = useRef<HTMLDivElement>(null);
  const activePlanRef = useRef<HTMLDivElement>(null);
  const hasActivePlan = stagedConfig != null;
  const activePlanStatus = stagedConfig?.status;

  useEffect(() => {
    onTextPresenceChange(inputValue.trim().length > 0);
  }, [inputValue, onTextPresenceChange]);

  const pendingClarificationMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role === 'user') {
        return null;
      }
      if (message.clarification != null) {
        return message.id;
      }
    }
    return null;
  }, [messages]);

  useEffect(() => {
    const behavior = reduceMotion ? 'auto' : 'smooth';
    if (hasActivePlan && activePlanRef.current != null) {
      activePlanRef.current.scrollIntoView({ behavior, block: 'start' });
      return;
    }
    if (pendingClarificationMessageId != null && activeClarificationRef.current != null) {
      activeClarificationRef.current.scrollIntoView({ behavior, block: 'start' });
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, [activePlanStatus, hasActivePlan, messages, pendingClarificationMessageId, reduceMotion]);

  const handleSend = async () => {
    if (!inputValue.trim() || isStreaming) {
      return;
    }

    const submittedValue = inputValue;
    const text = submittedValue.trim();
    const sent = await sendMessage(text);
    if (sent) {
      setInputValue((currentValue) => (currentValue === submittedValue ? '' : currentValue));
    }
  };

  const hasMessages = messages.length > 0;
  const builderModelReady = builderProvider.trim().length > 0 && builderModel.trim().length > 0;
  const builderReady = builderModelReady && !isManifestLoading && !hasManifestError;
  const handleClear = () => {
    resetStagedConfig();
    setShowAllPrompts(false);
    void clearChat();
  };
  const handleClarificationSubmit = async (answers: StructuredClarificationAnswer[]) => {
    const answerLines = answers.map(
      (answer) => `- ${answer.question}: ${answer.values.join(', ')}`,
    );
    await sendMessage(
      [localize('com_agents_builder_clarification_answer_intro'), ...answerLines].join('\n'),
    );
  };
  const handleReviewAndCreate = async () => {
    const didApply = await applyStagedConfig();
    if (didApply) {
      onMoveToConfigure();
    }
  };
  const promptStarters = [
    {
      id: 'policy',
      title: localize('com_agents_builder_describe_starter_policy_title'),
      body: localize('com_agents_builder_describe_starter_policy_body'),
      prompt: localize('com_agents_builder_describe_starter_policy_prompt'),
    },
    {
      id: 'research',
      title: localize('com_agents_builder_describe_starter_research_title'),
      body: localize('com_agents_builder_describe_starter_research_body'),
      prompt: localize('com_agents_builder_describe_starter_research_prompt'),
    },
    {
      id: 'operations',
      title: localize('com_agents_builder_describe_starter_ops_title'),
      body: localize('com_agents_builder_describe_starter_ops_body'),
      prompt: localize('com_agents_builder_describe_starter_ops_prompt'),
    },
  ];

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-6 pb-6 pt-8 [@media(max-height:560px)]:px-4 [@media(max-height:560px)]:pb-3 [@media(max-height:560px)]:pt-4">
      {builderModelPickerVisible && (
        <div className="mb-4">
          <ChatModelPicker
            provider={builderProvider}
            model={builderModel}
            providerModels={builderProviderModels}
            onChange={onBuilderModelChange}
          />
        </div>
      )}

      {!hasMessages && (
        <div
          className="bg-surface-secondary/30 mb-5 rounded-xl border border-border-light px-4 py-3 [@media(max-height:560px)]:mb-2 [@media(max-height:560px)]:px-3 [@media(max-height:560px)]:py-2"
          data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.classification}
        >
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-end">
            <div>
              <p className="text-sm font-medium text-text-primary">
                {localize('com_agents_builder_describe_classification_title')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-text-secondary [@media(max-height:560px)]:hidden">
                {localize('com_agents_builder_describe_classification_help')}
              </p>
            </div>
            <div className="space-y-1.5">
              <BuilderClassificationSelect
                id="describe-data-classification"
                onChange={handleClear}
              />
            </div>
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col justify-center">
        {!hasMessages ? (
          <div className="mb-8 text-center [@media(max-height:560px)]:mb-3">
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary">
              {localize('com_agents_builder_page_describe_title')}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">
              {localize('com_agents_builder_page_describe_desc')}
            </p>
            <ConversationSuggestionList
              className="mx-auto mt-6 max-w-2xl text-left [@media(max-height:560px)]:mt-3"
              labelId="agent-builder-describe-suggestions"
              label={localize('com_ui_suggested_prompts_chat')}
              suggestions={promptStarters.map((starter) => ({
                id: starter.id,
                label: starter.title,
                description: starter.body,
                value: starter.prompt,
              }))}
              onSelect={(suggestion) => setInputValue(suggestion.value)}
              showAll={showAllPrompts}
              onShowAll={() => setShowAllPrompts(true)}
              moreLabel={localize('com_ui_suggested_prompts_more')}
              disabled={isManifestLoading || hasManifestError}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-2 flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2 text-xs text-text-secondary"
                onClick={handleClear}
                aria-label={localize('com_agents_builder_describe_reset')}
              >
                {localize('com_agents_builder_describe_reset')}
              </Button>
            </div>
            <div
              className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-4"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-busy={isStreaming}
            >
              {messages.map((message) => {
                const isUser = message.role === 'user';
                let extractedConfig = null;
                if (!isUser) {
                  extractedConfig =
                    message.agentPlan != null
                      ? extractAgentBuilderPlanConfig(message.agentPlan)
                      : extractAgentBuilderConfig(message.content);
                }
                const renderedContent = extractedConfig
                  ? stripAgentBuilderJson(message.content, extractedConfig.json)
                  : message.content;
                if (
                  !isUser &&
                  isStreaming &&
                  renderedContent.length === 0 &&
                  extractedConfig == null &&
                  message.clarification == null
                ) {
                  return null;
                }
                const messageLabel = localize(
                  isUser ? 'com_ui_you' : 'com_agents_builder_page_describe_title',
                );

                return (
                  <ConversationTurn
                    key={message.id}
                    id={message.id}
                    ariaLabel={messageLabel}
                    className="w-full py-2"
                    contentClassName="min-w-0 flex-1"
                    icon={
                      <div
                        className={cn(
                          'flex size-7 items-center justify-center rounded-full text-xs font-semibold',
                          isUser
                            ? 'bg-surface-secondary text-text-secondary'
                            : 'bg-gc-navy text-white dark:bg-gc-navy-light dark:text-gray-900',
                        )}
                        aria-hidden="true"
                      >
                        {isUser ? messageLabel.slice(0, 1) : <MessageSquare className="size-3.5" />}
                      </div>
                    }
                    heading={
                      <h2 className="select-none text-sm font-semibold text-text-primary">
                        {messageLabel}
                      </h2>
                    }
                  >
                    <div className="mt-1 space-y-3 text-sm leading-relaxed text-text-primary">
                      {isUser ? (
                        <p className="whitespace-pre-wrap break-words">{message.content}</p>
                      ) : (
                        <>
                          {renderedContent.length > 0 && (
                            <div className="markdown prose message-content dark:prose-invert light max-w-none break-words text-current">
                              <MarkdownLite content={renderedContent} codeExecution={false} />
                            </div>
                          )}
                          {message.clarification != null &&
                            (pendingClarificationMessageId === message.id ? (
                              <div ref={activeClarificationRef}>
                                <StructuredChoiceClarification
                                  questions={message.clarification.questions}
                                  disabled={isStreaming}
                                  onSubmit={(answers) => void handleClarificationSubmit(answers)}
                                />
                              </div>
                            ) : (
                              <p className="text-xs text-text-secondary">
                                {localize('com_agents_builder_clarification_submitted')}
                              </p>
                            ))}
                          {extractedConfig != null &&
                            stagedConfig?.extracted.json === extractedConfig.json && (
                              <div ref={activePlanRef}>
                                <AgentBuilderDraftCard
                                  stagedConfig={stagedConfig}
                                  onApply={() => void handleReviewAndCreate()}
                                  onDiscard={discardStagedConfig}
                                  isCreatingTeam={isCreatingAgentCluster}
                                  onCreateTeam={() => void onCreateAgentCluster()}
                                  onRepairCatalogReference={repairCatalogReference}
                                />
                              </div>
                            )}
                          {message.isIncomplete === true && !isStreaming && (
                            <p
                              className="text-xs font-medium text-red-600"
                              role="alert"
                              aria-atomic="true"
                            >
                              {localize('com_agents_builder_chat_incomplete')}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </ConversationTurn>
                );
              })}
              {isStreaming && (
                <ConversationTurn
                  id="agent-builder-streaming"
                  ariaLabel={localize('com_ui_loading')}
                  className="w-full py-2"
                  contentClassName="min-w-0 flex-1"
                  icon={
                    <div className="flex size-7 items-center justify-center rounded-full bg-gc-navy text-white dark:bg-gc-navy-light dark:text-gray-900">
                      <MessageSquare className="size-3.5" aria-hidden="true" />
                    </div>
                  }
                  heading={
                    <h2 className="select-none text-sm font-semibold text-text-primary">
                      {localize('com_agents_builder_page_describe_title')}
                    </h2>
                  }
                  role="status"
                  aria-live="polite"
                >
                  <p className="mt-1 text-sm text-text-secondary">{localize('com_ui_loading')}</p>
                </ConversationTurn>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}
      </div>

      <form
        className="w-full focus-within:rounded-3xl focus-within:ring-2 focus-within:ring-gc-navy dark:focus-within:ring-gc-navy-light"
        data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.describeComposer}
        onSubmit={(event) => {
          event.preventDefault();
          void handleSend();
        }}
      >
        <ConversationComposer focused={isComposerFocused}>
          <label htmlFor="agent-builder-describe-input" className="sr-only">
            {localize('com_agents_builder_chat_input_label')}
          </label>
          <ConversationComposerInput
            id="agent-builder-describe-input"
            rows={1}
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            onFocus={() => setIsComposerFocused(true)}
            onBlur={() => setIsComposerFocused(false)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder={localize('com_agents_builder_chat_placeholder')}
            disabled={isManifestLoading || hasManifestError}
            className="min-h-[52px] text-sm"
          />
          <ConversationComposerFooter className="px-2">
            <div className="mx-auto flex" />
            {isStreaming ? (
              <StopButton stop={() => void stopGeneration()} setShowStopButton={() => undefined} />
            ) : (
              <Button
                type="submit"
                variant="submit"
                size="icon"
                className="h-10 w-10 shrink-0 rounded-full"
                disabled={!inputValue.trim() || !builderReady}
                aria-label={localize('com_agents_builder_chat_send')}
              >
                <Send className="h-4 w-4" />
              </Button>
            )}
          </ConversationComposerFooter>
        </ConversationComposer>
        {isManifestLoading && (
          <p
            className="mt-2 text-xs text-text-secondary"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {localize('com_agents_builder_describe_manifest_loading')}
          </p>
        )}
        {hasManifestError && (
          <p className="mt-2 text-xs text-red-600" role="alert">
            {localize('com_agents_builder_describe_manifest_error')}
          </p>
        )}
        {!builderModelReady && !isManifestLoading && !hasManifestError && (
          <p
            className="mt-2 text-xs text-text-secondary"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {localize('com_agents_builder_chat_unavailable')}
          </p>
        )}
        {error != null && error.length > 0 && (
          <p className="mt-2 text-sm text-red-500" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripAgentBuilderJson(content: string, json: string): string {
  const escapedJson = escapeRegex(json);
  const fencedJsonPattern = new RegExp('```(?:json)?\\s*' + escapedJson + '\\s*```', 'i');
  const withoutFence = content.replace(fencedJsonPattern, '').trim();

  if (withoutFence !== content.trim()) {
    return withoutFence;
  }

  return content.replace(json, '').trim();
}

function AgentBuilderDraftCard({
  stagedConfig,
  onApply,
  onDiscard,
  isCreatingTeam,
  onCreateTeam,
  onRepairCatalogReference,
}: {
  stagedConfig: StagedAgentBuilderConfig;
  onApply: () => void;
  onDiscard: () => void;
  isCreatingTeam: boolean;
  onCreateTeam: () => void;
  onRepairCatalogReference: (
    resolution: Pick<AgentBuilderReferenceResolutionV1, 'kind' | 'path'>,
    item: AgentBuilderCatalogSearchItemV1,
  ) => Promise<boolean>;
}) {
  const localize = useLocalize();
  const { bundle, rootDraft } = stagedConfig.extracted;
  const { direct, catalog } = rootDraft;
  const frenchConversationStarters = direct.conversation_starters_fr ?? [];
  const canonicalLabels = new Map(
    (stagedConfig.resolution?.resolutions ?? [])
      .filter(
        (resolution) =>
          resolution.status === 'resolved' &&
          resolution.label != null &&
          resolution.label.trim().length > 0,
      )
      .map((resolution) => [`${resolution.kind}:${resolution.ref}`, resolution.label as string]),
  );
  const labelReference = (
    kind: AgentBuilderReferenceResolutionV1['kind'],
    reference: { ref: string; label?: string },
  ) => canonicalLabels.get(`${kind}:${reference.ref}`) ?? reference.label?.trim() ?? reference.ref;
  const joinReferences = (
    kind: AgentBuilderReferenceResolutionV1['kind'],
    references: Array<{ ref: string; label?: string }>,
  ) =>
    references.length > 0
      ? references.map((reference) => labelReference(kind, reference)).join(', ')
      : localize('com_agents_builder_review_none_enabled');
  const capabilities = [
    direct.capabilities.execute_code ? localize('com_agents_builder_capabilities_code') : null,
    direct.capabilities.web_search ? localize('com_agents_builder_capabilities_web') : null,
    direct.capabilities.file_search ? localize('com_agents_builder_knowledge_file_search') : null,
    direct.capabilities.artifacts !== 'disabled'
      ? `${localize('com_agents_builder_capabilities_artifacts')} (${localize(
          {
            default: 'com_agents_builder_artifacts_default',
            shadcnui: 'com_agents_builder_artifacts_shadcnui',
            custom: 'com_agents_builder_artifacts_custom',
          }[direct.capabilities.artifacts],
        )})`
      : null,
    direct.capabilities.end_after_tools
      ? localize('com_agents_builder_advanced_end_after_tools')
      : null,
    direct.capabilities.hide_sequential_outputs
      ? localize('com_agents_builder_advanced_hide_sequential_outputs')
      : null,
  ].filter((value): value is string => value != null);
  let skillsPreview: string;
  if (catalog.skills.mode === 'disabled') {
    skillsPreview = localize('com_ui_disabled');
  } else if (catalog.skills.mode === 'all_accessible') {
    skillsPreview = `${localize('com_ui_enabled')} / ${localize('com_ui_all_proper')}`;
  } else {
    skillsPreview = joinReferences('skill', catalog.skills.refs);
  }
  const subagentLabels = [
    catalog.subagents.allow_self ? localize('com_ui_agent_subagents_allow_self') : null,
    ...catalog.subagents.refs.map((reference) => labelReference('subagent', reference)),
  ].filter((value): value is string => value != null);
  const subagentsPreview = catalog.subagents.enabled
    ? subagentLabels.join(', ') || localize('com_ui_enabled')
    : localize('com_ui_disabled');
  const mcpTools = catalog.mcp_tool_refs.map((reference) => ({
    ref: `${reference.server_ref}|${reference.tool_ref}`,
    label: reference.label,
  }));
  const postCreateRequests = bundle.drafts.flatMap((draft) => {
    const { post_create: postCreate } = draft;
    const draftLabel = draft.direct.identity.name_en;
    const requests = [
      postCreate.knowledge_sources_requested
        ? localize('com_agents_builder_describe_draft_knowledge_requested')
        : null,
      postCreate.file_uploads_requested
        ? localize('com_agents_builder_describe_draft_files_requested')
        : null,
      postCreate.avatar_upload_requested
        ? `${localize('com_agents_builder_describe_draft_avatar_requested')}${
            postCreate.avatar_notes ? `: ${postCreate.avatar_notes}` : ''
          }`
        : null,
      postCreate.visibility_intent === 'team' || postCreate.visibility_intent === 'organization'
        ? `${localize('com_agents_builder_describe_draft_visibility')}: ${
            postCreate.visibility_intent === 'team'
              ? localize('com_agents_builder_visibility_team')
              : localize('com_agents_builder_visibility_organization')
          }`
        : null,
      postCreate.publication_requested
        ? localize('com_agents_builder_describe_draft_publication_requested')
        : null,
      ...postCreate.action_setup_requests.map(
        (request) => `${request.name}: ${request.setup_notes}`,
      ),
      ...postCreate.notes,
    ].filter((value): value is string => value != null);

    return requests.map((request) => `${draftLabel}: ${request}`);
  });
  const localizeIssue = (code: string) => {
    if (code === 'AGENT_BUILDER_CATALOG_SEARCH_REQUIRED') {
      return localize('com_agents_builder_issue_catalog_search');
    }
    if (code === 'AGENT_BUILDER_CLASSIFICATION_MISMATCH') {
      return localize('com_agents_builder_issue_classification');
    }
    if (code === 'AGENT_BUILDER_RECURSION_LIMIT_EXCEEDED') {
      return localize('com_agents_builder_issue_recursion');
    }
    if (
      code === 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE' ||
      code === 'AGENT_BUILDER_RELATIONSHIP_CAPABILITY_UNAVAILABLE' ||
      code === 'AGENT_BUILDER_TOOL_OPTION_CAPABILITY_UNAVAILABLE'
    ) {
      return localize('com_agents_builder_issue_capability');
    }
    if (code === 'AGENT_BUILDER_SKILL_CAPABILITY_REQUIRED') {
      return localize('com_agents_builder_issue_skill_capability');
    }
    if (code === 'AGENT_BUILDER_RELATIONSHIP_SOURCE_INVALID') {
      return localize('com_agents_builder_issue_relationship');
    }
    if (
      code === 'AGENT_BUILDER_REFERENCE_UNRESOLVED' ||
      code === 'AGENT_BUILDER_MANIFEST_REF_INVALID' ||
      code === 'AGENT_BUILDER_TOOL_KIND_MISMATCH'
    ) {
      return localize('com_agents_builder_issue_reference');
    }
    return localize('com_agents_builder_issue_generic');
  };
  const localizeResolution = (resolution: AgentBuilderReferenceResolutionV1) => {
    const label = resolution.label ?? resolution.ref;
    if (resolution.status === 'requires_catalog_search') {
      return localize('com_agents_builder_resolution_search', { 0: label });
    }
    if (resolution.status === 'capability_blocked') {
      return localize('com_agents_builder_resolution_capability', { 0: label });
    }
    return localize('com_agents_builder_resolution_unavailable', { 0: label });
  };
  const issueMessages = [
    ...(stagedConfig.resolution?.issues.map((issue) => localizeIssue(issue.code)) ?? []),
    ...(stagedConfig.resolution?.resolutions
      .filter((resolution) => resolution.status !== 'resolved')
      .map(localizeResolution) ?? []),
  ];
  const catalogSearchResolutions =
    stagedConfig.resolution?.resolutions.filter(
      (resolution) => resolution.status === 'requires_catalog_search' && resolution.path,
    ) ?? [];
  const isTeamDraft = bundle.drafts.length > 1 || bundle.relationships.length > 0;
  const resolvedBundle = stagedConfig.resolution?.resolved;
  const resolvedRootDraft = resolvedBundle?.drafts.find(
    (resolvedDraft) => resolvedDraft.draft_key === bundle.root_draft_key,
  );
  let resolvedRuntimeLabel = '';
  if (resolvedRootDraft) {
    resolvedRuntimeLabel = `${resolvedRootDraft.provider} / ${resolvedRootDraft.model}`;
  } else if (resolvedBundle) {
    resolvedRuntimeLabel = `${resolvedBundle.runtime_defaults.provider} / ${resolvedBundle.runtime_defaults.model}`;
  }
  const resolvedDraftNames = new Map(
    (resolvedBundle?.drafts ?? []).map((resolvedDraft) => [
      resolvedDraft.draft_key,
      resolvedDraft.name_en,
    ]),
  );
  const resolvedAgentNames = new Map(
    (stagedConfig.resolution?.resolutions ?? [])
      .filter(
        (resolution) =>
          resolution.status === 'resolved' &&
          resolution.kind === 'subagent' &&
          resolution.resolved_ref != null &&
          resolution.label != null,
      )
      .map((resolution) => [resolution.resolved_ref as string, resolution.label as string]),
  );
  const getRelationshipAgentName = (kind: 'draft' | 'existing_agent', ref: string) =>
    kind === 'draft' ? (resolvedDraftNames.get(ref) ?? ref) : (resolvedAgentNames.get(ref) ?? ref);
  const getResolvedCapabilities = (resolvedDraft: ResolvedAgentBuilderDraft) =>
    [
      resolvedDraft.execute_code ? localize('com_agents_builder_capabilities_code') : null,
      resolvedDraft.web_search ? localize('com_agents_builder_capabilities_web') : null,
      resolvedDraft.file_search ? localize('com_agents_builder_knowledge_file_search') : null,
      resolvedDraft.artifacts ? localize('com_agents_builder_capabilities_artifacts') : null,
      resolvedDraft.end_after_tools
        ? localize('com_agents_builder_advanced_end_after_tools')
        : null,
      resolvedDraft.hide_sequential_outputs
        ? localize('com_agents_builder_advanced_hide_sequential_outputs')
        : null,
    ]
      .filter((value): value is string => value != null)
      .join(', ') || localize('com_agents_builder_review_none_enabled');
  const relationshipTypeKeys = {
    handoff: 'com_agents_visual_edge_handoff',
    direct: 'com_agents_visual_edge_direct',
    subagent: 'com_agents_visual_edge_spawn',
    chain: 'com_agents_visual_edge_chain',
  } as const;
  const canCreateTeam =
    isTeamDraft &&
    stagedConfig.status === 'team_ready' &&
    stagedConfig.resolution?.status === 'resolved' &&
    stagedConfig.resolution.resolved != null;
  const statusMessages: Record<StagedAgentBuilderConfig['status'], string> = {
    resolving: localize('com_agents_builder_describe_draft_resolving'),
    ready: localize('com_agents_builder_describe_draft_ready'),
    team_ready: localize('com_agents_builder_describe_draft_team_ready'),
    applied: localize('com_agents_builder_describe_draft_applied'),
    error: localize('com_agents_builder_describe_draft_resolution_error'),
    blocked: localize('com_agents_builder_describe_draft_blocked'),
  };
  const statusMessage = statusMessages[stagedConfig.status];
  let draftActions: JSX.Element | null = (
    <>
      <Button variant="outline" className="rounded-xl" onClick={onDiscard}>
        {localize('com_agents_builder_describe_draft_discard')}
      </Button>
      <Button
        variant="submit"
        className="rounded-xl"
        onClick={onApply}
        disabled={stagedConfig.status !== 'ready'}
        aria-busy={stagedConfig.status === 'resolving' || undefined}
      >
        {localize('com_agents_builder_describe_draft_apply')}
      </Button>
    </>
  );
  if (stagedConfig.status === 'applied') {
    draftActions = null;
  } else if (isTeamDraft) {
    draftActions = (
      <>
        <Button
          variant="outline"
          className="rounded-xl"
          onClick={onDiscard}
          disabled={isCreatingTeam}
        >
          {localize('com_agents_builder_describe_draft_discard')}
        </Button>
        <Button
          variant="submit"
          className="rounded-xl"
          onClick={onCreateTeam}
          disabled={!canCreateTeam || isCreatingTeam}
          aria-busy={isCreatingTeam || undefined}
        >
          {localize(
            isCreatingTeam
              ? 'com_agents_builder_describe_cluster_creating'
              : 'com_agents_builder_describe_cluster_create',
          )}
        </Button>
      </>
    );
  }

  return (
    <div
      className="overflow-hidden rounded-2xl border border-border-medium bg-surface-primary"
      data-testid="agent-builder-draft-card"
    >
      <div className="border-b border-border-light px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-secondary">
            {localize('com_agents_builder_describe_draft_title')}
          </p>
          <p
            className="rounded-full bg-surface-secondary px-2.5 py-1 text-xs font-medium text-text-secondary"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {statusMessage}
          </p>
        </div>
        <h3 className="mt-3 text-lg font-semibold tracking-tight text-text-primary">
          {direct.identity.name_en}
        </h3>
        <p className="mt-0.5 text-sm text-text-secondary">{direct.identity.name_fr}</p>
        <p className="mt-3 text-sm leading-relaxed text-text-primary">
          {direct.identity.description_en}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-text-secondary">
          {direct.identity.description_fr}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="rounded-full border border-border-light px-2.5 py-1 text-xs text-text-secondary">
            {localize(
              direct.data_classification === 'protected_b'
                ? 'com_ui_classification_protected_b'
                : 'com_ui_classification_unclassified',
            )}
          </span>
          <span className="rounded-full border border-border-light px-2.5 py-1 text-xs text-text-secondary">
            {localize('com_agents_builder_describe_draft_team_summary', {
              0: localize(
                bundle.drafts.length === 1
                  ? 'com_agents_builder_describe_agent_count_singular'
                  : 'com_agents_builder_describe_agent_count_plural',
                { 0: bundle.drafts.length },
              ),
              1: localize(
                bundle.relationships.length === 1
                  ? 'com_agents_builder_describe_relationship_count_singular'
                  : 'com_agents_builder_describe_relationship_count_plural',
                { 0: bundle.relationships.length },
              ),
            })}
          </span>
          {capabilities.map((capability) => (
            <span
              key={capability}
              className="rounded-full border border-border-light px-2.5 py-1 text-xs text-text-secondary"
            >
              {capability}
            </span>
          ))}
        </div>
      </div>

      <details className="group border-b border-border-light">
        <summary className="cursor-pointer list-none px-5 py-3 text-sm font-medium text-text-primary marker:hidden">
          <span className="flex items-center justify-between gap-3">
            {localize('com_agents_builder_describe_plan_details')}
            <ChevronDown
              className="h-4 w-4 text-text-secondary transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </span>
        </summary>
        <div className="space-y-4 px-5 pb-5">
          <DraftDetail
            label={localize('com_agents_builder_identity_name_en')}
            value={direct.identity.name_en}
            testId="agent-builder-draft-name-en"
          />
          <DraftDetail
            label={localize('com_agents_builder_identity_name_fr')}
            value={direct.identity.name_fr}
            testId="agent-builder-draft-name-fr"
          />
          <DraftDetail
            label={localize('com_agents_builder_identity_description_en')}
            value={direct.identity.description_en}
            testId="agent-builder-draft-description-en"
          />
          <DraftDetail
            label={localize('com_agents_builder_identity_description_fr')}
            value={direct.identity.description_fr}
            testId="agent-builder-draft-description-fr"
          />
          <DraftDetail
            label={localize('com_ui_classification_label')}
            value={localize(
              direct.data_classification === 'protected_b'
                ? 'com_ui_classification_protected_b'
                : 'com_ui_classification_unclassified',
            )}
            testId="agent-builder-draft-classification"
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_runtime')}
            value={resolvedRuntimeLabel}
            testId="agent-builder-draft-runtime"
          />
          <DraftDetail
            label={localize('com_agents_builder_preview_category')}
            value={catalog.category ? labelReference('category', catalog.category) : ''}
            testId="agent-builder-draft-category"
          />
          <DraftDetail
            label={localize('com_agents_builder_preview_capabilities')}
            value={
              capabilities.length > 0
                ? capabilities.join(', ')
                : localize('com_agents_builder_review_none_enabled')
            }
            testId="agent-builder-draft-capabilities"
          />
          <DraftDetail
            label={localize('com_agents_builder_tools_title')}
            value={joinReferences('tool', catalog.tool_refs)}
            testId="agent-builder-draft-tools"
          />
          <DraftDetail
            label={localize('com_ui_mcp_servers')}
            value={joinReferences('mcp_tool', mcpTools)}
            testId="agent-builder-draft-mcp-tools"
          />
          <DraftDetail
            label={localize('com_ui_skills')}
            value={skillsPreview}
            testId="agent-builder-draft-skills"
          />
          <DraftDetail
            label={localize('com_ui_agent_subagents')}
            value={subagentsPreview}
            testId="agent-builder-draft-subagents"
          />
          <DraftDetail
            label={localize('com_agents_builder_suggested_prompts_en')}
            value={
              direct.conversation_starters.length > 0
                ? direct.conversation_starters.join(' / ')
                : localize('com_agents_builder_review_none_enabled')
            }
            testId="agent-builder-draft-conversation-starters"
          />
          <DraftDetail
            label={localize('com_agents_builder_suggested_prompts_fr')}
            value={
              frenchConversationStarters.length > 0
                ? frenchConversationStarters.join(' / ')
                : localize('com_agents_builder_review_none_enabled')
            }
            testId="agent-builder-draft-conversation-starters-fr"
          />
          <DraftDetail
            label={localize('com_agents_builder_preview_reasoning')}
            value={
              direct.reasoning.effort == null
                ? localize('com_agents_builder_preview_not_configured')
                : `${localize(REASONING_EFFORT_LABEL_KEYS[direct.reasoning.effort])} / ${
                    direct.reasoning.allow_user_override
                      ? localize('com_agents_builder_describe_draft_user_override')
                      : localize('com_ui_locked')
                  }`
            }
            testId="agent-builder-draft-reasoning"
          />
          <DraftDetail
            label={localize('com_agents_builder_advanced_max_steps')}
            value={
              direct.recursion_limit == null
                ? localize('com_agents_builder_preview_not_configured')
                : String(direct.recursion_limit)
            }
            testId="agent-builder-draft-recursion"
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_max_output_tokens')}
            value={
              direct.model_parameters.max_output_tokens == null
                ? localize('com_agents_builder_preview_not_configured')
                : String(direct.model_parameters.max_output_tokens)
            }
            testId="agent-builder-draft-max-output-tokens"
          />
          <DraftDetail
            label={localize('com_agents_builder_advanced_support')}
            value={
              direct.support_contact == null
                ? localize('com_agents_builder_preview_not_configured')
                : `${direct.support_contact.name} / ${direct.support_contact.email}`
            }
            testId="agent-builder-draft-support"
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_visual')}
            value={
              direct.visual_identity.mode === 'icon'
                ? `${localize('com_agents_visual_mode_icon')} / ${
                    direct.visual_identity.icon_ref
                      ? labelReference('icon', { ref: direct.visual_identity.icon_ref })
                      : ''
                  }`
                : localize('com_agents_visual_mode_category')
            }
            testId="agent-builder-draft-visual"
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_team')}
            value={`${bundle.drafts.length} / ${bundle.relationships.length}`}
            testId="agent-builder-draft-team"
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_follow_up')}
            value={
              postCreateRequests.length > 0
                ? `${localize('com_agents_builder_describe_draft_follow_up_count', {
                    0: postCreateRequests.length,
                  })}: ${postCreateRequests.join(' / ')}`
                : localize('com_agents_builder_review_none_enabled')
            }
            testId="agent-builder-draft-follow-up"
            multiline
          />
          <DraftDetail
            label={localize('com_agents_builder_describe_draft_behavior')}
            value={direct.instructions}
            testId="agent-builder-draft-instructions"
            multiline
          />
        </div>
      </details>

      {isTeamDraft && resolvedBundle != null && (
        <section
          className="bg-surface-secondary/30 mx-5 mt-5 space-y-4 rounded-xl border border-border-light p-4"
          aria-labelledby="agent-builder-team-review-heading"
          data-testid="agent-builder-team-review"
        >
          <h3
            id="agent-builder-team-review-heading"
            className="text-sm font-semibold text-text-primary"
          >
            {localize('com_agents_builder_describe_team_review')}
          </h3>
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_agents_builder_describe_team_agents')}
            </h4>
            {resolvedBundle.drafts.map((resolvedDraft) => {
              const sourceDraft = bundle.drafts.find(
                (draft) => draft.draft_key === resolvedDraft.draft_key,
              );
              const followUpCount = sourceDraft
                ? getPostCreateDetailCount(sourceDraft.post_create)
                : 0;
              const resourceSummary = localize('com_agents_builder_describe_team_resources', {
                0: resolvedDraft.tools.length,
                1:
                  resolvedDraft.skills_enabled && resolvedDraft.skills == null
                    ? localize('com_ui_all_proper')
                    : (resolvedDraft.skills?.length ?? 0),
                2: resolvedDraft.subagents.agent_ids.length,
                3: followUpCount,
              });

              return (
                <article
                  key={resolvedDraft.draft_key}
                  className="rounded-lg border border-border-light bg-surface-primary p-3"
                  data-testid={`agent-builder-team-draft-${resolvedDraft.draft_key}`}
                >
                  <h5 className="text-sm font-semibold text-text-primary">
                    {resolvedDraft.name_en}
                  </h5>
                  <p className="mt-0.5 text-xs text-text-secondary">{resolvedDraft.name_fr}</p>
                  <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="font-medium text-text-secondary">
                        {localize('com_agents_builder_describe_draft_runtime')}
                      </dt>
                      <dd className="text-text-primary">
                        {resolvedDraft.provider} / {resolvedDraft.model}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-text-secondary">
                        {localize('com_agents_builder_preview_capabilities')}
                      </dt>
                      <dd className="text-text-primary">
                        {getResolvedCapabilities(resolvedDraft)}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="font-medium text-text-secondary">
                        {localize('com_agents_builder_describe_team_resources_label')}
                      </dt>
                      <dd className="text-text-primary">{resourceSummary}</dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </div>
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_agents_builder_describe_team_relationships')}
            </h4>
            {resolvedBundle.relationships.length === 0 ? (
              <p className="text-xs text-text-secondary">
                {localize('com_agents_builder_review_none_enabled')}
              </p>
            ) : (
              resolvedBundle.relationships.map((relationship, index) => {
                const sourceName =
                  resolvedDraftNames.get(relationship.from_draft_key) ??
                  relationship.from_draft_key;
                const targetName = getRelationshipAgentName(
                  relationship.to_kind,
                  relationship.to_ref,
                );

                return (
                  <article
                    key={`${relationship.from_draft_key}-${relationship.to_ref}-${index}`}
                    className="rounded-lg border border-border-light bg-surface-primary p-3"
                    data-testid={`agent-builder-team-relationship-${index}`}
                  >
                    <p className="text-sm font-semibold text-text-primary">
                      {sourceName} → {targetName}
                    </p>
                    <p className="mt-1 text-xs text-text-secondary">
                      {localize(relationshipTypeKeys[relationship.edge_type])}
                    </p>
                    {relationship.description && (
                      <p className="mt-2 text-xs text-text-primary">{relationship.description}</p>
                    )}
                    {relationship.prompt && (
                      <p className="mt-2 text-xs text-text-primary">
                        <span className="font-medium">
                          {localize('com_agents_builder_describe_team_prompt')}:{' '}
                        </span>
                        {relationship.prompt}
                      </p>
                    )}
                    {relationship.promptKey && (
                      <p className="mt-2 text-xs text-text-secondary">
                        <span className="font-medium">
                          {localize('com_agents_builder_describe_team_prompt_key')}:{' '}
                        </span>
                        {relationship.promptKey}
                      </p>
                    )}
                    {relationship.order != null && (
                      <p className="mt-2 text-xs text-text-secondary">
                        <span className="font-medium">
                          {localize('com_agents_builder_describe_team_order')}:{' '}
                        </span>
                        {relationship.order}
                      </p>
                    )}
                    {relationship.excludeResults === true && (
                      <p className="mt-2 text-xs text-text-secondary">
                        {localize('com_agents_visual_exclude_results')}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

      {issueMessages.length > 0 && (
        <div
          className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
          role="alert"
        >
          <p className="font-semibold">{localize('com_agents_builder_describe_draft_warnings')}</p>
          <ul className="ml-4 mt-1 list-disc space-y-1">
            {issueMessages.map((message, index) => (
              <li key={`${index}-${message}`}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {catalogSearchResolutions.length > 0 && (
        <div className="mt-4 space-y-3">
          {catalogSearchResolutions.map((resolution) => (
            <CatalogSearchResolution
              key={`${resolution.path}-${resolution.ref}`}
              classification={bundle.data_classification}
              resolution={resolution}
              onSelect={onRepairCatalogReference}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 px-5 py-4">{draftActions}</div>
    </div>
  );
}

function CatalogSearchResolution({
  classification,
  resolution,
  onSelect,
}: {
  classification: AgentDataClassification;
  resolution: AgentBuilderReferenceResolutionV1;
  onSelect: (
    resolution: Pick<AgentBuilderReferenceResolutionV1, 'kind' | 'path'>,
    item: AgentBuilderCatalogSearchItemV1,
  ) => Promise<boolean>;
}) {
  const localize = useLocalize();
  const [query, setQuery] = useState(() => getCatalogSearchSeed(resolution));
  const [selectionError, setSelectionError] = useState(false);
  const {
    mutateAsync: searchCatalog,
    data,
    isLoading,
    reset,
  } = useSearchAgentBuilderCatalogMutation();
  const normalizedQuery = query.trim();
  const visibleData =
    data?.query === normalizedQuery &&
    data.kind === resolution.kind &&
    data.data_classification === classification
      ? data
      : null;

  const handleSearch = async () => {
    if (!normalizedQuery || isLoading) {
      return;
    }
    setSelectionError(false);
    try {
      await searchCatalog({
        dataClassification: classification,
        kind: resolution.kind,
        q: normalizedQuery,
      });
    } catch (_error) {
      setSelectionError(true);
    }
  };

  const handleSelect = async (item: AgentBuilderCatalogSearchItemV1) => {
    setSelectionError(false);
    const selected = await onSelect(resolution, item);
    if (!selected) {
      setSelectionError(true);
    }
  };

  return (
    <section
      className="bg-surface-secondary/40 rounded-xl border border-border-medium p-3"
      aria-label={localize('com_agents_builder_catalog_search_title')}
    >
      <p className="text-xs font-semibold text-text-primary">
        {localize('com_agents_builder_catalog_search_title')}
      </p>
      <p className="mt-1 text-xs text-text-secondary">
        {localize('com_agents_builder_catalog_search_help')}
      </p>
      <div className="mt-3 flex gap-2">
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            reset();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void handleSearch();
            }
          }}
          placeholder={localize('com_agents_builder_catalog_search_placeholder')}
          aria-label={localize('com_agents_builder_catalog_search_input')}
        />
        <Button
          variant="outline"
          onClick={() => void handleSearch()}
          disabled={!query.trim() || isLoading}
          aria-busy={isLoading || undefined}
        >
          {localize(
            isLoading
              ? 'com_agents_builder_catalog_search_searching'
              : 'com_agents_builder_catalog_search_action',
          )}
        </Button>
      </div>
      {visibleData && (
        <div className="mt-3 space-y-2">
          {visibleData.items.length === 0 ? (
            <p className="text-xs text-text-secondary">
              {localize('com_agents_builder_catalog_search_empty')}
            </p>
          ) : (
            <ul className="space-y-2">
              {visibleData.items.map((item) => (
                <li key={`${item.ref}-${item.server_ref ?? ''}`}>
                  <button
                    type="button"
                    className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-left transition hover:border-border-medium hover:bg-surface-secondary"
                    onClick={() => void handleSelect(item)}
                  >
                    <span className="block text-sm font-medium text-text-primary">
                      {item.label}
                    </span>
                    {item.description && (
                      <span className="mt-0.5 block text-xs text-text-secondary">
                        {item.description}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {visibleData.truncated && (
            <p className="text-xs text-text-secondary">
              {localize('com_agents_builder_catalog_search_more')}
            </p>
          )}
        </div>
      )}
      {selectionError && (
        <p className="mt-2 text-xs text-red-600" role="alert">
          {localize('com_agents_builder_catalog_search_error')}
        </p>
      )}
    </section>
  );
}

function DraftDetail({
  label,
  value,
  testId,
  multiline = false,
}: {
  label: string;
  value: string;
  testId: string;
  multiline?: boolean;
}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-text-tertiary">
        {label}
      </p>
      <p
        className={cn(
          'text-sm text-text-primary',
          multiline && 'whitespace-pre-wrap',
          value.length === 0 && 'italic text-text-tertiary',
        )}
        data-testid={testId}
      >
        {value || '-'}
      </p>
    </div>
  );
}

type AgentBuilderPostCreateFollowUp = AgentBuilderPostCreateTaskV1 & {
  agent_name: string;
};

type AgentBuilderNavigationState = {
  agentBuilderPostCreateFollowUps?: AgentBuilderPostCreateFollowUp[];
};

type AppliedSingleAgentPostCreate = AgentDraftV1['post_create'] & {
  draft_key: string;
};

type AgentBuilderPostCreateGroup = {
  followUp: AgentBuilderPostCreateFollowUp;
  setupSteps: string[];
  notes: string[];
};

function getPostCreateDetailCount(postCreate: AgentDraftV1['post_create']): number {
  const requestedCount = [
    postCreate.knowledge_sources_requested,
    postCreate.file_uploads_requested,
    postCreate.avatar_upload_requested,
    postCreate.publication_requested,
    postCreate.visibility_intent === 'team' || postCreate.visibility_intent === 'organization',
  ].filter(Boolean).length;

  return requestedCount + postCreate.action_setup_requests.length + postCreate.notes.length;
}

function AgentBuilderPostCreateBanner({
  followUps,
  currentAgentId,
  onDismiss,
  onReviewAgent,
}: {
  followUps: AgentBuilderPostCreateFollowUp[];
  currentAgentId: string | undefined;
  onDismiss: () => void;
  onReviewAgent: (agentId: string) => void;
}) {
  const localize = useLocalize();
  const groups: AgentBuilderPostCreateGroup[] = [];
  let setupStepCount = 0;
  for (const followUp of followUps) {
    const setupSteps = [
      followUp.knowledge_sources_requested
        ? localize('com_agents_builder_describe_draft_knowledge_requested')
        : null,
      followUp.file_uploads_requested
        ? localize('com_agents_builder_describe_draft_files_requested')
        : null,
      followUp.avatar_upload_requested
        ? `${localize('com_agents_builder_describe_draft_avatar_requested')}${
            followUp.avatar_notes ? `: ${followUp.avatar_notes}` : ''
          }`
        : null,
      followUp.visibility_intent === 'team' || followUp.visibility_intent === 'organization'
        ? `${localize('com_agents_builder_follow_up_visibility')}: ${
            followUp.visibility_intent === 'team'
              ? localize('com_agents_builder_visibility_team')
              : localize('com_agents_builder_visibility_organization')
          }`
        : null,
      followUp.publication_requested
        ? localize('com_agents_builder_describe_draft_publication_requested')
        : null,
      ...followUp.action_setup_requests.map(
        (request) =>
          `${localize('com_agents_builder_follow_up_action')}: ${request.name} — ${
            request.setup_notes
          }`,
      ),
    ].filter((step): step is string => step != null);
    const notes = followUp.notes;
    if (setupSteps.length === 0 && notes.length === 0) {
      continue;
    }

    setupStepCount += setupSteps.length;
    groups.push({ followUp, setupSteps, notes });
  }

  if (groups.length === 0) {
    return null;
  }

  let descriptionKey = 'com_agents_builder_follow_up_description_details';
  if (setupStepCount === 1) {
    descriptionKey = 'com_agents_builder_follow_up_description_step';
  } else if (setupStepCount > 1) {
    descriptionKey = 'com_agents_builder_follow_up_description_steps';
  }

  return (
    <section
      className="mx-4 mt-4 rounded-2xl border border-emerald-200 bg-surface-primary p-4 text-text-primary shadow-sm dark:border-emerald-900/70"
      aria-labelledby="agent-builder-follow-up-title"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <CheckCircle2 className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="agent-builder-follow-up-title" className="text-sm font-semibold">
              {localize('com_agents_builder_follow_up_title')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {localize(descriptionKey, { 0: setupStepCount })}
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-10 shrink-0"
          onClick={onDismiss}
          aria-label={localize('com_agents_builder_follow_up_dismiss')}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {groups.map(({ followUp, setupSteps, notes }) => (
          <div
            key={followUp.agent_id}
            className="bg-surface-secondary/40 rounded-xl border border-border-light p-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-semibold">{followUp.agent_name}</p>
              {followUp.agent_id !== currentAgentId && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => onReviewAgent(followUp.agent_id)}
                >
                  {localize('com_agents_builder_follow_up_review')}
                </Button>
              )}
            </div>
            {setupSteps.length > 0 && (
              <div className="mt-3">
                <h3 className="text-xs font-semibold text-text-primary">
                  {localize('com_agents_builder_follow_up_setup_heading')}
                </h3>
                <ul className="ml-4 mt-1.5 list-disc space-y-1 text-xs leading-relaxed text-text-secondary">
                  {setupSteps.map((step, index) => (
                    <li key={`${followUp.agent_id}-setup-${index}`}>{step}</li>
                  ))}
                </ul>
              </div>
            )}
            {notes.length > 0 && (
              <div className="mt-3">
                <h3 className="text-xs font-semibold text-text-primary">
                  {localize('com_agents_builder_follow_up_details_heading')}
                </h3>
                <ul className="ml-4 mt-1.5 list-disc space-y-1 text-xs leading-relaxed text-text-secondary">
                  {notes.map((note, index) => (
                    <li key={`${followUp.agent_id}-note-${index}`}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function PreviewField({
  label,
  value,
  placeholder,
}: {
  label: string;
  value: string | null | undefined;
  placeholder: string;
}) {
  const hasValue = value != null && value.trim().length > 0;

  return (
    <div className="border-b border-border-light py-4 last:border-b-0">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-tertiary">
        {label}
      </p>
      <p
        className={cn('mt-1 text-sm', hasValue ? 'text-text-primary' : 'italic text-text-tertiary')}
      >
        {hasValue ? value : placeholder}
      </p>
    </div>
  );
}

function BuilderActionBar({
  isEditing,
  isSaving,
  onSave,
  onStartChat,
}: {
  isEditing: boolean;
  isSaving: boolean;
  onSave: () => void;
  onStartChat: () => void;
}) {
  const localize = useLocalize();
  const {
    formState: { dirtyFields, isDirty },
  } = useFormContext<AgentForm>();
  const isFormDirty = isDirty || Object.keys(dirtyFields).length > 0;

  return (
    <div
      className="bg-surface-primary/95 sticky bottom-0 z-10 border-t border-border-light px-6 py-3 backdrop-blur"
      data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.actionBar}
    >
      <div className="mx-auto flex max-w-4xl items-center justify-between">
        <span
          className={cn(
            'text-sm font-medium',
            isFormDirty ? 'text-text-primary' : 'text-text-secondary',
          )}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {isFormDirty
            ? localize('com_agents_builder_status_unsaved')
            : localize('com_agents_builder_status_saved')}
        </span>
        <div className="flex items-center gap-3">
          {isEditing && (
            <Button
              variant="outline"
              className="rounded-xl px-5 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isSaving || isFormDirty}
              onClick={onStartChat}
              title={isFormDirty ? localize('com_agents_builder_start_chat_disabled') : undefined}
            >
              <MessageSquare className="mr-2 h-4 w-4" />
              {localize('com_agents_start_chat')}
            </Button>
          )}
          <Button
            variant="submit"
            className="rounded-xl px-6 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || (isEditing && !isFormDirty)}
            onClick={onSave}
            title={
              isEditing && !isFormDirty && !isSaving ? localize('com_ui_no_changes') : undefined
            }
          >
            <Save className="mr-2 h-4 w-4" />
            {isEditing
              ? localize('com_agents_builder_save_changes')
              : localize('com_agents_builder_create_button')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function BuilderContextualActionBar({
  activeTab,
  ...props
}: Parameters<typeof BuilderActionBar>[0] & { activeTab: BuilderTab }) {
  const { activePanel } = useAgentPanelContext();

  if (activeTab === 'configure' && activePanel === Panel.actions) {
    return null;
  }

  return <BuilderActionBar {...props} />;
}

function BuilderPreviewRail() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const isFrench = lang.toLowerCase().startsWith('fr');
  const { data: categories = [] } = useGetAgentCategoriesQuery();
  const { watch } = useFormContext<AgentForm>();

  const currentValues = watch();
  const localizedName = isFrench
    ? currentValues.name_fr || currentValues.name_en || currentValues.name
    : currentValues.name_en || currentValues.name_fr || currentValues.name;
  const localizedDescription = isFrench
    ? currentValues.description_fr || currentValues.description_en || currentValues.description
    : currentValues.description_en || currentValues.description_fr || currentValues.description;
  const providerLabel =
    typeof currentValues.provider === 'string'
      ? currentValues.provider
      : (currentValues.provider?.label ?? currentValues.provider?.value ?? '');
  const modelLabel = [providerLabel, currentValues.model].filter(Boolean).join(' / ');
  const reasoningLabel =
    typeof currentValues.reasoning_effort === 'string'
      ? [
          localize(
            REASONING_EFFORT_LABEL_KEYS[currentValues.reasoning_effort as ReasoningEffort] ??
              currentValues.reasoning_effort,
          ),
          currentValues.allow_reasoning_effort_override === false
            ? localize('com_ui_locked')
            : localize('com_ui_editable'),
        ].join(' / ')
      : '';
  const categoryLabel =
    categories.find((category) => category.value === currentValues.category)?.label ??
    currentValues.category;
  const author = getContactDisplayName(currentValues.agent);
  const capabilities = [
    currentValues.execute_code && localize('com_agents_builder_capabilities_code'),
    currentValues.web_search && localize('com_agents_builder_capabilities_web'),
    currentValues.file_search && localize('com_agents_builder_knowledge_file_search'),
    currentValues.artifacts && localize('com_agents_builder_capabilities_artifacts'),
  ]
    .filter(Boolean)
    .join(', ');
  const selectedSkills = currentValues.skills ?? [];
  let skillsPreview = localize('com_ui_disabled');
  if (currentValues.skills_enabled === true) {
    skillsPreview =
      selectedSkills.length > 0
        ? localize('com_ui_x_selected', { 0: selectedSkills.length })
        : `${localize('com_ui_enabled')} / ${localize('com_ui_all_proper')}`;
  }
  const subagentIds = currentValues.subagents?.agent_ids ?? [];
  const subagentPreview =
    currentValues.subagents?.enabled === true
      ? [
          currentValues.subagents.allowSelf !== false
            ? localize('com_ui_agent_subagents_allow_self')
            : null,
          subagentIds.length > 0 ? localize('com_ui_x_selected', { 0: subagentIds.length }) : null,
        ]
          .filter(Boolean)
          .join(' / ') || localize('com_ui_enabled')
      : localize('com_ui_disabled');
  const handoffsPreview =
    (currentValues.edges ?? []).length > 0
      ? localize('com_ui_x_selected', { 0: currentValues.edges?.length ?? 0 })
      : localize('com_ui_none');
  const chainPreview =
    (currentValues.agent_ids ?? []).length > 0
      ? localize('com_ui_x_selected', { 0: currentValues.agent_ids?.length ?? 0 })
      : localize('com_ui_none');
  const previewGovernance = currentValues.agent?.governance?.status
    ? {
        status: currentValues.agent.governance.status,
        isOfficial: currentValues.agent.governance.isOfficial,
      }
    : undefined;
  const previewAgent = {
    name: localizedName ?? currentValues.agent?.name ?? '',
    category: currentValues.category ?? '',
    visualMode: currentValues.visualMode ?? 'category',
    iconKey: currentValues.iconKey,
    avatar: currentValues.avatar_preview || currentValues.agent?.avatar?.filepath,
    governance: previewGovernance,
  };

  return (
    <aside className="hidden h-full min-h-0 flex-col overflow-hidden border-l border-border-light bg-surface-secondary lg:flex">
      <div className="border-b border-border-light px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-text-tertiary">
          {localize('com_agents_builder_preview_title')}
        </p>
        <div className="mt-3 rounded-2xl border border-border-light bg-surface-primary p-4">
          <div className="mb-3 flex justify-center">
            {renderAgentAvatar(previewAgent, { size: 'lg', categories })}
          </div>
          <p className="text-center text-base font-semibold text-text-primary">
            {localizedName || localize('com_agents_builder_preview_not_configured')}
          </p>
          <p className="mt-1 text-center text-xs text-text-secondary">
            {localizedDescription || localize('com_agents_builder_preview_not_configured')}
          </p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-2">
        <PreviewField
          label={localize('com_agents_builder_preview_model')}
          value={modelLabel}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_agents_builder_preview_reasoning')}
          value={reasoningLabel}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_agents_builder_preview_category')}
          value={categoryLabel}
          placeholder={localize('com_agents_builder_preview_general_default')}
        />
        <PreviewField
          label={localize('com_agents_builder_preview_capabilities')}
          value={capabilities}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_ui_skills')}
          value={skillsPreview}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_ui_agent_subagents')}
          value={subagentPreview}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_ui_agent_handoffs')}
          value={handoffsPreview}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_ui_agent_chain')}
          value={chainPreview}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        <PreviewField
          label={localize('com_agents_builder_preview_instructions')}
          value={currentValues.instructions}
          placeholder={localize('com_agents_builder_preview_not_configured')}
        />
        {author != null && (
          <PreviewField
            label={localize('com_agents_created_by')}
            value={author}
            placeholder={localize('com_agents_builder_preview_not_configured')}
          />
        )}
      </div>
    </aside>
  );
}

function SyncAgentPanelState({ routeIdentity }: { routeIdentity: string }) {
  const agentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const stateIdentity = `${routeIdentity}:${agentId}`;
  const previousStateIdentityRef = useRef(stateIdentity);
  const { setAction, setActivePanel, setCurrentAgentId } = useAgentPanelContext();

  useEffect(() => {
    if (previousStateIdentityRef.current !== stateIdentity) {
      setAction(undefined);
      setActivePanel(Panel.builder);
      previousStateIdentityRef.current = stateIdentity;
    }
    setCurrentAgentId(agentId || undefined);
  }, [agentId, setAction, setActivePanel, setCurrentAgentId, stateIdentity]);

  return null;
}

function SyncAgentBuilderPanelState({ activeTab }: { activeTab: BuilderTab }) {
  const { activePanel, setAction, setActivePanel } = useAgentPanelContext();

  useEffect(() => {
    if (activeTab === 'configure' || activePanel !== Panel.actions) {
      return;
    }
    setAction(undefined);
    setActivePanel(Panel.builder);
  }, [activePanel, activeTab, setAction, setActivePanel]);

  return null;
}

export default function AgentBuilderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { agentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const isEditing = agentId != null;
  const activeTab = getTab(searchParams, isEditing);
  const [tourTabOverride, setTourTabOverride] = useState<BuilderTab | null>(null);
  const renderedTab = tourTabOverride ?? activeTab;
  /** Read inside `onSubmit` without making the tab a dependency of the callback. */
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const { isAuthenticated, roles, user } = useAuthContext();
  const { offerTour, setTourAvailability } = useOnboardingTour();
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig({
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const { data: endpointsConfig = {} } = useGetEndpointsQuery();
  const canCreateAgents = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.CREATE,
  });
  const normalizedUserRole = normalizeSystemRole(user?.role);
  const isCreatePermissionResolved =
    isAuthenticated && normalizedUserRole != null && roles?.[normalizedUserRole] != null;
  const { webSearchEnabled } = useAgentCapabilities(
    endpointsConfig[EModelEndpoint.agents]?.capabilities,
  );
  const { data: modelsByProvider = {}, isFetchedAfterMount } = useGetModelsQuery({
    refetchOnMount: 'always',
  });
  const methods = useForm<AgentForm>({
    defaultValues: getDefaultAgentFormValues(),
    mode: 'onChange',
  });
  useAgentBuilderFileCapabilities(methods);
  const [builderSelection, setBuilderSelection] = useState({
    provider: '',
    model: '',
  });
  const builderModelPickerVisible =
    startupConfig?.agentBuilder?.showModelPickerToAdmins === true &&
    user?.role === SystemRoles.ADMIN;
  const builderDefaults = startupConfig?.agentBuilder;
  const novaAdminUrl = getAdminCenterUrl(startupConfig);
  const adminAgentsUrl = novaAdminUrl ? `${novaAdminUrl}/d/admin/agents` : '';
  const translationConfigured =
    (builderDefaults?.translationProvider?.trim() ?? '') !== '' &&
    (builderDefaults?.translationModel?.trim() ?? '') !== '';
  const builderProviderKeys = useMemo(
    () => getBuilderProviderKeys(endpointsConfig, modelsByProvider),
    [endpointsConfig, modelsByProvider],
  );
  const builderModelsResolved = useMemo(
    () => hasResolvedBuilderModels(modelsByProvider, isFetchedAfterMount),
    [isFetchedAfterMount, modelsByProvider],
  );
  const {
    control,
    getValues,
    handleSubmit,
    reset,
    setValue,
    formState: { dirtyFields, isDirty },
  } = methods;
  const agentClassification = useWatch<AgentForm, 'dataClassification'>({
    control,
    name: 'dataClassification',
  });
  const isFormDirty = isDirty || Object.keys(dirtyFields).length > 0;
  /**
   * True once the create form has been seeded with defaults.
   *
   * Tracked separately from agent hydration because `/agents/new` and
   * `/agents/:agentId/edit` both render this component at the same position in
   * the tree, so React reuses the instance and the form does not remount when
   * moving between them. Each transition into the create route therefore has to
   * re-seed defaults, otherwise the previous agent's values (name, description,
   * instructions, subagents) leak into the new agent.
   */
  const hasSeededNewAgentFormRef = useRef(false);
  const hasOfferedAgentBuilderTourRef = useRef(false);
  const hydratedAgentSignatureRef = useRef<string | null>(null);
  const hydratedAgentIdRef = useRef<string | null>(null);
  const allowNextNavigationRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isNewAgentFormReady, setIsNewAgentFormReady] = useState(false);
  const [hasDescribeText, setHasDescribeText] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dismissedFollowUpKey, setDismissedFollowUpKey] = useState<string | null>(null);
  const [isActionDirty, setIsActionDirty] = useState(false);
  const hasBlockingTourSurface = hasBlockingAgentBuilderSurface();
  const [appliedSingleAgentPostCreate, setAppliedSingleAgentPostCreate] =
    useState<AppliedSingleAgentPostCreate | null>(null);
  const navigationState = location.state as AgentBuilderNavigationState | null;
  const postCreateFollowUpKey = `${location.pathname}:${JSON.stringify(
    navigationState?.agentBuilderPostCreateFollowUps ?? [],
  )}`;
  const postCreateFollowUps =
    dismissedFollowUpKey === postCreateFollowUpKey ||
    !Array.isArray(navigationState?.agentBuilderPostCreateFollowUps)
      ? []
      : navigationState.agentBuilderPostCreateFollowUps;
  const describeDataClassification = methods.watch('dataClassification') ?? 'unclassified';
  const {
    data: builderManifest,
    isLoading: isBuilderManifestLoading,
    isFetching: isBuilderManifestFetching,
    isError: hasBuilderManifestError,
  } = useAgentBuilderManifestQuery(describeDataClassification, {
    enabled: activeTab === 'describe' && !isEditing,
  });
  const governedBuilderModelsByProvider = useMemo(
    () =>
      Object.fromEntries(
        (builderManifest?.builder_models ?? []).map((entry) => [entry.provider, entry.models]),
      ),
    [builderManifest?.builder_models],
  );
  const governedBuilderProviderKeys = useMemo(
    () => (builderManifest?.builder_models ?? []).map((entry) => entry.provider),
    [builderManifest?.builder_models],
  );
  const selectionProviderKeys =
    builderManifest == null ? builderProviderKeys : governedBuilderProviderKeys;
  const selectionModelsByProvider =
    builderManifest == null ? modelsByProvider : governedBuilderModelsByProvider;
  const selectionModelsResolved = builderManifest != null || builderModelsResolved;
  const { mutateAsync: resolveDraftBundleMutation } = useResolveAgentDraftBundleMutation();
  const { mutateAsync: createAgentCluster, isLoading: isCreatingAgentCluster } =
    useCreateAgentClusterMutation();
  const describeChat = useAgentCreatorChat({
    provider: builderSelection.provider,
    model: builderSelection.model,
    dataClassification: describeDataClassification,
  });
  const resolveDraftBundle = useCallback(
    (bundle: Parameters<typeof resolveDraftBundleMutation>[0]) =>
      resolveDraftBundleMutation(bundle),
    [resolveDraftBundleMutation],
  );
  const {
    stagedConfig: describeStagedConfig,
    applyStagedConfig,
    discardStagedConfig,
    repairCatalogReference,
    restageResolution,
    resetStagedConfig,
  } = useConfigExtractor(
    describeChat.messages.map((message) => ({
      role: message.role as 'user' | 'assistant',
      content: message.content,
      isIncomplete: message.isIncomplete,
      agentPlan: message.agentPlan,
    })),
    {
      isStreaming: describeChat.isStreaming,
      selectedClassification: describeDataClassification,
      form: methods,
      resolveDraftBundle,
    },
  );
  const builderRouteIdentity = agentId ?? 'new';
  const previousBuilderRouteIdentityRef = useRef(builderRouteIdentity);
  const clearDescribeChat = describeChat.clearChat;

  useEffect(() => {
    if (previousBuilderRouteIdentityRef.current === builderRouteIdentity) {
      return;
    }
    previousBuilderRouteIdentityRef.current = builderRouteIdentity;
    hasOfferedAgentBuilderTourRef.current = false;
    setIsNewAgentFormReady(false);
    setHasDescribeText(false);
    setAppliedSingleAgentPostCreate(null);
    resetStagedConfig();
    void clearDescribeChat();
  }, [builderRouteIdentity, clearDescribeChat, resetStagedConfig]);
  const handleApplyStagedConfig = useCallback(async () => {
    const stagedConfig = describeStagedConfig;
    const didApply = await applyStagedConfig();
    if (!didApply || stagedConfig == null) {
      return false;
    }

    const { bundle } = stagedConfig.extracted;
    const rootDraft = bundle.drafts.find((draft) => draft.draft_key === bundle.root_draft_key);
    const isSingleAgent =
      rootDraft != null && bundle.drafts.length === 1 && bundle.relationships.length === 0;
    setAppliedSingleAgentPostCreate(
      isSingleAgent
        ? {
            ...rootDraft.post_create,
            draft_key: rootDraft.draft_key,
          }
        : null,
    );
    return true;
  }, [applyStagedConfig, describeStagedConfig]);
  const handleResetStagedConfig = useCallback(() => {
    resetStagedConfig();
  }, [resetStagedConfig]);
  const handleCreateAgentCluster = useCallback(async () => {
    const stagedConfig = describeStagedConfig;
    const bundle = stagedConfig?.extracted.bundle;
    const isTeamDraft =
      bundle != null && (bundle.drafts.length > 1 || bundle.relationships.length > 0);
    const isResolved =
      stagedConfig?.status === 'team_ready' &&
      stagedConfig?.resolution?.status === 'resolved' &&
      stagedConfig.resolution.resolved != null;
    if (bundle == null || !isTeamDraft || !isResolved) {
      return false;
    }

    try {
      const result = await createAgentCluster(bundle);
      showToast({
        message: localize('com_agents_builder_describe_cluster_created', {
          0: result.agents.length,
        }),
      });
      const agentNamesById = new Map(
        result.agents.map((agent) => [
          agent.id,
          agent.name_en?.trim() || agent.name?.trim() || agent.id,
        ]),
      );
      const agentBuilderPostCreateFollowUps = result.postCreateTasks.map((task) => ({
        ...task,
        agent_name: agentNamesById.get(task.agent_id) ?? task.draft_key,
      }));
      setAppliedSingleAgentPostCreate(null);
      allowNextNavigationRef.current = true;
      navigate(`/agents/${encodeURIComponent(result.rootAgent.id)}/edit?tab=visual`, {
        state: {
          agentBuilderPostCreateFollowUps,
        } satisfies AgentBuilderNavigationState,
      });
      return true;
    } catch (clusterError) {
      const refreshedResolution = getAgentBuilderClusterResolutionError(clusterError);
      const wasRestaged = refreshedResolution != null && restageResolution(refreshedResolution);
      showToast({
        message: wasRestaged
          ? localize('com_agents_builder_describe_cluster_resolution_changed')
          : localize('com_agents_builder_describe_cluster_failed'),
        status: 'error',
      });
      return false;
    }
  }, [createAgentCluster, describeStagedConfig, localize, navigate, restageResolution, showToast]);
  const uploadAvatarMutation = useUploadAgentAvatarMutation();
  const createMutation = useCreateAgentMutation();
  const updateMutation = useUpdateAgentMutation();
  const basicAgentQuery = useGetAgentByIdQuery(agentId, { enabled: isEditing });
  const {
    hasPermission,
    hasExplicitPermission,
    isAuthor,
    isLoading: permissionsLoading,
  } = useResourcePermissions(ResourceType.AGENT, basicAgentQuery.data?._id || '');
  const isAdmin = user?.role === SystemRoles.ADMIN;
  const basicAgent = basicAgentQuery.data;
  const currentUserId = getAuthUserId(user);
  const isCurrentAuthor =
    isAuthor || (Boolean(basicAgent?.author) && basicAgent?.author === currentUserId);
  const isAdminManagingUnownedAgent =
    isEditing && isAdmin && Boolean(basicAgent?.id) && !isCurrentAuthor;
  const canEdit = isAdminManagingUnownedAgent
    ? hasExplicitPermission(PermissionBits.EDIT)
    : hasPermission(PermissionBits.EDIT);
  const canManageAgentOwnership = isCurrentAuthor;
  const expandedAgentQuery = useGetExpandedAgentByIdQuery(agentId ?? '', {
    enabled: isEditing && canEdit && !permissionsLoading,
  });
  // Only the EDIT response can initialize a form that writes private configuration.
  const agentQuery = expandedAgentQuery;
  const canEditAgent = useMemo(
    () => !isEditing || (canEdit && !agentQuery.isError && agentQuery.data?.id === agentId),
    [agentId, agentQuery.data?.id, agentQuery.isError, canEdit, isEditing],
  );

  useEffect(() => {
    if (isEditing && canEditAgent && agentQuery.data != null) {
      const nextSignature = `${agentQuery.data.id ?? ''}:${agentQuery.data.version ?? ''}`;

      if (hydratedAgentSignatureRef.current === nextSignature) {
        return;
      }

      if (hydratedAgentIdRef.current === agentQuery.data.id && isFormDirty) {
        return;
      }

      reset(normalizeAgentForm(agentQuery.data));
      hydratedAgentSignatureRef.current = nextSignature;
      hydratedAgentIdRef.current = agentQuery.data.id ?? null;
      /** Loading an agent invalidates any previously seeded create form. */
      hasSeededNewAgentFormRef.current = false;
      setIsNewAgentFormReady(false);
      return;
    }

    if (isEditing || hasSeededNewAgentFormRef.current) {
      return;
    }

    /**
     * Only protect typing on a genuinely fresh mount, where a late
     * `startupConfig` would otherwise overwrite it. Arriving from an edit route
     * must always re-seed, even though that form is dirty.
     */
    if (hydratedAgentSignatureRef.current == null && Object.keys(dirtyFields).length > 0) {
      return;
    }

    reset(getNewAgentFormDefaults(startupConfig?.agentBuilder));
    hasSeededNewAgentFormRef.current = true;
    setIsNewAgentFormReady(true);
    /** Allow re-opening the same agent after this to hydrate again. */
    hydratedAgentSignatureRef.current = null;
    hydratedAgentIdRef.current = null;
  }, [
    agentQuery.data,
    canEditAgent,
    dirtyFields,
    isEditing,
    isFormDirty,
    reset,
    startupConfig?.agentBuilder,
  ]);

  useEffect(() => {
    const formIsReady = isEditing
      ? hydratedAgentIdRef.current === agentId
      : hasSeededNewAgentFormRef.current;
    if (!formIsReady || startupConfig == null) {
      return;
    }

    const webSearchAllowed =
      webSearchEnabled &&
      isToolAllowedForClassification({
        startupConfig,
        dataClassification: agentClassification,
        toolId: Tools.web_search,
      });
    const webSearchSelected = getValues('web_search') === true;

    if (!webSearchAllowed) {
      if (webSearchSelected) {
        setValue('web_search', false, {
          shouldDirty: isEditing || dirtyFields.web_search === true,
        });
      }
      return;
    }

    if (isEditing || dirtyFields.web_search || webSearchSelected) {
      return;
    }
    setValue('web_search', true, { shouldDirty: false });
  }, [
    agentClassification,
    agentId,
    dirtyFields.web_search,
    getValues,
    isEditing,
    setValue,
    startupConfig,
    webSearchEnabled,
  ]);

  useEffect(() => {
    if (isEditing) {
      return;
    }

    const builderProvider = startupConfig?.agentBuilder?.builderProvider ?? '';
    const builderModel = startupConfig?.agentBuilder?.builderModel ?? '';

    setBuilderSelection((current) =>
      current.provider === builderProvider && current.model === builderModel
        ? current
        : {
            provider: builderProvider,
            model: builderModel,
          },
    );
  }, [
    isEditing,
    startupConfig?.agentBuilder?.builderModel,
    startupConfig?.agentBuilder?.builderProvider,
  ]);

  useEffect(() => {
    if (isEditing || !selectionModelsResolved || builderDefaults == null) {
      return;
    }

    const preferredProvider = builderSelection.provider || builderDefaults.builderProvider || '';
    const preferredModel = builderSelection.model || builderDefaults.builderModel || '';
    const nextSelection = resolveBuilderModelSelection(
      preferredProvider,
      preferredModel,
      selectionProviderKeys,
      selectionModelsByProvider,
    );

    if (
      nextSelection.provider === builderSelection.provider &&
      nextSelection.model === builderSelection.model
    ) {
      return;
    }

    setBuilderSelection(nextSelection);
  }, [
    selectionModelsResolved,
    selectionProviderKeys,
    selectionModelsByProvider,
    builderSelection.model,
    builderSelection.provider,
    builderDefaults,
    isEditing,
  ]);

  useEffect(() => {
    if (isEditing || !hasSeededNewAgentFormRef.current) {
      return;
    }

    const runtimeProvider = startupConfig?.agentBuilder?.runtimeProvider?.trim();
    const runtimeModel = startupConfig?.agentBuilder?.runtimeModel?.trim();

    if (runtimeProvider && !dirtyFields.provider) {
      setValue('provider', createProviderOption(runtimeProvider), { shouldDirty: false });
    }
    if (runtimeModel && !dirtyFields.model) {
      setValue('model', runtimeModel, { shouldDirty: false });
    }
  }, [
    dirtyFields.model,
    dirtyFields.provider,
    isEditing,
    setValue,
    startupConfig?.agentBuilder?.runtimeModel,
    startupConfig?.agentBuilder?.runtimeProvider,
  ]);

  const setTab = useCallback(
    (tab: BuilderTab) => {
      if (isActionDirty && !window.confirm(localize('com_agents_builder_leave_unsaved_confirm'))) {
        return;
      }
      if (isActionDirty) {
        allowNextNavigationRef.current = true;
        setIsActionDirty(false);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', tab);
      setSearchParams(nextParams, { replace: true, state: location.state });
    },
    [isActionDirty, localize, location.state, searchParams, setSearchParams],
  );

  useEffect(() => {
    const applyTourTabRequest = (event: Event) => {
      const requestedTab = (event as CustomEvent<BuilderTab>).detail;
      if (BUILDER_TABS.includes(requestedTab) && activeTab !== requestedTab) {
        setTourTabOverride(requestedTab);
        setTab(requestedTab);
      }
    };

    window.addEventListener(AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT, applyTourTabRequest);
    return () =>
      window.removeEventListener(AGENT_BUILDER_TOUR_TAB_REQUEST_EVENT, applyTourTabRequest);
  }, [activeTab, setTab]);

  useEffect(() => {
    if (tourTabOverride === activeTab) {
      setTourTabOverride(null);
    }
  }, [activeTab, tourTabOverride]);

  const isAgentBuilderCreateRoute = matchesAgentBuilderCreateRoute(location);
  const agentBuilderTourOfferState = {
    routeMatches: isAgentBuilderCreateRoute,
    permissionResolved: isCreatePermissionResolved,
    canCreate: canCreateAgents,
    isFormReady: isNewAgentFormReady,
    hasDescribeText,
    hasDescribeMessages: describeChat.messages.length > 0,
    isStreaming: describeChat.isStreaming,
    hasDescribeError: (describeChat.error?.trim().length ?? 0) > 0,
    hasStagedDraft: describeStagedConfig != null,
    isFormDirty,
    isActionDirty,
    isSaving,
    isCreatingCluster: isCreatingAgentCluster,
    isPreviewOpen: previewOpen,
    hasBlockingSurface: hasBlockingTourSurface,
  };
  const isAgentBuilderTourReady = canOfferAgentBuilderTour(agentBuilderTourOfferState);
  const isAgentBuilderDraftPristine = canOfferAgentBuilderTour({
    ...agentBuilderTourOfferState,
    hasBlockingSurface: false,
  });

  useEffect(() => {
    if (!isAgentBuilderCreateRoute) {
      return;
    }

    let availability: { available: boolean; reasonKey?: string } = { available: true };
    if (!isCreatePermissionResolved || !canCreateAgents) {
      availability = {
        available: false,
        reasonKey: AGENT_BUILDER_TOUR_COPY_KEYS.unavailablePermission,
      };
    } else if (!isAgentBuilderDraftPristine) {
      availability = {
        available: false,
        reasonKey: AGENT_BUILDER_TOUR_COPY_KEYS.unavailableUnsaved,
      };
    }
    setTourAvailability(AGENT_BUILDER_TOUR_ID, availability);

    return () => setTourAvailability(AGENT_BUILDER_TOUR_ID, null);
  }, [
    canCreateAgents,
    isAgentBuilderCreateRoute,
    isAgentBuilderDraftPristine,
    isCreatePermissionResolved,
    setTourAvailability,
  ]);

  useEffect(() => {
    if (!isAgentBuilderTourReady || hasOfferedAgentBuilderTourRef.current) {
      return;
    }

    hasOfferedAgentBuilderTourRef.current = offerTour(AGENT_BUILDER_TOUR_ID);
  }, [isAgentBuilderTourReady, offerTour]);

  const handleAvatarUpload = useCallback(
    async (currentAgentId?: string | null) => {
      const visualMode = getValues('visualMode');
      const avatarActionState = getValues('avatar_action');
      const avatarFile = getValues('avatar_file');

      if (
        !currentAgentId ||
        visualMode !== 'image' ||
        avatarActionState !== 'upload' ||
        !avatarFile
      ) {
        return false;
      }

      return persistAvatarChanges({
        agentId: currentAgentId,
        visualMode,
        avatarActionState,
        avatarFile,
        uploadAvatar: uploadAvatarMutation.mutateAsync,
      });
    },
    [getValues, uploadAvatarMutation],
  );

  const onSubmit = useCallback(
    async (data: AgentForm) => {
      if (!canEditAgent) {
        return;
      }
      /**
       * Saving from the visual canvas keeps you on the canvas: navigating away
       * would discard the viewport and the expanded-node context the user just
       * built up. Configure and Describe keep their existing behaviour.
       */
      const shouldStayOnPage = activeTabRef.current === 'visual';
      const finishSave = () => {
        if (!shouldStayOnPage) {
          allowNextNavigationRef.current = true;
          navigate('/agents', { replace: true });
        }
      };
      const tools = buildAgentToolsPayload(data);
      const {
        payload: basePayload,
        provider,
        model,
      } = composeAgentUpdatePayload(data, agentId, lang);

      if (!basePayload.name) {
        showToast({
          message: localize('com_agents_missing_name'),
          status: 'error',
        });
        return;
      }

      setIsSaving(true);
      try {
        if (agentId) {
          if (data.avatar_action === 'upload' && isAvatarUploadOnlyDirty(dirtyFields)) {
            await handleAvatarUpload(agentId);
            reset(getValues());
            showToast({
              message: localize('com_agents_builder_agent_updated'),
            });
            finishSave();
            return;
          }

          await updateMutation.mutateAsync({
            agent_id: agentId,
            data: {
              ...basePayload,
              tools,
            },
          });

          await handleAvatarUpload(agentId);
          reset(getValues());
          showToast({
            message: localize('com_agents_builder_agent_updated'),
          });
          finishSave();
          return;
        }

        if (!provider || !model) {
          showToast({
            message: localize('com_agents_missing_provider_model'),
            status: 'error',
          });
          return;
        }

        const createdAgent = await createMutation.mutateAsync({
          ...basePayload,
          model,
          provider,
          tools,
        });

        await handleAvatarUpload(createdAgent.id);
        showToast({
          message: localize('com_agents_builder_agent_created'),
        });
        if (
          appliedSingleAgentPostCreate != null &&
          getPostCreateDetailCount(appliedSingleAgentPostCreate) > 0
        ) {
          const agentName =
            createdAgent.name_en?.trim() ||
            createdAgent.name?.trim() ||
            data.name_en?.trim() ||
            data.name?.trim() ||
            createdAgent.id;
          const agentBuilderPostCreateFollowUps: AgentBuilderPostCreateFollowUp[] = [
            {
              ...appliedSingleAgentPostCreate,
              agent_id: createdAgent.id,
              agent_name: agentName,
            },
          ];
          setAppliedSingleAgentPostCreate(null);
          allowNextNavigationRef.current = true;
          navigate(
            `/agents/${encodeURIComponent(createdAgent.id)}/edit?tab=${
              shouldStayOnPage ? 'visual' : 'configure'
            }`,
            {
              replace: true,
              state: {
                agentBuilderPostCreateFollowUps,
              } satisfies AgentBuilderNavigationState,
            },
          );
          return;
        }
        setAppliedSingleAgentPostCreate(null);
        allowNextNavigationRef.current = true;
        if (shouldStayOnPage) {
          navigate(`/agents/${encodeURIComponent(createdAgent.id)}/edit?tab=visual`, {
            replace: true,
          });
          return;
        }
        navigate('/agents', { replace: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : localize('com_ui_error');
        showToast({
          message,
          status: 'error',
        });
      } finally {
        setIsSaving(false);
      }
    },
    [
      agentId,
      appliedSingleAgentPostCreate,
      canEditAgent,
      createMutation,
      dirtyFields,
      getValues,
      handleAvatarUpload,
      lang,
      localize,
      navigate,
      reset,
      showToast,
      updateMutation,
    ],
  );

  const { confirmSave, stepLimitDialog } = useAgentStepLimitConfirmation(onSubmit);
  const handleSave = useCallback(() => {
    void handleSubmit(confirmSave)();
  }, [confirmSave, handleSubmit]);

  const handleStartChat = useCallback(() => {
    if (!agentId) {
      return;
    }

    navigate(getAgentChatPath(agentId));
  }, [agentId, navigate]);

  const hasUnsavedChanges = isFormDirty || isActionDirty;
  const unsavedChangesMessage = localize('com_agents_builder_leave_unsaved_confirm');
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (!hasUnsavedChanges) {
          return;
        }
        event.preventDefault();
        // Browsers ignore custom strings, but assigning returnValue triggers the native prompt.
        event.returnValue = '';
      },
      [hasUnsavedChanges],
    ),
  );
  unstable_usePrompt({
    message: unsavedChangesMessage,
    when: ({ currentLocation, nextLocation }) => {
      if (allowNextNavigationRef.current) {
        allowNextNavigationRef.current = false;
        return false;
      }
      if (!hasUnsavedChanges) {
        return false;
      }

      const routeChanged =
        currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.hash !== nextLocation.hash;
      const actionTabChanged = isActionDirty && currentLocation.search !== nextLocation.search;
      return routeChanged || actionTabChanged;
    },
  });

  const handleBackNavigation = useCallback(() => {
    if (hasUnsavedChanges && !window.confirm(unsavedChangesMessage)) {
      return;
    }
    allowNextNavigationRef.current = true;
    navigate('/agents');
  }, [hasUnsavedChanges, navigate, unsavedChangesMessage]);

  const handleReviewAgent = useCallback(
    (reviewAgentId: string) => {
      if (hasUnsavedChanges && !window.confirm(unsavedChangesMessage)) {
        return;
      }
      allowNextNavigationRef.current = true;
      navigate(`/agents/${encodeURIComponent(reviewAgentId)}/edit?tab=configure`, {
        state: location.state,
      });
    },
    [hasUnsavedChanges, location.state, navigate, unsavedChangesMessage],
  );

  if (
    isEditing &&
    (basicAgentQuery.isLoading || permissionsLoading || (canEdit && expandedAgentQuery.isLoading))
  ) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation">
        <BuilderLoadingSpinner />
      </div>
    );
  }

  if (isAdminManagingUnownedAgent && !canEdit) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">
            {localize('com_agents_admin_managed_title')}
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            {localize('com_agents_admin_managed_description')}
          </p>
          {adminAgentsUrl && (
            <Button
              className="mt-5"
              onClick={() => window.open(adminAgentsUrl, '_blank', 'noopener,noreferrer')}
            >
              {localize('com_agents_admin_managed_action')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (isEditing && canEdit && !canEditAgent) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation p-6">
        <div role="alert" className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">
            {localize('com_agents_error_title')}
          </h1>
          <p className="mt-2 text-sm text-text-secondary">{localize('com_agents_error_generic')}</p>
          <Button
            className="mt-5"
            disabled={agentQuery.isFetching}
            onClick={() => void agentQuery.refetch()}
          >
            {localize('com_ui_retry')}
          </Button>
        </div>
      </div>
    );
  }

  if (isEditing && !canEditAgent) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">
            {localize('com_agents_not_available')}
          </h1>
          <p className="mt-2 text-sm text-text-secondary">{localize('com_agents_no_access')}</p>
        </div>
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <AgentPanelProvider>
        {stepLimitDialog}
        <SyncAgentPanelState routeIdentity={builderRouteIdentity} />
        <SyncAgentBuilderPanelState activeTab={renderedTab} />
        <div
          className="flex h-full flex-col bg-presentation"
          data-agent-builder-tour-ready={isAgentBuilderDraftPristine ? 'true' : 'false'}
        >
          <BuilderHeader
            isEditing={isEditing}
            activeTab={renderedTab}
            onTabChange={setTab}
            onBack={handleBackNavigation}
            previewOpen={previewOpen}
            onTogglePreview={() => setPreviewOpen((prev) => !prev)}
          />
          {postCreateFollowUps.length > 0 && (
            <AgentBuilderPostCreateBanner
              followUps={postCreateFollowUps}
              currentAgentId={agentId}
              onDismiss={() => setDismissedFollowUpKey(postCreateFollowUpKey)}
              onReviewAgent={handleReviewAgent}
            />
          )}
          <div
            className={cn(
              'grid min-h-0 flex-1',
              previewOpen
                ? 'lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]'
                : 'grid-cols-1',
            )}
          >
            <div
              id={getBuilderPanelId(renderedTab)}
              role="tabpanel"
              aria-labelledby={getBuilderTabId(renderedTab)}
              className={cn(
                'relative min-h-0 overflow-x-hidden',
                renderedTab === 'visual' ? 'flex flex-col overflow-y-hidden' : 'overflow-y-auto',
              )}
            >
              {renderedTab === 'visual' ? (
                <div className="min-h-0 flex-1">
                  <Suspense
                    fallback={
                      <div className="flex h-full items-center justify-center">
                        <BuilderLoadingSpinner />
                      </div>
                    }
                  >
                    <VisualCanvasPane onSwitchTab={setTab} />
                  </Suspense>
                </div>
              ) : (
                <div className={renderedTab === 'describe' ? 'h-full' : ''}>
                  {renderedTab === 'describe' ? (
                    <DescribePane
                      messages={describeChat.messages}
                      sendMessage={describeChat.sendMessage}
                      stopGeneration={describeChat.stopGeneration}
                      isStreaming={describeChat.isStreaming}
                      error={describeChat.error}
                      clearChat={describeChat.clearChat}
                      stagedConfig={describeStagedConfig}
                      applyStagedConfig={handleApplyStagedConfig}
                      discardStagedConfig={discardStagedConfig}
                      resetStagedConfig={handleResetStagedConfig}
                      repairCatalogReference={repairCatalogReference}
                      onMoveToConfigure={() => setTab('configure')}
                      isCreatingAgentCluster={isCreatingAgentCluster}
                      onCreateAgentCluster={handleCreateAgentCluster}
                      isManifestLoading={isBuilderManifestLoading || isBuilderManifestFetching}
                      hasManifestError={hasBuilderManifestError}
                      builderModelPickerVisible={builderModelPickerVisible}
                      builderProviderModels={builderManifest?.builder_models}
                      builderProvider={builderSelection.provider}
                      builderModel={builderSelection.model}
                      onBuilderModelChange={setBuilderSelection}
                      onTextPresenceChange={setHasDescribeText}
                    />
                  ) : (
                    <BuilderConfigureContent
                      isEditing={isEditing}
                      canManageAgentOwnership={canManageAgentOwnership}
                      onGoToVisual={() => setTab('visual')}
                      translationConfigured={translationConfigured}
                      isDescribedDraftReady={
                        !isEditing && describeStagedConfig?.status === 'applied'
                      }
                      onActionDirtyChange={setIsActionDirty}
                    />
                  )}
                </div>
              )}
              {(renderedTab === 'configure' || renderedTab === 'visual') && (
                <BuilderContextualActionBar
                  activeTab={renderedTab}
                  isEditing={isEditing}
                  isSaving={isSaving}
                  onSave={handleSave}
                  onStartChat={handleStartChat}
                />
              )}
            </div>
            {previewOpen && <BuilderPreviewRail />}
          </div>
        </div>
      </AgentPanelProvider>
    </FormProvider>
  );
}
