import { useState, useMemo, useCallback } from 'react';
import copy from 'copy-to-clipboard';
import CopyButton from '~/components/Messages/Content/CopyButton';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import M365CalendarResult from './M365CalendarResult';
import { parseM365CalendarView } from './m365Calendar';

interface ContentBlock {
  type?: string;
  text?: string;
}

const ERROR_PREFIX = /^Error:\s*(\[.*?\]\s*)*tool call failed:\s*/i;
const ERROR_INNER = /^Error\s+\w+ing to endpoint\s*\(HTTP \d+\):\s*/i;
const TERMINAL_ERROR_PREFIX = /^Traceback \(most recent call last\):/m;
const EXIT_CODE_PATTERN = /^exit_code:\s*(-?\d+)\s*$/im;
const TIMED_OUT_PATTERN = /^timed_out:\s*true\s*$/im;
const M365_CLASSIFICATION_ERROR_KEYS = {
  blocked: 'com_error_m365_classification_blocked',
  mail: 'com_error_m365_mail_classification_invalid',
  unsupported: 'com_error_m365_file_unsupported',
  labelService: 'com_error_m365_label_service_failed',
  labelAssignment: 'com_error_m365_label_assignment_failed',
  listBlocked: 'com_error_m365_list_blocked',
  listConfirmation: 'com_error_m365_list_confirmation_required',
  listConflict: 'com_error_m365_list_conflict',
  containerBlocked: 'com_error_m365_container_blocked',
  documentConflict: 'com_error_m365_document_conflict',
  documentOperation: 'com_error_m365_document_operation_failed',
} as const;

const M365_MAIL_CLASSIFICATION_ERRORS = new Set([
  'mail_classification_missing',
  'mail_classification_duplicate',
  'mail_classification_malformed',
  'mail_classification_unknown',
  'mail_classification_mapping_missing',
]);
const M365_UNSUPPORTED_FILE_ERRORS = new Set([
  'file_type_unsupported',
  'file_required',
  'file_name_invalid',
  'file_content_invalid',
  'file_content_too_large',
  'file_too_large',
  'attachment_too_large',
]);
const M365_LABEL_ASSIGNMENT_ERRORS = new Set([
  'file_label_assignment_unconfigured',
  'file_label_assignment_failed',
  'file_label_verification_failed',
  'file_cleanup_failed',
]);
const M365_LABEL_SERVICE_ERRORS = new Set([
  'file_classification_malformed',
  'file_classification_unknown',
  'file_classification_cross_tenant',
  'file_classification_ambiguous',
  'm365_classified_operation_failed',
]);
const M365_CLASSIFICATION_BLOCK_ERRORS = new Set([
  'classification_context_missing',
  'classification_context_malformed',
  'classification_context_key_mismatch',
  'classification_context_signature_invalid',
  'classification_context_claims_invalid',
  'classification_context_expired',
  'classification_context_audience_mismatch',
  'classification_context_user_mismatch',
  'classification_context_identity_mismatch',
  'classification_context_test_profile_violation',
  'classification_context_replayed',
  'classification_context_replay_cache_full',
  'classification_operation_not_permitted',
  'classification_policy_invalid',
  'classification_caveat_denied',
  'classification_denied',
  'classification_chat_mismatch',
  'classification_write_policy_missing',
  'calendar_protected_b_unavailable',
  'calendar_sensitivity_unsupported',
  'calendar_range_invalid',
]);
const M365_LIST_CONFIRMATION_ERRORS = new Set(['sharepoint_list_confirmation_required']);
const M365_LIST_CONFLICT_ERRORS = new Set([
  'sharepoint_list_etag_missing',
  'sharepoint_list_item_stale',
  'sharepoint_list_item_not_updated',
]);
const M365_LIST_BLOCK_ERRORS = new Set([
  'sharepoint_list_not_configured',
  'sharepoint_list_payload_too_large',
  'sharepoint_list_fields_invalid',
  'sharepoint_list_required_field_missing',
  'sharepoint_list_field_unknown',
  'sharepoint_list_field_read_only',
  'sharepoint_list_field_type_unsupported',
  'sharepoint_list_field_value_invalid',
  'sharepoint_list_field_value_too_large',
  'sharepoint_list_choice_invalid',
]);
const M365_CONTAINER_BLOCK_ERRORS = new Set([
  'certified_drive_root_required',
  'drive_path_invalid',
  'drive_item_name_invalid',
  'excel_range_invalid',
]);
const M365_DOCUMENT_CONFLICT_ERRORS = new Set([
  'upload_replace_precondition_required',
  'upload_replace_etag_mismatch',
  'upload_offset_invalid',
  'copy_source_etag_mismatch',
  'drive_item_etag_mismatch',
  'excel_session_precondition_failed',
]);
const M365_DOCUMENT_OPERATION_ERRORS = new Set([
  'drive_workflow_failed',
  'drive_rename_verification_failed',
  'drive_move_verification_failed',
  'upload_size_invalid',
  'upload_quota_exceeded',
  'upload_file_name_required',
  'upload_url_invalid',
  'upload_url_not_allowed',
  'upload_chunk_invalid',
  'upload_chunk_too_large',
  'upload_chunk_alignment_invalid',
  'upload_already_complete',
  'upload_incomplete',
  'upload_session_not_found',
  'upload_session_forbidden',
  'upload_provider_failed',
  'upload_rollback_failed',
  'copy_quota_exceeded',
  'copy_incomplete',
  'copy_session_not_found',
  'copy_session_forbidden',
  'copy_provider_failed',
  'copy_verification_failed',
  'copy_cleanup_failed',
  'excel_values_invalid',
  'excel_session_not_found',
  'excel_session_forbidden',
  'excel_rollback_failed',
]);

