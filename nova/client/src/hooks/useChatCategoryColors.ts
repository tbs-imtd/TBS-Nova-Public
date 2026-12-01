import { useCallback, useMemo } from 'react';
import useLocalStorage from './useLocalStorage';

export type TChatCategoryColors = Record<string, string>;

export const CHAT_CATEGORY_COLORS_STORAGE_KEY = 'chatCategoryColors';

export const CHAT_CATEGORY_COLOR_PALETTE: readonly string[] = [
  '#3b82f6', // blue
  '#14b8a6', // teal
  '#a855f7', // purple
  '#f43f5e', // rose
  '#f59e0b', // amber
  '#22c55e', // green
  '#06b6d4', // cyan
  '#6366f1', // indigo
  '#f97316', // orange
  '#84cc16', // lime
  '#10b981', // emerald
  '#ec4899', // pink
];

const normalizeTag = (tag: string) => tag.trim();

const hashString = (input: string) => {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0; // Convert to 32bit integer
  }
  return Math.abs(hash);
};

export const getDeterministicChatCategoryColor = (tag: string): string => {
  const normalized = normalizeTag(tag);
  if (!normalized) {
    return CHAT_CATEGORY_COLOR_PALETTE[0];
  }
  const idx = hashString(normalized) % CHAT_CATEGORY_COLOR_PALETTE.length;
  return CHAT_CATEGORY_COLOR_PALETTE[idx];
};

export default function useChatCategoryColors() {
  const [colors, setColors] = useLocalStorage<TChatCategoryColors>(
    CHAT_CATEGORY_COLORS_STORAGE_KEY,
    {},
  );

  const palette = useMemo(() => CHAT_CATEGORY_COLOR_PALETTE, []);

  const getColor = useCallback(
    (tag: string) => {
      const normalized = normalizeTag(tag);
      return colors[normalized] ?? getDeterministicChatCategoryColor(normalized);
    },
    [colors],
  );

  const setColor = useCallback(
    (tag: string, color: string) => {
      const normalized = normalizeTag(tag);
      if (!normalized) {
        return;
      }
      setColors({ ...colors, [normalized]: color });
    },
    [colors, setColors],
  );

  const clearColor = useCallback(
    (tag: string) => {
      const normalized = normalizeTag(tag);
      if (!normalized || colors[normalized] == null) {
        return;
      }
      const next = { ...colors };
      delete next[normalized];
      setColors(next);
    },
    [colors, setColors],
  );

  return { colors, palette, getColor, setColor, clearColor };
}
