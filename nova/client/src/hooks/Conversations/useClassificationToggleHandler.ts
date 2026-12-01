import { useCallback } from 'react';
import { useRecoilState, useRecoilValue } from 'recoil';
import { Constants } from 'librechat-data-provider';
import type { TConversation, TStartupConfig } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import { useGetAgentByIdQuery } from '~/data-provider';
import { useApplyModelSpecEffects } from '~/hooks/Agents';
import { useAgentsMapContext } from '~/Providers/AgentsMapContext';
import { getInteractionMode, InteractionMode } from '~/common/interaction';
import {
  applyConversationClassificationToggleSelection,
  getConversationClassificationTarget,
  getInteractionModeDefaultModelSpec,
  getModelSelectionSourceForConversation,
  getModelSpecPreset,
  getStoredModelSelection,
} from '~/utils';
import store from '~/store';
import useResolvedNewChatDefault from './useResolvedNewChatDefault';

export default function useClassificationToggleHandler({
  conversation,
  index = 0,
  setConversation,
  startupConfig,
}: {
  conversation?: TConversation | null;
  index?: number;
  setConversation: SetterOrUpdater<TConversation | null>;
  startupConfig?: TStartupConfig;
}) {
  const applyModelSpecEffects = useApplyModelSpecEffects();
  const { resolveNewChatDefault } = useResolvedNewChatDefault();
  const agentsMap = useAgentsMapContext();
  const [unclassifiedSelection, setUnclassifiedSelection] = useRecoilState(
    store.unclassifiedSelectionByIndex(index),
  );
  const [selectionSource, setSelectionSource] = useRecoilState(
    store.modelSelectionSourceByIndex(index),
  );
  const [unclassifiedSelectionSource, setUnclassifiedSelectionSource] = useRecoilState(
    store.unclassifiedSelectionSourceByIndex(index),
  );
  const lang = useRecoilValue(store.lang);
  const selectedAgentQuery = useGetAgentByIdQuery(conversation?.agent_id, {
    enabled: !!conversation?.agent_id,
  });

  return useCallback(
    (classification: 'unclassified' | 'protected_b') => {
      if (!conversation) {
        return;
      }

      const currentClassification = getConversationClassificationTarget({
        startupConfig,
        conversation,
      });
      if (classification === 'protected_b' && currentClassification === 'unclassified') {
        setUnclassifiedSelection(conversation);
        setUnclassifiedSelectionSource(selectionSource);
      }

      const newChatDefaultResolution =
        classification === 'unclassified' ? resolveNewChatDefault() : null;

      if (newChatDefaultResolution?.status === 'pending') {
        return;
      }

      const interactionMode = getInteractionMode(conversation) ?? InteractionMode.chat;
      const modeDefaultSpec = getInteractionModeDefaultModelSpec({
        interactionMode,
        startupConfig,
      });
      const fallbackSelection = getModelSpecPreset(modeDefaultSpec, lang);
      const persistedSelection = getStoredModelSelection(index);
      const persistedUnclassifiedSelection =
        persistedSelection &&
        getConversationClassificationTarget({
          startupConfig,
          conversation: persistedSelection,
        }) === 'unclassified'
          ? persistedSelection
          : undefined;
      const persistedSelectionSource =
        persistedUnclassifiedSelection?.modelSelectionSource ??
        getModelSelectionSourceForConversation({
          conversation: persistedUnclassifiedSelection,
          startupConfig,
        });
      const restorableSelection = unclassifiedSelection ?? persistedUnclassifiedSelection;
      const restorableSelectionSource = unclassifiedSelection
        ? unclassifiedSelectionSource
        : persistedSelectionSource;
      const canRestoreStoredSelection =
        restorableSelection != null &&
        (restorableSelectionSource === 'user' ||
          getInteractionMode(restorableSelection as TConversation) === interactionMode);
      const nextUnclassifiedSelection =
        (canRestoreStoredSelection ? restorableSelection : null) ??
        (newChatDefaultResolution?.status === 'valid' ? newChatDefaultResolution.preset : null) ??
        fallbackSelection;
      let nextSelectionSource = restorableSelectionSource;
      if (!canRestoreStoredSelection) {
        nextSelectionSource = newChatDefaultResolution?.status === 'valid' ? 'user' : 'automatic';
      }
      const currentAgent = conversation.agent_id
        ? (selectedAgentQuery.data ?? agentsMap?.[conversation.agent_id])
        : null;
      const nextConversation = {
        ...conversation,
        ...applyConversationClassificationToggleSelection({
          startupConfig,
          conversation,
          classification,
          unclassifiedSelection: nextUnclassifiedSelection,
          currentAgent,
        }),
      };

      setConversation(
        nextConversation.conversationId === Constants.NEW_CONVO
          ? { ...nextConversation, disableParams: false }
          : nextConversation,
      );
      if (classification === 'unclassified') {
        setSelectionSource(nextSelectionSource);
      }

      if (classification !== 'unclassified' || !nextConversation.spec) {
        return;
      }

      applyModelSpecEffects({
        startupConfig,
        specName: nextConversation.spec,
        convoId:
          nextConversation.conversationId ?? conversation.conversationId ?? Constants.NEW_CONVO,
        interactionMode: nextConversation.interactionMode,
        isProtectedB: false,
      });
    },
    [
      agentsMap,
      applyModelSpecEffects,
      conversation,
      lang,
      index,
      resolveNewChatDefault,
      selectionSource,
      selectedAgentQuery.data,
      setSelectionSource,
      setUnclassifiedSelection,
      setUnclassifiedSelectionSource,
      setConversation,
      startupConfig,
      unclassifiedSelection,
      unclassifiedSelectionSource,
    ],
  );
}
