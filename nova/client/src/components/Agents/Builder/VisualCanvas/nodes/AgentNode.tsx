import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  FileSearch,
  Globe,
  Loader2,
  Lock,
  Plug,
  RefreshCw,
  Server,
  Shapes,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
  Users,
} from 'lucide-react';
import type { NodeProps } from '@xyflow/react';
import { cn, renderAgentAvatar } from '~/utils';
import { useLocalize } from '~/hooks';
import type { AgentCapabilityKey, AgentFlowNode } from '../types';
import { useCanvasGeometry } from '../geometry';

/** Capability flags render as a glyph cluster, not as separate canvas nodes. */
const CAPABILITY_ICONS: Record<AgentCapabilityKey, React.ComponentType<{ className?: string }>> = {
  execute_code: Code2,
  web_search: Globe,
  file_search: FileSearch,
  artifacts: Shapes,
  knowledge: BookOpen,
  actions: Plug,
};

/** How many skill and tool chips fit before collapsing into a "+N" chip. */
const MAX_VISIBLE_SKILL_CHIPS = 2;
const MAX_VISIBLE_TOOL_CHIPS = 2;

const RELATION_RING: Record<string, string> = {
  current: 'border-surface-submit ring-2 ring-surface-submit/30',
  handoff: 'border-purple-400 ring-1 ring-purple-400/30',
  direct: 'border-blue-400 ring-1 ring-blue-400/30',
  spawn: 'border-amber-400 ring-1 ring-amber-400/30',
  chain: 'border-border-medium ring-1 ring-border-medium/40',
};

