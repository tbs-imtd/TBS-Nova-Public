import { useMemo, useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { useRecoilValue } from 'recoil';
import { Button } from '@librechat/client';
import { TriangleAlert } from 'lucide-react';
import {
  Constants,
  dataService,
  actionDelimiter,
  actionDomainSeparator,
} from 'librechat-data-provider';
import type { TAttachment } from 'librechat-data-provider';
import { useLocalize, useProgress } from '~/hooks';
import { useMessageContext } from '~/Providers';
import { ToolIcon, getToolIconType, isError } from './ToolOutput';
import { useMCPIconMap } from '~/hooks/MCP';
import { AttachmentGroup } from './Parts';
import ToolCallInfo from './ToolCallInfo';
import ProgressText from './ProgressText';
import { logger, cn } from '~/utils';
import store from '~/store';
import { isSuccessfulM365CalendarResult } from './ToolOutput/m365Calendar';

export default function ToolCall({
  initialProgress = 0.1,
  isLast = false,
  isSubmitting,
  name,
  args: _args = '',
  output,
  attachments,
  auth,
  hideAttachments = false,
  onExpand,
}: {
  initialProgress: number;
  isLast?: boolean;
  isSubmitting: boolean;
  name: string;
  args: string | Record<string, unknown>;
  output?: string | null;
  attachments?: TAttachment[];
  auth?: string;
  expires_at?: number;
  hideAttachments?: boolean;
  onExpand?: () => void;
}) {
  const localize = useLocalize();
  const autoExpand = useRecoilValue(store.autoExpandTools);
  const { toolCallsExpanded, toolCallsExpandVersion } = useMessageContext();
  const hasOutput = (output?.length ?? 0) > 0;
  const initialShowInfo = (toolCallsExpanded ?? false) || (autoExpand && hasOutput);
  const [showInfo, setShowInfo] = useState<boolean>(initialShowInfo);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState<number | undefined>(
    initialShowInfo ? undefined : 0,
  );
  const [isAnimating, setIsAnimating] = useState(false);
  const calendarAutoExpandedRef = useRef(false);

  const parsedAuthUrl = useMemo(() => {
    if (!auth) {
      return null;
    }
    try {
      return new URL(auth);
    } catch {
      return null;
    }
  }, [auth]);

  const { function_name, domain, isMCPToolCall, mcpServerName } = useMemo(() => {
    if (typeof name !== 'string') {
      return { function_name: '', domain: null, isMCPToolCall: false, mcpServerName: '' };
    }
    if (name.includes(Constants.mcp_delimiter)) {
      const parts = name.split(Constants.mcp_delimiter);
      const func = parts[0];
      const server = parts.slice(1).join(Constants.mcp_delimiter);
      const displayName = func === 'oauth' ? server : func;
      return {
        function_name: displayName || '',
        domain: server && (server.replaceAll(actionDomainSeparator, '.') || null),
        isMCPToolCall: true,
        mcpServerName: server || '',
      };
    }

    if (parsedAuthUrl) {
      const redirectUri = parsedAuthUrl.searchParams.get('redirect_uri') || '';
      const mcpMatch = redirectUri.match(/\/api\/mcp\/([^/]+)\/oauth\/callback/);
      if (mcpMatch?.[1]) {
        return {
          function_name: mcpMatch[1],
          domain: null,
          isMCPToolCall: true,
          mcpServerName: mcpMatch[1],
        };
      }
    }

    const [func, _domain] = name.includes(actionDelimiter)
      ? name.split(actionDelimiter)
      : [name, ''];
    return {
      function_name: func || '',
      domain: _domain && (_domain.replaceAll(actionDomainSeparator, '.') || null),
      isMCPToolCall: false,
      mcpServerName: '',
    };
  }, [name, parsedAuthUrl]);

  const toolIconType = useMemo(() => getToolIconType(name), [name]);
  const mcpIconMap = useMCPIconMap();
  const mcpIconUrl = isMCPToolCall ? mcpIconMap.get(mcpServerName) : undefined;

  const deepResearchStage = useMemo(() => {
    if (!function_name.startsWith('deep_research_')) {
      return null;
    }

    return function_name.replace(/^deep_research_/, '');
  }, [function_name]);

  const deepResearchStageLabel = useMemo(() => {
    if (!deepResearchStage) {
      return '';
    }

    const stageLabelMap: Record<string, string> = {
      prepare: localize('com_ui_deep_research_stage_prepare'),
      source_gathering: localize('com_ui_deep_research_stage_source_gathering'),
      evidence_synthesis: localize('com_ui_deep_research_stage_evidence_synthesis'),
      final_report: localize('com_ui_deep_research_stage_final_report'),
      brief: localize('com_ui_deep_research_stage_brief'),
      plan: localize('com_ui_deep_research_stage_plan'),
      search: localize('com_ui_deep_research_stage_search'),
      file_kb_assessment: localize('com_ui_deep_research_stage_file_kb_assessment'),
    };

    return stageLabelMap[deepResearchStage] ?? function_name;
  }, [deepResearchStage, function_name, localize]);

  const prevShowInfoRef = useRef<boolean>(showInfo);

  const actionId = useMemo(() => {
    if (isMCPToolCall || !parsedAuthUrl) {
      return '';
    }
    const redirectUri = parsedAuthUrl.searchParams.get('redirect_uri') || '';
    const match = redirectUri.match(/\/api\/actions\/([^/]+)\/oauth\/callback/);
    return match?.[1] || '';
  }, [parsedAuthUrl, isMCPToolCall]);

  const handleOAuthClick = useCallback(async () => {
    if (!auth) {
      return;
    }
    try {
      if (isMCPToolCall && mcpServerName) {
        await dataService.bindMCPOAuth(mcpServerName);
      } else if (actionId) {
        await dataService.bindActionOAuth(actionId);
      }
    } catch (e) {
      logger.error('Failed to bind OAuth CSRF cookie', e);
    }
    window.open(auth, '_blank', 'noopener,noreferrer');
  }, [auth, isMCPToolCall, mcpServerName, actionId]);

  const args = useMemo(() => {
    if (typeof _args === 'string') {
      return _args;
    }
    try {
      return JSON.stringify(_args, null, 2);
    } catch (e) {
      logger.error(
        'client/src/components/Chat/Messages/Content/ToolCall.tsx - Failed to stringify args',
        e,
      );
      return '';
    }
  }, [_args]) as string | undefined;

  const hasInfo = useMemo(
    () => (args?.length ?? 0) > 0 || (output?.length ?? 0) > 0,
    [args, output],
  );

  const successfulCalendarResult = useMemo(
    () => isSuccessfulM365CalendarResult(function_name, args ?? '', output),
    [args, function_name, output],
  );

  const authDomain = useMemo(() => {
    return parsedAuthUrl?.hostname ?? '';
  }, [parsedAuthUrl]);

  const progress = useProgress(initialProgress);
  const hasError = typeof output === 'string' && isError(output);
  const cancelled = !isSubmitting && initialProgress < 1 && !hasError;
  const errorState = hasError;
  const showCancelled = cancelled || (errorState && !output);

  const subtitle = useMemo(() => {
    if (isMCPToolCall && mcpServerName) {
      return localize('com_ui_via_server', { 0: mcpServerName });
    }
    if (domain && domain.length !== Constants.ENCODED_DOMAIN_LENGTH) {
      return localize('com_ui_via_server', { 0: domain });
    }
    return undefined;
  }, [isMCPToolCall, mcpServerName, domain, localize]);

  // Compact shell classes reduce vertical footprint while staying on tokenized colors.
  const compactRowClassName = 'relative my-1 flex min-h-5 shrink-0 items-center';
  const compactExpandedShellClassName =
    'overflow-hidden rounded-lg border border-border-light bg-surface-secondary shadow-sm';

  const getFinishedText = () => {
    if (cancelled) {
      return localize('com_ui_cancelled');
    }
    if (deepResearchStageLabel) {
      return localize('com_ui_deep_research_completed_stage', { 0: deepResearchStageLabel });
    }
    if (isMCPToolCall === true) {
      return localize('com_assistants_completed_function', { 0: function_name });
    }
    if (domain != null && domain && domain.length !== Constants.ENCODED_DOMAIN_LENGTH) {
      return localize('com_assistants_completed_action', { 0: domain });
    }
    return localize('com_assistants_completed_function', { 0: function_name });
  };

  const statusLabel = useMemo(() => {
    if (showCancelled) {
      return cancelled ? localize('com_ui_cancelled') : localize('com_ui_tool_failed');
    }
    if (progress < 1) {
      return authDomain.length > 0 ? localize('com_ui_requires_auth') : localize('com_ui_running');
    }
    if (errorState) {
      return localize('com_ui_tool_failed');
    }
    return localize('com_ui_command_finished');
  }, [authDomain.length, cancelled, errorState, localize, progress, showCancelled]);

  useEffect(() => {
    if (autoExpand && hasOutput) {
      setShowInfo(true);
    }
  }, [autoExpand, hasOutput]);

  useEffect(() => {
    if (errorState) {
      setShowInfo(true);
    }
  }, [errorState]);

  useEffect(() => {
    if (!successfulCalendarResult || calendarAutoExpandedRef.current) {
      return;
    }
    calendarAutoExpandedRef.current = true;
    setShowInfo(true);
    onExpand?.();
  }, [onExpand, successfulCalendarResult]);

  const getInProgressText = () => {
    if (deepResearchStageLabel) {
      return localize('com_ui_deep_research_running_stage', { 0: deepResearchStageLabel });
    }
    if (function_name) {
      return localize('com_assistants_running_var', { 0: function_name });
    }
    return localize('com_assistants_running_action');
  };
  const handleToggleInfo = useCallback(() => {
    setShowInfo((prev) => {
      const next = !prev;
      if (next) {
        onExpand?.();
      }
      return next;
    });
  }, [onExpand]);

  useEffect(() => {
    if (toolCallsExpandVersion == null || toolCallsExpanded == null) {
      return;
    }
    // Sync local row state when bulk message controls are used.
    setShowInfo(toolCallsExpanded);
  }, [toolCallsExpanded, toolCallsExpandVersion]);

  useLayoutEffect(() => {
    if (showInfo !== prevShowInfoRef.current) {
      prevShowInfoRef.current = showInfo;
      setIsAnimating(true);

      if (showInfo && contentRef.current) {
        requestAnimationFrame(() => {
          if (contentRef.current) {
            const height = contentRef.current.scrollHeight;
            setContentHeight(height + 4);
          }
        });
      } else {
        setContentHeight(0);
      }

      const timer = setTimeout(() => {
        setIsAnimating(false);
      }, 400);

      return () => clearTimeout(timer);
    }
  }, [showInfo]);

  useEffect(() => {
    if (!contentRef.current) {
      return;
    }
    const resizeObserver = new ResizeObserver((entries) => {
      if (showInfo && !isAnimating) {
        for (const entry of entries) {
          if (entry.target === contentRef.current) {
            setContentHeight(entry.contentRect.height + 4);
          }
        }
      }
    });
    resizeObserver.observe(contentRef.current);
    return () => {
      resizeObserver.disconnect();
    };
  }, [showInfo, isAnimating]);

  if (!isLast && (!function_name || function_name.length === 0) && !output) {
    return null;
  }

  return (
    <>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {(() => {
          if (progress < 1 && !showCancelled) {
            return function_name
              ? localize('com_assistants_running_var', { 0: function_name })
              : localize('com_assistants_running_action');
          }
          return getFinishedText();
        })()}
      </span>
      <div className={compactRowClassName}>
        <ProgressText
          progress={progress}
          onClick={handleToggleInfo}
          inProgressText={getInProgressText()}
          authText={
            !showCancelled && authDomain.length > 0 ? localize('com_ui_requires_auth') : undefined
          }
          finishedText={getFinishedText()}
          subtitle={subtitle}
          errorSuffix={errorState && !cancelled ? localize('com_ui_tool_failed') : undefined}
          icon={
            <ToolIcon
              type={toolIconType}
              iconUrl={mcpIconUrl}
              isAnimating={progress < 1 && !showCancelled && !errorState}
            />
          }
          hasInput={hasInfo}
          isExpanded={showInfo}
          error={showCancelled}
          density="compact"
          buttonClassName="rounded-md px-1 py-0.5 text-left transition-colors duration-150 hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring-primary disabled:hover:bg-transparent"
          textClassName="truncate text-[13px] text-text-secondary"
          iconClassName="text-text-tertiary"
          chevronClassName="text-text-tertiary"
        />
      </div>
      <div
        className="relative"
        style={{
          height: showInfo ? contentHeight : 0,
          overflow: 'hidden',
          transition:
            'height 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
          opacity: showInfo ? 1 : 0,
          transformOrigin: 'top',
          willChange: 'height, opacity',
          perspective: '1000px',
          backfaceVisibility: 'hidden',
          WebkitFontSmoothing: 'subpixel-antialiased',
        }}
      >
        <div
          className={cn(compactExpandedShellClassName, showInfo && 'shadow-md')}
          style={{
            transform: showInfo ? 'translateY(0) scale(1)' : 'translateY(-4px) scale(0.99)',
            opacity: showInfo ? 1 : 0,
            transition:
              'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <div ref={contentRef}>
            {showInfo && hasInfo && (
              <ToolCallInfo
                key="tool-call-info"
                input={args ?? ''}
                output={output}
                domain={authDomain || (domain ?? '')}
                function_name={deepResearchStageLabel || function_name}
                statusLabel={statusLabel}
                pendingAuth={authDomain.length > 0 && !showCancelled && progress < 1}
                attachments={attachments}
              />
            )}
          </div>
        </div>
      </div>
      {auth != null && auth && progress < 1 && !showCancelled && (
        <div className="flex w-full flex-col gap-2.5">
          <div className="mb-1 mt-2">
            <Button
              className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-medium"
              variant="default"
              rel="noopener noreferrer"
              onClick={handleOAuthClick}
            >
              {localize('com_ui_sign_in_to_domain', { 0: authDomain })}
            </Button>
          </div>
          <p className="flex items-center text-xs text-text-warning">
            <TriangleAlert className="mr-1.5 inline-block h-4 w-4" aria-hidden="true" />
            {localize('com_assistants_allow_sites_you_trust')}
          </p>
        </div>
      )}
      {!hideAttachments && attachments && attachments.length > 0 && (
        <AttachmentGroup attachments={attachments} />
      )}
    </>
  );
}
