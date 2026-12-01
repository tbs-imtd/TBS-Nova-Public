import React, { useMemo, useCallback } from 'react';
import { useRecoilState, useSetRecoilState } from 'recoil';
import { MCPIcon } from '@librechat/client';
import {
  Globe,
  Microscope,
  ScrollText,
  ShieldCheck,
  TerminalSquare,
  WandSparkles,
} from 'lucide-react';
import {
  Constants,
  Permissions,
  ArtifactModes,
  LocalStorageKeys,
  PermissionTypes,
  defaultAgentCapabilities,
} from 'librechat-data-provider';
import type { MenuItemProps } from '~/common';
import {
  getConversationClassificationTarget,
  getModelSpec,
  getTimestampedValue,
  CLASSIFIED_M365_SERVER_NAME,
  setTimestampedValue,
} from '~/utils';
import { InteractionMode } from '~/common/interaction';
import { useLocalize, useHasAccess, useAgentCapabilities } from '~/hooks';
import { useAgentsMapContext, useBadgeRowContext, useChatContext } from '~/Providers';
import MCPSubMenu from '~/components/Chat/Input/MCPSubMenu';
import { resolveAgentSkillIds, SkillsMenuContent } from '~/components/Chat/Input/Skills';
import { useGetStartupConfig } from '~/data-provider';
import store from '~/store';

export type ToolsMenuMode = 'full' | 'research' | 'skills' | 'protected_b' | 'none';
export type ResearchSetupTourId = 'deep-research-setup' | 'source-analysis-setup';

const PROTECTED_B_MCP_SERVERS = [CLASSIFIED_M365_SERVER_NAME] as const;

interface UseToolsMenuItemsOptions {
  toolsMode: ToolsMenuMode;
  interactionMode: InteractionMode;
  agentId?: string | null;
  /** Whether the active (configured) agent has data analysis available; used for the
   * always-on informational row in Protected B Work mode. */
  dataAnalysisAvailable?: boolean;
  onResearchSetupTourRequested?: (tourId: ResearchSetupTourId | null) => void;
}

const isArtifactMode = (value: string | null): value is ArtifactModes =>
  value === ArtifactModes.DEFAULT ||
  value === ArtifactModes.SHADCNUI ||
  value === ArtifactModes.CUSTOM;

