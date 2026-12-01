import type {
  FAQCategory,
  FAQCategoryId,
  FAQContent,
  FAQContentDraft,
  FAQContentExtension,
} from './types';

const categoryOrder: FAQCategoryId[] = [
  'getting-started',
  'privacy-security',
  'conversations-prompts',
  'files-documents',
  'models-features',
  'research-evidence',
  'agents-workflows',
  'accessibility-official-languages',
  'troubleshooting',
  'policies-responsible-use',
];

const categoryRank = new Map(categoryOrder.map((categoryId, index) => [categoryId, index]));

export const buildFAQContent = (
  draft: FAQContentDraft,
  extension: FAQContentExtension,
): FAQContent => {
  const categoryDrafts = [...draft.categories, ...extension.additionalCategories].sort(
    (left, right) =>
      (categoryRank.get(left.id) ?? categoryOrder.length) -
      (categoryRank.get(right.id) ?? categoryOrder.length),
  );
  const categories: FAQCategory[] = categoryDrafts.map((category) => {
    const items = [
      ...category.items,
      ...(extension.additionalItemsByCategory[category.id] ?? []),
    ].map((item) => ({
      ...item,
      ...extension.resolveItemMetadata(item, category.id),
    }));

    return { ...category, items };
  });

  return {
    ...draft,
    contentVersion: extension.contentVersion,
    labels: extension.labels,
    categories,
    sources: extension.sources,
  };
};
