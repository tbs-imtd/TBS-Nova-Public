import React, { useMemo, useEffect, useCallback, useRef, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { Plus, Sparkles, Settings2 } from 'lucide-react';
import { Button, useToastContext } from '@librechat/client';
import { useWatch, useForm, FormProvider } from 'react-hook-form';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import {
  SystemRoles,
  ResourceType,
  EModelEndpoint,
  PermissionBits,
  isAssistantsEndpoint,
  normalizeAgentMaxOutputTokens,
} from 'librechat-data-provider';
import type { FieldNamesMarkedBoolean } from 'react-hook-form';
import type { Agent } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks/useLocalize';
import type { AgentForm } from '~/common';
import {
  buildAgentToolsPayload,
  createProviderOption,
  filterToolsForClassification,
  getDefaultAgentFormValues,
  isClassificationEnabled,
  normalizeAgentModelSelectionForClassification,
  resolveAgentProviderValue,
} from '~/utils';
import {
  useCreateAgentMutation,
  useUpdateAgentMutation,
  useGetAgentByIdQuery,
  useGetExpandedAgentByIdQuery,
  useGetStartupConfig,
  useUploadAgentAvatarMutation,
} from '~/data-provider';
import useAgentBuilderFileCapabilities from '~/hooks/Agents/useAgentBuilderFileCapabilities';
import useAgentStepLimitConfirmation from '~/hooks/Agents/useAgentStepLimitConfirmation';
import { useResourcePermissions } from '~/hooks/useResourcePermissions';
import { useSelectAgent, useLocalize, useAuthContext } from '~/hooks';
import { useAgentPanelContext } from '~/Providers/AgentPanelContext';
import { useAgentBuilderState } from '~/components/Agents/Builder';
import { BuilderMode, Panel, isEphemeralAgent } from '~/common';
import AgentPanelSkeleton from './AgentPanelSkeleton';
import AdvancedPanel from './Advanced/AdvancedPanel';
import AgentConfig from './AgentConfig';
import AgentSelect from './AgentSelect';
import AgentFooter from './AgentFooter';
import ModelPanel from './ModelPanel';
import store from '~/store';

/* Helpers */
function getUpdateToastMessage(
  noVersionChange: boolean,
  avatarActionState: AgentForm['avatar_action'],
  name: string | null | undefined,
  localize: (key: TranslationKeys, vars?: Record<string, unknown>) => string,
): string | null {
  // If only avatar upload is pending (separate endpoint), suppress the no-changes toast.
  if (noVersionChange && avatarActionState === 'upload') {
    return null;
  }
  if (noVersionChange) {
    return localize('com_ui_no_changes');
  }
  return localize('com_assistants_update_success_name', { name: name ?? localize('com_ui_agent') });
}

/**
 * Normalizes the payload sent to the agent update/create endpoints.
 * Handles avatar reset requests for persistent agents independently of avatar uploads.
 * @param {AgentForm} data - Form data from the agent configuration form.
 * @param {string | null} [agent_id] - Agent identifier, if the agent already exists.
 * @returns {{ payload: Partial<AgentForm>; provider: string; model: string }} Payload metadata.
 */
export function composeAgentUpdatePayload(
  data: AgentForm,
  agent_id?: string | null,
  lang: string = 'en',
) {
  const {
    name,
    name_en,
    name_fr,
    artifacts,
    description,
    description_en,
    description_fr,
    instructions,
    conversation_starters,
    conversation_starters_fr,
    reasoning_effort,
    allow_reasoning_effort_override,
    model: _model,
    model_parameters,
    provider: _provider,
    agent_ids,
    edges,
    subagents,
    end_after_tools,
    hide_sequential_outputs,
    recursion_limit,
    category,
    visualMode,
    iconKey,
    support_contact,
    tool_options,
    dataClassification,
    skills,
    skills_enabled,
    avatar_action: avatarActionState,
  } = data;

  const shouldResetAvatar =
    avatarActionState === 'reset' && Boolean(agent_id) && !isEphemeralAgent(agent_id);
  const model = _model ?? '';
  const provider = resolveAgentProviderValue(_provider);
  const allowExplicitFrenchClears = Boolean(agent_id) && !isEphemeralAgent(agent_id);
  let normalizedNameEn = typeof name_en === 'string' && name_en.trim() !== '' ? name_en : undefined;
  let normalizedNameFr =
    typeof name_fr === 'string' && (allowExplicitFrenchClears || name_fr.trim() !== '')
      ? name_fr
      : undefined;
  const normalizedName =
    normalizedNameEn ??
    normalizedNameFr ??
    (typeof name === 'string' && name.trim() !== '' ? name : undefined);
  if (lang.toLowerCase().startsWith('fr') && !normalizedNameFr && normalizedName) {
    normalizedNameFr = normalizedName;
  } else if (!lang.toLowerCase().startsWith('fr') && !normalizedNameEn && normalizedName) {
    normalizedNameEn = normalizedName;
  }
  const normalizedDescriptionEn =
    typeof description_en === 'string' && description_en.trim() !== '' ? description_en : undefined;
  const normalizedDescriptionFr =
    typeof description_fr === 'string' &&
    (allowExplicitFrenchClears || description_fr.trim() !== '')
      ? description_fr
      : undefined;
  const normalizedDescription =
    normalizedDescriptionEn ??
    normalizedDescriptionFr ??
    (typeof description === 'string' && description.trim() !== '' ? description : undefined);

  return {
    payload: {
      name: normalizedName,
      name_en: normalizedNameEn,
      name_fr: normalizedNameFr,
      artifacts,
      description: normalizedDescription,
      description_en: normalizedDescriptionEn,
      description_fr: normalizedDescriptionFr,
      instructions,
      conversation_starters,
      conversation_starters_fr,
      reasoning_effort,
      allow_reasoning_effort_override,
      model,
      provider,
      model_parameters: normalizeAgentMaxOutputTokens(model_parameters),
      agent_ids,
      edges,
      subagents,
      end_after_tools,
      hide_sequential_outputs,
      recursion_limit,
      category,
      visualMode,
      iconKey: iconKey?.trim() ? iconKey : null,
      support_contact,
      tool_options,
      dataClassification,
      skills,
      skills_enabled,
      ...(shouldResetAvatar ? { avatar: null } : {}),
    },
    provider,
    model,
  } as const;
}

type UploadAvatarFn = (variables: { agent_id: string; formData: FormData }) => Promise<Agent>;

export interface PersistAvatarChangesParams {
  agentId?: string | null;
  visualMode?: AgentForm['visualMode'];
  avatarActionState: AgentForm['avatar_action'];
  avatarFile?: File | null;
  uploadAvatar: UploadAvatarFn;
}

/**
 * Uploads a new avatar when the form indicates an avatar upload is pending.
 * The helper ensures we only attempt uploads for persisted agents and when
 * the avatar action is explicitly set to "upload".
 * @returns {Promise<boolean>} Resolves true if an upload occurred, false otherwise.
 */
export async function persistAvatarChanges({
  agentId,
  visualMode,
  avatarActionState,
  avatarFile,
  uploadAvatar,
}: PersistAvatarChangesParams): Promise<boolean> {
  if (!agentId || isEphemeralAgent(agentId)) {
    return false;
  }

  if (visualMode !== 'image' || avatarActionState !== 'upload' || !avatarFile) {
    return false;
  }

  const formData = new FormData();
  formData.append('file', avatarFile, avatarFile.name);

  await uploadAvatar({
    agent_id: agentId,
    formData,
  });

  return true;
}

const AVATAR_ONLY_DIRTY_FIELDS = new Set([
  'avatar_action',
  'avatar_file',
  'avatar_preview',
  'visualMode',
]);
const IGNORED_DIRTY_FIELDS = new Set(['agent']);

const isNestedDirtyField = (
  value: FieldNamesMarkedBoolean<AgentForm>[keyof AgentForm],
): value is FieldNamesMarkedBoolean<AgentForm> => typeof value === 'object' && value !== null;

const evaluateDirtyFields = (
  fields: FieldNamesMarkedBoolean<AgentForm>,
): { sawDirty: boolean; onlyAvatarDirty: boolean } => {
  let sawDirty = false;

  for (const [key, value] of Object.entries(fields)) {
    if (!value) {
      continue;
    }

    if (IGNORED_DIRTY_FIELDS.has(key)) {
      continue;
    }

    if (isNestedDirtyField(value)) {
      const nested = evaluateDirtyFields(value);
      if (!nested.onlyAvatarDirty) {
        return { sawDirty: true, onlyAvatarDirty: false };
      }
      sawDirty = sawDirty || nested.sawDirty;
      continue;
    }

    sawDirty = true;

    if (AVATAR_ONLY_DIRTY_FIELDS.has(key)) {
      continue;
    }

    return { sawDirty: true, onlyAvatarDirty: false };
  }

  return { sawDirty, onlyAvatarDirty: true };
};

/**
 * Determines whether the dirty form state only contains avatar uploads/resets.
 * This enables short-circuiting the general agent update flow when only the avatar
 * needs to be uploaded.
 */
export const isAvatarUploadOnlyDirty = (
  dirtyFields?: FieldNamesMarkedBoolean<AgentForm>,
): boolean => {
  if (!dirtyFields) {
    return false;
  }

  const result = evaluateDirtyFields(dirtyFields);
  return result.sawDirty && result.onlyAvatarDirty;
};

export default function AgentPanel() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { openForCreateInMode, openForEdit } = useAgentBuilderState();
  const {
    activePanel,
    agentsConfig,
    setActivePanel,
    endpointsConfig,
    setCurrentAgentId,
    agent_id: current_agent_id,
  } = useAgentPanelContext();

  const { onSelect: onSelectAgent } = useSelectAgent();

  const modelsQuery = useGetModelsQuery({ refetchOnMount: 'always' });
  const basicAgentQuery = useGetAgentByIdQuery(current_agent_id);

  const {
    hasPermission,
    hasExplicitPermission,
    isAuthor,
    isLoading: permissionsLoading,
  } = useResourcePermissions(ResourceType.AGENT, basicAgentQuery.data?._id || '');
  const basicAgent = basicAgentQuery.data;
  const isCurrentAuthor = isAuthor || basicAgent?.author === user?.id;
  const isAdminManagingUnownedAgent =
    user?.role === SystemRoles.ADMIN && Boolean(basicAgent?.id) && !isCurrentAuthor;
  const canEdit = isAdminManagingUnownedAgent
    ? hasExplicitPermission(PermissionBits.EDIT)
    : hasPermission(PermissionBits.EDIT);

  const expandedAgentQuery = useGetExpandedAgentByIdQuery(current_agent_id ?? '', {
    enabled: !isEphemeralAgent(current_agent_id) && canEdit && !permissionsLoading,
  });

  const agentQuery = canEdit ? expandedAgentQuery : basicAgentQuery;

  const models = useMemo(() => modelsQuery.data ?? {}, [modelsQuery.data]);
  const methods = useForm<AgentForm>({
    defaultValues: getDefaultAgentFormValues(),
    mode: 'onChange',
  });
  useAgentBuilderFileCapabilities(methods);

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    formState: { dirtyFields },
  } = methods;
  const [isAvatarUploadInFlight, setIsAvatarUploadInFlight] = useState(false);
  const uploadAvatarMutation = useUploadAgentAvatarMutation({
    onSuccess: (updatedAgent) => {
      showToast({ message: localize('com_ui_upload_agent_avatar') });

      setValue('avatar_preview', updatedAgent.avatar?.filepath ?? '', { shouldDirty: false });
      setValue('avatar_file', null, { shouldDirty: false });
      setValue('avatar_action', null, { shouldDirty: false });

      const agentOption = getValues('agent');
      if (agentOption && typeof agentOption !== 'string') {
        setValue('agent', { ...agentOption, ...updatedAgent }, { shouldDirty: false });
      }
    },
    onError: () => {
      showToast({ message: localize('com_ui_upload_error'), status: 'error' });
    },
  });

  const handleAvatarUpload = useCallback(
    async (agentId?: string | null) => {
      const visualMode = getValues('visualMode');
      const avatarActionState = getValues('avatar_action');
      const avatarFile = getValues('avatar_file');
      if (
        !agentId ||
        isEphemeralAgent(agentId) ||
        visualMode !== 'image' ||
        avatarActionState !== 'upload' ||
        !avatarFile
      ) {
        return false;
      }

      setIsAvatarUploadInFlight(true);
      try {
        return await persistAvatarChanges({
          agentId,
          visualMode,
          avatarActionState,
          avatarFile,
          uploadAvatar: uploadAvatarMutation.mutateAsync,
        });
      } catch (error) {
        console.error('[AgentPanel] Avatar upload failed', error);
        throw error;
      } finally {
        setIsAvatarUploadInFlight(false);
      }
    },
    [getValues, uploadAvatarMutation],
  );
  const agent_id = useWatch({ control, name: 'id' });
  const providerOption = useWatch({ control, name: 'provider' });
  const modelValue = useWatch({ control, name: 'model' });
  const dataClassification = useWatch({ control, name: 'dataClassification' }) ?? 'unclassified';
  const previousVersionRef = useRef<number | undefined>();
  const isPersistedAgentSelected = Boolean(agent_id) && !isEphemeralAgent(agent_id);

  const openBuilderFlow = useCallback(
    (mode: BuilderMode) => {
      if (mode === BuilderMode.describe) {
        openForCreateInMode(mode);
        return;
      }
      if (isPersistedAgentSelected && agent_id) {
        openForEdit(agent_id, mode);
        return;
      }
      openForCreateInMode(mode);
    },
    [agent_id, isPersistedAgentSelected, openForCreateInMode, openForEdit],
  );

  const handleQuickModeOpen = useCallback(
    (mode: BuilderMode, event: React.MouseEvent<HTMLButtonElement>) => {
      openBuilderFlow(mode);
      // Clear pointer focus so the underlying button does not flash through the opening overlay.
      if (event.detail > 0) {
        event.currentTarget.blur();
      }
    },
    [openBuilderFlow],
  );

  const allowedProviders = useMemo(
    () => new Set(agentsConfig?.allowedProviders),
    [agentsConfig?.allowedProviders],
  );

  const providers = useMemo(
    () =>
      Object.keys(endpointsConfig ?? {})
        .filter(
          (key) =>
            !isAssistantsEndpoint(key) &&
            (allowedProviders.size > 0 ? allowedProviders.has(key) : true) &&
            key !== EModelEndpoint.agents,
        )
        .map((provider) => createProviderOption(provider)),
    [endpointsConfig, allowedProviders],
  );

  useEffect(() => {
    const normalizedSelection = normalizeAgentModelSelectionForClassification({
      startupConfig,
      dataClassification,
      providers: providers.map((provider) => provider.value),
      modelsByProvider: models,
      provider: resolveAgentProviderValue(providerOption),
      model: modelValue,
    });
    const currentProvider = resolveAgentProviderValue(providerOption);

    if (normalizedSelection.provider && normalizedSelection.provider !== currentProvider) {
      setValue('provider', createProviderOption(normalizedSelection.provider), {
        shouldDirty: false,
      });
    }

    if ((modelValue ?? '') !== normalizedSelection.model) {
      setValue('model', normalizedSelection.model, { shouldDirty: false });
    }
  }, [dataClassification, modelValue, models, providerOption, providers, setValue, startupConfig]);

  /* Mutations */
  const update = useUpdateAgentMutation({
    onMutate: () => {
      // Store the current version before mutation
      previousVersionRef.current = agentQuery.data?.version;
    },
    onSuccess: async (data) => {
      const avatarActionState = getValues('avatar_action');
      const noVersionChange =
        previousVersionRef.current !== undefined && data.version === previousVersionRef.current;
      const toastMessage = getUpdateToastMessage(
        noVersionChange,
        avatarActionState,
        data.name,
        localize,
      );
      if (toastMessage) {
        showToast({ message: toastMessage, status: noVersionChange ? 'info' : undefined });
      }

      const agentOption = getValues('agent');
      if (agentOption && typeof agentOption !== 'string') {
        setValue('agent', { ...agentOption, ...data }, { shouldDirty: false });
      }

      try {
        await handleAvatarUpload(data.id ?? agent_id);
      } catch (error) {
        console.error('[AgentPanel] Avatar upload failed after update', error);
        showToast({
          message: localize('com_agents_avatar_upload_error'),
          status: 'error',
        });
      }

      if (avatarActionState === 'reset') {
        setValue('avatar_action', null, { shouldDirty: false });
        setValue('avatar_file', null, { shouldDirty: false });
        setValue('avatar_preview', '', { shouldDirty: false });
      }

      // Clear the ref after use
      previousVersionRef.current = undefined;
    },
    onError: (err) => {
      const error = err as Error;
      showToast({
        message: `${localize('com_agents_update_error')}${
          error.message ? ` ${localize('com_ui_error')}: ${error.message}` : ''
        }`,
        status: 'error',
      });
    },
  });

  const create = useCreateAgentMutation({
    onSuccess: async (data) => {
      setCurrentAgentId(data.id);
      showToast({
        message: `${localize('com_assistants_create_success')} ${
          data.name ?? localize('com_ui_agent')
        }`,
      });

      try {
        await handleAvatarUpload(data.id);
      } catch (error) {
        console.error('[AgentPanel] Avatar upload failed after create', error);
        showToast({
          message: localize('com_agents_avatar_upload_error'),
          status: 'error',
        });
      }
    },
    onError: (err) => {
      const error = err as Error;
      showToast({
        message: `${localize('com_agents_create_error')}${
          error.message ? ` ${localize('com_ui_error')}: ${error.message}` : ''
        }`,
        status: 'error',
      });
    },
  });

  const canEditAgent = useMemo(() => {
    if (!current_agent_id || isEphemeralAgent(current_agent_id)) {
      return true;
    }

    return canEdit && agentQuery.data?.id === current_agent_id;
  }, [agentQuery.data?.id, canEdit, current_agent_id]);

  const onSubmit = useCallback(
    async (data: AgentForm) => {
      if (!canEditAgent) {
        return;
      }
      // Build from a copy + Set to avoid mutating form state and duplicating tool ids.
      const tools = filterToolsForClassification({
        startupConfig,
        dataClassification: data.dataClassification ?? 'unclassified',
        tools: buildAgentToolsPayload(data),
      });
      const classification = data.dataClassification ?? 'unclassified';
      if (!isClassificationEnabled(startupConfig, classification)) {
        showToast({
          message:
            classification === 'protected_b'
              ? localize('com_ui_protected_b_disabled_agent_edit') ||
                'Protected B agent creation is disabled right now.'
              : localize('com_ui_unclassified_disabled_agent_edit') ||
                'Unclassified agent creation and editing are disabled right now.',
          status: 'error',
        });
        return;
      }

      const {
        payload: basePayload,
        provider,
        model,
      } = composeAgentUpdatePayload(data, agent_id, lang);
      const normalizedSelection = normalizeAgentModelSelectionForClassification({
        startupConfig,
        dataClassification: data.dataClassification ?? 'unclassified',
        providers,
        modelsByProvider: models,
        provider,
        model,
      });
      const nextProvider = normalizedSelection.provider;
      const nextModel = normalizedSelection.model;

      if (agent_id) {
        if (data.avatar_action === 'upload' && isAvatarUploadOnlyDirty(dirtyFields)) {
          try {
            const uploaded = await handleAvatarUpload(agent_id);
            if (!uploaded) {
              showToast({
                message: localize('com_agents_avatar_upload_error'),
                status: 'error',
              });
            }
          } catch (error) {
            console.error('[AgentPanel] Avatar upload failed for avatar-only submission', error);
            showToast({
              message: localize('com_agents_avatar_upload_error'),
              status: 'error',
            });
          }
          return;
        }
        update.mutate({
          agent_id,
          data: {
            ...basePayload,
            provider: nextProvider || undefined,
            model: nextModel || undefined,
            tools,
          },
        });
        return;
      }

      if (!nextProvider || !nextModel) {
        return showToast({
          message: localize('com_agents_missing_provider_model'),
          status: 'error',
        });
      }
      if (!basePayload.name) {
        return showToast({
          message: localize('com_agents_missing_name'),
          status: 'error',
        });
      }

      create.mutate({ ...basePayload, model: nextModel, tools, provider: nextProvider });
    },
    [
      agent_id,
      canEditAgent,
      create,
      dirtyFields,
      handleAvatarUpload,
      lang,
      localize,
      models,
      providers,
      showToast,
      startupConfig,
      update,
    ],
  );

  const { confirmSave, stepLimitDialog } = useAgentStepLimitConfirmation(onSubmit);

  const handleSelectAgent = useCallback(() => {
    if (agent_id) {
      onSelectAgent(agent_id);
    }
  }, [agent_id, onSelectAgent]);

  return (
    <FormProvider {...methods}>
      {stepLimitDialog}
      <form
        onSubmit={handleSubmit(confirmSave)}
        className="scrollbar-gutter-stable flex flex-1 flex-col px-3 pb-3 pt-2"
        aria-label={localize('com_ui_agent_configuration_form')}
      >
        <div className="mx-1 mt-2 flex w-full flex-wrap gap-2">
          <div className="w-full">
            <AgentSelect
              createMutation={create}
              agentQuery={agentQuery}
              setCurrentAgentId={setCurrentAgentId}
              // The following is required to force re-render the component when the form's agent ID changes
              // Also maintains ComboBox Focus for Accessibility
              selectedAgentId={agentQuery.isInitialLoading ? null : (current_agent_id ?? null)}
            />
          </div>
          {/* Create + Select Button */}
          {agent_id && (
            <div className="flex w-full gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full justify-center"
                onClick={() => {
                  reset(getDefaultAgentFormValues());
                  setCurrentAgentId(undefined);
                }}
                disabled={agentQuery.isInitialLoading}
                aria-label={localize('com_ui_create_new_agent')}
              >
                <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
                {localize('com_ui_create_new_agent')}
              </Button>
              <Button
                variant="submit"
                disabled={isEphemeralAgent(agent_id) || agentQuery.isInitialLoading}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelectAgent();
                }}
                aria-label={localize('com_ui_select_agent')}
              >
                {localize('com_ui_select')}
              </Button>
            </div>
          )}
          <div className="w-full">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary">
              {localize('com_agents_builder_panel_modes_label')}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={(event) => handleQuickModeOpen(BuilderMode.describe, event)}
                className="btn btn-neutral border-token-border-light inline-flex min-h-[2.25rem] w-full flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium leading-tight"
                aria-label={localize('com_agents_builder_tab_describe')}
              >
                <Sparkles className="size-3.5 shrink-0" />
                <span className="text-center">{localize('com_agents_builder_tab_describe')}</span>
              </button>
              <button
                type="button"
                onClick={(event) => handleQuickModeOpen(BuilderMode.configure, event)}
                className="btn btn-neutral border-token-border-light inline-flex min-h-[2.25rem] w-full flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium leading-tight"
                aria-label={localize('com_agents_builder_tab_configure')}
              >
                <Settings2 className="size-3.5 shrink-0" />
                <span className="text-center">{localize('com_agents_builder_tab_configure')}</span>
              </button>
            </div>
          </div>
        </div>
        {agentQuery.isInitialLoading && <AgentPanelSkeleton />}
        {!canEditAgent && !agentQuery.isInitialLoading && (
          <div className="flex h-[30vh] w-full items-center justify-center">
            <div className="text-center">
              <h2 className="text-token-text-primary m-2 text-xl font-semibold">
                {localize('com_agents_not_available')}
              </h2>
              <p className="text-token-text-secondary">{localize('com_agents_no_access')}</p>
            </div>
          </div>
        )}
        {canEditAgent && !agentQuery.isInitialLoading && activePanel === Panel.model && (
          <ModelPanel models={models} providers={providers} setActivePanel={setActivePanel} />
        )}
        {canEditAgent && !agentQuery.isInitialLoading && activePanel === Panel.builder && (
          <AgentConfig />
        )}
        {canEditAgent && !agentQuery.isInitialLoading && activePanel === Panel.advanced && (
          <AdvancedPanel />
        )}
        {canEditAgent && !agentQuery.isInitialLoading && (
          <AgentFooter
            createMutation={create}
            updateMutation={update}
            isAvatarUploading={isAvatarUploadInFlight || uploadAvatarMutation.isLoading}
            activePanel={activePanel}
            setActivePanel={setActivePanel}
            setCurrentAgentId={setCurrentAgentId}
          />
        )}
      </form>
    </FormProvider>
  );
}
