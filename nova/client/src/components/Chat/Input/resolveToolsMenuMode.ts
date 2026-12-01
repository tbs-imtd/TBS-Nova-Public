import { isAgentsEndpoint, isAssistantsEndpoint } from 'librechat-data-provider';
import type { ToolsMenuMode } from './useToolsMenuItems';
import { isEphemeralAgent } from '~/common';

interface ResolveToolsMenuModeOptions {
  endpoint?: string | null;
  agentId?: string | null;
  hideBadgeRow: boolean;
  isProtectedB: boolean;
  researchToolsAvailable: boolean;
}

export default function resolveToolsMenuMode({
  endpoint,
  agentId,
  hideBadgeRow,
  isProtectedB,
  researchToolsAvailable,
}: ResolveToolsMenuModeOptions): ToolsMenuMode {
  if (!endpoint || hideBadgeRow) {
    return 'none';
  }
  if (isAgentsEndpoint(endpoint) && !isEphemeralAgent(agentId)) {
    return isProtectedB ? 'protected_b' : 'skills';
  }
  if (!isAssistantsEndpoint(endpoint)) {
    return 'full';
  }
  return researchToolsAvailable ? 'research' : 'none';
}
