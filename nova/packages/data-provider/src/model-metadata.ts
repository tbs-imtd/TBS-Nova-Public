export const QualityTiers = ['good', 'better', 'best'] as const;
export type QualityTier = (typeof QualityTiers)[number];

export const CostTiers = ['$', '$$', '$$$'] as const;
export type CostTier = (typeof CostTiers)[number];

export const CapabilityTags = ['reasoning', 'vision', 'fast', 'code'] as const;
export type CapabilityTag = (typeof CapabilityTags)[number];

export const CapabilityTagLabels: Record<CapabilityTag, { en: string; fr: string }> = {
  reasoning: { en: 'Reasoning', fr: 'Raisonnement' },
  vision: { en: 'Vision', fr: 'Vision' },
  fast: { en: 'Fast', fr: 'Rapide' },
  code: { en: 'Code', fr: 'Code' },
};

export const QualityTierLabels: Record<QualityTier, { en: string; fr: string }> = {
  good: { en: 'Good', fr: 'Bon' },
  better: { en: 'Better', fr: 'Meilleur' },
  best: { en: 'Best', fr: 'Optimal' },
};

export type TModelMetadata = {
  id: string;
  modelKey: string;
  qualityTier: QualityTier | null;
  costTier: CostTier | null;
  capabilities: CapabilityTag[];
  descriptionEn: string;
  descriptionFr: string;
  displayNameEn?: string;
  displayNameFr?: string;
};
