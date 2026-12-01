import { useState, useEffect, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { isTerminalToolOutputError } from '~/components/Chat/Messages/Content/ToolOutput';
import { useMessageContext } from '~/Providers';
import { useProgress, useExpandCollapse } from '~/hooks';
import store from '~/store';

interface ToolCallState {
  showCode: boolean;
  toggleCode: () => void;
  expandStyle: React.CSSProperties;
  expandRef: React.RefObject<HTMLDivElement>;
  progress: number;
  cancelled: boolean;
  hasError: boolean;
  hasOutput: boolean;
  hasContent: boolean;
}

export default function useToolCallState(
  initialProgress: number,
  isSubmitting: boolean,
  output: string,
  hasInput: boolean,
  onExpand?: () => void,
): ToolCallState {
  const autoExpand = useRecoilValue(store.autoExpandTools);
  const hasOutput = output.length > 0;
  const hasError = hasOutput && isTerminalToolOutputError(output);
  const hasContent = hasInput || hasOutput;
  const { toolCallsExpanded, toolCallsExpandVersion } = useMessageContext();

  const [showCode, setShowCode] = useState(() => toolCallsExpanded ?? (autoExpand && hasContent));
  const { style: expandStyle, ref: expandRef } = useExpandCollapse(showCode);

  useEffect(() => {
    if (toolCallsExpandVersion == null || toolCallsExpanded == null) {
      return;
    }
    setShowCode(toolCallsExpanded);
  }, [toolCallsExpanded, toolCallsExpandVersion]);

  useEffect(() => {
    if (autoExpand && hasContent) {
      setShowCode(true);
    }
  }, [autoExpand, hasContent]);

  useEffect(() => {
    if (hasError) {
      setShowCode(true);
    }
  }, [hasError]);

  const progress = useProgress(initialProgress);
  const toggleCode = useCallback(() => {
    setShowCode((prev) => {
      const next = !prev;
      if (next) {
        onExpand?.();
      }
      return next;
    });
  }, [onExpand]);
  const cancelled = !isSubmitting && progress < 1 && !hasError;

  return {
    showCode,
    toggleCode,
    expandStyle,
    expandRef,
    progress,
    cancelled,
    hasError,
    hasOutput,
    hasContent,
  };
}
