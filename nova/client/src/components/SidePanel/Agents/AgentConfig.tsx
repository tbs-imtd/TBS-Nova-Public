import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { X } from 'lucide-react';
import { Switch, useToastContext } from '@librechat/client';
import { Controller, useWatch, useFormContext } from 'react-hook-form';
import {
  EModelEndpoint,
  PermissionTypes,
  Permissions,
  AgentCapabilities,
  getEndpointField,
} from 'librechat-data-provider';
import type { AgentForm, IconComponentTypes } from '~/common';
import { useListSkillsQuery, useGetAgentFiles, useGetStartupConfig } from '~/data-provider';
import {
  areActionsAllowedForClassification,
  removeFocusOutlines,
  processAgentOption,
  defaultTextProps,
  validateEmail,
  getIconKey,
  cn,
  normalizeAgentToolStateForClassification,
  shouldShowProtectedBOption,
} from '~/utils';
import { ToolSelectDialog, MCPToolSelectDialog } from '~/components/Tools';
import { SkillSelectDialog } from '~/components/Skills/dialogs';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import { useFileMapContext, useAgentPanelContext } from '~/Providers';
import AgentCategorySelector from './AgentCategorySelector';
import AdditionalToolsComingSoon from './AdditionalToolsComingSoon';
import LegacyAgentTools, { getLegacyAgentToolIds } from './LegacyAgentTools';
import Action from '~/components/SidePanel/Builder/Action';
import { useLocalize, useVisibleTools, useHasAccess } from '~/hooks';
import { Panel, isEphemeralAgent } from '~/common';
import { icons } from '~/hooks/Endpoint/Icons';
import Instructions from './Instructions';
import AgentAvatar from './AgentAvatar';
import FileContext from './FileContext';
import SearchForm from './Search/Form';
import FileSearch from './FileSearch';
import Artifacts from './Artifacts';
import AgentTool from './AgentTool';
import CodeForm from './Code/Form';
import MCPTools from './MCPTools';
import { SHOW_TOOLS_SECTION, SHOW_MCP_SECTION } from './featureFlags';

const labelClass = 'mb-2 text-token-text-primary block text-sm font-medium';
const inputClass = cn(
  defaultTextProps,
  'flex w-full px-3 py-2 border-border-light bg-surface-secondary focus-visible:ring-2 focus-visible:ring-ring-primary',
  removeFocusOutlines,
);

