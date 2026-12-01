import React, { useEffect, useState } from 'react';
import { Skeleton } from '@librechat/client';
import type t from 'librechat-data-provider';
import { AGENT_IDS } from '~/constants/agents';
import {
  AGENT_ICON_MAP,
  GENERIC_AGENT_ICON_KEY,
  OFFICIAL_AGENT_IMAGE_PATH,
  getBrandedImageProps,
  getCategoryIconKey,
} from './agentIcons';
import cn from './cn';

type AgentCategoryVisual = Pick<t.TCategory, 'value' | 'iconKey'>;
type SupportedAvatarSize = 'icon' | 'chip' | 'card' | 'sm' | 'md' | 'lg' | 'xl';
type AgentVisualSource = Pick<
  t.Agent,
  'category' | 'governance' | 'iconKey' | 'name' | 'visualMode'
> & {
  avatar?: t.Agent['avatar'] | string;
};

type ResolvedAgentVisual =
  | { kind: 'image'; imageUrl: string; isOfficial: boolean; source: 'official' | 'image' }
  | {
      kind: 'icon';
      iconKey: string;
      isOfficial: boolean;
      source: 'icon' | 'category' | 'fallback';
    };

const SIZE_CONFIG: Record<
  SupportedAvatarSize,
  { container: string; icon: string; imagePadding: string }
> = {
  icon: {
    container: 'h-5 w-5 rounded-md',
    icon: 'h-3 w-3',
    imagePadding: 'p-0.5',
  },
  chip: {
    container: 'h-9 w-9 rounded-lg',
    icon: 'h-5 w-5',
    imagePadding: 'p-1',
  },
  card: {
    container: 'h-11 w-11 rounded-xl',
    icon: 'h-5 w-5',
    imagePadding: 'p-2',
  },
  sm: {
    container: 'h-8 w-8 rounded-xl',
    icon: 'h-4 w-4',
    imagePadding: 'p-1.5',
  },
  md: {
    container: 'h-12 w-12 rounded-2xl',
    icon: 'h-6 w-6',
    imagePadding: 'p-2',
  },
  lg: {
    container: 'h-14 w-14 rounded-2xl',
    icon: 'h-7 w-7',
    imagePadding: 'p-2.5',
  },
  xl: {
    container: 'h-20 w-20 rounded-[1.5rem]',
    icon: 'h-10 w-10',
    imagePadding: 'p-3.5',
  },
};

type AgentDisplayContact = Pick<t.Agent, 'authorName'> & {
  support_contact?: {
    name?: string;
    email?: string;
  };
};

export const shouldHideLegacyNovaAgent = (
  startupConfig: Pick<t.TStartupConfig, 'modelSpecs'> | null | undefined,
  agentId: string | null | undefined,
): boolean =>
  Boolean(startupConfig?.modelSpecs?.interactionModeDefaults?.chat) &&
  agentId === AGENT_IDS.DEFAULT;

/**
 * Extracts the avatar URL from an agent's avatar property.
 * Legacy string values are retained for compatibility with older agent records.
 */
export const getAgentAvatarUrl = (agent: AgentVisualSource | null | undefined): string | null => {
  if (!agent?.avatar) {
    return null;
  }

  if (typeof agent.avatar === 'string') {
    return agent.avatar;
  }

  if (typeof agent.avatar === 'object' && 'filepath' in agent.avatar) {
    return agent.avatar.filepath ?? null;
  }

  return null;
};

export const isOfficialAgent = (agent: AgentVisualSource | null | undefined): boolean =>
  agent?.governance?.isOfficial === true;

