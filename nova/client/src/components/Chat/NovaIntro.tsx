import { useCallback } from 'react';
import { MessageCircle, Paperclip, WandSparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { InteractionMode } from '~/common/interaction';
import { useInteractionModeSelection, useLocalize, usePrefillComposer } from '~/hooks';
import { useChatContext } from '~/Providers';
import { cn } from '~/utils';

type IntroExample = {
  labelKey: TranslationKeys;
  promptKey: TranslationKeys;
};

type IntroCard = {
  mode: InteractionMode;
  icon: LucideIcon;
  titleKey: TranslationKeys;
  descriptionKey: TranslationKeys;
  examples: IntroExample[];
};

/** Recognizable anchors only; the "+ more" chip covers the code interpreter's broader output. */
const WORK_FORMAT_BADGES = ['Word', 'PowerPoint', 'Excel'];

const INTRO_CARDS: IntroCard[] = [
  {
    mode: InteractionMode.chat,
    icon: MessageCircle,
    titleKey: 'com_ui_chat',
    descriptionKey: 'com_ui_intro_chat_description',
    examples: [
      {
        labelKey: 'com_ui_chat_starter_summarize',
        promptKey: 'com_ui_chat_starter_summarize_prompt',
      },
      { labelKey: 'com_ui_chat_starter_email', promptKey: 'com_ui_chat_starter_email_prompt' },
    ],
  },
  {
    mode: InteractionMode.work,
    icon: WandSparkles,
    titleKey: 'com_ui_work',
    descriptionKey: 'com_ui_intro_work_description',
    examples: [
      { labelKey: 'com_ui_work_starter_brief', promptKey: 'com_ui_work_starter_brief_prompt' },
      {
        labelKey: 'com_ui_work_starter_spreadsheet',
        promptKey: 'com_ui_work_starter_spreadsheet_prompt',
      },
    ],
  },
];

type IntroShellProps = {
  heading: string;
  subheading: string;
  note: React.ReactNode;
  onDismiss: () => void;
  children: React.ReactNode;
  isProtectedB?: boolean;
};

/** Shared takeover layout for the first-run intros (heading, cards grid, note + CTA). */
export function IntroShell({
  heading,
  subheading,
  note,
  onDismiss,
  children,
  isProtectedB = false,
}: IntroShellProps) {
  const localize = useLocalize();

  return (
    <div className="relative mx-auto flex w-full max-w-2xl flex-col items-center px-4 text-center">
      <button
        type="button"
        onClick={onDismiss}
        className="absolute -top-1 right-4 text-xs font-medium text-text-tertiary transition-colors hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
      >
        {localize('com_ui_skip')}
      </button>
      <h2 className="text-lg font-medium tracking-tight text-text-primary sm:text-xl">{heading}</h2>
      <p className="mt-1 text-xs text-text-secondary sm:text-sm">{subheading}</p>
      <div className="mt-3 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">{children}</div>
      <div className="mt-3 flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2">
        {note}
        <button
          type="button"
          onClick={onDismiss}
          className={cn(
            'rounded-full px-4 py-1.5 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
            isProtectedB
              ? 'bg-[#8f0f14] hover:bg-[#760c10] focus-visible:ring-[#8f0f14] dark:bg-[#8f0f14] dark:hover:bg-[#760c10] dark:focus-visible:ring-red-400'
              : 'bg-gc-navy hover:bg-gc-navy/90 focus-visible:ring-gc-navy dark:bg-gc-navy-light dark:hover:bg-gc-navy-light/90',
          )}
        >
          {localize('com_ui_intro_get_started')}
        </button>
      </div>
    </div>
  );
}

/** First-run explainer for the Chat/Work split; retriggerable from the landing. */
export default function NovaIntro({ onDismiss }: { onDismiss: () => void }) {
  const localize = useLocalize();
  const prefillComposer = usePrefillComposer();
  const { conversation, files, index, setConversation } = useChatContext();
  const pendingFilesDescription = localize('com_ui_interaction_mode_files_pending');
  const selectInteractionMode = useInteractionModeSelection({
    conversation,
    index,
    setConversation,
  });

  const handleExample = useCallback(
    (mode: InteractionMode, promptKey: TranslationKeys) => {
      if (conversation && conversation.interactionMode !== mode) {
        const didChangeMode = selectInteractionMode(mode);
        if (!didChangeMode) {
          return;
        }
      }
      prefillComposer(localize(promptKey));
      onDismiss();
    },
    [conversation, localize, onDismiss, prefillComposer, selectInteractionMode],
  );

  return (
    <IntroShell
      heading={localize('com_ui_intro_heading')}
      subheading={localize('com_ui_intro_subheading')}
      onDismiss={onDismiss}
      note={
        <p className="inline-flex items-center gap-1.5 text-xs text-text-tertiary">
          <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
          {localize('com_ui_intro_files_note')}
        </p>
      }
    >
      {INTRO_CARDS.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.titleKey}
            className={cn(
              'flex flex-col rounded-xl border p-3 text-left',
              card.mode === InteractionMode.work
                ? 'border-gc-navy/25 bg-gc-navy/[0.03] dark:border-gc-navy-light/25 dark:bg-gc-navy-light/[0.06]'
                : 'border-border-light bg-surface-primary',
            )}
          >
            <div className="flex items-center gap-2">
              <Icon
                className="h-4 w-4 shrink-0 text-gc-navy dark:text-gc-navy-light"
                strokeWidth={2.2}
                aria-hidden
              />
              <span className="text-sm font-semibold text-text-primary">
                {localize(card.titleKey)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {localize(card.descriptionKey)}
            </p>
            {card.mode === InteractionMode.work && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {WORK_FORMAT_BADGES.map((format) => (
                  <span
                    key={format}
                    className="rounded-full border border-gc-navy/20 bg-surface-primary px-2 py-0.5 text-[10px] font-medium text-text-secondary dark:border-gc-navy-light/25"
                  >
                    {format}
                  </span>
                ))}
                <span className="rounded-full border border-dashed border-border-medium px-2 py-0.5 text-[10px] font-medium text-text-tertiary">
                  {localize('com_ui_intro_more_formats')}
                </span>
              </div>
            )}
            <div className="mt-auto flex flex-col gap-1 pt-2.5">
              {card.examples.map((example) => {
                const isModeChangeBlocked =
                  files.size > 0 && conversation?.interactionMode !== card.mode;
                const label = localize(example.labelKey);
                return (
                  <button
                    key={example.labelKey}
                    type="button"
                    disabled={isModeChangeBlocked}
                    title={isModeChangeBlocked ? pendingFilesDescription : undefined}
                    aria-label={
                      isModeChangeBlocked ? `${label}. ${pendingFilesDescription}` : label
                    }
                    onClick={() => handleExample(card.mode, example.promptKey)}
                    className="rounded-lg border border-border-light bg-surface-secondary px-2.5 py-1.5 text-left text-xs text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-surface-secondary dark:focus-visible:ring-gc-navy-light"
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </IntroShell>
  );
}
