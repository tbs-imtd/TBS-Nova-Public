export type KnowledgeBase = {
  id: string;
  name: string;
  description: string;
  checked: boolean;
  indeterminate?: boolean;
  category: 'gc' | 'ised' | 'ircc' | 'international' | 'dfo' | 'private';
  dataClassification?: 'unclassified' | 'protected_b';
  filters?: KnowledgeBase[];
  global?: boolean;
  nameKey?: string;
  descriptionKey?: string;
  kbId?: string;
};

export type KnowledgeBaseDefinitionAPI = {
  id: string;
  kbId: string;
  name: string;
  description: string;
  category: string;
  global: boolean;
  nameKey: string;
  descriptionKey: string;
  dataClassification?: 'unclassified' | 'protected_b';
  filters?: KnowledgeBaseDefinitionAPI[];
};
