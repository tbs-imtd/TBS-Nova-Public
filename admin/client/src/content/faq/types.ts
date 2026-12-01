export type FAQCategoryId =
  | 'getting-started'
  | 'privacy-security'
  | 'conversations-prompts'
  | 'files-documents'
  | 'models-features'
  | 'troubleshooting'
  | 'policies-responsible-use';

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

export interface FAQCategory {
  id: FAQCategoryId;
  title: string;
  description: string;
  icon: string;
  items: FAQItem[];
}

export interface FAQContent {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  noResultsMessage: string;
  contactTitle: string;
  contactDescription: string;
  categories: FAQCategory[];
}
