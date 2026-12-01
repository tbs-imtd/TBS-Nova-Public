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

export const OFFICIAL_AGENT_IMAGE_PATH = '/assets/tbs-nova_star.svg';
export const GENERIC_AGENT_ICON_KEY = 'bot';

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
