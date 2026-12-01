import { useCallback } from 'react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { EModelEndpoint } from 'librechat-data-provider';
import { useGetModelsQuery } from 'librechat-data-provider/react-query';
import type { TConversation } from 'librechat-data-provider';
import type { SetterOrUpdater } from 'recoil';
import { InteractionMode } from '~/common/interaction';
import { useGetEndpointsQuery, useGetStartupConfig } from '~/data-provider';
import { useAuthContext } from '~/hooks/AuthContext';
import useNewConvo from '~/hooks/useNewConvo';
import {
  getConversationClassificationTarget,
  getDefaultModelSpec,
  getInteractionModeDefaultModelSpec,
  getModelSpecPreset,
} from '~/utils';
import { AGENT_IDS } from '~/constants/agents';
import store from '~/store';

export default function useInteractionModeSelection({
  conversation,
  index = 0,
  setConversation,
}: {
  conversation?: TConversation | null;
  index?: number;
  setConversation: SetterOrUpdater<TConversation | null>;
}) {
  const { data: startupConfig } = useGetStartupConfig();
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const modelsQuery = useGetModelsQuery();
  const { user } = useAuthContext();
  const lang = useRecoilValue(store.lang);
  const isSubmitting = useRecoilValue(store.isSubmittingFamily(index));
  const files = useRecoilValue(store.filesByIndex(index));
  const selectionSource = useRecoilValue(store.modelSelectionSourceByIndex(index));
  const setSelectionSource = useSetRecoilState(store.modelSelectionSourceByIndex(index));
  const { newConversation } = useNewConvo(index);

  return useCallback(
    (interactionMode: InteractionMode) => {
      if (!conversation || isSubmitting || files.size > 0) {
        return false;
      }

      const setModeOnly = () => {
        setConversation((current) => (current ? { ...current, interactionMode } : current));
      };
      const isProtectedB =
        getConversationClassificationTarget({ startupConfig, conversation }) === 'protected_b';
      if (isProtectedB) {
        setModeOnly();
        return true;
      }

      const configuredModeSpecs = new Set(
        Object.values(startupConfig?.modelSpecs?.interactionModeDefaults ?? {}),
      );
      const isManagedSelection =
        (conversation.spec != null && configuredModeSpecs.has(conversation.spec)) ||
        (conversation.endpoint === EModelEndpoint.agents &&
          conversation.agent_id === AGENT_IDS.DEFAULT) ||
        conversation.endpoint == null;
      const defaultResolution = getDefaultModelSpec(startupConfig, endpointsConfig);
      const isCarriedSelection = defaultResolution?.last?.name === conversation.spec;
      const currentModeDefault = getInteractionModeDefaultModelSpec({
        interactionMode: conversation.interactionMode ?? InteractionMode.chat,
        startupConfig,
      });
      const isCurrentModeDefault = currentModeDefault?.name === conversation.spec;
      const shouldPreserveSelection =
        Boolean(user?.newChatDefault) ||
        (!isCurrentModeDefault && (selectionSource === 'user' || isCarriedSelection));

      if (!isManagedSelection || shouldPreserveSelection) {
        if (conversation.spec && !modelsQuery.data) {
          return false;
        }
        if (conversation.spec) {
          newConversation({
            template: { ...conversation, interactionMode },
            preset: { ...conversation, interactionMode },
            modelsData: modelsQuery.data,
            keepAddedConvos: true,
          });
          return true;
        }
        setModeOnly();
        return true;
      }

      const modelSpec = getInteractionModeDefaultModelSpec({ interactionMode, startupConfig });
      const preset = getModelSpecPreset(modelSpec, lang);
      if (!preset || !modelsQuery.data) {
        return false;
      }

      setSelectionSource('automatic');
      newConversation({
        template: { ...conversation, interactionMode },
        preset,
        modelsData: modelsQuery.data,
        keepAddedConvos: true,
      });
      return true;
    },
    [
      conversation,
      endpointsConfig,
      files.size,
      isSubmitting,
      lang,
      modelsQuery.data,
      newConversation,
      selectionSource,
      setConversation,
      setSelectionSource,
      startupConfig,
      user?.newChatDefault,
    ],
  );
}
