import { useMemo, useState } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { EModelEndpoint, Permissions, PermissionTypes } from 'librechat-data-provider';
import { Button, Switch } from '@librechat/client';
import { BookOpen, ExternalLink, Sparkles, Users, Wrench, X } from 'lucide-react';
import type { TPlugin } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import AgentSubagents from '~/components/SidePanel/Agents/Advanced/AgentSubagents';
import AdditionalToolsComingSoon from '~/components/SidePanel/Agents/AdditionalToolsComingSoon';
import LegacyAgentTools, {
  getLegacyAgentToolIds,
} from '~/components/SidePanel/Agents/LegacyAgentTools';
import AgentTool from '~/components/SidePanel/Agents/AgentTool';
import Artifacts from '~/components/SidePanel/Agents/Artifacts';
import CodeForm from '~/components/SidePanel/Agents/Code/Form';
import MCPTools from '~/components/SidePanel/Agents/MCPTools';
import SearchForm from '~/components/SidePanel/Agents/Search/Form';
import { SHOW_MCP_SECTION, SHOW_TOOLS_SECTION } from '~/components/SidePanel/Agents/featureFlags';
import { SkillSelectDialog } from '~/components/Skills/dialogs';
import { ToolSelectDialog, MCPToolSelectDialog } from '~/components/Tools';
import { useAgentPanelContext } from '~/Providers';
import { useHasAccess, useLocalize } from '~/hooks';
import useAgentCapabilities from '~/hooks/Agents/useAgentCapabilities';
import { useVisibleTools } from '~/hooks/MCP/useVisibleTools';
import { cn } from '~/utils';
import useBuilderAgentFiles from '../../useBuilderAgentFiles';
import type { SkillMetadata } from '../useCanvasGraph';
import type { SummaryFocus } from '../CanvasToolbar';
import InspectorSection from './InspectorSection';

/**
 * Editable inspector for the agent being built. Every block delegates to the
 * component the Configure tab already uses, so the two surfaces can't drift.
 */
