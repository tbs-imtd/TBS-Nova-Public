import React from 'react';
import { QualityTierLabels, CapabilityTagLabels } from 'librechat-data-provider';
import type { TModelMetadata, QualityTier, CapabilityTag } from 'librechat-data-provider';
import { cn } from '~/utils';

const badgeBase =
  'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold leading-none tracking-wide uppercase';

const qualityStyles: Record<string, string> = {
  good: 'bg-emerald-100/80 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  better: 'bg-blue-100/80 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  best: 'bg-violet-100/80 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
};

const costStyle = 'bg-amber-100/80 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300';
const capabilityStyle = 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400';

interface ModelBadgesProps {
  metadata: TModelMetadata;
  isFrench: boolean;
}

export default function ModelBadges({ metadata, isFrench }: ModelBadgesProps) {
  const lang = isFrench ? 'fr' : 'en';
  const { qualityTier, costTier, capabilities } = metadata;

  if (!qualityTier && !costTier && (!capabilities || capabilities.length === 0)) {
    return null;
  }

  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {qualityTier && qualityTier in QualityTierLabels && (
        <span className={cn(badgeBase, qualityStyles[qualityTier])}>
          {QualityTierLabels[qualityTier as QualityTier][lang]}
        </span>
      )}
      {costTier && <span className={cn(badgeBase, costStyle)}>{costTier}</span>}
      {capabilities?.map((tag) =>
        tag in CapabilityTagLabels ? (
          <span key={tag} className={cn(badgeBase, capabilityStyle)}>
            {CapabilityTagLabels[tag as CapabilityTag][lang]}
          </span>
        ) : null,
      )}
    </div>
  );
}
