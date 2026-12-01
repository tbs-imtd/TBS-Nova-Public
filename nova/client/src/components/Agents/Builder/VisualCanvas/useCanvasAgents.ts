import { useMemo } from 'react';
import type { Agent } from 'librechat-data-provider';
import { useAgentsMapContext } from '~/Providers';
import { useSidebarAgentsQuery } from '~/data-provider';

export interface CanvasAgentMeta {
  id: string;
  /** Display name, or `undefined` when the agent could not be resolved at all. */
  name?: string;
  /** Shape accepted by `renderAgentAvatar`. */
  visual: Pick<Agent, 'category' | 'governance' | 'iconKey' | 'name' | 'visualMode' | 'avatar'>;
  provider?: string;
  model?: string;
  /** True when the current user holds EDIT on this agent, which gates expansion. */
  canEdit: boolean;
  /** False when neither the sidebar list nor the agents map knows this id. */
  isKnown: boolean;
}

export interface CanvasAgentsLookup {
  get: (agentId: string) => CanvasAgentMeta | undefined;
  /** Agents the user can attach — everything known except the ids passed in. */
  all: CanvasAgentMeta[];
  isLoading: boolean;
}

function providerLabel(provider: Agent['provider'] | undefined): string | undefined {
  if (typeof provider === 'string') {
    return provider;
  }
  return (provider as { label?: string } | undefined)?.label;
}

/**
 * Resolves agent metadata for canvas nodes.
 *
 * The sidebar query is preferred over `agentsMap`: its projection carries
 * `canEdit`, `visualMode`, `iconKey`, and `governance`, none of which the
 * `/agents` list projection returns (see `api/models/Agent.js`). `agentsMap`
 * still fills in `provider`/`model`, which the sidebar payload omits.
 */
export default function useCanvasAgents(): CanvasAgentsLookup {
  const agentsMap = useAgentsMapContext();
  const { data: sidebarData, isLoading } = useSidebarAgentsQuery();

  return useMemo(() => {
    const merged = new Map<string, CanvasAgentMeta>();

    for (const sidebarAgent of sidebarData?.data ?? []) {
      if (!sidebarAgent?.id) {
        continue;
      }

      merged.set(sidebarAgent.id, {
        id: sidebarAgent.id,
        name: sidebarAgent.name ?? undefined,
        visual: {
          name: sidebarAgent.name ?? null,
          avatar: sidebarAgent.avatar ?? null,
          visualMode: sidebarAgent.visualMode,
          iconKey: sidebarAgent.iconKey,
          category: sidebarAgent.category,
          governance: sidebarAgent.governance,
        },
        canEdit: sidebarAgent.canEdit === true,
        isKnown: true,
      });
    }

    for (const agent of Object.values(agentsMap ?? {})) {
      if (!agent?.id) {
        continue;
      }

      const existing = merged.get(agent.id);
      merged.set(agent.id, {
        id: agent.id,
        name: existing?.name ?? agent.name ?? undefined,
        visual: existing?.visual ?? {
          name: agent.name ?? null,
          avatar: agent.avatar ?? null,
          visualMode: agent.visualMode,
          iconKey: agent.iconKey,
          category: agent.category,
          governance: agent.governance,
        },
        provider: providerLabel(agent.provider),
        model: agent.model ?? undefined,
        /** Absent from the list projection — only the sidebar payload can grant this. */
        canEdit: existing?.canEdit === true,
        isKnown: true,
      });
    }

    return {
      get: (agentId: string) => merged.get(agentId),
      all: Array.from(merged.values()),
      isLoading,
    };
  }, [agentsMap, sidebarData?.data, isLoading]);
}
