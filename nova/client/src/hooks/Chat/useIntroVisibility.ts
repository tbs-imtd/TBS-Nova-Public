import { useCallback } from 'react';
import { useRecoilState } from 'recoil';
import { isAgentsEndpoint } from 'librechat-data-provider';
import type { TConversation } from 'librechat-data-provider';
import { getConversationClassificationTarget } from '~/utils';
import { AGENT_IDS } from '~/constants/agents';
import { useOnboardingTour } from '~/components/Tour';
import { NOVA_INTRO_SEEN_KEY, PB_INTRO_SEEN_KEY } from '~/store/misc';
import { useGetStartupConfig } from '~/data-provider';
import store from '~/store';

const markSeen = (storageKey: string) => {
  try {
    localStorage.setItem(storageKey, new Date().toISOString());
  } catch {
    // Ignore storage failures; the intro simply reappears next session.
  }
};

/**
 * Single source of truth for the first-run intro takeovers: the Chat/Work intro
 * on the default landing, and the Protected B intro on the PB agent landing.
 * Landing renders them; ChatForm and ChatView suspend composer centering while
 * either is visible.
 */
export default function useIntroVisibility(conversation: TConversation | null) {
  const { data: startupConfig } = useGetStartupConfig();
  const { isBlockingIntros } = useOnboardingTour();
  const [mainIntroUnseen, setMainIntroUnseen] = useRecoilState(store.showNovaIntro);
  const [pbIntroUnseen, setPbIntroUnseen] = useRecoilState(store.showProtectedBIntro);

  const isAgentConversation =
    isAgentsEndpoint(conversation?.endpoint) || isAgentsEndpoint(conversation?.endpointType);
  const isProtectedB =
    getConversationClassificationTarget({ startupConfig, conversation }) === 'protected_b';
  const isDefaultNovaAgent = conversation?.agent_id === AGENT_IDS.DEFAULT;

  /** Curated model chats and historical legacy-Nova chats share the Chat/Work intro. */
  const mainIntroAvailable = !isProtectedB && (!isAgentConversation || isDefaultNovaAgent);
  const showProtectedBIntro = !isBlockingIntros && pbIntroUnseen && isProtectedB;
  const showMainIntro = !isBlockingIntros && mainIntroUnseen && mainIntroAvailable;

  const dismissMainIntro = useCallback(() => {
    markSeen(NOVA_INTRO_SEEN_KEY);
    setMainIntroUnseen(false);
  }, [setMainIntroUnseen]);

  const dismissProtectedBIntro = useCallback(() => {
    markSeen(PB_INTRO_SEEN_KEY);
    setPbIntroUnseen(false);
  }, [setPbIntroUnseen]);

  const retriggerMainIntro = useCallback(() => setMainIntroUnseen(true), [setMainIntroUnseen]);
  const retriggerProtectedBIntro = useCallback(() => setPbIntroUnseen(true), [setPbIntroUnseen]);

  return {
    isBlockingIntros,
    isProtectedB,
    isAgentConversation,
    mainIntroAvailable,
    showMainIntro,
    showProtectedBIntro,
    anyIntroVisible: showMainIntro || showProtectedBIntro,
    dismissMainIntro,
    dismissProtectedBIntro,
    retriggerMainIntro,
    retriggerProtectedBIntro,
  };
}
