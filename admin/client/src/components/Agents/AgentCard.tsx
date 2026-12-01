import React, { useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { OGDialog, OGDialogTrigger } from '@librechat/client';
import type t from 'librechat-data-provider';
import { useLocalize, TranslationKeys, useAgentCategories } from '~/hooks';
import { cn, getCategoryCardStyles, getContactDisplayName, renderAgentAvatar } from '~/utils';
import store from '~/store';
import AgentDetailContent from './AgentDetailContent';

interface AgentCardProps {
  agent: t.Agent;
  onSelect?: (agent: t.Agent) => void;
  onOpenChange?: (open: boolean, agent: t.Agent) => void;
  className?: string;
}

const AgentCard: React.FC<AgentCardProps> = ({ agent, onSelect, onOpenChange, className = '' }) => {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const isFrench = lang.toLowerCase().startsWith('fr');
  const { categories } = useAgentCategories();
  const [isOpen, setIsOpen] = useState(false);

  const localizedName = isFrench
    ? agent.name_fr || agent.name_en || agent.name
    : agent.name_en || agent.name_fr || agent.name;
  const localizedDescription = isFrench
    ? agent.description_fr?.trim() || ''
    : agent.description_en || agent.description_fr || agent.description;

  const categoryLabel = useMemo(() => {
    if (!agent.category) return '';

    const category = categories.find((cat) => cat.value === agent.category);
    if (category) {
      if (category.label && category.label.startsWith('com_')) {
        return localize(category.label as TranslationKeys);
      }
      return category.label;
    }

    return agent.category.charAt(0).toUpperCase() + agent.category.slice(1);
  }, [agent.category, categories, localize]);

  const displayName = getContactDisplayName(agent);
  const pillStyles = getCategoryCardStyles(agent.category, categories).pill;

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    onOpenChange?.(open, agent);
    if (open && onSelect) {
      onSelect(agent);
    }
  };

  return (
    <OGDialog open={isOpen} onOpenChange={handleOpenChange}>
      <OGDialogTrigger asChild>
        <div
          className={cn(
            'marketplace-card group relative flex h-full cursor-pointer select-none',
            'flex-col rounded-xl border border-border-light bg-surface-primary p-5 shadow-sm',
            '[&_*]:cursor-pointer',
            className,
          )}
          aria-label={localize('com_agents_agent_card_label', {
            name: localizedName,
            description: localizedDescription ?? '',
          })}
          aria-describedby={localizedDescription ? `agent-${agent.id}-description` : undefined}
          tabIndex={0}
          role="button"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenChange(true);
            }
          }}
        >
          <div className="flex items-start gap-3.5">
            <div className="marketplace-icon">
              {renderAgentAvatar(agent, { size: 'card', categories })}
            </div>
            <div className="min-w-0 flex-1">
              <span className="line-clamp-1 text-[0.9375rem] font-semibold leading-snug text-text-primary">
                {localizedName}
              </span>
              {localizedDescription && (
                <p
                  id={`agent-${agent.id}-description`}
                  className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary"
                >
                  {localizedDescription}
                </p>
              )}
            </div>
          </div>

          {(categoryLabel || displayName) && (
            <div className="mt-auto flex items-center gap-2 pt-3">
              {categoryLabel && (
                <span className="marketplace-category-pill" style={pillStyles}>
                  {categoryLabel}
                </span>
              )}
              {displayName && (
                <span className="truncate text-xs text-text-tertiary">
                  {localize('com_ui_by_author', { 0: displayName })}
                </span>
              )}
            </div>
          )}
        </div>
      </OGDialogTrigger>

      <AgentDetailContent agent={agent} />
    </OGDialog>
  );
};

export default React.memo(AgentCard);
