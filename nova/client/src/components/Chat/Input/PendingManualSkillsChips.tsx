import { memo, useCallback } from 'react';
import { ScrollText } from 'lucide-react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { useLocalize } from '~/hooks';
import store from '~/store';
import ComposerSelectionChip from './ComposerSelectionChip';

/**
 * Chip row rendered above the textarea showing skills the user picked in
 * the `$` popover for the next submission. Each chip has an × button to
 * remove that skill before sending — primary purpose is new-chat UX where
 * there's no submitted user message yet to render `SkillPills` on.
 *
 * Reads + writes `pendingManualSkillsByConvoId` atom directly. The atom
 * gets drained in `useChatFunctions.ask` on submit, so chips naturally
 * disappear once the message is sent.
 */
function PendingManualSkillsChips({ conversationId }: { conversationId: string }) {
  const localize = useLocalize();
  const skills = useRecoilValue(store.pendingManualSkillsByConvoId(conversationId));
  const setSkills = useSetRecoilState(store.pendingManualSkillsByConvoId(conversationId));

  const remove = useCallback(
    (name: string) => {
      setSkills((prev) => prev.filter((s) => s !== name));
    },
    [setSkills],
  );

  if (skills.length === 0) {
    return null;
  }

  return (
    <>
      {skills.map((name) => (
        <ComposerSelectionChip
          key={name}
          role="listitem"
          tone="context"
          icon={<ScrollText className="h-3.5 w-3.5" />}
          label={name}
          removeLabel={localize('com_ui_remove_skill_var', { 0: name })}
          onRemove={() => remove(name)}
        />
      ))}
    </>
  );
}

export default memo(PendingManualSkillsChips);
