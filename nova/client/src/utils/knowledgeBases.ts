import type { KnowledgeBase } from 'librechat-data-provider';

export const countSelectedKnowledgeBases = (items: KnowledgeBase[]): number =>
  items.reduce((count, item) => {
    if (item.filters && item.filters.length > 0) {
      return count + countSelectedKnowledgeBases(item.filters);
    }
    return item.checked ? count + 1 : count;
  }, 0);
