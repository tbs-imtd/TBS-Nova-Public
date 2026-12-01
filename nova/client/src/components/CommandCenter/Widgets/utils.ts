import type { LocalizedText } from 'librechat-data-provider';

export function localized(value: LocalizedText | null | undefined, french: boolean): string {
  if (!value) return '';
  return french ? value.fr : value.en;
}
