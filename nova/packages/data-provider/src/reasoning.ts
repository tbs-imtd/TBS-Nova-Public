import { EModelEndpoint } from './schemas';
import { ReasoningEffort } from './schemas';
import type { TConversation, TEndpointsConfig } from './shared-types';

export type TReasoningProfileKind = 'openai' | 'anthropic';
export type TReasoningDefaultBehavior = 'model_default';

export type TReasoningProfile = {
  kind: TReasoningProfileKind;
  supportedEfforts: ReasoningEffort[];
  defaultBehavior: TReasoningDefaultBehavior;
  nativeDefaultEffort?: ReasoningEffort;
  configuredDefaultEffort?: ReasoningEffort;
};

export type TReasoningProfiles = Record<string, TReasoningProfile | undefined>;

export type TReasoningAgentContext = {
  provider?: string | null;
  model?: string | null;
  hasConfiguredReasoningEffort?: boolean;
  configuredReasoningEffort?: ReasoningEffort | null;
  allowReasoningEffortOverride?: boolean;
};

export type TResolvedReasoningProfile = {
  model?: string;
  profile: TReasoningProfile;
  source: 'exact' | 'fallback';
};

export type TResolvedReasoningState = {
  isSupported: boolean;
  isVisible: boolean;
  savedEffort: ReasoningEffort | null;
  effectiveEffort: ReasoningEffort | null;
  displayEffort: ReasoningEffort | null;
  supportedEfforts: ReasoningEffort[];
  hasExplicitUserChoice: boolean;
  normalizedFromSaved: boolean;
  isEditable: boolean;
  isLocked: boolean;
  profile?: TReasoningProfile;
};

const azureGpt56ReasoningProfile: TReasoningProfile = {
  kind: 'openai',
  supportedEfforts: [
    ReasoningEffort.unset,
    ReasoningEffort.none,
    ReasoningEffort.low,
    ReasoningEffort.medium,
    ReasoningEffort.high,
    ReasoningEffort.xhigh,
  ],
  defaultBehavior: 'model_default',
  nativeDefaultEffort: ReasoningEffort.medium,
};

const astraReasoningProfile: TReasoningProfile = {
  kind: 'openai',
  supportedEfforts: [
    ReasoningEffort.unset,
    ReasoningEffort.low,
    ReasoningEffort.medium,
    ReasoningEffort.high,
    ReasoningEffort.xhigh,
  ],
  defaultBehavior: 'model_default',
  nativeDefaultEffort: ReasoningEffort.medium,
};

const exactEndpointFallbackProfiles: Record<string, Record<string, TReasoningProfile>> = {
  [EModelEndpoint.openAI]: {
    'gpt-6-astra': astraReasoningProfile,
    'gpt-6-luna': azureGpt56ReasoningProfile,
    'gpt-6-sol': azureGpt56ReasoningProfile,
    'gpt-6.1-terra': azureGpt56ReasoningProfile,
    'gpt-6.1-sol': astraReasoningProfile,
    'gpt-6.2-sol': astraReasoningProfile,
    'gpt-5': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.minimal,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.1': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.none,
    },
    'gpt-5.2': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.none,
    },
    'gpt-5.4': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.none,
    },
    'gpt-5.5': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5-pro': {
      kind: 'openai',
      supportedEfforts: [ReasoningEffort.unset, ReasoningEffort.high],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.high,
    },
    'gpt-5.2-pro': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.4-pro': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.5-pro': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'o3-mini': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
  },
  [EModelEndpoint.azureOpenAI]: {
    'gpt-6-astra': astraReasoningProfile,
    'gpt-6-luna': azureGpt56ReasoningProfile,
    'gpt-6-sol': azureGpt56ReasoningProfile,
    'gpt-6.1-terra': azureGpt56ReasoningProfile,
    'gpt-6.1-sol': astraReasoningProfile,
    'gpt-6.2-sol': astraReasoningProfile,
    'gpt-5': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.minimal,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.1': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.none,
    },
    'gpt-5.2': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.none,
    },
    'gpt-5.4': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.5': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.none,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
    'gpt-5.6-luna': azureGpt56ReasoningProfile,
    'gpt-5.6-sol': azureGpt56ReasoningProfile,
    'gpt-5.6-terra': azureGpt56ReasoningProfile,
    'o3-mini': {
      kind: 'openai',
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
      ],
      defaultBehavior: 'model_default',
      nativeDefaultEffort: ReasoningEffort.medium,
    },
  },
};

function getFallbackReasoningProfile({
  endpoint,
  model,
}: {
  endpoint?: string | null;
  model?: string | null;
}): TResolvedReasoningProfile | null {
  const normalizedModel = model?.trim().toLowerCase();
  if (!normalizedModel) {
    return null;
  }

  const endpointProfiles = exactEndpointFallbackProfiles[endpoint ?? ''];
  const profile = endpointProfiles?.[normalizedModel];
  if (!profile) {
    return null;
  }

  return {
    model: normalizedModel,
    profile,
    source: 'fallback',
  };
}

export function getReasoningProfilesForEndpoint(
  endpointsConfig: TEndpointsConfig | null | undefined,
  endpoint?: string | null,
): TReasoningProfiles | undefined {
  return endpointsConfig?.[endpoint ?? '']?.reasoningProfiles;
}

