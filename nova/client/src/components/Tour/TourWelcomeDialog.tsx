import React from 'react';
import { Clock3, Sparkles } from 'lucide-react';
import {
  Button,
  OGDialog,
  OGDialogContent,
  OGDialogDescription,
  OGDialogTitle,
} from '@librechat/client';
import { useLocalize } from '~/hooks';

interface TourWelcomeDialogProps {
  onDismiss: () => void;
  onStart: () => void;
}

export default function TourWelcomeDialog({ onDismiss, onStart }: TourWelcomeDialogProps) {
  const localize = useLocalize();
  const startButtonRef = React.useRef<HTMLButtonElement>(null);

  const handleOpenAutoFocus = React.useCallback((event: Event) => {
    event.preventDefault();
    startButtonRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <OGDialog open={true} onOpenChange={(open) => !open && onDismiss()}>
      <OGDialogContent
        className="w-[calc(100vw-2rem)] max-w-xl overflow-hidden rounded-2xl border-border-light bg-surface-primary p-0 text-text-primary shadow-2xl"
        showCloseButton={true}
        aria-modal="true"
        onOpenAutoFocus={handleOpenAutoFocus}
      >
        <div className="border-b border-border-light px-6 py-5">
          <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-surface-active-alt text-text-primary">
            <Sparkles className="size-5" aria-hidden="true" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            {localize('com_ui_tour_welcome_eyebrow')}
          </p>
          <OGDialogTitle className="mt-2 text-2xl font-semibold leading-8">
            {localize('com_ui_tour_welcome_title')}
          </OGDialogTitle>
          <OGDialogDescription className="mt-3 text-sm leading-6 text-text-secondary">
            {localize('com_ui_tour_welcome_description')}
          </OGDialogDescription>
        </div>

        <div className="px-6 py-5">
          <div className="mb-5 flex items-start gap-2 rounded-xl bg-surface-secondary px-3 py-3 text-sm text-text-secondary">
            <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{localize('com_ui_tour_welcome_duration')}</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Button
              ref={startButtonRef}
              className="h-auto min-h-11 whitespace-normal px-3"
              variant="outline"
              onClick={onDismiss}
            >
              {localize('com_ui_tour_welcome_explore')}
            </Button>
            <Button
              className="h-auto min-h-11 whitespace-normal px-3"
              variant="submit"
              onClick={onStart}
            >
              {localize('com_ui_tour_welcome_take')}
            </Button>
          </div>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
