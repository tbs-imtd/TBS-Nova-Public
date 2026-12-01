import React from 'react';
import type t from 'librechat-data-provider';
import type { AgentGovernanceStatus } from 'librechat-data-provider';
import { useLocalize, TranslationKeys } from '~/hooks';
import { cn } from '~/utils';
import { STATUS_CONFIG } from '~/components/AdminCenter/sections/agents/constants';

interface AgentMarketplaceStatusBadgeProps {
  agent: Pick<t.Agent, 'visibility' | 'governance'>;
  size?: 'sm' | 'md';
  className?: string;
}

const BADGE_SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold leading-tight',
  md: 'marketplace-category-pill',
};

const AgentMarketplaceStatusBadge: React.FC<AgentMarketplaceStatusBadgeProps> = ({
  agent,
  size = 'sm',
  className,
}) => {
  const localize = useLocalize();

  if (agent.visibility !== 'marketplace') {
    return null;
  }

  const status = (agent.governance?.status ?? 'draft') as AgentGovernanceStatus;
  const config = STATUS_CONFIG[status];
  if (!config) {
    return null;
  }

  return (
    <span
      className={cn(
        'inline-flex items-center',
        BADGE_SIZE_CLASSES[size],
        config.bg,
        config.text,
        config.border,
        className,
      )}
    >
      {localize(config.labelKey as TranslationKeys)}
    </span>
  );
};

export default AgentMarketplaceStatusBadge;