export default function AgentInspector({
  agentId,
  skillMetadata,
  focus,
  onRemoveSkill,
  onGoToConfigure,
}: {
  agentId: string;
  skillMetadata: Map<string, SkillMetadata>;
  /** Auto-opens the matching section when a toolbar summary pill is clicked. */
  focus?: SummaryFocus;
  /** Owned by the pane so the removal lands on the undo stack. */
  onRemoveSkill: (skillId: string) => void;
  onGoToConfigure: () => void;
}) {
  const localize = useLocalize();
  const { control } = useFormContext<AgentForm>();
  const { regularTools, mcpServersMap, availableMCPServers, agentsConfig } = useAgentPanelContext();
  const { codeFiles, contextFiles, knowledgeFiles } = useBuilderAgentFiles(agentId);
  const [showSkillDialog, setShowSkillDialog] = useState(false);
  const [showToolDialog, setShowToolDialog] = useState(false);
  const [showMcpDialog, setShowMcpDialog] = useState(false);

  const skills = useWatch<AgentForm, 'skills'>({ name: 'skills' });
  const skillsActive = useWatch<AgentForm, 'skills_enabled'>({ name: 'skills_enabled' });
  const subagents = useWatch<AgentForm, 'subagents'>({ name: 'subagents' });
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });

  const {
    skillsEnabled,
    subagentsEnabled,
    toolsEnabled,
    codeEnabled,
    webSearchEnabled,
    artifactsEnabled,
    contextEnabled,
    fileSearchEnabled,
  } = useAgentCapabilities(agentsConfig?.capabilities);

  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });

  const { toolIds, mcpServerNames } = useVisibleTools(tools, regularTools, mcpServersMap);
  const legacyToolIds = getLegacyAgentToolIds(tools, regularTools);
  const selectedSkillIds = useMemo(() => (Array.isArray(skills) ? skills : []), [skills]);

  const showSkills = hasSkillsAccess && skillsEnabled;
  const showToolsBlock = SHOW_TOOLS_SECTION && toolsEnabled;
  const showAdditionalToolsComingSoon = toolsEnabled;
  const showMcpBlock =
    SHOW_MCP_SECTION && availableMCPServers != null && availableMCPServers.length > 0;
  const showCapabilities = codeEnabled || webSearchEnabled || artifactsEnabled;
  const showKnowledge = contextEnabled || fileSearchEnabled;
  const knowledgeCount = contextFiles.length + knowledgeFiles.length;

  const skillsSummary = useMemo(() => {
    if (skillsActive !== true) {
      return localize('com_ui_disabled');
    }

    /** An empty allowlist with skills enabled means the entire catalogue. */
    return selectedSkillIds.length > 0
      ? localize('com_ui_x_selected', { 0: selectedSkillIds.length })
      : `${localize('com_ui_enabled')} / ${localize('com_ui_all_proper')}`;
  }, [localize, selectedSkillIds.length, skillsActive]);

  const subagentIds = subagents?.agent_ids ?? [];
  const subagentsSummary =
    subagents?.enabled === true
      ? [
          subagents.allowSelf !== false ? localize('com_ui_agent_subagents_allow_self') : null,
          subagentIds.length > 0 ? localize('com_ui_x_selected', { 0: subagentIds.length }) : null,
        ]
          .filter((value): value is string => value != null)
          .join(' / ') || localize('com_agents_builder_subagents_no_delegates')
      : localize('com_ui_disabled');

  return (
    <div className="space-y-3">
      {showSkills && (
        <InspectorSection
          /** Remount on focus change so `defaultOpen` re-applies. */
          key={`skills-${focus ?? 'none'}`}
          title={localize('com_ui_skills')}
          summary={skillsSummary}
          icon={<Sparkles className="size-3.5" aria-hidden="true" />}
          defaultOpen={focus == null || focus === 'skills'}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="canvas-skills-enabled"
                className="text-sm font-medium text-text-primary"
              >
                {localize('com_ui_skills_enable_toggle')}
              </label>
              <Controller
                name="skills_enabled"
                control={control}
                render={({ field }) => (
                  <Switch
                    id="canvas-skills-enabled"
                    checked={field.value === true}
                    onCheckedChange={(value: boolean) => field.onChange(Boolean(value))}
                    aria-label={localize('com_ui_skills_enable_toggle')}
                  />
                )}
              />
            </div>

            <div
              className={cn('space-y-2', skillsActive !== true && 'pointer-events-none opacity-50')}
              aria-disabled={skillsActive !== true}
            >
              {selectedSkillIds.length > 0 ? (
                selectedSkillIds.map((skillId) => {
                  const skillName = skillMetadata.get(skillId)?.name ?? skillId;
                  return (
                    <div
                      key={skillId}
                      className="flex items-center gap-2 rounded-lg border border-border-light bg-surface-primary px-2.5 py-1.5 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate text-text-primary">{skillName}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveSkill(skillId)}
                        className="shrink-0 rounded p-1 text-text-secondary transition hover:bg-surface-hover hover:text-text-primary"
                        aria-label={localize('com_ui_remove_skill_var', { 0: skillName })}
                        disabled={skillsActive !== true}
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              ) : (
                <p className="rounded-lg border border-dashed border-border-light px-2.5 py-2 text-xs text-text-secondary">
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
                className="w-full rounded-xl"
                aria-haspopup="dialog"
                disabled={skillsActive !== true}
              >
                {localize('com_ui_add_skills')}
              </Button>
            </div>
          </div>
        </InspectorSection>
      )}

      {subagentsEnabled && (
        <InspectorSection
          key={`subagents-${focus ?? 'none'}`}
          title={localize('com_ui_agent_subagents')}
          summary={subagentsSummary}
          icon={<Users className="size-3.5" aria-hidden="true" />}
          defaultOpen={focus == null || focus === 'subagents'}
        >
          <Controller
            name="subagents"
            control={control}
            render={({ field }) => <AgentSubagents field={field} currentAgentId={agentId} />}
          />
        </InspectorSection>
      )}

      {(showAdditionalToolsComingSoon || legacyToolIds.length > 0 || showMcpBlock) && (
        <InspectorSection
          title={localize('com_agents_builder_tools_title')}
          summary={
            (tools?.length ?? 0) > 0
              ? localize('com_ui_x_selected', { 0: tools?.length })
              : localize('com_agents_builder_summary_no_tools')
          }
          icon={<Wrench className="size-3.5" aria-hidden="true" />}
          key={`tools-${focus ?? 'none'}`}
          defaultOpen={focus === 'tools'}
        >
          <div className="space-y-4">
            {showAdditionalToolsComingSoon && <AdditionalToolsComingSoon compact />}
            <LegacyAgentTools toolIds={legacyToolIds} regularTools={regularTools} compact />
            {showToolsBlock && (
              <div className="space-y-2">
                {toolIds.length === 0 && (
                  <p className="text-xs text-text-secondary">
                    {localize('com_agents_builder_tools_empty')}
                  </p>
                )}
                {toolIds.map((toolId) => (
                  <AgentTool
                    key={`${toolId}-${agentId}`}
                    tool={toolId}
                    regularTools={regularTools as TPlugin[] | undefined}
                  />
                ))}
                <Button
                  variant="outline"
                  onClick={() => setShowToolDialog(true)}
                  className="w-full rounded-xl"
                >
                  {localize('com_assistants_add_tools')}
                </Button>
              </div>
            )}
            {showMcpBlock && (
              <MCPTools
                agentId={agentId}
                mcpServerNames={mcpServerNames}
                setShowMCPToolDialog={setShowMcpDialog}
              />
            )}
          </div>
        </InspectorSection>
      )}

      {showCapabilities && (
        <InspectorSection
          title={localize('com_agents_builder_capabilities_heading')}
          icon={<Sparkles className="size-3.5" aria-hidden="true" />}
          key={`capabilities-${focus ?? 'none'}`}
          defaultOpen={focus === 'capabilities'}
        >
          <div className="space-y-4">
            {codeEnabled && <CodeForm agent_id={agentId} files={codeFiles} />}
            {webSearchEnabled && <SearchForm />}
            {artifactsEnabled && <Artifacts />}
          </div>
        </InspectorSection>
      )}

      {showKnowledge && (
        <InspectorSection
          title={localize('com_agents_builder_knowledge_heading')}
          summary={
            knowledgeCount > 0
              ? localize('com_ui_x_selected', { 0: knowledgeCount })
              : localize('com_ui_none')
          }
          icon={<BookOpen className="size-3.5" aria-hidden="true" />}
        >
          <div className="space-y-3">
            <p className="text-xs text-text-secondary">
              {localize('com_agents_visual_knowledge_in_configure')}
            </p>
            <Button variant="outline" onClick={onGoToConfigure} className="w-full rounded-xl">
              <ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" />
              {localize('com_agents_visual_go_to_configure')}
            </Button>
          </div>
        </InspectorSection>
      )}

      {showSkills && <SkillSelectDialog isOpen={showSkillDialog} setIsOpen={setShowSkillDialog} />}
      {showToolsBlock && (
        <ToolSelectDialog
          isOpen={showToolDialog}
          endpoint={EModelEndpoint.agents}
          setIsOpen={setShowToolDialog}
        />
      )}
      {showMcpBlock && (
        <MCPToolSelectDialog
          agentId={agentId}
          isOpen={showMcpDialog}
          mcpServerNames={mcpServerNames}
          setIsOpen={setShowMcpDialog}
          endpoint={EModelEndpoint.agents}
        />
      )}
    </div>
  );
}
