import { useMemo, useCallback, useState, useEffect, useRef } from 'react';
import { easings } from '@react-spring/web';
import { EModelEndpoint, isAgentsEndpoint } from 'librechat-data-provider';
import { useRecoilValue } from 'recoil';
import { BirthdayIcon, Spinner, TooltipAnchor, SplitText } from '@librechat/client';
import { WandSparkles } from 'lucide-react';

import type { Agent } from 'librechat-data-provider';
import { getInteractionMode, InteractionMode } from '~/common/interaction';

import { useChatContext, useAgentsMapContext, useAssistantsMapContext } from '~/Providers';
import { useGetAgentByIdQuery, useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import ConvoIcon from '~/components/Endpoints/ConvoIcon';
import { useLocalize, useAuthContext, useLocalizedConfig } from '~/hooks';
import {
  getIconEndpoint,
  getEntity,
  getLocalizedAgentDescriptionForLanding,
  getLocalizedAgentName,
  getLocalizedModelSpecDescription,
  getLocalizedModelSpecLabel,
  getModelDisplayName,
  getModelSpec,
} from '~/utils';
import useIntroVisibility from '~/hooks/Chat/useIntroVisibility';
import ProtectedBIntro from './ProtectedBIntro';
import { AGENT_IDS } from '~/constants/agents';
import NovaIntro from './NovaIntro';
import store from '~/store';

const containerClassName =
  'shadow-stroke relative flex h-full items-center justify-center rounded-full bg-white dark:bg-presentation dark:text-white text-black dark:after:shadow-none ';

function ModelAttribution({ label, modelName }: { label: string; modelName: string }) {
  if (!modelName) {
    return null;
  }

  return (
    <div className="animate-fadeIn mt-3 flex items-center justify-center gap-1.5">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={14}
        height={14}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-text-tertiary"
        aria-hidden="true"
      >
        <rect width="16" height="16" x="4" y="4" rx="2" />
        <rect width="6" height="6" x="9" y="9" rx="1" />
        <path d="M15 2v2" />
        <path d="M15 20v2" />
        <path d="M2 15h2" />
        <path d="M2 9h2" />
        <path d="M20 15h2" />
        <path d="M20 9h2" />
        <path d="M9 2v2" />
        <path d="M9 20v2" />
      </svg>
      <span className="text-xs font-medium text-text-tertiary">
        {label} {modelName}
      </span>
    </div>
  );
}

function getTextSizeClass(text: string | undefined | null) {
  if (!text) {
    return 'text-xl sm:text-2xl';
  }

  if (text.length < 40) {
    return 'text-2xl sm:text-4xl';
  }

  if (text.length < 70) {
    return 'text-xl sm:text-2xl';
  }

  return 'text-lg sm:text-md';
}

export default function Landing({ centerFormOnLanding }: { centerFormOnLanding: boolean }) {
  const { conversation } = useChatContext();
  const agentsMap = useAgentsMapContext();
  const assistantMap = useAssistantsMapContext();
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { user } = useAuthContext();
  const localize = useLocalize();
  const getLocalizedConfigValue = useLocalizedConfig();
  const lang = useRecoilValue(store.lang);
  const activeModelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );
  const showModelSpecOnLanding = activeModelSpec?.showOnLanding === true;
  const modelSpecLabel = showModelSpecOnLanding
    ? getLocalizedModelSpecLabel(activeModelSpec, lang)
    : '';
  const modelSpecDescription = showModelSpecOnLanding
    ? getLocalizedModelSpecDescription(activeModelSpec, lang)
    : '';

  const {
    isProtectedB,
    mainIntroAvailable,
    showMainIntro,
    showProtectedBIntro,
    dismissMainIntro,
    dismissProtectedBIntro,
    retriggerMainIntro,
    retriggerProtectedBIntro,
  } = useIntroVisibility(conversation);

  const [textHasMultipleLines, setTextHasMultipleLines] = useState(false);
  const [lineCount, setLineCount] = useState(1);
  const [contentHeight, setContentHeight] = useState(0);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  // Track whether the description text is actually truncated (overflowing).
  const [isDescriptionTruncated, setIsDescriptionTruncated] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLDivElement>(null);

  const endpointType = useMemo(() => {
    let ep = conversation?.endpoint ?? '';
    if (ep === EModelEndpoint.azureOpenAI) {
      ep = EModelEndpoint.openAI;
    }
    return getIconEndpoint({
      endpointsConfig,
      iconURL: conversation?.iconURL,
      endpoint: ep,
    });
  }, [conversation?.endpoint, conversation?.iconURL, endpointsConfig]);
  const conversationAgentId = conversation?.agent_id ?? '';
  const isAgentConversation =
    isAgentsEndpoint(conversation?.endpoint) || isAgentsEndpoint(conversation?.endpointType);
  const mapAgent = isAgentConversation ? agentsMap?.[conversationAgentId] : undefined;
  const shouldFetchConversationAgent =
    isAgentConversation && conversationAgentId !== '' && mapAgent == null;
  const { data: fetchedConversationAgent, isLoading: isConversationAgentLoading } =
    useGetAgentByIdQuery(conversationAgentId, {
      enabled: shouldFetchConversationAgent,
    });
  const resolvedAgentsMap = useMemo(() => {
    if (!fetchedConversationAgent) {
      return agentsMap;
    }

    const existingAgent = agentsMap?.[fetchedConversationAgent.id];
    const resolvedAgent = existingAgent
      ? {
          ...fetchedConversationAgent,
          ...existingAgent,
          model: existingAgent.model || fetchedConversationAgent.model,
          model_parameters: {
            ...fetchedConversationAgent.model_parameters,
            ...existingAgent.model_parameters,
          },
        }
      : fetchedConversationAgent;

    return {
      ...(agentsMap ?? {}),
      [fetchedConversationAgent.id]: resolvedAgent,
    };
  }, [agentsMap, fetchedConversationAgent]);

  const { entity, isAgent } = getEntity({
    endpoint: endpointType,
    agentsMap: resolvedAgentsMap,
    assistantMap,
    agent_id: conversation?.agent_id,
    assistant_id: conversation?.assistant_id,
  });
  const isPendingAgentEntity =
    isAgentConversation &&
    conversationAgentId !== '' &&
    resolvedAgentsMap?.[conversationAgentId] == null &&
    isConversationAgentLoading;

  const agentEntity = useMemo(() => {
    if (isAgentConversation) {
      return resolvedAgentsMap?.[conversationAgentId] ?? null;
    }
    if (isAgent) {
      return entity as Agent | null | undefined;
    }
    return null;
  }, [conversationAgentId, entity, isAgent, isAgentConversation, resolvedAgentsMap]);
  let name = entity?.name ?? '';
  if (agentEntity) {
    name = getLocalizedAgentName({ agent: agentEntity, lang });
  }
  if (modelSpecLabel) {
    name = modelSpecLabel;
  }

  // Prefer the agent's saved description so admins can edit it.
  // Fall back to the localized default only when none is set.
  const isDefaultNovaAgent = conversation?.agent_id === AGENT_IDS.DEFAULT;
  const localizedAgentDescription = agentEntity
    ? getLocalizedAgentDescriptionForLanding({
        agent: agentEntity,
        lang,
        isDefaultNovaAgent,
        fallbackDescription: isDefaultNovaAgent
          ? localize('com_nova_default_description')
          : undefined,
      })
    : '';
  let rawDescription = entity?.description || conversation?.greeting;
  if (isAgent) {
    rawDescription = localizedAgentDescription;
  }
  if (modelSpecDescription) {
    rawDescription = modelSpecDescription;
  }
  const description = rawDescription ?? '';
  const activeModelName = getModelDisplayName(
    activeModelSpec?.preset.model ?? agentEntity?.model ?? conversation?.model,
    lang,
  );

  // Clamp long descriptions by default to avoid overlapping the chat input area.
  const shouldClampDescription = description.length > 160;

  const getGreeting = useCallback(() => {
    const resolvedCustomWelcome = getLocalizedConfigValue(
      startupConfig?.interface?.customWelcome,
      '',
    );
    if (resolvedCustomWelcome) {
      const customWelcome = resolvedCustomWelcome;
      // Replace {{user.name}} with actual user name if available
      if (user?.name && customWelcome.includes('{{user.name}}')) {
        return customWelcome.replace(/{{user.name}}/g, user.name);
      }
      return customWelcome;
    }

    const now = new Date();
    const hours = now.getHours();

    const dayOfWeek = now.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

    // Early morning (midnight to 4:59 AM)
    if (hours >= 0 && hours < 5) {
      return localize('com_ui_late_night');
    }
    // Morning (6 AM to 11:59 AM)
    else if (hours < 12) {
      if (isWeekend) {
        return localize('com_ui_weekend_morning');
      }
      return localize('com_ui_good_morning');
    }
    // Afternoon (12 PM to 4:59 PM)
    else if (hours < 17) {
      return localize('com_ui_good_afternoon');
    }
    // Evening (5 PM to 8:59 PM)
    else {
      return localize('com_ui_good_evening');
    }
  }, [getLocalizedConfigValue, localize, startupConfig?.interface?.customWelcome, user?.name]);

  const handleLineCountChange = useCallback((count: number) => {
    setTextHasMultipleLines(count > 1);
    setLineCount(count);
  }, []);

  useEffect(() => {
    // Recalculate content height when the text content changes.
    if (contentRef.current) {
      setContentHeight(contentRef.current.offsetHeight);
    }
  }, [lineCount, description]);

  useEffect(() => {
    // Reset the expanded state when the description changes.
    setIsDescriptionExpanded(false);
    setIsDescriptionTruncated(false);
  }, [description]);

  useEffect(() => {
    // Check if the description text is actually truncated (scrollHeight > clientHeight).
    // Only check when the description is clamped (not expanded).
    if (descriptionRef.current && shouldClampDescription && !isDescriptionExpanded) {
      const { scrollHeight, clientHeight } = descriptionRef.current;
      // Add a small tolerance (2px) to account for rounding differences.
      setIsDescriptionTruncated(scrollHeight > clientHeight + 2);
    } else {
      setIsDescriptionTruncated(false);
    }
  }, [description, shouldClampDescription, isDescriptionExpanded]);

  const getDynamicMargin = useMemo(() => {
    // Calculate bottom margin to ensure content doesn't overlap with the chat input.
    // The margin scales with content height and description length to prevent overlap.
    // Always account for quick actions (we render defaults when starters are missing).
    let margin = 'mb-8';

    // Add extra margin for longer descriptions.
    if (description && description.length > 100) {
      margin = 'mb-12';
    }

    // Scale margin based on actual measured content height.
    // This ensures the landing content doesn't overlap with the chat input.
    if (contentHeight > 300) {
      margin = 'mb-20';
    } else if (contentHeight > 250) {
      margin = 'mb-16';
    } else if (contentHeight > 200) {
      margin = 'mb-14';
    } else if (contentHeight > 150) {
      margin = 'mb-12';
    }

    return margin;
  }, [description, contentHeight]);

  const greetingText =
    getLocalizedConfigValue(startupConfig?.interface?.customWelcome, '') !== ''
      ? getGreeting()
      : getGreeting() + (user?.name ? ', ' + user.name : '');
  const shouldShowEntityName = name.trim() !== '';

  const introTriggerClassName =
    'animate-fadeIn mt-3 text-xs font-medium text-text-tertiary underline-offset-2 transition-colors hover:text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light';
  const introTrigger = !showMainIntro && mainIntroAvailable && (
    <button type="button" onClick={retriggerMainIntro} className={introTriggerClassName}>
      {localize('com_ui_what_can_nova_do')}
    </button>
  );
  const pbIntroTrigger = !showProtectedBIntro && isProtectedB && (
    <button type="button" onClick={retriggerProtectedBIntro} className={introTriggerClassName}>
      {localize('com_ui_what_can_nova_do')}
    </button>
  );

  if (showMainIntro || showProtectedBIntro) {
    return (
      <div
        className={`landing-content-shell mb-8 flex min-h-0 w-full flex-1 transform-gpu flex-col items-center justify-center pb-4 transition-all duration-200 ${centerFormOnLanding ? 'max-h-full sm:max-h-0' : 'max-h-full'}`}
      >
        {showProtectedBIntro ? (
          <ProtectedBIntro onDismiss={dismissProtectedBIntro} />
        ) : (
          <NovaIntro onDismiss={dismissMainIntro} />
        )}
      </div>
    );
  }

  if (getInteractionMode(conversation) === InteractionMode.work) {
    return (
      <div
        className={`landing-content-shell landing-work-content-shell mb-20 flex min-h-0 w-full flex-1 transform-gpu flex-col items-center justify-center pb-8 transition-all duration-200 ${centerFormOnLanding ? 'max-h-full sm:max-h-0' : 'max-h-full'}`}
      >
        <div className="flex max-w-xl flex-col items-center px-4 text-center">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-gc-navy/15 bg-gc-navy/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-gc-navy shadow-[0_0_18px_rgba(38,73,110,0.10)] dark:border-gc-navy-light/25 dark:bg-gc-navy-light/10 dark:text-gc-navy-light">
            <WandSparkles className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            {localize('com_ui_work_mode_badge')}
          </div>
          <h2 className="text-2xl font-medium tracking-tight text-text-primary sm:text-3xl">
            {localize('com_ui_work_heading')}
          </h2>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-text-secondary">
            {localize('com_ui_work_description')}
          </p>
          <ModelAttribution label={localize('com_ui_powered_by')} modelName={activeModelName} />
          {introTrigger}
          {pbIntroTrigger}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`landing-content-shell ${isAgentConversation ? 'landing-agent-content-shell' : ''} flex min-h-0 w-full flex-1 transform-gpu flex-col items-center justify-center pb-16 transition-all duration-200 ${centerFormOnLanding ? 'max-h-full sm:max-h-0' : 'max-h-full'} ${getDynamicMargin}`}
    >
      <div ref={contentRef} className="flex flex-col items-center gap-0 p-2">
        <div
          className={`flex ${textHasMultipleLines ? 'flex-col' : 'flex-col md:flex-row'} items-center justify-center gap-2`}
        >
          <div className={`relative size-10 justify-center ${textHasMultipleLines ? 'mb-2' : ''}`}>
            <ConvoIcon
              agentsMap={resolvedAgentsMap}
              assistantMap={assistantMap}
              conversation={conversation}
              endpointsConfig={endpointsConfig}
              containerClassName={containerClassName}
              context="landing"
              className="h-2/3 w-2/3 text-black dark:text-white"
              size={41}
            />
            {startupConfig?.showBirthdayIcon && (
              <TooltipAnchor
                className="absolute bottom-[27px] right-2"
                description={localize('com_ui_happy_birthday')}
                aria-label={localize('com_ui_happy_birthday')}
              >
                <BirthdayIcon />
              </TooltipAnchor>
            )}
          </div>
          {isPendingAgentEntity && (
            <div
              className="flex min-h-12 items-center justify-center"
              aria-live="polite"
              role="status"
            >
              <Spinner className="h-6 w-6 text-text-primary" />
            </div>
          )}
          {!isPendingAgentEntity && shouldShowEntityName && (
            <div className="flex flex-col items-center gap-0 p-2">
              <SplitText
                key={`split-text-${name}`}
                text={name}
                className={`${getTextSizeClass(name)} font-medium text-text-primary`}
                delay={50}
                textAlign="center"
                animationFrom={{ opacity: 0, transform: 'translate3d(0,50px,0)' }}
                animationTo={{ opacity: 1, transform: 'translate3d(0,0,0)' }}
                easing={easings.easeOutCubic}
                threshold={0}
                rootMargin="0px"
                onLineCountChange={handleLineCountChange}
              />
            </div>
          )}
          {!isPendingAgentEntity && !shouldShowEntityName && (
            <SplitText
              key={`split-text-${greetingText}${user?.name ? '-user' : ''}`}
              text={greetingText}
              className={`${getTextSizeClass(greetingText)} font-medium text-text-primary`}
              delay={50}
              textAlign="center"
              animationFrom={{ opacity: 0, transform: 'translate3d(0,50px,0)' }}
              animationTo={{ opacity: 1, transform: 'translate3d(0,0,0)' }}
              easing={easings.easeOutCubic}
              threshold={0}
              rootMargin="0px"
              onLineCountChange={handleLineCountChange}
            />
          )}
        </div>
        {!description && !shouldShowEntityName && !isAgentConversation && (
          <p className="animate-fadeIn mt-3 max-w-md text-center text-sm leading-relaxed text-text-secondary">
            {localize('com_ui_chat_landing_hint')}
          </p>
        )}
        {description && (
          <div className="flex w-full max-w-lg flex-col items-center">
            <div
              ref={descriptionRef}
              className={`landing-description animate-fadeIn mt-4 text-center text-sm font-normal leading-relaxed text-text-primary ${
                shouldClampDescription && !isDescriptionExpanded ? 'line-clamp-3' : ''
              }`}
            >
              {description}
            </div>
            {/* Only show the toggle button if text is actually truncated */}
            {isDescriptionTruncated && (
              <button
                type="button"
                onClick={() => setIsDescriptionExpanded((prev) => !prev)}
                className="mt-2 text-xs font-semibold text-text-secondary hover:text-text-primary"
                aria-expanded={false}
              >
                {localize('com_ui_show_more')}
              </button>
            )}
            {isDescriptionExpanded && shouldClampDescription && (
              <button
                type="button"
                onClick={() => setIsDescriptionExpanded(false)}
                className="mt-2 text-xs font-semibold text-text-secondary hover:text-text-primary"
                aria-expanded={true}
              >
                {localize('com_ui_show_less')}
              </button>
            )}
          </div>
        )}

        <ModelAttribution
          label={localize('com_ui_powered_by')}
          modelName={getModelDisplayName(agentEntity?.model, lang)}
        />
        {introTrigger}
        {pbIntroTrigger}
      </div>
    </div>
  );
}
