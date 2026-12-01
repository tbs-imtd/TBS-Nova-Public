import { useMemo, useState } from 'react';
import { UIResourceRenderer } from '@mcp-ui/client';
import { Tools } from 'librechat-data-provider';
import { ChevronDown } from 'lucide-react';
import type { TAttachment, UIResource } from 'librechat-data-provider';
import { useLocalize, useExpandCollapse } from '~/hooks';
import { useOptionalMessagesOperations } from '~/Providers';
import { handleUIAction, cn } from '~/utils';
import UIResourceCarousel from './UIResourceCarousel';
import { OutputRenderer } from './ToolOutput';

type PrimitiveParamValue = string | number | boolean | null;
type ToolInputValue = PrimitiveParamValue | ToolInputValue[] | { [key: string]: ToolInputValue };
type ToolInputObject = { [key: string]: ToolInputValue };
type SimpleToolInputObject = { [key: string]: PrimitiveParamValue };

function isPrimitiveParamValue(value: ToolInputValue): value is PrimitiveParamValue {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

function isToolInputObject(value: ToolInputValue): value is ToolInputObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSimpleObject(value: ToolInputValue): value is SimpleToolInputObject {
  if (!isToolInputObject(value)) {
    return false;
  }
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > 8) {
    return false;
  }
  return entries.every(([, entryValue]) => isPrimitiveParamValue(entryValue));
}

function KeyValueInput({ data }: { data: SimpleToolInputObject }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
      {Object.entries(data).map(([key, value]) => (
        <div key={key} className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 font-medium text-text-secondary">{key}</span>
          <span className="min-w-0 rounded bg-surface-tertiary px-1.5 py-0.5 text-text-primary">
            {String(value ?? 'null')}
          </span>
        </div>
      ))}
    </div>
  );
}

function formatParamValue(value: ToolInputValue): string {
  if (value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value.length > 200 ? `${value.slice(0, 200)}...` : value;
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  const serialized = JSON.stringify(value);
  return serialized.length > 200 ? `${serialized.slice(0, 200)}...` : serialized;
}

function ComplexInput({ data }: { data: ToolInputObject }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
      {Object.entries(data).map(([key, value]) => (
        <div key={key} className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0 font-medium text-text-secondary">{key}</span>
          <span className="max-w-[300px] truncate rounded bg-surface-tertiary px-1.5 py-0.5 font-mono text-text-primary">
            {formatParamValue(value)}
          </span>
        </div>
      ))}
    </div>
  );
}

function InputRenderer({ input }: { input: string }) {
  if (!input || input.trim().length === 0) {
    return null;
  }

  try {
    const parsed = JSON.parse(input) as ToolInputValue;
    if (isSimpleObject(parsed)) {
      return <KeyValueInput data={parsed} />;
    }
    if (isToolInputObject(parsed)) {
      return <ComplexInput data={parsed} />;
    }
    return (
      <pre className="whitespace-pre-wrap break-words text-xs text-text-primary">
        {typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2)}
      </pre>
    );
  } catch {
    return <pre className="whitespace-pre-wrap break-words text-xs text-text-primary">{input}</pre>;
  }
}

export default function ToolCallInfo({
  input,
  output,
  domain,
  function_name,
  statusLabel,
  pendingAuth,
  attachments,
}: {
  input: string;
  function_name: string;
  output?: string | null;
  domain?: string;
  statusLabel?: string;
  pendingAuth?: boolean;
  attachments?: TAttachment[];
}) {
  const localize = useLocalize();
  const { ask } = useOptionalMessagesOperations();
  const [showParams, setShowParams] = useState(false);
  const { style: paramsExpandStyle, ref: paramsExpandRef } = useExpandCollapse(showParams);

  const hasParams = useMemo(() => {
    if (!input || input.trim().length === 0) {
      return false;
    }
    try {
      const parsed = JSON.parse(input) as ToolInputValue;
      if (isToolInputObject(parsed)) {
        return Object.keys(parsed).length > 0;
      }
      if (Array.isArray(parsed)) {
        return parsed.length > 0;
      }
    } catch {
      return input.trim().length > 0;
    }
    return input.trim().length > 0;
  }, [input]);

  const uiResources: UIResource[] =
    attachments
      ?.filter((attachment) => attachment.type === Tools.ui_resources)
      .flatMap((attachment) => {
        return attachment[Tools.ui_resources] as UIResource[];
      }) ?? [];

  let title = '';
  if (pendingAuth === true) {
    if (domain != null && domain) {
      title = localize('com_assistants_action_attempt', { 0: domain });
    } else {
      title = localize('com_assistants_attempt_info');
    }
  } else if (!output) {
    if (domain != null && domain) {
      title = localize('com_assistants_domain_info', { 0: domain });
    } else {
      title = localize('com_assistants_function_use', { 0: function_name });
    }
  }

  const showStatusHeader = statusLabel != null && statusLabel.length > 0;

  return (
    <div className="w-full px-3 py-3">
      {showStatusHeader && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span className="font-semibold text-text-primary">{function_name}</span>
          <span className="rounded-full border border-border-light bg-surface-tertiary px-2 py-0.5 font-medium text-text-secondary">
            {localize('com_ui_status')}: {statusLabel}
          </span>
          {output && (
            <span className="rounded-full border border-border-light bg-surface-tertiary px-2 py-0.5 font-medium text-text-secondary">
              {localize('com_ui_result')}
            </span>
          )}
          {hasParams && (
            <span className="rounded-full border border-border-light bg-surface-tertiary px-2 py-0.5 font-medium text-text-secondary">
              {localize('com_ui_parameters')}
            </span>
          )}
        </div>
      )}
      {title && <div className="mb-2 text-xs font-semibold text-text-primary">{title}</div>}
      {output && <OutputRenderer text={output} functionName={function_name} input={input} />}
      {output && hasParams && <div className="my-2 border-t border-border-light" />}
      {hasParams && (
        <>
          <button
            type="button"
            className={cn(
              'inline-flex items-center gap-1 text-xs text-text-secondary',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-heavy',
            )}
            onClick={() => setShowParams((prev) => !prev)}
            aria-expanded={showParams}
          >
            <span>{localize('com_ui_parameters')}</span>
            <ChevronDown
              className={cn(
                'size-3 shrink-0 transition-transform duration-200 ease-out',
                showParams && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
          <div style={paramsExpandStyle}>
            <div className="overflow-hidden pt-1" ref={paramsExpandRef}>
              <InputRenderer input={input} />
            </div>
          </div>
        </>
      )}
      {uiResources.length > 0 && (
        <>
          {(hasParams || output) && <div className="my-2 border-t border-border-light" />}
          <div className="mb-2 text-xs font-semibold text-text-primary">
            {localize('com_ui_ui_resources')}
          </div>
          {uiResources.length > 1 && <UIResourceCarousel uiResources={uiResources} />}
          {uiResources.length === 1 && (
            <UIResourceRenderer
              resource={uiResources[0]}
              onUIAction={async (result) => handleUIAction(result, ask)}
              htmlProps={{
                autoResizeIframe: { width: true, height: true },
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
