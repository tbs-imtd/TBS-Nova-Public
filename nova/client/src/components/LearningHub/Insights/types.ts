export type LearningInsightsOption<TValue extends string | number> = {
  value: TValue;
  label: string;
};

export type LearningInsightsLabels = {
  eyebrow: string;
  title: string;
  description: string;
  privacyNotice: string;
  loadingLabel: string;
  refreshingLabel: string;
  errorTitle: string;
  errorDescription: string;
  retryLabel: string;
  emptyTitle: string;
  emptyDescription: string;
  suppressedTitle: string;
  suppressedDescription: string;
  suppressedBreakdownsNotice: string;
  suppressedValueLabel: string;
  timeframeLabel: string;
  sourceLabel: string;
  metrics: {
    uniqueLearners: string;
    totalActivity: string;
    pathsCompleted: string;
    labsCompleted: string;
    knowledgeAccuracy: string;
    helpInteractions: string;
  };
  activity: {
    title: string;
    description: string;
    eventCountLabel: string;
  };
  funnels: {
    title: string;
    description: string;
    pathsTitle: string;
    labsTitle: string;
    startedLabel: string;
    completedLabel: string;
    completionRateLabel: string;
    emptyLabel: string;
  };
  knowledge: {
    title: string;
    description: string;
    attemptsLabel: string;
    correctLabel: string;
    incorrectLabel: string;
    accuracyLabel: string;
    checkBreakdownTitle: string;
    emptyLabel: string;
  };
  help: {
    title: string;
    description: string;
    faqResultsOpenedLabel: string;
    contextualNavigationsLabel: string;
    contentBreakdownTitle: string;
    emptyLabel: string;
  };
};

export type LearningInsightsNames = {
  paths: Readonly<Record<string, string>>;
  labs: Readonly<Record<string, string>>;
  knowledgeChecks: Readonly<Record<string, string>>;
  helpItems: Readonly<Record<string, string>>;
};

export type LearningInsightsViewProps = {
  labels: LearningInsightsLabels;
  names: LearningInsightsNames;
  timeframeOptions: ReadonlyArray<LearningInsightsOption<number>>;
  sourceOptions: ReadonlyArray<LearningInsightsOption<string>>;
  allSourcesValue: string;
  locale: string;
  initialDays?: number;
  initialSource?: string;
};
