import { isValidElementType } from 'react-is';
import en from '~/locales/en/translation.json';
import { registry } from '../registry';
import { TABS } from '../types';

const validTabSections = new Map(TABS.map((t) => [t.id, new Set(t.sections.map((s) => s.id))]));
const ctx = {
  balanceEnabled: true,
  hasAnyPersonalizationFeature: true,
  hasMemoryOptOut: true,
  hasRemoteAgents: true,
  hasUserProvidedEndpoints: true,
  hasMultiConvo: true,
  hasPrompts: true,
  hasSkills: true,
  isLocalProvider: true,
  twoFactorEnabled: true,
  allowAccountDeletion: true,
  aboutEnabled: true,
  engineTTS: 'browser',
};

describe('settings registry', () => {
  it('has unique ids', () => {
    const ids = registry.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('exposes the Skills command only when Skills are available', () => {
    const dollarCommand = registry.find((entry) => entry.id === 'dollarCommand');

    expect(dollarCommand).toBeDefined();
    expect(dollarCommand?.show?.(ctx)).toBe(true);
  });

  it('keeps technical settings registered but hidden from Nova users', () => {
    const hiddenIds = [
      'providerApiKeys',
      'agentApiKeys',
      'revokeKeys',
      'deleteCache',
      'cacheTTS',
      'twoFactor',
      'backupCodes',
      'tokenCredits',
      'autoRefill',
    ];

    for (const id of hiddenIds) {
      const entry = registry.find((candidate) => candidate.id === id);
      expect(entry).toBeDefined();
      expect(entry?.show?.(ctx)).toBe(false);
    }
  });

  it('places profile display and activity usage in their approved tabs', () => {
    expect(registry.find((entry) => entry.id === 'usernameDisplay')).toMatchObject({
      tab: 'account',
      section: 'profile',
    });
    expect(registry.find((entry) => entry.id === 'usageActivity')).toMatchObject({
      tab: 'balance',
      section: 'usage',
    });
  });

  it('references a valid tab and section for every entry', () => {
    for (const entry of registry) {
      const sections = validTabSections.get(entry.tab);
      expect(sections).toBeDefined();
      expect(sections!.has(entry.section)).toBe(true);
    }
  });

  it('uses label keys that exist in the English locale', () => {
    for (const entry of registry) {
      expect(en).toHaveProperty(entry.labelKey);
    }
  });

  it('has a renderable Component for every entry', () => {
    for (const entry of registry) {
      expect(isValidElementType(entry.Component)).toBe(true);
    }
  });
});