export default function AgentConfig() {
  const localize = useLocalize();
  const fileMap = useFileMapContext();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const methods = useFormContext<AgentForm>();
  const [showToolDialog, setShowToolDialog] = useState(false);
  const [showMCPToolDialog, setShowMCPToolDialog] = useState(false);
  const [showSkillDialog, setShowSkillDialog] = useState(false);
  const {
    actions,
    setAction,
    regularTools,
    agentsConfig,
    availableMCPServers,
    mcpServersMap,
    setActivePanel,
    endpointsConfig,
  } = useAgentPanelContext();

  const {
    control,
    setValue,
    formState: { errors },
  } = methods;
  const provider = useWatch({ control, name: 'provider' });
  const model = useWatch({ control, name: 'model' });
  const agent = useWatch({ control, name: 'agent' });
  const tools = useWatch({ control, name: 'tools' });
  const skills = useWatch({ control, name: 'skills' });
  const skillsActive = useWatch({ control, name: 'skills_enabled' });
  const agent_id = useWatch({ control, name: 'id' });
  const dataClassification = useWatch({ control, name: 'dataClassification' }) ?? 'unclassified';
  const executeCode = useWatch({ control, name: AgentCapabilities.execute_code });
  const webSearch = useWatch({ control, name: AgentCapabilities.web_search });
  const fileSearch = useWatch({ control, name: AgentCapabilities.file_search });
  const showProtectedBOption = shouldShowProtectedBOption(startupConfig, dataClassification);

  let skillsHintKey:
    | 'com_ui_skills_disabled_hint'
    | 'com_ui_skills_enabled_allowlist_hint'
    | 'com_ui_skills_enabled_all_hint' = 'com_ui_skills_disabled_hint';
  if (skillsActive === true) {
    skillsHintKey =
      (skills ?? []).length > 0
        ? 'com_ui_skills_enabled_allowlist_hint'
        : 'com_ui_skills_enabled_all_hint';
  }

  const {
    codeEnabled,
    toolsEnabled,
    contextEnabled,
    actionsEnabled,
    skillsEnabled,
    artifactsEnabled,
    webSearchEnabled,
    fileSearchEnabled,
  } = useAgentCapabilities(agentsConfig?.capabilities);

  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });
  const showSkills = hasSkillsAccess && skillsEnabled;
  const { data: skillsData } = useListSkillsQuery({ limit: 100 }, { enabled: showSkills });
  const skillsMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of skillsData?.skills ?? []) {
      map.set(skill._id, skill.name);
    }
    return map;
  }, [skillsData?.skills]);

  const { data: agentFiles = [] } = useGetAgentFiles(agent_id);
  const classificationActionsAllowed = areActionsAllowedForClassification({
    startupConfig,
    dataClassification,
  });

  const mergedFileMap = useMemo(() => {
    const newFileMap = { ...fileMap };
    agentFiles.forEach((file) => {
      if (file.file_id) {
        newFileMap[file.file_id] = file;
      }
    });
    return newFileMap;
  }, [fileMap, agentFiles]);

  const context_files = useMemo(() => {
    if (typeof agent === 'string') {
      return [];
    }

    if (agent?.id !== agent_id) {
      return [];
    }

    if (agent.context_files) {
      return agent.context_files;
    }

    const _agent = processAgentOption({
      agent,
      fileMap: mergedFileMap,
    });
    return _agent.context_files ?? [];
  }, [agent, agent_id, mergedFileMap]);

  const knowledge_files = useMemo(() => {
    if (typeof agent === 'string') {
      return [];
    }

    if (agent?.id !== agent_id) {
      return [];
    }

    if (agent.knowledge_files) {
      return agent.knowledge_files;
    }

    const _agent = processAgentOption({
      agent,
      fileMap: mergedFileMap,
    });
    return _agent.knowledge_files ?? [];
  }, [agent, agent_id, mergedFileMap]);

  const code_files = useMemo(() => {
    if (typeof agent === 'string') {
      return [];
    }

    if (agent?.id !== agent_id) {
      return [];
    }

    if (agent.code_files) {
      return agent.code_files;
    }

    const _agent = processAgentOption({
      agent,
      fileMap: mergedFileMap,
    });
    return _agent.code_files ?? [];
  }, [agent, agent_id, mergedFileMap]);

  const handleAddActions = useCallback(() => {
    if (isEphemeralAgent(agent_id)) {
      showToast({
        message: localize('com_assistants_actions_disabled'),
        status: 'warning',
      });
      return;
    }
    if (!classificationActionsAllowed) {
      showToast({
        message:
          localize('com_ui_agent_actions_disabled_for_classification') ||
          'Actions are disabled for the selected classification.',
        status: 'warning',
      });
      return;
    }
    setActivePanel(Panel.actions);
  }, [agent_id, classificationActionsAllowed, setActivePanel, showToast, localize]);

  const providerValue = typeof provider === 'string' ? provider : provider?.value;
  let Icon: IconComponentTypes | null | undefined;
  let endpointType: EModelEndpoint | undefined;
  let endpointIconURL: string | undefined;
  let iconKey: string | undefined;

  if (providerValue !== undefined) {
    endpointType = getEndpointField(endpointsConfig, providerValue as string, 'type');
    endpointIconURL = getEndpointField(endpointsConfig, providerValue as string, 'iconURL');
    iconKey = getIconKey({
      endpoint: providerValue as string,
      endpointsConfig,
      endpointType,
      endpointIconURL,
    });
    Icon = icons[iconKey];
  }

  const { toolIds, mcpServerNames } = useVisibleTools(tools, regularTools, mcpServersMap);
  const legacyToolIds = getLegacyAgentToolIds(tools, regularTools);

  useEffect(() => {
    const normalizedState = normalizeAgentToolStateForClassification({
      startupConfig,
      dataClassification,
      tools,
      executeCode,
      fileSearch,
      webSearch,
    });

    if ((tools ?? []).length !== normalizedState.tools.length) {
      setValue('tools', normalizedState.tools, { shouldDirty: true });
    }

    if (Boolean(executeCode) !== normalizedState.executeCode) {
      setValue(AgentCapabilities.execute_code, false, { shouldDirty: true });
    }

    if (Boolean(webSearch) !== normalizedState.webSearch) {
      setValue(AgentCapabilities.web_search, false, { shouldDirty: true });
    }

    if (Boolean(fileSearch) !== normalizedState.fileSearch) {
      setValue(AgentCapabilities.file_search, false, { shouldDirty: true });
    }
  }, [dataClassification, executeCode, fileSearch, setValue, startupConfig, tools, webSearch]);

  return (
    <>
      <div className="h-auto pt-1">
        {/* Avatar & Name */}
        <div className="mb-4">
          <AgentAvatar avatar={agent?.['avatar'] ?? null} />
          <label className={labelClass} htmlFor="name_en">
            {localize('com_agents_builder_identity_name_en')}
            <span className="text-red-500">*</span>
          </label>
          <Controller
            name="name_en"
            control={control}
            render={({ field }) => (
              <>
                <input
                  {...field}
                  value={field.value ?? ''}
                  maxLength={256}
                  className={inputClass}
                  id="name_en"
                  type="text"
                  placeholder={localize('com_agents_builder_identity_name_placeholder_en')}
                  aria-label={localize('com_agents_builder_identity_name_en')}
                />
                <div
                  className={cn(
                    'mt-1 w-56 text-sm text-red-500',
                    errors.name_en ? 'visible h-auto' : 'invisible h-0',
                  )}
                  role="alert"
                >
                  {errors.name_en ? errors.name_en.message : ' '}
                </div>
              </>
            )}
          />
          <label className={`${labelClass} mt-2`} htmlFor="name_fr">
            {localize('com_agents_builder_identity_name_fr')}
          </label>
          <Controller
            name="name_fr"
            control={control}
            render={({ field }) => (
              <input
                {...field}
                value={field.value ?? ''}
                maxLength={256}
                className={inputClass}
                id="name_fr"
                type="text"
                placeholder={localize('com_agents_builder_identity_name_placeholder_fr')}
                aria-label={localize('com_agents_builder_identity_name_fr')}
              />
            )}
          />
          <Controller
            name="id"
            control={control}
            render={({ field }) => (
              <p className="h-3 text-xs italic text-text-secondary" aria-live="polite">
                {field.value}
              </p>
            )}
          />
        </div>
        {/* Descriptions */}
        <div className="mb-4">
          <label className={labelClass} htmlFor="description_en">
            {localize('com_agents_builder_identity_description_en')}
          </label>
          <Controller
            name="description_en"
            control={control}
            render={({ field }) => (
              <input
                {...field}
                value={field.value ?? ''}
                maxLength={512}
                className={inputClass}
                id="description_en"
                type="text"
                placeholder={localize('com_agents_builder_identity_desc_placeholder_en')}
                aria-label={localize('com_agents_builder_identity_description_en')}
              />
            )}
          />
          <label className={`${labelClass} mt-3`} htmlFor="description_fr">
            {localize('com_agents_builder_identity_description_fr')}
          </label>
          <Controller
            name="description_fr"
            control={control}
            render={({ field }) => (
              <input
                {...field}
                value={field.value ?? ''}
                maxLength={512}
                className={inputClass}
                id="description_fr"
                type="text"
                placeholder={localize('com_agents_builder_identity_desc_placeholder_fr')}
                aria-label={localize('com_agents_builder_identity_description_fr')}
              />
            )}
          />
        </div>
        {/* Category */}
        <div className="mb-4">
          <label className={labelClass} htmlFor="category-selector">
            {localize('com_ui_category')} <span className="text-red-500">*</span>
          </label>
          <AgentCategorySelector className="w-full" />
        </div>
        <div className="mb-4">
          <label className={labelClass} htmlFor="dataClassification">
            {localize('com_ui_classification_label')}
          </label>
          <Controller
            name="dataClassification"
            control={control}
            render={({ field }) => (
              <select
                {...field}
                value={field.value ?? 'unclassified'}
                className={inputClass}
                id="dataClassification"
                aria-label={localize('com_ui_classification_label')}
              >
                <option value="unclassified">
                  {localize('com_ui_classification_unclassified')}
                </option>
                {showProtectedBOption ? (
                  <option value="protected_b">
                    {localize('com_ui_classification_protected_b')}
                  </option>
                ) : null}
              </select>
            )}
          />
        </div>
        {/* Instructions */}
        <Instructions />
        {/* Model and Provider */}
        <div className="mb-4">
          <label className={labelClass} htmlFor="provider">
            {localize('com_ui_model')} <span className="text-red-500">*</span>
          </label>
          <button
            type="button"
            onClick={() => setActivePanel(Panel.model)}
            className="btn btn-neutral border-token-border-light relative h-9 w-full rounded-lg font-medium"
          >
            <div className="flex w-full items-center gap-2">
              {Icon && (
                <div className="shadow-stroke relative flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-surface-primary text-text-primary">
                  <Icon
                    className="h-2/3 w-2/3"
                    endpoint={providerValue as string}
                    endpointType={endpointType}
                    iconURL={endpointIconURL}
                  />
                </div>
              )}
              <span>{model != null && model ? model : localize('com_ui_select_model')}</span>
            </div>
          </button>
        </div>
        {(codeEnabled ||
          fileSearchEnabled ||
          artifactsEnabled ||
          contextEnabled ||
          webSearchEnabled) && (
          <div className="mb-4 flex w-full flex-col items-start gap-3">
            <label className="text-token-text-primary block text-sm font-medium">
              {localize('com_assistants_capabilities')}
            </label>
            {/* Code Execution */}
            {codeEnabled && <CodeForm agent_id={agent_id} files={code_files} />}
            {/* Web Search */}
            {webSearchEnabled && <SearchForm />}
            {/* File Context */}
            {contextEnabled && <FileContext agent_id={agent_id} files={context_files} />}
            {/* Artifacts */}
            {artifactsEnabled && <Artifacts />}
            {/* File Search */}
            {fileSearchEnabled && <FileSearch agent_id={agent_id} files={knowledge_files} />}
          </div>
        )}
        {/* MCP Section */}
        {SHOW_MCP_SECTION && availableMCPServers != null && availableMCPServers.length > 0 && (
          <MCPTools
            agentId={agent_id}
            mcpServerNames={mcpServerNames}
            setShowMCPToolDialog={setShowMCPToolDialog}
          />
        )}

        {showSkills && (
          <div className="mb-4">
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="skills_enabled"
                className="text-token-text-primary block text-sm font-medium"
              >
                {localize('com_ui_skills')}
              </label>
              <Controller
                name="skills_enabled"
                control={control}
                render={({ field }) => (
                  <Switch
                    id="skills_enabled"
                    checked={field.value === true}
                    onCheckedChange={(value: boolean) => field.onChange(Boolean(value))}
                    data-testid="skills_enabled"
                    aria-label={localize('com_ui_skills_enable_toggle')}
                  />
                )}
              />
            </div>
            <p className="mb-2 text-xs text-text-secondary">{localize(skillsHintKey)}</p>
            <div
              className={skillsActive === true ? undefined : 'pointer-events-none opacity-50'}
              aria-disabled={skillsActive !== true}
            >
              <div className="mb-1">
                {(skills ?? []).map((skillId) => {
                  const skillName = skillsMap.get(skillId);
                  if (!skillName) {
                    return null;
                  }
                  return (
                    <div
                      key={skillId}
                      className="mb-1 flex items-center justify-between rounded-md border border-border-light px-3 py-2 text-sm"
                    >
                      <span className="truncate text-text-primary">{skillName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const current: string[] = methods.getValues('skills') ?? [];
                          methods.setValue(
                            'skills',
                            current.filter((id) => id !== skillId),
                            { shouldDirty: true },
                          );
                        }}
                        className="ml-2 flex-shrink-0 text-text-secondary transition-colors hover:text-text-primary"
                        aria-label={localize('com_ui_remove_skill_var', { 0: skillName })}
                        disabled={skillsActive !== true}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowSkillDialog(true)}
                  className="btn btn-neutral border-token-border-light relative h-9 w-full rounded-lg font-medium"
                  aria-haspopup="dialog"
                  disabled={skillsActive !== true}
                >
                  <div className="flex w-full items-center justify-center gap-2">
                    {localize('com_ui_add_skills')}
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Agent Tools & Actions */}
        <div className="mb-4">
          <label className={labelClass}>
            {(() => {
              const toolsVisible = toolsEnabled === true;
              const actionsVisible = actionsEnabled === true && classificationActionsAllowed;
              if (toolsVisible && actionsVisible) {
                return localize('com_ui_tools_and_actions');
              }
              if (toolsVisible) {
                return localize('com_ui_tools');
              }
              if (actionsVisible) {
                return localize('com_assistants_actions');
              }
              return '';
            })()}
          </label>
          <div>
            {toolsEnabled && (
              <div className="mb-3">
                <AdditionalToolsComingSoon />
              </div>
            )}
            {legacyToolIds.length > 0 && (
              <div className="mb-3">
                <LegacyAgentTools toolIds={legacyToolIds} regularTools={regularTools} />
              </div>
            )}
            {SHOW_TOOLS_SECTION && (
              <div className="mb-1">
                {/* Render all visible IDs */}
                {toolIds.map((toolId, i) => {
                  const tool = regularTools?.find((t) => t.pluginKey === toolId);
                  if (!tool) return null;
                  return (
                    <AgentTool
                      key={`${toolId}-${i}-${agent_id}`}
                      tool={toolId}
                      regularTools={regularTools}
                      agent_id={agent_id}
                    />
                  );
                })}
              </div>
            )}
            <div className="flex flex-col gap-1">
              {(actions ?? [])
                .filter((action) => action.agent_id === agent_id)
                .map((action, i) => (
                  <Action
                    key={i}
                    action={action}
                    onClick={() => {
                      setAction(action);
                      setActivePanel(Panel.actions);
                    }}
                  />
                ))}
            </div>
            <div className="mt-2 flex space-x-2">
              {SHOW_TOOLS_SECTION && (toolsEnabled ?? false) && (
                <button
                  type="button"
                  onClick={() => setShowToolDialog(true)}
                  className="btn btn-neutral border-token-border-light relative h-9 w-full rounded-lg font-medium"
                  aria-haspopup="dialog"
                >
                  <div className="flex w-full items-center justify-center gap-2">
                    {localize('com_assistants_add_tools')}
                  </div>
                </button>
              )}
              {(actionsEnabled ?? false) && classificationActionsAllowed && (
                <button
                  type="button"
                  disabled={isEphemeralAgent(agent_id)}
                  onClick={handleAddActions}
                  className="btn btn-neutral border-token-border-light relative h-9 w-full rounded-lg font-medium"
                  aria-haspopup="dialog"
                >
                  <div className="flex w-full items-center justify-center gap-2">
                    {localize('com_assistants_add_actions')}
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
        {/* Support Contact (Optional) */}
        <div className="mb-4">
          <div className="mb-1.5 flex items-center gap-2">
            <span>
              <label className="text-token-text-primary block text-sm font-medium">
                {localize('com_ui_support_contact')}
              </label>
            </span>
          </div>
          <div className="space-y-3">
            {/* Support Contact Name */}
            <div className="flex flex-col">
              <label
                className="mb-1 flex items-center justify-between"
                htmlFor="support-contact-name"
              >
                <span className="text-sm">{localize('com_ui_support_contact_name')}</span>
              </label>
              <Controller
                name="support_contact.name"
                control={control}
                rules={{
                  minLength: {
                    value: 3,
                    message: localize('com_ui_support_contact_name_min_length', { minLength: 3 }),
                  },
                }}
                render={({ field, fieldState: { error } }) => (
                  <>
                    <input
                      {...field}
                      value={field.value ?? ''}
                      className={cn(inputClass, error ? 'border-2 border-red-500' : '')}
                      id="support-contact-name"
                      type="text"
                      placeholder={localize('com_ui_support_contact_name_placeholder')}
                      aria-label={localize('com_ui_support_contact_name')}
                      aria-invalid={error ? 'true' : 'false'}
                      aria-describedby={error ? 'support-contact-name-error' : undefined}
                    />
                    {error && (
                      <span
                        id="support-contact-name-error"
                        className="text-sm text-red-500 transition duration-300 ease-in-out"
                        role="alert"
                        aria-live="polite"
                      >
                        {error.message}
                      </span>
                    )}
                  </>
                )}
              />
            </div>
            {/* Support Contact Email */}
            <div className="flex flex-col">
              <label
                className="mb-1 flex items-center justify-between"
                htmlFor="support-contact-email"
              >
                <span className="text-sm">{localize('com_ui_support_contact_email')}</span>
              </label>
              <Controller
                name="support_contact.email"
                control={control}
                rules={{
                  validate: (value) =>
                    validateEmail(value ?? '', localize('com_ui_support_contact_email_invalid')),
                }}
                render={({ field, fieldState: { error } }) => (
                  <>
                    <input
                      {...field}
                      value={field.value ?? ''}
                      className={cn(inputClass, error ? 'border-2 border-red-500' : '')}
                      id="support-contact-email"
                      type="email"
                      placeholder={localize('com_ui_support_contact_email_placeholder')}
                      aria-label={localize('com_ui_support_contact_email')}
                      aria-invalid={error ? 'true' : 'false'}
                      aria-describedby={error ? 'support-contact-email-error' : undefined}
                    />
                    {error && (
                      <span
                        id="support-contact-email-error"
                        className="text-sm text-red-500 transition duration-300 ease-in-out"
                        role="alert"
                        aria-live="polite"
                      >
                        {error.message}
                      </span>
                    )}
                  </>
                )}
              />
            </div>
          </div>
        </div>
      </div>
      {SHOW_TOOLS_SECTION && (
        <ToolSelectDialog
          isOpen={showToolDialog}
          setIsOpen={setShowToolDialog}
          endpoint={EModelEndpoint.agents}
        />
      )}
      {SHOW_MCP_SECTION && availableMCPServers != null && availableMCPServers.length > 0 && (
        <MCPToolSelectDialog
          agentId={agent_id}
          isOpen={showMCPToolDialog}
          mcpServerNames={mcpServerNames}
          setIsOpen={setShowMCPToolDialog}
          endpoint={EModelEndpoint.agents}
        />
      )}
      {showSkills && <SkillSelectDialog isOpen={showSkillDialog} setIsOpen={setShowSkillDialog} />}
    </>
  );
}
