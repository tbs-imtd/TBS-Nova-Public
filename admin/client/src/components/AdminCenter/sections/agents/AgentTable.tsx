import { Bot } from 'lucide-react';
import { Spinner } from '@librechat/client';
import type { TAdminAgentListItem } from 'librechat-data-provider';
import SortableHeader from '~/components/AdminCenter/components/SortableHeader';
import { useLocalize } from '~/hooks';
import AgentTableRow from './AgentTableRow';
import AgentExpandedRow from './AgentExpandedRow';
import type { AgentSortField } from './useAgentTableState';

type SortDirection = 'asc' | 'desc';

type AgentTableProps = {
  agents: TAdminAgentListItem[];
  isLoading: boolean;
  sortField: AgentSortField;
  sortDirection: SortDirection;
  onSort: (field: AgentSortField, direction: SortDirection) => void;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: (ids: string[]) => void;
  expandedAgentId: string;
  onExpand: (id: string) => void;
};

export default function AgentTable({
  agents,
  isLoading,
  sortField,
  sortDirection,
  onSort,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  expandedAgentId,
  onExpand,
}: AgentTableProps) {
  const localize = useLocalize();
  const agentIds = agents.map((a) => a.id);
  const allSelected = agents.length > 0 && agentIds.every((id) => selectedIds.has(id));
  const someSelected = !allSelected && agentIds.some((id) => selectedIds.has(id));

  return (
    <div className="overflow-hidden rounded-xl border border-border-light">
      <div className="bg-surface-secondary/50 grid grid-cols-[40px_minmax(0,2fr)_minmax(0,1.2fr)_120px_120px_minmax(0,1fr)_100px_40px] items-center gap-2 border-b border-border-light px-3 py-2">
        <div className="flex items-center justify-center">
          <input
            type="checkbox"
            checked={allSelected}
            ref={(el) => {
              if (el) {
                el.indeterminate = someSelected;
              }
            }}
            onChange={() => onToggleSelectAll(agentIds)}
            className="h-4 w-4 rounded border-border-medium accent-gc-navy"
            aria-label={localize('com_ui_select_all')}
          />
        </div>
        <SortableHeader
          label={localize('com_ui_name')}
          sortKey="name"
          currentSortField={sortField}
          currentSortDirection={sortDirection}
          onSort={onSort}
        />
        <span className="text-xs uppercase text-text-secondary">
          {localize('com_ui_admin_agents_model')}
        </span>
        <SortableHeader
          label={localize('com_ui_admin_agents_status_label')}
          sortKey="status"
          currentSortField={sortField}
          currentSortDirection={sortDirection}
          onSort={onSort}
        />
        <span className="text-xs uppercase text-text-secondary">
          {localize('com_ui_admin_agents_visibility_label')}
        </span>
        <SortableHeader
          label={localize('com_ui_admin_agents_owner')}
          sortKey="owner"
          currentSortField={sortField}
          currentSortDirection={sortDirection}
          onSort={onSort}
        />
        <SortableHeader
          label={localize('com_ui_admin_agents_updated')}
          sortKey="updatedAt"
          currentSortField={sortField}
          currentSortDirection={sortDirection}
          onSort={onSort}
        />
        <span />
      </div>

      {isLoading && (
        <div className="flex justify-center py-12">
          <Spinner className="h-5 w-5" />
        </div>
      )}
      {!isLoading && agents.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-text-secondary">
          <Bot className="h-8 w-8 text-text-tertiary" />
          <p className="text-sm">{localize('com_ui_admin_agents_empty')}</p>
        </div>
      )}
      {!isLoading && agents.length > 0 && (
        <div>
          {agents.map((agent) => (
            <div key={agent.id}>
              <AgentTableRow
                agent={agent}
                isSelected={selectedIds.has(agent.id)}
                isExpanded={expandedAgentId === agent.id}
                onSelect={() => onToggleSelect(agent.id)}
                onExpand={() => onExpand(expandedAgentId === agent.id ? '' : agent.id)}
              />
              {expandedAgentId === agent.id && <AgentExpandedRow agentId={agent.id} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
