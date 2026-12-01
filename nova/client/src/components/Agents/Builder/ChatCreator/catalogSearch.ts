import { agentDraftBundleV1Schema } from 'librechat-data-provider';
import type {
  AgentBuilderCatalogSearchItemV1,
  AgentBuilderReferenceResolutionV1,
  AgentDraftBundleV1,
} from 'librechat-data-provider';

export function getCatalogSearchSeed(
  resolution: Pick<AgentBuilderReferenceResolutionV1, 'label' | 'ref'>,
): string {
  const label = resolution.label?.trim();
  if (label) {
    return label;
  }
  if (!resolution.ref.startsWith('search:')) {
    return resolution.ref;
  }
  try {
    return decodeURIComponent(resolution.ref.slice('search:'.length));
  } catch (_error) {
    return resolution.ref.slice('search:'.length);
  }
}

function getDraft(bundle: AgentDraftBundleV1, path: string) {
  const match = path.match(/^drafts\.(\d+)\./);
  if (!match) {
    return null;
  }
  return bundle.drafts[Number(match[1])] ?? null;
}

function getIndexedPath(path: string, pattern: RegExp): number | null {
  const match = path.match(pattern);
  return match ? Number(match[1]) : null;
}

export function replaceCatalogSearchReference(
  bundle: AgentDraftBundleV1,
  resolution: Pick<AgentBuilderReferenceResolutionV1, 'kind' | 'path'>,
  item: AgentBuilderCatalogSearchItemV1,
): AgentDraftBundleV1 | null {
  if (!resolution.path) {
    return null;
  }

  const nextBundle = structuredClone(bundle);
  const draft = getDraft(nextBundle, resolution.path);

  if (resolution.kind === 'category' && draft) {
    draft.catalog.category = { ref: item.ref, label: item.label };
  } else if (resolution.kind === 'icon' && draft) {
    draft.direct.visual_identity.icon_ref = item.ref;
  } else if (resolution.kind === 'tool' && draft) {
    const toolIndex = getIndexedPath(resolution.path, /\.catalog\.tool_refs\.(\d+)$/);
    if (toolIndex != null) {
      const current = draft.catalog.tool_refs[toolIndex];
      if (!current || item.kind !== 'builtin') {
        return null;
      }
      draft.catalog.tool_refs[toolIndex] = {
        ...current,
        ref: item.ref,
        label: item.label,
        kind: item.kind,
      };
    } else {
      return null;
    }
  } else if (resolution.kind === 'mcp_tool' && draft) {
    const index = getIndexedPath(resolution.path, /\.catalog\.mcp_tool_refs\.(\d+)$/);
    const current = index == null ? null : draft.catalog.mcp_tool_refs[index];
    if (!current || !item.server_ref || !item.tool_ref) {
      return null;
    }
    draft.catalog.mcp_tool_refs[index] = {
      ...current,
      server_ref: item.server_ref,
      tool_ref: item.tool_ref,
      label: item.label,
    };
  } else if (resolution.kind === 'skill' && draft) {
    const index = getIndexedPath(resolution.path, /\.catalog\.skills\.refs\.(\d+)$/);
    const current = index == null ? null : draft.catalog.skills.refs[index];
    if (!current) {
      return null;
    }
    draft.catalog.skills.refs[index] = {
      ...current,
      ref: item.ref,
      label: item.label,
    };
  } else if (resolution.kind === 'subagent') {
    const relationshipIndex = getIndexedPath(resolution.path, /^relationships\.(\d+)\.to$/);
    if (relationshipIndex != null) {
      const relationship = nextBundle.relationships[relationshipIndex];
      if (!relationship || relationship.to.kind !== 'existing_agent') {
        return null;
      }
      relationship.to.ref = item.ref;
    } else if (draft) {
      const index = getIndexedPath(resolution.path, /\.catalog\.subagents\.refs\.(\d+)$/);
      const current = index == null ? null : draft.catalog.subagents.refs[index];
      if (!current) {
        return null;
      }
      draft.catalog.subagents.refs[index] = {
        ...current,
        ref: item.ref,
        label: item.label,
      };
    } else {
      return null;
    }
  } else {
    return null;
  }

  const parsed = agentDraftBundleV1Schema.safeParse(nextBundle);
  return parsed.success ? parsed.data : null;
}
