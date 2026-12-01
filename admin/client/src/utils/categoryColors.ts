import type { CSSProperties } from 'react';
import type { TCategory } from 'librechat-data-provider';

const CATEGORY_ACCENT = 'var(--gc-navy)';
const CATEGORY_ACCENT_DARK = 'var(--gc-navy-light)';
const CATEGORY_PILL_BACKGROUND = 'color-mix(in srgb, var(--gc-navy) 14%, transparent)';
const CATEGORY_PILL_BORDER = 'color-mix(in srgb, var(--gc-navy) 22%, transparent)';
const CATEGORY_BORDER = 'color-mix(in srgb, var(--gc-navy) 22%, transparent)';

const getBrandAccent = () => {
  const isDarkMode =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  return isDarkMode ? CATEGORY_ACCENT_DARK : CATEGORY_ACCENT;
};

export function getCategoryColor(
  _category?: string | null,
  _categories?: Array<Pick<TCategory, 'value' | 'colorLight' | 'colorDark'>>,
): string {
  return getBrandAccent();
}

export function getCategoryCardStyles(
  _category?: string | null,
  _categories?: Array<Pick<TCategory, 'value' | 'colorLight' | 'colorDark'>>,
): {
  border: CSSProperties;
  pill: CSSProperties;
  ring: CSSProperties;
} {
  const color = getBrandAccent();

  return {
    border: { borderTopColor: CATEGORY_BORDER },
    pill: {
      color,
      backgroundColor: CATEGORY_PILL_BACKGROUND,
      border: `1px solid ${CATEGORY_PILL_BORDER}`,
    },
    ring: { boxShadow: `0 0 0 1px ${CATEGORY_BORDER}` },
  };
}
