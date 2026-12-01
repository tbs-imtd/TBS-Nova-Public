import { useCallback, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogTitle,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogContent,
  AlertDialogDescription,
} from '@librechat/client';
import type { AgentForm } from '~/common';
import useLocalize from '~/hooks/useLocalize';

export default function useAgentStepLimitConfirmation(onSave: (data: AgentForm) => Promise<void>) {
  const localize = useLocalize();
  const [pendingSubmission, setPendingSubmission] = useState<AgentForm | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const confirmSave = useCallback(
    (data: AgentForm) => {
      if (data.recursion_limit != null && data.recursion_limit > 50) {
        returnFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        // Keep the validated submission pending; no mutation runs before confirmation.
        setPendingSubmission(data);
        return;
      }
      return onSave(data);
    },
    [onSave],
  );

  const stepLimitDialog = (
    <AlertDialog
      open={pendingSubmission != null}
      onOpenChange={(open) => {
        if (!open) {
          setPendingSubmission(null);
        }
      }}
    >
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocusRef.current?.isConnected) {
            returnFocusRef.current.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{localize('com_ui_agent_steps_warning_title')}</AlertDialogTitle>
          <AlertDialogDescription className="text-text-primary">
            {localize('com_ui_agent_steps_warning_description', {
              steps: pendingSubmission?.recursion_limit,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel type="button">{localize('com_ui_cancel')}</AlertDialogCancel>
          <AlertDialogAction
            type="button"
            onClick={() => {
              if (pendingSubmission != null) {
                const data = pendingSubmission;
                setPendingSubmission(null);
                void onSave(data);
              }
            }}
          >
            {localize('com_ui_confirm')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { confirmSave, stepLimitDialog };
}