export const resolveAgentVisual = (
  agent: AgentVisualSource | null | undefined,
  categories?: AgentCategoryVisual[],
): ResolvedAgentVisual => {
  if (isOfficialAgent(agent)) {
    return {
      kind: 'image',
      imageUrl: OFFICIAL_AGENT_IMAGE_PATH,
      isOfficial: true,
      source: 'official',
    };
  }

  const imageUrl = getAgentAvatarUrl(agent);
  const visualMode = agent?.visualMode ?? (imageUrl ? 'image' : 'category');

  if (visualMode === 'image' && imageUrl) {
    return {
      kind: 'image',
      imageUrl,
      isOfficial: false,
      source: 'image',
    };
  }

  if (visualMode === 'icon' && agent?.iconKey && AGENT_ICON_MAP[agent.iconKey]) {
    return {
      kind: 'icon',
      iconKey: agent.iconKey,
      isOfficial: false,
      source: 'icon',
    };
  }

  const categoryIconKey = getCategoryIconKey(agent?.category, categories);
  if (categoryIconKey && AGENT_ICON_MAP[categoryIconKey]) {
    return {
      kind: 'icon',
      iconKey: categoryIconKey,
      isOfficial: false,
      source: 'category',
    };
  }

  return {
    kind: 'icon',
    iconKey: GENERIC_AGENT_ICON_KEY,
    isOfficial: false,
    source: 'fallback',
  };
};

const LazyAgentImage = ({ url, alt, imgClass }: { url: string; alt: string; imgClass: string }) => {
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setIsLoaded(false);
  }, [url]);

  return (
    <>
      <img
        src={url}
        alt={alt}
        className={imgClass}
        loading="lazy"
        onLoad={() => setIsLoaded(true)}
        onError={() => setIsLoaded(false)}
        style={{
          opacity: isLoaded ? 1 : 0,
          transition: 'opacity 0.2s ease-in-out',
        }}
      />
      {!isLoaded && <Skeleton className="absolute inset-0 rounded-[inherit]" aria-hidden="true" />}
    </>
  );
};

/**
 * Renders a consistent agent visual across marketplace, navigation, and builder views.
 */
export const renderAgentAvatar = (
  agent: AgentVisualSource | null | undefined,
  options: {
    size?: SupportedAvatarSize;
    className?: string;
    showBorder?: boolean;
    categories?: AgentCategoryVisual[];
  } = {},
): React.ReactElement => {
  const { size = 'md', className = '', showBorder = true, categories } = options;
  const sizeConfig = SIZE_CONFIG[size];
  const resolvedVisual = resolveAgentVisual(agent, categories);
  const borderClasses = showBorder ? 'border border-border-medium/80' : '';
  const altText = resolvedVisual.isOfficial
    ? `${agent?.name ?? 'Official agent'} visual`
    : `${agent?.name ?? 'Agent'} visual`;

  if (resolvedVisual.kind === 'image') {
    const brandedImage = getBrandedImageProps(
      resolvedVisual.imageUrl,
      cn('h-full w-full object-contain', sizeConfig.imagePadding),
    );

    return (
      <div
        className={cn(
          'relative flex items-center justify-center overflow-hidden bg-surface-secondary shadow-sm',
          sizeConfig.container,
          borderClasses,
          className,
        )}
      >
        <LazyAgentImage url={brandedImage.src} alt={altText} imgClass={brandedImage.className} />
      </div>
    );
  }

  const Icon = AGENT_ICON_MAP[resolvedVisual.iconKey] ?? AGENT_ICON_MAP[GENERIC_AGENT_ICON_KEY];

  return (
    <div
      className={cn(
        'relative flex items-center justify-center overflow-hidden text-white',
        sizeConfig.container,
        borderClasses,
        className,
      )}
      style={{
        background: 'linear-gradient(135deg, var(--gc-navy-light) 0%, var(--gc-navy) 100%)',
      }}
    >
      <Icon className={cn(sizeConfig.icon, 'opacity-95')} aria-hidden="true" />
    </div>
  );
};

/**
 * Gets the display name for a contact (prioritizes name over email).
 */
export const getContactDisplayName = (
  agent: AgentDisplayContact | null | undefined,
): string | null => {
  if (!agent) {
    return null;
  }

  return agent.support_contact?.name ?? agent.authorName ?? agent.support_contact?.email ?? null;
};

/**
 * Whether the sidebar/nav agent menu should offer Edit Agent.
 * Matches marketplace EditAgentButton: requires canEdit, and official agents are admin-only.
 */
export const canEditSidebarAgent = (
  agent: Pick<t.SidebarAgent, 'id' | '_id' | 'canEdit' | 'governance'> | null | undefined,
  isAdmin: boolean,
): boolean => {
  if (!agent?.id || !agent._id || !agent.canEdit) {
    return false;
  }

  if (agent.governance?.isOfficial === true && !isAdmin) {
    return false;
  }

  return true;
};