export type ToolExecutionOutcome = 'succeeded' | 'failed' | 'timed_out';

function cleanError(text: string): string {
  let cleaned = text.replace(ERROR_PREFIX, '').trim();
  cleaned = cleaned.replace(ERROR_INNER, '').trim();
  if (cleaned.endsWith('Please fix your mistakes.')) {
    cleaned = cleaned.slice(0, -'Please fix your mistakes.'.length).trim();
  }
  return cleaned;
}

export function isError(text: string): boolean {
  return ERROR_PREFIX.test(text) || text.startsWith('Error processing tool');
}

export function getToolExecutionOutcome(text: string): ToolExecutionOutcome {
  if (TIMED_OUT_PATTERN.test(text)) {
    return 'timed_out';
  }
  const exitCode = text.match(EXIT_CODE_PATTERN)?.[1];
  if (
    isError(text) ||
    TERMINAL_ERROR_PREFIX.test(text) ||
    (exitCode != null && Number(exitCode) !== 0)
  ) {
    return 'failed';
  }
  return 'succeeded';
}

export function isTerminalToolOutputError(text: string): boolean {
  return getToolExecutionOutcome(text) !== 'succeeded';
}

export function isTimedOutToolOutput(text: string): boolean {
  return getToolExecutionOutcome(text) === 'timed_out';
}

export function getCodeInterpreterOutputText(outputs?: readonly object[]): string {
  if (!outputs || outputs.length === 0) {
    return '';
  }

  let logs = '';
  for (const output of outputs) {
    const value = (output as { logs?: unknown }).logs;
    if (typeof value === 'string' && value.length > 0) {
      logs += `${value}\n`;
    }
  }
  return logs;
}

function isStructuredText(text: string): boolean {
  return text.includes('\n') || text.includes('{') || text.includes(':');
}

interface ExtractedText {
  text: string;
  rawError: string;
  error: boolean;
  /** When true, `text` contains raw JSON that should be rendered as a highlighted code block. */
  isJson: boolean;
  localizationKey?: string;
}

export function getM365ErrorLocalizationKey(errorCode: string): string | undefined {
  if (M365_CONTAINER_BLOCK_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.containerBlocked;
  }
  if (M365_DOCUMENT_CONFLICT_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.documentConflict;
  }
  if (M365_DOCUMENT_OPERATION_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.documentOperation;
  }
  if (M365_LIST_CONFIRMATION_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.listConfirmation;
  }
  if (M365_LIST_CONFLICT_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.listConflict;
  }
  if (M365_LIST_BLOCK_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.listBlocked;
  }
  if (M365_MAIL_CLASSIFICATION_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.mail;
  }
  if (M365_UNSUPPORTED_FILE_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.unsupported;
  }
  if (M365_LABEL_ASSIGNMENT_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.labelAssignment;
  }
  if (M365_LABEL_SERVICE_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.labelService;
  }
  if (M365_CLASSIFICATION_BLOCK_ERRORS.has(errorCode)) {
    return M365_CLASSIFICATION_ERROR_KEYS.blocked;
  }
  return undefined;
}

