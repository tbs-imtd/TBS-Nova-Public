import { ShieldCheck } from 'lucide-react';
import { useLocalize } from '~/hooks';
import { useChatContext } from '~/Providers';
import { isProtectedBConversation } from '~/utils';

export default function ClassificationTicker() {
  const localize = useLocalize();
  const { conversation } = useChatContext();
  const isProtectedB =
    conversation?.classificationMode === 'protected_b' || isProtectedBConversation(conversation);
  const classificationLabel = isProtectedB
    ? localize('com_ui_classification_protected_b')
    : localize('com_ui_classification_unclassified');

  return (
    <div
      aria-label={localize('com_nova_classification_label')}
      className="absolute left-1/2 top-3 z-10 flex max-w-[calc(100%-0.75rem)] -translate-x-1/2 -translate-y-1/2 items-center overflow-hidden sm:max-w-[calc(100%-1rem)]"
    >
      <span
        className={
          isProtectedB
            ? 'classification-badge inline-flex flex-shrink-0 cursor-text select-text items-center gap-1 whitespace-nowrap rounded bg-[#c4161c] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white'
            : 'classification-badge inline-flex flex-shrink-0 cursor-text select-text items-center gap-1 whitespace-nowrap rounded bg-[linear-gradient(135deg,var(--gc-navy-light)_0%,var(--gc-navy)_100%)] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-[0_2px_4px_rgba(38,55,74,0.25)]'
        }
      >
        <ShieldCheck
          className="h-3.5 w-3.5 flex-shrink-0 text-white"
          strokeWidth={2.2}
          aria-hidden="true"
        />
        {classificationLabel}
      </span>
    </div>
  );
}
