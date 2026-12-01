import { useEffect } from 'react';
import { useWatch } from 'react-hook-form';
import useElementWidth from './useElementWidth';
import { GitBranch, Sparkles, Undo2, Users, Wrench } from 'lucide-react';
import type { AgentForm } from '~/common';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import { AGENT_BUILDER_TOUR_ANCHORS } from '~/components/Tour/registry/agentBuilder';
import AddConnectionControl from './AddConnectionControl';
import type { CanvasVisibility } from './useCanvasGraph';
import type { ConnectionKind } from './types';

/** Below this the toolbar cannot fit full labels plus every control on one row. */
const CONDENSE_BELOW_PX = 860;

export type SummaryFocus = 'skills' | 'subagents' | 'tools' | 'connections' | 'capabilities';

interface CanvasToolbarProps {
  visibility: CanvasVisibility;
  skillNames: string[];
  onFocus: (focus: SummaryFocus) => void;
  activeFocus?: SummaryFocus;
  connectionKind: ConnectionKind;
  onConnectionKindChange: (kind: ConnectionKind) => void;
  availableKinds: ConnectionKind[];
  agents: React.ComponentProps<typeof AddConnectionControl>['agents'];
  onSelectAgent: (agentId: string) => void;
  willEnableSubagents: boolean;
  onUndo: () => void;
  canUndo: boolean;
  pendingUndoLabelKey?: string;
  /** Told the density the toolbar settled on, so view controls can move. */
  onDensityChange?: (isCondensed: boolean) => void;
}

/**
 * A single strip above the canvas holding the agent summary, the connection
 * picker and the view controls.
 *
 * These used to float over the graph. On a 1080x650 laptop that chrome covered a
 * third of the canvas and sat directly on top of nodes, so it now occupies its
 * own row and the graph gets the rest of the space uncontested.
 */
export default function CanvasToolbar({
  visibility,
  skillNames,
  onFocus,
  activeFocus,
  connectionKind,
  onConnectionKindChange,
  availableKinds,
  agents,
  onSelectAgent,
  willEnableSubagents,
  onUndo,
  canUndo,
  pendingUndoLabelKey,
  onDensityChange,
}: CanvasToolbarProps) {
  const localize = useLocalize();
  const { ref: toolbarRef, width } = useElementWidth<HTMLDivElement>();
  /**
   * Full content needs about 895px. Below this the labels go and the view
   * controls move to the canvas, which together free roughly 330px.
   */
  const isCondensed = width > 0 && width < CONDENSE_BELOW_PX;

  useEffect(() => {
    onDensityChange?.(isCondensed);
  }, [isCondensed, onDensityChange]);
  const skillsActive = useWatch<AgentForm, 'skills_enabled'>({ name: 'skills_enabled' });
  const subagents = useWatch<AgentForm, 'subagents'>({ name: 'subagents' });
  const tools = useWatch<AgentForm, 'tools'>({ name: 'tools' });
  const chainAgentIds = useWatch<AgentForm, 'agent_ids'>({ name: 'agent_ids' });
  const routedEdges = useWatch<AgentForm, 'edges'>({ name: 'edges' });

  const subagentCount =
    subagents?.enabled === true
      ? (subagents.agent_ids?.length ?? 0) + (subagents.allowSelf !== false ? 1 : 0)
      : 0;
  const connectionCount =
    (routedEdges?.length ?? 0) + (visibility.chain ? (chainAgentIds?.length ?? 0) : 0);

  let skillsValue = localize('com_ui_disabled');
  if (skillsActive === true) {
    skillsValue = skillNames.length > 0 ? String(skillNames.length) : localize('com_ui_all_proper');
  }

  return (
    <div
      ref={toolbarRef}
      data-tour-anchor={AGENT_BUILDER_TOUR_ANCHORS.visualToolbar}
      /** `flex-nowrap`: wrapping to a second row is the thing being prevented. */
      className="flex shrink-0 flex-nowrap items-center gap-2 overflow-hidden border-b border-border-light bg-surface-primary px-3 py-1.5"
    >
      <div className="flex items-center gap-1">
        {visibility.skills ? (
          <SummaryPill
            icon={<Sparkles className="size-3.5" aria-hidden="true" />}
            label={localize('com_ui_skills')}
            value={skillsValue}
            isActive={activeFocus === 'skills'}
            onClick={() => onFocus('skills')}
            isCondensed={isCondensed}
          />
        ) : null}
        {visibility.subagents ? (
          <SummaryPill
            icon={<Users className="size-3.5" aria-hidden="true" />}
            label={localize('com_ui_agent_subagents')}
            value={subagentCount > 0 ? String(subagentCount) : localize('com_ui_disabled')}
            isActive={activeFocus === 'subagents'}
            onClick={() => onFocus('subagents')}
            isCondensed={isCondensed}
          />
        ) : null}
        {visibility.tools ? (
          <SummaryPill
            icon={<Wrench className="size-3.5" aria-hidden="true" />}
            label={localize('com_agents_builder_tools_title')}
            value={(tools?.length ?? 0) > 0 ? String(tools?.length) : localize('com_ui_none')}
            isActive={activeFocus === 'tools'}
            onClick={() => onFocus('tools')}
            isCondensed={isCondensed}
          />
        ) : null}
        <SummaryPill
          icon={<GitBranch className="size-3.5" aria-hidden="true" />}
          label={localize('com_agents_visual_summary_connections')}
          value={connectionCount > 0 ? String(connectionCount) : localize('com_ui_none')}
          isActive={activeFocus === 'connections'}
          onClick={() => onFocus('connections')}
          isCondensed={isCondensed}
        />
      </div>

      <div className="ml-auto flex items-center gap-2">
        <AddConnectionControl
          kind={connectionKind}
          onKindChange={onConnectionKindChange}
          availableKinds={availableKinds}
          agents={agents}
          onSelectAgent={onSelectAgent}
          willEnableSubagents={willEnableSubagents}
        />

        <div className="flex items-center gap-0.5 rounded-lg border border-border-light p-0.5">
          <ToolbarIconButton
            onClick={onUndo}
            disabled={!canUndo}
            label={localize('com_agents_visual_undo')}
            title={
              pendingUndoLabelKey
                ? localize('com_agents_visual_undo_var', { 0: localize(pendingUndoLabelKey) })
                : localize('com_agents_visual_undo')
            }
          >
            <Undo2 className="size-3.5" aria-hidden="true" />
          </ToolbarIconButton>
        </div>
      </div>
    </div>
  );
}

function SummaryPill({
  icon,
  label,
  value,
  isActive,
  onClick,
  isCondensed,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  isActive: boolean;
  onClick: () => void;
  /** Drops the visible label; the name stays in the tooltip and accessible name. */
  isCondensed: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isActive}
      aria-label={`${label}: ${value}`}
      title={`${label}: ${value}`}
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors hover:bg-surface-hover',
        isActive && 'bg-surface-hover',
      )}
    >
      <span className="text-text-secondary">{icon}</span>
      {isCondensed ? null : <span className="font-medium text-text-primary">{label}</span>}
      <span className="rounded bg-surface-secondary px-1 text-text-secondary">{value}</span>
    </button>
  );
}

function ToolbarIconButton({
  onClick,
  label,
  title,
  disabled = false,
  children,
}: {
  onClick: () => void;
  /** Stable accessible name; must not change with transient state. */
  label: string;
  /** Optional richer tooltip, e.g. naming the action that would be undone. */
  title?: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      className="flex size-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
