export type LearningAudience = 'beginner' | 'intermediate' | 'pro';

export type LearningModuleId =
  | 'getting-started'
  | 'prompt-engineering'
  | 'files-and-documents'
  | 'context-engineering'
  | 'multi-turn-conversations'
  | 'policy-and-security'
  | 'branch-playbooks'
  | 'review-and-quality'
  | 'advanced-operations';

export type LearningPromptTemplate = {
  id: string;
  title: string;
  description: string;
  template: string;
  branch: string;
};

export type LearningScenario = {
  id: string;
  title: string;
  branch: string;
  audience: LearningAudience;
  situation: string;
  approach: string[];
  samplePrompt: string;
  checks: string[];
};

export type LearningSection = {
  title: string;
  body: string;
};

export type LearningModule = {
  id: LearningModuleId;
  title: string;
  summary: string;
  icon: string;
  audiences: LearningAudience[];
  objectives: string[];
  sections: LearningSection[];
  templates: LearningPromptTemplate[];
  scenarios: LearningScenario[];
  checklist: string[];
};

export type LearningResourceLink = {
  id: string;
  label: string;
  description: string;
  href: string;
};

export type LearningHubContent = {
  title: string;
  subtitle: string;
  disclaimer: string;
  modules: LearningModule[];
  resources: LearningResourceLink[];
};
