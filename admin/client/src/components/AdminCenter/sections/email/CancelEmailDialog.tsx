import { useEffect, useState } from 'react';
import {
  Button,
  Spinner,
  OGDialog,
  OGDialogClose,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import type { TAdminEmailSummary } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { errorTextClassName, focusRingClassName, getAdminEmailErrorKey } from './utils';
import { useCancelAdminEmailMutation } from '~/data-provider';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type CancelEmailDialogProps = {
  /** The send to cancel; the dialog is open while this is set. */
  email: TAdminEmailSummary | null;
  /** Called after the dialog closes; `cancelled` is true when the server accepted the request. */
  onClose: (cancelled: boolean) => void;
};

export default function CancelEmailDialog({ email, onClose }: CancelEmailDialogProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const cancelMutation = useCancelAdminEmailMutation();
  const [errorKey, setErrorKey] = useState<TranslationKeys | null>(null);
  const isPending = cancelMutation.isLoading;

  useEffect(() => {
    setErrorKey(null);
  }, [email?.id]);

  const confirmCancel = () => {
    if (email == null || isPending) {
      return;
    }
    setErrorKey(null);
    cancelMutation.mutate(email.id, {
      onSuccess: ({ email: updated }) => {
        showToast({
          message: localize(
            updated.status === 'cancelled'
              ? 'com_ui_admin_emails_cancel_success'
              : 'com_ui_admin_emails_cancel_requested',
          ),
          severity: NotificationSeverity.SUCCESS,
        });
        onClose(true);
      },
      onError: (error) => {
        setErrorKey(getAdminEmailErrorKey(error, 'com_ui_admin_emails_cancel_error'));
      },
    });
  };

  return (
    <OGDialog
      open={email != null}
      onOpenChange={(open) => {
        if (!open && !isPending) {
          onClose(false);
        }
      }}
    >
      <OGDialogTemplate
        title={localize('com_ui_admin_emails_cancel_title')}
        className="max-w-md"
        showCloseButton={false}
        showCancelButton={false}
        footerClassName="gap-2 sm:space-x-0"
        main={
          <div className="space-y-3 text-sm text-text-primary">
            <p>{localize('com_ui_admin_emails_cancel_body', { subject: email?.subject ?? '' })}</p>
            <p role="alert" className={errorTextClassName}>
              {errorKey ? localize(errorKey) : ''}
            </p>
          </div>
        }
        buttons={
          <>
            <OGDialogClose asChild>
              <Button variant="outline" disabled={isPending} className={focusRingClassName}>
                {localize('com_ui_admin_emails_cancel_keep')}
              </Button>
            </OGDialogClose>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              disabled={isPending}
              aria-busy={isPending || undefined}
              className={cn('min-w-36', focusRingClassName)}
            >
              {isPending && <Spinner className="size-4 motion-reduce:hidden" />}
              {localize('com_ui_admin_emails_cancel_confirm')}
            </Button>
          </>
        }
      />
    </OGDialog>
  );
}