export function resolveReasoningProfile({
  endpoint,
  model,
  endpointsConfig,
}: {
  endpoint?: string | null;
  model?: string | null;
  endpointsConfig?: TEndpointsConfig | null;
}): TResolvedReasoningProfile | null {
  const trimmedModel = model?.trim();
  if (!trimmedModel) {
    return null;
  }

  const endpointProfiles = getReasoningProfilesForEndpoint(endpointsConfig, endpoint);
  const exactProfile = endpointProfiles?.[trimmedModel];
  if (exactProfile) {
    return {
      model: trimmedModel,
      profile: exactProfile,
      source: 'exact',
    };
  }

  return getFallbackReasoningProfile({ endpoint, model: trimmedModel });
}

function normalizeEffortForProfile(
  effort: ReasoningEffort,
  profile: TReasoningProfile,
): ReasoningEffort | null {
  if (profile.supportedEfforts.includes(effort)) {
    return effort;
  }

  if (effort === ReasoningEffort.unset) {
    return ReasoningEffort.unset;
  }

  if (profile.supportedEfforts.includes(ReasoningEffort.none)) {
    if (effort === ReasoningEffort.minimal) {
      return ReasoningEffort.none;
    }
  }

  if (profile.supportedEfforts.includes(ReasoningEffort.minimal)) {
    if (effort === ReasoningEffort.none) {
      return ReasoningEffort.minimal;
    }
  }

  if (profile.supportedEfforts.includes(ReasoningEffort.low)) {
    if (effort === ReasoningEffort.none || effort === ReasoningEffort.minimal) {
      return ReasoningEffort.low;
    }
  }

  if (effort === ReasoningEffort.xhigh && profile.supportedEfforts.includes(ReasoningEffort.high)) {
    return ReasoningEffort.high;
  }

  return null;
}

function getProfileDefaultEffort(profile: TReasoningProfile): ReasoningEffort {
  if (profile.configuredDefaultEffort != null) {
    return profile.configuredDefaultEffort;
  }

  if (profile.nativeDefaultEffort != null) {
    return profile.nativeDefaultEffort;
  }

  if (
    profile.supportedEfforts.length === 2 &&
    profile.supportedEfforts.includes(ReasoningEffort.high)
  ) {
    return ReasoningEffort.high;
  }

  if (profile.supportedEfforts.includes(ReasoningEffort.none)) {
    return ReasoningEffort.none;
  }

  return ReasoningEffort.medium;
}

function getExplicitReasoningEffort(conversation?: Partial<TConversation> | null): {
  hasExplicitUserChoice: boolean;
  savedEffort: ReasoningEffort | null;
} {
  if (!conversation) {
    return { hasExplicitUserChoice: false, savedEffort: null };
  }

  const hasExplicitUserChoice =
    Object.prototype.hasOwnProperty.call(conversation, 'reasoning_effort') &&
    conversation.reasoning_effort != null;

  return {
    hasExplicitUserChoice,
    savedEffort: hasExplicitUserChoice ? (conversation.reasoning_effort as ReasoningEffort) : null,
  };
}

export function resolveReasoningState({
  conversation,
  endpointsConfig,
  agentContext,
}: {
  conversation?: Partial<TConversation> | null;
  endpointsConfig?: TEndpointsConfig | null;
  agentContext?: TReasoningAgentContext | null;
}): TResolvedReasoningState {
  const { hasExplicitUserChoice, savedEffort } = getExplicitReasoningEffort(conversation);

  const directResolution = resolveReasoningProfile({
    endpoint: conversation?.endpoint,
    model: conversation?.model,
    endpointsConfig,
  });

  const agentResolution =
    conversation?.endpoint === EModelEndpoint.agents
      ? resolveReasoningProfile({
          endpoint: agentContext?.provider ?? undefined,
          model: agentContext?.model ?? undefined,
          endpointsConfig,
        })
      : null;

  const resolvedProfile = agentResolution ?? directResolution;
  if (!resolvedProfile || resolvedProfile.profile.kind !== 'openai') {
    return {
      isSupported: false,
      isVisible: false,
      savedEffort,
      effectiveEffort: null,
      displayEffort: null,
      supportedEfforts: [],
      hasExplicitUserChoice,
      normalizedFromSaved: false,
      isEditable: false,
      isLocked: false,
    };
  }

  const profile = resolvedProfile.profile;
  const isLocked =
    conversation?.endpoint === EModelEndpoint.agents &&
    agentContext?.allowReasoningEffortOverride === false;
  const isEditable = !isLocked;
  const hasConfiguredReasoningEffort = agentContext?.hasConfiguredReasoningEffort === true;
  const defaultEffort = hasConfiguredReasoningEffort
    ? (agentContext?.configuredReasoningEffort ?? null)
    : getProfileDefaultEffort(profile);
  const baselineEffort = hasExplicitUserChoice === true && !isLocked ? savedEffort : defaultEffort;

  const normalizedEffort =
    baselineEffort != null ? normalizeEffortForProfile(baselineEffort, profile) : null;

  return {
    isSupported: normalizedEffort != null,
    isVisible: normalizedEffort != null,
    savedEffort,
    effectiveEffort: normalizedEffort,
    displayEffort:
      hasExplicitUserChoice === true && normalizedEffort !== savedEffort
        ? normalizedEffort
        : normalizedEffort,
    supportedEfforts: profile.supportedEfforts,
    hasExplicitUserChoice: isLocked ? false : hasExplicitUserChoice,
    normalizedFromSaved:
      !isLocked &&
      hasExplicitUserChoice === true &&
      savedEffort != null &&
      normalizedEffort != null &&
      normalizedEffort !== savedEffort,
    isEditable,
    isLocked,
    profile,
  };
}