export default function useToolsMenuItems({
  toolsMode,
  interactionMode,
  agentId,
  dataAnalysisAvailable = false,
  onResearchSetupTourRequested,
}: UseToolsMenuItemsOptions): MenuItemProps[] {
  const researchOnly = toolsMode === 'research';
  const isWorkMode = interactionMode === InteractionMode.work;
  const localize = useLocalize();
  const context = useBadgeRowContext();
  const agentsMap = useAgentsMapContext();
  const { conversation } = useChatContext();
  const { data: startupConfig } = useGetStartupConfig();
  const [sourceAnalysis, setSourceAnalysis] = useRecoilState(store.sourceAnalysis);
  const isProtectedB =
    getConversationClassificationTarget({ startupConfig, conversation }) === 'protected_b';
  const modelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );
  const webSearchAvailableForSpec = modelSpec?.webSearch !== false;
  const deepResearchAvailableForSpec = modelSpec?.deepResearch !== false;
  const agentSkillIds = useMemo(
    () => resolveAgentSkillIds(agentId, agentsMap),
    [agentId, agentsMap],
  );
  const skillsAvailableForAgent = agentSkillIds === undefined || agentSkillIds.length > 0;

  const { codeEnabled, webSearchEnabled, artifactsEnabled, skillsEnabled } = useAgentCapabilities(
    context?.agentsConfig?.capabilities ?? defaultAgentCapabilities,
  );

  const canUseWebSearch = useHasAccess({
    permissionType: PermissionTypes.WEB_SEARCH,
    permission: Permissions.USE,
  });

  const canRunCode = useHasAccess({
    permissionType: PermissionTypes.RUN_CODE,
    permission: Permissions.USE,
  });

  const canUseMcp = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });

  const canUseSkills = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });

  const { artifacts, deepResearch, mcpServerManager, codeInterpreter } = context ?? {};
  const conversationKey = context?.conversationId ?? Constants.NEW_CONVO;
  const setWebSearchIntent = useSetRecoilState(store.pendingWebSearchByConvoId(conversationKey));
  const artifactsStorageSuffix =
    conversationKey === Constants.NEW_CONVO && context?.storageContextKey
      ? context.storageContextKey
      : conversationKey;
  const artifactsModeStorageKey = `${LocalStorageKeys.LAST_ARTIFACTS_MODE_}${artifactsStorageSuffix}`;

  const handleWebSearchIntent = useCallback(() => {
    setWebSearchIntent(true);
  }, [setWebSearchIntent]);

  const handleCodeInterpreterToggle = useCallback(() => {
    const newValue = !codeInterpreter?.toggleState;
    codeInterpreter?.debouncedChange({ value: newValue });
  }, [codeInterpreter]);

  const handleDeepResearchToggle = useCallback(() => {
    const newValue = !deepResearch?.toggleState;
    deepResearch?.debouncedChange({ value: newValue });
    onResearchSetupTourRequested?.(newValue ? 'deep-research-setup' : null);
  }, [deepResearch, onResearchSetupTourRequested]);

  const handleSourceAnalysisToggle = useCallback(() => {
    const newValue = !sourceAnalysis;
    setSourceAnalysis(newValue);
    onResearchSetupTourRequested?.(newValue ? 'source-analysis-setup' : null);
  }, [onResearchSetupTourRequested, setSourceAnalysis, sourceAnalysis]);

  const handleArtifactsToggle = useCallback(() => {
    const currentState = artifacts?.toggleState;
    if (typeof currentState === 'string' && currentState !== '') {
      setTimestampedValue(artifactsModeStorageKey, currentState);
      artifacts?.debouncedChange({ value: '' });
      return;
    }

    const rememberedMode = getTimestampedValue(artifactsModeStorageKey);
    artifacts?.debouncedChange({
      value: isArtifactMode(rememberedMode) ? rememberedMode : ArtifactModes.DEFAULT,
    });
  }, [artifacts, artifactsModeStorageKey]);

  const mcpPlaceholder = startupConfig?.interface?.mcpServers?.placeholder;
  const { availableMCPServers } = mcpServerManager ?? {};
  const hasProtectedBMCPServer = availableMCPServers?.some(
    (server) => server.serverName === CLASSIFIED_M365_SERVER_NAME,
  );
  const deepResearchToggleState = deepResearch?.toggleState;
  const codeInterpreterToggleState = codeInterpreter?.toggleState;
  const artifactsToggleState = artifacts?.toggleState;
  const deepResearchEnabled = startupConfig?.deepResearch?.enabled === true;
  const protectedBResearchEnabled = startupConfig?.protectedBResearch?.enabled === true;

  return useMemo(() => {
    if (toolsMode === 'none') {
      return [];
    }

    const dropdownItems: MenuItemProps[] = [];
    const skillsOnly = toolsMode === 'skills';
    const protectedBOnly = toolsMode === 'protected_b';

    if (
      toolsMode === 'full' &&
      !isProtectedB &&
      webSearchAvailableForSpec &&
      canUseWebSearch &&
      webSearchEnabled
    ) {
      dropdownItems.push({
        onClick: handleWebSearchIntent,
        label: localize('com_ui_web_search'),
        description: localize('com_ui_web_search_menu_description'),
        icon: <Globe className="icon-md text-blue-600 dark:text-blue-400" />,
      });
    }

    if (
      !skillsOnly &&
      !protectedBOnly &&
      deepResearchAvailableForSpec &&
      deepResearchEnabled &&
      !isProtectedB
    ) {
      dropdownItems.push({
        id: 'deep-research-menu-item',
        onClick: handleDeepResearchToggle,
        hideOnClick: false,
        ariaChecked: deepResearchToggleState === true,
        label: localize('com_ui_deep_research'),
        description: localize('com_ui_deep_research_menu_description'),
        icon: <Microscope className="icon-md text-gc-navy dark:text-gc-navy-light" />,
      });
    }

    if (!skillsOnly && protectedBResearchEnabled && isProtectedB) {
      dropdownItems.push({
        id: 'source-analysis-menu-item',
        onClick: handleSourceAnalysisToggle,
        hideOnClick: false,
        ariaChecked: sourceAnalysis,
        label: localize('com_ui_source_analysis'),
        description: localize('com_ui_source_analysis_menu_description'),
        icon: <ShieldCheck className="icon-md text-red-700 dark:text-red-400" />,
      });
    }

    if (!researchOnly && canUseSkills && skillsEnabled && skillsAvailableForAgent) {
      dropdownItems.push({
        id: 'skills',
        label: localize('com_ui_skills'),
        description: localize('com_ui_skills_menu_description'),
        icon: <ScrollText className="icon-md text-teal-700 dark:text-teal-400" />,
        submenuContent: <SkillsMenuContent agentSkillIds={agentSkillIds} />,
      });
    }

    if (protectedBOnly && isProtectedB && isWorkMode && dataAnalysisAvailable) {
      dropdownItems.push({
        hideOnClick: false,
        disabled: true,
        ariaChecked: true,
        className: 'cursor-default',
        label: localize('com_ui_analyse_data_create_files'),
        description: localize('com_ui_analyse_data_protected_b_description'),
        icon: <TerminalSquare className="icon-md text-gc-navy dark:text-gc-navy-light" />,
      });
    }

    if (toolsMode === 'full' && !isProtectedB && isWorkMode && canRunCode && codeEnabled) {
      dropdownItems.push({
        onClick: handleCodeInterpreterToggle,
        hideOnClick: false,
        ariaChecked: codeInterpreterToggleState === true,
        label: localize('com_ui_analyse_data_create_files'),
        description: localize('com_ui_analyse_data_create_files_description'),
        icon: <TerminalSquare className="icon-md text-gc-navy dark:text-gc-navy-light" />,
      });
    }

    if (protectedBOnly && isProtectedB && isWorkMode && artifactsEnabled) {
      dropdownItems.push({
        hideOnClick: false,
        disabled: true,
        ariaChecked: true,
        className: 'cursor-default',
        label: localize('com_ui_interactive_previews'),
        description: localize('com_ui_interactive_previews_protected_b_description'),
        icon: <WandSparkles className="icon-md text-amber-700 dark:text-amber-400" />,
      });
    }

    if (toolsMode === 'full' && !isProtectedB && isWorkMode && artifactsEnabled) {
      dropdownItems.push({
        onClick: handleArtifactsToggle,
        hideOnClick: false,
        ariaChecked: !!artifactsToggleState,
        label: localize('com_ui_interactive_previews'),
        description: localize('com_ui_interactive_previews_description'),
        icon: <WandSparkles className="icon-md text-amber-700 dark:text-amber-400" />,
      });
    }

    if (
      (toolsMode === 'full' || protectedBOnly) &&
      canUseMcp &&
      availableMCPServers &&
      (isProtectedB ? hasProtectedBMCPServer : availableMCPServers.length > 0)
    ) {
      dropdownItems.push({
        id: 'mcp-servers',
        label:
          mcpPlaceholder || mcpServerManager?.placeholderText || localize('com_ui_mcp_servers'),
        icon: <MCPIcon className="icon-md text-text-primary" aria-hidden="true" />,
        submenuContent: (
          <MCPSubMenu allowedServerNames={isProtectedB ? PROTECTED_B_MCP_SERVERS : undefined} />
        ),
      });
    }

    return dropdownItems;
  }, [
    agentSkillIds,
    artifactsEnabled,
    artifactsToggleState,
    availableMCPServers,
    canRunCode,
    canUseMcp,
    canUseSkills,
    canUseWebSearch,
    codeEnabled,
    codeInterpreterToggleState,
    deepResearchEnabled,
    deepResearchAvailableForSpec,
    deepResearchToggleState,
    handleArtifactsToggle,
    handleCodeInterpreterToggle,
    handleDeepResearchToggle,
    handleSourceAnalysisToggle,
    handleWebSearchIntent,
    hasProtectedBMCPServer,
    dataAnalysisAvailable,
    isProtectedB,
    isWorkMode,
    localize,
    mcpPlaceholder,
    mcpServerManager?.placeholderText,
    protectedBResearchEnabled,
    researchOnly,
    skillsEnabled,
    skillsAvailableForAgent,
    sourceAnalysis,
    toolsMode,
    webSearchEnabled,
    webSearchAvailableForSpec,
  ]);
}
