import { AlertTriangle, X } from 'lucide-react';
import { useFormContext } from 'react-hook-form';
import { AgentCapabilities, Constants, isActionTool } from 'librechat-data-provider';

import type { TPlugin } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const capabilityToolIds = new Set<string>(Object.values(AgentCapabilities));

export function getLegacyAgentToolIds(
  tools: string[] | undefined,
  regularTools: TPlugin[] | undefined,
): string[] {
  const retiredToolIds = new Set((regularTools ?? []).map((tool) => tool.pluginKey));
  const legacyToolIds: string[] = [];

  for (const toolId of tools ?? []) {
    if (
      !retiredToolIds.has(toolId) ||
      capabilityToolIds.has(toolId) ||
      isActionTool(toolId) ||
      toolId.includes(Constants.mcp_delimiter)
    ) {
      continue;
    }
    legacyToolIds.push(toolId);
  }

  return legacyToolIds;
}

export default function LegacyAgentTools({
  toolIds,
  regularTools,
  compact = false,
}: {
  toolIds: string[];
  regularTools?: TPlugin[];
  compact?: boolean;
}) {
  const localize = useLocalize();
  const { getValues, setValue } = useFormContext<AgentForm>();
  const toolNames = new Map((regularTools ?? []).map((tool) => [tool.pluginKey, tool.name]));

  if (toolIds.length === 0) {
    return null;
  }

  const removeTool = (toolId: string) => {
    const remainingTools = (getValues('tools') ?? []).filter((id) => id !== toolId);
    setValue('tools', remainingTools, { shouldDirty: true, shouldTouch: true });
  };

  return (
    <div
      className="rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30"
      data-testid="legacy-agent-tools"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-amber-950 dark:text-amber-100">
            {localize('com_agents_builder_legacy_tools_title')}
          </p>
          <p
            className={cn(
              'mt-1 text-amber-900 dark:text-amber-200',
              compact ? 'text-xs' : 'text-sm',
            )}
          >
            {localize('com_agents_builder_legacy_tools_desc')}
          </p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5">
        {toolIds.map((toolId) => {
          const toolName = toolNames.get(toolId) ?? toolId;
          return (
            <div
              key={toolId}
              className="flex items-center gap-2 rounded-lg border border-amber-200 bg-white/70 px-2.5 py-2 text-sm dark:border-amber-900 dark:bg-black/15"
            >
              <span className="min-w-0 flex-1 truncate text-text-primary">{toolName}</span>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                {localize('com_agents_builder_legacy_tool_badge')}
              </span>
              <button
                type="button"
                onClick={() => removeTool(toolId)}
                className="rounded p-1 text-amber-800 transition hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/60"
                aria-label={localize('com_agents_builder_remove_legacy_tool', { 0: toolName })}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
