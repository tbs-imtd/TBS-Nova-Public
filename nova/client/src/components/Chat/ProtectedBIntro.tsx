import { useCallback } from 'react';
import { CloudOff, FileSearch, Lock, ShieldCheck, WandSparkles } from 'lucide-react';
import type { TranslationKeys } from '~/hooks';
import { InteractionMode } from '~/common/interaction';
import { useLocalize, usePrefillComposer } from '~/hooks';
import { useChatContext } from '~/Providers';
import { IntroShell } from './NovaIntro';

const SECURITY_FACTS: { icon: typeof Lock; labelKey: TranslationKeys }[] = [
  { icon: Lock, labelKey: 'com_ui_pb_intro_fact_locked' },
  { icon: CloudOff, labelKey: 'com_ui_pb_intro_fact_no_web' },
];

const PB_EXAMPLES: { labelKey: TranslationKeys; promptKey: TranslationKeys }[] = [
  {
    labelKey: 'com_ui_pb_intro_starter_analyse',
    promptKey: 'com_ui_pb_intro_starter_analyse_prompt',
  },
  { labelKey: 'com_ui_work_starter_brief', promptKey: 'com_ui_work_starter_brief_prompt' },
];

/** First-run explainer for the Protected B space; retriggerable from the PB landing. */
export default function ProtectedBIntro({ onDismiss }: { onDismiss: () => void }) {
  const localize = useLocalize();
  const prefillComposer = usePrefillComposer();
  const { conversation, setConversation } = useChatContext();

  const handleExample = useCallback(
    (promptKey: TranslationKeys) => {
      if (conversation && conversation.interactionMode !== InteractionMode.work) {
        setConversation((current) =>
          current ? { ...current, interactionMode: InteractionMode.work } : current,
        );
      }
      prefillComposer(localize(promptKey));
      onDismiss();
    },
    [conversation, localize, onDismiss, prefillComposer, setConversation],
  );

  return (
    <IntroShell
      heading={localize('com_ui_pb_intro_heading')}
      subheading={localize('com_ui_pb_intro_subheading')}
      onDismiss={onDismiss}
      isProtectedB
      note={
        <p className="inline-flex items-center gap-1.5 text-xs text-text-tertiary">
          <ShieldCheck className="h-3 w-3 shrink-0 text-[#c4161c] dark:text-red-400" aria-hidden />
          {localize('com_ui_pb_intro_note')}
        </p>
      }
    >
      <div className="flex flex-col rounded-xl border border-[#c4161c]/25 bg-[#c4161c]/[0.03] p-3 text-left dark:border-red-400/25 dark:bg-red-400/[0.06]">
        <div className="flex items-center gap-2">
          <ShieldCheck
            className="h-4 w-4 shrink-0 text-[#c4161c] dark:text-red-400"
            strokeWidth={2.2}
            aria-hidden
          />
          <span className="text-sm font-semibold text-text-primary">
            {localize('com_ui_pb_intro_secure_title')}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          {localize('com_ui_pb_intro_secure_description')}
        </p>
        <div className="mt-auto flex flex-col gap-1 pt-2.5">
          {SECURITY_FACTS.map(({ icon: Icon, labelKey }) => (
            <span
              key={labelKey}
              className="inline-flex items-center gap-2 rounded-lg border border-border-light bg-surface-primary px-2.5 py-1.5 text-left text-xs text-text-secondary"
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {localize(labelKey)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-col rounded-xl border border-gc-navy/25 bg-gc-navy/[0.03] p-3 text-left dark:border-gc-navy-light/25 dark:bg-gc-navy-light/[0.06]">
        <div className="flex items-center gap-2">
          <WandSparkles
            className="h-4 w-4 shrink-0 text-gc-navy dark:text-gc-navy-light"
            strokeWidth={2.2}
            aria-hidden
          />
          <span className="text-sm font-semibold text-text-primary">
            {localize('com_ui_pb_intro_capabilities_title')}
          </span>
        </div>
        <p className="mt-1 inline-flex items-start gap-1.5 text-xs leading-relaxed text-text-secondary">
          <FileSearch className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {localize('com_ui_pb_intro_capabilities_description')}
        </p>
        <div className="mt-auto flex flex-col gap-1 pt-2.5">
          {PB_EXAMPLES.map(({ labelKey, promptKey }) => (
            <button
              key={labelKey}
              type="button"
              onClick={() => handleExample(promptKey)}
              className="rounded-lg border border-border-light bg-surface-secondary px-2.5 py-1.5 text-left text-xs text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
            >
              {localize(labelKey)}
            </button>
          ))}
        </div>
      </div>
    </IntroShell>
  );
}
