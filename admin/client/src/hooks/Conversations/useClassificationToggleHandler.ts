import { useCallback } from 'react';
import { Constants } from 'librechat-data-provider';
import type { TConversation, TStartupConfig } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import { useGetAgentByIdQuery } from '~/data-provider';
import { useApplyModelSpecEffects } from '~/hooks/Agents';
import { useAgentsMapContext } from '~/Providers/AgentsMapContext';
import { applyConversationClassificationToggleSelection } from '~/utils';
import useResolvedNewChatDefault from './useResolvedNewChatDefault';

export default function useClassificationToggleHandler({
  conversation,
  setConversation,
  startupConfig,
}: {
  conversation?: TConversation | null;
  setConversation: SetterOrUpdater<TConversation | null>;
  startupConfig?: TStartupConfig;
}) {
  const applyModelSpecEffects = useApplyModelSpecEffects();
  const { resolveNewChatDefault } = useResolvedNewChatDefault();
  const agentsMap = useAgentsMapContext();
  const selectedAgentQuery = useGetAgentByIdQuery(conversation?.agent_id, {
    enabled: !!conversation?.agent_id,
  });

  return useCallback(
    (classification: 'unclassified' | 'protected_b') => {
      if (!conversation) {
        return;
      }

      const newChatDefaultResolution =
        classification === 'unclassified' ? resolveNewChatDefault() : null;

      if (newChatDefaultResolution?.status === 'pending') {
        return;
      }

      const unclassifiedSelection =
        newChatDefaultResolution?.status === 'valid' ? newChatDefaultResolution.preset : null;
      const currentAgent = conversation.agent_id
        ? (selectedAgentQuery.data ?? agentsMap?.[conversation.agent_id])
        : null;
      const nextConversation = {
        ...conversation,
        ...applyConversationClassificationToggleSelection({
          startupConfig,
          conversation,
          classification,
          unclassifiedSelection,
          currentAgent,
        }),
      };

      setConversation(
        nextConversation.conversationId === Constants.NEW_CONVO
          ? { ...nextConversation, disableParams: false }
          : nextConversation,
      );

      if (classification !== 'unclassified' || !nextConversation.spec) {
        return;
      }

      applyModelSpecEffects({
        startupConfig,
        specName: nextConversation.spec,
        convoId:
          nextConversation.conversationId ?? conversation.conversationId ?? Constants.NEW_CONVO,
      });
    },
    [
      agentsMap,
      applyModelSpecEffects,
      conversation,
      resolveNewChatDefault,
      selectedAgentQuery.data,
      setConversation,
      startupConfig,
    ],
  );
}
