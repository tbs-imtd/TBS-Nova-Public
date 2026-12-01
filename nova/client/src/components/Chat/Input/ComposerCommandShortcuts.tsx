import { useMemo } from 'react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import { PermissionTypes, Permissions } from 'librechat-data-provider';

import { useChatContext } from '~/Providers';
import {
  useAgentCapabilities,
  useGetAgentsConfig,
  useHasAccess,
  useIntroVisibility,
  useLocalize,
  usePrefillComposer,
} from '~/hooks';
import store from '~/store';

interface ComposerCommandShortcutsProps {
  index: number;
}

interface CommandShortcut {
  command: '/' | '@' | '$';
  title: string;
  description: string;
  open: () => void;
}

const commandBadgeClassName =
  'bg-gc-navy/10 text-gc-navy group-hover:bg-gc-navy/15 dark:bg-gc-navy-light/15 dark:text-gc-navy-light dark:group-hover:bg-gc-navy-light/20';

function ComposerCommandShortcuts({ index }: ComposerCommandShortcutsProps) {
  const localize = useLocalize();
  const prefillComposer = usePrefillComposer();
  const { conversation } = useChatContext();
  const { anyIntroVisible } = useIntroVisibility(conversation);
  const { agentsConfig } = useGetAgentsConfig();
  const { skillsEnabled } = useAgentCapabilities(agentsConfig?.capabilities);

  const hasPromptsAccess = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.USE,
  });
  const hasAgentsAccess = useHasAccess({
    permissionType: PermissionTypes.AGENTS,
    permission: Permissions.USE,
  });
  const hasSkillsAccess = useHasAccess({
    permissionType: PermissionTypes.SKILLS,
    permission: Permissions.USE,
  });

  const atCommandEnabled = useRecoilValue(store.atCommand);
  const slashCommandEnabled = useRecoilValue(store.slashCommand);
  const dollarCommandEnabled = useRecoilValue(store.dollarCommand);
  const setShowPromptsPopover = useSetRecoilState(store.showPromptsPopoverFamily(index));
  const setShowMentionPopover = useSetRecoilState(store.showMentionPopoverFamily(index));
  const setShowSkillsPopover = useSetRecoilState(store.showSkillsPopoverFamily(index));

  const commandShortcuts = useMemo(() => {
    const shortcuts: CommandShortcut[] = [];

    if (hasPromptsAccess && slashCommandEnabled) {
      shortcuts.push({
        command: '/',
        title: localize('com_ui_command_prompts_title'),
        description: localize('com_ui_command_prompts_description'),
        open: () => setShowPromptsPopover(true),
      });
    }

    if (hasAgentsAccess && agentsConfig != null && atCommandEnabled) {
      shortcuts.push({
        command: '@',
        title: localize('com_ui_command_agents_title'),
        description: localize('com_ui_command_agents_description'),
        open: () => setShowMentionPopover(true),
      });
    }

    if (hasSkillsAccess && skillsEnabled && dollarCommandEnabled) {
      shortcuts.push({
        command: '$',
        title: localize('com_ui_command_skills_title'),
        description: localize('com_ui_command_skills_description'),
        open: () => setShowSkillsPopover(true),
      });
    }

    return shortcuts;
  }, [
    agentsConfig,
    atCommandEnabled,
    dollarCommandEnabled,
    hasAgentsAccess,
    hasPromptsAccess,
    hasSkillsAccess,
    localize,
    setShowMentionPopover,
    setShowPromptsPopover,
    setShowSkillsPopover,
    skillsEnabled,
    slashCommandEnabled,
  ]);

  if (anyIntroVisible || commandShortcuts.length === 0) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label={localize('com_ui_command_shortcuts')}
      className="mb-5 mt-3 flex w-full items-center justify-center gap-1 px-4 max-sm:hidden [@media(max-height:560px)]:hidden"
    >
      {commandShortcuts.map(({ command, title, description, open }, shortcutIndex) => (
        <button
          key={command}
          type="button"
          onClick={() => {
            prefillComposer(command);
            requestAnimationFrame(open);
          }}
          aria-label={`${title}: ${description}`}
          title={description}
          style={{
            animationDelay: `${shortcutIndex * 75}ms`,
            animationFillMode: 'backwards',
          }}
          className="group flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary transition-all duration-200 fade-in hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
        >
          <kbd
            className={`flex size-6 shrink-0 items-center justify-center rounded-md font-sans text-sm font-semibold transition-all duration-200 group-hover:-translate-y-0.5 ${commandBadgeClassName}`}
            aria-hidden="true"
          >
            {command}
          </kbd>
          <span className="truncate">{title}</span>
        </button>
      ))}
    </div>
  );
}

export default ComposerCommandShortcuts;
