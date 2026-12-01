import { memo, Suspense, useCallback, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { DelayedRender } from '@librechat/client';
import type { TMessage } from 'librechat-data-provider';
import type { GuardrailSkillRetryState } from '~/components/Messages/Content/GuardrailErrorContent';
import type { TMessageContentProps, TDisplayProps } from '~/common';
import { useMessageContext, useOptionalMessagesOperations } from '~/Providers';
import { isTokenBalanceError } from '~/components/Messages/Content/errorUtils';
import ErrorContent, { guardrailMessage } from '~/components/Messages/Content/Error';
import { useGetAddedConvo } from '~/hooks/Chat';
import NovaStarIcon from './Parts/NovaStarIcon';
import MarkdownLite from './MarkdownLite';
import EditMessage from './EditMessage';
import Thinking from './Parts/Thinking';
import { useLocalize } from '~/hooks';
import Container from './Container';
import Markdown from './Markdown';
import { cn } from '~/utils';
import store from '~/store';

const ERROR_CONNECTION_TEXT = 'Error connecting to server, try refreshing the page.';
const DELAYED_ERROR_TIMEOUT = 5500;
const UNFINISHED_DELAY = 250;

const THINKING_BLOCK_START = ':::thinking';
const THINKING_BLOCK_END = ':::';

export const parseThinkingContent = (text: string) => {
  const thinkingStart = text.indexOf(THINKING_BLOCK_START);
  if (thinkingStart === -1) {
    return {
      thinkingContent: '',
      regularContent: text,
    };
  }

  const contentStart = thinkingStart + THINKING_BLOCK_START.length;
  const thinkingEnd = text.indexOf(THINKING_BLOCK_END, contentStart);
  if (thinkingEnd === -1) {
    return {
      thinkingContent: text.slice(contentStart).trim(),
      regularContent: text.slice(0, thinkingStart).trim(),
    };
  }

  return {
    thinkingContent: text.slice(contentStart, thinkingEnd).trim(),
    regularContent: `${text.slice(0, thinkingStart)}${text.slice(
      thinkingEnd + THINKING_BLOCK_END.length,
    )}`.trim(),
  };
};

export const getDisplayThinkingContent = ({
  text,
  isCreatedByUser,
}: {
  text: string;
  isCreatedByUser: boolean;
}) => {
  if (isCreatedByUser) {
    return {
      thinkingContent: '',
      regularContent: text,
    };
  }

  return parseThinkingContent(text);
};

const LoadingFallback = () => {
  const localize = useLocalize();
  return (
    <div className="text-message mb-[0.625rem] flex min-h-[20px] items-center gap-1.5 overflow-visible">
      <NovaStarIcon size={14} className="nova-spin text-text-secondary" />
      <span className="thinking-shimmer-text">{localize('com_ui_thinking')}</span>
    </div>
  );
};

const ErrorBox = ({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) => (
  <div
    role="alert"
    aria-live="assertive"
    className={cn(
      'rounded-xl border border-red-500/20 bg-red-500/5 px-3 py-2 text-sm text-gray-600 dark:text-gray-200',
      className,
    )}
  >
    {children}
  </div>
);

const ErrorDetails = ({ text }: { text: string }) => {
  const localize = useLocalize();
  const details = text.length > 2000 ? `${text.slice(0, 2000)}...` : text;

  if (details.length === 0) {
    return null;
  }

  return (
    <details className="mt-2 text-xs">
      <summary className="w-fit cursor-pointer text-text-secondary underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary">
        {localize('com_ui_details')}
      </summary>
      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-black/5 p-2 font-mono text-[11px] text-text-secondary dark:bg-white/5">
        {details}
      </pre>
    </details>
  );
};

const ConnectionError = ({
  message,
  onRetry,
  text,
}: {
  message?: TMessage;
  onRetry: () => void;
  text: string;
}) => {
  const localize = useLocalize();

  return (
    <Suspense fallback={<LoadingFallback />}>
      <DelayedRender delay={DELAYED_ERROR_TIMEOUT}>
        <Container message={message}>
          <div className="mt-2 rounded-xl border border-red-500/20 bg-red-50/50 px-4 py-3 text-sm text-red-700 shadow-sm transition-all dark:bg-red-950/30 dark:text-red-100">
            <span>{localize('com_error_response_failed')}</span>{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              onClick={onRetry}
            >
              {localize('com_ui_retry')}
            </button>
            <ErrorDetails text={text} />
          </div>
        </Container>
      </DelayedRender>
    </Suspense>
  );
};

export const ErrorMessage = ({
  text,
  message,
  className = '',
  variant = 'default',
}: Pick<TDisplayProps, 'text' | 'className'> & {
  message?: TMessage;
  variant?: 'default' | 'work-interrupted';
}) => {
  const localize = useLocalize();
  const { messageId, isSubmitting = false } = useMessageContext();
  const { getMessages, regenerate } = useOptionalMessagesOperations();
  const getAddedConvo = useGetAddedConvo();
  const isBalanceError = isTokenBalanceError(text);
  const isGuardrailError = guardrailMessage(text) != null;
  const findMessage = useCallback(
    () => message ?? getMessages()?.find((candidate) => candidate.messageId === messageId),
    [getMessages, message, messageId],
  );
  const retryMessage = useCallback(() => {
    const currentMessage = findMessage();
    if (currentMessage?.parentMessageId == null) {
      return;
    }
    regenerate(currentMessage, { addedConvo: getAddedConvo() });
  }, [findMessage, getAddedConvo, regenerate]);

  /** One explicit retry per turn: a response that came from that retry never offers another. */
  const skillRetry = useMemo<GuardrailSkillRetryState | undefined>(() => {
    if (!isGuardrailError) {
      return undefined;
    }
    const currentMessage = findMessage();
    if (currentMessage?.metadata?.guardrailSkillRetry === true) {
      return { status: 'used' };
    }
    if (currentMessage?.parentMessageId == null || isSubmitting) {
      return { status: 'unavailable' };
    }
    return {
      status: 'available',
      onRetry: (skillId: string) =>
        regenerate(currentMessage, {
          addedConvo: getAddedConvo(),
          guardrailRetry: { skillId },
        }),
    };
  }, [findMessage, getAddedConvo, isGuardrailError, isSubmitting, regenerate]);

  if (text === ERROR_CONNECTION_TEXT && variant !== 'work-interrupted') {
    return <ConnectionError message={message} onRetry={retryMessage} text={text} />;
  }

  const headline =
    variant === 'work-interrupted'
      ? localize('com_ui_work_process_interrupted')
      : localize('com_error_response_failed');

  return (
    <Container message={message}>
      <ErrorBox
        className={
          variant === 'work-interrupted'
            ? cn(
                'border-border-light bg-surface-secondary text-text-secondary dark:text-text-secondary',
                className,
              )
            : className
        }
      >
        {isBalanceError || isGuardrailError ? (
          <ErrorContent text={text} skillRetry={skillRetry} />
        ) : (
          <>
            <span>{headline}</span>{' '}
            <button
              type="button"
              className="font-medium underline underline-offset-2 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              onClick={retryMessage}
            >
              {localize('com_ui_retry')}
            </button>
            <ErrorDetails text={text} />
          </>
        )}
      </ErrorBox>
    </Container>
  );
};

const DisplayMessage = ({ text, isCreatedByUser, message, showCursor }: TDisplayProps) => {
  const { isSubmitting = false, isLatestMessage = false } = useMessageContext();
  const {
    sourceAnalysisCitationsEnabled = false,
    sourceAnalysisEvidence = [],
    sourceAnalysisSources = [],
  } = useMessageContext();
  const enableUserMsgMarkdown = useRecoilValue(store.enableUserMsgMarkdown);

  const showCursorState = useMemo(
    () => showCursor === true && isSubmitting,
    [showCursor, isSubmitting],
  );

  const content = useMemo(() => {
    if (!isCreatedByUser) {
      return (
        <Markdown
          content={text}
          isLatestMessage={isLatestMessage}
          sourceAnalysisCitationsEnabled={sourceAnalysisCitationsEnabled}
          sourceAnalysisEvidence={sourceAnalysisEvidence}
          sourceAnalysisSources={sourceAnalysisSources}
        />
      );
    }
    if (enableUserMsgMarkdown) {
      return <MarkdownLite content={text} />;
    }
    return <>{text}</>;
  }, [
    isCreatedByUser,
    enableUserMsgMarkdown,
    text,
    isLatestMessage,
    sourceAnalysisCitationsEnabled,
    sourceAnalysisEvidence,
    sourceAnalysisSources,
  ]);

  return (
    <Container message={message}>
      <div
        className={cn(
          'markdown prose message-content dark:prose-invert light w-full break-words',
          isSubmitting && 'submitting',
          showCursorState && text.length > 0 && 'result-streaming',
          isCreatedByUser && !enableUserMsgMarkdown && 'whitespace-pre-wrap',
          isCreatedByUser ? 'dark:text-gray-20' : 'dark:text-gray-100',
        )}
      >
        {content}
      </div>
    </Container>
  );
};

export const UnfinishedMessage = ({ message }: { message: TMessage }) => (
  <ErrorMessage
    message={message}
    text="The response is incomplete; it's either still processing, was cancelled, or censored. Refresh or try a different prompt."
  />
);

const MessageContent = ({
  text,
  edit,
  error,
  unfinished,
  isSubmitting,
  isLast,
  ...props
}: TMessageContentProps) => {
  const { message } = props;
  const { messageId } = message;

  const { thinkingContent, regularContent } = useMemo(
    () => getDisplayThinkingContent({ text, isCreatedByUser: props.isCreatedByUser }),
    [props.isCreatedByUser, text],
  );
  const showRegularCursor = useMemo(() => isLast && isSubmitting, [isLast, isSubmitting]);

  const unfinishedMessage = useMemo(
    () =>
      !isSubmitting && unfinished ? (
        <Suspense>
          <DelayedRender delay={UNFINISHED_DELAY}>
            <UnfinishedMessage message={message} />
          </DelayedRender>
        </Suspense>
      ) : null,
    [isSubmitting, unfinished, message],
  );

  if (error) {
    return <ErrorMessage message={message} text={text} />;
  }

  if (edit) {
    return <EditMessage text={text} isSubmitting={isSubmitting} {...props} />;
  }

  return (
    <>
      {thinkingContent.length > 0 && (
        <Thinking key={`thinking-${messageId}`}>{thinkingContent}</Thinking>
      )}
      <DisplayMessage
        key={`display-${messageId}`}
        showCursor={showRegularCursor}
        text={regularContent}
        {...props}
      />
      {unfinishedMessage}
    </>
  );
};

const MemoizedMessageContent = memo(MessageContent);
MemoizedMessageContent.displayName = 'MessageContent';

export default MemoizedMessageContent;
