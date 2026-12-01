import { useMemo, useState, useEffect, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { useWatch } from 'react-hook-form';
import { EModelEndpoint } from 'librechat-data-provider';

import type { Agent, AssistantDocument } from 'librechat-data-provider';

import {
  useGetAssistantDocsQuery,
  useGetAgentByIdQuery,
  useGetEndpointsQuery,
  useGetStartupConfig,
} from '~/data-provider';
import { getInteractionMode, InteractionMode } from '~/common/interaction';
import {
  useChatContext,
  useAgentsMapContext,
  useChatFormContext,
  useAssistantsMapContext,
} from '~/Providers';
import { getIconEndpoint, getEntity, getLocalizedAgentName, getModelSpec } from '~/utils';
import { useLocalize, usePrefillComposer, useIntroVisibility } from '~/hooks';
import ConversationSuggestionList from './ConversationSuggestionList';
import store from '~/store';

const EMPTY_CONVERSATION_STARTERS: string[] = [];

const ConversationStarters = ({ index }: { index: number }) => {
  const { conversation, files } = useChatContext();
  const localize = useLocalize();
  const { control } = useChatFormContext();
  const agentsMap = useAgentsMapContext();
  const assistantMap = useAssistantsMapContext();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();
  const lang = useRecoilValue(store.lang);
  const isSubmitting = useRecoilValue(store.isSubmittingFamily(index));
  const composerText = useWatch({ control, name: 'text' }) ?? '';
  const [selectedPrompt, setSelectedPrompt] = useState('');
  const [showAllPrompts, setShowAllPrompts] = useState(false);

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

  const { data: queriedDocumentsMap } = useGetAssistantDocsQuery(endpointType, {
    select: (data) => new Map(data.map((dbA) => [dbA.assistant_id, dbA])),
  });
  const documentsMap = useMemo(
    () => queriedDocumentsMap ?? new Map<string, AssistantDocument>(),
    [queriedDocumentsMap],
  );

  const { entity, isAgent } = getEntity({
    endpoint: endpointType,
    agentsMap,
    assistantMap,
    agent_id: conversation?.agent_id,
    assistant_id: conversation?.assistant_id,
  });
  const conversationAgentId = isAgent ? conversation?.agent_id : undefined;
  const { data: fetchedAgent } = useGetAgentByIdQuery(conversationAgentId, {
    enabled: isAgent && conversationAgentId != null && conversationAgentId !== '',
  });
  const resolvedAgent = useMemo(
    () => fetchedAgent ?? (isAgent ? (entity as Agent | null | undefined) : undefined),
    [entity, fetchedAgent, isAgent],
  );

  const modelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );

  const conversationStarters = useMemo(() => {
    const isFrench = lang.toLowerCase().startsWith('fr');
    if (resolvedAgent) {
      const primary = isFrench
        ? resolvedAgent.conversation_starters_fr
        : resolvedAgent.conversation_starters;
      const fallback = isFrench
        ? resolvedAgent.conversation_starters
        : resolvedAgent.conversation_starters_fr;
      return primary?.length ? primary : (fallback ?? EMPTY_CONVERSATION_STARTERS);
    }

    if (entity?.conversation_starters?.length) {
      return entity.conversation_starters;
    }

    const modelSpecPrimary = isFrench
      ? modelSpec?.conversation_starters_fr
      : modelSpec?.conversation_starters;
    const modelSpecFallback = isFrench
      ? modelSpec?.conversation_starters
      : modelSpec?.conversation_starters_fr;
    if (modelSpecPrimary?.length || modelSpecFallback?.length) {
      return modelSpecPrimary?.length
        ? modelSpecPrimary
        : (modelSpecFallback ?? EMPTY_CONVERSATION_STARTERS);
    }

    if (isAgent) {
      return EMPTY_CONVERSATION_STARTERS;
    }

    return documentsMap.get(entity?.id ?? '')?.conversation_starters ?? EMPTY_CONVERSATION_STARTERS;
  }, [documentsMap, isAgent, entity, lang, modelSpec, resolvedAgent]);

  const prefillComposer = usePrefillComposer();
  const { anyIntroVisible } = useIntroVisibility(conversation);
  const interactionMode = getInteractionMode(conversation);
  const isWorkMode = interactionMode === InteractionMode.work;
  const localizedAgentName = resolvedAgent
    ? getLocalizedAgentName({ agent: resolvedAgent, lang })
    : (entity?.name ?? '');
  const sectionLabel = localize(
    isWorkMode ? 'com_ui_suggested_prompts_work' : 'com_ui_suggested_prompts_chat',
  );
  const shouldHide =
    anyIntroVisible ||
    conversationStarters.length === 0 ||
    composerText.trim().length > 0 ||
    files.size > 0 ||
    isSubmitting;
  const handlePromptSelection = useCallback(
    (text: string) => {
      prefillComposer(text);
      setSelectedPrompt(text);
    },
    [prefillComposer],
  );

  useEffect(() => {
    if (composerText.length === 0) {
      setSelectedPrompt('');
    }
  }, [composerText]);

  useEffect(() => {
    setShowAllPrompts(false);
  }, [conversationStarters]);

  if (shouldHide) {
    return null;
  }

  const suggestions = conversationStarters.map((text, promptIndex) => ({
    id: `${promptIndex}-${text}`,
    label: text,
    value: text,
  }));

  return (
    <div className="mb-3 mt-3 w-full px-4">
      <ConversationSuggestionList
        labelId={`suggested-prompts-label-${index}`}
        label={sectionLabel}
        secondaryLabel={
          isWorkMode && localizedAgentName ? (
            <p className="truncate text-xs text-text-tertiary">
              {localize('com_ui_suggested_prompts_using', { 0: localizedAgentName })}
            </p>
          ) : undefined
        }
        suggestions={suggestions}
        onSelect={(suggestion) => handlePromptSelection(suggestion.value)}
        showAll={showAllPrompts}
        onShowAll={() => setShowAllPrompts(true)}
        moreLabel={localize('com_ui_suggested_prompts_more')}
      />
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {selectedPrompt ? localize('com_ui_suggested_prompt_added') : ''}
      </span>
    </div>
  );
};

export default ConversationStarters;
