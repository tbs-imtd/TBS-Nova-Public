/* `useLocalStorage`
 *
 * Features:
 *  - JSON Serializing
 *  - Also value will be updated everywhere, when value updated (via `storage` event)
 */

import { useEffect, useState } from 'react';

export default function useLocalStorage<T>(key: string, defaultValue: T): [T, (value: T) => void] {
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

    if (!item) {
      localStorage.setItem(key, JSON.stringify(defaultValue));
    }

    const { value: parsedValue, ok } = parseStoredValue(item);
    if (!ok) {
      localStorage.setItem(key, JSON.stringify(defaultValue));
    }
    setValue(parsedValue);

    function handler(e: StorageEvent) {
      if (e.key !== key) {
        return;
      }

      const lsi = localStorage.getItem(key);
      const { value: parsedValue, ok } = parseStoredValue(lsi);
      if (!ok) {
        localStorage.setItem(key, JSON.stringify(defaultValue));
      }
      setValue(parsedValue);
    }

    window.addEventListener('storage', handler);

    return () => {
      window.removeEventListener('storage', handler);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setValueWrap = (value: T) => {
    try {
      setValue(value);

      localStorage.setItem(key, JSON.stringify(value));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new StorageEvent('storage', { key }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  return [value, setValueWrap];
}
