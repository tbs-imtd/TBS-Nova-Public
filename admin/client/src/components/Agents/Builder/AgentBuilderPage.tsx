import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBeforeUnload, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import { useForm, FormProvider, useFormContext, useWatch, Controller } from 'react-hook-form';
import { AnimatePresence, motion } from 'framer-motion';
import { useSearchPrincipalsQuery } from 'librechat-data-provider/react-query';
import {
  ChevronDown,
  ChevronRight,
  ClipboardList,
  MessageSquare,
  PanelRight,
  RotateCcw,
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
  PermissionTypes,
  Permissions,
  PermissionBits,
  ReasoningEffort,
  ResourceType,
  SystemRoles,
  PrincipalType,
} from 'librechat-data-provider';
import type {
  Agent,
  ModelReasoningEffort,
  TPlugin,
  TPrincipalSearchResult,
} from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import {
  useCreateAgentMutation,
  useDeleteAgentMutation,
  useGetAgentByIdQuery,
  useGetAgentDeletePreviewQuery,
  useGetAgentFiles,
  useGetExpandedAgentByIdQuery,
  useGetAgentCategoriesQuery,
  useGetStartupConfig,
  useListSkillsQuery,
  useTransferAgentOwnershipMutation,
  useTranslateAgentMetadataMutation,
  useUpdateAgentMutation,
  useUploadAgentAvatarMutation,
} from '~/data-provider';
import { useAuthContext, useHasAccess, useLocalize, useResourcePermissions } from '~/hooks';
import { AgentPanelProvider, useAgentPanelContext, useFileMapContext } from '~/Providers';
import {
  buildAgentToolsPayload,
  cn,
  createProviderOption,
  getDefaultAgentFormValues,
  getDefaultAgentModelParameters,
  getContactDisplayName,
  processAgentOption,
  renderAgentAvatar,
  shouldShowProtectedBOption,
} from '~/utils';
import {
  composeAgentUpdatePayload,
  isAvatarUploadOnlyDirty,
  persistAvatarChanges,
} from '~/components/SidePanel/Agents/AgentPanel';
import AgentAvatar from '~/components/SidePanel/Agents/AgentAvatar';
import AgentCategorySelector from '~/components/SidePanel/Agents/AgentCategorySelector';
import Instructions from '~/components/SidePanel/Agents/Instructions';
import SearchForm from '~/components/SidePanel/Agents/Search/Form';
import AgentPageBackButton from '~/components/Agents/AgentPageBackButton';
import { getAgentChatPath } from '~/components/Agents/agentChat';
import FileSearch from '~/components/SidePanel/Agents/FileSearch';
import FileContext from '~/components/SidePanel/Agents/FileContext';
import Artifacts from '~/components/SidePanel/Agents/Artifacts';
import CodeForm from '~/components/SidePanel/Agents/Code/Form';
import MCPTools from '~/components/SidePanel/Agents/MCPTools';
import AgentTool from '~/components/SidePanel/Agents/AgentTool';
import AgentSubagents from '~/components/SidePanel/Agents/Advanced/AgentSubagents';
import PeoplePickerSearchItem from '~/components/Sharing/PeoplePicker/PeoplePickerSearchItem';
import { SearchPicker } from '~/components/Sharing/PeoplePicker/SearchPicker';
import { ToolSelectDialog, MCPToolSelectDialog } from '~/components/Tools';
import { SkillSelectDialog } from '~/components/Skills/dialogs';
import { SHOW_TOOLS_SECTION, SHOW_MCP_SECTION } from '~/components/SidePanel/Agents/featureFlags';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import { useAgentCreatorChat } from './ChatCreator/useAgentCreatorChat';
import type { ChatMessage } from './ChatCreator/useAgentCreatorChat';
import { extractAgentBuilderConfig, useConfigExtractor } from './ChatCreator/useConfigExtractor';
import StepModel from './Wizard/steps/StepModel';
import StepAdvanced from './Wizard/steps/StepAdvanced';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import { useVisibleTools } from '~/hooks/MCP/useVisibleTools';
import store from '~/store';

type BuilderTab = 'describe' | 'configure' | 'visual';

export type AgentBuilderVariant = 'default' | 'admin';

type AgentBuilderPageProps = {
  /** Hosts the builder inside Admin Center with admin permissions and admin navigation. */
  variant?: AgentBuilderVariant;
};

const VisualCanvasPane = lazy(() => import('./VisualCanvas/VisualCanvasPane'));
const ADMIN_AGENTS_PATH = '/d/admin/agents';
const APP_AGENTS_PATH = '/agents';

