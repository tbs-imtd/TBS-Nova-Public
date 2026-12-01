import type {
  FinOpsPolicyDraftSaveRequest,
  FinOpsPolicySettings,
  FinOpsPolicyStateResponse,
  FinOpsPolicyValidationRequest,
} from 'librechat-data-provider';

export type EditableFinOpsPolicyDraft = {
  expectedVersion?: number;
  expectedUpdatedAt?: string;
  changeSummary: string;
  settings: FinOpsPolicySettings;
};

export const DEFAULT_FINOPS_POLICY_SETTINGS: FinOpsPolicySettings = {
  currency: 'CAD',
  enforcementMode: 'soft_request_boundary',
  organizationMonthlyBudgetCAD: null,
  tiers: {
    plus: { monthlyBudgetCAD: null },
    pro: { monthlyBudgetCAD: null },
  },
  userOverrides: [],
  alerts: {
    thresholdsPercent: [75, 90, 100],
    forecastOverrunEnabled: true,
    recipientEmails: [],
  },
};

const cloneSettings = (settings: FinOpsPolicySettings): FinOpsPolicySettings => ({
  ...settings,
  tiers: {
    plus: { ...settings.tiers.plus },
    pro: { ...settings.tiers.pro },
  },
  userOverrides: settings.userOverrides.map((override) => ({ ...override })),
  alerts: {
    ...settings.alerts,
    thresholdsPercent: [...settings.alerts.thresholdsPercent],
    recipientEmails: [...settings.alerts.recipientEmails],
  },
});

export const createEditableFinOpsPolicyDraft = (
  state?: FinOpsPolicyStateResponse,
): EditableFinOpsPolicyDraft => {
  const source = state?.draft ?? state?.published;
  if (!source) {
    return {
      changeSummary: '',
      settings: cloneSettings(DEFAULT_FINOPS_POLICY_SETTINGS),
    };
  }

  return {
    ...(source.status === 'draft'
      ? { expectedVersion: source.version, expectedUpdatedAt: source.updatedAt }
      : {}),
    changeSummary: source.status === 'draft' ? source.changeSummary : '',
    settings: cloneSettings(source.settings),
  };
};

export const createFinOpsPolicySaveRequest = (
  draft: EditableFinOpsPolicyDraft,
): FinOpsPolicyDraftSaveRequest => ({
  changeSummary: draft.changeSummary.trim(),
  settings: cloneSettings(draft.settings),
  ...(draft.expectedVersion != null && draft.expectedUpdatedAt != null
    ? {
        expectedVersion: draft.expectedVersion,
        expectedUpdatedAt: draft.expectedUpdatedAt,
      }
    : {}),
});

export const createFinOpsPolicyValidationRequest = (
  draft: EditableFinOpsPolicyDraft,
): FinOpsPolicyValidationRequest => ({ settings: cloneSettings(draft.settings) });

export const parseOptionalCAD = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export const parseDelimitedList = (value: string): string[] => [
  ...new Set(
    value
      .split(/[\n,]/)
      .map((item) => item.trim())
      .filter(Boolean),
  ),
];
