import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { clearChatPrefill, readChatPrefill } from '~/constants/chat';
import { logger } from '~/utils';

export default function useFocusChatEffect(
  textAreaRef: React.RefObject<HTMLTextAreaElement>,
  shouldFocusChat = true,
  prefillComposer?: (text: string) => void,
  deferFocus = false,
) {
  const location = useLocation();
  const navigate = useNavigate();
  const storedPrefillText = readChatPrefill();
  const locationPrefillText =
    typeof location.state?.prefillText === 'string' ? location.state.prefillText.trim() : '';
  const prefillText = locationPrefillText || storedPrefillText;
  const focusChat = location.state?.focusChat === true || storedPrefillText !== '';
  const currentPath = `${window.location.pathname}${window.location.search ?? ''}`;

  useEffect(() => {
    if (deferFocus) {
      return;
    }

    if (!focusChat && prefillText === '') {
      return;
    }

    if (focusChat && !textAreaRef?.current && prefillText === '') {
      return;
    }

    if (prefillText !== '') {
      prefillComposer?.(prefillText);
      clearChatPrefill();
    }

    if (textAreaRef?.current && focusChat) {
      logger.log(
        'conversation',
        `Focusing textarea on location state change: ${location.pathname}`,
      );

      const hasCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches;
      const hasHover = window.matchMedia?.('(hover: hover)').matches;

      if (!shouldFocusChat || hasCoarsePointer || !hasHover) {
        navigate(currentPath, {
          replace: true,
          state: {},
        });
        return;
      }

      textAreaRef.current?.focus();
    }

    navigate(currentPath, {
      replace: true,
      state: {},
    });
  }, [
    deferFocus,
    focusChat,
    currentPath,
    location.pathname,
    navigate,
    prefillComposer,
    prefillText,
    shouldFocusChat,
    textAreaRef,
  ]);
}