type AuthUserWithIdentifiers = {
  id?: string;
  _id?: string;
};

const getAuthUserId = (user: AuthUserWithIdentifiers | null | undefined) => user?.id ?? user?._id;

const pageVariants = {
  enter: { opacity: 0, y: 10 },
  center: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
};

function getTab(searchParams: URLSearchParams, isEditing: boolean): BuilderTab {
  const tab = searchParams.get('tab');
  if (tab === 'describe' && !isEditing) {
    return 'describe';
  }
  if (tab === 'visual' && isEditing) {
    return 'visual';
  }
  return 'configure';
}

function getBuilderPageTitle({
  isAdminVariant,
  isEditing,
  localize,
}: {
  isAdminVariant: boolean;
  isEditing: boolean;
  localize: ReturnType<typeof useLocalize>;
}): string {
  if (isAdminVariant) {
    return localize('com_ui_admin_agents_edit');
  }
  if (isEditing) {
    return localize('com_agents_builder_page_edit_title');
  }
  return localize('com_agents_builder_page_create_title');
}

function getNewAgentFormDefaults(
  builderDefaults?: {
    runtimeProvider?: string;
    runtimeModel?: string;
    runtimeReasoningEffort?: ModelReasoningEffort;
    runtimeAllowUserReasoningOverride?: boolean;
  } | null,
): AgentForm {
  const defaults = getDefaultAgentFormValues();
  const runtimeProvider = builderDefaults?.runtimeProvider?.trim();
  const runtimeModel = builderDefaults?.runtimeModel?.trim();

  if (runtimeProvider) {
    defaults.provider = createProviderOption(runtimeProvider);
  }
  if (runtimeModel) {
    defaults.model = runtimeModel;
  }
  if (builderDefaults?.runtimeReasoningEffort !== 'auto') {
    defaults.reasoning_effort = builderDefaults?.runtimeReasoningEffort;
  }
  if (builderDefaults?.runtimeAllowUserReasoningOverride != null) {
    defaults.allow_reasoning_effort_override = builderDefaults.runtimeAllowUserReasoningOverride;
  }

  return defaults;
}

