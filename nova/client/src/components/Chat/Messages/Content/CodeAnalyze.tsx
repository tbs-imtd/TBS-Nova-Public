import { useEffect, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useProgress, useLocalize } from '~/hooks';
import { useMessageContext } from '~/Providers';
import { getCodeInterpreterOutputText, isTerminalToolOutputError } from './ToolOutput';
import ProgressText from './ProgressText';
import MarkdownLite from './MarkdownLite';
import store from '~/store';

export default function CodeAnalyze({
  initialProgress = 0.1,
  code,
  outputs = [],
  onExpand,
}: {
  initialProgress: number;
  code: string;
  outputs: Record<string, unknown>[];
  onExpand?: () => void;
}) {
  const localize = useLocalize();
  const progress = useProgress(initialProgress);
  const showAnalysisCode = useRecoilValue(store.showCode);
  const { toolCallsExpanded, toolCallsExpandVersion } = useMessageContext();
  const [showCode, setShowCode] = useState<boolean>(() => toolCallsExpanded ?? showAnalysisCode);

  const handleToggleCode = () => {
    setShowCode((prev) => {
      const next = !prev;
      if (next) {
        onExpand?.();
      }
      return next;
    });
  };

  const logs = getCodeInterpreterOutputText(outputs);
  const hasError = isTerminalToolOutputError(logs);

  useEffect(() => {
    if (toolCallsExpandVersion == null || toolCallsExpanded == null) {
      return;
    }
    // Respect message-level bulk expand/collapse commands.
    setShowCode(toolCallsExpanded);
  }, [toolCallsExpanded, toolCallsExpandVersion]);

  useEffect(() => {
    if (hasError) {
      setShowCode(true);
    }
  }, [hasError]);

  return (
    <>
      <div className="my-1 flex min-h-5 items-center">
        <ProgressText
          progress={progress}
          onClick={handleToggleCode}
          inProgressText={localize('com_ui_analyzing')}
          finishedText={localize(hasError ? 'com_ui_tool_failed' : 'com_ui_analyzing_finished')}
          hasInput={!!code.length}
          isExpanded={showCode}
          density="compact"
          buttonClassName="rounded-md px-1 py-0.5 text-left transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary disabled:hover:bg-transparent"
          textClassName="truncate text-[13px] text-text-secondary"
          iconClassName="text-text-tertiary"
          chevronClassName="text-text-tertiary"
        />
      </div>
      {showCode && (
        <div className="code-analyze-block mb-2 mt-0.5 overflow-hidden rounded-lg border border-border-light bg-surface-secondary">
          <MarkdownLite content={code ? `\`\`\`python\n${code}\n\`\`\`` : ''} />
          {logs && (
            <div className="border-t border-border-light bg-surface-tertiary p-3 text-xs">
              <div className="mb-1 text-text-secondary">{localize('com_ui_result')}</div>
              <div className="prose flex flex-col-reverse text-text-primary">
                <pre className="shrink-0 text-text-primary">{logs}</pre>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
