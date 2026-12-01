import React from 'react';
import { Globe, Lock, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type t from 'librechat-data-provider';
import type { AgentVisibility } from 'librechat-data-provider';
import { useLocalize, TranslationKeys } from '~/hooks';
import { cn } from '~/utils';
import { VISIBILITY_CONFIG } from '~/components/AdminCenter/sections/agents/constants';

const VISIBILITY_ICONS: Record<AgentVisibility, LucideIcon> = {
  private: Lock,
  shared_only: Users,
  marketplace: Globe,
};

interface AgentVisibilityIndicatorProps {
  agent: Pick<t.Agent, 'visibility'>;
  variant?: 'icon' | 'pill';
  size?: 'sm' | 'md';
  className?: string;
}

const PILL_SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold leading-tight',
  md: 'marketplace-category-pill',
};

const AgentVisibilityIndicator: React.FC<AgentVisibilityIndicatorProps> = ({
  agent,
  variant = 'pill',
  size = 'sm',
  className,
}) => {
  const localize = useLocalize();
  const visibility = (agent.visibility ?? 'private') as AgentVisibility;
  const Icon = VISIBILITY_ICONS[visibility];
  const config = VISIBILITY_CONFIG[visibility];
  if (!Icon || !config) {
    return null;
  }

  const label = localize(config.labelKey as TranslationKeys);

  if (variant === 'icon') {
    return (
      <span
        className={cn('inline-flex shrink-0 items-center', config.text, className)}
        title={label}
        aria-label={label}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1',
        PILL_SIZE_CLASSES[size],
        config.bg,
        config.text,
        config.border,
        className,
      )}
      aria-label={label}
    >
      <Icon className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
      {label}
    </span>
  );
};

export default AgentVisibilityIndicator;