function normalizeAgentForm(agentData: Partial<Agent>): AgentForm {
  const rawTools = agentData.tools ?? [];
  const hasExecuteCode = rawTools.includes('execute_code');
  const hasFileSearch = rawTools.includes('file_search');
  const hasWebSearch = rawTools.includes('web_search');
  const remainingTools = rawTools.filter(
    (toolId) => !['execute_code', 'file_search', 'web_search'].includes(toolId),
  );

  return {
    ...getDefaultAgentFormValues(),
    agent: agentData,
    id: agentData.id ?? '',
    name: agentData.name ?? agentData.name_en ?? agentData.name_fr ?? '',
    name_en: agentData.name_en ?? agentData.name ?? '',
    name_fr: agentData.name_fr ?? '',
    description:
      agentData.description ?? agentData.description_en ?? agentData.description_fr ?? '',
    description_en: agentData.description_en ?? agentData.description ?? '',
    description_fr: agentData.description_fr ?? '',
    instructions: agentData.instructions ?? '',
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
  isAdminVariant,
}: {
  isEditing: boolean;
  activeTab: BuilderTab;
  onTabChange: (tab: BuilderTab) => void;
  onBack: () => void;
  previewOpen: boolean;
  onTogglePreview: () => void;
  isAdminVariant: boolean;
}) {
  const localize = useLocalize();

  return (
    <div className="bg-surface-secondary/95 border-b border-border-light px-6 py-2 backdrop-blur">
      <div className="flex flex-wrap items-center gap-4">
        <AgentPageBackButton onClick={onBack} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold tracking-tight text-text-primary">
            {getBuilderPageTitle({ isAdminVariant, isEditing, localize })}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-border-light bg-surface-primary p-1">
            {!isAdminVariant && (
              <BuilderTabButton
                label={localize('com_agents_builder_tab_describe')}
                badge={localize('com_ui_beta')}
                active={activeTab === 'describe'}
                disabled={isEditing}
                disabledReason={localize('com_agents_builder_tab_describe_disabled_reason')}
                onClick={() => onTabChange('describe')}
              />
            )}
            <BuilderTabButton
              label={localize('com_agents_builder_tab_configure')}
              active={activeTab === 'configure'}
              onClick={() => onTabChange('configure')}
            />
            <BuilderTabButton
              label={localize('com_agents_builder_tab_visual')}
              active={activeTab === 'visual'}
              disabled={!isEditing}
              disabledReason={localize('com_agents_builder_tab_visual_disabled_reason')}
              onClick={() => onTabChange('visual')}
            />
          </div>
          {!isAdminVariant && (
            <Button
              variant="outline"
              size="icon"
              className={cn('hidden rounded-full lg:flex', previewOpen && 'bg-surface-active')}
              onClick={onTogglePreview}
              aria-label={localize('com_agents_builder_preview_title')}
            >
              <PanelRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function BuilderTabButton({
  active,
  badge,
  disabled = false,
  disabledReason,
  label,
  onClick,
}: {
  active: boolean;
  badge?: string;
  disabled?: boolean;
  disabledReason?: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={disabled ? disabledReason : undefined}
      aria-disabled={disabled || undefined}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors',
        active
          ? 'bg-surface-submit text-white'
          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
        disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent hover:text-text-secondary',
      )}
    >
      {label}
      {badge != null && badge.length > 0 && (
        <span
          className={cn(
            'rounded-sm px-1 py-px text-[9px] font-medium uppercase leading-none tracking-wider opacity-70',
            active ? 'bg-white/15 text-white/90' : 'bg-text-secondary/10 text-text-tertiary',
          )}
        >
          {badge}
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
  variant = 'default',
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  collapsible?: boolean;
  defaultExpanded?: boolean;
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
            <h2 className="text-base font-semibold text-text-primary">{title}</h2>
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
          <h2 className="text-base font-semibold text-text-primary">{title}</h2>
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
  const { data: startupConfig } = useGetStartupConfig();
  const agentData = watch('agent');
  const avatarProp = typeof agentData === 'string' ? null : (agentData?.avatar ?? null);
  const nameEnValue = watch('name_en') ?? '';
  const nameFrValue = watch('name_fr') ?? '';
  const descriptionEnValue = watch('description_en') ?? '';
  const descriptionFrValue = watch('description_fr') ?? '';
  const dataClassificationValue = watch('dataClassification') ?? 'unclassified';
  const showProtectedBOption = shouldShowProtectedBOption(startupConfig, dataClassificationValue);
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
              <p className="text-xs text-red-500">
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
            <label className="text-sm font-medium text-text-primary" htmlFor="dataClassification">
              {localize('com_ui_classification_label')}
            </label>
            <select
              id="dataClassification"
              {...register('dataClassification')}
              className="w-full rounded-xl border border-border-medium bg-surface-primary px-3 py-2.5 text-sm text-text-primary outline-none transition focus:border-gc-navy"
            >
              <option value="unclassified">{localize('com_ui_classification_unclassified')}</option>
              {showProtectedBOption ? (
                <option value="protected_b">{localize('com_ui_classification_protected_b')}</option>
              ) : null}
            </select>
          </div>
        </div>
      </div>
    </Section>
  );
}

function useBuilderAgentFiles(agentId: string) {
  const fileMap = useFileMapContext();
  const { watch } = useFormContext<AgentForm>();
  const agent = watch('agent');
  const { data: agentFiles = [] } = useGetAgentFiles(agentId);

  const mergedFileMap = useMemo(() => {
    const nextFileMap = { ...fileMap };
    for (const file of agentFiles) {
      if (file.file_id) {
        nextFileMap[file.file_id] = file;
      }
    }
    return nextFileMap;
  }, [agentFiles, fileMap]);

  const resolveFiles = useCallback(
    (type: 'context_files' | 'knowledge_files' | 'code_files') => {
      if (typeof agent === 'string' || agent?.id !== agentId) {
        return [];
      }

      if (agent[type] != null) {
        return agent[type];
      }

      const processed = processAgentOption({
        agent,
        fileMap: mergedFileMap,
      });

      return processed[type] ?? [];
    },
    [agent, agentId, mergedFileMap],
  );

  return {
    contextFiles: resolveFiles('context_files'),
    knowledgeFiles: resolveFiles('knowledge_files'),
    codeFiles: resolveFiles('code_files'),
  };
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
  const { regularTools, mcpServersMap, availableMCPServers, agentsConfig } = useAgentPanelContext();
  const [showToolDialog, setShowToolDialog] = useState(false);
  const [showMcpDialog, setShowMcpDialog] = useState(false);
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });
  const { toolIds, mcpServerNames } = useVisibleTools(tools, regularTools, mcpServersMap);
  const { toolsEnabled, actionsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);
  const localize = useLocalize();

  const showToolsBlock = SHOW_TOOLS_SECTION && toolsEnabled;
  const showMcpBlock =
    SHOW_MCP_SECTION && availableMCPServers != null && availableMCPServers.length > 0;

  if (!showToolsBlock && !showMcpBlock) {
    return null;
  }

  return (
    <Section
      title={localize('com_agents_builder_tools_title')}
      description={localize('com_agents_builder_tools_desc')}
    >
      <div className="space-y-5">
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
        {!actionsEnabled && !showToolsBlock && (
          <p className="text-sm text-text-secondary">
            {localize('com_agents_builder_tools_empty')}
          </p>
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
    <section className="mb-6 rounded-2xl border border-border-light bg-surface-secondary p-4">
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
}: {
  isEditing: boolean;
  canManageAgentOwnership: boolean;
  onGoToVisual?: () => void;
  translationConfigured: boolean;
}) {
  const agentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const localize = useLocalize();

  return (
    <div className="mx-auto w-full max-w-4xl px-6 pb-4 pt-6">
      <ValidationSummary />
      <BuilderCapabilitySummary />
      <IdentitySection translationConfigured={translationConfigured} />
      <Section
        title={localize('com_agents_builder_instructions_heading')}
        description={localize('com_agents_builder_instructions_desc')}
      >
        <Instructions />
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
        <StepAdvanced
          showHeader={false}
          showSubagents={false}
          onGoToVisual={isEditing ? onGoToVisual : undefined}
        />
      </Section>
      {isEditing && agentId && canManageAgentOwnership && <AgentDangerZone agentId={agentId} />}
    </div>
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
        message: error.message || localize('com_ui_error'),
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
        message: error.message || localize('com_ui_agent_delete_error'),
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
                    <p className="text-sm text-text-secondary">{localize('com_ui_loading')}</p>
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
  isStreaming,
  error,
  clearChat,
  onMoveToConfigure,
  builderProvider,
  builderModel,
}: {
  messages: ChatMessage[];
  sendMessage: (text: string) => Promise<boolean>;
  isStreaming: boolean;
  error: string | null;
  clearChat: () => void;
  onMoveToConfigure: () => void;
  builderProvider: string;
  builderModel: string;
}) {
  const localize = useLocalize();
  const [inputValue, setInputValue] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    if (!inputValue.trim() || isStreaming) {
      return;
    }

    const text = inputValue.trim();
    const sent = await sendMessage(text);
    if (sent) {
      setInputValue('');
    }
  };

  const hasMessages = messages.length > 0;
  const builderReady = builderProvider.trim().length > 0 && builderModel.trim().length > 0;
  const promptStarters = [
    {
      title: localize('com_agents_builder_describe_starter_policy_title'),
      body: localize('com_agents_builder_describe_starter_policy_body'),
      prompt: localize('com_agents_builder_describe_starter_policy_prompt'),
    },
    {
      title: localize('com_agents_builder_describe_starter_research_title'),
      body: localize('com_agents_builder_describe_starter_research_body'),
      prompt: localize('com_agents_builder_describe_starter_research_prompt'),
    },
    {
      title: localize('com_agents_builder_describe_starter_ops_title'),
      body: localize('com_agents_builder_describe_starter_ops_body'),
      prompt: localize('com_agents_builder_describe_starter_ops_prompt'),
    },
  ];

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-6 pb-6 pt-8">
      <div className="mb-4 flex items-center justify-end gap-4">
        <div className="flex items-center gap-2">
          {hasMessages && (
            <Button variant="outline" size="icon" className="rounded-full" onClick={clearChat}>
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
          <Button variant="outline" className="rounded-full" onClick={onMoveToConfigure}>
            {localize('com_agents_builder_describe_review')}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col justify-center">
        {!hasMessages ? (
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary">
              {localize('com_agents_builder_page_describe_title')}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-text-secondary">
              {localize('com_agents_builder_page_describe_desc')}
            </p>
            <div className="mx-auto mt-6 grid max-w-2xl gap-3 text-left sm:grid-cols-3">
              {promptStarters.map((starter) => (
                <button
                  type="button"
                  key={starter.title}
                  className="rounded-2xl border border-border-light bg-surface-primary p-4 text-left shadow-sm transition hover:border-border-medium hover:bg-surface-secondary"
                  onClick={() => setInputValue(starter.prompt)}
                >
                  <span className="text-sm font-semibold text-text-primary">{starter.title}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-text-secondary">
                    {starter.body}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pb-4">
            {messages.map((message) => {
              const isUser = message.role === 'user';
              const extractedConfig = !isUser ? extractAgentBuilderConfig(message.content) : null;
              const renderedContent = extractedConfig
                ? stripAgentBuilderJson(message.content, extractedConfig.json)
                : message.content;

              return (
                <div
                  key={message.id}
                  className={cn('flex', isUser ? 'justify-end' : 'justify-start')}
                >
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed',
                      isUser
                        ? 'bg-surface-submit text-white'
                        : 'bg-surface-secondary text-text-primary',
                    )}
                  >
                    {isUser ? (
                      message.content
                    ) : (
                      <div className="space-y-3">
                        {extractedConfig != null && (
                          <AgentBuilderDraftCard config={extractedConfig.parsed} />
                        )}
                        {renderedContent.length > 0 && (
                          <div className="markdown prose message-content dark:prose-invert light max-w-none break-words text-current">
                            <MarkdownLite content={renderedContent} codeExecution={false} />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {isStreaming && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-surface-secondary px-4 py-2.5 text-sm text-text-secondary">
                  {localize('com_ui_loading')}
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border-medium bg-surface-primary p-3 shadow-sm">
        <div className="flex items-end gap-3">
          <Textarea
            rows={1}
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder={localize('com_agents_builder_chat_placeholder')}
            className="min-h-[48px] flex-1 resize-none border-0 bg-transparent text-sm shadow-none focus:ring-0"
          />
          <Button
            variant="submit"
            size="icon"
            className="h-10 w-10 shrink-0 rounded-full"
            disabled={!inputValue.trim() || isStreaming || !builderReady}
            onClick={() => void handleSend()}
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
        {error != null && error.length > 0 && <p className="mt-2 text-sm text-red-500">{error}</p>}
      </div>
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

function getDraftStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === 'string');
}

function getDraftSubagentsPreview(
  config: Record<string, unknown>,
  localize: ReturnType<typeof useLocalize>,
): string {
  if (!config.subagents || typeof config.subagents !== 'object') {
    return localize('com_agents_builder_review_none_enabled');
  }

  const subagents = config.subagents as {
    enabled?: unknown;
    allowSelf?: unknown;
    agent_ids?: unknown;
  };
  if (subagents.enabled !== true) {
    return localize('com_ui_disabled');
  }

  const agentIds = getDraftStringArray(subagents.agent_ids);
  const labels = [
    subagents.allowSelf !== false ? localize('com_ui_agent_subagents_allow_self') : null,
    agentIds.length > 0 ? localize('com_ui_x_selected', { 0: agentIds.length }) : null,
  ].filter((value): value is string => value != null);

  return labels.length > 0 ? labels.join(' / ') : localize('com_ui_enabled');
}

function AgentBuilderDraftCard({ config }: { config: Record<string, unknown> }) {
  const localize = useLocalize();
  const englishName = typeof config.name_en === 'string' ? config.name_en : '';
  const frenchName = typeof config.name_fr === 'string' ? config.name_fr : '';
  const englishDescription = typeof config.description_en === 'string' ? config.description_en : '';
  const frenchDescription = typeof config.description_fr === 'string' ? config.description_fr : '';
  const instructions = typeof config.instructions === 'string' ? config.instructions : '';
  const category = typeof config.category === 'string' ? config.category : '';
  const capabilities = [
    config.execute_code === true ? localize('com_agents_builder_capabilities_code') : null,
    config.web_search === true ? localize('com_agents_builder_capabilities_web') : null,
    config.file_search === true ? localize('com_agents_builder_knowledge_file_search') : null,
    config.artifacts === true ? localize('com_agents_builder_capabilities_artifacts') : null,
  ].filter((value): value is string => value != null);
  const draftSkills = getDraftStringArray(config.skills);
  let skillsPreview = localize('com_ui_disabled');
  if (config.skills_enabled === true) {
    skillsPreview =
      draftSkills.length > 0
        ? localize('com_ui_x_selected', { 0: draftSkills.length })
        : `${localize('com_ui_enabled')} / ${localize('com_ui_all_proper')}`;
  }
  const subagentsPreview = getDraftSubagentsPreview(config, localize);

  return (
    <div
      className="rounded-2xl border border-border-light bg-surface-primary p-4"
      data-testid="agent-builder-draft-card"
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold text-text-primary">
          {localize('com_agents_builder_describe_draft_title')}
        </p>
        <p className="text-sm text-text-secondary">
          {localize('com_agents_builder_describe_draft_desc')}
        </p>
      </div>

      <div className="mt-4 space-y-4">
        <DraftDetail
          label={localize('com_agents_builder_identity_name_en')}
          value={englishName}
          testId="agent-builder-draft-name-en"
        />
        <DraftDetail
          label={localize('com_agents_builder_identity_name_fr')}
          value={frenchName}
          testId="agent-builder-draft-name-fr"
        />
        <DraftDetail
          label={localize('com_agents_builder_identity_description_en')}
          value={englishDescription}
          testId="agent-builder-draft-description-en"
        />
        <DraftDetail
          label={localize('com_agents_builder_identity_description_fr')}
          value={frenchDescription}
          testId="agent-builder-draft-description-fr"
        />
        <DraftDetail
          label={localize('com_agents_builder_preview_category')}
          value={category}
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
          label={localize('com_agents_builder_describe_draft_behavior')}
          value={instructions}
          testId="agent-builder-draft-instructions"
          multiline
        />
      </div>
    </div>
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
  isAdminVariant,
}: {
  isEditing: boolean;
  isSaving: boolean;
  onSave: () => void;
  onStartChat: () => void;
  isAdminVariant: boolean;
}) {
  const localize = useLocalize();
  const {
    formState: { isDirty },
  } = useFormContext<AgentForm>();

  return (
    <div className="bg-surface-primary/95 sticky bottom-0 z-10 border-t border-border-light px-6 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between">
        <span
          className={cn(
            'text-sm font-medium',
            isDirty ? 'text-text-primary' : 'text-text-secondary',
          )}
        >
          {isDirty
            ? localize('com_agents_builder_status_unsaved')
            : localize('com_agents_builder_status_saved')}
        </span>
        <div className="flex items-center gap-3">
          {isEditing && !isAdminVariant && (
            <Button
              variant="outline"
              className="rounded-xl px-5 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isSaving || isDirty}
              onClick={onStartChat}
              title={isDirty ? localize('com_agents_builder_start_chat_disabled') : undefined}
            >
              <MessageSquare className="mr-2 h-4 w-4" />
              {localize('com_agents_start_chat')}
            </Button>
          )}
          <Button
            variant="submit"
            className="rounded-xl px-6 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || (isEditing && !isDirty)}
            onClick={onSave}
            title={isEditing && !isDirty && !isSaving ? localize('com_ui_no_changes') : undefined}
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
  const reasoningEffortLabelMap: Record<ReasoningEffort, string> = {
    [ReasoningEffort.unset]: localize('com_ui_auto'),
    [ReasoningEffort.none]: localize('com_ui_none'),
    [ReasoningEffort.minimal]: localize('com_ui_minimal'),
    [ReasoningEffort.low]: localize('com_ui_low'),
    [ReasoningEffort.medium]: localize('com_ui_medium'),
    [ReasoningEffort.high]: localize('com_ui_high'),
    [ReasoningEffort.xhigh]: localize('com_ui_xhigh'),
  };
  const reasoningLabel =
    typeof currentValues.reasoning_effort === 'string'
      ? [
          reasoningEffortLabelMap[currentValues.reasoning_effort as ReasoningEffort] ??
            currentValues.reasoning_effort,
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
  const previewAgent = {
    ...(currentValues.agent ?? {}),
    name: localizedName ?? currentValues.agent?.name ?? '',
    category: currentValues.category,
    visualMode: currentValues.visualMode,
    iconKey: currentValues.iconKey,
    avatar: currentValues.avatar_preview || currentValues.agent?.avatar,
  };

  return (
    <aside className="hidden h-full flex-col border-l border-border-light bg-surface-secondary lg:flex">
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

function SyncAgentPanelState() {
  const agentId = useWatch<AgentForm, 'id'>({ name: 'id' }) ?? '';
  const { setCurrentAgentId } = useAgentPanelContext();

  useEffect(() => {
    setCurrentAgentId(agentId || undefined);
  }, [agentId, setCurrentAgentId]);

  return null;
}

function SyncDescribeConfig({ messages }: { messages: ChatMessage[] }) {
  useConfigExtractor(
    messages.map((message) => ({
      role: message.role as 'user' | 'assistant',
      content: message.content,
    })),
  );

  return null;
}

export default function AgentBuilderPage({ variant = 'default' }: AgentBuilderPageProps) {
  const navigate = useNavigate();
  const { agentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdminVariant = variant === 'admin';
  const agentsListPath = isAdminVariant ? ADMIN_AGENTS_PATH : APP_AGENTS_PATH;
  const isEditing = agentId != null;
  const activeTab = getTab(searchParams, isEditing);
  const { user } = useAuthContext();
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig({
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const methods = useForm<AgentForm>({
    defaultValues: getDefaultAgentFormValues(),
    mode: 'onChange',
  });
  const builderDefaults = startupConfig?.agentBuilder;
  const builderProvider = builderDefaults?.builderProvider ?? '';
  const builderModel = builderDefaults?.builderModel ?? '';
  const translationConfigured =
    (builderDefaults?.translationProvider?.trim() ?? '') !== '' &&
    (builderDefaults?.translationModel?.trim() ?? '') !== '';
  const {
    getValues,
    handleSubmit,
    reset,
    setValue,
    formState: { dirtyFields, isDirty },
  } = methods;
  const hasInitializedNewDefaultsRef = useRef(false);
  const hydratedAgentSignatureRef = useRef<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const describeChat = useAgentCreatorChat({
    provider: builderProvider,
    model: builderModel,
  });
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
  /** Admin Center always edits with elevated privileges; the app builder still requires an explicit ACL grant. */
  const canEdit =
    (isAdminVariant && isAdmin) ||
    (isAdminManagingUnownedAgent
      ? hasExplicitPermission(PermissionBits.EDIT)
      : hasPermission(PermissionBits.EDIT));
  const canManageAgentOwnership = isCurrentAuthor || (isAdminVariant && isAdmin);
  const expandedAgentQuery = useGetExpandedAgentByIdQuery(agentId ?? '', {
    enabled: isEditing && canEdit && !permissionsLoading,
  });
  const agentQuery = canEdit && expandedAgentQuery.data ? expandedAgentQuery : basicAgentQuery;

  useEffect(() => {
    if (isEditing && agentQuery.data != null) {
      const nextSignature = `${agentQuery.data.id ?? ''}:${agentQuery.data.version ?? ''}`;

      if (hydratedAgentSignatureRef.current === nextSignature) {
        return;
      }

      if (hydratedAgentSignatureRef.current != null && isDirty) {
        return;
      }

      reset(normalizeAgentForm(agentQuery.data));
      hydratedAgentSignatureRef.current = nextSignature;
      hasInitializedNewDefaultsRef.current = true;
      return;
    }

    if (isEditing || hasInitializedNewDefaultsRef.current) {
      return;
    }

    if (Object.keys(dirtyFields).length > 0) {
      return;
    }

    reset(getNewAgentFormDefaults(startupConfig?.agentBuilder));
    hasInitializedNewDefaultsRef.current = true;
  }, [agentQuery.data, dirtyFields, isDirty, isEditing, reset, startupConfig?.agentBuilder]);

  useEffect(() => {
    if (isEditing || !hasInitializedNewDefaultsRef.current) {
      return;
    }

    const runtimeProvider = startupConfig?.agentBuilder?.runtimeProvider?.trim();
    const runtimeModel = startupConfig?.agentBuilder?.runtimeModel?.trim();
    const runtimeReasoningEffort = startupConfig?.agentBuilder?.runtimeReasoningEffort;
    const runtimeAllowUserReasoningOverride =
      startupConfig?.agentBuilder?.runtimeAllowUserReasoningOverride;

    if (runtimeProvider && !dirtyFields.provider) {
      setValue('provider', createProviderOption(runtimeProvider), { shouldDirty: false });
    }
    if (runtimeModel && !dirtyFields.model) {
      setValue('model', runtimeModel, { shouldDirty: false });
    }
    if (!dirtyFields.reasoning_effort) {
      setValue(
        'reasoning_effort',
        runtimeReasoningEffort === 'auto' ? undefined : runtimeReasoningEffort,
        { shouldDirty: false },
      );
    }
    if (runtimeAllowUserReasoningOverride != null && !dirtyFields.allow_reasoning_effort_override) {
      setValue('allow_reasoning_effort_override', runtimeAllowUserReasoningOverride, {
        shouldDirty: false,
      });
    }
  }, [
    dirtyFields.allow_reasoning_effort_override,
    dirtyFields.model,
    dirtyFields.provider,
    dirtyFields.reasoning_effort,
    isEditing,
    setValue,
    startupConfig?.agentBuilder?.runtimeModel,
    startupConfig?.agentBuilder?.runtimeProvider,
    startupConfig?.agentBuilder?.runtimeReasoningEffort,
    startupConfig?.agentBuilder?.runtimeAllowUserReasoningOverride,
  ]);

  const setTab = useCallback(
    (tab: BuilderTab) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('tab', tab);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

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
            navigate(agentsListPath, { replace: true });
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
          navigate(agentsListPath, { replace: true });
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
        navigate(agentsListPath, { replace: true });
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
      agentsListPath,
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

  const canEditAgent = useMemo(() => {
    if (!isEditing || !agentQuery.data?.id) {
      return true;
    }

    return canEdit;
  }, [agentQuery.data?.id, canEdit, isEditing]);

  const handleSave = useCallback(() => {
    void handleSubmit(onSubmit)();
  }, [handleSubmit, onSubmit]);

  const handleStartChat = useCallback(() => {
    if (!agentId) {
      return;
    }

    navigate(getAgentChatPath(agentId));
  }, [agentId, navigate]);

  const isFormDirty = methods.formState.isDirty;
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (!isFormDirty) {
          return;
        }
        event.preventDefault();
        // Browsers ignore custom strings, but assigning returnValue triggers the native prompt.
        event.returnValue = '';
      },
      [isFormDirty],
    ),
  );

  const handleBackNavigation = useCallback(() => {
    if (isFormDirty && !window.confirm(localize('com_agents_builder_leave_unsaved_confirm'))) {
      return;
    }
    navigate(agentsListPath);
  }, [agentsListPath, isFormDirty, localize, navigate]);

  if (isEditing && (basicAgentQuery.isLoading || permissionsLoading)) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border-medium border-t-text-primary" />
      </div>
    );
  }

  if (!isAdminVariant && isAdminManagingUnownedAgent && !canEdit) {
    return (
      <div className="flex h-full items-center justify-center bg-presentation p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">
            {localize('com_agents_admin_managed_title')}
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            {localize('com_agents_admin_managed_description')}
          </p>
          <Button className="mt-5" onClick={() => navigate(ADMIN_AGENTS_PATH)}>
            {localize('com_agents_admin_managed_action')}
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
        <SyncDescribeConfig messages={describeChat.messages} />
        <SyncAgentPanelState />
        <div
          className={cn(
            'flex flex-col bg-presentation',
            isAdminVariant ? 'min-h-[calc(100vh-8rem)]' : 'h-full',
          )}
        >
          <BuilderHeader
            isEditing={isEditing}
            activeTab={activeTab}
            onTabChange={setTab}
            onBack={handleBackNavigation}
            previewOpen={previewOpen}
            onTogglePreview={() => setPreviewOpen((prev) => !prev)}
            isAdminVariant={isAdminVariant}
          />
          <div
            className={cn(
              'grid min-h-0 flex-1',
              !isAdminVariant && previewOpen
                ? 'lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]'
                : 'grid-cols-1',
            )}
          >
            <main className="relative min-h-0 overflow-y-auto overflow-x-hidden">
              {activeTab === 'visual' ? (
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center">
                      <div className="h-8 w-8 animate-spin rounded-full border-2 border-border-medium border-t-text-primary" />
                    </div>
                  }
                >
                  <VisualCanvasPane onSwitchTab={setTab} />
                </Suspense>
              ) : (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    variants={pageVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className={activeTab === 'describe' ? 'h-full' : ''}
                  >
                    {activeTab === 'describe' && !isAdminVariant ? (
                      <DescribePane
                        messages={describeChat.messages}
                        sendMessage={describeChat.sendMessage}
                        isStreaming={describeChat.isStreaming}
                        error={describeChat.error}
                        clearChat={describeChat.clearChat}
                        onMoveToConfigure={() => setTab('configure')}
                        builderProvider={builderProvider}
                        builderModel={builderModel}
                      />
                    ) : (
                      <ConfigurePane
                        isEditing={isEditing}
                        canManageAgentOwnership={canManageAgentOwnership}
                        onGoToVisual={() => setTab('visual')}
                        translationConfigured={translationConfigured}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              )}
              {(activeTab === 'configure' || activeTab === 'visual') && (
                <BuilderActionBar
                  isEditing={isEditing}
                  isSaving={isSaving}
                  onSave={handleSave}
                  onStartChat={handleStartChat}
                  isAdminVariant={isAdminVariant}
                />
              )}
            </main>
            {!isAdminVariant && previewOpen && <BuilderPreviewRail />}
          </div>
        </div>
      </AgentPanelProvider>
    </FormProvider>
  );
}
