import { AgentCapabilities, ArtifactModes, Tools } from 'librechat-data-provider';
import { InteractionMode } from '../interaction';
import {
  getInteractionCapabilityDefaults,
  shouldEnforceModeDefault,
  shouldMigrateLegacyPreference,
  shouldRestoreModePreference,
} from '../interactionCapabilities';

describe('interaction capability defaults', () => {
  it('keeps Chat lightweight while enabling web search and skills', () => {
    expect(getInteractionCapabilityDefaults(InteractionMode.chat, false)).toEqual({
      file_search: false,
      execute_code: false,
      web_search: true,
      artifacts: '',
      skills: true,
    });
  });

  it('enables Work capabilities and web search', () => {
    expect(getInteractionCapabilityDefaults(InteractionMode.work, false)).toEqual({
      file_search: false,
      execute_code: true,
      web_search: true,
      artifacts: ArtifactModes.DEFAULT,
      skills: true,
    });
  });

  it('keeps Protected B web search off in both modes', () => {
    expect(getInteractionCapabilityDefaults(InteractionMode.chat, true).web_search).toBe(false);
    expect(getInteractionCapabilityDefaults(InteractionMode.work, true).web_search).toBe(false);
  });

  it('migrates legacy Work capabilities into Work only', () => {
    expect(shouldMigrateLegacyPreference(InteractionMode.chat, Tools.execute_code)).toBe(false);
    expect(shouldMigrateLegacyPreference(InteractionMode.work, Tools.execute_code)).toBe(false);
    expect(shouldMigrateLegacyPreference(InteractionMode.chat, Tools.web_search)).toBe(true);
  });

  it('keeps mode defaults authoritative for Work-only capabilities', () => {
    expect(shouldRestoreModePreference(InteractionMode.chat, AgentCapabilities.skills)).toBe(true);
    expect(shouldRestoreModePreference(InteractionMode.work, Tools.execute_code)).toBe(false);
    expect(shouldEnforceModeDefault(InteractionMode.chat, false, AgentCapabilities.skills)).toBe(
      true,
    );
    expect(shouldEnforceModeDefault(InteractionMode.chat, false, AgentCapabilities.artifacts)).toBe(
      true,
    );
    expect(shouldEnforceModeDefault(InteractionMode.work, false, Tools.execute_code)).toBe(true);
  });
});
