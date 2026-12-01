import { useCallback } from 'react';
import { useChatFormContext } from '~/Providers';
import { mainTextareaId } from '~/common';

/**
 * Prefills the composer with an editable prompt template and focuses it,
 * so landing starters teach by example instead of submitting on click.
 */
export default function usePrefillComposer() {
  const methods = useChatFormContext();

  return useCallback(
    (text: string) => {
      methods.setValue('text', text, { shouldDirty: true, shouldTouch: true });
      requestAnimationFrame(() => {
        const textarea = document.getElementById(mainTextareaId) as HTMLTextAreaElement | null;
        if (!textarea) {
          return;
        }
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      });
    },
    [methods],
  );
}
