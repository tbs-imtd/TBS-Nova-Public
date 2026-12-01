import type { TCategory } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  BookOpen,
  Bot,
  FileText,
  FlaskConical,
  Landmark,
  MessageSquare,
  Scale,
  SearchCheck,
  Settings2,
  ShieldCheck,
  ShoppingCart,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import cn from './cn';

export const OFFICIAL_AGENT_IMAGE_PATH = '/assets/tbs-nova_star.svg';
export const GENERIC_AGENT_ICON_KEY = 'bot';

/** The star mark is a single-colour navy asset, so dark mode renders it white. */
const NOVA_STAR_DARK_MODE_CLASS = 'dark:brightness-0 dark:invert';

/** Raster star avatars seeded by earlier Nova releases, superseded by the SVG mark. */
const LEGACY_NOVA_STAR_IMAGE_PATHS = new Set([
  '/assets/novalogo/tbs-nova_star_raw_crop.png',
  '/assets/novalogo/tbs-nova_icon_512.png',
  '/assets/novalogo/tbs-nova_icon_256.png',
  '/assets/novalogo/tbs-nova_icon_128.png',
]);

export const isNovaStarImage = (imageUrl?: string | null): boolean =>
  imageUrl === OFFICIAL_AGENT_IMAGE_PATH ||
  (imageUrl != null && LEGACY_NOVA_STAR_IMAGE_PATHS.has(imageUrl));

/**
 * Normalizes any Nova star avatar to the SVG mark and applies the dark-mode
 * inversion so the star matches the sidebar brand logo in both themes.
 */
export const getBrandedImageProps = (
  imageUrl?: string | null,
  baseClassName?: string,
): { src: string; className: string } => {
  const isNovaStar = isNovaStarImage(imageUrl);
  return {
    src: isNovaStar ? OFFICIAL_AGENT_IMAGE_PATH : (imageUrl ?? ''),
    className: cn(baseClassName, isNovaStar && NOVA_STAR_DARK_MODE_CLASS),
  };
};

export type AgentIconDefinition = {
  key: string;
  Icon: LucideIcon;
  labelKey: TranslationKeys;
  searchTerms: string[];
};

export const AGENT_ICON_DEFINITIONS: AgentIconDefinition[] = [
  {
    key: 'bot',
    Icon: Bot,
    labelKey: 'com_agents_visual_icon_bot',
    searchTerms: ['agent', 'assistant', 'general', 'default'],
  },
  {
    key: 'users',
    Icon: Users,
    labelKey: 'com_agents_visual_icon_users',
    searchTerms: ['people', 'human resources', 'team', 'hr'],
  },
  {
    key: 'flask-conical',
    Icon: FlaskConical,
    labelKey: 'com_agents_visual_icon_flask',
    searchTerms: ['research', 'science', 'innovation', 'rd'],
  },
  {
    key: 'wallet',
    Icon: Wallet,
    labelKey: 'com_agents_visual_icon_wallet',
    searchTerms: ['finance', 'budget', 'money', 'spending'],
  },
  {
    key: 'settings-2',
    Icon: Settings2,
    labelKey: 'com_agents_visual_icon_settings',
    searchTerms: ['it', 'technology', 'operations', 'systems'],
  },
  {
    key: 'landmark',
    Icon: Landmark,
    labelKey: 'com_agents_visual_icon_landmark',
    searchTerms: ['policy', 'government', 'governance', 'institution'],
  },
  {
    key: 'message-square',
    Icon: MessageSquare,
    labelKey: 'com_agents_visual_icon_message',
    searchTerms: ['communications', 'writing', 'review', 'comms'],
  },
  {
    key: 'bar-chart-3',
    Icon: BarChart3,
    labelKey: 'com_agents_visual_icon_chart',
    searchTerms: ['data', 'analytics', 'metrics', 'reporting'],
  },
  {
    key: 'shopping-cart',
    Icon: ShoppingCart,
    labelKey: 'com_agents_visual_icon_cart',
    searchTerms: ['procurement', 'purchasing', 'sourcing', 'buying'],
  },
  {
    key: 'scale',
    Icon: Scale,
    labelKey: 'com_agents_visual_icon_scale',
    searchTerms: ['legal', 'compliance', 'privacy', 'rules'],
  },
  {
    key: 'file-text',
    Icon: FileText,
    labelKey: 'com_agents_visual_icon_file',
    searchTerms: ['documents', 'briefing', 'memo', 'policy'],
  },
  {
    key: 'shield-check',
    Icon: ShieldCheck,
    labelKey: 'com_agents_visual_icon_shield',
    searchTerms: ['assurance', 'security', 'compliance', 'review'],
  },
  {
    key: 'search-check',
    Icon: SearchCheck,
    labelKey: 'com_agents_visual_icon_search',
    searchTerms: ['analysis', 'review', 'verification', 'research'],
  },
  {
    key: 'book-open',
    Icon: BookOpen,
    labelKey: 'com_agents_visual_icon_book',
    searchTerms: ['knowledge', 'learning', 'guidance', 'reference'],
  },
  {
    key: 'zap',
    Icon: Zap,
    labelKey: 'com_agents_visual_icon_zap',
    searchTerms: ['automation', 'quick', 'fast', 'workflow'],
  },
];

export const AGENT_ICON_MAP: Record<string, LucideIcon> = Object.fromEntries(
  AGENT_ICON_DEFINITIONS.map((definition) => [definition.key, definition.Icon]),
);

export const DEFAULT_CATEGORY_ICON_KEYS: Record<string, string> = {
  general: 'bot',
  hr: 'users',
  rd: 'flask-conical',
  finance: 'wallet',
  it: 'settings-2',
  policy: 'landmark',
  comms: 'message-square',
  data: 'bar-chart-3',
  procurement: 'shopping-cart',
  legal: 'scale',
};

export const getAgentIconDefinition = (iconKey?: string | null): AgentIconDefinition | undefined =>
  AGENT_ICON_DEFINITIONS.find((definition) => definition.key === iconKey);

export const getCategoryIconKey = (
  category?: string | null,
  categories?: Array<Pick<TCategory, 'value' | 'iconKey'>>,
): string => {
  const managedIconKey = categories?.find((entry) => entry.value === category)?.iconKey;
  if (managedIconKey && AGENT_ICON_MAP[managedIconKey]) {
    return managedIconKey;
  }

  if (category && DEFAULT_CATEGORY_ICON_KEYS[category]) {
    return DEFAULT_CATEGORY_ICON_KEYS[category];
  }

  return GENERIC_AGENT_ICON_KEY;
};
