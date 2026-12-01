import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToastContext } from '@librechat/client';
import {
  Constants,
  QueryKeys,
  dataService,
  EModelEndpoint,
  ClassificationMode,
  isAssistantsEndpoint,
} from 'librechat-data-provider';
import type { TConversation, TPreset, Agent } from 'librechat-data-provider';
import useGetConversation from '~/hooks/Conversations/useGetConversation';
import useDefaultConvo from '~/hooks/Conversations/useDefaultConvo';
import { useAgentsMapContext } from '~/Providers/AgentsMapContext';
import useNewConvo from '~/hooks/useNewConvo';
import { useGetStartupConfig } from '~/data-provider';
import { useAgentsMap, useAuthContext, useLocalize } from '~/hooks';
import {
  isProtectedBConversationLocked,
  isProtectedBEndpointSelectionAllowed,
  logger,
  synchronizeConversationClassification,
} from '~/utils';

export default function useSelectAgent() {
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuthContext();
  const contextAgentsMap = useAgentsMapContext();
  const lazyAgentsMap = useAgentsMap({ isAuthenticated });
  const agentsMap = contextAgentsMap ?? lazyAgentsMap;
  const getDefaultConversation = useDefaultConvo();
  const { newConversation } = useNewConvo();
  const getConversation = useGetConversation(0);
  const { data: startupConfig } = useGetStartupConfig();
  const { showToast } = useToastContext();
  const localize = useLocalize();

  const updateConversation = useCallback(
    async (agent: Partial<Agent>, template: Partial<TPreset | TConversation>) => {
      const conversation = await getConversation();
      logger.log('conversation', 'Updating conversation with agent', agent);
      if (isAssistantsEndpoint(conversation?.endpoint)) {
        newConversation({
          template: { ...(template as Partial<TConversation>) },
          preset: template as Partial<TPreset>,
        });
        return;
      }
      const templateConvo = template as Partial<TConversation>;
      const currentConvo = getDefaultConversation({
        conversation: {
          ...(conversation ?? {}),
          agent_id: agent.id,
          classificationMode: templateConvo.classificationMode,
          classification: templateConvo.classification,
          dataClassification: templateConvo.dataClassification,
        },
        preset: template,
      });
      newConversation({
        template: currentConvo,
        preset: template as Partial<TPreset>,
      });
    },
    [getConversation, getDefaultConversation, newConversation],
  );

  const onSelect = useCallback(
    async (value: string) => {
      const agent = agentsMap?.[value];
      if (!agent) {
        return;
      }

      const conversation = await getConversation();
      const isProtectedB = isProtectedBEndpointSelectionAllowed({ startupConfig, agent });
      if (isProtectedBConversationLocked(conversation) && !isProtectedB) {
        showToast({
          message:
            localize('com_ui_protected_b_agent_lock') ||
            'Protected B chats can only switch to other Protected B agents.',
          status: 'warning',
        });
        return;
      }

      if (
        isProtectedBConversationLocked(conversation) &&
        startupConfig?.protectedB?.enabled === false
      ) {
        showToast({
          message:
            localize('com_ui_protected_b_disabled_view_only') ||
            'Protected B chats are view-only while the feature is disabled.',
          status: 'warning',
        });
        return;
      }

      const template: Partial<TPreset | TConversation> = {
        ...synchronizeConversationClassification({
          startupConfig,
          conversation: {
            ...(conversation ?? {}),
            endpoint: EModelEndpoint.agents,
            agent_id: agent.id,
            conversationId: Constants.NEW_CONVO as string,
            classificationMode: isProtectedB
              ? ClassificationMode.protected_b
              : ClassificationMode.unclassified,
          },
          classification: isProtectedB ? 'protected_b' : 'unclassified',
          protectedBAgentId: isProtectedB ? agent.id : undefined,
          commitProtectedB: isProtectedB,
        }),
      };

      await updateConversation({ id: agent.id }, template);

      try {
        const fullAgent = await queryClient.fetchQuery([QueryKeys.agent, agent.id], () =>
          dataService.getAgentById({
            agent_id: agent.id,
          }),
        );
        if (fullAgent) {
          await updateConversation(fullAgent, { ...template, agent_id: fullAgent.id });
        }
      } catch (error) {
        if ((error as { silent: boolean } | undefined)?.silent) {
          console.warn('Current fetch was cancelled');
          return;
        }
        console.error('Error fetching full agent data:', error);
        await updateConversation({}, { ...template, agent_id: undefined });
      }
    },
    [
      agentsMap,
      getConversation,
      localize,
      queryClient,
      showToast,
      startupConfig,
      updateConversation,
    ],
  );

  return { onSelect };
}
