import { AgentCapabilities, ArtifactModes, Tools } from 'librechat-data-provider';
import type { TEphemeralAgent } from 'librechat-data-provider';
import { InteractionMode } from './interaction';

const workOnlyCapabilities = new Set<string>([Tools.execute_code, AgentCapabilities.artifacts]);

export function isInteractionModeManagedCapability(capability: string): boolean {
  return workOnlyCapabilities.has(capability);
}

export function getInteractionCapabilityDefaults(
  interactionMode: InteractionMode,
  isProtectedB: boolean,
): Partial<TEphemeralAgent> {
  const isWorkMode = interactionMode === InteractionMode.work;

  return {
    file_search: false,
    execute_code: isWorkMode,
    web_search: !isProtectedB,
    [AgentCapabilities.artifacts]: isWorkMode ? ArtifactModes.DEFAULT : '',
    [AgentCapabilities.skills]: true,
  };
}

export function shouldRestoreModePreference(
  _interactionMode: InteractionMode,
  capability: string,
): boolean {
  return !isInteractionModeManagedCapability(capability);
}

export function shouldMigrateLegacyPreference(
  _interactionMode: InteractionMode,
  capability: string,
): boolean {
  return !isInteractionModeManagedCapability(capability);
}

export function shouldEnforceModeDefault(
  _interactionMode: InteractionMode,
  _isProtectedB: boolean,
  capability: string,
): boolean {
  return (
    capability === Tools.web_search ||
    capability === AgentCapabilities.skills ||
    isInteractionModeManagedCapability(capability)
  );
}
