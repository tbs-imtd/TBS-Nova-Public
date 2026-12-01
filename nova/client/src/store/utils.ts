import { SettingsViews, auditUserSettingChange } from 'librechat-data-provider';
import { atom, DefaultValue } from 'recoil';
import type { AtomEffect } from 'recoil';
import type { ClientSettingsAuditKey, ClientSettingsAuditRequest } from 'librechat-data-provider';

type LocalStorageAuditOptions = {
  settingKey: ClientSettingsAuditKey;
};

type AtomWithLocalStorageOptions = {
  audit?: LocalStorageAuditOptions;
};

type JestMockableFunction = {
  _isMockFunction?: boolean;
};

let currentSettingsAuditView = SettingsViews.default;

const shouldAuditUserSettingChange = (): boolean => {
  return (
    process.env.JEST_WORKER_ID === undefined ||
    (auditUserSettingChange as JestMockableFunction)._isMockFunction === true
  );
};

const normalizeAuditValue = (
  value: unknown,
): ClientSettingsAuditRequest['newValue'] | undefined => {
  if (value == null) {
    return null;
  }

  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return value;
  }

  return undefined;
};

export const settingsViewTrackerEffect = (): AtomEffect<SettingsViews> => {
  return ({ onSet }) => {
    onSet((newValue) => {
      currentSettingsAuditView = newValue;
    });
  };
};

// Improved helper function to create atoms with localStorage
export function atomWithLocalStorage<T>(
  key: string,
  defaultValue: T,
  options?: AtomWithLocalStorageOptions,
) {
  return atom<T>({
    key,
    default: defaultValue,
    effects_UNSTABLE: [
      ({ setSelf, onSet }) => {
        const savedValue = localStorage.getItem(key);
        if (savedValue !== null) {
          try {
            const parsedValue = JSON.parse(savedValue);
            setSelf(parsedValue);
          } catch (e) {
            console.error(
              `Error parsing localStorage key "${key}", \`savedValue\`: defaultValue, error:`,
              e,
            );
            localStorage.setItem(key, JSON.stringify(defaultValue));
            setSelf(defaultValue);
          }
        }

        onSet((newValue: T, oldValue: T | DefaultValue, isReset) => {
          if (oldValue instanceof DefaultValue) {
            return;
          }

          const nextValue = isReset ? defaultValue : newValue;
          localStorage.setItem(key, JSON.stringify(nextValue));

          if (!options?.audit) {
            return;
          }

          if (JSON.stringify(nextValue) === JSON.stringify(oldValue)) {
            return;
          }

          const oldAuditValue = normalizeAuditValue(oldValue);
          const newAuditValue = normalizeAuditValue(nextValue);
          if (oldAuditValue === undefined || newAuditValue === undefined) {
            return;
          }

          if (!shouldAuditUserSettingChange()) {
            return;
          }

          void auditUserSettingChange({
            settingKey: options.audit.settingKey,
            oldValue: oldAuditValue,
            newValue: newAuditValue,
            settingsView: currentSettingsAuditView,
            source: 'client-local-storage',
          }).catch((error) => {
            console.error(`Error auditing localStorage key "${key}"`, error);
          });
        });
      },
    ],
  });
}
