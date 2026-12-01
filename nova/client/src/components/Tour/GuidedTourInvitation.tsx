import { Clock3, Sparkles, X } from 'lucide-react';
import { Button } from '@librechat/client';

import type { GuidedTourCatalogItem } from './registry';
import { useLocalize } from '~/hooks';

interface GuidedTourInvitationProps {
  item: GuidedTourCatalogItem;
  onDismiss: () => void;
  onStart: () => void;
}

export default function GuidedTourInvitation({
  item,
  onDismiss,
  onStart,
}: GuidedTourInvitationProps) {
  const localize = useLocalize();

  return (
    <aside
      aria-label={localize('com_ui_tour_invitation_label')}
      className="fixed right-5 top-16 z-[140] w-[min(380px,calc(100vw-2rem))] rounded-xl border border-border-light bg-surface-primary p-4 text-text-primary shadow-xl"
      role="status"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-active-alt">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {localize('com_ui_tour_invitation_eyebrow')}
          </p>
          <h2 className="mt-1 text-sm font-semibold text-text-primary">
            {localize(item.definition.titleKey)}
          </h2>
          <p className="mt-1 text-xs leading-5 text-text-secondary">
            {localize(item.definition.descriptionKey)}
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-text-secondary">
            <Clock3 className="size-3.5" aria-hidden="true" />
            {localize(item.definition.durationKey)}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md p-1 text-text-secondary hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          aria-label={localize('com_ui_close')}
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={onDismiss}>
          {localize('com_ui_tour_invitation_explore')}
        </Button>
        <Button type="button" variant="submit" onClick={onStart}>
          {localize('com_ui_tour_invitation_start')}
        </Button>
      </div>
    </aside>
  );
}
