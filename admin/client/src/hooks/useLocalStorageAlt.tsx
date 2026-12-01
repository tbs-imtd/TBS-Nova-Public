/* `useLocalStorage`
 *
 * Features:
 *  - JSON Serializing
 *  - Also value will be updated everywhere, when value updated (via `storage` event)
 */

import { useEffect, useState, useCallback } from 'react';

export default function useLocalStorage<T>(
  key: string,
  defaultValue: T,
  globalSetState?: (value: T) => void,
  storageCondition?: (value: T, rawCurrentValue?: string | null) => boolean,
): [T, (value: T) => void] {
  const [value, setValue] = useState(defaultValue);

  const parseStoredValue = (raw: string | null): { value: T; ok: boolean } => {
    if (raw == null || raw === '' || raw === 'undefined') {
      return { value: defaultValue, ok: false };
    }

    try {
      return { value: JSON.parse(raw) as T, ok: true };
    } catch (error) {
      console.warn(`Failed to parse localStorage value for "${key}"`, error);
      return { value: defaultValue, ok: false };
    }
  };

  useEffect(() => {
    const item = localStorage.getItem(key);

    if (!item && !storageCondition) {
      localStorage.setItem(key, JSON.stringify(defaultValue));
    } else if (!item && storageCondition && storageCondition(defaultValue)) {
      localStorage.setItem(key, JSON.stringify(defaultValue));
    }

    const { value: parsedValue, ok } = parseStoredValue(item);
    if (!ok && (!storageCondition || storageCondition(defaultValue, item))) {
      localStorage.setItem(key, JSON.stringify(defaultValue));
    }
    setValue(parsedValue);
    if (globalSetState) {
      globalSetState(parsedValue);
    }

    function handler(e: StorageEvent) {
      if (e.key !== key) {
        return;
      }

      const lsi = localStorage.getItem(key);
      const { value: parsedValue, ok } = parseStoredValue(lsi);
      if (!ok && (!storageCondition || storageCondition(defaultValue, lsi))) {
        localStorage.setItem(key, JSON.stringify(defaultValue));
      }
      setValue(parsedValue);
    }

    window.addEventListener('storage', handler);

    return () => {
      window.removeEventListener('storage', handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, globalSetState]);

  const setValueWrap = useCallback(
    (value: T) => {
      try {
        setValue(value);
        const storeLocal = () => {
          localStorage.setItem(key, JSON.stringify(value));
          window?.dispatchEvent(new StorageEvent('storage', { key }));
        };
        if (!storageCondition) {
          storeLocal();
        } else if (storageCondition(value, localStorage.getItem(key))) {
          storeLocal();
        }
        globalSetState?.(value);
      } catch (e) {
        console.error(e);
      }
    },
    [key, globalSetState, storageCondition],
  );

  return [value, setValueWrap];
}