function Chip({
  icon,
  label,
  title,
  isMuted = false,
}: {
  icon?: React.ReactNode;
  label: string;
  title: string;
  /** Unresolved skills and disconnected MCP servers read as provisional. */
  isMuted?: boolean;
}) {
  return (
    <span
      className={cn(
        'flex max-w-[92px] items-center gap-1 rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px]',
        isMuted ? 'text-text-tertiary' : 'text-text-secondary',
      )}
      title={title}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}

function AgentNode({ id, data, selected }: NodeProps<AgentFlowNode>) {
  const localize = useLocalize();
  const geometry = useCanvasGeometry();
  const {
    agent,
    label,
    modelBadge,
    relation,
    canEdit,
    isCurrent,
    connectionCount,
    ownerAgentId,
    expansion,
    attachments,
    subagentCount,
    hasSelfSpawn,
    onToggleExpand,
    onOpenAgent,
    onRemove,
  } = data;

  const skills = attachments?.skills ?? [];
  const tools = attachments?.tools ?? [];
  const visibleSkills = skills.slice(0, MAX_VISIBLE_SKILL_CHIPS);
  const visibleTools = tools.slice(0, MAX_VISIBLE_TOOL_CHIPS);
  const overflowCount = skills.length - visibleSkills.length + (tools.length - visibleTools.length);
  const overflowTitle = [...skills, ...tools]
    .slice(visibleSkills.length + visibleTools.length)
    .map((item) => item.label)
    .join(', ');
  const capabilityTitle = (attachments?.capabilities ?? [])
    .map((item) => (item.detail ? `${item.label} (${item.detail})` : item.label))
    .join(', ');
  const hasAttachments =
    attachments?.allSkills === true ||
    skills.length > 0 ||
    tools.length > 0 ||
    (attachments?.capabilities.length ?? 0) > 0 ||
    (subagentCount ?? 0) > 0 ||
    hasSelfSpawn === true;

  const isNested = Boolean(ownerAgentId);
  const canOpen = canEdit && typeof onOpenAgent === 'function';
  const canRemove =
    !isCurrent && !isNested && connectionCount > 0 && typeof onRemove === 'function';
  const removeLabel = localize(
    connectionCount > 1
      ? 'com_agents_visual_remove_all_connections'
      : 'com_agents_visual_remove_connection',
  );

  let expandIcon: React.ReactNode = null;
  let expandTitle = '';

  if (expansion === 'loading') {
    expandIcon = <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />;
    expandTitle = localize('com_ui_loading');
  } else if (expansion === 'forbidden') {
    expandIcon = <Lock className="size-3.5" aria-hidden="true" />;
    expandTitle = localize('com_agents_visual_expand_forbidden');
  } else if (expansion === 'expanded') {
    expandIcon = <ChevronDown className="size-3.5" aria-hidden="true" />;
    expandTitle = localize('com_agents_visual_collapse');
  } else if (expansion === 'collapsed') {
    expandIcon = <ChevronRight className="size-3.5" aria-hidden="true" />;
    expandTitle = localize('com_agents_visual_expand');
  }

  return (
    <div
      className={cn(
        'relative rounded-xl border bg-surface-primary px-3 py-2.5 shadow-sm transition-shadow hover:shadow-md',
        RELATION_RING[relation] ?? 'border-border-light',
        isNested && 'opacity-90 shadow-none',
        selected && 'ring-2 ring-surface-submit',
      )}
      style={{ width: geometry.nodeWidth }}
    >
      <Handle type="target" position={Position.Left} className="!bg-border-medium" />

      <div className="flex items-start gap-2.5">
        {renderAgentAvatar(agent, { size: 'sm' })}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text-primary" title={label}>
            {label}
          </p>
          {modelBadge && (
            <p className="truncate text-[10px] text-text-tertiary" title={modelBadge}>
              {modelBadge}
            </p>
          )}
        </div>
        {expandIcon && (
          <button
            type="button"
            className={cn(
              'nodrag nopan mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors',
              expansion === 'forbidden'
                ? 'cursor-not-allowed text-text-tertiary'
                : 'hover:bg-surface-hover hover:text-text-primary',
            )}
            onClick={() => {
              if (expansion === 'forbidden' || expansion === 'loading') {
                return;
              }
              onToggleExpand?.(id);
            }}
            aria-label={expandTitle}
            aria-expanded={expansion === 'expanded'}
            aria-disabled={expansion === 'forbidden' || expansion === 'loading'}
            title={expandTitle}
          >
            {expandIcon}
          </button>
        )}
      </div>

      {hasAttachments ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {attachments?.allSkills === true ? (
            <Chip
              icon={<Sparkles className="size-2.5" aria-hidden="true" />}
              label={localize('com_ui_all_proper')}
              title={localize('com_agents_visual_all_skills')}
            />
          ) : null}
          {visibleSkills.map((skill) => (
            <Chip
              key={skill.id}
              icon={
                skill.source === 'deployment' ? (
                  <ShieldCheck
                    className="size-2.5 text-green-700 dark:text-green-400"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles className="size-2.5" aria-hidden="true" />
                )
              }
              label={skill.label}
              title={`${localize('com_ui_skills')}: ${skill.label}`}
              isMuted={skill.isUnresolved === true}
            />
          ))}
          {visibleTools.map((tool) => (
            <Chip
              key={tool.id}
              icon={
                tool.serverName ? (
                  <Server className="size-2.5" aria-hidden="true" />
                ) : (
                  <Wrench className="size-2.5" aria-hidden="true" />
                )
              }
              label={tool.groupCount ? `${tool.label} ${tool.groupCount}` : tool.label}
              title={`${localize('com_agents_builder_tools_title')}: ${tool.label}`}
              isMuted={tool.isConnected === false}
            />
          ))}
          {overflowCount > 0 ? <Chip label={`+${overflowCount}`} title={overflowTitle} /> : null}
          {(attachments?.capabilities.length ?? 0) > 0 ? (
            <span
              className="flex items-center gap-0.5 rounded-full bg-surface-secondary px-1.5 py-0.5 text-text-secondary"
              title={capabilityTitle}
            >
              {attachments?.capabilities.map(({ capability }) => {
                const Icon = CAPABILITY_ICONS[capability];
                return <Icon key={capability} className="size-2.5" />;
              })}
            </span>
          ) : null}
          {(subagentCount ?? 0) > 0 ? (
            <Chip
              icon={<Users className="size-2.5" aria-hidden="true" />}
              label={String(subagentCount)}
              title={localize('com_ui_agent_subagents')}
            />
          ) : null}
          {hasSelfSpawn === true ? (
            <Chip
              icon={<RefreshCw className="size-2.5" aria-hidden="true" />}
              label={localize('com_agents_visual_self_spawn_short')}
              title={localize('com_ui_agent_subagents_allow_self')}
            />
          ) : null}
        </div>
      ) : null}

      {isCurrent && (
        <div className="mt-1.5 text-center text-[10px] font-medium uppercase tracking-wider text-surface-submit">
          {localize('com_agents_visual_current')}
        </div>
      )}

      {selected && !isCurrent && (
        <div className="nodrag nopan absolute -right-2 -top-2 flex gap-1">
          {canOpen && (
            <button
              type="button"
              className="flex size-6 items-center justify-center rounded-full border border-border-light bg-surface-primary text-text-secondary shadow-sm transition hover:bg-surface-hover"
              onClick={() => onOpenAgent(id)}
              aria-label={localize('com_agents_visual_open_agent')}
              title={localize('com_agents_visual_open_agent')}
            >
              <ExternalLink className="size-3" aria-hidden="true" />
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              className="flex size-6 items-center justify-center rounded-full border border-red-200 bg-surface-primary text-red-500 shadow-sm transition hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950"
              onClick={() => onRemove?.(id)}
              aria-label={removeLabel}
              title={removeLabel}
            >
              <Trash2 className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <Handle
        type="source"
        position={Position.Right}
        isConnectable={isCurrent}
        className="!bg-border-medium"
      />
    </div>
  );
}

export default memo(AgentNode);
