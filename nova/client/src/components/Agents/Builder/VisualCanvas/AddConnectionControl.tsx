import { ControlCombobox } from '@librechat/client';
import { Info } from 'lucide-react';
import type { OptionWithIcon } from '~/common';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import type { ConnectionKind } from './types';

const KIND_LABEL_KEYS: Record<ConnectionKind, string> = {
  handoff: 'com_agents_visual_edge_handoff',
  direct: 'com_agents_visual_edge_direct',
  spawn: 'com_agents_visual_edge_spawn',
};

const KIND_HINT_KEYS: Record<ConnectionKind, string> = {
  handoff: 'com_agents_visual_kind_handoff_hint',
  direct: 'com_agents_visual_kind_direct_hint',
  spawn: 'com_agents_visual_kind_spawn_hint',
};

/**
 * Picks the connection kind before the target agent, because the kind decides
 * which agent field is written: `handoff`/`direct` append to `edges`, `spawn`
 * appends to `subagents.agent_ids`.
 */
export default function AddConnectionControl({
  kind,
  onKindChange,
  availableKinds,
  agents,
  onSelectAgent,
  willEnableSubagents = false,
}: {
  kind: ConnectionKind;
  onKindChange: (kind: ConnectionKind) => void;
  availableKinds: ConnectionKind[];
  agents: OptionWithIcon[];
  onSelectAgent: (agentId: string) => void;
  /**
   * True when subagents are off for this agent, so adding one would turn the
   * capability on. Surfaced rather than done silently.
   */
  willEnableSubagents?: boolean;
}) {
  const localize = useLocalize();

  return (
    /** Lives in the toolbar row now, so it lays out horizontally and never floats. */
    <div className="flex items-center gap-2">
      {availableKinds.length > 1 && (
        <div
          className="flex gap-1 rounded-lg bg-surface-secondary p-0.5"
          role="radiogroup"
          aria-label={localize('com_agents_visual_connection_kind')}
        >
          {availableKinds.map((availableKind) => (
            <button
              key={availableKind}
              type="button"
              role="radio"
              aria-checked={kind === availableKind}
              onClick={() => onKindChange(availableKind)}
              title={localize(KIND_HINT_KEYS[availableKind])}
              className={cn(
                'flex-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
                kind === availableKind
                  ? 'bg-surface-primary text-text-primary shadow-sm'
                  : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {localize(KIND_LABEL_KEYS[availableKind])}
            </button>
          ))}
        </div>
      )}
      <div className="w-52">
        <ControlCombobox
          isCollapsed={false}
          selectedValue=""
          setValue={onSelectAgent}
          items={agents}
          selectPlaceholder={localize('com_agents_visual_add_connection')}
          searchPlaceholder={localize('com_ui_search')}
          className="h-8 border-border-medium bg-surface-primary text-xs"
          containerClassName="px-0"
          ariaLabel={localize('com_agents_visual_add_connection')}
        />
      </div>
      {kind === 'spawn' && willEnableSubagents ? (
        <span
          className="flex items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-1 text-[11px] text-amber-700 dark:text-amber-400"
          title={localize('com_agents_visual_spawn_will_enable')}
        >
          <Info className="size-3 shrink-0" aria-hidden="true" />
          {localize('com_agents_visual_spawn_will_enable_short')}
        </span>
      ) : null}
    </div>
  );
}
