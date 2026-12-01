import { atom, selectorFamily } from 'recoil';
import { TAttachment } from 'librechat-data-provider';
import { atomWithLocalStorage } from './utils';
import { BadgeItem } from '~/common';

export type ShortcutOverride = {
  mac: string | null;
  other: string | null;
};

type CustomShortcuts = Record<string, ShortcutOverride | undefined>;

const hideBannerHint = atomWithLocalStorage('hideBannerHint', [] as string[]);
const customShortcuts = atomWithLocalStorage<CustomShortcuts>('customKeyboardShortcuts', {});

const messageAttachmentsMap = atom<Record<string, TAttachment[] | undefined>>({
  key: 'messageAttachmentsMap',
  default: {},
});

/**
 * Selector to get attachments for a specific conversation.
 */
const conversationAttachmentsSelector = selectorFamily<
  Record<string, TAttachment[]>,
  string | undefined
>({
  key: 'conversationAttachments',
  get:
    (conversationId) =>
    ({ get }) => {
      if (!conversationId) {
        return {};
      }

      const attachmentsMap = get(messageAttachmentsMap);
      const result: Record<string, TAttachment[]> = {};

      // Filter to only include attachments for this conversation
      Object.entries(attachmentsMap).forEach(([messageId, attachments]) => {
        if (!attachments || attachments.length === 0) {
          return;
        }

        const relevantAttachments = attachments.filter(
          (attachment) => attachment.conversationId === conversationId,
        );

        if (relevantAttachments.length > 0) {
          result[messageId] = relevantAttachments;
        }
      });

      return result;
    },
});

const queriesEnabled = atom<boolean>({
  key: 'queriesEnabled',
  default: false,
});

const showShortcutsDialog = atom<boolean>({
  key: 'showShortcutsDialog',
  default: false,
});

export type KeyboardDeleteTarget = {
  conversationId: string;
  title: string;
};

const keyboardDeleteTarget = atom<KeyboardDeleteTarget | null>({
  key: 'keyboardDeleteTarget',
  default: null,
});

const isEditingBadges = atom<boolean>({
  key: 'isEditingBadges',
  default: false,
});

const deepResearch = atom<boolean>({
  key: 'deepResearch',
  default: false,
});

const deepResearchIncludeWeb = atom<boolean>({
  key: 'deepResearchIncludeWeb',
  default: true,
});

const sourceAnalysis = atom<boolean>({
  key: 'sourceAnalysis',
  default: false,
});

export const NOVA_INTRO_SEEN_KEY = 'nova:introSeen:v1';
export const PB_INTRO_SEEN_KEY = 'nova:pbIntroSeen:v1';

const introUnseen = (storageKey: string) => {
  try {
    return localStorage.getItem(storageKey) == null;
  } catch {
    return false;
  }
};

/** Whether the first-run Chat/Work intro takeover is visible. */
const showNovaIntro = atom<boolean>({
  key: 'showNovaIntro',
  default: introUnseen(NOVA_INTRO_SEEN_KEY),
});

/** Whether the first-run Protected B intro takeover is visible. */
const showProtectedBIntro = atom<boolean>({
  key: 'showProtectedBIntro',
  default: introUnseen(PB_INTRO_SEEN_KEY),
});

const chatBadges = atomWithLocalStorage<Pick<BadgeItem, 'id'>[]>('chatBadges', [
  // When adding new badges, make sure to add them to useChatBadges.ts as well and add them as last item
  // DO NOT CHANGE THE ORDER OF THE BADGES ALREADY IN THE ARRAY
  { id: '1' },
  // { id: '2' },
]);

export default {
  hideBannerHint,
  customShortcuts,
  messageAttachmentsMap,
  conversationAttachmentsSelector,
  queriesEnabled,
  showShortcutsDialog,
  keyboardDeleteTarget,
  isEditingBadges,
  deepResearch,
  deepResearchIncludeWeb,
  sourceAnalysis,
  showNovaIntro,
  showProtectedBIntro,
  chatBadges,
};
