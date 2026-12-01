import { memo, useMemo, ReactElement } from 'react';
import { useRecoilValue } from 'recoil';
import MarkdownLite from '~/components/Chat/Messages/Content/MarkdownLite';
import Markdown from '~/components/Chat/Messages/Content/Markdown';
import { useMessageContext } from '~/Providers';
import { cn, renderHighlightedText } from '~/utils';
import store from '~/store';

type TextPartProps = {
  text: string;
  showCursor: boolean;
  isCreatedByUser: boolean;
  highlightQuery?: string;
};

type ContentType =
  | ReactElement<React.ComponentProps<typeof Markdown>>
  | ReactElement<React.ComponentProps<typeof MarkdownLite>>
  | ReactElement;

const TextPart = memo(function TextPart({
  text,
  isCreatedByUser,
  showCursor,
  highlightQuery,
}: TextPartProps) {
  const { isSubmitting = false, isLatestMessage = false } = useMessageContext();
  const {
    sourceAnalysisCitationsEnabled = false,
    sourceAnalysisEvidence = [],
    sourceAnalysisSources = [],
  } = useMessageContext();
  const enableUserMsgMarkdown = useRecoilValue(store.enableUserMsgMarkdown);
  const showCursorState = useMemo(() => showCursor && isSubmitting, [showCursor, isSubmitting]);

  const content: ContentType = useMemo(() => {
    if (!isCreatedByUser) {
      return (
        <Markdown
          content={text}
          isLatestMessage={isLatestMessage}
          highlightQuery={highlightQuery}
          sourceAnalysisCitationsEnabled={sourceAnalysisCitationsEnabled}
          sourceAnalysisEvidence={sourceAnalysisEvidence}
          sourceAnalysisSources={sourceAnalysisSources}
        />
      );
    } else if (enableUserMsgMarkdown) {
      return <MarkdownLite content={text} highlightQuery={highlightQuery} />;
    } else {
      return <>{renderHighlightedText(text, highlightQuery)}</>;
    }
  }, [
    isCreatedByUser,
    enableUserMsgMarkdown,
    text,
    isLatestMessage,
    highlightQuery,
    sourceAnalysisCitationsEnabled,
    sourceAnalysisEvidence,
    sourceAnalysisSources,
  ]);

  return (
    <div
      className={cn(
        isSubmitting ? 'submitting' : '',
        showCursorState && !!text.length ? 'result-streaming' : '',
        'markdown prose message-content dark:prose-invert light w-full break-words',
        isCreatedByUser && !enableUserMsgMarkdown && 'whitespace-pre-wrap',
        isCreatedByUser ? 'dark:text-gray-20' : 'dark:text-gray-100',
      )}
    >
      {content}
    </div>
  );
});
TextPart.displayName = 'TextPart';

export default TextPart;