function extractText(raw: string): ExtractedText {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { text: '', rawError: '', error: false, isJson: false };
  }

  if (isError(trimmed)) {
    return { text: cleanError(trimmed), rawError: trimmed, error: true, isJson: false };
  }

  if (isTerminalToolOutputError(trimmed)) {
    return { text: trimmed, rawError: '', error: true, isJson: false };
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);

      if (Array.isArray(parsed)) {
        const textBlocks = parsed.filter(
          (b: ContentBlock) => typeof b === 'object' && b !== null && typeof b.text === 'string',
        );
        if (textBlocks.length > 0) {
          const joined = (textBlocks as ContentBlock[])
            .map((b) => b.text)
            .join('\n')
            .trim();
          if (isError(joined)) {
            return { text: cleanError(joined), rawError: joined, error: true, isJson: false };
          }
          return { text: joined, rawError: '', error: false, isJson: false };
        }
      }
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed) &&
        'error' in parsed &&
        typeof parsed.error === 'string'
      ) {
        const localizationKey = getM365ErrorLocalizationKey(parsed.error);
        if (localizationKey) {
          return {
            text: parsed.error,
            rawError: parsed.error,
            error: true,
            isJson: false,
            localizationKey,
          };
        }
      }

      // Render structured JSON as a highlighted code block
      return {
        text: JSON.stringify(parsed, null, 2),
        rawError: '',
        error: false,
        isJson: true,
      };
    } catch {
      // Not JSON
    }
  }

  return { text: trimmed, rawError: '', error: false, isJson: false };
}

const TRUNCATE_LINES = 20;
const VISIBLE_LINES = 15;

interface OutputRendererProps {
  text: string;
  functionName?: string;
  input?: string;
}

export default function OutputRenderer({
  text,
  functionName = '',
  input = '',
}: OutputRendererProps) {
  const localize = useLocalize();
  const calendarView = useMemo(
    () => parseM365CalendarView({ functionName, input, output: text }),
    [functionName, input, text],
  );
  const {
    text: extractedText,
    rawError,
    error,
    isJson,
    localizationKey,
  } = useMemo(() => extractText(text), [text]);
  const displayText = localizationKey ? localize(localizationKey) : extractedText;
  const [isExpanded, setIsExpanded] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  const handleCopy = useCallback(() => {
    setIsCopied(true);
    copy(displayText, { format: 'text/plain' });
    setTimeout(() => setIsCopied(false), 3000);
  }, [displayText]);

  if (calendarView) {
    return <M365CalendarResult view={calendarView} />;
  }

  if (!displayText) {
    return null;
  }

  const lines = displayText.split('\n');
  const needsTruncation = lines.length > TRUNCATE_LINES;
  const visibleText =
    needsTruncation && !isExpanded ? lines.slice(0, VISIBLE_LINES).join('\n') : displayText;
  const structured = !isJson && isStructuredText(displayText);

  return (
    <div className="relative">
      {isJson ? (
        <pre className="max-h-[300px] overflow-auto rounded text-xs">
          <code className="hljs language-json !whitespace-pre-wrap !break-words">
            {visibleText}
          </code>
        </pre>
      ) : (
        <pre
          className={cn(
            'max-h-[300px] overflow-auto whitespace-pre-wrap break-words text-xs',
            error && 'font-mono text-red-600 dark:text-red-400',
            !error && structured && 'font-mono text-text-secondary',
            !error && !structured && 'font-sans text-sm text-text-primary',
          )}
        >
          {visibleText}
        </pre>
      )}
      <div className="absolute bottom-0 right-0">
        <CopyButton
          isCopied={isCopied}
          onClick={handleCopy}
          iconOnly
          label={localize('com_ui_copy')}
        />
      </div>
      {needsTruncation && (
        <button
          type="button"
          className="mt-1 text-xs text-text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-heavy"
          onClick={() => setIsExpanded((prev) => !prev)}
        >
          {isExpanded ? localize('com_ui_show_less') : localize('com_ui_show_more')}
        </button>
      )}
      {error && rawError && rawError !== displayText && (
        <button
          type="button"
          className="mt-1 block text-xs text-text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-heavy"
          onClick={() => setShowErrorDetails((prev) => !prev)}
        >
          {localize('com_ui_details')}
        </button>
      )}
      {showErrorDetails && rawError && (
        <pre className="mt-2 max-h-[200px] overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-red-600 dark:text-red-400">
          {rawError}
        </pre>
      )}
    </div>
  );
}
